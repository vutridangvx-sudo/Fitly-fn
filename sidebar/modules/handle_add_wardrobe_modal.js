/**
 * File: handle_add_wardrobe_modal.js
 * Purpose: Modal cho phép user xác nhận và chọn category khi thêm item vào tủ đồ từ context menu
 * Layer: Presentation
 *
 * Input: { imageUrl, pageUrl, detectedCategory, sourceName, productTitle, altText }
 * Output: Gửi ADD_TO_WARDROBE message đến background với category đã chọn
 *
 * Flow:
 * 1. openAddWardrobeModal(data) → populate preview + validate image quality + show modal
 * 2. User chọn category chip → enable save button
 * 3. User confirm → gửi ADD_TO_WARDROBE → toast success → đóng modal
 * 4. closeAddWardrobeModal() → đóng modal, xóa state
 *
 * Edge Cases:
 * - Ảnh không tải được → hiển thị placeholder
 * - Ảnh kích thước nhỏ / aspect ratio lạ → hiển thị warning (non-blocking)
 * - User đóng modal trước khi chọn → không lưu gì
 * - ADD_TO_WARDROBE thất bại → toast error + không đóng modal
 */

// ==========================================
// IMAGE QUALITY VALIDATION CONSTANTS
// ==========================================

/** Minimum natural dimensions for a usable wardrobe item image */
const WARDROBE_MIN_WIDTH = 200;
const WARDROBE_MIN_HEIGHT = 200;

/** Acceptable aspect ratio range (width / height) */
const WARDROBE_MIN_ASPECT = 0.25; // Extremely tall — likely not a product shot
const WARDROBE_MAX_ASPECT = 2.5;  // Very wide — likely banner or panorama

/** URL patterns that indicate non-product images (icons, logos, banners, etc.) */
const WARDROBE_EXCLUDED_URL_PATTERNS = /\b(icon|logo|sprite|avatar|badge|flag|emoji|placeholder|loading|spinner|arrow|chevron|close|menu|hamburger|banner|promo|hero|social|facebook|twitter|instagram|youtube|tiktok|pinterest|payment|visa|mastercard|paypal|1x1|spacer|pixel|tracking|ad-|advert)\b/i;
const MODAL_BACKDROP_CLICK_GUARD_MS = 350;

let _pendingWardrobeItem = null;
let _selectedCategory = null;
let _qualityWarningDismissed = false;
let _selectedIsOwned = true;
let _wardrobeModalOpenedAt = 0;

function _setConfirmButtonLabel(text, icon = 'checkroom') {
    const btn = document.getElementById('confirm-add-wardrobe-btn');
    if (!btn) return;

    const iconEl = btn.querySelector('.material-symbols-outlined');
    if (iconEl) iconEl.textContent = icon;

    const textNode = [...btn.childNodes].find((node) => node.nodeType === Node.ELEMENT_NODE && node !== iconEl)
        || [...btn.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);

    if (textNode && textNode.nodeType === Node.ELEMENT_NODE) {
        textNode.textContent = text;
        return;
    }

    if (textNode && textNode.nodeType === Node.TEXT_NODE) {
        textNode.textContent = ` ${text}`;
        return;
    }

    btn.appendChild(document.createTextNode(` ${text}`));
}

function _restoreConfirmButtonLabel() {
    const isOutfit = _selectedCategory === 'outfit';
    _setConfirmButtonLabel(isOutfit ? (typeof t === 'function' ? t('save_to_outfit', {default: 'Lưu vào Outfit'}) : 'Lưu vào Outfit') : (typeof t === 'function' ? t('save_to_wardrobe', {default: 'Lưu vào tủ đồ'}) : 'Lưu vào tủ đồ'), isOutfit ? 'style' : 'checkroom');
}

function _showModalNotice(message, options = {}) {
    const {
        tone = 'warning',
        kind = 'generic',
        icon = tone === 'info' ? 'info' : 'warning',
        prefix = '',
        dismissible = true,
        respectDismiss = false,
    } = options;

    if (respectDismiss && _qualityWarningDismissed) return;

    const banner = document.getElementById('wardrobe-quality-warning');
    const text = document.getElementById('wardrobe-quality-warning-text');
    const iconEl = banner?.querySelector('.material-symbols-outlined');
    const dismissBtn = document.getElementById('wardrobe-quality-dismiss');
    if (!banner) return;

    banner.dataset.tone = tone;
    banner.dataset.noticeKind = kind;
    if (iconEl) iconEl.textContent = icon;
    if (text) text.textContent = `${prefix}${message}`;
    if (dismissBtn) dismissBtn.classList.toggle('hidden', !dismissible);
    banner.classList.remove('hidden');
}

function _hideModalNotice(kind = null) {
    const banner = document.getElementById('wardrobe-quality-warning');
    const dismissBtn = document.getElementById('wardrobe-quality-dismiss');
    if (!banner) return;
    if (kind && banner.dataset.noticeKind && banner.dataset.noticeKind !== kind) return;

    banner.classList.add('hidden');
    delete banner.dataset.tone;
    delete banner.dataset.noticeKind;
    if (dismissBtn) dismissBtn.classList.remove('hidden');
}

function deriveProductNameFromSourceUrl(sourceUrl) {
    if (typeof sourceUrl !== 'string' || !sourceUrl.startsWith('http')) return '';

    try {
        const url = new URL(sourceUrl);
        const skipSegments = new Set(['products', 'product', 'collections', 'collection', 'shop', 'p', 'dp']);
        const segments = url.pathname
            .split('/')
            .map(segment => segment.trim())
            .filter(Boolean);

        let slug = '';
        for (let i = segments.length - 1; i >= 0; i--) {
            const lower = segments[i].toLowerCase();
            if (!skipSegments.has(lower)) {
                slug = segments[i];
                break;
            }
        }

        if (!slug) return '';

        return decodeURIComponent(slug)
            .replace(/\.(html?|php|aspx?)$/i, '')
            .replace(/[-_]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/\b\w/g, (char) => char.toUpperCase());
    } catch (_) {
        return '';
    }
}

function _resolveTranslatedMessage(key, fallback) {
    if (typeof t !== 'function') return fallback;
    const translated = t(key);
    if (!translated || translated === key) return fallback;
    return translated;
}

function openAddWardrobeModal(data) {
    _pendingWardrobeItem = data;
    _selectedCategory = data.detectedCategory || null;
    _qualityWarningDismissed = false;
    _wardrobeModalOpenedAt = Date.now();

    const modal = document.getElementById('wardrobe-category-modal');
    if (!modal) return;
    _hideModalNotice();

    // STEP 1: Set preview image + run quality validation on load
    const previewImg = document.getElementById('category-modal-preview-img');
    if (previewImg) {
        previewImg.src = data.imageUrl || '';
        previewImg.onerror = () => {
            previewImg.style.display = 'none';
            const placeholder = document.getElementById('category-modal-img-placeholder');
            if (placeholder) placeholder.classList.remove('hidden');
            // Cannot validate → show generic warning
            _showQualityWarning('Không thể tải ảnh để kiểm tra chất lượng.');
        };
        previewImg.onload = () => {
            previewImg.style.display = '';
            const placeholder = document.getElementById('category-modal-img-placeholder');
            if (placeholder) placeholder.classList.add('hidden');

            // Validate image quality after natural dimensions are available
            const validation = _validateWardrobeImage(previewImg, data.imageUrl);
            if (!validation.valid) {
                _showQualityWarning(validation.reason);
            } else {
                _hideQualityWarning();
            }
        };
    }

    // STEP 2: Set default name — prefer product metadata over "Saved from X"
    const nameInput = document.getElementById('category-modal-name');
    if (nameInput) {
        // Priority: productTitle → altText → "Saved from {source}"
        const defaultName = data.productTitle
            || data.altText
            || deriveProductNameFromSourceUrl(data.pageUrl)
            || (data.sourceName ? `Saved from ${data.sourceName}` : '');
        nameInput.value = defaultName;
        nameInput.placeholder = typeof t === 'function' ? t('item_name_optional') : 'Tên item (tùy chọn)';
    }

    // STEP 3: Pre-select detected category
    _resetCategoryChips();
    if (_selectedCategory) {
        _selectCategory(_selectedCategory);
    }

    // STEP 4: Reset ownership toggle to default (owned)
    _selectedIsOwned = true;
    _resetOwnershipToggle(modal);

    // STEP 5: Update save button state
    _updateSaveButton();

    // STEP 6: Show modal with animation
    modal.classList.remove('hidden');
    requestAnimationFrame(() => {
        modal.classList.add('visible');
    });
}

function closeAddWardrobeModal() {
    const modal = document.getElementById('wardrobe-category-modal');
    if (!modal) return;

    modal.classList.remove('visible');
    setTimeout(() => {
        modal.classList.add('hidden');
        _pendingWardrobeItem = null;
        _selectedCategory = null;
        _qualityWarningDismissed = false;
        _selectedIsOwned = true;
        _wardrobeModalOpenedAt = 0;
        _resetCategoryChips();
        _hideModalNotice();

        // Clear name input
        const nameInput = document.getElementById('category-modal-name');
        if (nameInput) nameInput.value = '';

        // Clear preview
        const previewImg = document.getElementById('category-modal-preview-img');
        if (previewImg) previewImg.src = '';
    }, 250);
}

// ==========================================
// IMAGE QUALITY VALIDATION
// ==========================================

/**
 * Validate a wardrobe image based on natural dimensions, aspect ratio, and URL patterns.
 * This is a non-blocking check — the UI shows a warning but still allows saving.
 *
 * @param {HTMLImageElement} imgEl - The loaded preview image element
 * @param {string} imageUrl - The image URL string
 * @returns {{ valid: boolean, reason: string }}
 */
function _validateWardrobeImage(imgEl, imageUrl) {
    // STEP 1: URL-based fast reject — clearly non-product images
    if (imageUrl && WARDROBE_EXCLUDED_URL_PATTERNS.test(imageUrl)) {
        return {
            valid: false,
            reason: 'Ảnh này trông giống logo, icon hoặc banner quảng cáo — có thể không phù hợp để phối đồ.'
        };
    }

    // STEP 2: Natural dimensions check
    const natW = imgEl.naturalWidth;
    const natH = imgEl.naturalHeight;

    if (natW > 0 && natH > 0) {
        // Too small — likely thumbnail, icon, or low-quality
        if (natW < WARDROBE_MIN_WIDTH || natH < WARDROBE_MIN_HEIGHT) {
            return {
                valid: false,
                reason: `Ảnh quá nhỏ (${natW}×${natH}px). Nên dùng ảnh rõ nét, tối thiểu 200×200px để thử đồ chính xác hơn.`
            };
        }

        // STEP 3: Aspect ratio check
        const ratio = natW / natH;
        if (ratio < WARDROBE_MIN_ASPECT) {
            return {
                valid: false,
                reason: 'Ảnh quá dọc bất thường — có thể là ảnh cắt hoặc không phải ảnh sản phẩm nguyên vẹn.'
            };
        }
        if (ratio > WARDROBE_MAX_ASPECT) {
            return {
                valid: false,
                reason: 'Ảnh quá ngang — có thể là banner hoặc ảnh panorama, không phù hợp để thử đồ.'
            };
        }
    }

    return { valid: true, reason: '' };
}

/**
 * Show quality warning banner in modal.
 * @param {string} reason - Human-readable explanation
 */
function _showQualityWarning(reason) {
    _showModalNotice(reason, {
        tone: 'warning',
        kind: 'quality',
        icon: 'warning',
        prefix: '⚠️ ',
        dismissible: true,
        respectDismiss: true,
    });
}

/**
 * Hide quality warning banner.
 */
function _hideQualityWarning() {
    _hideModalNotice('quality');
}

function _selectCategory(category) {
    _selectedCategory = category;
    const chips = document.querySelectorAll('#wardrobe-category-modal .category-chip');
    chips.forEach(chip => {
        chip.classList.toggle('active', chip.dataset.category === category);
    });
    // Thay đổi label nút và phân loại label dựa trên category
    const btn = document.getElementById('confirm-add-wardrobe-btn');
    const isOutfit = category === 'outfit';
    if (btn) {
        const iconEl = btn.querySelector('.material-symbols-outlined');
        if (iconEl) iconEl.textContent = isOutfit ? 'style' : 'checkroom';
        btn.childNodes[btn.childNodes.length - 1].textContent = isOutfit ? ' Lưu vào Outfit' : ' Lưu vào tủ đồ';
    }
    // Update name placeholder
    const nameInput = document.getElementById('category-modal-name');
    if (nameInput && isOutfit) {
        nameInput.placeholder = 'Tên outfit (tùy chọn)';
    } else if (nameInput) {
        nameInput.placeholder = 'Tên item (tùy chọn)';
    }
    _updateSaveButton();
}

function _resetCategoryChips() {
    const chips = document.querySelectorAll('#wardrobe-category-modal .category-chip');
    chips.forEach(chip => chip.classList.remove('active'));
}

function _updateSaveButton() {
    const btn = document.getElementById('confirm-add-wardrobe-btn');
    if (!btn) return;
    btn.disabled = !_selectedCategory;
}

async function _confirmAddToWardrobe() {
    if (!_pendingWardrobeItem || !_selectedCategory) return;

    const btn = document.getElementById('confirm-add-wardrobe-btn');
    if (btn) {
        btn.disabled = true;
        _setConfirmButtonLabel('Đang lưu...', 'progress_activity');
    }
    _hideModalNotice('duplicate');

    const nameInput = document.getElementById('category-modal-name');
    const itemName = (nameInput?.value?.trim())
        || _pendingWardrobeItem.productTitle
        || _pendingWardrobeItem.altText
        || deriveProductNameFromSourceUrl(_pendingWardrobeItem.pageUrl)
        || `Saved from ${_pendingWardrobeItem.sourceName || 'Web'}`;

    // FIX #10: Guaranteed user feedback helper — fallback to console if showToast unavailable
    const notifyUser = (msg, type) => {
        if (typeof showToast === 'function') {
            showToast(msg, type);
        } else {
            console.warn('[Fitly][Modal] Toast unavailable, message:', msg);
        }
    };

    try {
        console.log('[Fitly][Modal] Saving to wardrobe:', {
            category: _selectedCategory,
            name: itemName,
            hasImage: !!_pendingWardrobeItem.imageUrl,
            isOwned: _selectedIsOwned,
        });

        const result = await chrome.runtime.sendMessage({
            type: 'ADD_TO_WARDROBE',
            data: {
                image_url: _pendingWardrobeItem.imageUrl,
                original_image_url: _pendingWardrobeItem.originalUrl || _pendingWardrobeItem.imageUrl,
                source_url: _pendingWardrobeItem.pageUrl || '',
                name: itemName,
                category: _selectedCategory,
                storage_type: 'external',
                sourceType: 'online',
                is_owned: _selectedIsOwned,
            }
        });

        console.log('[Fitly][Modal] Save result:', result);

        // FIX: Handle undefined result (service worker died mid-operation)
        if (result === undefined || result === null) {
            console.warn('[Fitly][Modal] ⚠️ No response from background — SW may have timed out');
            notifyUser('⚠️ Lưu có thể không thành công — vui lòng thử lại.', 'warning');
            if (btn) {
                btn.disabled = false;
                btn.textContent = _selectedCategory === 'outfit' ? (typeof t === 'function' ? t('save_to_outfit', {default: 'Lưu vào Outfit'}) : 'Lưu vào Outfit') : (typeof t === 'function' ? t('save_to_wardrobe', {default: 'Lưu vào tủ đồ'}) : 'Lưu vào tủ đồ');
            }
            return;
        }

        // FIX (HIGH #7): Handle chrome.storage.local quota exhaustion
        if (result?.quotaExceeded) {
            _showModalNotice('⚠️ Không đủ bộ nhớ lưu trữ. Vui lòng xóa một số item cũ trong tủ đồ.', {
                tone: 'error',
                kind: 'quota',
                icon: 'error',
                prefix: '⚠️ ',
                dismissible: false,
            });
            notifyUser('⚠️ Không đủ bộ nhớ lưu trữ. Vui lòng xóa một số item cũ.', 'error');
            if (btn) {
                btn.disabled = false;
                btn.textContent = _selectedCategory === 'outfit' ? (typeof t === 'function' ? t('save_to_outfit', {default: 'Lưu vào Outfit'}) : 'Lưu vào Outfit') : (typeof t === 'function' ? t('save_to_wardrobe', {default: 'Lưu vào tủ đồ'}) : 'Lưu vào tủ đồ');
            }
            return;
        }

        if (result?.success) {
            if (result.savedAsOutfit) {
                const duplicateOutfitMessage = _resolveTranslatedMessage('outfit_duplicate', 'Outfit này đã có trong bộ sưu tập');
                if (result.duplicate) {
                    _showModalNotice(duplicateOutfitMessage, {
                        tone: 'info',
                        kind: 'duplicate',
                        icon: 'info',
                        prefix: 'ℹ️ ',
                        dismissible: false,
                    });
                    notifyUser(`ℹ️ ${duplicateOutfitMessage}`, 'info');
                    if (btn) {
                        btn.disabled = false;
                        _restoreConfirmButtonLabel();
                    }
                } else {
                    closeAddWardrobeModal();
                    // Lưu dưới dạng Outfit inspiration (ảnh người mẫu toàn thân)
                    notifyUser('✅ Đã lưu vào Outfit của bạn!', 'success');
                }
                // Cập nhật ngay section "Outfit vừa tạo"
                if (typeof renderCreatedOutfitsList === 'function') {
                    renderCreatedOutfitsList();
                }
            } else {
                // Lưu vào tủ đồ thông thường
                const savedImageUrl = result.item?.image_url || result.item?.imageUrl || _pendingWardrobeItem.imageUrl;
                const savedOriginalUrl = _pendingWardrobeItem.originalUrl || _pendingWardrobeItem.imageUrl;
                const categoryLabels = {
                    top: typeof t === 'function' ? t('upload_modal.categories.top', {default: 'Áo'}) : 'Áo', bottom: typeof t === 'function' ? t('upload_modal.categories.bottom', {default: 'Quần'}) : 'Quần', dress: typeof t === 'function' ? t('upload_modal.categories.dress', {default: 'Váy/Đầm'}) : 'Váy/Đầm',
                    outerwear: typeof t === 'function' ? t('upload_modal.categories.outerwear', {default: 'Áo khoác'}) : 'Áo khoác', shoes: typeof t === 'function' ? t('upload_modal.categories.shoes', {default: 'Giày'}) : 'Giày', accessories: typeof t === 'function' ? t('upload_modal.categories.accessories', {default: 'Phụ kiện'}) : 'Phụ kiện'
                };
                const catLabel = categoryLabels[_selectedCategory] || _selectedCategory;
                const duplicateMessage = _resolveTranslatedMessage('wardrobe_duplicate', 'Ảnh này đã có trong tủ đồ rồi');
                if (result.duplicate) {
                    _showModalNotice(`${duplicateMessage} Không cần lưu lại lần nữa.`, {
                        tone: 'info',
                        kind: 'duplicate',
                        icon: 'info',
                        prefix: 'ℹ️ ',
                        dismissible: false,
                    });
                    notifyUser(`ℹ️ ${duplicateMessage}`, 'info');
                    if (btn) {
                        btn.disabled = false;
                        _restoreConfirmButtonLabel();
                    }
                } else {
                    // FIX (duplicate prevention): Update recentClothing state in-memory before closing
                    // so updateUI() called by closeAddWardrobeModal() sees saved: true immediately.
                    // Without this, a subsequent try-on click sees stale state (saved: false) even
                    // though the item was saved — causing the Add to Wardrobe button to re-appear.
                    if (window.state && Array.isArray(window.state.recentClothing)) {
                        const savedKey = savedImageUrl || savedOriginalUrl;
                        const idx = window.state.recentClothing.findIndex(item => {
                            const itemKey = item.imageUrl || item.originalUrl;
                            return itemKey && (itemKey === savedKey || itemKey === _pendingWardrobeItem?.imageUrl);
                        });
                        if (idx !== -1) {
                            window.state.recentClothing[idx] = {
                                ...window.state.recentClothing[idx],
                                saved: true,
                            };
                        } else {
                            window.state.recentClothing.unshift({
                                id: 'clothing-' + Date.now(),
                                imageUrl: savedImageUrl,
                                originalUrl: savedOriginalUrl,
                                sourceUrl: _pendingWardrobeItem?.pageUrl || '',
                                name: itemName,
                                category: _selectedCategory,
                                sourceType: 'online',
                                timestamp: Date.now(),
                                tryCount: 1,
                                saved: true,
                            });
                        }
                    }
                    closeAddWardrobeModal();
                    notifyUser(`✅ Đã thêm vào tủ đồ (${catLabel})`, 'success');
                }

                // Save to recent clothing as well
                await chrome.runtime.sendMessage({
                    type: 'SAVE_RECENT_CLOTHING',
                    data: {
                        imageUrl: savedImageUrl,
                        originalUrl: savedOriginalUrl,
                        sourceUrl: _pendingWardrobeItem.pageUrl || '',
                        name: itemName,
                        category: _selectedCategory,
                        sourceType: 'online',
                        saved: true
                    }
                }).catch(() => { });

                // Refresh wardrobe grid nếu đang mở
                if (typeof renderWardrobeGrid === 'function') {
                    const wardrobeSection = document.getElementById('wardrobe-section');
                    if (wardrobeSection && !wardrobeSection.classList.contains('hidden')) {
                        await loadRecentClothing?.();
                        renderWardrobeGrid();
                    }
                }
            }
        } else if (result?.requireLogin) {
            // STEP: Guest user chưa đăng nhập → đóng modal và nhắc đăng nhập
            closeAddWardrobeModal();
            notifyUser('🔐 Vui lòng đăng nhập để lưu vào tủ đồ', 'warning');
            // Trigger login UI nếu có (navigate đến màn hình đăng nhập)
            if (typeof showLoginSection === 'function') {
                showLoginSection();
            }
        } else {
            const errMsg = result?.error || 'Không thể lưu. Vui lòng thử lại.';
            console.warn('[Fitly][Modal] Save failed:', errMsg);
            notifyUser(`❌ ${errMsg}`, 'error');
            _showModalNotice(errMsg, {
                tone: 'warning',
                kind: 'save-error',
                icon: 'error',
                prefix: '❌ ',
                dismissible: false,
            });

            // Re-enable button
            if (btn) {
                btn.disabled = false;
                _restoreConfirmButtonLabel();
            }
        }
    } catch (err) {
        console.error('[Fitly][Modal] Error confirming add to wardrobe:', err);
        notifyUser('❌ Lỗi kết nối. Vui lòng thử lại.', 'error');
        _showModalNotice('Lỗi kết nối. Vui lòng thử lại.', {
            tone: 'warning',
            kind: 'save-error',
            icon: 'error',
            prefix: '❌ ',
            dismissible: false,
        });
        if (btn) {
            btn.disabled = false;
            _restoreConfirmButtonLabel();
        }
    }
}

function initAddWardrobeModal() {
    // Close button
    const closeBtn = document.getElementById('close-category-modal-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeAddWardrobeModal);

    // Backdrop click
    const modal = document.getElementById('wardrobe-category-modal');
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target !== modal) return;

            // Ignore the click that just opened the side panel/modal from the webpage.
            if ((Date.now() - _wardrobeModalOpenedAt) < MODAL_BACKDROP_CLICK_GUARD_MS) return;

            closeAddWardrobeModal();
        });
    }

    // Category chips
    const chips = document.querySelectorAll('#wardrobe-category-modal .category-chip');
    chips.forEach(chip => {
        chip.addEventListener('click', () => _selectCategory(chip.dataset.category));
    });

    // Confirm button
    const confirmBtn = document.getElementById('confirm-add-wardrobe-btn');
    if (confirmBtn) confirmBtn.addEventListener('click', _confirmAddToWardrobe);

    // Quality warning dismiss button
    const dismissBtn = document.getElementById('wardrobe-quality-dismiss');
    if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
            _qualityWarningDismissed = true;
            _hideQualityWarning();
        });
    }

    // Ownership toggle buttons
    const ownershipBtns = modal?.querySelectorAll('.ownership-toggle-btn');
    ownershipBtns?.forEach(btn => {
        btn.addEventListener('click', () => {
            _selectedIsOwned = btn.dataset.owned === 'true';
            ownershipBtns.forEach(b => b.classList.toggle('active', b === btn));
        });
    });
}

function _resetOwnershipToggle(container) {
    const btns = container?.querySelectorAll('.ownership-toggle-btn');
    btns?.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.owned === 'true');
    });
}

// Expose ra window
window.openAddWardrobeModal = openAddWardrobeModal;
window.closeAddWardrobeModal = closeAddWardrobeModal;
window.initAddWardrobeModal = initAddWardrobeModal;
