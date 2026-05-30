/**
 * File: setup_event_listeners_and_drag_drop.js
 * Purpose: Thiết lập toàn bộ event listeners, drag-drop, category tabs, tooltips
 * Layer: Presentation
 *
 * Input: DOM đã loaded, các functions từ modules khác
 * Output: Tất cả UI interactions được bind với handlers
 *
 * Flow:
 * 1. setupEventListeners → bind tất cả DOM events
 * 2. setupDragAndDrop → xử lý kéo thả ảnh
 * 3. initCategoryTabs → tab quần áo (top/bottom/dress/shoes)
 * 4. initTooltipSystem → tooltip global
 * 5. Image URL handling / paste URL modal
 */

function setupEventListeners() {
    elements.errorRetryBtn?.addEventListener('click', async () => {
        showErrorOverlay(false);
        // STEP 1: Silent refresh token trước khi retry
        // Giải quyết root cause: retry khi AUTH_EXPIRED sẽ fail lại vì token vẫn hết hạn
        try {
            await chrome.runtime.sendMessage({ type: 'ENSURE_FRESH_TOKEN' });
        } catch (_) { /* best-effort refresh */ }
        // STEP 2: Retry try-on nếu có đủ data
        if (state.modelImage && (state.selectedItems?.length > 0 || state.clothingImage)) {
            processTryOn();
        }
    });

    elements.errorCloseBtn?.addEventListener('click', () => showErrorOverlay(false));
    elements.successCloseBtn?.addEventListener('click', () => showSuccessOverlay(false));
    elements.loadingCancelBtn?.addEventListener('click', () => {
        if (typeof window.cancelActiveTryOn === 'function') {
            window.cancelActiveTryOn();
        }
    });

    elements.loginGoogleBtn?.addEventListener('click', async () => handleGoogleSignInFromSidebar());
    document.querySelector('.social-btn.facebook')?.addEventListener('click', () => handleSocialLogin('facebook'));
    document.querySelector('.social-btn.apple')?.addEventListener('click', () => handleSocialLogin('apple'));

    // Auth tabs
    const authTabs = document.querySelectorAll('.auth-tab');
    authTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            authTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const target = tab.dataset.tab;
            document.getElementById('login-form').classList.toggle('hidden', target !== 'login');
            document.getElementById('register-form').classList.toggle('hidden', target !== 'register');
        });
    });

    document.getElementById('menu-logout')?.addEventListener('click', handleLogout);

    // Toggle hiển thị mật khẩu (HTML dùng class "toggle-password")
    document.querySelectorAll('.toggle-password').forEach(toggle => {
        toggle.addEventListener('click', function () {
            const input = this.previousElementSibling;
            const icon = this.querySelector('.material-symbols-outlined') || this;
            if (input && input.type === 'password') {
                input.type = 'text';
                icon.textContent = 'visibility';
            } else if (input) {
                input.type = 'password';
                icon.textContent = 'visibility_off';
            }
        });
    });

    document.querySelector('.forgot-password')?.addEventListener('click', (e) => {
        e.preventDefault();
        showToast(t('check_email_reset'), 'info');
    });

    // ---- Đăng nhập thủ công ----
    document.getElementById('login-submit-btn')?.addEventListener('click', handleEmailLoginSubmit);
    document.getElementById('login-email')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleEmailLoginSubmit(); });
    document.getElementById('login-password')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleEmailLoginSubmit(); });

    // ---- Đăng ký thủ công ----
    document.getElementById('register-submit-btn')?.addEventListener('click', handleEmailRegisterSubmit);
    document.getElementById('register-confirm-password')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleEmailRegisterSubmit(); });

    // Skip login (đã ẩn, giữ handler phòng khi cần bật lại)
    // document.getElementById('skip-login-btn') handler removed (guest mode disabled)

    // STEP: Logo click → navigate to Home screen of the extension
    document.querySelector('.logo')?.addEventListener('click', () => {
        navigateToHome();
    });


    // STEP: Avatar/Profile button → navigate home if on overlay page, otherwise toggle menu
    elements.profileBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isOverlayPageActive()) {
            navigateToHome();
        } else {
            toggleProfileMenu();
        }
    });

    elements.gemsDisplay?.addEventListener('click', () => toggleGemsPanel());
    document.getElementById('language-btn')?.addEventListener('click', () => toggleLanguagePanel());
    document.getElementById('close-gems-panel')?.addEventListener('click', () => hideGemsPanel());
    document.getElementById('close-language-panel')?.addEventListener('click', () => hideLanguagePanel());

    // Close sidebar button — dismiss the sidePanel entirely
    document.getElementById('close-sidebar-btn')?.addEventListener('click', () => {
        window.close();
    });

    document.querySelectorAll('.gem-package').forEach(pkg => {
        pkg.addEventListener('click', () => purchaseGems(pkg.dataset.package));
    });

    document.querySelectorAll('.language-option').forEach(opt => {
        opt.addEventListener('click', () => changeLanguage(opt.dataset.lang));
    });

    // Model upload
    elements.modelUploadInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) { showToast(t('image_too_large'), 'error'); return; }
        if (!file.type.startsWith('image/')) { showToast(t('select_image_file'), 'error'); return; }
        // [Domain:Privacy] STEP 1 — Require consent before model upload
        if (typeof ensurePrivacyConsent === 'function') {
            const consented = await ensurePrivacyConsent();
            if (!consented) {
                showToast(t('privacy_consent.consent_required'), 'info');
                e.target.value = '';
                return;
            }
        }
        showToast(t('processing_image', window.state?.locale), 'info');
        const reader = new FileReader();
        reader.onload = async (event) => {
            const rawDataUrl = event.target.result;
            try {
                const originalHash = window.generateImageHash ? window.generateImageHash(rawDataUrl) : null;
                state.modelImage = rawDataUrl;
                updateUI();
                const resizedUrl = await resizeImageForStorage(rawDataUrl);
                const added = await addUserModel(resizedUrl, 'upload', originalHash);
                if (added) showToast(t('photo_added_success'), 'success');
            } catch (err) {
                const originalHash = window.generateImageHash ? window.generateImageHash(rawDataUrl) : null;
                const added = await addUserModel(rawDataUrl, 'upload', originalHash);
                if (added) showToast(t('photo_added_success'), 'success');
            }
        };
        reader.readAsDataURL(file);
        e.target.value = '';
    });

    elements.pasteUrlBtn?.addEventListener('click', (e) => { e.stopPropagation(); handlePasteUrl(); });

    document.getElementById('clear-clothing-history')?.addEventListener('click', clearClothingHistory);
    elements.clearAllResults?.addEventListener('click', clearAllResults);

    document.getElementById('view-all-results-btn')?.addEventListener('click', () => openGallery());
    document.getElementById('view-gallery-btn')?.addEventListener('click', () => openGallery());
    document.getElementById('close-gallery-btn')?.addEventListener('click', () => closeGallery());

    document.querySelectorAll('.gallery-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.gallery-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.activeGalleryTab = tab.dataset.tab || 'latest';
            updateGalleryUI();
        });
    });

    elements.clothingImageContainer?.addEventListener('click', () => {
        if (state.selectedItems.length === 0) startImageSelection();
    });

    elements.clothingImageContainer?.addEventListener('dblclick', () => {
        if (state.selectedItems.length > 0) {
            state.selectedItems = [];
            state.clothingImage = null;
            updateUI();
            showToast(t('clothing_removed'));
        }
    });

    // Region Capture button in sidebar — inject capture script into active tab
    document.getElementById('sidebar-region-capture-btn')?.addEventListener('click', (e) => {
        e.stopPropagation(); // Prevent triggering clothingImageContainer click
        startRegionCaptureSelection();
    });

    // Clothing PC Upload
    document.getElementById('sidebar-clothing-upload-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        document.getElementById('clothing-upload-input')?.click();
    });

    document.getElementById('clothing-upload-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await handleDroppedImage(file, 'clothing');
        e.target.value = '';
    });

    elements.tryOnBtn?.addEventListener('click', (e) => processTryOn(e));

    // Inline result buttons
    $('result-download-btn')?.addEventListener('click', () => handleResultDownload());
    $('result-share-btn')?.addEventListener('click', () => handleResultShare());
    $('result-save-btn')?.addEventListener('click', () => handleResultSave());
    $('result-compare-btn')?.addEventListener('click', () => openCompareView());
    $('regenerate-btn')?.addEventListener('click', () => handleResultRegenerate());
    $('result-use-model-btn')?.addEventListener('click', () => handleUseResultAsModel());
    $('result-popup-btn')?.addEventListener('click', () => {
        if (state.currentResultId) openResultPopup(state.currentResultId);
        else if (state.results.length > 0) openResultPopup(state.results[0].id);
    });
    // Preset edit tags — click to directly submit edit request (no free-text input)
    document.querySelectorAll('.edit-suggestion-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const suggestion = btn.dataset.suggestion;
            const editScope = btn.closest('.edit-tab-panel')?.dataset.panel || 'auto';
            if (suggestion) {
                btn.classList.add('active');
                setTimeout(() => btn.classList.remove('active'), 500);
                handlePresetEdit(suggestion, editScope);
            }
        });
    });
    // Edit tabs — only relevant if more quick-edit scopes are re-enabled later
    document.querySelectorAll('.edit-tab-btn').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
            const tabId = tabBtn.dataset.tab;
            if (!tabId) return;
            // Deactivate all tabs + panels
            document.querySelectorAll('.edit-tab-btn').forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-selected', 'false');
            });
            document.querySelectorAll('.edit-tab-panel').forEach(p => p.classList.remove('active'));
            // Activate clicked tab + matching panel
            tabBtn.classList.add('active');
            tabBtn.setAttribute('aria-selected', 'true');
            const panel = document.querySelector(`.edit-tab-panel[data-panel="${tabId}"]`);
            if (panel) panel.classList.add('active');
        });
    });
    // Satisfaction confirmation buttons
    $('result-satisfied-btn')?.addEventListener('click', () => handleSatisfied());
    $('result-unsatisfied-btn')?.addEventListener('click', () => handleUnsatisfied());

    // Close inline result section
    $('close-inline-result-btn')?.addEventListener('click', () => hideResultInline());

    // F1: Clipboard Image Paste (Ctrl+V / Cmd+V)
    // Dán ảnh trực tiếp từ clipboard → model hoặc clothing
    document.addEventListener('paste', async (e) => {
        // Guard: bỏ qua khi đang nhập text hoặc đang xử lý
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (state.isProcessing) return;

        const items = e.clipboardData?.items;
        if (!items) return;

        for (const item of Array.from(items)) {
            if (item.type.startsWith('image/')) {
                e.preventDefault();
                const file = item.getAsFile();
                if (!file) return;

                showToast(t('paste_processing', window.state?.locale) || '📋 Đang xử lý ảnh từ clipboard...', 'info');

                try {
                    const imageDataUrl = await fileToDataUrl(file);

                    if (!state.modelImage) {
                        // [Domain:Privacy] Gate clipboard model paste with consent
                        if (typeof ensurePrivacyConsent === 'function') {
                            const consented = await ensurePrivacyConsent();
                            if (!consented) {
                                showToast(t('privacy_consent.consent_required'), 'info');
                                return;
                            }
                        }
                        // Chưa có model → set model
                        const originalHash = window.generateImageHash ? window.generateImageHash(imageDataUrl) : null;
                        const resizedUrl = await resizeImageForStorage(imageDataUrl);
                        const added = await addUserModel(resizedUrl, 'clipboard-paste', originalHash);
                        if (added) {
                            state.modelImage = resizedUrl;
                            updateUI();
                            showToast(t('model_photo_pasted', window.state?.locale) || '✅ Đã dán ảnh người mẫu từ clipboard', 'success');
                        }
                    } else {
                        // Đã có model → set clothing (mở crop trước nếu ảnh từ clipboard)
                        await handleClothingWithCrop(imageDataUrl, null);
                    }
                } catch (err) {
                    console.error('[Fitly Paste] Failed to process clipboard image:', err);
                    showToast(t('paste_error', window.state?.locale) || '❌ Không thể đọc ảnh từ clipboard', 'error');
                }
                return; // Xử lý 1 ảnh đầu tiên
            }
        }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.key === 'v' || e.key === 'V') { e.preventDefault(); handlePasteUrl(); }
        if ((e.key === 't' || e.key === 'T') && state.modelImage && state.clothingImage && !state.isProcessing) {
            e.preventDefault(); processTryOn();
        }
        if (e.key === 'Enter' && state.modelImage && state.clothingImage && !state.isProcessing) processTryOn();
        if (e.key === 'Escape' && state.activePopups.length > 0) {
            closeResultPopup(state.activePopups[state.activePopups.length - 1]);
        }
        if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && state.results.length > 0) {
            e.preventDefault(); shareResultImage(state.results[0].imageUrl);
        }
        if ((e.key === 'r' || e.key === 'R') && state.results.length > 0) {
            e.preventDefault();
            const activeId = state.activePopups.length > 0 ? state.activePopups[state.activePopups.length - 1] : state.results[0].id;
            renameResult(activeId);
        }
        if (e.key >= '1' && e.key <= '9') {
            const index = parseInt(e.key) - 1;
            if (state.results[index]) { e.preventDefault(); openResultPopup(state.results[index].id); }
        }
    });

    // Photo Quality Tip — dismiss & persistence
    const photoTip = document.getElementById('photo-quality-tip');
    if (photoTip) {
        if (localStorage.getItem('fitly_photo_tip_dismissed') === '1') {
            photoTip.classList.add('hidden');
        }
        document.getElementById('dismiss-photo-tip')?.addEventListener('click', () => {
            photoTip.classList.add('hidden');
            localStorage.setItem('fitly_photo_tip_dismissed', '1');
        });
    }

    // Clothing Quality Tip — dismiss & persistence
    const clothingTip = document.getElementById('clothing-quality-tip');
    if (clothingTip) {
        if (localStorage.getItem('fitly_clothing_tip_dismissed') === '1') {
            clothingTip.classList.add('hidden');
        }
        document.getElementById('dismiss-clothing-tip')?.addEventListener('click', () => {
            clothingTip.classList.add('hidden');
            localStorage.setItem('fitly_clothing_tip_dismissed', '1');
        });
    }

    setupDragAndDrop();
}

// ==========================================
// DRAG & DROP
// ==========================================

function setupDragAndDrop() {
    const dropZones = [
        { element: elements.modelImageContainer, type: 'model' },
        { element: elements.clothingImageContainer, type: 'clothing' }
    ];

    let dragOverlay = null;

    function createDragOverlay() {
        if (dragOverlay) return dragOverlay;
        dragOverlay = document.createElement('div');
        dragOverlay.className = 'drag-overlay';
        dragOverlay.innerHTML = `<div class="drag-content"><span class="drag-icon">📸</span><span class="drag-text">${typeof t === "function" ? t("drop_image_here", {default: "Thả ảnh vào đây"}) : "Thả ảnh vào đây"}</span></div>`;
        return dragOverlay;
    }

    document.body.addEventListener('dragenter', (e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        const overlay = createDragOverlay();
        if (!document.body.contains(overlay)) document.body.appendChild(overlay);
        overlay.classList.add('active');
    });

    document.body.addEventListener('dragleave', (e) => {
        if (e.relatedTarget && document.body.contains(e.relatedTarget)) return;
        dragOverlay?.classList.remove('active');
    });

    document.body.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    });

    document.body.addEventListener('drop', async (e) => {
        e.preventDefault();
        dragOverlay?.classList.remove('active');

        // F3: Detect drop position → model or clothing
        const dropY = e.clientY;
        const bodyRect = document.body.getBoundingClientRect();
        const isTopHalf = dropY < bodyRect.height / 2;
        let targetType = 'clothing';
        if (!state.modelImage) targetType = 'model';
        else if (isTopHalf && state.modelImage) {
            const modelRect = elements.modelImageContainer?.getBoundingClientRect();
            if (modelRect && dropY < modelRect.bottom + 50) targetType = 'model';
        }

        // Case 1: File dragged from desktop/file manager
        const files = e.dataTransfer.files;
        if (files.length > 0) {
            const file = files[0];
            if (!file.type.startsWith('image/')) { showToast(t('drop_image_file'), 'error'); return; }
            await handleDroppedImage(file, targetType);
            return;
        }

        // Case 2 (F3): Image dragged from another browser tab/page
        // Extract img src from text/html data
        const html = e.dataTransfer.getData('text/html');
        const imgMatch = html?.match(/<img[^>]+src="([^"]+)"/);
        if (imgMatch?.[1]) {
            const imgUrl = imgMatch[1];
            showToast(t('processing_dragged_image', window.state?.locale) || '📸 Đang xử lý ảnh kéo thả...', 'info');

            try {
                // Fetch qua background để bypass CORS
                let dataUrl = null;
                if (window.fetchImageViaBackground) {
                    dataUrl = await fetchImageViaBackground(imgUrl);
                }
                if (!dataUrl) {
                    // Fallback: thử load trực tiếp qua canvas
                    dataUrl = await loadImageAsDataUrl(imgUrl);
                }

                if (dataUrl) {
                    if (targetType === 'model') {
                        // [Domain:Privacy] Gate web-drag model with consent
                        if (typeof ensurePrivacyConsent === 'function') {
                            const consented = await ensurePrivacyConsent();
                            if (!consented) {
                                showToast(t('privacy_consent.consent_required'), 'info');
                                return;
                            }
                        }
                        const originalHash = window.generateImageHash ? window.generateImageHash(dataUrl) : null;
                        const resizedUrl = await resizeImageForStorage(dataUrl);
                        const added = await addUserModel(resizedUrl, 'web-drag', originalHash);
                        if (added) {
                            state.modelImage = resizedUrl;
                            updateUI();
                            showToast(t('model_photo_added', window.state?.locale) || '✅ Đã nhận ảnh người mẫu', 'success');
                        }
                    } else {
                        // Clothing → mở crop modal trước
                        await handleClothingWithCrop(dataUrl, imgUrl);
                    }
                } else {
                    showToast(t('cannot_load_dragged_image', window.state?.locale) || '❌ Không thể tải ảnh kéo thả. Thử lưu ảnh rồi upload.', 'error');
                }
            } catch (err) {
                console.error('[Fitly DragWeb] Failed:', err);
                showToast(t('drag_image_error', window.state?.locale) || '❌ Không thể tải ảnh — thử copy ảnh rồi dán (Ctrl+V)', 'error');
            }
            return;
        }

        // Case 3: Plain URL text dropped
        const plainUrl = e.dataTransfer.getData('text/plain');
        if (plainUrl && (plainUrl.startsWith('http://') || plainUrl.startsWith('https://'))) {
            if (targetType === 'clothing') {
                await validateAndSetClothingImage(plainUrl.trim());
            } else {
                showToast(t('drop_image_file', window.state?.locale), 'error');
            }
        }
    });

    dropZones.forEach(({ element, type }) => {
        if (!element) return;
        element.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); element.classList.add('drag-over'); });
        element.addEventListener('dragleave', (e) => { e.preventDefault(); element.classList.remove('drag-over'); });
        element.addEventListener('drop', async (e) => {
            e.preventDefault(); e.stopPropagation();
            element.classList.remove('drag-over');
            dragOverlay?.classList.remove('active');
            const files = e.dataTransfer.files;
            if (files.length === 0) return;
            const file = files[0];
            if (!file.type.startsWith('image/')) { showToast(t('drop_image_file'), 'error'); return; }
            await handleDroppedImage(file, type);
        });
    });
}

async function handleDroppedImage(file, type) {
    if (file.size > 10 * 1024 * 1024) { showToast(t('image_too_large'), 'error'); return; }
    showToast(t('processing_image', window.state?.locale), 'info');
    try {
        const imageUrl = await fileToDataUrl(file);
        if (type === 'model') {
            // [Domain:Privacy] Gate file-drop model with consent
            if (typeof ensurePrivacyConsent === 'function') {
                const consented = await ensurePrivacyConsent();
                if (!consented) {
                    showToast(t('privacy_consent.consent_required'), 'info');
                    return;
                }
            }
            const originalHash = window.generateImageHash ? window.generateImageHash(imageUrl) : null;
            const resizedUrl = await resizeImageForStorage(imageUrl);
            const added = await addUserModel(resizedUrl, 'drag-drop', originalHash);
            if (added) { state.modelImage = resizedUrl; updateUI(); showToast(t('model_photo_added'), 'success'); }
        } else {
            let cat = state.selectedCategory;
            if (!cat || cat === 'all' || cat === 'unknown' || cat === 'outfit') {
                cat = 'top';
            }
            if (window.toggleClothingSelection) {
                window.toggleClothingSelection({
                    id: `drop-${Date.now()}`,
                    imageUrl: imageUrl,
                    name: (typeof getCategoryLabel === 'function' ? getCategoryLabel(cat) : '') || t('uploaded_item') || 'Đồ tải lên',
                    category: cat,
                    sourceUrl: null,
                    originalUrl: imageUrl,
                    _originalUrl: imageUrl
                });
            } else {
                state.clothingImage = imageUrl;
                state.clothingSourceUrl = null;
                state.selectedItems = [{
                    id: `drop-${Date.now()}`,
                    imageUrl: imageUrl,
                    category: cat,
                    name: 'Đồ tải lên'
                }];
                updateUI();
            }
            if (state.modelImage && state.gemsBalance >= GEM_COST_STANDARD) {
                setTimeout(() => showToast(t('press_t_to_try'), 'info'), 1500);
            }
        }
    } catch (error) {
        showToast(t('cannot_read_image'), 'error');
    }
}

function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// ==========================================
// IMAGE URL PASTE
// ==========================================

async function handlePasteUrl() {
    try {
        const url = await navigator.clipboard.readText();
        if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
            await validateAndSetClothingImage(url.trim());
        } else {
            showToast(t('invalid_url'), 'error');
        }
    } catch (error) {
        const url = prompt('Dán URL ảnh quần áo:\n\n💡 Mẹo: Chuột phải vào ảnh → Copy image address');
        if (url && url.trim() && url.startsWith('http')) {
            await validateAndSetClothingImage(url.trim());
        } else if (url) {
            showToast(t('invalid_url_short'), 'error');
        }
    }
}

// ==========================================
// F4: CROP FOR CLOTHING — Open crop modal before setting clothing
// ==========================================

/**
 * handleClothingWithCrop — Mở crop modal cho ảnh clothing từ web/paste
 * Flow: ảnh → showImageCropModal → user chọn vùng → set clothing
 *
 * @param {string} imageUrl - dataUrl hoặc URL của ảnh
 * @param {string|null} sourceUrl - URL gốc từ web (nếu có)
 */
async function handleClothingWithCrop(imageUrl, sourceUrl) {
    let cat = state.selectedCategory;
    if (!cat || cat === 'all' || cat === 'unknown' || cat === 'outfit') {
        cat = 'top';
    }

    if (!window.showImageCropModal) {
        // Fallback: không có crop modal → set trực tiếp
        if (window.toggleClothingSelection) {
            window.toggleClothingSelection({
                id: `crop-fallback-${Date.now()}`,
                imageUrl: imageUrl,
                name: (typeof getCategoryLabel === 'function' ? getCategoryLabel(cat) : '') || t('uploaded_item') || 'Đồ tải lên',
                category: cat,
                sourceUrl: sourceUrl,
                originalUrl: imageUrl,
                _originalUrl: imageUrl
            });
        } else {
            state.clothingImage = imageUrl;
            state.clothingSourceUrl = sourceUrl;
            state.selectedItems = [{
                id: `crop-fallback-${Date.now()}`,
                imageUrl: imageUrl,
                category: cat,
                name: 'Đồ tải lên'
            }];
            updateUI();
        }
        showToast(t('clothing_photo_added', window.state?.locale), 'success');
        return;
    }

    try {
        const result = await showImageCropModal(imageUrl, {
            title: t('image_crop.clothing_title') || 'Chọn vùng quần áo',
            subtitle: t('image_crop.clothing_subtitle') || 'Kéo để chọn vùng chứa món đồ bạn muốn thử. Cắt bỏ phần thừa, text hoặc logo.',
            confirmText: t('image_crop.confirm') || 'Xác nhận',
            fullText: t('image_crop.use_full') || 'Dùng toàn bộ ảnh'
        });

        if (result.action === 'confirm' && result.croppedDataUrl) {
            if (window.toggleClothingSelection) {
                window.toggleClothingSelection({
                    id: `crop-${Date.now()}`,
                    imageUrl: result.croppedDataUrl,
                    name: (typeof getCategoryLabel === 'function' ? getCategoryLabel(cat) : '') || t('cropped_item') || 'Đồ đã cắt',
                    category: cat,
                    sourceUrl: sourceUrl,
                    originalUrl: imageUrl,
                    _originalUrl: imageUrl
                });
            } else {
                state.clothingImage = result.croppedDataUrl;
                state.clothingSourceUrl = sourceUrl;
                state.selectedItems = [{
                    id: `crop-${Date.now()}`,
                    imageUrl: result.croppedDataUrl,
                    category: cat,
                    name: 'Đồ đã cắt'
                }];
                updateUI();
            }
            showToast(t('clothing_cropped_success', window.state?.locale) || '✅ Đã chọn vùng quần áo', 'success');
        } else if (result.action === 'full') {
            if (window.toggleClothingSelection) {
                window.toggleClothingSelection({
                    id: `full-${Date.now()}`,
                    imageUrl: imageUrl,
                    name: (typeof getCategoryLabel === 'function' ? getCategoryLabel(cat) : '') || t('uploaded_item') || 'Đồ tải lên',
                    category: cat,
                    sourceUrl: sourceUrl,
                    originalUrl: imageUrl,
                    _originalUrl: imageUrl
                });
            } else {
                state.clothingImage = imageUrl;
                state.clothingSourceUrl = sourceUrl;
                state.selectedItems = [{
                    id: `full-${Date.now()}`,
                    imageUrl: imageUrl,
                    category: cat,
                    name: 'Đồ tải lên'
                }];
                updateUI();
            }
            showToast(t('clothing_photo_added', window.state?.locale), 'success');
        }
        // action === 'cancel' → do nothing
    } catch (err) {
        console.error('[Fitly CropClothing] Modal error:', err);
        // Fallback: set trực tiếp
        if (window.toggleClothingSelection) {
            window.toggleClothingSelection({
                id: `crop-err-${Date.now()}`,
                imageUrl: imageUrl,
                name: (typeof getCategoryLabel === 'function' ? getCategoryLabel(cat) : '') || t('uploaded_item') || 'Đồ tải lên',
                category: cat,
                sourceUrl: sourceUrl,
                originalUrl: imageUrl,
                _originalUrl: imageUrl
            });
        } else {
            state.clothingImage = imageUrl;
            state.clothingSourceUrl = sourceUrl;
            state.selectedItems = [{
                id: `crop-err-${Date.now()}`,
                imageUrl: imageUrl,
                category: cat,
                name: 'Đồ tải lên'
            }];
            updateUI();
        }
        showToast(t('clothing_photo_added', window.state?.locale), 'success');
    }

    if (state.modelImage && state.gemsBalance >= GEM_COST_STANDARD) {
        setTimeout(() => showToast(t('press_t_to_try', window.state?.locale), 'info'), 1500);
    }
}

// ==========================================
// F3 HELPER: Load image from URL as dataUrl via canvas
// ==========================================

/**
 * loadImageAsDataUrl — Load ảnh từ URL qua Image + Canvas → dataUrl
 * Dùng khi fetchImageViaBackground không khả dụng
 */
function loadImageAsDataUrl(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timeout = setTimeout(() => reject(new Error('Timeout')), 10000);
        img.onload = () => {
            clearTimeout(timeout);
            try {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                canvas.getContext('2d')?.drawImage(img, 0, 0);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.80);
                resolve(dataUrl);
            } catch (err) {
                reject(err);
            }
        };
        img.onerror = () => { clearTimeout(timeout); reject(new Error('Image load failed')); };
        img.src = url;
    });
}

async function validateAndSetClothingImage(url) {
    showToast(t('checking_image'), 'info');
    try {
        const prepared = typeof window.resolveUsableImageForSidebar === 'function'
            ? await window.resolveUsableImageForSidebar(url, null)
            : { ok: await testImageLoadable(url), displayUrl: url };

        if (prepared.ok) {
            const finalUrl = prepared.displayUrl || url;
            let cat = state.selectedCategory;
            if (!cat || cat === 'all' || cat === 'unknown' || cat === 'outfit') {
                cat = 'top';
            }
            if (window.toggleClothingSelection) {
                window.toggleClothingSelection({
                    id: `paste-${Date.now()}`,
                    imageUrl: finalUrl,
                    name: (typeof getCategoryLabel === 'function' ? getCategoryLabel(cat) : '') || t('uploaded_item') || 'Đồ tải lên',
                    category: cat,
                    sourceUrl: null,
                    originalUrl: url,
                    _originalUrl: url
                });
            } else {
                state.clothingImage = finalUrl;
                state.clothingSourceUrl = null;
                state.selectedItems = [{
                    id: `paste-${Date.now()}`,
                    imageUrl: finalUrl,
                    category: cat,
                    name: 'Đồ tải lên'
                }];
                updateUI();
            }
            showToast(t('image_added_success'), 'success');
        } else {
            showImageErrorModal(prepared.displayUrl || url);
        }
    } catch {
        showImageErrorModal(url);
    }
}

function testImageLoadable(url) {
    return new Promise((resolve) => {
        const img = new Image();
        const timeout = setTimeout(() => resolve(false), 8000);
        img.onload = () => { clearTimeout(timeout); resolve(true); };
        img.onerror = () => { clearTimeout(timeout); resolve(true); }; // Network block → still let try
        img.src = url;
    });
}

function startRegionCaptureSelection(options = {}) {
    const {
        showStartToast = true,
        showFailureToast = true,
    } = options;

    return new Promise((resolve) => {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const tab = tabs?.[0];
            if (!tab) {
                resolve({ success: false, reason: 'missing_tab' });
                return;
            }

            const url = tab.url || '';
            if (url.startsWith('chrome://') || url.startsWith('chrome-extension://') || url.startsWith('about:') || url.startsWith('edge://')) {
                if (showFailureToast) {
                    showToast(t('screenshot_blocked', window.state?.locale), 'error');
                }
                resolve({ success: false, reason: 'protected' });
                return;
            }

            chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content_scripts/region_capture_mode.js']
            }).then(() => {
                if (showStartToast) {
                    showToast(t('select_clothing_region', window.state?.locale), 'info');
                }
                resolve({ success: true });
            }).catch((err) => {
                console.warn('[Fitly Sidebar] Failed to inject region capture:', err.message);
                if (showFailureToast) {
                    showToast(t('cannot_run_page', window.state?.locale), 'error');
                }
                resolve({ success: false, reason: 'script', error: err });
            });
        });
    });
}

function showImageErrorModal(url, options = {}) {
    const existing = document.querySelector('.image-error-modal');
    if (existing) existing.remove();

    const {
        title = t('image_unavailable', { default: 'Cannot load this image' }),
        description = t('image_protected', { default: 'This site may be blocking direct image access. This is common on e-commerce pages.' }),
        actions = [
            {
                action: 'region',
                label: `📷 ${t('capture_region_label', { default: 'Select area' })}`,
                className: 'primary',
                onClick: () => startRegionCaptureSelection(),
            },
            {
                action: 'retry',
                label: `🔗 ${t('retry_other_url', { default: 'Try another URL' })}`,
                className: 'secondary',
                onClick: () => {
                    const newUrl = prompt(t('paste_url_prompt', { default: 'Paste the clothing image URL here:' }));
                    if (newUrl?.trim()?.startsWith('http')) validateAndSetClothingImage(newUrl.trim());
                },
            },
            {
                action: 'close',
                label: t('close', { default: 'Close' }),
                className: 'tertiary',
            }
        ],
    } = options;

    const modal = document.createElement('div');
    modal.className = 'image-error-modal';
    modal.innerHTML = `
        <div class="modal-backdrop"></div>
        <div class="modal-content">
            <div class="modal-header"><span class="modal-icon">😅</span><h3>${title}</h3></div>
            <p>${description}</p>
            <div class="modal-actions">${actions.map((action) => `
                <button class="modal-btn ${action.className || 'secondary'}" data-action="${action.action}">${action.label}</button>
            `).join('')}</div>
        </div>`;
    document.body.appendChild(modal);

    actions.forEach((action) => {
        modal.querySelector(`[data-action="${action.action}"]`)?.addEventListener('click', () => {
            modal.remove();
            action.onClick?.({ url, modal });
        });
    });

    modal.querySelector('.modal-backdrop').addEventListener('click', () => modal.remove());
}

function startImageSelection() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs[0];
        if (!tab) return;

        if (typeof window.startFitlyPageImagePicker !== 'function') {
            console.warn('[Fitly] Sidebar page_image_picker helper is not available');
            showCannotSelectModal('script');
            return;
        }

        window.startFitlyPageImagePicker(tab, {
            showToast,
            showCannotSelectModal,
            translate: t,
        });
    });
}

function showCannotSelectModal(reason) {
    const existing = document.querySelector('.cannot-select-modal');
    if (existing) existing.remove();
    const messages = {
        protected: {
            title: t('cannot_select.protected_title', { default: 'Cannot select images on this page' }),
            description: t('cannot_select.protected_description', { default: 'This is a protected system page. Open a shopping website to try on clothes.' })
        },
        script: {
            title: t('cannot_select.script_title', { default: 'Cannot start image selection' }),
            description: t('cannot_select.script_description', { default: 'This website may be blocking the extension.' })
        }
    };
    const msg = messages[reason] || messages.script;
    const modal = document.createElement('div');
    modal.className = 'cannot-select-modal';
    modal.innerHTML = `
        <div class="modal-backdrop"></div>
        <div class="modal-content">
            <div class="modal-header"><span class="modal-icon">😔</span><h3>${msg.title}</h3></div>
            <p>${msg.description}</p>
            <div class="modal-actions">
                <button class="modal-btn primary" data-action="paste">🔗 ${t('cannot_select.paste_now', { default: 'Paste URL now' })}</button>
                <button class="modal-btn tertiary" data-action="close">${t('close', { default: 'Close' })}</button>
            </div>
        </div>`;
    document.body.appendChild(modal);
    modal.querySelector('[data-action="paste"]').addEventListener('click', () => { modal.remove(); handlePasteUrl(); });
    modal.querySelector('[data-action="close"]').addEventListener('click', () => modal.remove());
    modal.querySelector('.modal-backdrop').addEventListener('click', () => modal.remove());
}

// ==========================================
// CATEGORY TABS
// ==========================================

function initCategoryTabs() {
    const tabContainer = document.getElementById('category-tabs');
    if (!tabContainer) return;
    // STEP 1: Query đúng class .cat-tab (HTML dùng .cat-tab, không phải .category-tab)
    const tabs = tabContainer.querySelectorAll('.cat-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            // STEP 2: Toggle active state
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            // STEP 3: Update selected category trong state
            state.selectedCategory = tab.dataset.category || 'top';
            // STEP 4: Re-render clothing list filtered by new category
            if (window.renderClothingHistory) renderClothingHistory();
        });
    });
}

// ==========================================
// TOOLTIP SYSTEM
// ==========================================

let tooltipEl = null;

function initTooltipSystem() {
    document.addEventListener('mouseover', (e) => {
        const target = e.target.closest('[data-tooltip]');
        if (!target) return;
        const text = target.getAttribute('data-tooltip');
        if (!text) return;
        showGlobalTooltip(target, text);
    });
    document.addEventListener('mouseout', (e) => {
        const target = e.target.closest('[data-tooltip]');
        if (target) hideGlobalTooltip();
    });
    document.addEventListener('scroll', hideGlobalTooltip, true);
}

function showGlobalTooltip(target, text) {
    if (!tooltipEl) {
        tooltipEl = document.createElement('div');
        tooltipEl.className = 'global-tooltip';
        document.body.appendChild(tooltipEl);
    }
    tooltipEl.textContent = text;
    const rect = target.getBoundingClientRect();
    const tipRect = tooltipEl.getBoundingClientRect();
    tooltipEl.style.left = `${rect.left + rect.width / 2 - tipRect.width / 2}px`;
    tooltipEl.style.top = `${rect.top - tipRect.height - 8}px`;
    tooltipEl.classList.add('visible');
}

function hideGlobalTooltip() {
    tooltipEl?.classList.remove('visible');
}

async function loadCachedFallback(imgElement, cachedKey) {
    if (!cachedKey) return;
    try {
        if (window.imageCache) {
            const cached = await window.imageCache.getCachedImage(cachedKey);
            if (cached) {
                imgElement.src = cached;
                return;
            }
        }
        
        try {
            const storage = await chrome.storage.local.get('clothing_thumbnails');
            const thumbnails = storage.clothing_thumbnails || {};
            if (thumbnails[cachedKey]) {
                imgElement.src = thumbnails[cachedKey];
                return;
            }
        } catch (e) {
            console.warn('[Fitly] Failed to read thumbnails from storage:', e);
        }

        imgElement.style.display = 'none';
        const parent = imgElement.closest('.clothing-history-item') || imgElement.closest('.quick-carousel-item');
        if (parent) { parent.title = typeof t === 'function' ? t('image_unavailable', {default: 'Ảnh không khả dụng'}) : 'Ảnh không khả dụng'; parent.style.opacity = '0.5'; }
    } catch (error) {
        console.warn('[Fitly] Cache fallback failed:', error.message);
    }
}

async function cacheLocalUploadImages() {
    if (!window.imageCache) return;
    for (const item of state.recentClothing) {
        const isLocalUpload = item.sourceType === 'local_upload';
        const isDataUrl = item.imageUrl?.startsWith('data:') || item.imageUrl?.startsWith('blob:');
        const key = item.cachedKey || item.id;
        if ((isLocalUpload || isDataUrl) && key && !item._cached) {
            const cached = await window.imageCache.cacheImage(key, item.imageUrl);
            if (cached) {
                item._cached = true;
                if (!item.cachedKey) {
                    item.cachedKey = key;
                    chrome.runtime.sendMessage({ type: 'SAVE_RECENT_CLOTHING', data: { ...item, cachedKey: key } }).catch(() => { });
                }
            }
        }
    }
}

// ==========================================
// NAVIGATE TO HOME — Close all overlay sections
// ==========================================

/**
 * Check if any overlay page (help, wardrobe, all-outfits, share-lookbook) is currently visible
 * @returns {boolean}
 */
function isOverlayPageActive() {
    const overlayIds = ['help-section', 'wardrobe-section', 'share-lookbook-section', 'compare-outfit-section'];
    return overlayIds.some(id => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
    });
}

/**
 * Navigate back to home — close all overlay sections and panels
 */
function navigateToHome() {
    // STEP 1: Close overlay pages
    if (typeof closeHelpPage === 'function') closeHelpPage();
    if (typeof closeWardrobe === 'function') closeWardrobe();
    if (typeof closeAllOutfits === 'function') closeAllOutfits();
    if (typeof closeShareLookbook === 'function') closeShareLookbook();
    if (typeof closeCompareView === 'function') closeCompareView();

    // STEP 2: Close utility panels
    if (typeof hideGemsPanel === 'function') hideGemsPanel();
    if (typeof hideLanguagePanel === 'function') hideLanguagePanel();
    if (typeof hideProfileMenu === 'function') hideProfileMenu();
}

// Expose ra window
window.setupEventListeners = setupEventListeners;
window.setupDragAndDrop = setupDragAndDrop;
window.handleDroppedImage = handleDroppedImage;
window.fileToDataUrl = fileToDataUrl;
window.handlePasteUrl = handlePasteUrl;
window.validateAndSetClothingImage = validateAndSetClothingImage;
window.testImageLoadable = testImageLoadable;
window.showImageErrorModal = showImageErrorModal;
window.startRegionCaptureSelection = startRegionCaptureSelection;
window.startImageSelection = startImageSelection;
window.showCannotSelectModal = showCannotSelectModal;
window.initCategoryTabs = initCategoryTabs;
window.initTooltipSystem = initTooltipSystem;
window.showGlobalTooltip = showGlobalTooltip;
window.hideGlobalTooltip = hideGlobalTooltip;
window.loadCachedFallback = loadCachedFallback;
window.cacheLocalUploadImages = cacheLocalUploadImages;
window.navigateToHome = navigateToHome;
window.isOverlayPageActive = isOverlayPageActive;
window.handleClothingWithCrop = handleClothingWithCrop;
window.loadImageAsDataUrl = loadImageAsDataUrl;
