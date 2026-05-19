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
const UPLOAD_SLOT_CATEGORIES = new Set(['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessories', 'hairstyle', 'outfit']);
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
let _uploadWebPickerStatus = 'idle'; // 'idle' | 'picking' | 'loading' | 'selected' | 'error'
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
        kieutoc: 'hairstyle',
        toc: 'hairstyle',
        mu: 'hairstyle',
        non: 'hairstyle',
        hairstyle: 'hairstyle',
        hair: 'hairstyle',
        haircut: 'hairstyle',
        hat: 'hairstyle',
        cap: 'hairstyle',
        headwear: 'hairstyle',
        outfit: 'outfit',
        cabo: 'outfit',
        lookbook: 'outfit',
        fulloutfit: 'outfit',
    };

    const mapped = aliasMap[normalized] || normalized;
    return UPLOAD_SLOT_CATEGORIES.has(mapped) ? mapped : null;
}

/**
 * [Domain:Upload] Auto-infer clothing category from filename, URL, and context strings.
 * Reuses the same regex patterns as background/infer_clothing_category_from_url.js.
 * Returns null when confidence is too low (unknown) to avoid wrong auto-classification.
 */
function _inferUploadCategory(srcText = '', pageText = '', contextText = '') {
    const combined = [srcText, pageText, contextText].join(' ').toLowerCase();

    // STEP 1: Full outfit — highest priority
    if (/full.?outfit|bộ đồ|trang phục|セットアップ|세트|套装/.test(combined)) return 'outfit';

    // STEP 2: Dress / one-piece
    if (/dress|váy|đầm|jumpsuit|romper|overall|bodysuit|playsuit|gown|mini.?dress|slip.?dress|wrap.?dress|maxi|ワンピース|원피스|连衣裙|裙/.test(combined)) return 'dress';

    // STEP 3: Outerwear
    if (/jacket|coat|blazer|cardigan|hoodie|sweatshirt|windbreaker|puffer|vest|áo khoác|bomber|parka|anorak|trench|ジャケット|コート|ブレザー|자켓|코트|블레이저|夹克|外套|大衣/.test(combined)) return 'outerwear';

    // STEP 4: Bottom
    if (/pant|jean|short|skirt|trouser|legging|culotte|quần|chân váy|chinos|jogger|cargo|パンツ|ジーンズ|スカート|바지|진|스커트|裤|牛仔/.test(combined)) return 'bottom';

    // STEP 5: Shoes
    if (/shoe|boot|sneaker|sandal|heel|loafer|slipper|mule|giày|dép|guốc|oxford|derby|pump|espadrille|スニーカー|ブーツ|シューズ|운동화|구두|부츠|鞋|靴|凉鞋/.test(combined)) return 'shoes';

    // STEP 6: Hairstyle / headwear — must come before accessories to avoid hat→accessories mismatch
    if (/hair|hairstyle|haircut|kiểu tóc|kieutoc|\btoc\b|\bmu\b|\bnon\b|\bhat\b|\bcap\b|beanie|headwear|helmet|mũ|nón|帽子|wig|tóc/.test(combined)) return 'hairstyle';

    // STEP 7: Accessories
    if (/\bbag\b|purse|handbag|wallet|scarf|belt|watch|sunglasse|jewelry|necklace|bracelet|ring|earring|túi|khăn|thắt lưng|kính|バッグ|ベルト|가방|벨트|包|围巾/.test(combined)) return 'accessories';

    // STEP 9: Top
    if (/shirt|tshirt|t-shirt|blouse|tee|polo|tank|crop|camisole|áo sơ|áo thun|áo phông|áo polo|シャツ|Tシャツ|ブラウス|ポロ|셔츠|티셔츠|블라우스|衬衫|T恤|上衣/.test(combined)) return 'top';

    // STEP 10: Generic weak signal
    if (/\btop\b|\báo\b|トップス|상의/.test(combined)) return 'top';

    // No match — caller should decide how to handle
    return null;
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
        _uploadWebPickerStatus = 'idle';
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
    _uploadWebPickerStatus = 'idle';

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

        // [Domain:Upload] STEP 1: Auto-infer category từ tên file (nếu context chưa preset)
        if (!_uploadSelectedCategory && !_uploadContext.targetCategory) {
            const inferred = _inferUploadCategory(file.name);
            if (inferred) {
                _selectUploadCategory(inferred);
                console.log('[Fitly][Upload] Auto-inferred category from filename:', inferred, '|', file.name);
            }
        }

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

function _translateUploadText(key, fallback) {
    if (typeof t !== 'function') return fallback;
    const translated = t(key);
    return translated && translated !== key ? translated : fallback;
}

function _ensureUploadWebPreviewImg() {
    let preview = document.getElementById('upload-web-picker-selected-preview');
    if (preview) return preview;

    const trigger = document.getElementById('upload-web-picker-trigger');
    if (!trigger) return null;

    preview = document.createElement('img');
    preview.id = 'upload-web-picker-selected-preview';
    preview.className = 'upload-web-picker-selected-preview hidden';
    preview.alt = 'Selected web image preview';
    trigger.insertBefore(preview, trigger.firstChild);
    return preview;
}

function _setUploadWebPickerStatus(status) {
    _uploadWebPickerStatus = status || 'idle';
    _syncUploadWebPickerState();
}

function _syncUploadWebPickerState() {
    const shell = document.getElementById('upload-web-picker-shell');
    const icon = document.getElementById('upload-web-picker-icon');
    const title = document.getElementById('upload-web-picker-title');
    const hint = document.getElementById('upload-web-picker-hint');
    const selectedPreview = _ensureUploadWebPreviewImg();
    const hasWebSelection = _uploadSourceMode === 'web' && !!_uploadBase64;
    const status = hasWebSelection && _uploadWebPickerStatus === 'idle'
        ? 'selected'
        : _uploadWebPickerStatus;

    shell?.classList.toggle('has-selection', hasWebSelection);
    shell?.classList.toggle('is-loading', status === 'loading' || status === 'picking');
    shell?.classList.toggle('has-error', status === 'error');

    if (selectedPreview) {
        if (hasWebSelection) {
            selectedPreview.src = _uploadBase64;
            selectedPreview.classList.remove('hidden');
        } else {
            selectedPreview.removeAttribute('src');
            selectedPreview.classList.add('hidden');
        }
    }

    const statusCopy = {
        picking: {
            icon: 'image_search',
            title: _translateUploadText('upload_modal.web_picking_title', 'Đang chờ bạn chọn ảnh'),
            hint: _translateUploadText('upload_modal.web_picking_hint', 'Bấm trực tiếp vào ảnh sản phẩm trên trang web.'),
        },
        loading: {
            icon: 'progress_activity',
            title: _translateUploadText('upload_modal.web_loading_title', 'Đang lấy ảnh từ web'),
            hint: _translateUploadText('upload_modal.web_loading_hint', 'Fitly đang tải ảnh để hiển thị preview.'),
        },
        error: {
            icon: 'error',
            title: _translateUploadText('upload_modal.web_error_title', 'Chưa lấy được ảnh'),
            hint: _translateUploadText('upload_modal.web_error_hint', 'Hãy thử chọn vùng hoặc chọn ảnh khác.'),
        },
    };

    if (statusCopy[status]) {
        if (icon) icon.textContent = statusCopy[status].icon;
        if (title) title.textContent = statusCopy[status].title;
        if (hint) hint.textContent = statusCopy[status].hint;
        return;
    }

    if (icon) {
        icon.textContent = hasWebSelection ? 'check' : 'add';
    }
    if (title) {
        title.textContent = hasWebSelection
            ? _translateUploadText('upload_modal.web_selected_title', 'Đã chọn ảnh từ web')
            : _translateUploadText('no_item_selected', 'Chưa chọn đồ');
    }
    if (hint) {
        hint.textContent = hasWebSelection
            ? _translateUploadText('upload_modal.web_selected_hint', 'Bấm vào đây hoặc chọn vùng để thay ảnh khác')
            : _translateUploadText('upload_modal.web_pick_hint', 'Bấm vào đây để chọn ảnh quần áo từ trang đang mở');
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
            imageUrl: displayUrl,
            sourceUrl,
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
    _setUploadWebPickerStatus('loading');
    _showUploadLoading(true);

    try {
        const base64 = await _resolveUploadSelectionBase64(payload.imageUrl, payload.sourceUrl || null);
        _uploadBase64 = base64;
        _uploadSourceMode = 'web';
        _uploadWebPickerStatus = 'selected';
        _setUploadPreview(base64);

        // [Domain:Upload] STEP 1: Auto-infer category từ URL và context của ảnh web
        if (!_uploadSelectedCategory && !_uploadContext.targetCategory) {
            const inferred = _inferUploadCategory(
                payload.imageUrl || '',
                payload.sourceUrl || payload.originalUrl || '',
                payload.contextText || payload.altText || ''
            );
            if (inferred) {
                _selectUploadCategory(inferred);
                console.log('[Fitly][Upload] Auto-inferred category from web URL:', inferred, '|', (payload.imageUrl || '').substring(0, 80));
            }
        }

        _syncUploadWebPickerState();
        _updateUploadSaveButton();
        await _clearPendingCapturedImageStorage().catch(() => { });

        if (typeof showToast === 'function') {
            showToast(t('photo_added_success', window.state?.locale) || '✅ Đã lấy ảnh từ web', 'success');
        }
    } catch (error) {
        console.warn('[Fitly] Failed to use captured web image for wardrobe upload:', error?.message || error);
        _setUploadWebPickerStatus('error');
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
    _setUploadWebPickerStatus('picking');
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
        previewImg.onload = () => {
            const w = previewImg.naturalWidth;
            const h = previewImg.naturalHeight;
            const isHairstyle = _uploadSelectedCategory === 'hairstyle' || _uploadContext.targetCategory === 'hairstyle';
            if (w < UPLOAD_MIN_WIDTH || h < UPLOAD_MIN_HEIGHT) {
                _showUploadError(`Ảnh quá nhỏ (${w}×${h}px). Nên dùng ảnh tối thiểu 100×100px.`);
            } else if (isHairstyle && (w < 400 || h < 400)) {
                _showUploadError(`Ảnh hơi nhỏ cho kiểu tóc (${w}×${h}px). Nên dùng ảnh rõ mặt/tóc ≥ 400×400px để AI nhận diện chính xác hơn.`);
            }
        };
        previewImg.onerror = () => {
            previewImg.classList.add('hidden');
            if (placeholder) placeholder.classList.remove('hidden');
            if (_uploadSourceMode === 'web') {
                _uploadBase64 = null;
                _uploadSourceMode = null;
                _setUploadWebPickerStatus('error');
                _updateUploadSaveButton();
            }
            _showUploadError('Đã nhận dữ liệu ảnh nhưng không hiển thị được preview. Hãy thử chọn vùng hoặc ảnh khác.');
        };
        previewImg.src = base64;
        previewImg.classList.remove('hidden');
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

    if (normalizedCategory === 'hairstyle' && _uploadBase64) {
        const previewImg = document.getElementById('upload-preview-img');
        if (previewImg && previewImg.naturalWidth > 0) {
            const w = previewImg.naturalWidth;
            const h = previewImg.naturalHeight;
            if (w < 400 || h < 400) {
                _showUploadError(`Ảnh hơi nhỏ cho kiểu tóc (${w}×${h}px). Nên dùng ảnh rõ mặt/tóc ≥ 400×400px để AI nhận diện chính xác hơn.`);
            }
        }
    }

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
                outerwear: typeof t === 'function' ? t('upload_modal.categories.outerwear', { default: 'Áo khoác' }) : 'Áo khoác', shoes: typeof t === 'function' ? t('upload_modal.categories.shoes', { default: 'Giày' }) : 'Giày', accessories: typeof t === 'function' ? t('upload_modal.categories.accessories', { default: 'Phụ kiện' }) : 'Phụ kiện', hairstyle: typeof t === 'function' ? t('hairstyle', { default: 'Kiểu tóc / mũ' }) : 'Kiểu tóc / mũ'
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

            // Always navigate back to outfit mixing screen with item selected
            // chosenCategory always takes priority over targetCategory (user's explicit pick)
            const SLOTABLE_CATEGORIES = new Set(['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessories', 'hairstyle']);
            if (uploadedItem && SLOTABLE_CATEGORIES.has(chosenCategory) && typeof selectItemFromSlot === 'function') {
                if (typeof closeWardrobe === 'function') closeWardrobe();
                await selectItemFromSlot({ ...uploadedItem, category: chosenCategory });
                const mixSection = document.querySelector('.mix-match-wrapper');
                if (mixSection) mixSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } else if (typeof closeWardrobe === 'function') {
                closeWardrobe();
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
