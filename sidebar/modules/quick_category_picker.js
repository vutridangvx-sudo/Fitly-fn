/**
 * File: quick_category_picker.js
 * Purpose: Lightweight inline category picker shown when captured image has no metadata
 *          (e.g., region capture, image picker mode) — forces user to classify before try-on.
 * Layer: Presentation (Sidebar Modal)
 * Domain: Image Capture → [category selection] → [try-on flow]
 *
 * Data Contract:
 * - Input:  { imageUrl, originalUrl, sourceUrl } — captured image without category metadata
 * - Output: Promise<{ category: string, isOwned: boolean }|null> — selection or null if cancelled
 *
 * Flow:
 * 1. showQuickCategoryPicker(imageUrl) → render modal with image preview + category chips
 * 2. User taps category chip → resolve promise with category string
 * 3. User taps close/backdrop → resolve promise with null (cancelled)
 *
 * Edge Cases:
 * - Multiple rapid calls → previous modal dismissed before showing new one
 * - Image fails to load → show placeholder icon
 */

let _quickPickerResolve = null;
let _quickPickerPromise = null;
let _quickPickerModal = null;
let _quickPickerOpenedAt = 0;
let _quickPickerImageKey = null;

// FIX: Tăng guard để tránh click từ website propagate đóng modal ngay
const QUICK_PICKER_BACKDROP_CLICK_GUARD_MS = 1400;

const QUICK_PICKER_CATEGORIES = [
    { key: 'top', emoji: '👕', labelKey: 'upload_modal.categories.top', fallback: 'Áo' },
    { key: 'bottom', emoji: '👖', labelKey: 'upload_modal.categories.bottom', fallback: 'Quần' },
    { key: 'dress', emoji: '👗', labelKey: 'upload_modal.categories.dress', fallback: 'Váy/Đầm' },
    { key: 'outerwear', emoji: '🧥', labelKey: 'upload_modal.categories.outerwear', fallback: 'Áo khoác' },
    { key: 'shoes', emoji: '👟', labelKey: 'upload_modal.categories.shoes', fallback: 'Giày' },
    { key: 'accessories', emoji: '👜', labelKey: 'upload_modal.categories.accessories', fallback: 'Phụ kiện' },
    { key: 'outfit', emoji: '🧍', labelKey: 'wardrobe_modal.outfit_category', fallback: 'Cả bộ (Outfit)', isOutfit: true },
];

/**
 * Show quick category picker and wait for user selection.
 * @param {string} imageUrl — preview image URL (can be data:, blob:, or http)
 * @param {object} [options]
 * @param {string} [options.defaultCategory] — pre-selected category (from URL/metadata inference)
 * @returns {Promise<{ category: string, isOwned: boolean }|null>} — selection object or null if cancelled
 */
function showQuickCategoryPicker(imageUrl, options = {}) {
    const imageKey = _getPickerImageKey(imageUrl);
    if (_quickPickerModal && _quickPickerPromise && imageKey && imageKey === _quickPickerImageKey) {
        return _quickPickerPromise;
    }

    // FIX: Capture timestamp TRƯỚC khi dismiss để tránh reset về 0
    // Nếu set timestamp sau dismissQuickCategoryPicker, _quickPickerOpenedAt bị
    // reset về 0 ở trong dismiss → click guard (Date.now() - 0 >> 900ms) bị bypass.
    const openedAt = Date.now();

    // Dismiss any existing picker first
    dismissQuickCategoryPicker(null);

    // Set timestamp sau dismiss (dismiss không ghi đè vì resolve đã null)
    _quickPickerOpenedAt = openedAt;

    _quickPickerImageKey = imageKey;
    _quickPickerPromise = new Promise((resolve) => {
        _quickPickerResolve = resolve;
        _quickPickerModal = _createPickerModal(imageUrl, options);
        document.body.appendChild(_quickPickerModal);

        // Keyboard accessibility: Escape to close
        _quickPickerModal._keyHandler = (e) => {
            if (e.key === 'Escape') {
                dismissQuickCategoryPicker(null);
            }
        };
        document.addEventListener('keydown', _quickPickerModal._keyHandler);

        // Animate in
        requestAnimationFrame(() => {
            _quickPickerModal.classList.add('visible');
            // Focus first chip for keyboard navigation
            const firstChip = _quickPickerModal.querySelector('.qcp-chip');
            if (firstChip) firstChip.focus();
        });
    });

    return _quickPickerPromise;
}

function dismissQuickCategoryPicker(result) {
    if (_quickPickerModal) {
        // Cleanup keyboard handler
        if (_quickPickerModal._keyHandler) {
            document.removeEventListener('keydown', _quickPickerModal._keyHandler);
        }
        _quickPickerModal.classList.remove('visible');
        setTimeout(() => {
            _quickPickerModal?.remove();
            _quickPickerModal = null;
        }, 200);
    }
    _quickPickerOpenedAt = 0;
    _quickPickerImageKey = null;
    _quickPickerPromise = null;
    if (_quickPickerResolve) {
        _quickPickerResolve(result);
        _quickPickerResolve = null;
    }
}

function _createPickerModal(imageUrl, options = {}) {
    const {
        hideOwnership = false,
        confirmTextKey = 'wardrobe.btn_try',
        confirmTextFallback = 'Tiếp tục',
        defaultCategory = null,
    } = options;

    const overlay = document.createElement('div');
    overlay.className = 'quick-category-picker-overlay';
    let backdropPointerStarted = false;
    overlay.addEventListener('pointerdown', (e) => {
        backdropPointerStarted = e.target === overlay;
    }, true);
    overlay.addEventListener('click', (e) => {
        if (e.target !== overlay) return;
        if (!backdropPointerStarted) return;
        backdropPointerStarted = false;

        // The website click that opened the side panel can land on the freshly mounted overlay.
        if ((Date.now() - _quickPickerOpenedAt) < QUICK_PICKER_BACKDROP_CLICK_GUARD_MS) return;

        dismissQuickCategoryPicker(null);
    });

    const card = document.createElement('div');
    card.className = 'quick-category-picker-card';

    // Header
    const header = document.createElement('div');
    header.className = 'qcp-header';
    header.innerHTML = `
        <div class="qcp-title">
            <span class="qcp-icon">🏷️</span>
            <h3>${_t('quick_category_picker.title', 'Đây là loại gì?')}</h3>
        </div>
        <button class="icon-btn-plain qcp-close-btn" type="button">
            <span class="material-symbols-outlined">close</span>
        </button>
    `;
    header.querySelector('.qcp-close-btn').addEventListener('click', () => {
        dismissQuickCategoryPicker(null);
    });

    // Image preview (compact)
    const preview = document.createElement('div');
    preview.className = 'qcp-preview';
    const img = document.createElement('img');
    img.className = 'qcp-preview-img';
    img.src = imageUrl || '';
    img.alt = 'Preview';
    img.onerror = () => {
        img.style.display = 'none';
        preview.innerHTML = '<span class="material-symbols-outlined qcp-preview-placeholder">image</span>';
    };
    preview.appendChild(img);

    // Subtitle
    const subtitle = document.createElement('p');
    subtitle.className = 'qcp-subtitle';
    subtitle.textContent = _t('quick_category_picker.subtitle', 'Chọn loại để AI thay đồ chính xác hơn');

    // Category chips
    const chipsContainer = document.createElement('div');
    chipsContainer.className = 'qcp-chips';

    // Category chips — select but don't dismiss; pre-select defaultCategory if provided
    const allowedDefaultCategory = QUICK_PICKER_CATEGORIES.some(cat => cat.key === defaultCategory)
        ? defaultCategory
        : null;
    let _pickerSelectedCategory = allowedDefaultCategory;
    let _pickerIsOwned = false;

    // Confirm button — created before chip loop so click handlers can reference it
    const confirmBtn = document.createElement('button');
    confirmBtn.className = 'btn btn-primary btn-full qcp-confirm-btn';
    confirmBtn.type = 'button';
    confirmBtn.disabled = !allowedDefaultCategory;
    confirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> <span>${_t(confirmTextKey, confirmTextFallback)}</span>`;
    confirmBtn.addEventListener('click', () => {
        if (_pickerSelectedCategory) {
            dismissQuickCategoryPicker({ category: _pickerSelectedCategory, isOwned: _pickerIsOwned });
        }
    });

    for (const cat of QUICK_PICKER_CATEGORIES) {
        const chip = document.createElement('button');
        chip.className = 'qcp-chip' + (cat.isOutfit ? ' qcp-chip--outfit' : '');
        chip.type = 'button';
        chip.dataset.category = cat.key;
        chip.innerHTML = `${cat.emoji} <span>${_t(cat.labelKey, cat.fallback)}</span>`;
        if (cat.key === allowedDefaultCategory) {
            chip.classList.add('active');
        }
        chip.addEventListener('click', () => {
            _pickerSelectedCategory = cat.key;
            chipsContainer.querySelectorAll('.qcp-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            confirmBtn.disabled = false;
        });
        chipsContainer.appendChild(chip);
    }

    // Ownership toggle row (Conditionally rendered)
    let ownershipRow = null;
    if (!hideOwnership) {
        ownershipRow = document.createElement('div');
        ownershipRow.className = 'ownership-toggle-row';
        ownershipRow.innerHTML = `
            <p class="ownership-toggle-label">${_t('ownership_prompt.label', 'Bạn đã có đồ này chưa?')}</p>
            <div class="ownership-toggle-btns">
                <button class="ownership-toggle-btn" data-owned="true" type="button">
                    <span>${_t('ownership_prompt.owned', '✓ Đồ đã có')}</span>
                </button>
                <button class="ownership-toggle-btn active" data-owned="false" type="button">
                    <span>${_t('ownership_prompt.not_owned', '🛒 Chưa có')}</span>
                </button>
            </div>
        `;
        const ownerBtns = ownershipRow.querySelectorAll('.ownership-toggle-btn');
        ownerBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                _pickerIsOwned = btn.dataset.owned === 'true';
                ownerBtns.forEach(b => b.classList.toggle('active', b === btn));
            });
        });
    }

    card.appendChild(header);
    card.appendChild(preview);
    card.appendChild(subtitle);
    card.appendChild(chipsContainer);
    if (!hideOwnership && ownershipRow) {
        card.appendChild(ownershipRow);
    }
    card.appendChild(confirmBtn);
    overlay.appendChild(card);

    return overlay;
}

/**
 * Helper: translate key with fallback
 */
function _t(key, fallback) {
    if (typeof t !== 'function') return fallback;
    const result = t(key);
    // t() returns the key string when no translation found — use fallback in that case
    return (result && result !== key) ? result : fallback;
}

function _getPickerImageKey(imageUrl) {
    if (typeof imageUrl !== 'string') return '';
    return imageUrl.length > 512 ? imageUrl.slice(0, 512) : imageUrl;
}

// Expose to window
window.showQuickCategoryPicker = showQuickCategoryPicker;
window.dismissQuickCategoryPicker = dismissQuickCategoryPicker;
