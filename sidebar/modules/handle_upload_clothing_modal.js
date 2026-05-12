/**
 * File: handle_upload_clothing_modal.js
 * Purpose: Modal cho phép user upload ảnh quần áo trực tiếp từ device hoặc chọn từ trang web vào tủ đồ
 * Layer: Presentation
 *
 * Data Contract:
 * - Input: File từ device hoặc ảnh người dùng chọn trực tiếp trên trang web
 * - Output: Gửi UPLOAD_CLOTHING_TO_WARDROBE message đến background với base64 image + category
 *
 * Flow:
 * 1. openUploadClothingModal() → show modal với 2 tab (Upload / Chọn ảnh từ web)
 * 2. User chọn file HOẶC chọn trực tiếp món đồ trên trang web → preview + validate
 * 3. User chọn category chip → enable save button
 * 4. User confirm → convert to base64 → gửi UPLOAD_CLOTHING_TO_WARDROBE → toast success → đóng modal
 *
 * Edge Cases:
 * - File quá lớn (>10MB) → báo lỗi
 * - File không phải ảnh → báo lỗi
 * - Ảnh kích thước quá nhỏ → cảnh báo (non-blocking)
 * - User chưa đăng nhập → yêu cầu đăng nhập
 */

// ==========================================
// CONSTANTS
// ==========================================

const UPLOAD_MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const UPLOAD_MIN_WIDTH = 100;
const UPLOAD_MIN_HEIGHT = 100;
const UPLOAD_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const UPLOAD_SLOT_CATEGORIES = new Set(['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessories', 'outfit']);
const UPLOAD_BACKDROP_CLICK_GUARD_MS = 900;

// ==========================================
// STATE
// ==========================================

let _uploadBase64 = null;
let _uploadSelectedCategory = null;
let _uploadActiveTab = 'upload'; // 'upload' | 'web'
let _uploadSourceMode = null; // 'upload' | 'web' | null
let _uploadLastWebSelectionSignature = null;
let _uploadLastWebSelectionAt = 0;
let _uploadIsOwned = true;
let _uploadIsClosing = false;
let _uploadBackdropCloseGuardUntil = 0;
let _uploadContext = {
    targetCategory: null,
    autoSelectSlot: false,
    onUploaded: null,
};

function _guardUploadBackdropClose(durationMs = UPLOAD_BACKDROP_CLICK_GUARD_MS) {
    _uploadBackdropCloseGuardUntil = Math.max(
        _uploadBackdropCloseGuardUntil,
        Date.now() + Math.max(0, Number(durationMs) || 0)
    );
}

function _isUploadBackdropCloseGuardActive() {
    return Date.now() < _uploadBackdropCloseGuardUntil;
}

function _isDomEventLike(value) {
    return !!value
        && typeof value === 'object'
        && typeof value.preventDefault === 'function'
        && ('target' in value || 'currentTarget' in value);
}

function _normalizeUploadCategory(category) {
    if (typeof category !== 'string') return null;
    const normalized = category.trim().toLowerCase();

    const aliasMap = {
        ao: 'top',
        top: 'top',
        shirt: 'top',
        tshirt: 'top',
        quan: 'bottom',
        bottom: 'bottom',
        pants: 'bottom',
        trousers: 'bottom',
        vay: 'dress',
        dam: 'dress',
        dress: 'dress',
        aokhoac: 'outerwear',
        outerwear: 'outerwear',
        jacket: 'outerwear',
        coat: 'outerwear',
        giay: 'shoes',
        shoes: 'shoes',
        sneaker: 'shoes',
        phukien: 'accessories',
        accessory: 'accessories',
        accessories: 'accessories',
        outfit: 'outfit',
        cabo: 'outfit',
        lookbook: 'outfit',
        fulloutfit: 'outfit',
    };

    const mapped = aliasMap[normalized] || normalized;
    return UPLOAD_SLOT_CATEGORIES.has(mapped) ? mapped : null;
}

function _resolveUploadOpenContext(input) {
    const defaultCtx = {
        targetCategory: null,
        autoSelectSlot: false,
        onUploaded: null,
    };

    if (!input || _isDomEventLike(input)) {
        return defaultCtx;
    }

    if (typeof input === 'string') {
        return {
            ...defaultCtx,
            targetCategory: _normalizeUploadCategory(input),
        };
    }

    if (typeof input === 'object') {
        const category =
            _normalizeUploadCategory(input.presetCategory)
            || _normalizeUploadCategory(input.targetCategory)
            || _normalizeUploadCategory(input.category);

        return {
            ...defaultCtx,
            targetCategory: category,
            autoSelectSlot: !!input.autoSelectSlot,
            onUploaded: typeof input.onUploaded === 'function' ? input.onUploaded : null,
        };
    }

    return defaultCtx;
}

function _toSlotItem(rawItem, fallbackCategory) {
    if (!rawItem) return null;
    const imageUrl = rawItem.imageUrl || rawItem.image_url;
    if (!imageUrl) return null;

    return {
        id: rawItem.id || `uploaded-${Date.now()}`,
        imageUrl,
        name: rawItem.name || 'Uploaded Item',
        category: _normalizeUploadCategory(rawItem.category) || fallbackCategory || 'top',
        sourceUrl: rawItem.sourceUrl || rawItem.source_url || '',
        subCategory: rawItem.subCategory || rawItem.sub_category || undefined,
        sub_category: rawItem.subCategory || rawItem.sub_category || undefined,
        saved: true,
    };
}

// ==========================================
// OPEN / CLOSE MODAL
// ==========================================

function openUploadClothingModal(presetCategory) {
    const openCtx = _resolveUploadOpenContext(presetCategory);

    _uploadBase64 = null;
    _uploadSelectedCategory = null;
    _uploadActiveTab = 'upload';
    _uploadSourceMode = null;
    _uploadLastWebSelectionSignature = null;
    _uploadLastWebSelectionAt = 0;
    _uploadIsClosing = false;
    _uploadBackdropCloseGuardUntil = 0;
    _uploadContext = openCtx;

    const modal = document.getElementById('upload-clothing-modal');
    if (!modal) return;

    // Reset UI
    _resetUploadModal();

    // If preset category is provided (from slot dropdown), auto-select it
    if (openCtx.targetCategory) {
        _selectUploadCategory(openCtx.targetCategory);
    }

    // Show modal
    modal.classList.remove('hidden');
    requestAnimationFrame(() => {
        modal.classList.add('visible');
    });
    _guardUploadBackdropClose();
}

function closeUploadClothingModal() {
    const modal = document.getElementById('upload-clothing-modal');
    if (!modal) return;

    _uploadIsClosing = true;
    _uploadBackdropCloseGuardUntil = 0;
    modal.classList.remove('visible');
    setTimeout(() => {
        modal.classList.add('hidden');
        _uploadBase64 = null;
        _uploadSelectedCategory = null;
        _uploadSourceMode = null;
        _uploadLastWebSelectionSignature = null;
        _uploadLastWebSelectionAt = 0;
        _uploadIsClosing = false;
        _uploadContext = { targetCategory: null, autoSelectSlot: false, onUploaded: null };
        _resetUploadModal();
    }, 250);
}

function _resetUploadModal() {
    // Reset preview
    const previewImg = document.getElementById('upload-preview-img');
    const previewPlaceholder = document.getElementById('upload-preview-placeholder');
    if (previewImg) { previewImg.src = ''; previewImg.classList.add('hidden'); }
    if (previewPlaceholder) previewPlaceholder.classList.remove('hidden');

    // Reset file input
    const fileInput = document.getElementById('upload-clothing-file-input');
    if (fileInput) fileInput.value = '';

    // Reset category chips
    const chips = document.querySelectorAll('#upload-clothing-modal .upload-category-chip');
    chips.forEach(chip => chip.classList.remove('active'));

    // Reset button
    _updateUploadSaveButton();

    // Reset tabs
    _switchUploadTab('upload');

    // Hide loading
    const loadingOverlay = document.getElementById('upload-loading-overlay');
    if (loadingOverlay) loadingOverlay.classList.add('hidden');

    // Hide error
    const errorBanner = document.getElementById('upload-error-banner');
    if (errorBanner) errorBanner.classList.add('hidden');

    // Reset ownership toggle to default (owned)
    _uploadIsOwned = true;
    const ownershipBtns = document.querySelectorAll('#upload-clothing-modal .upload-ownership-btn');
    ownershipBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.owned === 'true');
    });

    _syncUploadWebPickerState();
}

// ==========================================
// TAB SWITCHING
// ==========================================

function _switchUploadTab(tab) {
    _uploadActiveTab = tab;
    const uploadContentEl = document.getElementById('upload-content-upload');
    const webContentEl = document.getElementById('upload-content-web');
    const tabBtnUpload = document.getElementById('upload-tab-btn-upload');
    const tabBtnWeb = document.getElementById('upload-tab-btn-web');

    if (tab === 'upload') {
        uploadContentEl?.classList.remove('hidden');
        webContentEl?.classList.add('hidden');
        tabBtnUpload?.classList.add('active');
        tabBtnWeb?.classList.remove('active');
    } else {
        uploadContentEl?.classList.add('hidden');
        webContentEl?.classList.remove('hidden');
        tabBtnUpload?.classList.remove('active');
        tabBtnWeb?.classList.add('active');
    }

    _syncUploadWebPickerState();
}

// ==========================================
// FILE PICKER
// ==========================================

function _handleFileSelect(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!UPLOAD_ACCEPTED_TYPES.includes(file.type)) {
        _showUploadError('Chỉ hỗ trợ ảnh JPG, PNG, WebP hoặc GIF.');
        return;
    }

    // Validate file size
    if (file.size > UPLOAD_MAX_FILE_SIZE) {
        _showUploadError('Ảnh quá lớn (tối đa 10MB). Vui lòng chọn ảnh nhỏ hơn.');
        return;
    }

    _hideUploadError();

    const reader = new FileReader();
    reader.onload = (e) => {
        const base64 = e.target.result;
        _setUploadPreview(base64);
        _uploadBase64 = base64;
        _uploadSourceMode = 'upload';
        _syncUploadWebPickerState();
        _updateUploadSaveButton();
    };
    reader.onerror = () => {
        _showUploadError('Không thể đọc file. Vui lòng thử lại.');
    };
    reader.readAsDataURL(file);
}

// ==========================================
// WEB PICKER
// ==========================================

function _isUploadModalVisible() {
    const modal = document.getElementById('upload-clothing-modal');
    return !!modal && !modal.classList.contains('hidden') && !_uploadIsClosing;
}

function _buildUploadWebSelectionSignature(payload = {}) {
    return payload.originalUrl || payload.imageUrl || null;
}

function _clearPendingCapturedImageStorage() {
    return chrome.storage?.session?.remove?.(['pending_clothing_image', 'pending_source_url', 'pending_original_url'])
        || Promise.resolve();
}

function _syncUploadWebPickerState() {
    const shell = document.getElementById('upload-web-picker-shell');
    const icon = document.getElementById('upload-web-picker-icon');
    const title = document.getElementById('upload-web-picker-title');
    const hint = document.getElementById('upload-web-picker-hint');
    const hasWebSelection = _uploadSourceMode === 'web' && !!_uploadBase64;

    shell?.classList.toggle('has-selection', hasWebSelection);

    if (icon) {
        icon.textContent = hasWebSelection ? 'check' : 'add';
    }
    if (title) {
        title.textContent = hasWebSelection
            ? (typeof t === 'function' ? t('upload_modal.web_selected_title') : 'Đã chọn ảnh từ web')
            : (typeof t === 'function' ? t('no_item_selected') : 'Chưa chọn đồ');
    }
    if (hint) {
        hint.textContent = hasWebSelection
            ? (typeof t === 'function' ? t('upload_modal.web_selected_hint') : 'Bấm vào đây hoặc chọn vùng để thay ảnh khác')
            : (typeof t === 'function' ? t('upload_modal.web_pick_hint') : 'Bấm vào đây để chọn ảnh quần áo từ trang đang mở');
    }
}

async function _resolveUploadSelectionBase64(imageUrl, sourceUrl = null) {
    if (!imageUrl || typeof imageUrl !== 'string') {
        throw new Error('Thiếu dữ liệu ảnh');
    }

    if (imageUrl.startsWith('data:image/')) {
        return imageUrl;
    }

    const prepared = typeof window.resolveUsableImageForSidebar === 'function'
        ? await window.resolveUsableImageForSidebar(imageUrl, sourceUrl)
        : { ok: false, displayUrl: imageUrl };

    const displayUrl = prepared?.displayUrl || imageUrl;
    if (typeof displayUrl === 'string' && displayUrl.startsWith('data:image/')) {
        return displayUrl;
    }

    if (typeof window.fetchImageViaBackground === 'function') {
        const proxied = await window.fetchImageViaBackground(displayUrl, sourceUrl || null);
        if (typeof proxied === 'string' && proxied.startsWith('data:image/')) {
            return proxied;
        }
    }

    if (typeof displayUrl === 'string' && /^https?:\/\//i.test(displayUrl)) {
        const result = await chrome.runtime.sendMessage({
            type: 'FETCH_IMAGE_FOR_CACHE',
            imageUrl: displayUrl
        });

        if (result?.success && result.base64) {
            return result.base64;
        }
    }

    throw new Error(prepared?.reason || 'Không thể chuyển ảnh sang dạng upload');
}

async function _consumeUploadModalWebImage(payload = {}) {
    if (!_isUploadModalVisible() || _uploadActiveTab !== 'web') {
        return false;
    }

    _guardUploadBackdropClose();

    const signature = _buildUploadWebSelectionSignature(payload);
    const isRecentDuplicate = signature
        && _uploadLastWebSelectionSignature === signature
        && (Date.now() - _uploadLastWebSelectionAt) < 4000;

    if (isRecentDuplicate) {
        await _clearPendingCapturedImageStorage().catch(() => { });
        return true;
    }

    _uploadLastWebSelectionSignature = signature;
    _uploadLastWebSelectionAt = Date.now();

    _hideUploadError();
    _showUploadLoading(true);

    try {
        const base64 = await _resolveUploadSelectionBase64(payload.imageUrl, payload.sourceUrl || null);
        _setUploadPreview(base64);
        _uploadBase64 = base64;
        _uploadSourceMode = 'web';
        _syncUploadWebPickerState();
        _updateUploadSaveButton();
        await _clearPendingCapturedImageStorage().catch(() => { });

        if (typeof showToast === 'function') {
            showToast(t('photo_added_success', window.state?.locale) || '✅ Đã lấy ảnh từ web', 'success');
        }
    } catch (error) {
        console.warn('[Fitly] Failed to use captured web image for wardrobe upload:', error?.message || error);
        _showUploadError('Không thể lấy ảnh này vào tủ đồ. Hãy thử chọn vùng hoặc tải ảnh lên từ máy.');
        await _clearPendingCapturedImageStorage().catch(() => { });
    } finally {
        _showUploadLoading(false);
    }

    return true;
}

function _startUploadWebPicker() {
    _hideUploadError();

    if (typeof window.startImageSelection !== 'function') {
        _showUploadError('Không thể bật chế độ chọn ảnh trên trang này.');
        return;
    }

    _guardUploadBackdropClose();
    window.startImageSelection();
}

async function _startUploadRegionCapture() {
    _hideUploadError();

    if (typeof window.startRegionCaptureSelection !== 'function') {
        _showUploadError('Không thể bật chế độ chọn vùng trên trang này.');
        return;
    }

    _guardUploadBackdropClose();
    const result = await window.startRegionCaptureSelection({
        showStartToast: true,
        showFailureToast: false,
    });

    if (result?.success) return;

    if (result?.reason === 'protected') {
        _showUploadError('Không thể chọn trên trang hệ thống. Hãy mở trang web bán hàng.');
        return;
    }

    _showUploadError('Không thể bật chế độ chọn vùng trên trang này.');
}

// ==========================================
// PREVIEW
// ==========================================

function _setUploadPreview(base64) {
    const previewImg = document.getElementById('upload-preview-img');
    const placeholder = document.getElementById('upload-preview-placeholder');

    if (previewImg) {
        previewImg.src = base64;
        previewImg.classList.remove('hidden');
        previewImg.onload = () => {
            // Validate dimensions after load
            if (previewImg.naturalWidth < UPLOAD_MIN_WIDTH || previewImg.naturalHeight < UPLOAD_MIN_HEIGHT) {
                _showUploadError(`Ảnh quá nhỏ (${previewImg.naturalWidth}×${previewImg.naturalHeight}px). Nên dùng ảnh tối thiểu 100×100px.`);
            }
        };
    }
    if (placeholder) placeholder.classList.add('hidden');
}

// ==========================================
// CATEGORY SELECTION
// ==========================================

function _selectUploadCategory(category) {
    const normalizedCategory = _normalizeUploadCategory(category);
    _uploadSelectedCategory = normalizedCategory;
    const chips = document.querySelectorAll('#upload-clothing-modal .upload-category-chip');
    chips.forEach(chip => {
        chip.classList.toggle('active', !!normalizedCategory && chip.dataset.category === normalizedCategory);
    });
    _updateUploadSaveButton();
}

function _updateUploadSaveButton() {
    const btn = document.getElementById('confirm-upload-clothing-btn');
    if (!btn) return;
    btn.disabled = !_uploadBase64 || !_normalizeUploadCategory(_uploadSelectedCategory);
}

// ==========================================
// SUBMIT — UPLOAD TO WARDROBE
// ==========================================

async function _confirmUploadClothing() {
    const chosenCategory = _normalizeUploadCategory(_uploadSelectedCategory);
    if (!_uploadBase64 || !chosenCategory) return;
    const uploadContext = { ..._uploadContext };

    const btn = document.getElementById('confirm-upload-clothing-btn');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined spin-icon">progress_activity</span> Đang lưu...';
    }

    try {
        const result = await chrome.runtime.sendMessage({
            type: 'UPLOAD_CLOTHING_TO_WARDROBE',
            data: {
                base64Image: _uploadBase64,
                name: 'Uploaded Item',
                category: chosenCategory,
                is_owned: _uploadIsOwned,
            }
        });

        if (result?.success) {
            const uploadedItem = _toSlotItem(result.item, uploadContext.targetCategory || chosenCategory);
            closeUploadClothingModal();

            const categoryLabels = {
                top: typeof t === 'function' ? t('upload_modal.categories.top', { default: 'Áo' }) : 'Áo', bottom: typeof t === 'function' ? t('upload_modal.categories.bottom', { default: 'Quần' }) : 'Quần', dress: typeof t === 'function' ? t('upload_modal.categories.dress', { default: 'Váy/Đầm' }) : 'Váy/Đầm',
                outerwear: typeof t === 'function' ? t('upload_modal.categories.outerwear', { default: 'Áo khoác' }) : 'Áo khoác', shoes: typeof t === 'function' ? t('upload_modal.categories.shoes', { default: 'Giày' }) : 'Giày', accessories: typeof t === 'function' ? t('upload_modal.categories.accessories', { default: 'Phụ kiện' }) : 'Phụ kiện'
            };
            const catLabel = categoryLabels[chosenCategory] || chosenCategory;

            if (typeof showToast === 'function') {
                if (result.duplicate) {
                    const dupMsg = (typeof t === 'function' ? t('wardrobe_duplicate') : null)
                        || 'Ảnh này đã có trong tủ đồ rồi';
                    showToast(`ℹ️ ${dupMsg}`, 'info');
                } else {
                    showToast(`✅ Đã upload vào tủ đồ (${catLabel})`, 'success');
                }
            }

            // Reload local clothing source để item mới xuất hiện trong slot dropdown + wardrobe grid
            if (typeof loadRecentClothing === 'function') {
                await loadRecentClothing();
            } else if (uploadedItem) {
                // Fallback nhẹ: upsert local state nếu loadRecentClothing chưa available
                state.recentClothing = state.recentClothing || [];
                const exists = state.recentClothing.some(i => i.id === uploadedItem.id || i.imageUrl === uploadedItem.imageUrl);
                if (!exists) {
                    state.recentClothing.unshift({
                        ...uploadedItem,
                        timestamp: Date.now(),
                        sourceType: 'upload',
                    });
                }
            }

            // Nếu upload từ slot cụ thể → tự gán item vừa upload vào đúng ô
            // FIX: chosenCategory (user's explicit pick in form) ALWAYS takes priority
            // over targetCategory (slot context). User may open upload from "Accessories"
            // slot but classify the item as "Top" → item must go to Top slot, not Accessories.
            if (uploadContext.autoSelectSlot && uploadedItem && typeof window.selectItemFromSlot === 'function') {
                const targetCategory = chosenCategory || uploadContext.targetCategory;
                await selectItemFromSlot({ ...uploadedItem, category: targetCategory });
            }

            if (uploadContext.onUploaded && uploadedItem) {
                try {
                    uploadContext.onUploaded(uploadedItem);
                } catch (cbErr) {
                    console.warn('[UploadModal] onUploaded callback failed:', cbErr.message);
                }
            }

            // Refresh wardrobe grid nếu đang mở
            if (typeof renderWardrobeGrid === 'function') {
                renderWardrobeGrid();
            }
            if (typeof renderQuickWardrobeCarousel === 'function') {
                renderQuickWardrobeCarousel();
            }
        } else if (result?.requireLogin) {
            closeUploadClothingModal();
            if (typeof showToast === 'function') {
                showToast(t('login_required', window.state?.locale) || '🔐 Vui lòng đăng nhập', 'warning');
            }
            if (typeof showLoginSection === 'function') {
                showLoginSection();
            }
        } else {
            const errMsg = result?.error || 'Không thể lưu. Vui lòng thử lại.';
            _showUploadError(errMsg);
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<span class="material-symbols-outlined">cloud_upload</span> Lưu vào tủ đồ';
            }
        }
    } catch (err) {
        console.error('[Fitly] Upload clothing error:', err);
        _showUploadError('Lỗi kết nối. Vui lòng thử lại.');
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span class="material-symbols-outlined">cloud_upload</span> Lưu vào tủ đồ';
        }
    }
}

// ==========================================
// ERROR / LOADING UI
// ==========================================

function _showUploadError(message) {
    const banner = document.getElementById('upload-error-banner');
    const text = document.getElementById('upload-error-text');
    if (!banner) return;
    if (text) text.textContent = message;
    banner.classList.remove('hidden');
}

function _hideUploadError() {
    const banner = document.getElementById('upload-error-banner');
    if (banner) banner.classList.add('hidden');
}

function _showUploadLoading(show) {
    const overlay = document.getElementById('upload-loading-overlay');
    if (overlay) overlay.classList.toggle('hidden', !show);
}

// ==========================================
// INITIALIZATION
// ==========================================

function initUploadClothingModal() {
    // Close button
    const closeBtn = document.getElementById('close-upload-modal-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeUploadClothingModal);

    // Backdrop click
    const modal = document.getElementById('upload-clothing-modal');
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target !== modal) return;
            if (_isUploadBackdropCloseGuardActive()) return;
            closeUploadClothingModal();
        });
    }

    // Tab buttons
    const tabBtnUpload = document.getElementById('upload-tab-btn-upload');
    const tabBtnWeb = document.getElementById('upload-tab-btn-web');
    if (tabBtnUpload) tabBtnUpload.addEventListener('click', () => _switchUploadTab('upload'));
    if (tabBtnWeb) tabBtnWeb.addEventListener('click', () => _switchUploadTab('web'));

    // File input
    const fileInput = document.getElementById('upload-clothing-file-input');
    if (fileInput) fileInput.addEventListener('change', _handleFileSelect);

    // Drop zone click → trigger file input
    const dropZone = document.getElementById('upload-drop-zone');
    if (dropZone) {
        dropZone.addEventListener('click', () => fileInput?.click());

        // Drag & drop support
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('drag-over');
        });
        dropZone.addEventListener('dragleave', () => {
            dropZone.classList.remove('drag-over');
        });
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('drag-over');
            const file = e.dataTransfer?.files?.[0];
            if (file) {
                // Create a synthetic event for _handleFileSelect
                const dt = new DataTransfer();
                dt.items.add(file);
                if (fileInput) {
                    fileInput.files = dt.files;
                    fileInput.dispatchEvent(new Event('change'));
                }
            }
        });
    }

    // Web picker actions
    const webPickerTrigger = document.getElementById('upload-web-picker-trigger');
    if (webPickerTrigger) webPickerTrigger.addEventListener('click', _startUploadWebPicker);

    const regionCaptureBtn = document.getElementById('upload-region-capture-btn');
    if (regionCaptureBtn) {
        regionCaptureBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            _startUploadRegionCapture();
        });
    }

    // Category chips
    const chips = document.querySelectorAll('#upload-clothing-modal .upload-category-chip');
    chips.forEach(chip => {
        chip.addEventListener('click', () => _selectUploadCategory(chip.dataset.category));
    });

    // Confirm button
    const confirmBtn = document.getElementById('confirm-upload-clothing-btn');
    if (confirmBtn) confirmBtn.addEventListener('click', _confirmUploadClothing);

    // Ownership toggle buttons
    const ownershipBtns = document.querySelectorAll('#upload-clothing-modal .upload-ownership-btn');
    ownershipBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            _uploadIsOwned = btn.dataset.owned === 'true';
            ownershipBtns.forEach(b => b.classList.toggle('active', b === btn));
        });
    });

    // Upload button in wardrobe header
    const uploadBtn = document.getElementById('wardrobe-upload-btn');
    if (uploadBtn) uploadBtn.addEventListener('click', openUploadClothingModal);

    // Upload button in main clothing section (quick add)
    const quickUploadBtn = document.getElementById('quick-upload-clothing-btn');
    if (quickUploadBtn) quickUploadBtn.addEventListener('click', openUploadClothingModal);
}

// Expose ra window
window.openUploadClothingModal = openUploadClothingModal;
window.closeUploadClothingModal = closeUploadClothingModal;
window.initUploadClothingModal = initUploadClothingModal;
window.consumeUploadModalWebImage = _consumeUploadModalWebImage;
