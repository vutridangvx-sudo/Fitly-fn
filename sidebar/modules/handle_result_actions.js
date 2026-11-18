/**
 * File: handle_result_actions.js
 * Purpose: Xử lý tất cả actions trên kết quả try-on (inline và popup)
 * Layer: Domain
 *
 * Input: state.results, state.currentResultId, DOM elements của inline result section
 * Output: Download/copy/save/share kết quả, quản lý popup windows, xóa kết quả
 *
 * Flow:
 * 1. addResult → lưu vào state + show inline
 * 2. handleResultDownload/Copy/Save/Share/Edit/ReportWrong → inline actions
 * 3. openResultPopup → tạo chrome popup window mới
 * 4. deleteResult / clearAllResults → xóa kết quả
 */

// ============================================================================
// REFUND TRACKING — Prevent duplicate refunds (security fix)
// ============================================================================
const _refundedResultIds = new Set();

/** Load refunded IDs from persistent storage (survives sidebar reload) */
async function _loadRefundedIds() {
    try {
        const store = await chrome.storage.local.get('fitly_refunded_result_ids');
        const ids = store.fitly_refunded_result_ids || [];
        ids.forEach(id => _refundedResultIds.add(String(id)));
    } catch (_) { /* non-critical */ }
}
_loadRefundedIds();

/** Persist a newly refunded result ID */
async function _markResultRefunded(resultId) {
    if (resultId == null) return;
    const key = String(resultId);
    _refundedResultIds.add(key);
    try {
        const store = await chrome.storage.local.get('fitly_refunded_result_ids');
        const ids = new Set(store.fitly_refunded_result_ids || []);
        ids.add(key);
        // Keep only last 500 to prevent unbounded growth
        const arr = [...ids].slice(-500);
        await chrome.storage.local.set({ fitly_refunded_result_ids: arr });
    } catch (_) { /* non-critical */ }
}

// ============================================================================
// OUTFIT NAMING — Generate descriptive names from item info
// ============================================================================

/**
 * Generate a human-friendly outfit name from clothing URL / source URL.
 * Falls back to 'Outfit #N' sequentially.
 */
let _outfitCounter = 0;
function generateOutfitName(clothingUrl, sourceUrl) {
    try {
        // Try to extract product name from sourceUrl (e-commerce page URL)
        const url = sourceUrl || clothingUrl;
        if (url && url.startsWith('http')) {
            const parsed = new URL(url);
            // Extract last meaningful path segment
            const segments = parsed.pathname.split('/').filter(Boolean);
            if (segments.length > 0) {
                let last = segments[segments.length - 1];
                // Remove file extension
                last = last.replace(/\.[^.]+$/, '');
                // Convert slug to readable name: "ao-thun-nam-cotton" → "Ao thun nam cotton"
                let readable = last
                    .replace(/[-_]+/g, ' ')
                    .replace(/\b\w/g, l => l.toUpperCase())
                    .trim();
                if (readable.length > 3 && readable.length < 60) {
                    return readable;
                }
            }
            // Fallback: use hostname
            const host = parsed.hostname.replace(/^www\./, '');
            return `Outfit từ ${host}`;
        }
    } catch (_) { /* ignore parse errors */ }

    // Final fallback: sequential counter
    _outfitCounter++;
    return `Outfit #${_outfitCounter}`;
}

/**
 * Rename an outfit (persist to cloud + local cache).
 */
async function renameOutfit(outfitId, newName) {
    if (!outfitId || !newName) return;
    try {
        const response = await chrome.runtime.sendMessage({
            type: 'RENAME_OUTFIT',
            data: { id: outfitId, name: newName }
        });
        if (response?.success) {
            if (typeof window.patchAllOutfitRecord === 'function') {
                window.patchAllOutfitRecord(outfitId, { name: newName });
            }
            showToast(t('rename_success', window.state?.locale) || 'Đã đổi tên thành công', 'success');
            return true;
        }
    } catch (err) {
        console.warn('[Fitly] Rename outfit failed:', err.message);
    }
    return false;
}
window.renameOutfit = renameOutfit;

function addResult(imageUrl, clothingUrl, modelUrl, sourceUrl = null, tryonHistoryId = null, historyMeta = {}) {
    // FIX: Deduplicate by result image URL before adding.
    // Normalizes: strips query params (CDN tokens, signed URLs) and compares origin+pathname.
    // Guards against the case where the AI/provider returns the same image URL as an existing
    // result (e.g., non-deterministic duplicate generation, or cache hit that bypassed dedup).
    if (imageUrl && imageUrl.startsWith('http')) {
        try {
            const normalizeResultUrl = (u) => {
                try { return new URL(u).origin + new URL(u).pathname; }
                catch { return u; }
            };
            const normalizedNew = normalizeResultUrl(imageUrl);
            const existingMatch = state.results.find(r =>
                r.imageUrl && normalizeResultUrl(r.imageUrl) === normalizedNew
            );
            if (existingMatch) {
                console.warn('[Fitly] addResult: duplicate result image URL detected — skipping card creation, reusing existing result.', normalizedNew);
                // Update the existing result's metadata (tryonHistoryId, gemsUsed if more recent)
                if (tryonHistoryId && !existingMatch.tryonHistoryId) {
                    existingMatch.tryonHistoryId = tryonHistoryId;
                    if (typeof saveResults === 'function') saveResults();
                }
                if (historyMeta?.gemsUsed !== undefined && historyMeta.gemsUsed !== null && existingMatch.gemsUsed === null) {
                    existingMatch.gemsUsed = historyMeta.gemsUsed;
                    if (typeof saveResults === 'function') saveResults();
                }
                // Show existing result instead (guards against missing DOM in tests)
                if (typeof showResultInline === 'function') {
                    try { showResultInline(existingMatch); } catch (_) { /* non-critical */ }
                }
                if (typeof showSuccessOverlay === 'function') {
                    try { showSuccessOverlay(true, typeof t === 'function' ? t('success') : 'Thành công'); } catch (_) { /* non-critical */ }
                }
                if (typeof updateGalleryUI === 'function') {
                    try { updateGalleryUI(); } catch (_) { /* non-critical */ }
                }
                return existingMatch;
            }
        } catch (err) {
            // Non-critical: proceed with addResult if normalization fails
            console.warn('[Fitly] addResult dedup check failed:', err.message);
        }
    }

    // Không lưu base64 data URL cho clothing/model để tránh vượt quota storage
    // Chỉ giữ remote URL (http/https) cho việc hiển thị before/after
    const safeClothingUrl = (clothingUrl && !clothingUrl.startsWith('data:')) ? clothingUrl : null;
    const safeModelUrl = (modelUrl && !modelUrl.startsWith('data:')) ? modelUrl : null;
    const trackedClothingUrls = Array.from(new Set(
        (state.selectedItems || [])
            .flatMap((item) => [
                item?.imageUrl,
                item?.originalUrl,
                item?.original_image_url,
            ])
            .concat([safeClothingUrl])
            .filter((url) => typeof url === 'string' && url && !url.startsWith('data:'))
    ));

    const result = {
        id: state.nextResultId++,
        name: null,
        imageUrl,
        clothingUrl: trackedClothingUrls[0] || safeClothingUrl,
        clothingUrls: trackedClothingUrls,
        modelUrl: historyMeta.modelUrl || safeModelUrl,
        sourceUrl: sourceUrl || state.clothingSourceUrl,
        timestamp: Date.now(),
        tryonHistoryId: tryonHistoryId || null,
        outfitId: null,
        gemsUsed: Number.isFinite(historyMeta.gemsUsed) ? historyMeta.gemsUsed : null,
        quality: historyMeta.quality || null,
        status: historyMeta.status || 'completed',
        createdAt: historyMeta.createdAt || new Date().toISOString(),
        completedAt: historyMeta.completedAt || new Date().toISOString(),
        // SECURITY: Record balance BEFORE this try-on's gem deduction
        // Used to cap refund — prevents refund from pushing balance above pre-tryon level
        gemsBeforeTryon: (state.gemsBalance || 0) + (window.GEM_COST_STANDARD || 5),
        clothingItems: (state.selectedItems || []).map(i => ({
            imageUrl: i.imageUrl,
            category: i.category,
            name: i.name,
            sourceUrl: i.sourceUrl || null,
            originalUrl: i.originalUrl || null,
            _originalUrl: i._originalUrl || null,
        }))
    };

    state.results.unshift(result);
    saveResults();
    state.resultImage = imageUrl;
    state.currentResultId = result.id;

    // FIX: Untombstone the result to prevent disappearance on reload
    // If the image was previously deleted but generated again (e.g. cache hit), 
    // we must remove it from the local tombstones so loadResults doesn't filter it out.
    try {
        chrome.storage.local.get(['fitly_deleted_outfit_ids', 'fitly_deleted_outfit_urls']).then(store => {
            let modified = false;
            let ids = new Set(store.fitly_deleted_outfit_ids || []);
            let urls = new Set(store.fitly_deleted_outfit_urls || []);

            if (tryonHistoryId && ids.has(String(tryonHistoryId))) {
                ids.delete(String(tryonHistoryId));
                modified = true;
            }

            const normalizeResultUrl = (u) => {
                try { return new URL(u).origin + new URL(u).pathname; }
                catch { return u; }
            };
            const normalizedImage = normalizeResultUrl(imageUrl);
            if (urls.has(normalizedImage)) {
                urls.delete(normalizedImage);
                modified = true;
            }

            if (modified) {
                chrome.storage.local.set({
                    fitly_deleted_outfit_ids: [...ids],
                    fitly_deleted_outfit_urls: [...urls]
                });
            }
        }).catch(() => { });
    } catch (_) { /* non-critical */ }

    showResultInline(result);
    showSuccessOverlay(true, t('success'));
    setTimeout(() => showSuccessOverlay(false), 2000);
    updateGalleryUI();

    // Auto-save outfit → persist vào local storage (và cloud nếu authenticated)
    // Fire-and-forget: không block UI
    chrome.runtime.sendMessage({
        type: 'SAVE_OUTFIT',
        data: {
            name: generateOutfitName(safeClothingUrl, sourceUrl),
            result_image_url: imageUrl,
            clothing_image_url: safeClothingUrl,
            model_image_url: safeModelUrl,
            tryon_history_id: tryonHistoryId || null,
        }
    }).then((response) => {
        if (response?.success && response.outfit?.id) {
            const savedResult = state.results.find(r => r.id === result.id);
            if (savedResult) {
                savedResult.outfitId = response.outfit.id;
                if (!savedResult.tryonHistoryId && response.outfit.tryon_history_id) {
                    savedResult.tryonHistoryId = response.outfit.tryon_history_id;
                }
                saveResults();
            }
        }
        renderCreatedOutfitsList();
    }).catch(err => {
        console.warn('[Fitly] Auto-save outfit failed:', err.message);
    });

    return result;
}

function getCompareImageAspectRatio(imageElement) {
    const width = Number(imageElement?.naturalWidth || 0);
    const height = Number(imageElement?.naturalHeight || 0);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return null;
    }

    // Slider renders two images side-by-side (each panel = 50% width), so the
    // container ratio must double the single-image ratio — otherwise each panel
    // is narrower than the image and `object-fit: contain` leaves vertical gaps.
    return Math.min(3, Math.max(0.35, (width * 2) / height));
}

function syncCompareFrameAspectRatio(imageElement) {
    const slider = document.querySelector('.image-comparison-slider');
    if (!slider) return;

    const ratio = getCompareImageAspectRatio(imageElement);
    if (!ratio) return;

    slider.style.setProperty('--compare-image-aspect-ratio', String(ratio));
}

function showResultInline(result) {
    if (!result || !result.imageUrl) return;
    const section = $('inline-result-section');
    const image = $('inline-result-image');
    const modelImage = $('inline-model-image');
    if (!section || !image) return;

    // Phục vụ cơ chế fallback (fixBrokenImage)
    image.dataset.id = result.id;
    image.onerror = function () {
        if (window.fixBrokenImage) fixBrokenImage(this);
    };

    // STEP 1: Hide alt text while image loads (prevent UUID leak)
    image.style.color = 'transparent';
    image.src = result.imageUrl;
    // Use short label for alt — avoid exposing raw UUID from outfit IDs
    const shortId = typeof result.id === 'string' && result.id.length > 10
        ? result.id.substring(0, 6)
        : result.id;
    image.alt = result.name || t('result_number', { index: shortId });
    image.onload = function () {
        this.style.color = '';
    };

    // Setup Before/After slider if model image is available
    if (modelImage) {
        modelImage.onload = function () {
            syncCompareFrameAspectRatio(this);
        };

        if (result.modelUrl && result.modelUrl !== '') {
            modelImage.src = result.modelUrl;
        } else if (state.modelImage && state.modelImage !== '') {
            modelImage.src = state.modelImage;
        }

        syncCompareFrameAspectRatio(modelImage);

        // Reset slider to 50%
        const slider = $('slider-range');
        const beforeWrapper = document.querySelector('.slider-image-before-wrapper');
        const handle = document.querySelector('.slider-handle');
        if (slider && beforeWrapper && handle) {
            slider.value = 50;
            const percentage = 50;
            beforeWrapper.style.width = `${percentage}%`;
            handle.style.left = `${percentage}%`;
        }
    }

    // Show satisfaction bar for new results (not when clicking old outfit cards)
    // SECURITY: Never show for already-refunded results
    const satisfactionBar = $('satisfaction-bar');
    if (satisfactionBar) {
        const isFresh = result.timestamp && (Date.now() - result.timestamp < 60000);
        const alreadyRefunded = _refundedResultIds.has(String(result.id));
        if (isFresh && !alreadyRefunded) {
            satisfactionBar.classList.remove('hidden');
            // Bind exact result ID → satisfaction bar uses THIS id for refund + delete
            satisfactionBar.dataset.resultId = result.id;
            // Reset button states
            const satisfiedBtn = $('result-satisfied-btn');
            const unsatisfiedBtn = $('result-unsatisfied-btn');
            if (satisfiedBtn) satisfiedBtn.disabled = false;
            if (unsatisfiedBtn) unsatisfiedBtn.disabled = false;
        } else {
            satisfactionBar.classList.add('hidden');
        }
    }

    section.classList.remove('hidden');
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });

}

function hideResultInline() {
    $('inline-result-section')?.classList.add('hidden');
}

function _resolveResultImageUrl(explicitImageUrl = null) {
    if (explicitImageUrl) return explicitImageUrl;
    return $('inline-result-image')?.src || null;
}

function _buildResultDownloadName(suggestedName = null) {
    const normalized = String(suggestedName || 'fitly-tryon')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${normalized || 'fitly-tryon'}-${Date.now()}.png`;
}

async function handleResultDownload(explicitImageUrl = null, suggestedName = null) {
    const imageUrl = _resolveResultImageUrl(explicitImageUrl);
    if (!imageUrl) { showToast(t('no_image_to_download'), 'error'); return; }
    try {
        const response = await fetch(imageUrl);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = _buildResultDownloadName(suggestedName);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast(t('image_downloaded'), 'success');
    } catch (error) {
        const link = document.createElement('a');
        link.href = imageUrl;
        link.download = _buildResultDownloadName(suggestedName);
        link.click();
    }
}

async function handleResultCopy() {
    const resultImage = $('inline-result-image');
    if (!resultImage?.src) { showToast(t('no_image_to_copy'), 'error'); return; }
    try {
        const response = await fetch(resultImage.src);
        const blob = await response.blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast(t('image_copied'), 'success');
    } catch (error) {
        try {
            await navigator.clipboard.writeText(resultImage.src);
            showToast(t('link_copied'), 'success');
        } catch (e) {
            showToast(t('cannot_copy'), 'error');
        }
    }
}

async function handleResultSave() {
    const resultImage = $('inline-result-image');
    if (!resultImage?.src) { showToast(t('no_image_to_save'), 'error'); return; }
    try {
        const response = await chrome.runtime.sendMessage({
            type: 'SAVE_TO_WARDROBE',
            data: { imageUrl: resultImage.src, type: 'tryon_result' }
        });
        showToast(response?.success ? t('saved_to_wardrobe') : (response?.error || t('save_error')), response?.success ? 'success' : 'error');
    } catch (error) {
        showToast(t('error_occurred'), 'error');
    }
}

async function handleResultShare(explicitImageUrl = null) {
    const imageUrl = _resolveResultImageUrl(explicitImageUrl);
    if (!imageUrl) { showToast(t('no_image_to_share', window.state?.locale), 'error'); return; }
    await shareResultImage(imageUrl);
}

async function handleUseResultAsModel() {
    const resultImage = $('inline-result-image');
    if (!resultImage?.src) { showToast(t('no_image'), 'error'); return; }
    try {
        showToast(t('saving_as_model'), 'info');
        await addUserModel(resultImage.src, 'tryon_result');
        state.modelImage = resultImage.src;
        updateUI();
        showToast(t('model_saved'), 'success');
        hideResultInline();
        elements.modelImageContainer?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
        showToast(t('error_occurred'), 'error');
    }
}

async function handleResultRegenerate() {
    const editBtn = $('result-regenerate-btn');
    const originalHtml = editBtn?.innerHTML;
    if (editBtn) {
        editBtn.innerHTML = '<span class="material-symbols-outlined spin">refresh</span> Đang xử lý...';
        editBtn.disabled = true;
    }

    // STEP 1: Restore state từ current result/outfit nếu chưa có
    // Khi user click outfit card → showResultInline() chỉ hiển thị ảnh mà KHÔNG set state
    const currentResult = state.results.find(r => r.id === state.currentResultId);

    if (!state.modelImage && currentResult?.modelUrl) {
        state.modelImage = currentResult.modelUrl;
    }

    if (!state.clothingImage && currentResult?.clothingUrl) {
        state.clothingImage = currentResult.clothingUrl;
    }

    // STEP 2: Đảm bảo selectedItems có data — processTryOn yêu cầu selectedItems.length > 0
    if (state.selectedItems.length === 0 && (state.clothingImage || currentResult?.clothingUrl)) {
        const clothingUrl = state.clothingImage || currentResult.clothingUrl;
        if (currentResult?.clothingItems && Array.isArray(currentResult.clothingItems) && currentResult.clothingItems.length > 0) {
            state.selectedItems = currentResult.clothingItems.map(i => ({
                id: `regenerate_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                imageUrl: i.imageUrl,
                category: i.category || 'top',
                name: i.name || 'Regenerated',
                sourceUrl: i.sourceUrl || null,
                originalUrl: i.originalUrl || null,
                _originalUrl: i._originalUrl || null,
            }));
        } else {
            state.selectedItems = [{
                id: `regenerate_${Date.now()}`,
                imageUrl: clothingUrl,
                category: 'top',
                name: 'Regenerated'
            }];
        }
        state.clothingImage = clothingUrl;
    }

    // STEP 3: Gem cost confirmation trước khi retry
    // [Domain:DuplicatePrevention] Regenerate là intentional retry → bypass _completedTryOnKeys
    // nhưng VẪN phải confirm gem cost để user biết sẽ tốn gems
    const gemCost = typeof GEM_COST_STANDARD !== 'undefined' ? GEM_COST_STANDARD : (window.GEM_COST_STANDARD || 5);
    if (state.gemsBalance < gemCost) {
        showToast(t('error_insufficient_gems') || 'Không đủ gems để thử lại', 'error');
        if (editBtn) {
            editBtn.innerHTML = '<span class="material-symbols-outlined">refresh</span> Thử lại (Regenerate)';
            editBtn.disabled = false;
        }
        return;
    }

    if (typeof window.showConfirmDialog === 'function') {
        const confirmed = await window.showConfirmDialog({
            type: 'tryon',
            title: t('regenerate_confirm_title') || 'Thử lại?',
            message: (t('regenerate_confirm_message') || 'AI sẽ tạo lại ảnh mới, mỗi lần thử tốn {cost} gems. Tiếp tục?')
                .replace('{cost}', gemCost),
            icon: '🔄',
            confirmText: t('regenerate_confirm_yes') || 'Thử lại',
            cancelText: t('cancel') || 'Huỷ',
        });
        if (!confirmed) {
            if (editBtn) {
                editBtn.innerHTML = '<span class="material-symbols-outlined">refresh</span> Thử lại (Regenerate)';
                editBtn.disabled = false;
            }
            return;
        }
    }

    // STEP 4: Kiểm tra + gọi processTryOn với flag bypass dedup
    if (state.modelImage && (state.selectedItems.length > 0 || state.clothingImage)) {
        hideResultInline();
        // [Domain:DuplicatePrevention] Flag cho processTryOn biết đây là regenerate request
        // → bypass _completedTryOnKeys (user chủ đích thử lại)
        state._isRegenerateRequest = true;
        try {
            await processTryOn();
        } finally {
            state._isRegenerateRequest = false;
            if (editBtn) {
                editBtn.innerHTML = '<span class="material-symbols-outlined">refresh</span> Thử lại (Regenerate)';
                editBtn.disabled = false;
            }
        }
    } else {
        showToast(t('missing_images', { default: 'Thiếu ảnh người mẫu hoặc quần áo để thử lại' }));
        if (editBtn) {
            editBtn.innerHTML = '<span class="material-symbols-outlined">refresh</span> Thử lại (Regenerate)';
            editBtn.disabled = false;
        }
    }
}

/**
 * handlePresetEdit — Gửi preset edit request trực tiếp (không cần text input)
 * Preset text đã hardcode an toàn trong HTML data-suggestion, không cần sanitize.
 *
 * @param {string} presetText - Nội dung chỉnh sửa từ preset button (đã hardcode)
 */
async function handlePresetEdit(presetText, editScope = 'auto') {
    const progressNote = $('edit-progress-note');
    const resultImage = $('inline-result-image');

    if (!presetText || !presetText.trim()) return;
    if (!resultImage?.src) { showToast(t('no_image_to_edit', window.state?.locale), 'error'); return; }

    // Kiểm tra gems
    if (state.gemsBalance < (window.GEM_COST_EDIT || 8)) {
        showToast(t('not_enough_gems', window.state?.locale), 'error');
        return;
    }

    const originalImageSrc = resultImage.src;

    // STEP 1: Progress timer
    let elapsed = 0;
    let timerInterval = null;
    const startTimer = () => {
        if (progressNote) progressNote.textContent = 'AI đang chỉnh sửa... 0s';
        timerInterval = setInterval(() => {
            elapsed++;
            if (progressNote) progressNote.textContent = `AI đang chỉnh sửa... ${elapsed}s`;
        }, 1000);
    };
    const stopTimer = () => {
        clearInterval(timerInterval);
        if (progressNote) progressNote.textContent = '';
    };

    // Disable all preset buttons during processing
    const allPresetBtns = document.querySelectorAll('.edit-suggestion-btn');
    allPresetBtns.forEach(b => b.disabled = true);

    try {
        startTimer();
        showToast(t('editing_image', window.state?.locale), 'info');

        const currentResult = state.results.find(r => r.id === state.currentResultId);
        const modelUrl = currentResult?.modelUrl || state.modelImage || null;

        const response = await chrome.runtime.sendMessage({
            type: 'EDIT_IMAGE',
            data: { imageUrl: resultImage.src, editRequest: presetText, modelUrl, editScope, headwearMode }
        });

        if (response?.success && response?.resultImage) {
            // Push ảnh cũ vào editHistory
            if (state.currentResultId) {
                const result = state.results.find(r => r.id === state.currentResultId);
                if (result) {
                    if (!result.editHistory) result.editHistory = [];
                    result.editHistory.push(originalImageSrc);
                    result.imageUrl = response.resultImage;
                    saveResults();
                    renderResultThumbnails();
                }
            }

            resultImage.src = response.resultImage;

            if (response.gemsRemaining !== undefined) {
                state.gemsBalance = response.gemsRemaining;
                updateUI();
            }

            showToast(t('edit_success', window.state?.locale), 'success');
        } else {
            showToast('❌ ' + (response?.error || t('edit_error')), 'error');
        }
    } catch (error) {
        showToast(t('edit_error', window.state?.locale), 'error');
    } finally {
        stopTimer();
        allPresetBtns.forEach(b => b.disabled = false);
    }
}


/**
 * handleSatisfied — User confirms result is good
 * Hides satisfaction bar, shows success toast
 */
function handleSatisfied() {
    const satisfactionBar = $('satisfaction-bar');
    if (satisfactionBar) satisfactionBar.classList.add('hidden');
    showToast(t('result_confirmed', window.state?.locale), 'success');
}

/**
 * _createCompositeImage — Ghép 3 ảnh (model | clothing | result) thành 1 ảnh ngang
 * Dùng offscreen Canvas API. Return base64 JPEG.
 *
 * @param {string} modelUrl    - URL ảnh toàn thân
 * @param {string} clothingUrl - URL ảnh quần áo
 * @param {string} resultUrl   - URL ảnh kết quả try-on
 * @returns {Promise<string|null>} base64 data URL hoặc null nếu fail
 */
async function _createCompositeImage(modelUrl, clothingUrl, resultUrl) {
    const TARGET_HEIGHT = 600; // px — mỗi ảnh resize về height này

    /** Load image từ URL, return Image element */
    function loadImg(url) {
        return new Promise((resolve) => {
            if (!url) { resolve(null); return; }
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        });
    }

    try {
        const [modelImg, clothingImg, resultImg] = await Promise.all([
            loadImg(modelUrl),
            loadImg(clothingUrl),
            loadImg(resultUrl),
        ]);

        // Collect loaded images — skip null entries
        const images = [modelImg, clothingImg, resultImg].filter(Boolean);
        if (images.length === 0) return null;

        // Calculate scaled widths maintaining aspect ratios
        const scaledImages = images.map(img => {
            const scale = TARGET_HEIGHT / img.naturalHeight;
            return {
                img,
                w: Math.round(img.naturalWidth * scale),
                h: TARGET_HEIGHT,
            };
        });

        // Add label padding
        const LABEL_HEIGHT = 28;
        const GAP = 4;
        const totalWidth = scaledImages.reduce((sum, s) => sum + s.w, 0) + GAP * (scaledImages.length - 1);
        const totalHeight = TARGET_HEIGHT + LABEL_HEIGHT;

        const canvas = document.createElement('canvas');
        canvas.width = totalWidth;
        canvas.height = totalHeight;
        const ctx = canvas.getContext('2d');

        // Background
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(0, 0, totalWidth, totalHeight);

        // Draw images side-by-side
        const labels = ['Model', 'Clothing', 'Result'];
        let x = 0;
        scaledImages.forEach((s, i) => {
            ctx.drawImage(s.img, x, 0, s.w, s.h);

            // Label below each image
            ctx.fillStyle = 'rgba(255,255,255,0.8)';
            ctx.font = 'bold 14px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(labels[i] || '', x + s.w / 2, TARGET_HEIGHT + 18);

            x += s.w + GAP;
        });

        return canvas.toDataURL('image/jpeg', 0.8);
    } catch (err) {
        console.warn('[Fitly] Composite image creation failed:', err.message);
        return null;
    }
}

/**
 * _submitRefundReport — Fire-and-forget: gửi refund report lên backend
 * Không block UI. Lỗi chỉ log warning.
 */
function _submitRefundReport(targetResult, effectiveRefundAmount) {
    const modelUrl = targetResult?.modelUrl || state.modelImage || null;
    const clothingUrl = targetResult?.clothingUrl || state.clothingImage || null;
    const resultUrl = targetResult?.imageUrl || null;
    const tryonHistoryId = targetResult?.tryonHistoryId || null;

    // Fire-and-forget: create composite → upload → save report
    _createCompositeImage(modelUrl, clothingUrl, resultUrl)
        .then(compositeBase64 => {
            return chrome.runtime.sendMessage({
                type: 'SUBMIT_REFUND_REPORT',
                data: {
                    tryonHistoryId,
                    modelImageUrl: modelUrl,
                    clothingImageUrl: clothingUrl,
                    resultImageUrl: resultUrl,
                    compositeImageBase64: compositeBase64,
                    reason: 'User reported wrong identity in try-on result',
                    refundAmount: effectiveRefundAmount,
                },
            });
        })
        .then(res => {
            if (res?.success) {
                console.log('[Fitly] Refund report submitted:', res.reportId);
            } else {
                console.warn('[Fitly] Refund report failed:', res?.error);
            }
        })
        .catch(err => {
            console.warn('[Fitly] Refund report submission error:', err.message);
        });
}

/**
 * handleUnsatisfied — User reports result is wrong
 * Refunds gems, submits refund report (with composite image), and hides satisfaction bar
 */
async function handleUnsatisfied() {
    const unsatisfiedBtn = $('result-unsatisfied-btn');
    const satisfiedBtn = $('result-satisfied-btn');
    const satisfactionBar = $('satisfaction-bar');
    if (unsatisfiedBtn?.disabled) return;

    // Capture the EXACT result ID that this satisfaction bar was bound to
    const refundResultId = satisfactionBar?.dataset.resultId;

    // SECURITY: Block duplicate refund for same result
    if (refundResultId != null && _refundedResultIds.has(String(refundResultId))) {
        showToast(t('already_refunded', window.state?.locale), 'info');
        if (satisfactionBar) satisfactionBar.classList.add('hidden');
        return;
    }

    const targetResult = refundResultId != null
        ? state.results.find(r => String(r.id) === String(refundResultId))
        : null;
    const gemsBeforeTryon = targetResult?.gemsBeforeTryon;
    const gemCost = window.GEM_COST_STANDARD || 10;
    let effectiveRefundAmount = gemCost;
    // Kết quả có tryon_history id → server quyết định số gem hoàn (đúng gems_used, 1 lần, trong 24h).
    // Cap phía client chỉ áp dụng cho guest/demo (số dư giả lập, không có history id).
    const isServerRefund = !!targetResult?.tryonHistoryId;

    if (!isServerRefund && gemsBeforeTryon != null) {
        // Cap: refund only up to the pre-tryon balance
        const maxRefund = Math.max(0, gemsBeforeTryon - state.gemsBalance);
        effectiveRefundAmount = Math.min(gemCost, maxRefund);
        if (effectiveRefundAmount <= 0) {
            // User already has MORE gems than before the try-on — no refund needed
            showToast(t('refund_not_needed', window.state?.locale), 'info');
            if (satisfactionBar) satisfactionBar.classList.add('hidden');
            // Still mark as refunded to prevent future attempts
            if (refundResultId != null) await _markResultRefunded(refundResultId);
            // Still submit report for tracking even if no refund needed
            if (targetResult) _submitRefundReport(targetResult, 0);
            // Reset tried-state để user có thể thử lại
            if (targetResult && typeof window.unmarkClothingAsTried === 'function') {
                window.unmarkClothingAsTried(targetResult);
            }
            updateUI();
            // Still delete the result
            if (refundResultId != null) {
                const targetId = isNaN(Number(refundResultId)) ? refundResultId : Number(refundResultId);
                deleteResult(targetId);
            }
            return;
        }
    }

    try {
        if (unsatisfiedBtn) unsatisfiedBtn.disabled = true;
        if (satisfiedBtn) satisfiedBtn.disabled = true;

        const response = await chrome.runtime.sendMessage({
            type: 'REFUND_GEMS',
            data: {
                reason: 'User reported wrong identity in try-on result',
                amount: effectiveRefundAmount,
                tryonId: targetResult?.tryonHistoryId || null,
                resultId: refundResultId || null,
                maxBalance: gemsBeforeTryon || null  // Backend double-checks cap
            }
        });

        if (response?.success) {
            // SECURITY: Mark as refunded BEFORE updating balance
            if (refundResultId != null) {
                await _markResultRefunded(refundResultId);
            }

            const refundedAmount = typeof response.refunded_amount === 'number'
                ? response.refunded_amount
                : effectiveRefundAmount;

            // Fire-and-forget: submit refund report with composite image
            // MUST capture targetResult data BEFORE deleteResult removes it
            if (targetResult) _submitRefundReport(targetResult, refundedAmount);

            if (typeof (response.newBalance ?? response.gems_remaining) === 'number') {
                state.gemsBalance = response.newBalance ?? response.gems_remaining;
            }

            // Reset tried-state cho combo này để user có thể thử lại từ đầu
            if (targetResult && typeof window.unmarkClothingAsTried === 'function') {
                window.unmarkClothingAsTried(targetResult);
            }

            updateUI();
            showToast(t('refund_success', window.state?.locale), 'success');

            // Delete ONLY the exact result that user clicked refund on
            if (refundResultId != null) {
                const targetId = isNaN(Number(refundResultId)) ? refundResultId : Number(refundResultId);
                deleteResult(targetId);
            }
        } else {
            // Server đã hoàn trước đó → đồng bộ trạng thái local để không hỏi lại
            if (response?.errorCode === 'REFUND_ALREADY_REFUNDED' && refundResultId != null) {
                await _markResultRefunded(refundResultId);
            }
            if (typeof response?.gems_remaining === 'number') {
                state.gemsBalance = response.gems_remaining;
                updateUI();
            }
            showToast(response?.error || t('error_occurred'), 'error');
        }
    } catch (error) {
        showToast(t('error_occurred', window.state?.locale), 'error');
    } finally {
        const satisfactionBar = $('satisfaction-bar');
        if (satisfactionBar) satisfactionBar.classList.add('hidden');
    }
}

async function deleteResult(id) {
    // Find result BEFORE removing — need imageUrl for tombstone
    const result = state.results.find(r => r.id === id);
    const imageUrl = result?.imageUrl;
    const tryonHistoryId = result?.tryonHistoryId || null;
    const outfitId = result?.outfitId || null;
    const normalizeUrl = (url) => {
        if (!url) return '';
        try { const p = new URL(url); return p.origin + p.pathname; }
        catch { return url; }
    };
    const normalizedUrl = imageUrl ? normalizeUrl(imageUrl) : null;

    closeResultPopup(id);

    // Hide inline result if currently showing this result
    if (state.currentResultId === id) {
        hideResultInline();
        state.currentResultId = null;
        state.resultImage = null;
    }

    // Remove from local state
    state.results = state.results.filter(r => r.id !== id);
    saveResults();

    // Persist tombstones (ID + URL) — prevent resurrection from tryon_history
    try {
        const store = await chrome.storage.local.get([
            'fitly_deleted_outfit_ids',
            'fitly_deleted_outfit_urls'
        ]);
        const ids = new Set(store.fitly_deleted_outfit_ids || []);
        ids.add(String(id));
        if (tryonHistoryId) ids.add(String(tryonHistoryId));
        if (outfitId) ids.add(String(outfitId));
        const urls = new Set(store.fitly_deleted_outfit_urls || []);
        if (normalizedUrl) urls.add(normalizedUrl);
        await chrome.storage.local.set({
            fitly_deleted_outfit_ids: [...ids].slice(-200),
            fitly_deleted_outfit_urls: [...urls].slice(-200)
        });
    } catch (_) { /* non-critical */ }


    // Fire-and-forget: soft-delete on server (if it exists there)
    chrome.runtime.sendMessage({
        type: 'DELETE_OUTFIT',
        data: {
            id: String(outfitId || tryonHistoryId || id),
            imageUrl,
            tryonHistoryId
        }
    }).catch(() => { });

    updateGalleryUI();
    if (window.renderCreatedOutfitsList) renderCreatedOutfitsList();
    showToast(t('result_deleted'), 'success');
}

async function clearAllResults() {
    // Use styled confirm dialog if available, fallback to native confirm
    const confirmed = typeof showConfirm === 'function'
        ? await showConfirm({
            icon: '🗑️',
            title: t('clear_all') || 'Xoá tất cả',
            message: t('clear_all_confirm') || 'Bạn có chắc muốn xoá tất cả kết quả? Hành động này không thể hoàn tác.',
            confirmText: t('delete') || 'Xóa',
            cancelText: t('close') || 'Hủy',
        })
        : confirm((t('clear_all') || 'Xoá tất cả') + '?');
    if (!confirmed) return;
    sendToActiveTab({ type: 'CLOSE_ALL_POPUPS' });
    state.activePopups = [];
    state.results = [];
    state.resultImage = null;
    updateGalleryUI();
    showToast(t('all_results_deleted'), 'success');
}

function openResultPopup(id) {
    const result = state.results.find(r => r.id === id);
    if (!result) return;
    const resultIndex = state.results.findIndex(r => r.id === id) + 1;
    const displayName = result.name || t('result_number', { index: resultIndex });

    if (state.popupWindows?.has(id)) {
        chrome.windows.update(state.popupWindows.get(id), { focused: true }).catch(() => {
            state.popupWindows.delete(id);
            openResultPopup(id);
        });
        return;
    }

    const popupUrl = chrome.runtime.getURL('popup/result-popup.html') +
        `?imageUrl=${encodeURIComponent(result.imageUrl || '')}` +
        `&name=${encodeURIComponent(displayName)}` +
        `&sourceUrl=${encodeURIComponent(result.sourceUrl || '')}` +
        `&modelUrl=${encodeURIComponent(result.modelUrl || '')}` +
        `&id=${encodeURIComponent(id)}`;

    chrome.windows.create({ url: popupUrl, type: 'popup', width: 420, height: 650, focused: true })
        .then(popupWindow => {
            if (!state.popupWindows) state.popupWindows = new Map();
            state.popupWindows.set(id, popupWindow.id);
            if (!state.activePopups.includes(id)) state.activePopups.push(id);
            renderResultThumbnails();
        }).catch(() => showToast(t('cannot_open_popup'), 'error'));
}

function openProductPage(url) {
    if (!url || !url.startsWith('http')) { showToast(t('no_product_link'), 'error'); return; }
    chrome.tabs.create({ url });
    showToast(t('opening_product'), 'success');
}

async function copyResultImage(imageUrl) {
    try {
        showToast(t('copying_image'), 'info');
        const response = await fetch(imageUrl);
        let blob = await response.blob();
        if (blob.type !== 'image/png') blob = await convertImageToPng(blob);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast(t('copied_to_clipboard'), 'success');
    } catch (error) {
        try {
            await navigator.clipboard.writeText(imageUrl);
            showToast(t('link_copied'), 'warning');
        } catch (e) {
            showToast(t('cannot_copy'), 'error');
        }
    }
}

function convertImageToPng(blob) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            canvas.getContext('2d').drawImage(img, 0, 0);
            canvas.toBlob((pngBlob) => {
                URL.revokeObjectURL(img.src);
                pngBlob ? resolve(pngBlob) : reject(new Error('Failed to convert to PNG'));
            }, 'image/png');
        };
        img.onerror = () => { URL.revokeObjectURL(img.src); reject(new Error('Failed to load image')); };
        img.src = URL.createObjectURL(blob);
    });
}

async function sendToActiveTab(message) {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id) await chrome.tabs.sendMessage(tab.id, message);
    } catch (error) {
        console.error('Failed to send to active tab:', error);
    }
}

function closeResultPopup(id) {
    if (state.popupWindows?.has(id)) {
        chrome.windows.remove(state.popupWindows.get(id)).catch(() => { });
        state.popupWindows.delete(id);
    }
    sendToActiveTab({ type: 'CLOSE_RESULT_POPUP', data: { id } }).catch(() => { });
    state.activePopups = state.activePopups.filter(pId => pId !== id);
    renderResultThumbnails();
}

// Listen for popup windows being closed by user
chrome.windows.onRemoved.addListener((windowId) => {
    if (!state.popupWindows) return;
    for (const [resultId, wId] of state.popupWindows.entries()) {
        if (wId === windowId) {
            state.popupWindows.delete(resultId);
            state.activePopups = state.activePopups.filter(pId => pId !== resultId);
            renderResultThumbnails();
            break;
        }
    }
});

async function downloadResultImage(imageUrl) {
    try {
        if (imageUrl.startsWith('data:')) {
            const link = document.createElement('a');
            link.href = imageUrl;
            link.download = `fitly-tryon-${Date.now()}.png`;
            link.click();
        } else {
            const response = await fetch(imageUrl);
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `fitly-tryon-${Date.now()}.png`;
            link.click();
            URL.revokeObjectURL(url);
        }
        showToast(t('downloading'), 'success');
    } catch (error) {
        showToast(t('cannot_download'), 'error');
    }
}

async function shareResultImage(imageUrl) {
    if (window.openShareModal) {
        openShareModal(imageUrl, 'Outfit Transfer Result');
    } else {
        // Fallback: copy link if modal module not loaded
        try {
            await navigator.clipboard.writeText(imageUrl);
            showToast(t('link_copied'), 'success');
        } catch {
            showToast(t('cannot_copy', window.state?.locale), 'error');
        }
    }
}

async function saveResultOutfit(result) {
    showLoading(true, t('processing'));
    try {
        const response = await chrome.runtime.sendMessage({
            type: 'SAVE_OUTFIT',
            data: {
                name: t('outfit_date_name', { date: new Date().toLocaleDateString() }),
                result_image_url: result.imageUrl,
                clothing_image_url: result.clothingUrl,
                model_image_url: result.modelUrl
            }
        });
        if (response.success) {
            showToast(t('outfit_saved'), 'success');
            renderCreatedOutfitsList();
        } else {
            showToast(t('outfit_save_error') + ': ' + (response.error || 'Unknown'), 'error');
        }
    } catch (error) {
        showToast(t('outfit_save_error'), 'error');
    } finally {
        showLoading(false);
    }
}

async function renameResult(id) {
    const result = state.results.find(r => r.id === id);
    if (!result) return;
    const resultIndex = state.results.findIndex(r => r.id === id) + 1;
    const currentName = result.name || t('result_number', { index: resultIndex });
    const newName = prompt(t('rename_prompt'), currentName);
    if (newName !== null) {
        const trimmedName = newName.trim();
        result.name = trimmedName || null;
        renderResultThumbnails();
        if (state.activePopups.includes(id)) {
            sendToActiveTab({ type: 'UPDATE_POPUP_NAME', data: { id, name: trimmedName || t('result_number', { index: resultIndex }) } });
        }
        showToast(trimmedName ? t('renamed_to', { name: trimmedName }) : t('name_cleared'), 'success');
    }
}

// Expose ra window
window.addResult = addResult;
window.showResultInline = showResultInline;
window.hideResultInline = hideResultInline;
window.handleResultDownload = handleResultDownload;
window.handleResultCopy = handleResultCopy;
window.handleResultSave = handleResultSave;
window.handleResultShare = handleResultShare;
window.handleUseResultAsModel = handleUseResultAsModel;
window.handlePresetEdit = handlePresetEdit;
window.handleSatisfied = handleSatisfied;
window.handleUnsatisfied = handleUnsatisfied;
window.deleteResult = deleteResult;
window.clearAllResults = clearAllResults;
window.openResultPopup = openResultPopup;
window.closeResultPopup = closeResultPopup;
window.openProductPage = openProductPage;
window.copyResultImage = copyResultImage;
window.sendToActiveTab = sendToActiveTab;
window.downloadResultImage = downloadResultImage;
window.shareResultImage = shareResultImage;
window.saveResultOutfit = saveResultOutfit;
window.renameResult = renameResult;

window.handleResultRegenerate = handleResultRegenerate;

// ============================================================================
// INLINE BEFORE/AFTER SLIDER — Event Binding
// ============================================================================

/**
 * initializeInlineSlider — Bind input event cho #slider-range
 * Layout: side-by-side split → beforeWrapper width% + afterWrapper flex:1
 * Khi kéo: beforeWrapper width thay đổi, afterWrapper tự co giãn
 */
function initializeInlineSlider() {
    const slider = document.getElementById('slider-range');
    const sliderContainer = document.querySelector('.image-comparison-slider');
    if (!slider || !sliderContainer) return;

    const updateSlider = (value) => {
        const beforeWrapper = document.querySelector('.slider-image-before-wrapper');
        const handle = document.querySelector('.slider-handle');
        if (beforeWrapper) beforeWrapper.style.width = `${value}%`;
        if (handle) handle.style.left = `${value}%`;
    };

    // Listen to range input event (works for both mouse drag and touch)
    slider.addEventListener('input', (e) => {
        updateSlider(parseInt(e.target.value, 10));
    });

    // Also handle change event as fallback
    slider.addEventListener('change', (e) => {
        updateSlider(parseInt(e.target.value, 10));
    });

    console.log('[Fitly] Inline before/after slider initialized (side-by-side split mode)');
}

// Expose for sidebar.js init — sidebar.js calls window.initializeCompareSlider()
window.initializeCompareSlider = initializeInlineSlider;
