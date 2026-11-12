/**
 * File: purchase_gems_handler.js
 * Purpose: Xử lý logic mua Gems qua Polar.sh với đồng bộ tiền tệ theo ngôn ngữ
 * Layer: Presentation
 * 
 * Input: User click vào gem package
 * Output: Redirect đến Polar checkout URL
 * 
 * Flow:
 * 1. Fetch gem packages từ database (với gateway_price_id)
 * 2. Render packages vào UI với giá theo locale (VND cho vi, USD cho en, etc.)
 * 3. Handle click → gọi Edge Function create-polar-checkout
 * 4. Redirect user đến Polar checkout page
 * 
 * Security Note:
 * - Yêu cầu authentication (access_token)
 * - Validate package_id trước khi gọi Edge Function
 */

// SUPABASE_URL đã được khai báo trong manage_gems_and_language_panel.js (cùng scope)
const PAYMENT_POLL_INTERVAL_MS = 5000;
const PAYMENT_POLL_TIMEOUT_MS = 3 * 60 * 1000;

let pendingPaymentMonitor = null;

function buildPaymentSuccessMessage(gainedGems) {
    const locale = window.state?.locale || 'en';
    return locale === 'vi'
        ? (typeof t === 'function' ? t('payment_success_gems', {default: `Thanh toán thành công. Đã cộng ${gainedGems} gems.`}).replace('{count}', gainedGems) : `Thanh toán thành công. Đã cộng ${gainedGems} gems.`)
        : `Payment successful. ${gainedGems} gems added.`;
}

function syncDisplayedGemsBalance(balance) {
    if (!Number.isFinite(balance)) return;

    state.gemsBalance = balance;
    if (typeof updateUI === 'function') {
        updateUI();
    }

    const panelBalance = document.getElementById('gems-panel-balance');
    const panelTries = document.getElementById('gems-panel-tries');
    if (panelBalance) panelBalance.textContent = balance;
    if (panelTries) panelTries.textContent = Math.max(0, Math.floor(balance / GEM_COST_STANDARD));
}

function clearPendingPaymentMonitor() {
    if (pendingPaymentMonitor?.intervalId) {
        clearInterval(pendingPaymentMonitor.intervalId);
    }
    pendingPaymentMonitor = null;
}

async function getCurrentGemsBalanceSnapshot() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_GEMS_BALANCE' });
        if (response?.success && Number.isFinite(response.balance)) {
            return response.balance;
        }
    } catch (error) {
        console.warn('[getCurrentGemsBalanceSnapshot] Failed:', error);
    }

    return Number.isFinite(state.gemsBalance) ? state.gemsBalance : 0;
}

async function pollPendingPaymentStatus() {
    const monitor = pendingPaymentMonitor;
    if (!monitor) return;

    if (!state.authenticated || (Date.now() - monitor.startedAt) > PAYMENT_POLL_TIMEOUT_MS) {
        clearPendingPaymentMonitor();
        return;
    }

    const latestBalance = await getCurrentGemsBalanceSnapshot();
    if (!Number.isFinite(latestBalance) || latestBalance <= monitor.baselineBalance) {
        return;
    }

    clearPendingPaymentMonitor();
    syncDisplayedGemsBalance(latestBalance);
    showToast(buildPaymentSuccessMessage(latestBalance - monitor.baselineBalance), 'success');
}

function startPendingPaymentMonitor(pkg, baselineBalance) {
    clearPendingPaymentMonitor();

    pendingPaymentMonitor = {
        packageId: pkg.id,
        packageName: pkg.name,
        baselineBalance,
        startedAt: Date.now(),
        intervalId: setInterval(() => {
            void pollPendingPaymentStatus();
        }, PAYMENT_POLL_INTERVAL_MS),
    };

    setTimeout(() => {
        void pollPendingPaymentStatus();
    }, 2000);
}

async function getAuthenticatedAccessToken() {
    try {
        const storageData = await chrome.storage.local.get(['fitly-auth-token']);
        if (!storageData['fitly-auth-token']) return null;

        const parsed = typeof storageData['fitly-auth-token'] === 'string'
            ? JSON.parse(storageData['fitly-auth-token'])
            : storageData['fitly-auth-token'];

        return parsed?.access_token || null;
    } catch (error) {
        console.error('[getAuthenticatedAccessToken] Error reading auth token:', error);
        return null;
    }
}

async function openPolarCheckoutForPackage(pkg) {
    if (!pkg?.id) {
        showToast(t('payment_error_message') || 'Thiếu cấu hình gói thanh toán', 'error');
        return;
    }

    if (!state.authenticated) {
        showToast(t('login_to_try') || 'Vui lòng đăng nhập', 'error');
        return;
    }

    const accessToken = await getAuthenticatedAccessToken();
    if (!accessToken) {
        showToast(t('login_to_try') || 'Vui lòng đăng nhập', 'error');
        return;
    }

    const baselineBalance = await getCurrentGemsBalanceSnapshot();

    try {
        hideGemsPanel();
        showToast(t('opening_checkout') || 'Đang mở trang thanh toán...', 'info');

        const response = await fetch(`${SUPABASE_URL}/functions/v1/create-polar-checkout`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${accessToken}`,
                'x-user-locale': window.state?.locale || 'en',
            },
            body: JSON.stringify({
                package_id: pkg.id,
                locale: window.state?.locale || 'en',
            })
        });

        const data = await response.json().catch(() => null);

        if (!response.ok) {
            throw new Error(data?.message || data?.error || 'Failed to create checkout session');
        }

        if (!data?.url) {
            throw new Error('No checkout URL returned');
        }

        await chrome.tabs.create({ url: data.url });
        startPendingPaymentMonitor(pkg, baselineBalance);
        showToast(t('checkout_opened') || '✅ Đã mở trang thanh toán', 'success');
    } catch (error) {
        console.error('[openPolarCheckoutForPackage] Error:', error);
        clearPendingPaymentMonitor();
        showToast(
            error?.message || t('payment_error_message') || 'Thanh toán lỗi, vui lòng thử lại',
            'error'
        );
    }
}

async function openPolarCheckoutForPackageId(packageId) {
    const packages = await fetchGemPackages();
    const targetPackage = packages.find((pkg) => pkg.id === packageId);

    if (!targetPackage) {
        showToast(t('payment_error_message') || 'Không tìm thấy gói gems phù hợp', 'error');
        return;
    }

    await openPolarCheckoutForPackage(targetPackage);
}

// ============================================================================
// FETCH GEM PACKAGES
// ============================================================================

/**
 * Fetch available gem packages qua background message handler
 * Sidebar không có supabase client → phải gọi qua chrome.runtime.sendMessage
 * @returns {Promise<Array>} List of gem packages
 */
async function fetchGemPackages() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_GEM_PACKAGES' });

        if (!response || !response.success) {
            console.error('[fetchGemPackages] Error:', response?.error || 'No response');
            return [];
        }

        return response.packages || [];
    } catch (error) {
        console.error('[fetchGemPackages] Exception:', error);
        return [];
    }
}

// ============================================================================
// RENDER GEM PACKAGES
// ============================================================================

/**
 * Render gem packages trong UI với giá đồng bộ theo locale
 * @param {Array} packages - List of gem packages
 */
function renderGemPackages(packages) {
    const container = document.querySelector('.gem-packages');
    if (!container) return;

    // Clear existing packages
    container.innerHTML = '';

    // Get current locale
    const locale = window.state?.locale || 'en';
    const { formatCurrency } = window.i18n || {};

    // Package icons
    const icons = {
        50: '<span class="material-symbols-outlined" style="color: #fbc02d;">bolt</span>',
        120: '<span class="material-symbols-outlined" style="color: #fdd835;">auto_awesome</span>',
        250: '<span class="material-symbols-outlined" style="color: #f57c00;">star</span>',
        800: '<span style="font-size: 22px;">👑</span>'
    };

    // Find the package with the best value (lowest price per gem)
    const bestValuePkg = packages.reduce((best, pkg) => {
        const ppg = pkg.price_vnd / pkg.gems;
        return (!best || ppg < best.ppg) ? { id: pkg.id, ppg } : best;
    }, null);

    packages.forEach((pkg) => {
        const isPopular = pkg.gems === 120;
        const isBestValue = bestValuePkg && pkg.id === bestValuePkg.id;
        const icon = icons[pkg.gems] || '<span class="material-symbols-outlined">diamond</span>';

        // STEP 1: Format price theo locale
        let priceText = '';
        if (formatCurrency) {
            priceText = formatCurrency(pkg.price_vnd, locale, true);
        } else {
            priceText = locale === 'vi' ? `${pkg.price_vnd.toLocaleString('vi-VN')}₫` : `$${pkg.price_usd}`;
        }

        // STEP 2: Calculate per-gem price
        const perGemVND = Math.round(pkg.price_vnd / pkg.gems);
        let perGemText = '';
        if (formatCurrency) {
            perGemText = formatCurrency(perGemVND, locale, true);
        } else {
            perGemText = locale === 'vi' ? `${perGemVND.toLocaleString('vi-VN')}₫` : `$${(pkg.price_usd / pkg.gems).toFixed(2)}`;
        }

        const packageEl = document.createElement('button');
        let classes = 'gem-package';
        if (isPopular) classes += ' popular';
        if (isBestValue && !isPopular) classes += ' best-value';
        packageEl.className = classes;
        packageEl.dataset.packageId = pkg.id;
        packageEl.dataset.gems = pkg.gems;

        // STEP 3: Build inner HTML
        const popularBadgeHTML = isPopular ? `
            <div class="popular-badge-container">
                <span class="badge-text" data-i18n="popular">Phổ<br>biến</span>
            </div>
        ` : '';

        const bestValueTagHTML = (isBestValue && !isPopular) ? `
            <div class="best-value-tag" data-i18n="best_value">Tiết kiệm nhất</div>
        ` : '';

        packageEl.innerHTML = `
            ${popularBadgeHTML}
            ${bestValueTagHTML}
            
            <div class="package-icon-wrapper">
                ${icon}
            </div>
            
            <div class="package-info">
                <span class="package-name">${pkg.name}</span>
                <div class="package-gems">
                    ${pkg.gems} <span class="material-symbols-outlined" style="font-size: 13px; margin-left: 2px;">diamond</span>
                    <span class="package-per-gem">· ${perGemText}/${window.t ? window.t('gem_per_try') || '/gem' : '/gem'}</span>
                </div>
            </div>
            
            <span class="package-price">${priceText}</span>
        `;

        packageEl.addEventListener('click', () => handlePurchaseClick(pkg));
        container.appendChild(packageEl);
    });

    // Update i18n strings
    if (window.updateUIStrings) {
        window.updateUIStrings();
    }

    // Update payment note
    const noteEl = document.querySelector('.gems-panel-note');
    if (noteEl) {
        noteEl.setAttribute('data-i18n', 'payment_note');
        if (window.t) {
            noteEl.textContent = window.t('payment_note') || 'Thanh toán an toàn qua Polar.sh';
        }
    }
}

// ============================================================================
// HANDLE PURCHASE
// ============================================================================

/**
 * Handle purchase button click
 * @param {Object} package - Selected gem package
 */
async function handlePurchaseClick(pkg) {
    console.log('[handlePurchaseClick] Package:', pkg);
    await openPolarCheckoutForPackage(pkg);
}

// ============================================================================
// INITIALIZE
// ============================================================================

/**
 * Initialize gem packages
 * Called when gems panel is opened
 */
async function initializeGemPackages() {
    console.log('[initializeGemPackages] Fetching packages...');

    const packages = await fetchGemPackages();

    if (packages.length === 0) {
        console.warn('[initializeGemPackages] No packages found');
        // Show fallback UI
        const container = document.querySelector('.gem-packages');
        if (container) {
            container.innerHTML = '<p style="text-align: center; color: #666;">${typeof t === "function" ? t("no_gem_packages", {default: "Không có gói gems nào khả dụng"}) : "Không có gói gems nào khả dụng"}</p>';
        }
        return;
    }

    console.log('[initializeGemPackages] Found', packages.length, 'packages');
    renderGemPackages(packages);
}

// ============================================================================
// OVERRIDE EXISTING FUNCTIONS
// ============================================================================

/**
 * Override showGemsPanel to fetch packages dynamically
 */
const originalShowGemsPanel = window.showGemsPanel;
window.showGemsPanel = async function () {
    // Call original function
    if (originalShowGemsPanel) {
        originalShowGemsPanel();
    }

    // Initialize packages
    await initializeGemPackages();
};

// ============================================================================
// EXPORTS
// ============================================================================

window.fetchGemPackages = fetchGemPackages;
window.renderGemPackages = renderGemPackages;
window.handlePurchaseClick = handlePurchaseClick;
window.initializeGemPackages = initializeGemPackages;
window.openPolarCheckoutForPackage = openPolarCheckoutForPackage;
window.openPolarCheckoutForPackageId = openPolarCheckoutForPackageId;

console.log('[purchase_gems_handler.js] Loaded');
