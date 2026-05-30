/**
 * File: message_listener.js
 * Purpose: Lắng nghe messages từ background/content scripts và xử lý tương ứng.
 * Layer: Application (Sidebar Message Handler)
 *
 * Dependencies: state, checkAuthState, toggleClothingSelection, getCategoryLabel,
 * renderResultThumbnails, saveResultOutfit, checkPendingClothingImage, openAddWardrobeModal,
 * loadRecentClothing, showToast, showAuthSection, t()
 *
 * Flow: chrome.runtime.onMessage → switch(type) → delegate to handler functions
 */

function listenForMessages() {
    chrome.runtime.onMessage.addListener((message) => {
        switch (message.type) {
            // CAPTURE_IMAGE: Gửi bởi context_menus.js qua chrome.tabs.sendMessage
            // khi user click hover button hoặc context menu khi sidebar đã mở sẵn
            case 'CAPTURE_IMAGE':
                if (message.imageUrl) {
                    _handleCaptureMessage(message, { saveToHistory: true, trackRecentCapture: false });
                }
                break;
            case 'IMAGE_SELECTED': {
                _handleCaptureMessage(message, { saveToHistory: true, trackRecentCapture: true });
                break;
            }
            case 'AUTH_STATE_CHANGED':
                console.log('[DEBUG-SIDEBAR-MSG] AUTH_STATE_CHANGED received at', new Date().toISOString());
                console.log('[DEBUG-SIDEBAR-MSG] state.authenticated before re-check:', state.authenticated);
                checkAuthState();
                break;
            case 'TOKEN_REFRESHED':
                console.log('[DEBUG-SIDEBAR-MSG] TOKEN_REFRESHED at', new Date().toISOString(), '| token:', message.token ? 'EXISTS' : 'NULL');
                break;
            case 'TOKEN_REFRESH_FAILED':
                console.error('[DEBUG-SIDEBAR-MSG] ❌ TOKEN_REFRESH_FAILED at', new Date().toISOString());
                console.error('[DEBUG-SIDEBAR-MSG] state.tryonProcessing:', state.tryonProcessing);
                console.error('[DEBUG-SIDEBAR-MSG] state.authenticated:', state.authenticated);
                // Guard: không force-logout nếu try-on đang processing
                // Proactive refresh có thể fail tạm thời khi token vừa được rotate
                if (state.tryonProcessing) {
                    console.log('[DEBUG-SIDEBAR-MSG] TOKEN_REFRESH_FAILED suppressed — try-on in progress');
                    // Schedule retry after try-on completes
                    state._pendingTokenRetry = true;
                    break;
                }
                showToast(t('session_expired_please_login'), 'error');
                setTimeout(checkAuthState, 2000);
                break;
            case 'POPUP_CLOSED':
                state.activePopups = state.activePopups.filter(id => id !== message.id);
                renderResultThumbnails();
                break;
            case 'POPUP_OPENED':
                if (!state.activePopups.includes(message.id)) state.activePopups.push(message.id);
                renderResultThumbnails();
                break;
            case 'SAVE_RESULT_OUTFIT':
                saveResultOutfit(message.data);
                break;
            case 'RESULT_RENAMED':
                const resultToRename = state.results.find(r => r.id === message.id);
                if (resultToRename) { resultToRename.name = message.name; renderResultThumbnails(); }
                break;
            case 'WARDROBE_UPDATED':
                console.log('[Fitly] Wardrobe updated, refreshing...');
                loadRecentClothing().then(() => {
                    if (typeof renderWardrobeGrid === 'function') renderWardrobeGrid();
                });
                break;
            case 'SHOW_WARDROBE_CATEGORY_MODAL':
                // Nhận signal từ background: user vừa chọn "Thêm vào tủ đồ" từ context menu
                // STEP 1: Auth guard — phải đăng nhập mới được thêm vào tủ đồ
                (async () => {
                    try {
                        if (!state.authenticated) {
                            // Chưa đăng nhập → xóa pending item và chuyển đến màn đăng nhập
                            await chrome.storage.session.remove(['pending_wardrobe_item']).catch(() => { });
                            showToast(t('login_required', window.state?.locale) || '🔐 Vui lòng đăng nhập', 'warning');
                            showAuthSection();
                            return;
                        }

                        // STEP 2: Đã đăng nhập → lấy pending item và mở modal
                        const directItem = message.item && typeof message.item === 'object'
                            ? message.item
                            : null;
                        const session = directItem
                            ? {}
                            : await chrome.storage.session.get(['pending_wardrobe_item']);
                        const pendingItem = directItem || session.pending_wardrobe_item;

                        if (pendingItem && typeof openAddWardrobeModal === 'function') {
                            openAddWardrobeModal(pendingItem);
                            // Xóa pending item sau khi đã lấy
                            await chrome.storage.session.remove(['pending_wardrobe_item']);
                        }
                    } catch (e) {
                        console.error('[Fitly] Failed to open wardrobe modal:', e);
                    }
                })();
                break;
            case 'SHOW_PENDING_CLOTHING':
                // Nhận signal từ background: user vừa click chọn ảnh quần áo từ trang web
                // Sidebar đọc pending_clothing_image từ session storage và thêm vào selectedItems
                checkPendingClothingImage().catch(e => {
                    console.error('[Fitly] Failed to check pending clothing from SHOW_PENDING_CLOTHING:', e);
                });
                break;
            case 'SHOW_AUTH_SECTION':
                // Nhận signal từ popup: user bấm "Đăng nhập" → mở sidebar trang đăng nhập/đăng ký
                if (typeof showAuthSection === 'function') {
                    showAuthSection();
                }
                break;
            case 'TRYON_RECOVERY':
                if (message.data?.resultUrl && typeof addResult === 'function') {
                    console.log('[Fitly] Recovered try-on result:', message.data.tryonId);
                    addResult(message.data.resultUrl, null, null, null, message.data.tryonId, {
                        status: 'completed',
                        completedAt: new Date().toISOString(),
                    });
                    if (message.data.gemsRemaining !== undefined) {
                        state.gemsBalance = message.data.gemsRemaining;
                    }
                    updateUI();
                    showToast(t('tryon_recovery_success'), 'info');
                }
                break;
        }
    });
}

/**
 * Shared handler for CAPTURE_IMAGE and IMAGE_SELECTED messages.
 * Extracts common URL normalization and upload modal check logic.
 */
function _handleCaptureMessage(message, { saveToHistory, trackRecentCapture }) {
    (async () => {
        const sourceUrl = message.sourceUrl || null;
        const originalUrl = typeof window.normalizeImageUrlForSidebar === 'function'
            ? window.normalizeImageUrlForSidebar(message.originalUrl || message.imageUrl, sourceUrl)
            : (message.originalUrl || message.imageUrl);

        // Check if upload modal claims this image
        if (typeof window.consumeUploadModalWebImage === 'function') {
            const claimedByUploadModal = await window.consumeUploadModalWebImage({
                imageUrl: message.imageUrl,
                originalUrl,
                sourceUrl,
            });
            if (claimedByUploadModal) return;
        }

        // Track URL for SHOW_PENDING_CLOTHING dedup
        if (saveToHistory) {
            state._lastCapturedUrl = originalUrl;
            state._lastCapturedAt = Date.now();
        }

        const result = await handleIncomingCapturedClothingImage({
            imageUrl: message.imageUrl,
            originalUrl,
            sourceUrl,
            saveToHistory,
            trackRecentCapture,
            detectedCategory: message.detectedCategory || null,
        });

        if (result?.success) {
            await clearMatchingPendingClothingImage({
                imageUrl: message.imageUrl,
                originalUrl,
                sourceUrl,
            });
        }
    })().catch((e) => {
        console.warn(`[Fitly] ${saveToHistory ? 'CAPTURE_IMAGE' : 'IMAGE_SELECTED'} handling failed:`, e?.message || e);
    });
}

async function clearMatchingPendingClothingImage({ imageUrl, originalUrl, sourceUrl }) {
    if (!chrome.storage?.session?.get || !chrome.storage?.session?.remove) return;

    try {
        const pending = await chrome.storage.session.get([
            'pending_clothing_image',
            'pending_original_url',
            'pending_source_url',
        ]);
        const pendingImage = pending.pending_clothing_image || null;
        if (!pendingImage) return;

        const pendingSourceUrl = pending.pending_source_url || null;
        const pendingOriginalRaw = pending.pending_original_url || pendingImage;
        const pendingOriginal = typeof window.normalizeImageUrlForSidebar === 'function'
            ? window.normalizeImageUrlForSidebar(pendingOriginalRaw, pendingSourceUrl)
            : pendingOriginalRaw;
        const normalizedIncomingOriginal = typeof window.normalizeImageUrlForSidebar === 'function'
            ? window.normalizeImageUrlForSidebar(originalUrl || imageUrl, sourceUrl || null)
            : (originalUrl || imageUrl);

        const matchesPendingCapture = pendingImage === imageUrl
            || pendingImage === originalUrl
            || pendingOriginal === normalizedIncomingOriginal
            || pendingOriginal === imageUrl;

        if (!matchesPendingCapture) return;

        await chrome.storage.session.remove([
            'pending_clothing_image',
            'pending_source_url',
            'pending_original_url',
            'pending_detected_category',
        ]);
    } catch (error) {
        console.warn('[Fitly] Failed to clear handled pending clothing image:', error?.message || error);
    }
}

function _showCapturedDuplicateToast() {
    if (typeof showToast !== 'function') return;
    const duplicateMessage = typeof t === 'function'
        ? t('clothing_already_selected', { default: 'Món đồ này đã có trong lựa chọn hiện tại rồi.' })
        : 'Món đồ này đã có trong lựa chọn hiện tại rồi.';
    showToast(duplicateMessage, 'info');
}

function isCapturedImageAlreadySelected(displayUrl, originalUrl) {
    return state.selectedItems.some((item) =>
        item.imageUrl === displayUrl
        || item.imageUrl === originalUrl
        || item._originalUrl === originalUrl
        || item.originalUrl === originalUrl
    );
}

function persistCapturedClothingHistory(item, historyImageUrl) {
    chrome.runtime.sendMessage({
        type: 'SAVE_RECENT_CLOTHING',
        data: {
            id: item.id,
            imageUrl: historyImageUrl,
            originalUrl: item.originalUrl || item._originalUrl || historyImageUrl,
            sourceUrl: item.sourceUrl || null,
            category: item.category,
            name: item.name,
        }
    }).then((response) => {
        if (!response?.success || typeof window.loadRecentClothing !== 'function') return;
        return Promise.resolve(window.loadRecentClothing()).catch(() => { });
    }).catch(() => { });
}

function revealTryOnWorkspaceForCapturedItem() {
    const wardrobeSection = document.getElementById('wardrobe-section');
    const isWardrobeVisible = !!wardrobeSection && !wardrobeSection.classList.contains('hidden');

    if (!isWardrobeVisible) return;

    if (typeof window.closeWardrobe === 'function') {
        window.closeWardrobe();
        return;
    }

    wardrobeSection.classList.add('hidden');
    document.getElementById('main-content')?.classList.remove('hidden');
}

async function handleIncomingCapturedClothingImage(options = {}) {
    const {
        imageUrl,
        originalUrl,
        sourceUrl = null,
        saveToHistory = false,
        trackRecentCapture = false,
        detectedCategory = null,
    } = options;

    const prepared = typeof window.resolveUsableImageForSidebar === 'function'
        ? await window.resolveUsableImageForSidebar(imageUrl, sourceUrl)
        : {
            ok: true,
            displayUrl: await resolveDisplayImageUrl(imageUrl, sourceUrl),
            reason: null,
            via: 'legacy',
        };

    const displayUrl = prepared.displayUrl || imageUrl;

    console.log('[Fitly][DEBUG-SIDEBAR] displayUrl result:', displayUrl?.substring?.(0, 80) || displayUrl);
    console.log('[Fitly][DEBUG-SIDEBAR] displayUrl is data?:', !!displayUrl?.startsWith?.('data:'));

    // GUARD: Nếu ảnh không load được → hiện error modal NGAY, không show picker
    // Tránh trường hợp picker hiện với ảnh trắng, user confirm → try-on chạy với ảnh lỗi
    if (!prepared.ok) {
        console.warn('[Fitly][DEBUG-SIDEBAR] Captured image is not renderable in sidebar:', prepared.reason, prepared.via);

        const applyAnyway = () => {
            toggleClothingSelection({
                id: `capture-${Date.now()}`,
                imageUrl: displayUrl,
                name: getCategoryLabel(state.selectedCategory) || t('captured_item'),
                category: state.selectedCategory || 'top',
                sourceUrl,
                originalUrl,
                _originalUrl: originalUrl,
            });
            if (saveToHistory) {
                persistCapturedClothingHistory(
                    { imageUrl: displayUrl, originalUrl, sourceUrl, category: state.selectedCategory || 'top' },
                    originalUrl?.startsWith?.('blob:') ? displayUrl : (originalUrl || displayUrl)
                );
            }
            revealTryOnWorkspaceForCapturedItem();
        };

        if (typeof window.showImageErrorModal === 'function') {
            window.showImageErrorModal(displayUrl || originalUrl || imageUrl, {
                title: t('image_unstable_title', { default: 'This image is not loading reliably yet' }),
                description: t('image_unstable_description', { default: 'Fitly found the element, but the sidebar could not load the real image. This site may block direct image URLs or swap images with zoom or slider interactions. Use region selection to capture exactly what you see.' }),
                actions: [
                    {
                        action: 'region',
                        label: `📷 ${t('capture_region_label', { default: 'Select area' })}`,
                        className: 'primary',
                        onClick: () => window.startRegionCaptureSelection?.(),
                    },
                    {
                        action: 'use-anyway',
                        label: t('use_anyway', { default: 'Use this image anyway' }),
                        className: 'secondary',
                        onClick: () => {
                            applyAnyway();
                            showToast(t('image_unstable_warning', { default: 'The image was added, but if the preview breaks use region selection for a more stable capture.' }), 'warning');
                        },
                    },
                    {
                        action: 'close',
                        label: t('close', { default: 'Close' }),
                        className: 'tertiary',
                    }
                ],
            });
        } else {
            showToast(t('image_confirmation_failed', { default: 'Could not confirm this image. Use region selection instead.' }), 'warning');
        }

        return { success: false, requiresManualRecovery: true, displayUrl };
    }

    if (isCapturedImageAlreadySelected(displayUrl, originalUrl)) {
        console.log('[Fitly][DEBUG-SIDEBAR] Captured image skipped - item already selected (dedup guard)');
        _showCapturedDuplicateToast();
        return { success: false, skipped: 'dedup' };
    }

    if (trackRecentCapture) {
        state._lastCapturedUrl = originalUrl;
        state._lastCapturedAt = Date.now();
    }

    // STEP: Determine category.
    // LUÔN hiện QuickCategoryPicker để user xác nhận loại item.
    // Nếu inferCategoryFromUrl đã nhận diện được → dùng làm defaultCategory (pre-select)
    // để user chỉ cần bấm "Tiếp tục" nếu đúng, hoặc đổi nếu sai.
    let category = null;
    let isOwned = undefined; // undefined = let backend decide based on storage_type

    // Normalize detectedCategory: 'unknown' → null (no confident match)
    const suggestedCategory = (detectedCategory && detectedCategory !== 'unknown')
        ? detectedCategory
        : null;

    if (typeof window.showQuickCategoryPicker === 'function') {
        // Luôn mở picker — dùng suggestedCategory làm pre-select nếu có
        const pickerOptions = {
            hideOwnership: !state.authenticated,
            confirmTextKey: 'wardrobe.btn_try',
            confirmTextFallback: 'Tiếp tục',
            defaultCategory: suggestedCategory || null,
        };
        if (suggestedCategory) {
            console.log('[Fitly][DEBUG-SIDEBAR] Showing category picker with suggestion:', suggestedCategory);
        } else {
            console.log('[Fitly][DEBUG-SIDEBAR] No category detected — showing quick category picker');
        }
        const pickerResult = await window.showQuickCategoryPicker(displayUrl, pickerOptions);
        if (!pickerResult) {
            // User cancelled picker → abort
            console.log('[Fitly][DEBUG-SIDEBAR] User cancelled category picker, aborting capture');
            return { success: false, skipped: 'category_cancelled' };
        }
        category = pickerResult.category;
        isOwned = pickerResult.isOwned;
        console.log('[Fitly][DEBUG-SIDEBAR] User confirmed category:', category, 'isOwned:', isOwned);
    } else {
        // Picker not available — silent fallback to detected or current filter
        category = suggestedCategory || state.selectedCategory || 'top';
        console.log('[Fitly][DEBUG-SIDEBAR] Picker unavailable, using fallback category:', category);
    }

    // Re-check after async picker resolution. The same capture can arrive through
    // CAPTURE_IMAGE and IMAGE_SELECTED concurrently, both awaiting the same picker.
    // Without this second guard, the later handler toggles the item back off.
    if (isCapturedImageAlreadySelected(displayUrl, originalUrl)) {
        console.log('[Fitly][DEBUG-SIDEBAR] Captured image became selected while awaiting picker, skipping duplicate apply');
        return { success: false, skipped: 'dedup-after-picker' };
    }

    const item = {
        id: `capture-${Date.now()}`,
        imageUrl: displayUrl,
        name: getCategoryLabel(category) || t('captured_item'),
        category,
        sourceUrl,
        originalUrl,
        _originalUrl: originalUrl,
        is_owned: isOwned,
    };

    const historyImageUrl = originalUrl?.startsWith?.('blob:') ? displayUrl : (originalUrl || displayUrl);

    const applySelection = () => {
        console.log('[Fitly][DEBUG-SIDEBAR] ✅ Calling toggleClothingSelection with prepared displayUrl');
        toggleClothingSelection(item);
        if (saveToHistory) {
            persistCapturedClothingHistory(item, historyImageUrl);
        }
        revealTryOnWorkspaceForCapturedItem();
    };

    applySelection();
    return { success: true, item, displayUrl };
}

async function resolveDisplayImageUrl(imageUrl, sourceUrl) {
    const normalizedUrl = typeof window.normalizeImageUrlForSidebar === 'function'
        ? window.normalizeImageUrlForSidebar(imageUrl, sourceUrl)
        : imageUrl;

    if (!normalizedUrl || !normalizedUrl.startsWith('http')) {
        console.log('[Fitly][DEBUG-RESOLVE] Skip: not http URL:', normalizedUrl?.substring(0, 60));
        return normalizedUrl;
    }
    if (!window.fetchImageViaBackground) {
        console.warn('[Fitly][DEBUG-RESOLVE] fetchImageViaBackground not available!');
        return normalizedUrl;
    }
    try {
        console.log('[Fitly][DEBUG-RESOLVE] Proxy fetching via SW:', normalizedUrl.substring(0, 100));
        const dataUrl = await fetchImageViaBackground(normalizedUrl, sourceUrl || null);
        console.log('[Fitly][DEBUG-RESOLVE] Result:', dataUrl ? `data URL (${dataUrl.length} chars)` : 'NULL');
        return dataUrl || normalizedUrl;
    } catch (e) {
        console.warn('[Fitly][DEBUG-RESOLVE] Error:', e?.message);
        return normalizedUrl;
    }
}

function listenForStorageChanges() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes.selectedItems?.newValue) {
            // BUG-020: Basic schema validation — ensure array of objects with required fields
            const items = changes.selectedItems.newValue;
            if (Array.isArray(items) && items.every(i => i && typeof i === 'object' && i.imageUrl)) {
                state.selectedItems = items;
                updateUI();
            } else {
                console.warn('[Fitly] Invalid selectedItems from storage, ignoring:', items);
            }
        }
    });
}

// Expose ra window
window.listenForMessages = listenForMessages;
window.listenForStorageChanges = listenForStorageChanges;
window.handleIncomingCapturedClothingImage = handleIncomingCapturedClothingImage;
