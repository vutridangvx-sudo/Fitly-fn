/**
 * File: manage_auth_and_profile.js
 * Purpose: Xác thực người dùng, hiển thị auth/main/loading sections, profile menu
 * Layer: Application
 *
 * Input: Messages từ service worker (GET_AUTH_STATE, LOGOUT, SOCIAL_LOGIN)
 * Output: Cập nhật state.user, state.profile, state.gemsBalance; điều hướng UI sections
 *
 * Flow:
 * 1. checkAuthState → gọi service worker → update state → showMainContent/showAuthSection
 * 2. showSidebarLoading / hideSidebarLoading / showAuthSection / showMainContent
 * 3. updateUI → sync toàn bộ DOM với state
 * 4. toggleProfileMenu / updateProfileMenuContent → dropdown profile
 * 5. setupAuthStateListener → lắng nghe storage changes
 */

function showSidebarLoading() {
    elements.sidebarLoadingSection?.classList.remove('hidden');
    elements.authSection?.classList.add('hidden');
    elements.mainContent?.classList.add('hidden');
}

function hideSidebarLoading() {
    elements.sidebarLoadingSection?.classList.add('hidden');
}

function restoreRegisterConfirmationDefault() {
    const confirmationCheckbox = document.getElementById('register-send-confirmation-email');
    if (confirmationCheckbox) {
        confirmationCheckbox.checked = true;
    }
}

function showAuthSection() {
    hideSidebarLoading();
    elements.authSection?.classList.remove('hidden');
    elements.mainContent?.classList.add('hidden');
    restoreRegisterConfirmationDefault();
    // Hide profile avatar button + gems when on auth screen (guest)
    document.querySelector('.profile-wrapper')?.classList.add('guest-hidden');
    document.getElementById('gems-display')?.classList.add('hidden');
    // Update auth language selector display
    updateHeaderLanguageDisplay();
}

function showMainContent() {
    hideSidebarLoading();
    elements.authSection?.classList.add('hidden');
    elements.mainContent?.classList.remove('hidden');
    // Show profile avatar button + gems when logged in
    document.querySelector('.profile-wrapper')?.classList.remove('guest-hidden');
    document.getElementById('gems-display')?.classList.remove('hidden');
}

function getUserAvatarUrl() {
    if (state.profile?.avatar_url) return state.profile.avatar_url;
    const meta = state.user?.user_metadata || {};
    const identity = state.user?.identities?.[0]?.identity_data || {};
    return meta.avatar_url || meta.picture || meta.avatar || identity.avatar_url || identity.picture || null;
}

function _getDuplicateTryOnSelectionState() {
    if (typeof window.getDuplicateTryOnSelectionInfo !== 'function') {
        return { isDuplicate: false, existingResult: null, reason: null, itemCount: state.selectedItems?.length || 0 };
    }

    try {
        return window.getDuplicateTryOnSelectionInfo(state.selectedItems, {
            modelImage: state.modelImage || null,
        });
    } catch (error) {
        console.warn('[Fitly] Failed to resolve duplicate try-on selection:', error);
        return { isDuplicate: false, existingResult: null, reason: null, itemCount: state.selectedItems?.length || 0 };
    }
}

function _buildDuplicateTryOnWarningText(duplicateInfo) {
    const itemCount = duplicateInfo?.itemCount || state.selectedItems?.length || 0;
    if (itemCount > 1) {
        return t('try_on_button.duplicate_notice_multi', {
            count: itemCount,
            default: `Tổ hợp ${itemCount} món đồ với ảnh mẫu hiện tại đã được thử rồi. Đổi item hoặc đổi mẫu để tạo kết quả mới.`,
        });
    }

    return t('try_on_button.duplicate_notice_single', {
        default: 'Item đã chọn với ảnh mẫu hiện tại đã được thử rồi. Đổi item hoặc đổi mẫu để tạo kết quả mới.',
    });
}

async function checkAuthState(silentMode = false) {
    const _ts = new Date().toISOString();
    console.log('[DEBUG-SIDEBAR-AUTH] ========== checkAuthState START ==========');
    console.log('[DEBUG-SIDEBAR-AUTH] Timestamp:', _ts);
    console.log('[DEBUG-SIDEBAR-AUTH] state.authenticated (before):', state.authenticated);

    // DEBUG_AUTH removed — was blocking ~200ms unnecessarily

    // STEP 0: Proactive — yêu cầu background refresh token nếu gần hết hạn
    let tokenPreCheckFailed = false;
    try {
        const ensureResult = await chrome.runtime.sendMessage({ type: 'ENSURE_FRESH_TOKEN' });
        console.log('[DEBUG-SIDEBAR-AUTH] ENSURE_FRESH_TOKEN result:', JSON.stringify(ensureResult));
        if (ensureResult && !ensureResult.success) {
            console.warn('[DEBUG-SIDEBAR-AUTH] ⚠️ ENSURE_FRESH_TOKEN failed — token may be expired');
            tokenPreCheckFailed = true;
        } else if (ensureResult?.notLoggedIn) {
            // User chưa login — bình thường, không phải lỗi
            console.log('[DEBUG-SIDEBAR-AUTH] ENSURE_FRESH_TOKEN: user not logged in (normal)');
        }
    } catch (ensureErr) {
        console.warn('[DEBUG-SIDEBAR-AUTH] ENSURE_FRESH_TOKEN error:', ensureErr.message);
        // Network/SW error — don't block, let GET_AUTH_STATE handle it
    }

    try {
        console.log('[DEBUG-SIDEBAR-AUTH] Sending GET_AUTH_STATE...');
        const sendStart = Date.now();
        const response = await chrome.runtime.sendMessage({ type: 'GET_AUTH_STATE' });
        const sendTime = Date.now() - sendStart;
        console.log('[DEBUG-SIDEBAR-AUTH] GET_AUTH_STATE response in', sendTime, 'ms');
        console.log('[DEBUG-SIDEBAR-AUTH] response.success:', response?.success);
        console.log('[DEBUG-SIDEBAR-AUTH] response.authenticated:', response?.authenticated);
        console.log('[DEBUG-SIDEBAR-AUTH] response.tokenExpired:', response?.tokenExpired || false);
        console.log('[DEBUG-SIDEBAR-AUTH] response.user?.id:', response?.user?.id || 'N/A');
        console.log('[DEBUG-SIDEBAR-AUTH] response.gemsBalance:', response?.gemsBalance);
        console.log('[DEBUG-SIDEBAR-AUTH] response.offline:', response?.offline || false);

        if (response?.success && response.authenticated) {
            const wasUnauthenticated = !state.authenticated;
            console.log('[DEBUG-SIDEBAR-AUTH] ✅ Authenticated! wasUnauthenticated:', wasUnauthenticated);
            state.authenticated = true;
            state.user = response.user;
            state.profile = response.profile;
            state.gemsBalance = response.gemsBalance || response.profile?.gems_balance || 0;
            updateUI();
            showMainContent();

            // Reload cloud data in parallel (non-blocking) — don't await to avoid slow login UX
            const noModelLoaded = !state.modelImage && state.userModels.length === 0;
            if (wasUnauthenticated || noModelLoaded) {
                console.log('[SIDEBAR-AUTH] Reloading user data from cloud (parallel)...');
                const reloadTasks = [];
                if (typeof window.loadUserModels === 'function') {
                    reloadTasks.push(
                        window.loadUserModels()
                            .then(() => typeof window.loadModelImage === 'function' && window.loadModelImage())
                            .catch(() => { })
                    );
                }
                if (typeof window.loadRecentClothing === 'function') {
                    reloadTasks.push(window.loadRecentClothing().catch(() => { }));
                }
                if (typeof window.loadResults === 'function') {
                    reloadTasks.push(window.loadResults().catch(() => { }));
                }
                // FIX: Restore selectedItems from storage after login.
                // When user selects a category (e.g. "outfit") in the picker before login,
                // toggleClothingSelection saves it to chrome.storage.local. But checkAuthState
                // NOT-authenticated may have cleared state.selectedItems in memory during the
                // init race. Re-loading from storage ensures the user's pre-login selection
                // (with correct category) is preserved after login completes.
                if (typeof window.loadSelectedItems === 'function') {
                    reloadTasks.push(window.loadSelectedItems().catch(() => { }));
                }
                // Fire all data loads in parallel
                Promise.all(reloadTasks).then(() => {
                    if (typeof window.initMixMatchToggle === 'function') window.initMixMatchToggle();
                    if (typeof window.renderCreatedOutfitsList === 'function') window.renderCreatedOutfitsList();
                    // FIX: Also check for pending clothing image that might have been
                    // captured via context menu before login but not yet processed.
                    if (typeof window.checkPendingClothingImage === 'function') {
                        window.checkPendingClothingImage().catch(() => { });
                    }
                    console.log('[SIDEBAR-AUTH] Cloud data reload complete');
                });
            }
        } else {
            console.log('[DEBUG-SIDEBAR-AUTH] ❌ Not authenticated', silentMode ? '(silent mode — keeping UI)' : '— showing auth section');
            console.log('[DEBUG-SIDEBAR-AUTH] Full response:', JSON.stringify(response));
            state.authenticated = false;
            state.user = null;
            state.profile = null;

            // In silent mode (DEV_BYPASS_LOGIN), don't reset UI state or show auth section
            if (!silentMode) {
                state.gemsBalance = 0;
                state.userModels = [];
                state.modelImage = null;
                state.selectedModelId = null;
                state.defaultModelId = null;
                state.clothingImage = null;
                state.selectedItems = [];
                state.recentClothing = [];
                state.results = [];
                state.savedOutfitTryOnResults = [];
                state.nextResultId = 1;
                state.resultImage = null;
                state.hiddenOutfitIds = [];
                updateUI();
                showAuthSection();
                // Hide data-dependent sections to prevent stale views
                const outfitsSection = document.getElementById('created-outfits-list-section');
                if (outfitsSection) outfitsSection.classList.add('hidden');
                const outfitsList = document.getElementById('created-outfits-list');
                if (outfitsList) outfitsList.innerHTML = '';
                const modelsGrid = document.getElementById('user-models-grid');
                if (modelsGrid) modelsGrid.innerHTML = '';
                const quickCarousel = document.getElementById('quick-wardrobe-carousel');
                if (quickCarousel) quickCarousel.innerHTML = '';
                // Hide standalone carousel section
                const carouselSection = document.getElementById('quick-wardrobe-section');
                if (carouselSection) carouselSection.classList.add('hidden');
                const resultSection = document.getElementById('inline-result-section');
                if (resultSection) resultSection.classList.add('hidden');
                if (typeof updateGalleryUI === 'function') updateGalleryUI();
            }
        }
    } catch (error) {
        console.error('[DEBUG-SIDEBAR-AUTH] ❌ checkAuthState EXCEPTION:', error);
        console.error('[DEBUG-SIDEBAR-AUTH] Error name:', error.name, '| message:', error.message);
        console.error('[DEBUG-SIDEBAR-AUTH] Stack:', error.stack);
        showAuthSection();
    }
    console.log('[DEBUG-SIDEBAR-AUTH] ========== checkAuthState END ==========');
}

function updateUI() {
    // Auth visibility
    if (!state.authenticated && !elements.mainContent?.classList.contains('hidden')) {
        // guest mode oke
    }

    // Gems display
    if (elements.gemsCount) elements.gemsCount.textContent = state.gemsBalance;
    if (elements.gemsDisplay) {
        elements.gemsDisplay.style.display = (state.authenticated || state.gemsBalance > 0) ? '' : 'none';
    }

    // Profile button
    if (elements.profileBtn) {
        const avatarUrl = getUserAvatarUrl();
        const displayName = state.profile?.full_name || state.user?.email || 'G';
        const initial = displayName.charAt(0).toUpperCase();
        if (state.authenticated && avatarUrl) {
            elements.profileBtn.innerHTML = `<div class="profile-avatar-container"><img class="avatar-img" src="${avatarUrl}" alt="Avatar" data-avatar-fallback="true"><div class="avatar-fallback" style="display:none;">${initial}</div></div>`;
            const avatarImg = elements.profileBtn.querySelector('img[data-avatar-fallback]');
            if (avatarImg) {
                avatarImg.addEventListener('error', function () {
                    this.style.display = 'none';
                    if (this.nextElementSibling) this.nextElementSibling.style.display = 'flex';
                }, { once: true });
            }
        } else if (state.authenticated) {
            elements.profileBtn.innerHTML = `<div class="profile-avatar-container"><div class="avatar-fallback">${initial}</div></div>`;
        } else {
            elements.profileBtn.innerHTML = `<div class="profile-avatar-container"><div class="avatar-fallback" style="background:#e5e7eb;color:#9ca3af;"><span class="material-symbols-outlined" style="font-size:18px;">person</span></div></div>`;
        }
    }

    // Model image
    console.log('[UpdateUI] model section check:', {
        hasModelImageEl: !!elements.modelImage,
        hasPlaceholderEl: !!elements.modelPlaceholder,
        hasContainerEl: !!elements.modelImageContainer,
        stateModelImage: state.modelImage ? (state.modelImage.slice(0, 50) + '...') : 'null'
    });
    if (elements.modelImage && elements.modelPlaceholder && elements.modelImageContainer) {
        if (state.modelImage) {
            const resolvedModelSrc = typeof window.resolveModelDisplayUrl === 'function'
                ? window.resolveModelDisplayUrl(state.modelImage)
                : state.modelImage;
            // Reset CORS-fix flags khi src thay đổi (cùng pattern với clothing image)
            const modelSrcChanged = elements.modelImage.src !== resolvedModelSrc;
            if (modelSrcChanged) {
                delete elements.modelImage.dataset.errorBound;
                delete elements.modelImage.dataset.fixed;
            }
            elements.modelImage.src = resolvedModelSrc;
            elements.modelImage.setAttribute('referrerpolicy', 'no-referrer');
            elements.modelImage.classList.remove('hidden');
            elements.modelPlaceholder.classList.add('hidden');
            elements.modelImageContainer.classList.add('has-image');
            renderMainImageActions();
            if (typeof window.syncModelImagePanState === 'function') {
                window.syncModelImagePanState();
            }
            console.log('[UpdateUI] ✅ Model image rendered. src length =', state.modelImage.length);
            // Error handler cho ảnh model — re-attach khi src thay đổi
            if (!elements.modelImage.dataset.errorBound) {
                elements.modelImage.dataset.errorBound = 'true';
                elements.modelImage.addEventListener('error', function () {
                    console.error('[UpdateUI] ❌ Model image FAILED to load! src =', this.src?.slice(0, 80));
                    if (window.fixBrokenImage) fixBrokenImage(this);
                }, { once: true });
            }
        } else {
            elements.modelImage.classList.add('hidden');
            elements.modelPlaceholder.classList.remove('hidden');
            elements.modelImageContainer.classList.remove('has-image');
            if (typeof window.syncModelImagePanState === 'function') {
                window.syncModelImagePanState();
            }
            removeMainImageActions();
            console.log('[UpdateUI] ℹ️ No model image - showing placeholder');
        }
    } else {
        console.warn('[UpdateUI] ⚠️ Model image elements NOT FOUND in DOM!', {
            modelImage: elements.modelImage,
            placeholder: elements.modelPlaceholder,
            container: elements.modelImageContainer
        });
    }

    // Clothing / selected items display
    if (typeof window.renderSelectedBubbles === 'function') {
        window.renderSelectedBubbles();
    }

    // Outfit slots grid — sync 5 category slots with state.selectedItems
    if (typeof window.renderOutfitSlotsGrid === 'function') {
        window.renderOutfitSlotsGrid();
    }

    // Clothing image (legacy)
    if (elements.clothingImage && elements.clothingPlaceholder && elements.clothingImageContainer) {
        const clearBtn = document.getElementById('clear-clothing-selection-btn');
        const addToWardrobeBtn = document.getElementById('add-clothing-to-wardrobe-btn');

        // Continue styling mode: ẩn vùng upload clothing, chỉ hiện outfit slots grid
        // Reset khi user chọn item mới (clothingImage có giá trị)
        if (state.continueStylingMode) {
            if (state.clothingImage) {
                // User đã chọn item → thoát continue styling mode, hiện lại container
                state.continueStylingMode = false;
                elements.clothingImageContainer.classList.remove('hidden');
            } else {
                // Vẫn đang ở mode phối tiếp → ẩn container
                elements.clothingImageContainer.classList.add('hidden');
            }
        }

        if (state.clothingImage) {
            // Use cached CORS-proxied data URL if available
            const primaryItem = state.selectedItems.find(i => i.imageUrl === state.clothingImage);
            const displaySrc = primaryItem?._cachedDataUrl || state.clothingImage;
            const sourceUrl = primaryItem?.sourceUrl || state.clothingSourceUrl || null;

            // Reset CORS-fix flags khi src thay đổi để error handler có thể fire lại
            const srcChanged = elements.clothingImage.src !== displaySrc;
            if (srcChanged) {
                delete elements.clothingImage.dataset.errorBound;
                delete elements.clothingImage.dataset.fixed;
            }
            elements.clothingImage.src = displaySrc;
            elements.clothingImage.setAttribute('referrerpolicy', 'no-referrer');
            if (sourceUrl) {
                elements.clothingImage.dataset.sourceUrl = sourceUrl;
            } else {
                delete elements.clothingImage.dataset.sourceUrl;
            }
            elements.clothingImage.classList.remove('hidden');
            elements.clothingPlaceholder.classList.add('hidden');
            if (clearBtn) clearBtn.classList.remove('hidden');
            // Check if this item is already in wardrobe → hide add button / show saved state
            const wardrobeTarget = primaryItem || state.clothingImage;
            const isInWardrobe = typeof window.isTrackedItemSavedToWardrobe === 'function'
                ? window.isTrackedItemSavedToWardrobe(wardrobeTarget)
                : (state.recentClothing || []).some((item) => item?.saved === true && item.imageUrl === state.clothingImage);
            if (addToWardrobeBtn) {
                if (isInWardrobe) {
                    addToWardrobeBtn.classList.add('hidden');
                } else {
                    addToWardrobeBtn.classList.remove('hidden');
                }
            }
            // Error handler cho ảnh clothing — re-attach mỗi khi src thay đổi
            if (!elements.clothingImage.dataset.errorBound) {
                elements.clothingImage.dataset.errorBound = 'true';
                elements.clothingImage.addEventListener('error', function () {
                    if (window.fixBrokenImage) fixBrokenImage(this);
                }, { once: true });
            }
            // Proactively proxy external images via service worker
            if (displaySrc.startsWith('http') && window.fetchImageViaBackground) {
                fetchImageViaBackground(displaySrc, sourceUrl).then(dataUrl => {
                    if (dataUrl && elements.clothingImage) {
                        elements.clothingImage.src = dataUrl;
                        elements.clothingImage.dataset.fixed = 'true';
                        // Cache result to avoid re-fetching
                        if (primaryItem) primaryItem._cachedDataUrl = dataUrl;
                    }
                }).catch(() => {});
            }
        } else {
            elements.clothingImage.classList.add('hidden');
            elements.clothingPlaceholder.classList.remove('hidden');
            if (clearBtn) clearBtn.classList.add('hidden');
            if (addToWardrobeBtn) addToWardrobeBtn.classList.add('hidden');
        }
    }

    // Try-on button state
    if (elements.tryOnBtn) {
        const hasModel = !!state.modelImage;
        const hasClothing = state.selectedItems.length > 0;
        const hasGems = state.gemsBalance >= GEM_COST_STANDARD;
        const triesRemaining = Math.max(0, Math.floor(state.gemsBalance / GEM_COST_STANDARD));
        const duplicateTryOnInfo = (hasModel && hasClothing)
            ? _getDuplicateTryOnSelectionState()
            : { isDuplicate: false };
        const duplicateWarning = elements.duplicateTryOnWarning || document.getElementById('duplicate-tryon-warning');
        const duplicateWarningText = elements.duplicateTryOnWarningText || document.getElementById('duplicate-tryon-warning-text');

        const currentSelectionKey = state.modelImage + '|' + state.selectedItems.map(i => i.id || i.imageUrl).join(',');
        if (window._lastSelectionKey !== currentSelectionKey) {
            window._pendingDuplicateRetry = false;
            window._lastSelectionKey = currentSelectionKey;
        }

        const isPendingRetry = window._pendingDuplicateRetry === true;

        elements.tryOnBtn.disabled = !hasModel || !hasClothing || !hasGems || state.isProcessing;
        elements.tryOnBtn.classList.toggle('is-duplicate-selection', !!duplicateTryOnInfo.isDuplicate && !isPendingRetry);

        if (duplicateWarning) {
            duplicateWarning.classList.toggle('hidden', !duplicateTryOnInfo.isDuplicate || isPendingRetry);
        }
        if (duplicateWarningText) {
            duplicateWarningText.textContent = (duplicateTryOnInfo.isDuplicate && !isPendingRetry)
                ? _buildDuplicateTryOnWarningText(duplicateTryOnInfo)
                : '';
        }

        if (state.isProcessing) {
            elements.tryOnBtn.innerHTML = `<span class="btn-spinner"></span> ${t('processing')}...`;
        } else if (!hasModel || !hasClothing) {
            const btnText = state.mixMatchMode ? t('try_on_button.already_tried_mix_match', { default: 'Phối đồ' }) : t('try_on_button.try_now');
            elements.tryOnBtn.innerHTML = `✨ ${btnText} <span class="gem-cost">(${triesRemaining} ${t('tries_remaining')})</span>`;
            elements.tryOnBtn.classList.remove('confirm-retry-btn');
        } else if (!hasGems) {
            elements.tryOnBtn.innerHTML = `💎 ${t('try_on_button.not_enough_gems')}`;
            elements.tryOnBtn.classList.remove('confirm-retry-btn');
        } else if (state.mixMatchMode) {
            const btnText = t('try_on_button.already_tried_mix_match', { default: 'Phối đồ' });
            elements.tryOnBtn.innerHTML = `✨ ${btnText} <span class="gem-cost">(${triesRemaining} ${t('tries_remaining')})</span>`;
            elements.tryOnBtn.classList.remove('confirm-retry-btn');
        } else if (duplicateTryOnInfo.isDuplicate && !isPendingRetry) {
            const btnText = t('try_on_button.already_tried_combo', { default: 'Đã thử combo này' });
            elements.tryOnBtn.innerHTML = `↺ ${btnText}`;
            elements.tryOnBtn.classList.remove('confirm-retry-btn');
        } else if (isPendingRetry) {
            elements.tryOnBtn.innerHTML = `✨ ${t('try_on_button.confirm_retry', { default: 'Try again anyway' })}`;
            elements.tryOnBtn.classList.add('confirm-retry-btn');
        } else {
            elements.tryOnBtn.innerHTML = `✨ ${t('try_on_button.try_now')} <span class="gem-cost">(${triesRemaining} ${t('tries_remaining')})</span>`;
            elements.tryOnBtn.classList.remove('confirm-retry-btn');
        }
    }

    // Result section
    if (elements.resultCount) {
        elements.resultCount.textContent = `${state.results.length} ${t('results').toLowerCase()}`;
    }

}

// ==========================================
// SOCIAL LOGIN
// ==========================================

let _socialLoginInProgress = false;

/**
 * handleGoogleSignInFromSidebar — Sidebar Google login using GOOGLE_SIGN_IN handler
 * Uses the same proven handler as popup/auth-expired overlay (auth_handlers.js)
 * instead of SOCIAL_LOGIN (auth_social.js) which has a separate code path.
 */
async function handleGoogleSignInFromSidebar() {
    if (_socialLoginInProgress) {
        console.log('[handleGoogleSignInFromSidebar] Already in progress, ignoring duplicate click');
        return;
    }
    _socialLoginInProgress = true;
    const resetTimer = setTimeout(() => { _socialLoginInProgress = false; }, 30000);

    try {
        // Debug: log redirect URL to help diagnose extension ID issues
        const redirectUrl = typeof chrome?.identity?.getRedirectURL === 'function'
            ? chrome.identity.getRedirectURL()
            : 'N/A';
        console.log('[handleGoogleSignInFromSidebar] Extension ID:', chrome.runtime.id);
        console.log('[handleGoogleSignInFromSidebar] Redirect URL:', redirectUrl);
        console.log('[handleGoogleSignInFromSidebar] ⚠️ Redirect URL MUST be in Supabase Dashboard > Authentication > URL Configuration > Redirect URLs');

        showToast(t('opening_login', { provider: 'Google' }), 'info');
        const response = await chrome.runtime.sendMessage({ type: 'GOOGLE_SIGN_IN' });
        if (response?.success) {
            await checkAuthState();
            showToast(t('login_success'), 'success');
        } else {
            console.error('[handleGoogleSignInFromSidebar] Failed:', response?.error);
            showToast(response?.error || t('login_error'), 'error');
        }
    } catch (error) {
        console.error('[handleGoogleSignInFromSidebar] Exception:', error);
        showToast(t('login_error'), 'error');
    } finally {
        clearTimeout(resetTimer);
        _socialLoginInProgress = false;
    }
}

async function handleSocialLogin(provider) {
    // Guard: chặn bấm nhiều lần → nhiều tab login
    if (_socialLoginInProgress) {
        console.log('[handleSocialLogin] Already in progress, ignoring duplicate click');
        return;
    }
    _socialLoginInProgress = true;
    // Safety reset sau 10s phòng trường hợp flow bị treo
    const resetTimer = setTimeout(() => { _socialLoginInProgress = false; }, 10000);

    try {
        showToast(t('opening_login', { provider: provider.charAt(0).toUpperCase() + provider.slice(1) }), 'info');
        const response = await chrome.runtime.sendMessage({ type: 'SOCIAL_LOGIN', data: { provider } });
        if (response?.success) {
            await checkAuthState();
            showToast(t('login_success'), 'success');
        } else {
            showToast(response?.error || t('login_error'), 'error');
        }
    } catch (error) {
        console.error('[Fitly] Social login error:', error);
        showToast(t('login_error'), 'error');
    } finally {
        clearTimeout(resetTimer);
        _socialLoginInProgress = false;
    }
}

async function handleLogout() {
    if (!confirm('Bạn có chắc chắn muốn đăng xuất?')) return;
    showLoading(true, 'Đang đăng xuất...');
    try {
        const response = await chrome.runtime.sendMessage({ type: 'LOGOUT' });
        if (response?.success) {
            state.authenticated = false;
            state.user = null;
            state.profile = null;
            state.gemsBalance = 0;
            // Clear results để tránh leak data giữa các user
            state.results = [];
            state.savedOutfitTryOnResults = [];
            state.nextResultId = 1;
            state.resultImage = null;
            // Clear all user-specific data to prevent stale views
            state.modelImage = null;
            state.clothingImage = null;
            state.selectedItems = [];
            state.userModels = [];
            state.defaultModelId = null;
            state.selectedModelId = null;
            state.recentClothing = [];
            state.hiddenOutfitIds = [];
            state.showHiddenOutfits = false;
            try {
                await chrome.storage.local.remove('fitly_results');
            } catch (_) { /* ignore storage error */ }
            showAuthSection();
            updateUI();
            updateGalleryUI();
            // Hide created outfits section and clear its content
            const outfitsSection = document.getElementById('created-outfits-list-section');
            if (outfitsSection) outfitsSection.classList.add('hidden');
            const outfitsList = document.getElementById('created-outfits-list');
            if (outfitsList) outfitsList.innerHTML = '';
            // Clear user models grid
            const modelsGrid = document.getElementById('user-models-grid');
            if (modelsGrid) modelsGrid.innerHTML = '';
            // Clear quick wardrobe carousel and hide standalone section
            const quickCarousel = document.getElementById('quick-wardrobe-carousel');
            if (quickCarousel) quickCarousel.innerHTML = '';
            const carouselSection = document.getElementById('quick-wardrobe-section');
            if (carouselSection) carouselSection.classList.add('hidden');
            // Clear inline result section
            const resultSection = document.getElementById('inline-result-section');
            if (resultSection) resultSection.classList.add('hidden');
            showToast(t('logout_success', window.state?.locale) || 'Đã đăng xuất thành công', 'info');
        } else {
            showToast(response?.error || t('logout_error', window.state?.locale) || 'Lỗi khi đăng xuất', 'error');
        }
    } catch (error) {
        showToast(t('logout_error', window.state?.locale) || 'Lỗi khi đăng xuất', 'error');
    } finally {
        showLoading(false);
        document.getElementById('profile-menu')?.classList.add('hidden');
    }
}

// ==========================================
// PROFILE MENU
// ==========================================

function toggleProfileMenu() {
    const menu = document.getElementById('profile-menu');
    const gemsPanel = document.getElementById('gems-panel');
    const languagePanel = document.getElementById('language-panel');
    if (!menu) return;

    if (gemsPanel && !gemsPanel.classList.contains('hidden')) hideGemsPanel();
    if (languagePanel && !languagePanel.classList.contains('hidden')) hideLanguagePanel();

    if (menu.classList.contains('hidden')) {
        updateProfileMenuContent();
        menu.classList.remove('hidden');
        setTimeout(() => document.addEventListener('click', closeProfileMenuOnOutsideClick), 10);
    } else {
        hideProfileMenu();
    }
}

function closeProfileMenuOnOutsideClick(e) {
    const menu = document.getElementById('profile-menu');
    if (menu && !menu.contains(e.target) && !elements.profileBtn?.contains(e.target)) {
        menu.classList.add('hidden');
        document.removeEventListener('click', closeProfileMenuOnOutsideClick);
    }
}

function hideProfileMenu() {
    document.getElementById('profile-menu')?.classList.add('hidden');
    document.removeEventListener('click', closeProfileMenuOnOutsideClick);
}

async function updateProfileMenuContent() {
    const avatar = document.getElementById('menu-avatar');
    const username = document.getElementById('menu-username');
    const email = document.getElementById('menu-email');
    const cacheSize = document.getElementById('menu-cache-size');
    const currentLangCode = document.getElementById('current-lang-code');

    const avatarUrl = getUserAvatarUrl();
    const displayName = state.profile?.full_name || state.user?.email || 'Guest';
    const initial = displayName.charAt(0).toUpperCase();

    if (avatar) {
        if (state.authenticated && avatarUrl) {
            avatar.innerHTML = `<img src="${avatarUrl}" alt="Avatar" data-avatar-fallback="true"><div style="display:none;">${initial}</div>`;
            avatar.querySelector('img[data-avatar-fallback]')?.addEventListener('error', function () {
                this.style.display = 'none';
                if (this.nextElementSibling) this.nextElementSibling.style.display = 'flex';
            }, { once: true });
        } else {
            avatar.innerHTML = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${state.authenticated ? 'linear-gradient(135deg,#f97316,#ec4899)' : '#eee'};color:${state.authenticated ? 'white' : '#999'};">${state.authenticated ? initial : '<span class="material-symbols-outlined">person</span>'}</div>`;
        }
    }

    if (username) username.textContent = state.authenticated ? (state.profile?.full_name || state.user?.email?.split('@')[0]) : t('guest');
    if (email) {
        email.textContent = state.authenticated ? (state.user?.email || '') : t('not_signed_in');
    }

    const langFlags = { vi: '🇻🇳', en: '🇺🇸', ja: '🇯🇵', ko: '🇰🇷', zh: '🇨🇳', th: '🇹🇭', id: '🇮🇩', es: '🇪🇸', fr: '🇫🇷' };
    if (currentLangCode) { currentLangCode.textContent = langFlags[state.locale] || state.locale.toUpperCase(); currentLangCode.style.fontSize = '20px'; }
    // Update header language flag button
    updateHeaderLanguageDisplay();

    document.querySelectorAll('.auth-only').forEach(el => {
        el.style.display = state.authenticated ? 'flex' : 'none';
    });
    document.querySelectorAll('.guest-only').forEach(el => {
        el.style.display = state.authenticated ? 'none' : 'flex';
    });

    if (cacheSize && window.imageCache && state.authenticated) {
        try {
            const stats = await window.imageCache.getCacheStats();
            cacheSize.textContent = `${stats.totalSizeMB} MB`;
        } catch (e) { cacheSize.textContent = '0 MB'; }
    }
}

function initProfileMenuEvents() {
    document.getElementById('menu-language')?.addEventListener('click', () => { toggleLanguagePanel(); hideProfileMenu(); });
    document.getElementById('menu-webapp')?.addEventListener('click', () => { chrome.tabs.create({ url: (typeof WEB_APP_BASE_URL !== 'undefined' ? WEB_APP_BASE_URL : 'https://fitly.app') }); hideProfileMenu(); });
    document.getElementById('menu-wardrobe')?.addEventListener('click', () => { openWardrobe(); hideProfileMenu(); });
    document.getElementById('menu-cache-settings')?.addEventListener('click', async () => {
        if (!window.imageCache) return;
        const stats = await window.imageCache.getCacheStats();
        if (confirm(t('cache_info', { count: stats.count, size: stats.totalSizeMB }))) {
            await window.imageCache.clearAllCachedImages();
            showToast(t('cache_cleared'), 'success');
            updateProfileMenuContent();
        }
        hideProfileMenu();
    });
    document.getElementById('menu-help')?.addEventListener('click', () => { if (typeof openHelpPage === 'function') openHelpPage(); hideProfileMenu(); });
    document.getElementById('menu-credits')?.addEventListener('click', () => { toggleGemsPanel(); hideProfileMenu(); });
    document.getElementById('menu-logout')?.addEventListener('click', async () => {
        hideProfileMenu();
        await handleLogout();
    });

    // [Domain:Privacy] Privacy Policy — opens in new tab
    document.getElementById('menu-privacy-policy')?.addEventListener('click', () => {
        hideProfileMenu();
        chrome.tabs.create({ url: chrome.runtime.getURL('sidebar/privacy.html') });
    });

    // [Domain:Privacy] Delete All My Data — GDPR Art.17 Right to Erasure
    document.getElementById('menu-delete-all-data')?.addEventListener('click', async () => {
        hideProfileMenu();
        await handleDeleteAllData();
    });

    // Language header button (always visible — opens language panel)
    document.getElementById('language-header-btn')?.addEventListener('click', () => toggleLanguagePanel());

}

// =====================================================
// DELETE ALL MY DATA — GDPR Art.17
// =====================================================

/**
 * File: manage_auth_and_profile.js
 * handleDeleteAllData — GDPR "Right to Erasure" implementation.
 * Xóa toàn bộ dữ liệu user: storage files + DB records + local cache + consent.
 *
 * [Domain:Privacy] STEP 1 — Confirm với user (destructive action)
 * [Domain:Privacy] STEP 2 — Gọi Edge Function delete-user-data
 * [Domain:Privacy] STEP 3 — Clear local storage + state
 * [Domain:Privacy] STEP 4 — Revoke privacy consent + logout
 */
async function handleDeleteAllData() {
    if (!state.authenticated || !state.user?.id) {
        showToast(t('delete_all_data.not_authenticated', { default: 'Bạn cần đăng nhập để thực hiện hành động này' }), 'error');
        return;
    }

    // [Domain:Privacy] STEP 1 — Double confirm (destructive)
    const confirmMsg = t('delete_all_data.confirm_message', {
        default: '⚠️ Xóa toàn bộ dữ liệu của tôi\n\nHành động này sẽ xóa VĨNH VIỄN:\n• Tất cả ảnh mẫu toàn thân\n• Toàn bộ tủ đồ (wardrobe)\n• Lịch sử thử đồ\n• Dữ liệu cá nhân\n\nGem balance sẽ KHÔNG bị xóa.\n\nBạn có chắc chắn muốn tiếp tục?'
    });
    if (!confirm(confirmMsg)) return;

    const confirmMsg2 = t('delete_all_data.confirm_message_2', {
        default: 'Lần cuối xác nhận: Hành động này KHÔNG THỂ hoàn tác. Xóa ngay?'
    });
    if (!confirm(confirmMsg2)) return;

    showLoading(true, t('delete_all_data.deleting', { default: 'Đang xóa dữ liệu...' }));

    try {
        // [Domain:Privacy] STEP 2 — Gọi background service worker
        let deleteSuccess = false;
        try {
            const response = await chrome.runtime.sendMessage({
                type: 'DELETE_USER_DATA',
                data: { scope: 'all' }
            });
            deleteSuccess = response?.success === true;
            if (!deleteSuccess) {
                console.warn('[Privacy] Edge Function delete-user-data failed:', response?.error);
            }
        } catch (msgError) {
            console.warn('[Privacy] Message to background failed:', msgError);
        }

        // [Domain:Privacy] STEP 3 — Clear local storage (always do this)
        const localKeysToRemove = [
            'fitly_results',
            'fitly_privacy_consent',
            'model_image',
            'fitly_deleted_outfit_ids',
            'fitly_deleted_outfit_urls',
        ];
        await chrome.storage.local.remove(localKeysToRemove).catch(() => {});

        if (window.imageCache?.clearAllCachedImages) {
            await window.imageCache.clearAllCachedImages().catch(() => {});
        }

        // [Domain:Privacy] STEP 4 — Revoke consent
        if (typeof window.revokePrivacyConsent === 'function') {
            await revokePrivacyConsent();
        }

        // Reset state
        state.results = [];
        state.savedOutfitTryOnResults = [];
        state.nextResultId = 1;
        state.resultImage = null;
        state.modelImage = null;
        state.clothingImage = null;
        state.selectedItems = [];
        state.userModels = [];
        state.defaultModelId = null;
        state.selectedModelId = null;
        state.recentClothing = [];

        const toastMsg = deleteSuccess
            ? t('delete_all_data.success', { default: '✅ Đã xóa toàn bộ dữ liệu. Đang đăng xuất...' })
            : t('delete_all_data.partial_success', { default: 'Đã xóa dữ liệu cục bộ. Dữ liệu server sẽ xóa trong 24h.' });

        showToast(toastMsg, 'success');

        setTimeout(async () => {
            await handleLogout();
        }, 1500);

    } catch (error) {
        console.error('[Privacy] handleDeleteAllData error:', error);
        showToast(t('delete_all_data.error', { default: 'Có lỗi khi xóa dữ liệu. Liên hệ support@fitly.app' }), 'error');
    } finally {
        showLoading(false);
    }
}

window.handleDeleteAllData = handleDeleteAllData;

/**
 * updateHeaderLanguageDisplay — Sync flag emoji on header button + auth language selector
 * Called after language change or when auth section is shown
 */
function updateHeaderLanguageDisplay() {
    const langFlags = { vi: '🇻🇳', en: '🇺🇸', ja: '🇯🇵', ko: '🇰🇷', zh: '🇨🇳', th: '🇹🇭', id: '🇮🇩', es: '🇪🇸', fr: '🇫🇷' };
    const langNames = { vi: 'Tiếng Việt', en: 'English', ja: '日本語', ko: '한국어', zh: '中文', th: 'ไทย', id: 'Bahasa Indonesia', es: 'Español', fr: 'Français' };

    const flag = langFlags[state.locale] || '🌐';
    const name = langNames[state.locale] || state.locale;

    // Header button
    const headerFlag = document.getElementById('header-lang-flag');
    if (headerFlag) headerFlag.textContent = flag;


}

function setupAuthStateListener() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        // Monitor Supabase ChromeStorageAdapter key (fitly-auth-token)
        // Legacy auth_token key is no longer written
        if (changes['fitly-auth-token']) {
            const { oldValue: oldSession, newValue: newSession } = changes['fitly-auth-token'];
            console.log('[DEBUG-SIDEBAR-STORAGE] fitly-auth-token changed at', new Date().toISOString());

            // Parse to check if access_token changed
            const oldToken = typeof oldSession === 'string' ? JSON.parse(oldSession)?.access_token : oldSession?.access_token;
            const newToken = typeof newSession === 'string' ? JSON.parse(newSession)?.access_token : newSession?.access_token;

            console.log('[DEBUG-SIDEBAR-STORAGE] oldToken:', oldToken ? `exists (${oldToken.substring(0, 20)}...)` : 'NULL');
            console.log('[DEBUG-SIDEBAR-STORAGE] newToken:', newToken ? `exists (${newToken.substring(0, 20)}...)` : 'NULL');
            console.log('[DEBUG-SIDEBAR-STORAGE] state.tryonProcessing:', state.tryonProcessing);

            // Guard: token removed during try-on processing → defer to AUTH_EXPIRED handler
            if (oldToken && !newToken && state.tryonProcessing) {
                console.log('[DEBUG-SIDEBAR-STORAGE] ⚠️ session REMOVED during try-on — deferring');
                return;
            }
            if ((!oldToken && newToken) || (oldToken && !newToken)) {
                console.log('[DEBUG-SIDEBAR-STORAGE] Token state changed — rechecking auth...');
                checkAuthState();
            }
        }
    });
}

async function loadModelImage() {
    try {
        // Không ghi đè nếu loadUserModels() đã set default model trước đó
        if (state.modelImage) return;

        // Đọc đúng key snake_case — service worker lưu 'model_image'
        const result = await chrome.storage.local.get(['model_image']);
        let needsRenderGrid = false;

        if (result.model_image) {
            state.modelImage = result.model_image;
            // Cố gắng tìm id tương ứng trong userModels để set selectedModelId và action buttons đầy đủ
            if (state.userModels && state.userModels.length > 0) {
                const model = state.userModels.find(m => m.url === state.modelImage || m.imageUrl === state.modelImage);
                if (model) {
                    state.selectedModelId = model.id;
                    needsRenderGrid = true;
                }
            }
            updateUI();
        } else if (state.userModels && state.userModels.length > 0) {
            // Tự động load model mới nhất nếu không có cache và không có default
            state.modelImage = state.userModels[0].url || state.userModels[0].imageUrl;
            state.selectedModelId = state.userModels[0].id;
            updateUI();
            needsRenderGrid = true;
        }

        if (needsRenderGrid && typeof window.renderUserModels === 'function') {
            window.renderUserModels();
        }
    } catch (error) {
        console.error('Failed to load model image:', error);
    }
}

async function checkPendingImage() {
    try {
        const result = await chrome.storage.local.get(['pendingModelImage']);
        if (result.pendingModelImage) {
            state.modelImage = result.pendingModelImage;
            await chrome.storage.local.remove('pendingModelImage');
            updateUI();
            showToast(t('photo_added_success'), 'success');
        }
    } catch (error) {
        console.error('[Fitly] Failed to check pending image:', error);
    }
}

async function saveResults() {
    try {
        // Chỉ lưu metadata nhỏ (URL), không lưu base64 image data
        // để tránh vượt quota chrome.storage.local (5MB)
        const compactResults = state.results.slice(0, 50).map(r => ({
            id: r.id,
            name: r.name,
            imageUrl: (r.imageUrl && !r.imageUrl.startsWith('data:')) ? r.imageUrl : null,
            clothingUrl: (r.clothingUrl && !r.clothingUrl.startsWith('data:')) ? r.clothingUrl : null,
            clothingUrls: Array.isArray(r.clothingUrls)
                ? r.clothingUrls.filter(url => typeof url === 'string' && url && !url.startsWith('data:'))
                : [],
            timestamp: r.timestamp,
            sourceUrl: r.sourceUrl,
            outfitId: r.outfitId || null,
            tryonHistoryId: r.tryonHistoryId || null,
            modelUrl: (r.modelUrl && !r.modelUrl.startsWith('data:')) ? r.modelUrl : null,
            gemsUsed: Number.isFinite(r.gemsUsed) ? r.gemsUsed : null,
            quality: r.quality || null,
            status: r.status || null,
            createdAt: r.createdAt || null,
            completedAt: r.completedAt || null,
            clothingItems: Array.isArray(r.clothingItems)
                ? r.clothingItems.map(item => ({
                    imageUrl: (item.imageUrl && !item.imageUrl.startsWith('data:')) ? item.imageUrl : null,
                    category: item.category,
                    name: item.name,
                    sourceUrl: item.sourceUrl,
                    originalUrl: item.originalUrl,
                    _originalUrl: item._originalUrl,
                }))
                : []
        })).filter(r => r.imageUrl); // Bỏ qua entries không có URL
        await chrome.storage.local.set({ 'fitly_results': compactResults });
    } catch (error) {
        if (error.message?.includes('QuotaBytes') || error.message?.includes('QUOTA_BYTES')) {
            console.warn('[Fitly] Storage quota exceeded saving results, trimming...');
            try {
                const trimmed = state.results.slice(0, 20).map(r => ({
                    id: r.id,
                    name: r.name,
                    imageUrl: (r.imageUrl && !r.imageUrl.startsWith('data:')) ? r.imageUrl : null,
                    clothingUrl: (r.clothingUrl && !r.clothingUrl.startsWith('data:')) ? r.clothingUrl : null,
                    clothingUrls: Array.isArray(r.clothingUrls)
                        ? r.clothingUrls.filter(url => typeof url === 'string' && url && !url.startsWith('data:'))
                        : [],
                    timestamp: r.timestamp,
                    sourceUrl: r.sourceUrl,
                    outfitId: r.outfitId || null,
                    tryonHistoryId: r.tryonHistoryId || null,
                    modelUrl: (r.modelUrl && !r.modelUrl.startsWith('data:')) ? r.modelUrl : null,
                    gemsUsed: Number.isFinite(r.gemsUsed) ? r.gemsUsed : null,
                    quality: r.quality || null,
                    status: r.status || null,
                    createdAt: r.createdAt || null,
                    completedAt: r.completedAt || null,
                    clothingItems: Array.isArray(r.clothingItems)
                        ? r.clothingItems.map(item => ({
                            imageUrl: (item.imageUrl && !item.imageUrl.startsWith('data:')) ? item.imageUrl : null,
                            category: item.category,
                            name: item.name,
                            sourceUrl: item.sourceUrl,
                            originalUrl: item.originalUrl,
                            _originalUrl: item._originalUrl,
                        }))
                        : []
                })).filter(r => r.imageUrl);
                await chrome.storage.local.set({ 'fitly_results': trimmed });
            } catch (_) {
                console.error('[Fitly] Cannot save results - storage full');
            }
        } else {
            console.error('Failed to save results:', error);
        }
    }
}

function _mapSavedOutfitToTryOnResult(outfit) {
    if (!outfit || typeof outfit !== 'object') return null;

    const sourceType = String(outfit.source_type || outfit.source || '').toLowerCase();
    if (sourceType === 'external') return null;

    const imageUrl = outfit.result_image_url || null;
    const clothingUrl = outfit.clothing_image_url || null;
    const modelUrl = outfit.model_image_url || null;
    if (!imageUrl || !clothingUrl || !modelUrl) return null;

    const timestamp = outfit.created_at ? new Date(outfit.created_at).getTime() : 0;
    return {
        id: outfit.id || null,
        name: outfit.name || null,
        imageUrl,
        clothingUrl,
        clothingUrls: [clothingUrl],
        modelUrl,
        sourceUrl: outfit.source_url || null,
        source: sourceType || 'tryon',
        outfitId: outfit.id || null,
        tryonHistoryId: outfit.tryon_history_id || null,
        timestamp: Number.isFinite(timestamp) ? timestamp : 0,
        createdAt: outfit.created_at || null,
        completedAt: outfit.created_at || null,
        status: 'completed',
    };
}

async function _loadSavedOutfitTryOnResults() {
    if (!state.authenticated) {
        state.savedOutfitTryOnResults = [];
        return;
    }

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'GET_OUTFITS',
            data: { limit: 200 },
        });
        if (!response?.success || !Array.isArray(response.outfits)) {
            return;
        }

        const normalizeUrl = (url) => {
            if (!url) return '';
            try {
                const parsed = new URL(url);
                return parsed.origin + parsed.pathname;
            } catch {
                return url;
            }
        };
        const seenByImage = new Set();
        const normalized = response.outfits
            .map((outfit) => _mapSavedOutfitToTryOnResult(outfit))
            .filter(Boolean)
            .filter((outfit) => {
                const key = normalizeUrl(outfit.imageUrl || '');
                if (!key || seenByImage.has(key)) return false;
                seenByImage.add(key);
                return true;
            });
        state.savedOutfitTryOnResults = normalized;
    } catch (error) {
        console.warn('[Fitly] Failed to load saved outfit duplicate cache:', error);
    }
}

async function loadResults() {
    const refreshTriedViews = () => {
        if (typeof window.refreshTriedStateViews === 'function') {
            window.refreshTriedStateViews({ includeWardrobe: true, includeOutfits: true });
        }
    };

    try {
        if (!state.authenticated) {
            state.savedOutfitTryOnResults = [];
        }

        // Ưu tiên load từ Supabase DB (persist across sessions + devices)
        if (state.authenticated) {
            try {
                const response = await chrome.runtime.sendMessage({
                    type: 'GET_TRYON_HISTORY',
                    data: { limit: 50 }
                });
                if (response?.success && response.history?.length > 0) {
                    // Filter out locally-deleted tryon results (tombstone set)
                    // to prevent deleted outfits from resurrecting via tryon_history
                    let deletedIds = new Set();
                    let deletedUrls = new Set();
                    try {
                        const deletedStore = await chrome.storage.local.get([
                            'fitly_deleted_outfit_ids',
                            'fitly_deleted_outfit_urls'
                        ]);
                        deletedIds = new Set(deletedStore.fitly_deleted_outfit_ids || []);
                        deletedUrls = new Set(deletedStore.fitly_deleted_outfit_urls || []);
                    } catch (_) { /* ignore */ }

                    // Normalize URL helper (strip query params for signed token matching)
                    const normalizeUrl = (url) => {
                        if (!url) return '';
                        try { const p = new URL(url); return p.origin + p.pathname; }
                        catch { return url; }
                    };

                    state.results = response.history
                        .filter(h => {
                            if (deletedIds.has(String(h.id))) return false;
                            // Also check by image URL — tryon_history IDs differ from saved_outfits IDs
                            if (h.result_image_url && deletedUrls.has(normalizeUrl(h.result_image_url))) return false;
                            return true;
                        })
                        .map((h, i) => {
                            const clothingUrls = Array.isArray(h.clothing_image_urls)
                                ? h.clothing_image_urls.filter(url => typeof url === 'string' && url)
                                : [];
                            return {
                                id: h.id || `db-${i + 1}`,
                                name: null,
                                imageUrl: h.result_image_url,
                                clothingUrl: clothingUrls[0] || null,
                                clothingUrls,
                                modelUrl: h.model_image_url || null,
                                timestamp: new Date(h.created_at).getTime(),
                                sourceUrl: null,
                                outfitId: null,
                                tryonHistoryId: h.id || null,
                                gemsUsed: Number.isFinite(h.gems_used) ? h.gems_used : null,
                                quality: h.quality || null,
                                status: h.status || 'completed',
                                createdAt: h.created_at || null,
                                completedAt: h.completed_at || null,
                            };
                        });
                    state.nextResultId = state.results.length + 1;
                    await _loadSavedOutfitTryOnResults();
                    updateGalleryUI();
                    refreshTriedViews();
                    updateUI();
                    console.log('[Fitly] Loaded', state.results.length, 'results from Supabase DB');
                    return;
                }
            } catch (dbError) {
                console.warn('[Fitly] Failed to load from DB, falling back to local cache:', dbError);
            }
        }

        // Fallback: local cache
        const data = await chrome.storage.local.get(['fitly_results']);
        if (data.fitly_results?.length > 0) {
            state.results = data.fitly_results.map((result) => {
                const clothingUrls = Array.isArray(result.clothingUrls)
                    ? result.clothingUrls.filter(url => typeof url === 'string' && url)
                    : [];
                return {
                    ...result,
                    clothingUrl: result.clothingUrl || clothingUrls[0] || null,
                    clothingUrls,
                    modelUrl: result.modelUrl || null,
                    gemsUsed: Number.isFinite(result.gemsUsed) ? result.gemsUsed : null,
                    quality: result.quality || null,
                    status: result.status || null,
                    createdAt: result.createdAt || null,
                    completedAt: result.completedAt || null,
                };
            });
            state.nextResultId = Math.max(...state.results.map(r => r.id || 0), 0) + 1;
            updateGalleryUI();
            refreshTriedViews();
            updateUI();
            console.log('[Fitly] Loaded', state.results.length, 'results from local cache');
        }

        if (state.authenticated) {
            await _loadSavedOutfitTryOnResults();
            refreshTriedViews();
            updateUI();
        }
    } catch (error) {
        console.error('Failed to load results:', error);
    }
}

/**
 * checkPendingClothingImage - Kiểm tra ảnh quần áo đang chờ từ right-click context menu
 * 
 * Input: chrome.storage.session pending_clothing_image (set bởi context_menus.js khi user right-click)
 * Output: Thêm item vào selectedItems nếu có ảnh pending
 * 
 * FIX v2: Đọc TRỰC TIẾP từ chrome.storage.session thay vì gửi GET_PENDING_IMAGE
 * qua service worker. Lý do: GET_PENDING_IMAGE cần chờ sessionReady gate (Supabase
 * session restore) → có thể bị treo 5-10s hoặc timeout. Sidebar là extension page
 * nên có quyền truy cập chrome.storage.session trực tiếp, không cần proxy qua SW.
 * 
 * Flow:
 * 1. Đọc chrome.storage.session trực tiếp (pending_clothing_image, pending_source_url)
 * 2. Xóa pending data ngay sau khi đọc (tránh reuse)
 * 3. Nếu có imageUrl → proactive CORS proxy → toggleClothingSelection
 */
async function checkPendingClothingImage() {
    try {
        // Đọc TRỰC TIẾP từ session storage — bypass sessionReady gate
        const data = await chrome.storage.session.get(['pending_clothing_image', 'pending_source_url', 'pending_original_url', 'pending_detected_category']);
        
        if (data.pending_clothing_image) {
            const sourceUrl = data.pending_source_url || null;
            const imageUrl = typeof window.normalizeImageUrlForSidebar === 'function'
                ? window.normalizeImageUrlForSidebar(data.pending_clothing_image, sourceUrl)
                : data.pending_clothing_image;
            const originalUrlRaw = data.pending_original_url || data.pending_clothing_image;
            const originalUrl = typeof window.normalizeImageUrlForSidebar === 'function'
                ? window.normalizeImageUrlForSidebar(originalUrlRaw, sourceUrl)
                : originalUrlRaw;
            const detectedCategory = data.pending_detected_category || null;
            
            console.log('[Fitly] ✅ Found pending clothing image (direct session read):', imageUrl.substring(0, 80));
            if (detectedCategory) {
                console.log('[Fitly] ✅ Pending image has detected category:', detectedCategory);
            }

            // Xóa pending data ngay lập tức — tránh reuse khi retry tiếp theo fire
            await chrome.storage.session.remove(['pending_clothing_image', 'pending_source_url', 'pending_original_url', 'pending_detected_category']).catch(() => {});

            if (typeof window.consumeUploadModalWebImage === 'function') {
                const claimedByUploadModal = await window.consumeUploadModalWebImage({
                    imageUrl,
                    originalUrl,
                    sourceUrl,
                });
                if (claimedByUploadModal) {
                    return;
                }
            }

            // DEDUP GUARD: Tránh double-add khi CAPTURE_IMAGE đã xử lý cùng URL trước đó
            const alreadySelected = state.selectedItems.some(i =>
                i.imageUrl === imageUrl
                || i.imageUrl === originalUrl
                || i._originalUrl === originalUrl
            );
            if (alreadySelected) {
                console.log('[Fitly] checkPendingClothingImage: item already selected, skipping (dedup)');
                if (typeof showToast === 'function') {
                    const duplicateMessage = typeof t === 'function'
                        ? t('clothing_already_selected', { default: 'Món đồ này đã có trong lựa chọn hiện tại rồi.' })
                        : 'Món đồ này đã có trong lựa chọn hiện tại rồi.';
                    showToast(duplicateMessage, 'info');
                }
                return;
            }

            // Kiểm tra nếu CAPTURE_IMAGE vừa xử lý URL này (trong vòng 5 giây)
            const capturedRecently = state._lastCapturedUrl === originalUrl
                && (Date.now() - (state._lastCapturedAt || 0)) < 5000;
            if (capturedRecently) {
                console.log('[Fitly] checkPendingClothingImage: CAPTURE_IMAGE already handled, skipping (dedup)');
                return;
            }

            if (typeof window.handleIncomingCapturedClothingImage === 'function') {
                await window.handleIncomingCapturedClothingImage({
                    imageUrl,
                    originalUrl,
                    sourceUrl,
                    saveToHistory: false,
                    trackRecentCapture: false,
                    detectedCategory,
                });
                return;
            }

            toggleClothingSelection({
                id: `capture-${Date.now()}`,
                imageUrl,
                name: getCategoryLabel(state.selectedCategory) || t('captured_item'),
                category: state.selectedCategory,
                sourceUrl: sourceUrl,
                originalUrl: originalUrl,
                _originalUrl: originalUrl
            });
        } else {
            console.log('[Fitly] No pending clothing image in session storage');
        }
    } catch (error) {
        console.error('[Fitly] ❌ Failed to check pending clothing image:', error);
        
        // FALLBACK: Nếu truy cập session storage trực tiếp fail,
        // thử qua service worker (legacy path)
        try {
            const result = await chrome.runtime.sendMessage({ type: 'GET_PENDING_IMAGE' });
            if (result?.imageUrl) {
                const sourceUrl = result.sourceUrl || null;
                const imageUrl = typeof window.normalizeImageUrlForSidebar === 'function'
                    ? window.normalizeImageUrlForSidebar(result.imageUrl, sourceUrl)
                    : result.imageUrl;
                console.log('[Fitly] 🔄 Fallback GET_PENDING_IMAGE succeeded:', imageUrl.substring(0, 60));
                const originalUrlRaw = result.originalUrl || result.imageUrl;
                const originalUrl = typeof window.normalizeImageUrlForSidebar === 'function'
                    ? window.normalizeImageUrlForSidebar(originalUrlRaw, sourceUrl)
                    : originalUrlRaw;
                const alreadySelected = state.selectedItems.some(i =>
                    i.imageUrl === imageUrl
                    || i.imageUrl === originalUrl
                    || i._originalUrl === originalUrl
                );
                if (!alreadySelected) {
                    if (typeof window.handleIncomingCapturedClothingImage === 'function') {
                        await window.handleIncomingCapturedClothingImage({
                            imageUrl,
                            originalUrl,
                            sourceUrl,
                            saveToHistory: false,
                            trackRecentCapture: false,
                        });
                        return;
                    }

                    toggleClothingSelection({
                        id: `capture-${Date.now()}`,
                        imageUrl: imageUrl,
                        name: getCategoryLabel(state.selectedCategory) || t('captured_item'),
                        category: state.selectedCategory,
                        sourceUrl: sourceUrl,
                        originalUrl: originalUrl,
                        _originalUrl: originalUrl
                    });
                }
            }
        } catch (fallbackErr) {
            console.error('[Fitly] ❌ Fallback GET_PENDING_IMAGE also failed:', fallbackErr);
        }
    }
}



/**
 * handleEmailLoginSubmit — Đọc form login, gửi EMAIL_LOGIN đến background, xử lý response
 * Called by: setup_event_listeners_and_drag_drop.js (click + Enter key)
 */
async function handleEmailLoginSubmit() {
    console.log('[DEBUG-SIDEBAR-LOGIN] ========== handleEmailLoginSubmit START ==========');
    console.log('[DEBUG-SIDEBAR-LOGIN] Timestamp:', new Date().toISOString());
    const emailInput = document.getElementById('login-email');
    const passwordInput = document.getElementById('login-password');
    const submitBtn = document.getElementById('login-submit-btn');

    const email = emailInput?.value?.trim() || '';
    const password = passwordInput?.value || '';

    // STEP 1: Client-side validation
    if (!email || !password) {
        showToast(t('enter_email_password') || 'Vui lòng nhập email và mật khẩu', 'error');
        return;
    }

    // STEP 2: Loading state
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ Đang đăng nhập...';
    }

    try {
        // STEP 3: Gọi background handler
        console.log('[DEBUG-SIDEBAR-LOGIN] Sending EMAIL_LOGIN for:', email);
        const loginStart = Date.now();
        const response = await chrome.runtime.sendMessage({
            type: 'EMAIL_LOGIN',
            data: { email, password },
        });
        const loginTime = Date.now() - loginStart;
        console.log('[DEBUG-SIDEBAR-LOGIN] EMAIL_LOGIN response in', loginTime, 'ms');
        console.log('[DEBUG-SIDEBAR-LOGIN] response.success:', response?.success);

        if (response?.success) {
            // STEP 4a: Thành công → reload auth state để chuyển vào main
            console.log('[DEBUG-SIDEBAR-LOGIN] ✅ Login success, calling checkAuthState...');
            showToast(t('login_success') || 'Đăng nhập thành công!', 'success');
            await checkAuthState();
            console.log('[DEBUG-SIDEBAR-LOGIN] checkAuthState after login complete');
        } else {
            // STEP 4b: Thất bại → hiện toast lỗi từ background
            console.error('[DEBUG-SIDEBAR-LOGIN] ❌ Login failed:', response?.error);
            showToast(response?.error || t('login_failed') || 'Đăng nhập thất bại', 'error');
            passwordInput?.select();
        }
    } catch (err) {
        console.error('[DEBUG-SIDEBAR-LOGIN] ❌ Exception:', err.message);
        console.error('[DEBUG-SIDEBAR-LOGIN] Stack:', err.stack);
        showToast(t('auth_network_error') || 'Lỗi kết nối. Vui lòng thử lại.', 'error');
    } finally {
        // STEP 5: Restore button
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = t('login_btn') || 'Đăng nhập';
        }
        console.log('[DEBUG-SIDEBAR-LOGIN] ========== handleEmailLoginSubmit END ==========');
    }
}

/**
 * handleEmailRegisterSubmit — Đọc form register, validate, gửi EMAIL_REGISTER, xử lý response
 * Called by: setup_event_listeners_and_drag_drop.js (click + Enter key)
 */
function setRegisterStatusLabel(message = '', tone = 'info') {
    const statusEl = document.getElementById('register-status-label');
    if (!statusEl) return;

    statusEl.textContent = message || '';
    statusEl.classList.toggle('hidden', !message);
    statusEl.classList.remove('is-error', 'is-info', 'is-success');

    if (!message) return;

    const normalizedTone = tone === 'success' || tone === 'error' ? tone : 'info';
    statusEl.classList.add(`is-${normalizedTone}`);
}

async function handleEmailRegisterSubmit() {
    const nameInput = document.getElementById('register-name');
    const emailInput = document.getElementById('register-email');
    const passwordInput = document.getElementById('register-password');
    const confirmInput = document.getElementById('register-confirm-password');
    const sendConfirmationEmailInput = document.getElementById('register-send-confirmation-email');
    const submitBtn = document.getElementById('register-submit-btn');

    const fullName = nameInput?.value?.trim() || '';
    const email = emailInput?.value?.trim() || '';
    const password = passwordInput?.value || '';
    const confirmPassword = confirmInput?.value || '';
    const sendConfirmationEmail = sendConfirmationEmailInput?.checked !== false;

    setRegisterStatusLabel('');

    // STEP 1: Client-side validation
    if (!email || !password) {
        setRegisterStatusLabel(t('enter_email_password') || 'Vui lòng nhập email và mật khẩu', 'error');
        return;
    }

    if (password.length < 6) {
        setRegisterStatusLabel(t('password_too_short') || 'Mật khẩu phải ít nhất 6 ký tự', 'error');
        passwordInput?.focus();
        return;
    }

    if (password !== confirmPassword) {
        setRegisterStatusLabel(t('password_mismatch') || 'Mật khẩu xác nhận không khớp', 'error');
        confirmInput?.select();
        return;
    }

    // STEP 2: Loading state
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ Đang tạo tài khoản...';
    }

    try {
        // STEP 3: Gọi background handler với timeout guard
        // MV3 SW có thể bị Chrome kill giữa flow dài (instant signup + fallback)
        // → sendMessage throw "Could not establish connection" → user thấy "Connection error"
        const sendRegister = () => chrome.runtime.sendMessage({
            type: 'EMAIL_REGISTER',
            data: { email, password, fullName, sendConfirmationEmail },
        });

        let response;
        try {
            response = await Promise.race([
                sendRegister(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), 30000)),
            ]);
        } catch (firstErr) {
            // Retry 1 lần — SW có thể đã restart xong sau lần gọi đầu fail
            console.warn('[Fitly] Register sendMessage failed, retrying once...', firstErr.message);
            await new Promise(r => setTimeout(r, 500));
            response = await Promise.race([
                sendRegister(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), 30000)),
            ]);
        }

        if (response?.success) {
            if (response.authenticated) {
                // STEP 4a: Auto-confirm → đăng nhập luôn
                setRegisterStatusLabel(
                    t('register_success_instant', {
                        default: 'Tạo tài khoản thành công! Bạn đã được đăng nhập ngay.',
                    }),
                    'success',
                );
                await checkAuthState();
            } else if (response.needsVerification) {
                // STEP 4b: Cần xác nhận email
                setRegisterStatusLabel(
                    t('check_email_verify') || '📧 Vui lòng kiểm tra email để xác nhận tài khoản',
                    'info',
                );
            }
        } else {
            // STEP 4c: Thất bại → hiện lỗi cụ thể từ background
            setRegisterStatusLabel(response?.error || t('register_failed') || 'Tạo tài khoản thất bại', 'error');
        }
    } catch (err) {
        console.error('[Fitly] handleEmailRegisterSubmit error:', err.message);
        const errorMsg = err.message === 'TIMEOUT'
            ? (t('request_timeout') || 'Yêu cầu quá lâu. Vui lòng thử lại.')
            : (t('auth_network_error') || 'Lỗi kết nối. Vui lòng thử lại.');
        setRegisterStatusLabel(errorMsg, 'error');
    } finally {
        // STEP 5: Restore button
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = t('register_now') || 'Đăng ký ngay';
        }
    }
}

/**
 * Auth Expired Overlay — hiện dialog chuyên biệt khi session hết hạn.
 * Cung cấp nút "Đăng nhập lại" (inline Google Sign-In) + "Thử lại" (silent refresh).
 * Giữ nguyên state (selectedItems, modelImage) để user retry sau khi re-login.
 */
function showAuthExpiredOverlay() {
    console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] ========== showAuthExpiredOverlay TRIGGERED ==========');
    console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] Timestamp:', new Date().toISOString());
    console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] state.authenticated:', state.authenticated);
    console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] state.tryonProcessing:', state.tryonProcessing);
    console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] state.user?.id:', state.user?.id || 'NULL');

    // STEP 1: Reuse error overlay nhưng customize nội dung
    const overlay = elements.errorOverlay;
    if (!overlay) return;

    // STEP 2: Cập nhật message text
    if (elements.errorMessageText) {
        elements.errorMessageText.textContent =
            t('session_expired_relogin') || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi thử lại.';
    }

    // STEP 3: Inject nút "Đăng nhập lại" nếu chưa có
    const errorActions = overlay.querySelector('.error-actions');
    if (errorActions && !errorActions.querySelector('#auth-relogin-btn')) {
        const reloginBtn = document.createElement('button');
        reloginBtn.id = 'auth-relogin-btn';
        reloginBtn.className = 'btn btn-primary btn-sm';
        reloginBtn.innerHTML = '<span class="material-symbols-outlined">login</span> Đăng nhập lại';
        reloginBtn.addEventListener('click', async () => {
            console.log('[DEBUG-AUTH-EXPIRED-OVERLAY] Re-login button clicked at', new Date().toISOString());
            reloginBtn.disabled = true;
            reloginBtn.textContent = 'Đang đăng nhập...';
            try {
                const result = await chrome.runtime.sendMessage({ type: 'GOOGLE_SIGN_IN' });
                console.log('[DEBUG-AUTH-EXPIRED-OVERLAY] GOOGLE_SIGN_IN result:', result?.success ? 'SUCCESS' : 'FAILED');
                if (result?.success) {
                    showErrorOverlay(false);
                    showToast(t('login_success_retrying', window.state?.locale), 'success');
                    await checkAuthState();
                    // Auto-retry try-on sau re-login — đợi session sync vào background SW
                    if (state.authenticated && state.modelImage && (state.selectedItems?.length > 0 || state.clothingImage)) {
                        console.log('[DEBUG-AUTH-EXPIRED-OVERLAY] Auto-retrying try-on after re-login...');
                        setTimeout(() => processTryOn(), 1500);
                    }
                } else {
                    console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] Re-login failed:', result?.error);
                    showToast(result?.error || t('login_failed', window.state?.locale), 'error');
                    reloginBtn.disabled = false;
                    reloginBtn.innerHTML = '<span class="material-symbols-outlined">login</span> Đăng nhập lại';
                }
            } catch (err) {
                console.error('[DEBUG-AUTH-EXPIRED-OVERLAY] Re-login exception:', err.message);
                showToast(t('auth_network_error', window.state?.locale), 'error');
                reloginBtn.disabled = false;
                reloginBtn.innerHTML = '<span class="material-symbols-outlined">login</span> Đăng nhập lại';
            }
        });
        // Insert trước retry button
        errorActions.insertBefore(reloginBtn, errorActions.firstChild);
    }

    // STEP 4: Hiện overlay
    overlay.classList.remove('hidden');
}

// Expose ra window
// NOTE: showLoading, updateProgress, showErrorOverlay, showSuccessOverlay, showToast
//       → moved to overlay_helpers.js
// NOTE: listenForMessages, listenForStorageChanges
//       → moved to message_listener.js
window.showSidebarLoading = showSidebarLoading;
window.hideSidebarLoading = hideSidebarLoading;
window.showAuthSection = showAuthSection;
window.showMainContent = showMainContent;
window.checkAuthState = checkAuthState;
window.updateUI = updateUI;
window.showAuthExpiredOverlay = showAuthExpiredOverlay;
window.handleSocialLogin = handleSocialLogin;
window.handleLogout = handleLogout;
window.handleEmailLoginSubmit = handleEmailLoginSubmit;
window.handleEmailRegisterSubmit = handleEmailRegisterSubmit;
window.toggleProfileMenu = toggleProfileMenu;
window.hideProfileMenu = hideProfileMenu;
window.updateProfileMenuContent = updateProfileMenuContent;
window.initProfileMenuEvents = initProfileMenuEvents;
window.updateHeaderLanguageDisplay = updateHeaderLanguageDisplay;
window.setupAuthStateListener = setupAuthStateListener;
window.loadModelImage = loadModelImage;
window.checkPendingImage = checkPendingImage;
window.checkPendingClothingImage = checkPendingClothingImage;
window.saveResults = saveResults;
window.loadResults = loadResults;
// openGallery / closeGallery — defined in gallery_helpers.js (delegates to openAllOutfits)
