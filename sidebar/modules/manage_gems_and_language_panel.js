/**
 * File: manage_gems_and_language_panel.js
 * Purpose: Quản lý Gems panel (mua gems) và Language panel (đổi ngôn ngữ)
 * Layer: Presentation
 *
 * Input: state.gemsBalance, state.locale, state.showGemsPanel, state.showLanguagePanel
 * Output: Hiển thị/ẩn gems và language panels, cập nhật locale + i18n strings
 *
 * Flow:
 * 1. toggleGemsPanel/showGemsPanel/hideGemsPanel → toggle gems panel
 * 2. purchaseGems → mở web app checkout
 * 3. toggleLanguagePanel/changeLanguage → cập nhật locale, lưu preference
 * 4. updateUIStrings → sync toàn bộ DOM với i18n keys
 * 5. updateGemPackagePrices → cập nhật giá theo locale
 */

const SUPABASE_URL = 'https://lluidqwmyxuonvmcansp.supabase.co';
const I18N_FALLBACK_TEXT_ATTR = 'data-i18n-fallback-text';
const I18N_FALLBACK_PLACEHOLDER_ATTR = 'data-i18n-fallback-placeholder';
const I18N_FALLBACK_TITLE_ATTR = 'data-i18n-fallback-title';
const I18N_FALLBACK_ARIA_LABEL_ATTR = 'data-i18n-fallback-aria-label';

function applyDocumentLocale(locale = state.locale) {
    const { SUPPORTED_LOCALES, DEFAULT_LOCALE } = window.i18nHelpers || {};
    const validLocales = SUPPORTED_LOCALES || ['en', 'vi', 'ja', 'ko', 'zh', 'th', 'id', 'es', 'fr'];
    const fallbackLocale = DEFAULT_LOCALE || 'en';
    const resolvedLocale = validLocales.includes(locale) ? locale : fallbackLocale;

    if (document?.documentElement) {
        document.documentElement.lang = resolvedLocale;
    }
}

function getFloatingPanelBackdrop() {
    return document.getElementById('floating-panel-backdrop');
}

function syncFloatingPanelChrome() {
    const gemsPanel = document.getElementById('gems-panel');
    const languagePanel = document.getElementById('language-panel');
    const backdrop = getFloatingPanelBackdrop();
    const hasOpenPanel = Boolean(
        (gemsPanel && !gemsPanel.classList.contains('hidden')) ||
        (languagePanel && !languagePanel.classList.contains('hidden'))
    );

    backdrop?.classList.toggle('hidden', !hasOpenPanel);
    backdrop?.setAttribute('aria-hidden', hasOpenPanel ? 'false' : 'true');
    document.body.classList.toggle('floating-panel-open', hasOpenPanel);
}

function closeFloatingPanels() {
    hideGemsPanel();
    hideLanguagePanel();
}

function initFloatingPanels() {
    const backdrop = getFloatingPanelBackdrop();
    if (!backdrop || backdrop.dataset.initialized === 'true') return;

    backdrop.dataset.initialized = 'true';
    backdrop.addEventListener('click', closeFloatingPanels);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeFloatingPanels();
    });

    syncFloatingPanelChrome();
}

function toggleGemsPanel() {
    const gemsPanel = document.getElementById('gems-panel');
    const languagePanel = document.getElementById('language-panel');
    const profileMenu = document.getElementById('profile-menu');

    if (languagePanel && !languagePanel.classList.contains('hidden')) hideLanguagePanel();
    if (profileMenu && !profileMenu.classList.contains('hidden')) hideProfileMenu();

    if (gemsPanel?.classList.contains('hidden')) window.showGemsPanel();
    else hideGemsPanel();
}

function showGemsPanel() {
    const gemsPanel = document.getElementById('gems-panel');
    const gemsPanelBalance = document.getElementById('gems-panel-balance');
    const gemsPanelTries = document.getElementById('gems-panel-tries');
    if (gemsPanelBalance) gemsPanelBalance.textContent = state.gemsBalance;
    if (gemsPanelTries) gemsPanelTries.textContent = Math.floor(state.gemsBalance / GEM_COST_STANDARD);
    gemsPanel?.classList.remove('hidden');
    state.showGemsPanel = true;
    syncFloatingPanelChrome();
    updateGemPackagePrices(); // Always render prices in current locale when panel opens
}

function hideGemsPanel() {
    document.getElementById('gems-panel')?.classList.add('hidden');
    state.showGemsPanel = false;
    syncFloatingPanelChrome();
}

async function purchaseGems(packageId) {
    if (typeof window.openPolarCheckoutForPackageId === 'function') {
        return window.openPolarCheckoutForPackageId(packageId);
    }

    // FIX: Sidebar không dùng state.session — lấy token từ chrome.storage.local
    if (!state.authenticated) {
        showToast(t('login_to_try'), 'error');
        return;
    }

    // Lấy access_token từ Supabase ChromeStorageAdapter key
    let accessToken;
    try {
        const storageData = await chrome.storage.local.get(['fitly-auth-token']);
        if (storageData['fitly-auth-token']) {
            const parsed = typeof storageData['fitly-auth-token'] === 'string'
                ? JSON.parse(storageData['fitly-auth-token'])
                : storageData['fitly-auth-token'];
            accessToken = parsed?.access_token;
        }
    } catch (e) {
        console.error('[purchaseGems] Error reading auth token:', e);
    }

    if (!accessToken) {
        showToast(t('login_to_try'), 'error');
        return;
    }

    try {
        hideGemsPanel();
        showToast(t('opening_checkout'), 'info');

        // Gọi Edge Function để lấy Checkout URL (Polar)
        const response = await fetch(`${SUPABASE_URL}/functions/v1/create-polar-checkout`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${accessToken}`,
                'x-user-locale': window.state?.locale || 'en',
            },
            body: JSON.stringify({
                package_id: packageId,
                locale: window.state?.locale || 'en',
            })
        });

        const data = await response.json().catch(() => null);

        if (!response.ok) {
            throw new Error(data?.message || data?.error || 'Failed to create checkout session');
        }

        if (data.url) {
            chrome.tabs.create({ url: data.url });
            showToast(t('checkout_opened') || '✅ Đã mở trang thanh toán', 'success');
        } else {
            throw new Error('No checkout URL returned');
        }
    } catch (error) {
        console.error('Checkout error:', error);
        showToast(t('payment_error_message', window.state?.locale) || 'Thanh toán lỗi, vui lòng thử lại', 'error');
    }
}

// ==========================================
// LANGUAGE PANEL
// ==========================================

function toggleLanguagePanel() {
    const languagePanel = document.getElementById('language-panel');
    const gemsPanel = document.getElementById('gems-panel');
    const profileMenu = document.getElementById('profile-menu');

    if (gemsPanel && !gemsPanel.classList.contains('hidden')) hideGemsPanel();
    if (profileMenu && !profileMenu.classList.contains('hidden')) hideProfileMenu();

    if (languagePanel?.classList.contains('hidden')) showLanguagePanel();
    else hideLanguagePanel();
}

function showLanguagePanel() {
    updateLanguageOptions();
    document.getElementById('language-panel')?.classList.remove('hidden');
    state.showLanguagePanel = true;
    syncFloatingPanelChrome();
}

function hideLanguagePanel() {
    document.getElementById('language-panel')?.classList.add('hidden');
    state.showLanguagePanel = false;
    syncFloatingPanelChrome();
}

function updateLanguageOptions() {
    const { LOCALE_INFO, SUPPORTED_LOCALES } = window.i18nHelpers || {};
    const localeInfoFallback = LOCALE_INFO || {
        en: { native: 'English', flag: '🇺🇸' },
        vi: { native: 'Tiếng Việt', flag: '🇻🇳' },
        ja: { native: '日本語', flag: '🇯🇵' },
        ko: { native: '한국어', flag: '🇰🇷' },
        zh: { native: '中文', flag: '🇨🇳' },
        th: { native: 'ไทย', flag: '🇹🇭' },
        id: { native: 'Bahasa Indonesia', flag: '🇮🇩' },
        es: { native: 'Español', flag: '🇪🇸' },
        fr: { native: 'Français', flag: '🇫🇷' },
    };

    document.querySelectorAll('.language-option').forEach(opt => {
        const lang = opt.dataset.lang;
        opt.classList.toggle('active', lang === state.locale);
        const info = localeInfoFallback[lang];
        if (info) {
            const flagEl = opt.querySelector('.lang-flag');
            const nameEl = opt.querySelector('.lang-name');
            if (flagEl) flagEl.textContent = info.flag;
            if (nameEl) nameEl.textContent = info.native;
        }
    });

    const currentLangDisplay = document.getElementById('current-language-display');
    const languageBtn = document.getElementById('language-btn');
    const info = localeInfoFallback[state.locale];
    if (info) {
        if (currentLangDisplay) currentLangDisplay.textContent = `${info.flag} ${info.native}`;
        if (languageBtn) { languageBtn.textContent = info.flag; languageBtn.title = info.native; }
    }
}

async function changeLanguage(locale) {
    const { SUPPORTED_LOCALES, saveLocalePreference } = window.i18nHelpers || {};
    const validLocales = SUPPORTED_LOCALES || ['en', 'vi', 'ja', 'ko', 'zh', 'th', 'id', 'es', 'fr'];
    if (!validLocales.includes(locale)) return;

    state.locale = locale;
    applyDocumentLocale(locale);

    if (saveLocalePreference) {
        await saveLocalePreference(locale);
    } else {
        await chrome.storage.local.set({ extension_locale: locale });
    }

    updateLanguageOptions();
    updateUIStrings();
    await refreshLocalizedViews(); // Re-render dynamic controls/cards/tooltips in new locale
    hideLanguagePanel();

    // Sync header flag button + auth language selector
    if (typeof updateHeaderLanguageDisplay === 'function') updateHeaderLanguageDisplay();

    if (state.authenticated) {
        try {
            await chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', data: { language: locale } });
        } catch (e) { /* ignore */ }
    }

    try {
        window.dispatchEvent(new CustomEvent('fitly:locale-changed', { detail: { locale } }));
    } catch (e) {
        // ignore dispatch failures in restricted runtimes
    }

    showToast('✅ ' + t('changed_to'), 'success');
}

function updateUIStrings() {
    const getLocalizedText = (key, fallbackText = '') => {
        const text = t(key);
        if (!text || text === key) return fallbackText;
        return text;
    };

    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (!key) return;

        // Persist initial static text as fallback for missing keys.
        if (!el.hasAttribute(I18N_FALLBACK_TEXT_ATTR)) {
            const initial = (el.textContent || '').trim();
            if (initial) el.setAttribute(I18N_FALLBACK_TEXT_ATTR, initial);
        }

        const fallbackText = el.getAttribute(I18N_FALLBACK_TEXT_ATTR) || '';
        const text = getLocalizedText(key, fallbackText);
        if (typeof text === 'string' && text.length > 0) el.textContent = text;
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
        const key = el.getAttribute('data-i18n-placeholder');
        if (!key) return;

        if (!el.hasAttribute(I18N_FALLBACK_PLACEHOLDER_ATTR)) {
            const initial = (el.getAttribute('placeholder') || '').trim();
            if (initial) el.setAttribute(I18N_FALLBACK_PLACEHOLDER_ATTR, initial);
        }

        const fallbackPlaceholder = el.getAttribute(I18N_FALLBACK_PLACEHOLDER_ATTR) || '';
        const text = getLocalizedText(key, fallbackPlaceholder);
        if (typeof text === 'string' && text.length > 0) el.setAttribute('placeholder', text);
    });

    document.querySelectorAll('[data-i18n-title]').forEach(el => {
        const key = el.getAttribute('data-i18n-title');
        if (!key) return;

        if (!el.hasAttribute(I18N_FALLBACK_TITLE_ATTR)) {
            const initial = (el.getAttribute('title') || '').trim();
            if (initial) el.setAttribute(I18N_FALLBACK_TITLE_ATTR, initial);
        }

        const fallbackTitle = el.getAttribute(I18N_FALLBACK_TITLE_ATTR) || '';
        const text = getLocalizedText(key, fallbackTitle);
        if (typeof text === 'string' && text.length > 0) {
            el.setAttribute('title', text);
        }
    });

    document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
        const key = el.getAttribute('data-i18n-aria-label');
        if (!key) return;

        if (!el.hasAttribute(I18N_FALLBACK_ARIA_LABEL_ATTR)) {
            const initial = (el.getAttribute('aria-label') || '').trim();
            if (initial) el.setAttribute(I18N_FALLBACK_ARIA_LABEL_ATTR, initial);
        }

        const fallbackAriaLabel = el.getAttribute(I18N_FALLBACK_ARIA_LABEL_ATTR) || '';
        const text = getLocalizedText(key, fallbackAriaLabel);
        if (typeof text === 'string' && text.length > 0) {
            el.setAttribute('aria-label', text);
        }
    });

    if (elements.tryOnBtn && !elements.tryOnBtn.disabled) {
        const triesRemaining = Math.floor(state.gemsBalance / GEM_COST_STANDARD);
        const tries = t('tries_remaining').includes('{tries}')
            ? t('tries_remaining').replace('{tries}', triesRemaining)
            : `${triesRemaining} ${t('tries_remaining')}`;
        if (state.modelImage && state.clothingImage && state.gemsBalance < GEM_COST_STANDARD) {
            elements.tryOnBtn.innerHTML = `💎 ${t('try_on_button.not_enough_gems')}`;
        } else {
            elements.tryOnBtn.innerHTML = `✨ ${t('try_on_button.try_now')} <span class="gem-cost">(${tries})</span>`;
        }
    }
}

async function refreshLocalizedViews() {
    const tasks = [];
    const schedule = (name, fn) => {
        if (typeof fn !== 'function') return;
        tasks.push({ name, fn });
    };

    // Small controls / dynamic chips / tooltips
    schedule('refreshOverlayI18n', window.refreshOverlayI18n);
    schedule('refreshWardrobePageI18n', window.refreshWardrobePageI18n);
    schedule('updateProfileMenuContent', window.updateProfileMenuContent);
    schedule('renderSelectedBubbles', window.renderSelectedBubbles);
    schedule('renderClothingHistory', window.renderClothingHistory);
    schedule('renderOutfitSlotsGrid', window.renderOutfitSlotsGrid);
    schedule('renderResultThumbnails', window.renderResultThumbnails);
    schedule('updateGalleryUI', window.updateGalleryUI);
    schedule('renderCreatedOutfitsList', window.renderCreatedOutfitsList);
    schedule('renderUserModels', window.renderUserModels);
    schedule('refreshOutfitDetailI18n', window.refreshOutfitDetailI18n);
    schedule('refreshShareLookbookI18n', window.refreshShareLookbookI18n);
    schedule('refreshShareResultModalI18n', window.refreshShareResultModalI18n);
    schedule('refreshUploadClothingModalI18n', window.refreshUploadClothingModalI18n);

    const wardrobeSection = document.getElementById('wardrobe-section');
    const wardrobeVisible = wardrobeSection && !wardrobeSection.classList.contains('hidden');
    if (wardrobeVisible) {
        schedule('renderWardrobeGrid', window.renderWardrobeGrid);
        schedule('renderQuickWardrobeCarousel', window.renderQuickWardrobeCarousel);
        schedule('renderAllOutfitsGrid', window.renderAllOutfitsGrid);
    }

    if (state.showGemsPanel && typeof window.initializeGemPackages === 'function') {
        schedule('initializeGemPackages', window.initializeGemPackages);
    } else {
        schedule('updateGemPackagePrices', window.updateGemPackagePrices);
    }

    // Execute sequentially yielding to the main thread to prevent UI freezing
    for (const task of tasks) {
        try {
            task.fn();
            // Yield to event loop to allow browser painting
            await new Promise(resolve => setTimeout(resolve, 0));
        } catch (error) {
            console.warn(`[i18n] Failed to refresh ${task.name}:`, error);
        }
    }
}

function updateGemPackagePrices() {
    const packages = [
        { selector: '[data-package="starter"]', price: 49000 },
        { selector: '[data-package="pro"]', price: 129000 },
        { selector: '[data-package="premium"]', price: 399000 },
    ];
    packages.forEach(pkg => {
        const el = document.querySelector(pkg.selector);
        if (!el) return;
        const priceEl = el.querySelector('.package-price');
        if (priceEl) priceEl.textContent = formatPrice(pkg.price);
        const badgeEl = el.querySelector('.package-badge');
        if (badgeEl) badgeEl.textContent = t('popular');
        const nameEl = el.querySelector('.package-name');
        if (nameEl) {
            const packageKey = pkg.selector.match(/data-package="(\w+)"/)?.[1];
            if (packageKey) nameEl.textContent = t(`${packageKey}_pack`);
        }
    });
}

async function loadLanguagePreference() {
    try {
        const { loadLocalePreference, DEFAULT_LOCALE } = window.i18nHelpers || {};
        if (loadLocalePreference) {
            state.locale = await loadLocalePreference();
        } else {
            // Fallback: check storage then browser language, default to 'en'
            const data = await chrome.storage.local.get('extension_locale');
            state.locale = data.extension_locale || _detectBrowserLocale();
        }
        applyDocumentLocale(state.locale);
        updateUIStrings();
        updateLanguageOptions();
        await refreshLocalizedViews();
        // Sync header flag + auth language display
        if (typeof updateHeaderLanguageDisplay === 'function') updateHeaderLanguageDisplay();
    } catch (e) {
        state.locale = _detectBrowserLocale();
        applyDocumentLocale(state.locale);
        updateGemPackagePrices();
    }
}

/** Detect best supported locale from browser's language list. Fallback: 'en'. */
function _detectBrowserLocale() {
    const { SUPPORTED_LOCALES, DEFAULT_LOCALE } = window.i18nHelpers || {};
    const supported = SUPPORTED_LOCALES || ['en', 'vi', 'ja', 'ko', 'zh', 'th', 'id', 'es', 'fr'];
    const fallback = DEFAULT_LOCALE || 'en';
    const candidates = [
        ...(Array.isArray(navigator.languages) ? navigator.languages : []),
        navigator.language,
    ].filter(Boolean);

    for (const lang of candidates) {
        const base = lang.split('-')[0];
        if (supported.includes(lang)) return lang;
        if (supported.includes(base)) return base;
    }

    return fallback;
}

initFloatingPanels();

// Expose ra window
window.toggleGemsPanel = toggleGemsPanel;
window.showGemsPanel = showGemsPanel;
window.hideGemsPanel = hideGemsPanel;
window.purchaseGems = purchaseGems;
window.toggleLanguagePanel = toggleLanguagePanel;
window.showLanguagePanel = showLanguagePanel;
window.hideLanguagePanel = hideLanguagePanel;
window.updateLanguageOptions = updateLanguageOptions;
window.changeLanguage = changeLanguage;
window.updateUIStrings = updateUIStrings;
window.updateGemPackagePrices = updateGemPackagePrices;
window.loadLanguagePreference = loadLanguagePreference;
