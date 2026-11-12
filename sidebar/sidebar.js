/**
 * File: sidebar.js
 * Purpose: Orchestrator chính - khởi tạo và kết nối tất cả modules
 * Layer: Application
 *
 * Input: Tất cả modules được load qua script tags trong index.html
 * Output: Extension sidebar hoạt động đầy đủ
 *
 * Flow:
 * 1. init() → async orchestrate khởi tạo tất cả modules
 * 2. loadLanguagePreference() → apply locale preference
 * 3. initProfileMenuEvents() → bind profile dropdown events
 * 4. renderCreatedOutfitsList() → hiển thị outfits ban đầu
 *
 * IMPORTANT: File này KHÔNG chứa business logic.
 * Mọi logic đã được tách vào thư mục modules/
 */

// ==========================================
// DEV FLAGS
// ==========================================
const DEV_BYPASS_LOGIN = false; // Đã đổi thành false để bắt buộc login và gọi API thật

// ==========================================
// INIT ORCHESTRATOR
// ==========================================

async function init() {
    // Hiển thị loading ngay lập tức
    showSidebarLoading();

    // CRITICAL FIX: Đăng ký message listeners NGAY LẬP TỨC — TRƯỚC mọi async operations.
    // Lý do: Khi user right-click context menu → sidePanel mở → context_menus.js gửi
    // SHOW_PENDING_CLOTHING retries ở 800ms/2s/4s/6s/8s. Nếu listenForMessages() chỉ
    // được gọi SAU auth check (5s) + data loads (1-3s), tất cả retries đã fire trước khi
    // listener tồn tại → messages bị drop → user không thấy ảnh quần áo.
    listenForMessages();
    listenForStorageChanges();
    setupAuthStateListener();
    // Giá gem lấy từ server (không chặn khởi động)
    refreshGemCostsFromServer();

    if (DEV_BYPASS_LOGIN) {
        console.log('[Fitly] 🧪 DEV_BYPASS_LOGIN enabled — skipping auth UI, showing main content');
        state.gemsBalance = 999;
        hideSidebarLoading();
        showMainContent();
        // IMPORTANT: Still restore auth session silently in background
        // so Edge Function calls use real API instead of mock data.
        // Pass silentMode=true to prevent showAuthSection() from hiding main content if auth fails
        checkAuthState(true).then(() => {
            console.log('[Fitly] 🔑 Background auth restore done, authenticated:', state.authenticated);
            if (!state.authenticated) {
                console.warn('[Fitly] ⚠️ No Supabase session found. Try-on sẽ dùng mock data. Hãy đăng nhập 1 lần để dùng API thật.');
            }
        }).catch(() => {});
    } else {
        // Race: auth check vs 5s timeout
        const authCheckPromise = checkAuthState();
        const timeoutPromise = new Promise(resolve => setTimeout(() => resolve('TIMEOUT'), 5000));
        const result = await Promise.race([authCheckPromise, timeoutPromise]);

        if (result === 'TIMEOUT') {
            console.warn('[Fitly] Auth check timed out, showing auth section');
            hideSidebarLoading();
            showAuthSection();
        }

        // FIX: await authCheckPromise (không phải race result) để đảm bảo auth_token có sẵn
        // trước khi loadUserModels() gọi API Supabase. Nếu auth done rồi thì resolve ngay.
        await authCheckPromise.catch(() => { }); // không bao giờ reject, chỉ đảm bảo auth settle
    }

    // Setup UI interactions FIRST — so login buttons work immediately
    // even if data loads below are slow or hang
    setupEventListeners();
    setupInfiniteScroll();
    initCategoryTabs();
    if (window.initOutfitSlots) initOutfitSlots();
    initMixMatchToggle();
    initTooltipSystem();
    setupMainImageClickHandler();
    initAddWardrobeModal();
    initUploadClothingModal();

    // Khởi tạo các modules — PARALLEL loading for speed
    // Group 1: Independent data loads (run all at once)
    initWardrobe();

    await Promise.all([
        // Models chain: loadUserModels → loadModelImage (dependency)
        loadUserModels().then(() => loadModelImage()),
        // Independent loads — no dependencies between them
        loadSelectedItems(),
        loadRecentClothing(),
    ]);

    // Group 2: Background lazy-loading
    // Do not await these, let them load asynchronously so the UI isn't blocked.
    loadResults().catch(e => console.warn('Background loadResults failed:', e));
    loadHiddenClothingIds().catch(e => console.warn('Background loadHiddenClothingIds failed:', e));
    checkPendingImage().catch(e => console.warn('Background checkPendingImage failed:', e));

    // Group 2: Depends on clothing data being loaded
    await checkPendingClothingImage();
    // NOTE: listenForMessages, listenForStorageChanges, setupAuthStateListener
    // đã được gọi ở đầu init() để không bỏ lỡ messages từ context menu

    // P0-2: Check for recovered try-on from SW restart
    chrome.storage.session.get('fitly_tryon_recovery').then(data => {
        const recovery = data.fitly_tryon_recovery;
        if (recovery?.resultUrl && typeof addResult === 'function') {
            console.log('[Fitly] Applying recovered try-on result:', recovery.tryonId);
            addResult(recovery.resultUrl, null, null, null, recovery.tryonId, {
                status: 'completed',
                completedAt: new Date().toISOString(),
            });
            if (recovery.gemsRemaining !== undefined) {
                state.gemsBalance = recovery.gemsRemaining;
            }
            updateUI();
            showToast(t('tryon_recovery_success'), 'info');
            chrome.storage.session.remove('fitly_tryon_recovery').catch(() => {});
        }
    }).catch(() => {});

    // Add initialization for the new compare slider
    if (window.initializeCompareSlider) {
        window.initializeCompareSlider();
    }

    // Cleanup expired image cache
    if (window.imageCache) {
        window.imageCache.cleanupExpiredCache();
    }

    // CSP-compliant: error handlers cho static images
    document.querySelectorAll('img.social-icon-img').forEach(img => {
        img.addEventListener('error', function () {
            this.style.display = 'none';
        }, { once: true });
    });

    // Render danh sách outfits đã tạo — SAU khi auth đã done
    // để GET_OUTFITS có auth token và fetch từ Supabase thay vì fallback local
    renderCreatedOutfitsList();

    console.log('[Fitly] Sidebar initialized successfully with modular architecture');
}

// ==========================================
// START APPLICATION
// ==========================================

async function bootstrapSidebar() {
    initProfileMenuEvents();
    await loadLanguagePreference();
    // Init provider settings panel — must run before init() so UI is ready
    if (window.initProviderSettings) {
        initProviderSettings().catch(e => console.warn('[Fitly] initProviderSettings failed:', e));
    }
    await init();
}

bootstrapSidebar().catch((error) => {
    console.error('[Fitly] Sidebar bootstrap failed:', error);
    hideSidebarLoading();
    showAuthSection();
});
