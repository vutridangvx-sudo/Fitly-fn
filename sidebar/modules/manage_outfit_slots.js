/**
 * File: manage_outfit_slots.js
 * Purpose: Render & manage outfit slots grid UI — 5 category slots with dropdown picker
 * Layer: Presentation
 *
 * Data Contract:
 * - Input: state.selectedItems, state.recentClothing
 * - Output: Updates DOM outfit slots grid + triggers toggleClothingSelection
 *
 * Flow:
 * 1. renderOutfitSlotsGrid → sync 5 slots with state.selectedItems
 * 2. openSlotDropdown(category) → show dropdown with filtered items
 * 3. selectItemFromSlot → call toggleClothingSelection with correct category
 * 4. removeItemFromSlot → deselect item, re-render
 *
 * Allowed Deps: state, toggleClothingSelection, openUploadClothingModal, renderClothingHistory
 */

// ==========================================
// CONSTANTS
// ==========================================

const SLOT_CATEGORIES = ['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessories', 'hairstyle'];

const CATEGORY_LABELS = {
    get top() { return typeof t === 'function' ? t('upload_modal.categories.top', { default: 'Áo' }) : 'Áo'; },
    get bottom() { return typeof t === 'function' ? t('upload_modal.categories.bottom', { default: 'Quần' }) : 'Quần'; },
    get dress() { return typeof t === 'function' ? t('upload_modal.categories.dress', { default: 'Váy/Đầm' }) : 'Váy/Đầm'; },
    get outerwear() { return typeof t === 'function' ? t('upload_modal.categories.outerwear', { default: 'Áo khoác' }) : 'Áo khoác'; },
    get shoes() { return typeof t === 'function' ? t('upload_modal.categories.shoes', { default: 'Giày' }) : 'Giày'; },
    get accessories() { return typeof t === 'function' ? t('upload_modal.categories.accessories', { default: 'Phụ kiện' }) : 'Phụ kiện'; },
    get hairstyle() { return typeof t === 'function' ? t('hairstyle', { default: 'Kiểu tóc / mũ' }) : 'Kiểu tóc / mũ'; },
};

const AUTO_HAIRSTYLE_ITEM_ID = 'fitly-auto-hairstyle';

// ==========================================
// PRIVATE STATE
// ==========================================

let _activeDropdownCategory = null;

/**
 * Mutual exclusion rules: Dress ↔ Top/Bottom
 * Returns set of categories that should be DISABLED based on current selections.
 */
function _getConflictedCategories() {
    const hasItem = (cat) => state.selectedItems.some(i => i.category === cat);
    const conflicted = new Set();

    if (hasItem('dress')) {
        // Dress selected → disable Top + Bottom
        conflicted.add('top');
        conflicted.add('bottom');
    }
    if (hasItem('top') || hasItem('bottom')) {
        // Top or Bottom selected → disable Dress
        conflicted.add('dress');
    }
    return conflicted;
}

/**
 * _getHeroItem — Determine the current hero (primary) item.
 * Priority: dress > top > first item in selectedItems.
 * Hero item is the anchor piece that determines companion slots.
 */
function _getHeroItem() {
    if (state.selectedItems.length === 0) return null;
    const primaryCategories = ['dress', 'top', 'bottom', 'outerwear'];
    for (const cat of primaryCategories) {
        const item = state.selectedItems.find(i => i.category === cat);
        if (item) return item;
    }
    return state.selectedItems[0];
}

/**
 * _getHiddenSlotsByHero — Returns set of categories to HIDE based on hero type.
 * Goes beyond mutual exclusion: adapts the UI to show only relevant companions.
 *
 * | Hero Type     | Hide              | Show                          |
 * |---------------|-------------------|-------------------------------|
 * | top           | dress             | bottom, shoes, outerwear, pk  |
 * | bottom        | dress             | top, shoes, outerwear, pk     |
 * | dress         | top, bottom       | shoes, outerwear, pk          |
 * | outerwear     | —                 | all                           |
 * | shoes         | —                 | all                           |
 * | accessories   | —                 | all                           |
 */
function _getHiddenSlotsByHero() {
    const hero = _getHeroItem();
    const hidden = new Set();
    if (!hero) return hidden;

    switch (hero.category) {
        case 'dress':
            hidden.add('top');
            hidden.add('bottom');
            break;
        case 'top':
            hidden.add('dress');
            break;
        case 'bottom':
            hidden.add('dress');
            break;
    }
    return hidden;
}

const HERO_BADGE_LABELS = {
    get top() { return `👕 ${typeof t === 'function' ? t('upload_modal.categories.top', { default: 'Áo' }) : 'Áo'}`; },
    get bottom() { return `👖 ${typeof t === 'function' ? t('upload_modal.categories.bottom', { default: 'Quần' }) : 'Quần'}`; },
    get dress() { return `👗 ${typeof t === 'function' ? t('upload_modal.categories.dress', { default: 'Váy/Đầm' }) : 'Váy/Đầm'}`; },
    get outerwear() { return `🧥 ${typeof t === 'function' ? t('upload_modal.categories.outerwear', { default: 'Áo khoác' }) : 'Áo khoác'}`; },
    get shoes() { return `👟 ${typeof t === 'function' ? t('upload_modal.categories.shoes', { default: 'Giày' }) : 'Giày'}`; },
    get accessories() { return `👜 ${typeof t === 'function' ? t('upload_modal.categories.accessories', { default: 'Phụ kiện' }) : 'Phụ kiện'}`; },
    get hairstyle() { return `✂️ ${typeof t === 'function' ? t('hairstyle', { default: 'Kiểu tóc / mũ' }) : 'Kiểu tóc / mũ'}`; },
    get outfit() { return '✨ Outfit'; },
};

/**
 * _updateHeroBadge — Update the hero category badge in the visual header.
 * Shows the detected category of the current hero item.
 */
function _updateHeroBadge() {
    const badge = document.getElementById('hero-category-badge');
    if (!badge) return;

    const hero = _getHeroItem();
    if (!hero) {
        badge.classList.add('hidden');
        badge.textContent = '';
        return;
    }

    const label = HERO_BADGE_LABELS[hero.category] || hero.category;
    badge.textContent = label;
    badge.classList.remove('hidden');
    badge.dataset.heroCategory = hero.category;
}

/**
 * Returns human-readable conflict reason for tooltip.
 * hairstyle never conflicts — it is a style reference, not a garment.
 */
function _getConflictReason(category) {
    if (category === 'top' || category === 'bottom') {
        return typeof t === 'function' ? t('conflict_reason_top_bottom', { default: 'Đang chọn Váy/Đầm — bỏ Váy để chọn Áo/Quần' }) : 'Đang chọn Váy/Đầm — bỏ Váy để chọn Áo/Quần';
    }
    if (category === 'dress') {
        return typeof t === 'function' ? t('conflict_reason_dress', { default: 'Đang chọn Áo hoặc Quần — bỏ Áo/Quần để chọn Váy' }) : 'Đang chọn Áo hoặc Quần — bỏ Áo/Quần để chọn Váy';
    }
    return '';
}

function _getSelectedItemsForCategory(category) {
    if (category === 'accessories') {
        return state.selectedItems.filter(item => item.category === category);
    }

    const item = state.selectedItems.find(i => i.category === category);
    return item ? [item] : [];
}

function _isSameItem(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id && a.id === b.id) return true;
    if (a.imageUrl && b.imageUrl && a.imageUrl === b.imageUrl) return true;
    return false;
}

function _buildAutoHairstylePreview() {
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
            <rect width="80" height="80" rx="18" fill="#fff4ec"/>
            <path d="M22 39c0-14 8-24 19-24 12 0 20 9 20 23 0 13-8 24-20 24-11 0-19-10-19-23Z" fill="#8d5a44"/>
            <path d="M24 39c7-2 15-8 21-18 8 3 13 10 13 19 0 12-7 21-17 21-10 0-17-9-17-22Z" fill="#f5c9a9"/>
            <path d="M22 40c7-2 17-10 22-21 9 4 15 12 15 23-3-12-9-17-16-20-4 8-12 15-21 18Z" fill="#5d3829"/>
            <path d="M29 58c8 8 18 8 26 0" fill="none" stroke="#8d5a44" stroke-width="4" stroke-linecap="round"/>
            <path d="M61 17l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="#2f80ff"/>
        </svg>
    `.replace(/\s+/g, ' ').trim();
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function _createAutoHairstyleItem() {
    return {
        id: AUTO_HAIRSTYLE_ITEM_ID,
        imageUrl: _buildAutoHairstylePreview(),
        originalUrl: null,
        _originalUrl: null,
        name: 'AI tự tạo kiểu tóc',
        category: 'hairstyle',
        imageType: 'ai_generated',
        sourceType: 'ai_generated',
        isAutoHairstyle: true,
        hairstyleMode: 'auto',
        hairstyle_mode: 'auto',
    };
}

async function askAutoHairstyleHeadwearMode() {
    // STEP 1: Hỏi user giữ hay gỡ mũ — dùng custom dialog thay vì window.confirm
    if (typeof showConfirmDialog !== 'function') return 'preserve_original';

    const keepHeadwear = await showConfirmDialog({
        type: 'warning',
        icon: '🎩',
        title: typeof t === 'function' ? t('headwear_detected_title', { default: 'Phát hiện mũ/nón' }) : 'Phát hiện mũ/nón',
        message: typeof t === 'function'
            ? t('headwear_keep_message', { default: 'Nếu người mẫu đang đội mũ, Fitly sẽ giữ nguyên mũ và chỉ chỉnh phần tóc đang lộ ra để tránh lỗi mất form thân.' })
            : 'Nếu người mẫu đang đội mũ, Fitly sẽ giữ nguyên mũ và chỉ chỉnh phần tóc đang lộ ra để tránh lỗi mất form thân.',
        confirmText: typeof t === 'function' ? t('keep_headwear', { default: '✓ Giữ mũ' }) : '✓ Giữ mũ',
        cancelText: typeof t === 'function' ? t('remove_headwear_option', { default: 'Gỡ mũ…' }) : 'Gỡ mũ…',
    });

    if (keepHeadwear) return 'preserve_original';

    // STEP 2: Cảnh báo rủi ro khi gỡ mũ
    const confirmRemove = await showConfirmDialog({
        type: 'warning',
        icon: '⚠️',
        title: typeof t === 'function' ? t('remove_headwear_warning_title', { default: 'Gỡ mũ có rủi ro' }) : 'Gỡ mũ có rủi ro',
        message: typeof t === 'function'
            ? t('remove_headwear_warning', { default: 'Gỡ mũ để AI tạo kiểu tóc đầy đủ có thể làm thay đổi khuôn mặt/dáng người và dễ bị hoàn gem nếu guard phát hiện drift.' })
            : 'Gỡ mũ để AI tạo kiểu tóc đầy đủ có thể làm thay đổi khuôn mặt/dáng người và dễ bị hoàn gem nếu guard phát hiện drift.',
        confirmText: typeof t === 'function' ? t('confirm_remove_headwear', { default: 'Vẫn gỡ mũ' }) : 'Vẫn gỡ mũ',
        cancelText: typeof t === 'function' ? t('cancel', { default: 'Huỷ' }) : 'Huỷ',
    });

    return confirmRemove ? 'remove_for_hairstyle' : null;
}

async function selectAutoGeneratedHairstyle() {
    // Only ask about headwear when user already has a hat/headwear item selected
    const hasHeadwearSelected = state.selectedItems.some(i =>
        i.category === 'hairstyle' && !i.isAutoHairstyle && /hat|cap|mũ|nón|beanie|helmet|headwear/i.test(
            [i.name, i.subCategory, i.sub_category].filter(Boolean).join(' ')
        )
    );

    let headwearMode = 'preserve_original';
    if (hasHeadwearSelected) {
        headwearMode = await askAutoHairstyleHeadwearMode();
        if (!headwearMode) {
            if (typeof showToast === 'function') {
                showToast(
                    typeof t === 'function'
                        ? t('hairstyle_cancelled', { default: 'Đã huỷ chọn kiểu tóc' })
                        : 'Đã huỷ chọn kiểu tóc',
                    'info'
                );
            }
            return;
        }
    }

    const item = _createAutoHairstyleItem();
    if (headwearMode === 'remove_for_hairstyle') {
        item.headwearMode = 'remove_for_hairstyle';
        item.headwear_mode = 'remove_for_hairstyle';
    }

    await selectItemFromSlot(item);
    if (typeof showToast === 'function') {
        showToast(
            typeof t === 'function'
                ? t('hairstyle_auto_selected', { default: 'AI sẽ tạo kiểu tóc phù hợp khi thử đồ' })
                : 'AI sẽ tạo kiểu tóc phù hợp khi thử đồ',
            'success'
        );
    }
}

window.askAutoHairstyleHeadwearMode = askAutoHairstyleHeadwearMode;

function _syncHairstyleActions(category) {
    const isHairstyle = category === 'hairstyle';
    document.getElementById('slot-dropdown-ai-hairstyle-btn')?.classList.toggle('hidden', !isHairstyle);
}

function _renderAccessoryStack(stackEl, badgeEl, items) {
    if (!stackEl || !badgeEl) return;

    // Show first item as main thumb in stack, keep it simple
    const previewItems = items.slice(0, 3);
    stackEl.innerHTML = previewItems.map((item, index) => `
        <img
            class="slot-stack-thumb slot-stack-thumb-${index}"
            src="${item.imageUrl}"
            alt="${item.name || 'Accessory'}"
            loading="lazy"
            referrerpolicy="no-referrer">
    `).join('');

    stackEl.classList.toggle('hidden', previewItems.length === 0);

    if (items.length > 1) {
        badgeEl.textContent = `+${items.length}`;
        badgeEl.classList.remove('hidden');
    } else {
        badgeEl.textContent = '';
        badgeEl.classList.add('hidden');
    }
}

/**
 * _renderAccessoryChips — Render each selected accessory as an individual
 * removable chip below the outfit slots grid.
 *
 * Layout: [🖼 Kính ❌] [🖼 Túi ❌] [🖼 Đồng hồ ❌] [+ Thêm]
 */
function _renderAccessoryChips() {
    const chipsRow = document.getElementById('accessory-chips-row');
    if (!chipsRow) return;

    const accessories = state.selectedItems.filter(i => i.category === 'accessories');

    if (accessories.length === 0) {
        chipsRow.classList.add('hidden');
        chipsRow.innerHTML = '';
        return;
    }

    chipsRow.classList.remove('hidden');

    // Build chips HTML
    const chipsHtml = accessories.map((item, idx) => {
        const name = item.name || item.subCategory || item.sub_category || 'Phụ kiện';
        const escapedName = name.replace(/"/g, '&quot;');
        const itemId = item.id || item.imageUrl || `acc-${idx}`;
        return `
            <div class="accessory-chip" data-acc-id="${itemId}" data-acc-url="${item.imageUrl || ''}">
                <img class="accessory-chip-thumb" src="${item.imageUrl || ''}" alt="${escapedName}" loading="lazy" referrerpolicy="no-referrer">
                <span class="accessory-chip-name">${escapedName}</span>
                <button type="button" class="accessory-chip-remove" title="Bỏ ${escapedName}" aria-label="Bỏ ${escapedName}">
                    <span class="material-symbols-outlined">close</span>
                </button>
            </div>
        `;
    }).join('');

    // "+ Thêm" button
    const addChipHtml = `
        <button type="button" class="accessory-chip-add" id="accessory-add-more-chip" title="Thêm phụ kiện">
            <span class="material-symbols-outlined">add</span>
            Thêm
        </button>
    `;

    chipsRow.innerHTML = chipsHtml + addChipHtml;

    // STEP 1: Attach remove handlers for each chip
    chipsRow.querySelectorAll('.accessory-chip-remove').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const chip = btn.closest('.accessory-chip');
            const accId = chip?.dataset.accId;
            const accUrl = chip?.dataset.accUrl;
            if (accId || accUrl) {
                removeAccessoryItem(accId, accUrl);
            }
        });
    });

    // STEP 2: Attach "add more" handler
    const addBtn = chipsRow.querySelector('#accessory-add-more-chip');
    addBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        openSlotDropdown('accessories');
    });
}

/**
 * removeAccessoryItem — Remove a single accessory from selection by ID or URL.
 * Unlike removeItemFromSlot('accessories') which removes ALL accessories.
 */
function removeAccessoryItem(itemId, itemUrl) {
    const idx = state.selectedItems.findIndex(i => {
        if (i.category !== 'accessories') return false;
        if (itemId && i.id && i.id === itemId) return true;
        if (itemUrl && i.imageUrl && i.imageUrl === itemUrl) return true;
        return false;
    });

    if (idx === -1) return;

    const removed = state.selectedItems.splice(idx, 1)[0];

    // FIX: Reset continueStylingMode to prevent updateUI from hiding
    // the clothing container when clothingImage becomes null
    if (state.continueStylingMode) {
        state.continueStylingMode = false;
        const clothingContainer = document.getElementById('clothing-image-container');
        if (clothingContainer) clothingContainer.classList.remove('hidden');
    }

    // Update main display if needed
    if (state.clothingImage === removed.imageUrl) {
        const primaryCategories = ['dress', 'top'];
        const newPrimary = state.selectedItems.find(i => primaryCategories.includes(i.category))
            || state.selectedItems[0];
        state.clothingImage = newPrimary?.imageUrl || null;
        state.clothingSourceUrl = newPrimary?.sourceUrl || null;
    }

    const name = removed.name || 'Phụ kiện';
    if (typeof showToast === 'function') {
        showToast(`${name} — đã bỏ chọn`, 'info');
    }
    if (window.saveSelectedItems) saveSelectedItems();
    if (window.updateUI) updateUI();

    renderOutfitSlotsGrid();
}

function _syncActiveSlotUI(category = null) {
    const grid = document.getElementById('outfit-slots-grid');
    if (!grid) return;

    grid.querySelectorAll('.outfit-slot-btn.active').forEach(btn => btn.classList.remove('active'));
    if (!category) return;

    const activeBtn = grid.querySelector(`.outfit-slot-btn[data-slot-category="${category}"]`);
    activeBtn?.classList.add('active');
}

// ==========================================
// RENDER OUTFIT SLOTS GRID
// ==========================================

/**
 * renderOutfitSlotsGrid — Sync 6 slot UI with state.selectedItems
 * Called after: toggleClothingSelection, loadSelectedItems, updateUI
 *
 * Key behavior: Mutual exclusion — Dress ↔ Top/Bottom.
 * Conflicting slots are DISABLED (not hidden) with tooltip explanation.
 */
function renderOutfitSlotsGrid() {
    const grid = document.getElementById('outfit-slots-grid');
    if (!grid) return;

    const slots = grid.querySelectorAll('.outfit-slot');
    const conflicted = _getConflictedCategories();
    const hiddenByHero = _getHiddenSlotsByHero();

    slots.forEach(slotEl => {
        const category = slotEl.dataset.slotCategory;
        if (!category) return;

        const btn = slotEl.querySelector('.outfit-slot-btn');
        const removeBtn = slotEl.querySelector('.slot-remove-btn');
        const emptyDiv = slotEl.querySelector('.outfit-slot-empty');
        const filledDiv = slotEl.querySelector('.outfit-slot-filled');
        const thumbImg = slotEl.querySelector('.slot-thumb');
        const stackEl = slotEl.querySelector('.slot-thumb-stack');
        const countBadge = slotEl.querySelector('.slot-count-badge');
        const labelEl = slotEl.querySelector('.slot-label');

        // STEP 0a: Hide slots that are irrelevant based on hero item type
        const isHiddenByHero = hiddenByHero.has(category);
        slotEl.classList.toggle('slot-hero-hidden', isHiddenByHero);

        // STEP 0b: Handle mutual exclusion — disable conflicted slots (backup)
        const isConflicted = conflicted.has(category) && !isHiddenByHero;
        slotEl.classList.toggle('slot-conflicted', isConflicted);
        if (btn) {
            btn.disabled = isConflicted || isHiddenByHero;
            btn.title = isConflicted
                ? _getConflictReason(category)
                : isHiddenByHero
                    ? 'Không áp dụng với item chính hiện tại'
                    : (CATEGORY_LABELS[category] || category);
        }

        const selectedItems = _getSelectedItemsForCategory(category);
        const selectedItem = selectedItems[0];

        if (selectedItem && thumbImg && !isConflicted && !isHiddenByHero) {
            // Filled state
            const isAccessorySlot = category === 'accessories';
            thumbImg.src = selectedItem.imageUrl;
            thumbImg.alt = isAccessorySlot
                ? selectedItems.map(item => item.name || 'Accessory').join(', ')
                : (selectedItem.name || category);
            thumbImg.classList.toggle('hidden', isAccessorySlot);
            filledDiv?.classList.remove('hidden');
            emptyDiv?.classList.add('hidden');
            btn?.classList.add('has-item');
            removeBtn?.classList.remove('hidden');

            if (isAccessorySlot) {
                _renderAccessoryStack(stackEl, countBadge, selectedItems);
            } else {
                stackEl?.classList.add('hidden');
                if (stackEl) stackEl.innerHTML = '';
                countBadge?.classList.add('hidden');
                if (countBadge) countBadge.textContent = '';
            }

            // Error fallback for broken images
            thumbImg.onerror = function () {
                if (this.dataset.retried) return;
                this.dataset.retried = 'true';
                // Try CORS proxy
                if (window.fetchImageViaBackground && this.src.startsWith('http')) {
                    fetchImageViaBackground(this.src).then(dataUrl => {
                        if (dataUrl) this.src = dataUrl;
                    }).catch(() => { });
                }
            };
        } else {
            // Empty state (or conflicted/hidden — force empty look)
            filledDiv?.classList.add('hidden');
            emptyDiv?.classList.remove('hidden');
            btn?.classList.remove('has-item');
            removeBtn?.classList.add('hidden');
            if (thumbImg) {
                thumbImg.src = '';
                thumbImg.alt = '';
                thumbImg.classList.remove('hidden');
                delete thumbImg.dataset.retried;
            }
            if (stackEl) {
                stackEl.innerHTML = '';
                stackEl.classList.add('hidden');
            }
            if (countBadge) {
                countBadge.textContent = '';
                countBadge.classList.add('hidden');
            }
        }
    });

    // Keep active border in sync with currently opened dropdown
    _syncActiveSlotUI(_activeDropdownCategory);

    // STEP: Render accessory chips row below grid
    _renderAccessoryChips();

    // STEP: Update hero category badge in header
    _updateHeroBadge();
}

// ==========================================
// SLOT DROPDOWN — Open/Close
// ==========================================

/**
 * openSlotDropdown — Show dropdown panel with items for given category
 */
function openSlotDropdown(category) {
    const panel = document.getElementById('slot-dropdown-panel');
    if (!panel) return;

    // Block opening dropdown for conflicted slots
    const conflicted = _getConflictedCategories();
    if (conflicted.has(category)) {
        const reason = _getConflictReason(category);
        if (typeof showToast === 'function') {
            showToast(reason, 'info');
        }
        return;
    }

    _activeDropdownCategory = category;
    _syncActiveSlotUI(category);
    _syncHairstyleActions(category);

    // Update title
    const titleEl = document.getElementById('slot-dropdown-title');
    if (titleEl) {
        titleEl.textContent = CATEGORY_LABELS[category] || category;
    }

    // Filter items from recentClothing that match this category and are not hidden
    const items = (state.recentClothing || []).filter(item => {
        const itemCat = item.category || 'top';
        const itemKey = item.id || item.imageUrl;
        const isHidden = typeof hiddenClothingIds !== 'undefined'
            ? hiddenClothingIds.has(itemKey)
            : false;
        return itemCat === category && !isHidden;
    });

    const itemsContainer = document.getElementById('slot-dropdown-items');
    const emptyContainer = document.getElementById('slot-dropdown-empty');
    const headerUploadBtn = document.getElementById('slot-dropdown-upload-btn');

    if (items.length === 0) {
        // Show empty state — hide header upload (empty state has its own)
        if (itemsContainer) itemsContainer.classList.add('hidden');
        if (emptyContainer) emptyContainer.classList.remove('hidden');
        if (headerUploadBtn) headerUploadBtn.style.display = 'none';
    } else {
        // Render items grid
        if (emptyContainer) emptyContainer.classList.add('hidden');
        if (headerUploadBtn) headerUploadBtn.style.display = '';
        if (itemsContainer) {
            itemsContainer.classList.remove('hidden');

            const selectedItems = _getSelectedItemsForCategory(category);

            itemsContainer.innerHTML = items.map(item => {
                const isSelected = selectedItems.some(selectedItem => _isSameItem(selectedItem, item));
                return `
                    <div class="slot-dropdown-item ${isSelected ? 'selected' : ''}"
                         data-url="${item.imageUrl}"
                         data-id="${item.id || ''}"
                         data-source-url="${item.sourceUrl || ''}"
                         data-name="${item.name || 'Item'}"
                         data-sub-category="${item.subCategory || item.sub_category || ''}"
                         title="${item.name || 'Item'}">
                        <img src="${item.imageUrl}" alt="${item.name || 'Item'}" loading="lazy"
                             referrerpolicy="no-referrer">
                    </div>
                `;
            }).join('');

            // Click handlers for items
            itemsContainer.querySelectorAll('.slot-dropdown-item').forEach(el => {
                el.addEventListener('click', async () => {
                    const url = el.dataset.url;
                    const id = el.dataset.id;
                    const sourceUrl = el.dataset.sourceUrl;
                    const name = el.dataset.name;
                    const subCategory = el.dataset.subCategory;
                    const slotItem = items.find(candidate =>
                        String(candidate.id || '') === String(id || '')
                        || candidate.imageUrl === url
                    );

                    await selectItemFromSlot({
                        id: id || `slot-${Date.now()}`,
                        imageUrl: url,
                        originalUrl: slotItem?.originalUrl || slotItem?.original_image_url || url,
                        _originalUrl: slotItem?.originalUrl || slotItem?.original_image_url || url,
                        name: name,
                        category: category,
                        sourceUrl: sourceUrl,
                        subCategory: subCategory || undefined,
                        sub_category: subCategory || undefined,
                    });
                });
            });
        }
    }

    // Show panel
    panel.classList.remove('hidden');

    // Position the arrow
    setTimeout(() => {
        const grid = document.getElementById('outfit-slots-grid');
        const activeSlot = grid?.querySelector(`.outfit-slot[data-slot-category="${category}"]`);
        if (activeSlot && panel) {
            const slotRect = activeSlot.getBoundingClientRect();
            const panelRect = panel.getBoundingClientRect();
            let arrowPos = (slotRect.left + slotRect.width / 2) - panelRect.left;
            arrowPos = Math.max(24, Math.min(panelRect.width - 24, arrowPos));
            panel.style.setProperty('--arrow-pos', `${arrowPos}px`);
        }
    }, 10);

    // Auto-close when clicking outside
    setTimeout(() => {
        document.addEventListener('click', _closeDropdownOnOutsideClick);
    }, 50);
}

function closeSlotDropdown() {
    const panel = document.getElementById('slot-dropdown-panel');
    if (panel) panel.classList.add('hidden');
    _activeDropdownCategory = null;
    _syncActiveSlotUI(null);
    _syncHairstyleActions(null);
    document.removeEventListener('click', _closeDropdownOnOutsideClick);
}

function _closeDropdownOnOutsideClick(e) {
    const panel = document.getElementById('slot-dropdown-panel');
    if (!panel || panel.classList.contains('hidden')) return;

    // Don't close if clicking inside panel
    if (panel.contains(e.target)) return;

    // Don't close if clicking a slot button (it will reopen)
    if (e.target.closest('.outfit-slot-btn')) return;

    closeSlotDropdown();
}

// ==========================================
// SELECT / REMOVE ITEM FROM SLOT
// ==========================================

async function selectItemFromSlot(item) {
    const isAccessorySlot = item.category === 'accessories';
    if (!isAccessorySlot) {
        // FIX #5: Warn before silently removing top/bottom when selecting a dress
        if (item.category === 'dress') {
            const hasTop = state.selectedItems.some(i => i.category === 'top');
            const hasBottom = state.selectedItems.some(i => i.category === 'bottom');
            if (hasTop || hasBottom) {
                const removedLabels = [];
                if (hasTop) removedLabels.push(CATEGORY_LABELS.top);
                if (hasBottom) removedLabels.push(CATEGORY_LABELS.bottom);
                const confirmed = await showConfirmDialog({
                    type: 'warning',
                    icon: '👗',
                    title: typeof t === 'function' ? t('change_outfit_title', { default: 'Thay đổi trang phục?' }) : 'Thay đổi trang phục?',
                    message: typeof t === 'function' ? t('change_dress_warning', { default: `Chọn đầm sẽ loại bỏ ${removedLabels.join(' & ')} bạn đã chọn. Tiếp tục?` }).replace('{labels}', removedLabels.join(' & ')) : `Chọn đầm sẽ loại bỏ ${removedLabels.join(' & ')} bạn đã chọn. Tiếp tục?`,
                    confirmText: typeof t === 'function' ? t('agree', { default: 'Đồng ý' }) : 'Đồng ý',
                    cancelText: typeof t === 'function' ? t('keep_current', { default: 'Giữ nguyên' }) : 'Giữ nguyên',
                });
                if (!confirmed) return;  // user cancelled — preserve current selection
            }
        }

        // First, remove any existing item of the same category
        const existingIdx = state.selectedItems.findIndex(i => i.category === item.category);
        if (existingIdx > -1) {
            state.selectedItems.splice(existingIdx, 1);
        }
    }

    // Use toggleClothingSelection to add (it handles all the logic)
    if (window.toggleClothingSelection) {
        toggleClothingSelection(item);
    }

    if (isAccessorySlot) {
        renderOutfitSlotsGrid();
        openSlotDropdown(item.category);
        return;
    }

    // Close dropdown
    closeSlotDropdown();

    // Re-render slots
    renderOutfitSlotsGrid();
}

function removeItemFromSlot(category) {
    const removedItems = category === 'accessories'
        ? state.selectedItems.filter(i => i.category === category)
        : state.selectedItems.filter(i => i.category === category).slice(0, 1);

    if (removedItems.length > 0) {
        state.selectedItems = state.selectedItems.filter(i => i.category !== category);

        // FIX: Reset continueStylingMode to prevent view collapse
        if (state.continueStylingMode) {
            state.continueStylingMode = false;
            const clothingContainer = document.getElementById('clothing-image-container');
            if (clothingContainer) clothingContainer.classList.remove('hidden');
        }

        // Update main display image
        if (removedItems.some(item => state.clothingImage === item.imageUrl)) {
            const primaryCategories = ['dress', 'top'];
            const newPrimary = state.selectedItems.find(i => primaryCategories.includes(i.category))
                || state.selectedItems[0];
            state.clothingImage = newPrimary?.imageUrl || null;
            state.clothingSourceUrl = newPrimary?.sourceUrl || null;
        }

        showToast(`${getCategoryLabel(category)} — đã bỏ chọn`, 'info');
        if (window.saveSelectedItems) saveSelectedItems();
        if (window.updateUI) updateUI();
    }

    renderOutfitSlotsGrid();
}

// ==========================================
// INIT — Event Listeners
// ==========================================

function initOutfitSlots() {
    const grid = document.getElementById('outfit-slots-grid');
    if (!grid) return;

    grid.querySelectorAll('.outfit-slot').forEach(slotEl => {
        const category = slotEl.dataset.slotCategory;
        const btn = slotEl.querySelector('.outfit-slot-btn');
        const removeBtn = slotEl.querySelector('.slot-remove-btn');
        if (!category || !btn) return;

        // Slot button clicks → always open dropdown first (even on "+" icon)
        // User can click "Upload" inside dropdown to access upload form
        btn.addEventListener('click', (e) => {
            // Toggle dropdown
            if (_activeDropdownCategory === category) {
                closeSlotDropdown();
            } else {
                openSlotDropdown(category);
            }
        });

        removeBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            removeItemFromSlot(category);
        });
    });

    // Dropdown filter button
    document.getElementById('slot-dropdown-filter-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof showToast === 'function') {
            showToast('Tính năng lọc sẽ sớm ra mắt', 'info');
        }
    });

    // Dropdown upload button → open upload modal with preset category
    document.getElementById('slot-dropdown-upload-btn')?.addEventListener('click', () => {
        if (window.openUploadClothingModal) {
            openUploadClothingModal({
                presetCategory: _activeDropdownCategory,
                autoSelectSlot: true,
            });
        }
        closeSlotDropdown();
    });

    document.getElementById('slot-dropdown-ai-hairstyle-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        selectAutoGeneratedHairstyle();
    });

    // Empty state upload button
    const emptyUploadBtn = document.querySelector('.slot-dropdown-upload-empty-btn');
    if (emptyUploadBtn) {
        emptyUploadBtn.addEventListener('click', () => {
            if (window.openUploadClothingModal) {
                openUploadClothingModal({
                    presetCategory: _activeDropdownCategory,
                    autoSelectSlot: true,
                });
            }
            closeSlotDropdown();
        });
    }


    // Make hero category badge clickable to change category
    const heroBadge = document.getElementById('hero-category-badge');
    if (heroBadge) {
        heroBadge.classList.add('interactive');
        heroBadge.style.cursor = 'pointer';
        heroBadge.title = typeof t === 'function' ? t('change_category', { default: 'Đổi phân loại' }) : 'Đổi phân loại';

        heroBadge.addEventListener('click', async (e) => {
            e.stopPropagation();
            const hero = _getHeroItem();
            if (!hero) return;

            if (window.showQuickCategoryPicker) {
                const result = await window.showQuickCategoryPicker(hero.imageUrl, {
                    defaultCategory: hero.category,
                    hideOwnership: true,
                    confirmTextFallback: 'Cập nhật'
                });

                if (result && result.category && result.category !== hero.category) {
                    const itemCopy = { ...hero, category: result.category };

                    // Remove current item manually so toggleClothingSelection adds it as new
                    const idx = state.selectedItems.findIndex(i => i.id === hero.id || i.imageUrl === hero.imageUrl);
                    if (idx > -1) {
                        state.selectedItems.splice(idx, 1);
                    }

                    if (window.toggleClothingSelection) {
                        toggleClothingSelection(itemCopy);
                    } else {
                        state.selectedItems.push(itemCopy);
                        if (window.saveSelectedItems) saveSelectedItems();
                        if (window.updateUI) updateUI();
                        renderOutfitSlotsGrid();
                    }
                }
            }
        });
    }

    // Initial render
    renderOutfitSlotsGrid();
}

// ==========================================
// EXPOSE
// ==========================================

window.renderOutfitSlotsGrid = renderOutfitSlotsGrid;
window.openSlotDropdown = openSlotDropdown;
window.closeSlotDropdown = closeSlotDropdown;
window.selectItemFromSlot = selectItemFromSlot;
window.removeItemFromSlot = removeItemFromSlot;
window.removeAccessoryItem = removeAccessoryItem;
window.selectAutoGeneratedHairstyle = selectAutoGeneratedHairstyle;
window.initOutfitSlots = initOutfitSlots;
