/**
 * File: compare_outfit_side_by_side.js
 * Purpose: So sánh 2 outfit kết quả try-on side-by-side với drag & drop, carousel, share
 * Layer: Domain + Presentation
 *
 * Data Contract:
 * - Input: state.results (array kết quả try-on), state.currentResultId
 * - Output: UI so sánh 2 outfit, drag & drop, carousel paging, social share
 *
 * Flow:
 * 1. openCompareView() → mở section, gán slot A = current, slot B = next
 * 2. Drag & drop outfit từ carousel vào slot A/B
 * 3. removeCompareSlot(slot) → xóa outfit khỏi slot, hiện placeholder
 * 4. Carousel pagination (4 items/page) với dots navigation
 * 5. shareCompareOutfits() → capture canvas → share lên mạng xã hội
 * 6. swapCompareSlots() → đổi vị trí A ↔ B
 * 7. selectCompareWinner(slot) → chọn outfit ưa thích
 * 8. closeCompareView() → đóng section
 */

// ==========================================
// STATE
// ==========================================
let compareSlotA = null; // { id, imageUrl, name }
let compareSlotB = null;
let activePickSlot = null; // 'A' or 'B' — slot đang chờ user chọn
let carouselCurrentPage = 0;
const CAROUSEL_ITEMS_PER_PAGE = 4;

// ==========================================
// OPEN / CLOSE
// ==========================================

function openCompareView() {
    if (state.results.length < 2) {
        showToast(t('need_two_results', window.state?.locale), 'warning');
        return;
    }

    // Tự động gán: slot A = result đang xem, slot B = result kế tiếp
    const currentIdx = state.results.findIndex(r => r.id === state.currentResultId);
    const idxA = currentIdx >= 0 ? currentIdx : 0;
    const idxB = idxA === 0 ? 1 : 0;

    compareSlotA = { ...state.results[idxA] };
    compareSlotB = { ...state.results[idxB] };
    carouselCurrentPage = 0;

    renderCompareSlots();
    renderCompareResultsPicker();

    // Show section, hide others
    document.getElementById('compare-outfit-section')?.classList.remove('hidden');
    $('main-content')?.classList.add('hidden');
    $('inline-result-section')?.classList.add('hidden');
}

function closeCompareView() {
    document.getElementById('compare-outfit-section')?.classList.add('hidden');
    $('main-content')?.classList.remove('hidden');
    compareSlotA = null;
    compareSlotB = null;
    activePickSlot = null;
    carouselCurrentPage = 0;

    // Remove share overlay if open
    closeCompareShareSheet();
}

// ==========================================
// RENDER SLOTS
// ==========================================

function renderCompareSlots() {
    const imgA = document.getElementById('compare-img-a');
    const imgB = document.getElementById('compare-img-b');
    const phA = document.getElementById('compare-placeholder-a');
    const phB = document.getElementById('compare-placeholder-b');

    // Slot A
    if (compareSlotA && compareSlotA.imageUrl) {
        if (imgA) { imgA.src = compareSlotA.imageUrl; imgA.style.display = 'block'; }
        if (phA) phA.style.display = 'none';
    } else {
        if (imgA) imgA.style.display = 'none';
        if (phA) phA.style.display = 'flex';
    }

    // Slot B
    if (compareSlotB && compareSlotB.imageUrl) {
        if (imgB) { imgB.src = compareSlotB.imageUrl; imgB.style.display = 'block'; }
        if (phB) phB.style.display = 'none';
    } else {
        if (imgB) imgB.style.display = 'none';
        if (phB) phB.style.display = 'flex';
    }

    // Toggle remove button visibility
    document.querySelectorAll('.compare-slot-remove-btn').forEach(btn => {
        const slot = btn.dataset.slot;
        const hasData = slot === 'A' ? (compareSlotA && compareSlotA.imageUrl) : (compareSlotB && compareSlotB.imageUrl);
        btn.style.display = hasData ? '' : 'none';
    });
}

// ==========================================
// REMOVE SLOT
// ==========================================

function removeCompareSlot(slot) {
    if (slot === 'A') {
        compareSlotA = null;
    } else {
        compareSlotB = null;
    }
    renderCompareSlots();
    renderCompareResultsPicker();
    showToast(t('slot_cleared', window.state?.locale), 'info');
}

// ==========================================
// CAROUSEL RENDER (Paginated)
// ==========================================

function renderCompareResultsPicker() {
    const grid = document.getElementById('compare-results-grid');
    const dotsContainer = document.getElementById('compare-carousel-dots');
    if (!grid) return;

    const totalResults = state.results.length;
    const totalPages = Math.ceil(totalResults / CAROUSEL_ITEMS_PER_PAGE);

    // Clamp current page
    if (carouselCurrentPage >= totalPages) carouselCurrentPage = totalPages - 1;
    if (carouselCurrentPage < 0) carouselCurrentPage = 0;

    // Render ALL items (carousel uses translateX to show pages)
    grid.innerHTML = state.results.map((result, idx) => {
        const resultIdStr = String(result.id);
        const isSlotA = compareSlotA && String(compareSlotA.id) === resultIdStr;
        const isSlotB = compareSlotB && String(compareSlotB.id) === resultIdStr;
        const selectedClass = isSlotA ? 'selected-a' : (isSlotB ? 'selected-b' : '');
        const label = isSlotA ? 'A' : (isSlotB ? 'B' : '');
        const displayName = result.name || (t('result_number', { index: idx + 1 }) || `#${idx + 1}`);

        return `
            <div class="compare-picker-item ${selectedClass}" data-result-id="${resultIdStr}" title="${displayName}" draggable="true">
                <img src="${result.imageUrl}" alt="${displayName}" loading="lazy" />
                ${label ? `<div class="compare-picker-badge">${label}</div>` : ''}
            </div>
        `;
    }).join('');

    // Calculate translate for current page
    // Each item is 72px + 10px gap = 82px per item
    const itemWidth = 82; // 72px + 10px gap
    const offset = carouselCurrentPage * CAROUSEL_ITEMS_PER_PAGE * itemWidth;
    grid.style.transform = `translateX(-${offset}px)`;

    // Render dots
    if (dotsContainer) {
        if (totalPages <= 1) {
            dotsContainer.innerHTML = '';
        } else {
            dotsContainer.innerHTML = Array.from({ length: totalPages }, (_, i) =>
                `<button class="compare-carousel-dot ${i === carouselCurrentPage ? 'active' : ''}" data-page="${i}"></button>`
            ).join('');

            // Dot click listeners
            dotsContainer.querySelectorAll('.compare-carousel-dot').forEach(dot => {
                dot.addEventListener('click', () => {
                    carouselCurrentPage = parseInt(dot.dataset.page);
                    renderCompareResultsPicker();
                });
            });
        }
    }

    // Click listeners — select outfit for slot
    grid.querySelectorAll('.compare-picker-item').forEach(item => {
        // Click to select
        item.addEventListener('click', () => {
            const resultIdStr = item.dataset.resultId;
            const result = state.results.find(r => String(r.id) === resultIdStr);
            if (!result) return;

            // Skip if already assigned
            if (compareSlotA && String(compareSlotA.id) === resultIdStr) return;
            if (compareSlotB && String(compareSlotB.id) === resultIdStr) return;

            // Gán vào slot trống: ưu tiên A nếu trống, otherwise B
            if (!compareSlotA || !compareSlotA.imageUrl) {
                compareSlotA = { ...result };
            } else {
                compareSlotB = { ...result };
            }

            renderCompareSlots();
            renderCompareResultsPicker();
        });

        // Drag start
        item.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', item.dataset.resultId);
            e.dataTransfer.effectAllowed = 'move';
            item.style.opacity = '0.5';
        });

        item.addEventListener('dragend', () => {
            item.style.opacity = '';
        });
    });

    // Setup drag & drop on slots
    setupSlotDragDrop();
}

// ==========================================
// DRAG & DROP — Slot listeners
// ==========================================

function setupSlotDragDrop() {
    document.querySelectorAll('.compare-slot[data-slot]').forEach(slot => {
        const slotName = slot.dataset.slot;

        slot.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
        });

        slot.addEventListener('dragenter', (e) => {
            e.preventDefault();
            slot.classList.add('drag-over');
        });

        slot.addEventListener('dragleave', () => {
            slot.classList.remove('drag-over');
        });

        slot.addEventListener('drop', (e) => {
            e.preventDefault();
            slot.classList.remove('drag-over');
            const resultId = e.dataTransfer.getData('text/plain');
            if (!resultId) return;

            const result = state.results.find(r => String(r.id) === resultId);
            if (!result) return;

            // Check if this result is already in the other slot
            if (slotName === 'A' && compareSlotB && String(compareSlotB.id) === resultId) {
                compareSlotB = null; // Clear from other slot
            }
            if (slotName === 'B' && compareSlotA && String(compareSlotA.id) === resultId) {
                compareSlotA = null; // Clear from other slot
            }

            // Assign to dropped slot
            if (slotName === 'A') {
                compareSlotA = { ...result };
            } else {
                compareSlotB = { ...result };
            }

            renderCompareSlots();
            renderCompareResultsPicker();
            showToast(t('outfit_assigned', window.state?.locale), 'success');
        });
    });
}

// ==========================================
// CAROUSEL — Touch/Swipe Support
// ==========================================

function setupCarouselSwipe() {
    const container = document.querySelector('.compare-carousel-container');
    if (!container) return;

    let touchStartX = 0;
    let touchEndX = 0;
    const SWIPE_THRESHOLD = 50;

    container.addEventListener('touchstart', (e) => {
        touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });

    container.addEventListener('touchend', (e) => {
        touchEndX = e.changedTouches[0].screenX;
        const diff = touchStartX - touchEndX;
        const totalPages = Math.ceil(state.results.length / CAROUSEL_ITEMS_PER_PAGE);

        if (Math.abs(diff) > SWIPE_THRESHOLD) {
            if (diff > 0 && carouselCurrentPage < totalPages - 1) {
                // Swipe left → next page
                carouselCurrentPage++;
                renderCompareResultsPicker();
            } else if (diff < 0 && carouselCurrentPage > 0) {
                // Swipe right → previous page
                carouselCurrentPage--;
                renderCompareResultsPicker();
            }
        }
    }, { passive: true });
}

// ==========================================
// SWAP
// ==========================================

function swapCompareSlots() {
    const temp = compareSlotA;
    compareSlotA = compareSlotB;
    compareSlotB = temp;
    renderCompareSlots();
    renderCompareResultsPicker();
    showToast(t('slots_swapped', window.state?.locale), 'success');
}

// ==========================================
// SELECT WINNER
// ==========================================

function selectCompareWinner(slot) {
    const winner = slot === 'A' ? compareSlotA : compareSlotB;
    if (!winner) return;

    const displayName = winner.name || (t('result_number', { index: winner.id }) || `Outfit #${winner.id}`);
    showToast(`🏆 ${displayName} ${t('is_your_pick', window.state?.locale)}`, 'success');

    // Highlight winner slot
    const slots = document.querySelectorAll('.compare-slot');
    slots.forEach(s => s.classList.remove('winner'));
    const winnerSlot = document.querySelector(`.compare-slot[data-slot="${slot}"]`);
    if (winnerSlot) {
        winnerSlot.classList.add('winner');
        setTimeout(() => winnerSlot.classList.remove('winner'), 3000);
    }
}

// ==========================================
// SHARE — Bottom Sheet + Canvas Export
// ==========================================

function openCompareShareSheet() {
    if (!compareSlotA?.imageUrl || !compareSlotB?.imageUrl) {
        showToast(t('need_both_outfits', window.state?.locale), 'warning');
        return;
    }

    // Create share bottom sheet overlay
    const overlay = document.createElement('div');
    overlay.className = 'compare-share-overlay';
    overlay.id = 'compare-share-overlay';
    overlay.innerHTML = `
        <div class="compare-share-sheet">
            <div class="compare-share-sheet-header">
                <h3>📤 ${typeof t === 'function' ? t('share_for_opinion', {default: 'Chia sẻ để hỏi ý kiến'}) : 'Chia sẻ để hỏi ý kiến'}</h3>
                <button class="compare-share-sheet-close" onclick="closeCompareShareSheet()">
                    <span class="material-symbols-outlined">close</span>
                </button>
            </div>
            <div class="compare-share-socials">
                <button class="compare-share-social-item" data-platform="instagram">
                    <div class="compare-share-social-icon ig">📷</div>
                    <span class="compare-share-social-label">Story</span>
                </button>
                <button class="compare-share-social-item" data-platform="twitter">
                    <div class="compare-share-social-icon tw">𝕏</div>
                    <span class="compare-share-social-label">X / Twitter</span>
                </button>
                <button class="compare-share-social-item" data-platform="telegram">
                    <div class="compare-share-social-icon tg">
                        <span class="material-symbols-outlined" style="font-size:22px">send</span>
                    </div>
                    <span class="compare-share-social-label">Telegram</span>
                </button>
                <button class="compare-share-social-item" data-platform="download">
                    <div class="compare-share-social-icon dl">
                        <span class="material-symbols-outlined" style="font-size:22px">download</span>
                    </div>
                    <span class="compare-share-social-label">${typeof t === 'function' ? t('download_image', {default: 'Tải ảnh'}) : 'Tải ảnh'}</span>
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    // Click backdrop to close
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeCompareShareSheet();
    });

    // Social button listeners
    overlay.querySelectorAll('.compare-share-social-item').forEach(btn => {
        btn.addEventListener('click', () => {
            handleCompareShare(btn.dataset.platform);
        });
    });
}

function closeCompareShareSheet() {
    const overlay = document.getElementById('compare-share-overlay');
    if (overlay) overlay.remove();
}

async function handleCompareShare(platform) {
    showToast(t('generating_share_image', window.state?.locale), 'info');

    try {
        const blob = await generateCompareCanvasBlob();
        if (!blob) {
            showToast(t('share_error', window.state?.locale), 'error');
            return;
        }

        if (platform === 'download') {
            // Download directly
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `fitly-compare-${Date.now()}.png`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(t('image_downloaded', window.state?.locale), 'success');
            closeCompareShareSheet();
            return;
        }

        // Try native share API first
        if (navigator.share && navigator.canShare) {
            const file = new File([blob], 'fitly-compare.png', { type: 'image/png' });
            const shareData = {
                title: typeof t === 'function' ? t('choose_which_outfit', {default: 'Chọn outfit nào? 🤔'}) : 'Chọn outfit nào? 🤔',
                text: typeof t === 'function' ? t('help_choose_outfit', {default: 'Giúp mình chọn outfit nào đẹp hơn nhé! A hay B? 👗✨ #Fitly #OutfitCompare'}) : 'Giúp mình chọn outfit nào đẹp hơn nhé! A hay B? 👗✨ #Fitly #OutfitCompare',
                files: [file]
            };

            if (navigator.canShare(shareData)) {
                await navigator.share(shareData);
                showToast(t('shared_successfully', window.state?.locale), 'success');
                closeCompareShareSheet();
                return;
            }
        }

        // Fallback: download + hint social platform
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `fitly-compare-${Date.now()}.png`;
        a.click();
        URL.revokeObjectURL(url);

        // Open social platform
        const shareText = encodeURIComponent(typeof t === 'function' ? t('help_choose_outfit_short', {default: 'Giúp mình chọn outfit nào đẹp hơn nhé! A hay B? 👗✨ #Fitly'}) : 'Giúp mình chọn outfit nào đẹp hơn nhé! A hay B? 👗✨ #Fitly');
        const socialUrls = {
            instagram: null, // IG doesn't have web share URL, just download
            twitter: `https://twitter.com/intent/tweet?text=${shareText}`,
            telegram: `https://t.me/share/url?url=${encodeURIComponent('https://fitly.app')}&text=${shareText}`
        };

        if (socialUrls[platform]) {
            window.open(socialUrls[platform], '_blank');
        }

        showToast(t('image_downloaded_share', window.state?.locale), 'success');
        closeCompareShareSheet();
    } catch (err) {
        console.error('[Compare] Share error:', err);
        showToast(t('share_error', window.state?.locale), 'error');
    }
}

// ==========================================
// CANVAS — Generate comparison image
// ==========================================

async function generateCompareCanvasBlob() {
    if (!compareSlotA?.imageUrl || !compareSlotB?.imageUrl) return null;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    // Canvas dimensions (landscape for social share)
    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;

    // Background
    ctx.fillStyle = '#FAF9F7';
    ctx.fillRect(0, 0, W, H);

    // Header bar
    ctx.fillStyle = '#5D4037';
    ctx.fillRect(0, 0, W, 70);
    ctx.font = 'bold 28px "Playfair Display", serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText('Chọn outfit nào? 🤔', W / 2, 46);

    // Load images
    const [imgA, imgB] = await Promise.all([
        loadCompareImageAsync(compareSlotA.imageUrl),
        loadCompareImageAsync(compareSlotB.imageUrl)
    ]);

    // Image area
    const imgY = 90;
    const imgH = H - 200;
    const halfW = (W - 30) / 2; // 10px padding each side, 10px gap
    const gap = 10;

    // Draw image A
    if (imgA) {
        drawFitImage(ctx, imgA, 10, imgY, halfW, imgH, 16);
    }

    // Draw image B
    if (imgB) {
        drawFitImage(ctx, imgB, halfW + gap + 10, imgY, halfW, imgH, 16);
    }

    // Labels A & B
    drawCircleLabel(ctx, 'A', 40, imgY + 30, '#8D6E63');
    drawCircleLabel(ctx, 'B', halfW + gap + 40, imgY + 30, '#5D4037');

    // VS badge in the middle
    ctx.fillStyle = '#5D4037';
    const vsX = W / 2;
    const vsY = imgY + imgH / 2;
    ctx.beginPath();
    ctx.arc(vsX, vsY, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VS', vsX, vsY);

    // Footer
    const footerY = H - 80;
    ctx.fillStyle = '#F0ECE6';
    ctx.fillRect(0, footerY, W, 80);
    ctx.font = 'bold 16px sans-serif';
    ctx.fillStyle = '#8D6E63';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Tạo bởi FITLY — Virtual Try-On  ✨  fitly.app', W / 2, footerY + 40);

    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

function loadCompareImageAsync(src) {
    return new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => {
            // Fallback: try without crossOrigin
            const img2 = new Image();
            img2.onload = () => resolve(img2);
            img2.onerror = () => resolve(null);
            img2.src = src;
        };
        img.src = src;
    });
}

function drawFitImage(ctx, img, x, y, maxW, maxH, radius) {
    // Calculate aspect-fit dimensions
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const drawX = x + (maxW - drawW) / 2;
    const drawY = y + (maxH - drawH) / 2;

    // Rounded rect clip
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(drawX + radius, drawY);
    ctx.lineTo(drawX + drawW - radius, drawY);
    ctx.quadraticCurveTo(drawX + drawW, drawY, drawX + drawW, drawY + radius);
    ctx.lineTo(drawX + drawW, drawY + drawH - radius);
    ctx.quadraticCurveTo(drawX + drawW, drawY + drawH, drawX + drawW - radius, drawY + drawH);
    ctx.lineTo(drawX + radius, drawY + drawH);
    ctx.quadraticCurveTo(drawX, drawY + drawH, drawX, drawY + drawH - radius);
    ctx.lineTo(drawX, drawY + radius);
    ctx.quadraticCurveTo(drawX, drawY, drawX + radius, drawY);
    ctx.clip();
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();

    // Border
    ctx.strokeStyle = '#E8E5E0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(drawX + radius, drawY);
    ctx.lineTo(drawX + drawW - radius, drawY);
    ctx.quadraticCurveTo(drawX + drawW, drawY, drawX + drawW, drawY + radius);
    ctx.lineTo(drawX + drawW, drawY + drawH - radius);
    ctx.quadraticCurveTo(drawX + drawW, drawY + drawH, drawX + drawW - radius, drawY + drawH);
    ctx.lineTo(drawX + radius, drawY + drawH);
    ctx.quadraticCurveTo(drawX, drawY + drawH, drawX, drawY + drawH - radius);
    ctx.lineTo(drawX, drawY + radius);
    ctx.quadraticCurveTo(drawX, drawY, drawX + radius, drawY);
    ctx.stroke();
}

function drawCircleLabel(ctx, text, cx, cy, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0.2)';
    ctx.shadowBlur = 6;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';

    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
}

// ==========================================
// EVENT BINDINGS
// ==========================================

function setupCompareEvents() {
    document.getElementById('close-compare-btn')?.addEventListener('click', closeCompareView);
    document.getElementById('compare-swap-btn')?.addEventListener('click', swapCompareSlots);
    document.getElementById('compare-share-btn')?.addEventListener('click', openCompareShareSheet);

    document.querySelectorAll('.compare-select-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            selectCompareWinner(btn.dataset.slot);
        });
    });

    // Remove slot buttons
    document.querySelectorAll('.compare-slot-remove-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            removeCompareSlot(btn.dataset.slot);
        });
    });

    // Click placeholder to set active pick slot
    document.getElementById('compare-placeholder-a')?.addEventListener('click', () => {
        activePickSlot = 'A';
        showToast(t('pick_outfit_for_slot', window.state?.locale), 'info');
    });
    document.getElementById('compare-placeholder-b')?.addEventListener('click', () => {
        activePickSlot = 'B';
        showToast(t('pick_outfit_for_slot', window.state?.locale), 'info');
    });

    // Setup carousel swipe
    setupCarouselSwipe();
}

// Init khi DOM ready
setupCompareEvents();

// ==========================================
// EXPOSE
// ==========================================
window.openCompareView = openCompareView;
window.closeCompareView = closeCompareView;
window.swapCompareSlots = swapCompareSlots;
window.selectCompareWinner = selectCompareWinner;
window.removeCompareSlot = removeCompareSlot;
window.openCompareShareSheet = openCompareShareSheet;
window.closeCompareShareSheet = closeCompareShareSheet;
