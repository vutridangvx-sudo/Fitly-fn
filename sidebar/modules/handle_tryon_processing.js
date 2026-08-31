/**
 * File: handle_tryon_processing.js
 * Purpose: Xử lý luồng try-on - validate ảnh, gọi backend, cập nhật gems
 * Layer: Application
 *
 * Input: state.modelImage, state.selectedItems, state.gemsBalance
 * Output: Kết quả try-on thêm vào state.results, gems balance giảm
 *
 * Flow:
 * 1. processTryOn → validate inputs → gọi PROCESS_TRYON
 * 2. validateTryOnResult → check ảnh hợp lệ trước khi trừ gems
 * 3. validateImageUrl → load test image với timeout
 * 4. Nếu ảnh lỗi → refund gems tự động
 */

// ============================================================================
// DUPLICATE PREVENTION — In-memory request dedup (survives within sidebar session)
// ============================================================================

/**
 * [Domain:DuplicatePrevention] STEP 1 — In-memory Set of active try-on request keys.
 * Key format: normalized(modelUrl) + '|' + sorted(normalizedClothingUrls).join(',')
 * Prevents concurrent requests for the same combo (double-click, rapid retry).
 * Cleared when the request completes (success or failure).
 */
const _activeTryOnKeys = new Set();

/**
 * [Domain:DuplicatePrevention] STEP 2 — Completed try-on keys (session-scoped).
 * Keys that completed successfully. Blocks repeat requests until sidebar is reloaded.
 * This is the LAST LINE OF DEFENSE — if all other guards fail, this catches it.
 */
const _completedTryOnKeys = new Set();

/**
 * [Domain:DuplicatePrevention] STEP 2b — Per-combo regenerate count (session-scoped).
 * Tracks how many times user has regenerated each model+clothing combo.
 */
const _regenerateCountByKey = new Map();
const _COMPLETED_KEYS_SESSION_KEY = 'fitly_completed_tryon_keys';
const _REGENERATE_COUNTS_SESSION_KEY = 'fitly_regenerate_counts';
const _REGEN_WARN_THRESHOLD = 3;
const _REGEN_BLOCK_THRESHOLD = 6;

async function _hydrateSessionDedupState() {
    try {
        const data = await chrome.storage.session.get([
            _COMPLETED_KEYS_SESSION_KEY,
            _REGENERATE_COUNTS_SESSION_KEY,
        ]);
        if (Array.isArray(data[_COMPLETED_KEYS_SESSION_KEY])) {
            for (const key of data[_COMPLETED_KEYS_SESSION_KEY]) {
                _completedTryOnKeys.add(key);
            }
        }
        if (data[_REGENERATE_COUNTS_SESSION_KEY] && typeof data[_REGENERATE_COUNTS_SESSION_KEY] === 'object') {
            for (const [key, count] of Object.entries(data[_REGENERATE_COUNTS_SESSION_KEY])) {
                _regenerateCountByKey.set(key, count);
            }
        }
    } catch (_) { /* non-critical */ }
}

function _persistCompletedKeys() {
    try {
        chrome.storage.session.set({
            [_COMPLETED_KEYS_SESSION_KEY]: [..._completedTryOnKeys],
        }).catch(() => { });
    } catch (_) { }
}

function _persistRegenerateCounts() {
    try {
        chrome.storage.session.set({
            [_REGENERATE_COUNTS_SESSION_KEY]: Object.fromEntries(_regenerateCountByKey),
        }).catch(() => { });
    } catch (_) { }
}

_hydrateSessionDedupState();

/** Build a stable dedup key from model image + clothing selection */
function _buildTryOnDedupKey(modelImage, selectedItems) {
    const normalizeUrl = (url) => {
        if (!url) return '';
        if (url.startsWith('data:')) return url.substring(0, 200);
        try { return new URL(url).origin + new URL(url).pathname; }
        catch { return url; }
    };
    const modelKey = normalizeUrl(modelImage);
    const clothingKeys = (selectedItems || [])
        .flatMap(item => {
            if (typeof _collectResolvedTrackedClothingCandidates === 'function') {
                return Array.from(_collectResolvedTrackedClothingCandidates(item));
            }
            return [item?.imageUrl, item?.sourceUrl, item?.originalUrl].filter(Boolean);
        })
        .map(normalizeUrl)
        .filter(Boolean);
    // Use a Set to deduplicate, then sort for stable key
    const uniqueClothing = [...new Set(clothingKeys)].sort().join(',');
    return `${modelKey}|${uniqueClothing}`;
}

/**
 * Check if a URL belongs to our Supabase storage (already permanent & verified).
 * These URLs were uploaded by the background script and don't need client-side validation.
 */
function _isSupabaseStorageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    // Match patterns: *.supabase.co/storage/v1/object/public/tryon-results/
    // or custom domain pointing to Supabase storage
    return /supabase\.(co|in|com)\/storage\/v1\/object\/public\/tryon-results/i.test(url);
}

async function validateImageUrl(imageUrl, timeout = 10000) {
    if (!imageUrl || typeof imageUrl !== 'string') {
        return { valid: false, error: 'URL ảnh không hợp lệ', errorCode: 'INVALID_URL' };
    }

    if (!imageUrl.startsWith('http://') && !imageUrl.startsWith('https://') && !imageUrl.startsWith('data:')) {
        return { valid: false, error: 'URL ảnh phải bắt đầu bằng http://, https:// hoặc data:', errorCode: 'INVALID_PROTOCOL' };
    }

    // FAST PATH: Supabase storage URLs are already permanent — skip heavy validation
    if (_isSupabaseStorageUrl(imageUrl)) {
        console.log('[validateImageUrl] ✅ Supabase storage URL detected — skipping client-side validation');
        return { valid: true, skipped: true };
    }

    // METHOD 1: Try fetch() HEAD request first — more reliable in extension context
    // (avoids CSP/CORS issues that affect <img> elements)
    try {
        const controller = new AbortController();
        const fetchTimeout = setTimeout(() => controller.abort(), timeout);
        const response = await fetch(imageUrl, {
            method: 'HEAD',
            mode: 'no-cors', // Accept opaque response — we just need to know it's reachable
            signal: controller.signal,
        });
        clearTimeout(fetchTimeout);
        // For no-cors, response.type === 'opaque' and status === 0, but no error means URL is reachable
        if (response.ok || response.type === 'opaque') {
            return { valid: true, method: 'fetch-head' };
        }
    } catch (fetchErr) {
        // fetch failed — fall through to Image() method
        console.warn('[validateImageUrl] fetch HEAD failed:', fetchErr.message, '— trying Image() fallback');
    }

    // METHOD 2: Fallback to Image() element (original approach)
    return new Promise((resolve) => {
        const img = new Image();
        let resolved = false;

        const timeoutId = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                img.src = '';
                resolve({ valid: false, error: 'Timeout: Ảnh tải quá lâu (có thể do mạng chậm hoặc URL tạm đã hết hạn)', errorCode: 'TIMEOUT' });
            }
        }, timeout);

        img.onload = () => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeoutId);
                if (img.naturalWidth === 0 || img.naturalHeight === 0) {
                    resolve({ valid: false, error: 'Ảnh không có kích thước hợp lệ', errorCode: 'ZERO_DIMENSIONS' });
                } else {
                    resolve({ valid: true, width: img.naturalWidth, height: img.naturalHeight, method: 'img-element' });
                }
            }
        };

        img.onerror = () => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeoutId);
                // Extract domain for diagnostic
                let domain = '';
                try { domain = new URL(imageUrl).hostname; } catch (_) { }
                resolve({
                    valid: false,
                    error: `Không thể tải ảnh từ ${domain || 'server'} — URL có thể đã hết hạn hoặc bị chặn bởi extension CSP`,
                    errorCode: 'IMG_LOAD_FAILED',
                });
            }
        };

        // NOTE: KHÔNG set img.crossOrigin = 'anonymous' — sẽ break validation
        // nếu server không gửi CORS header đúng (vd: Replicate URLs)
        img.src = imageUrl;
    });
}

async function validateTryOnResult(resultImageUrl) {
    // FAST PATH: Supabase storage URLs are already verified by the upload step
    if (_isSupabaseStorageUrl(resultImageUrl)) {
        return { valid: true };
    }

    // STEP 1: Try validation lần đầu (20s timeout)
    let validation = await validateImageUrl(resultImageUrl, 20000);
    if (validation.valid) return { valid: true };

    // STEP 2: Retry lần 2 nếu timeout — Replicate CDN đôi khi chậm lần đầu
    console.warn('[validateTryOnResult] First attempt failed:', validation.error, '(code:', validation.errorCode, ') — retrying in 3s...');
    await new Promise(r => setTimeout(r, 3000)); // Wait 3s before retry
    validation = await validateImageUrl(resultImageUrl, 15000); // 15s timeout for retry
    if (validation.valid) return { valid: true };

    // Build diagnostic error message
    let domain = '';
    try { domain = new URL(resultImageUrl).hostname; } catch (_) { }
    const diagnosticHint = validation.errorCode === 'TIMEOUT'
        ? 'Nguyên nhân có thể: mạng chậm hoặc server AI đang quá tải.'
        : validation.errorCode === 'IMG_LOAD_FAILED'
            ? `Nguyên nhân có thể: URL tạm từ ${domain} đã hết hạn hoặc bị chặn.`
            : '';

    return {
        valid: false,
        error: `Ảnh kết quả không tải được. ${diagnosticHint} Gems sẽ được hoàn lại.`.trim(),
        errorCode: validation.errorCode || 'VALIDATION_FAILED',
    };
}

function pickMetadataValue(...values) {
    for (const value of values) {
        if (typeof value === 'string') {
            const normalized = value.replace(/\s+/g, ' ').trim();
            if (normalized) return normalized;
        }
    }
    return undefined;
}

function normalizeFitIntent(value) {
    const normalized = pickMetadataValue(value)?.toLowerCase();
    if (!normalized) return undefined;
    if (['fitted', 'slim', 'tailored', 'body-hugging'].includes(normalized)) return 'fitted';
    if (['regular', 'classic', 'standard'].includes(normalized)) return 'regular';
    if (['relaxed', 'loose', 'flowy', 'boxy'].includes(normalized)) return 'relaxed';
    if (['oversized', 'baggy', 'drop-shoulder'].includes(normalized)) return 'oversized';
    return undefined;
}

function inferReferenceSubCategory(item = {}) {
    const explicit = pickMetadataValue(
        item.subCategory,
        item.sub_category,
        item.analysis?.subCategory,
        item.analysis?.sub_category,
    );

    if (explicit) return explicit;
    const category = (item.category || '').toLowerCase();

    const fingerprint = [
        item.name,
        item.sourceUrl,
        item.imageUrl,
        item.originalUrl,
    ].filter(Boolean).join(' ').toLowerCase();

    const subtypeMatchers = [
        { subCategory: 'eyewear', pattern: /\b(glasses|glass|sunglass|eyewear|goggle|kinh)\b/ },
        { subCategory: 'watch', pattern: /\b(watch|dong ho)\b/ },
        { subCategory: 'hat', pattern: /\b(hat|cap|beanie|bucket hat|mu)\b/ },
        { subCategory: 'bag', pattern: /\b(bag|handbag|purse|tote|crossbody|backpack|clutch|tui)\b/ },
        { subCategory: 'belt', pattern: /\b(belt|that lung)\b/ },
        { subCategory: 'scarf', pattern: /\b(scarf|shawl|khan)\b/ },
        { subCategory: 'jewelry', pattern: /\b(jewelry|jewellery|necklace|bracelet|earring|ring|brooch|chain|vong|nhan|bong tai|day chuyen)\b/ },
    ];

    const matched = subtypeMatchers.find(entry => entry.pattern.test(fingerprint));

    if (category !== 'accessories') return undefined;
    return matched?.subCategory;
}

function isUnsupportedHeadRegionTryOnItem(item = {}) {
    const category = pickMetadataValue(item.category)?.toLowerCase();
    const subCategory = pickMetadataValue(
        item.subCategory,
        item.sub_category,
        item.analysis?.subCategory,
        item.analysis?.sub_category,
    )?.toLowerCase();
    const fingerprint = [
        category,
        subCategory,
        item.name,
        item.sourceUrl,
        item.imageUrl,
        item.originalUrl,
    ].filter(Boolean).join(' ').toLowerCase();

    if (category === 'hairstyle' || category === 'headwear' || category === 'hair') return true;
    if (subCategory && /^(hairstyle|hair|headwear|hat|cap|beanie|helmet|hood|headscarf|turban)$/.test(subCategory)) return true;

    return /\b(hairstyle|haircut|hair style|headwear|hat|cap|beanie|helmet|hood|headscarf|turban|bucket hat)\b/.test(fingerprint);
}

function buildTryOnPayloadItem(item, idx, tryOnMode, imagePayload) {
    const analysis = item?.analysis || {};
    const isOutfitCategory = item?.category === 'outfit';
    const finalTransferMode = isOutfitCategory
        ? 'full_outfit'
        : (tryOnMode === 'copy_outfit'
            ? (idx === 0 ? 'full_outfit' : 'single_item')
            : 'single_item');
    const normalizedCategory = isOutfitCategory
        ? 'outfit'
        : (item?.category || 'top');

    const subCategory = inferReferenceSubCategory(item);

    const payload = {
        category: normalizedCategory,
        name: item.name || 'Item',
        image: imagePayload,
        image_type: item.imageType || item.image_type || 'unknown',
        is_primary: item.isPrimary ?? item.is_primary ?? (idx === 0),
        sub_category: subCategory,
        color: pickMetadataValue(item.color, analysis.color),
        material: pickMetadataValue(item.material, analysis.material),
        pattern: pickMetadataValue(item.pattern, analysis.pattern),
        fit_intent: normalizeFitIntent(item.fitIntent || item.fit_intent || analysis.fitIntent || analysis.fit_intent),
        silhouette_notes: pickMetadataValue(
            item.silhouetteNotes,
            item.silhouette_notes,
            analysis.silhouetteNotes,
            analysis.silhouette_notes,
        ),
        transfer_mode: finalTransferMode
    };

    return payload;
}

/**
 * Resolve try-on mode for current selection.
 * - style_items: safe default for normal single-garment try-ons so the AI
 *   replaces only the requested item instead of copying the whole model look.
 * - copy_outfit: opt-in only when the selected reference is explicitly marked
 *   as a full outfit transfer.
 * - Multi-item selections always stay in style_items so stale full_outfit
 *   flags from a previous run cannot drop shoes or secondary garments.
 */
function resolveTryOnModeForSelection(items) {
    if (!Array.isArray(items) || items.length === 0) {
        return 'style_items';
    }

    if (items.length > 1) {
        return 'style_items';
    }

    const singleItem = items[0] || {};
    // Category 'outfit' = ảnh toàn thân người mẫu → luôn dùng copy_outfit
    // để chuyển TOÀN BỘ trang phục (bao gồm mũ/headwear) sang model của user
    if (singleItem.category === 'outfit') {
        return 'copy_outfit';
    }
    const transferMode = singleItem.transferMode || singleItem.transfer_mode || 'single_item';
    return transferMode === 'full_outfit' ? 'copy_outfit' : 'style_items';
}

const BACKEND_REFUNDED_TRYON_ERROR_CODES = new Set([
    'ERROR_IMAGE',
    'BODY_SILHOUETTE_DRIFT',
    'GARMENT_COLOR_MISMATCH',
    'AI_PROCESSING_FAILED',
]);

function buildBackendGuardDiagnostic(response = {}) {
    const diagnosticMsg = [];
    if (response.errorCode) diagnosticMsg.push(`Code: ${response.errorCode}`);
    if (response.detail) diagnosticMsg.push(`Detail: ${response.detail}`);
    if (response.signal) diagnosticMsg.push(`Signal: ${response.signal}`);
    if (response.guard_results) diagnosticMsg.push(`Guard: ${JSON.stringify(response.guard_results)}`);
    if (response.guard_debug) diagnosticMsg.push(`Guard debug: ${JSON.stringify(response.guard_debug)}`);
    if (Array.isArray(response.warning_codes) && response.warning_codes.length > 0) {
        diagnosticMsg.push(`Warnings: ${response.warning_codes.join(', ')}`);
    }
    if (response.provider_debug) diagnosticMsg.push(`Debug: ${JSON.stringify(response.provider_debug)}`);
    return diagnosticMsg.length > 0 ? diagnosticMsg.join(' | ') : undefined;
}

async function _fetchFreshGemsBalance() {
    try {
        const balanceResult = await chrome.runtime.sendMessage({ type: 'GET_GEMS_BALANCE' }).catch(() => null);
        if (balanceResult?.success && typeof balanceResult.balance === 'number') {
            state.gemsBalance = balanceResult.balance;
            updateUI();
        }
    } catch (_) { /* best-effort */ }
}

async function cancelActiveTryOn() {
    if (!state.tryonProcessing || !state.activeTryOnRequestId) {
        return;
    }

    if (state.isCancellingTryOn) {
        return;
    }

    state.isCancellingTryOn = true;
    if (elements.loadingText) {
        elements.loadingText.textContent = 'Đang dừng thử đồ...';
    }
    const loadingStageNote = document.getElementById('loading-stage-note');
    if (loadingStageNote) {
        loadingStageNote.textContent = 'Fitly đang gửi yêu cầu dừng và hoàn lại token nếu job đã bắt đầu.';
    }
    if (window.refreshLoadingCancelButton) {
        window.refreshLoadingCancelButton();
    }

    // FIX: Persist cancel context to chrome.storage.session so it's recoverable if SW dies.
    // Sidebar can be reloaded or SW restarted while cancel is in flight.
    const cancelContext = {
        tryonId: state.activeTryOnRequestId,
        gemsPaid: GEM_COST_STANDARD,
        canceledAt: Date.now(),
    };
    chrome.storage.session.set({ fitly_pending_cancel: cancelContext }).catch(() => { });

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'CANCEL_TRYON',
            data: {
                tryon_id: state.activeTryOnRequestId,
            }
        });

        // FIX: If SW died mid-cancel, response is null/undefined. The server-side cancel
        // may have already processed and refunded gems. Always fetch fresh balance to be safe.
        if (!response || response === undefined || response === null) {
            console.warn('[DEBUG-TRYON] Cancel returned null — SW may have died, fetching fresh gems balance');
            await _fetchFreshGemsBalance();
            showToast(t('tryon_cancelled_gems_refunded', window.state?.locale), 'info');
            return;
        }

        if (response?.success && response.gems_remaining !== undefined) {
            state.gemsBalance = response.gems_remaining;
            updateUI();
        }

        if (response?.success && response.alreadyFinished) {
            showToast(response.message || t('tryon_already_done', window.state?.locale), 'info');
            return;
        }

        if (!response?.success) {
            // FIX: On explicit failure, still fetch fresh balance — server may have refunded anyway.
            await _fetchFreshGemsBalance();
            showToast(response?.error || t('tryon_cannot_stop', window.state?.locale), 'error');
            return;
        }
    } catch (error) {
        // Network-level error (SW fully dead) — server-side cancel may still have succeeded.
        console.error('[DEBUG-TRYON] Cancel request threw:', error);
        await _fetchFreshGemsBalance();
        showToast(t('tryon_cancelled_gems_refunded', window.state?.locale), 'info');
    } finally {
        state.isCancellingTryOn = false;
        chrome.storage.session.remove('fitly_pending_cancel').catch(() => { });
        if (window.refreshLoadingCancelButton) {
            window.refreshLoadingCancelButton();
        }
    }
}

async function processTryOn(event) {
    console.log('[DEBUG-TRYON] ========== BẮT ĐẦU PROCESS TRY-ON ==========');
    console.log('[DEBUG-TRYON] Timestamp:', new Date().toISOString());
    console.log('[DEBUG-TRYON] state.modelImage:', state.modelImage ? `exists (${state.modelImage.substring(0, 50)}...)` : 'NULL');
    console.log('[DEBUG-TRYON] state.selectedItems:', state.selectedItems.length, 'items');
    console.log('[DEBUG-TRYON] state.gemsBalance:', state.gemsBalance);
    console.log('[DEBUG-TRYON] state.authenticated:', state.authenticated);

    // ── GUARD 0: Re-entry guard — block if another try-on is already in flight ──
    // [Domain:DuplicatePrevention] STEP 3 — Prevents double-click and concurrent requests.
    if (state.tryonProcessing) {
        console.warn('[DEBUG-TRYON] ⛔ BLOCKED: tryonProcessing is already true — another try-on is in flight.');
        showToast('Đang xử lý thử đồ, vui lòng đợi...', 'warning');
        return;
    }

    // FIX #6: Redirect to model upload instead of dead-end toast
    if (!state.modelImage) {
        showToast(t('upload_model_first') || 'Vui lòng tải lên ảnh mẫu trước khi thử đồ', 'warning');

        // Sidebar is single-page — scroll the model section into view
        const modelSection = document.querySelector('.model-redesign-section')
            || document.getElementById('model-image-container');
        if (modelSection && typeof modelSection.scrollIntoView === 'function') {
            modelSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
    }
    if (state.selectedItems.length === 0) {
        showToast(t('select_model_and_item'), 'error');
        return;
    }

    const selectedTryOnItems = state.selectedItems.filter(item => !isUnsupportedHeadRegionTryOnItem(item));
    const skippedHeadRegionItems = state.selectedItems.length - selectedTryOnItems.length;
    if (selectedTryOnItems.length === 0) {
        showToast(
            t('tryon_head_region_disabled', { default: 'Thử mũ/kiểu tóc đang tạm tắt để giữ khuôn mặt, mắt và tóc gốc ổn định.' }),
            'warning'
        );
        return;
    }
    if (skippedHeadRegionItems > 0) {
        showToast(
            t('tryon_head_region_skipped', { default: 'Đã bỏ qua mũ/kiểu tóc trong lần thử này để bảo toàn khuôn mặt và mắt.' }),
            'info'
        );
    }

    // GUARD: Kiểm tra tất cả items phải có imageUrl hợp lệ
    // Tránh try-on với ảnh lỗi (blank) → AI bịa kết quả ngẫu nhiên
    const invalidItems = selectedTryOnItems.filter(item => {
        const url = item?.imageUrl;
        return !url || typeof url !== 'string' || url.trim() === '';
    });
    if (invalidItems.length > 0) {
        const badNames = invalidItems.map(i => i?.name || i?.category || 'Unknown').join(', ');
        console.warn('[DEBUG-TRYON] ⛔ BLOCKED: items with missing imageUrl:', badNames);
        showToast(
            t('tryon_item_image_missing', { default: `Ảnh cho món đồ "${badNames}" chưa tải được. Hãy xoá và chọn lại bằng chụp vùng.` }),
            'error'
        );
        return;
    }


    const TRYON_MAX_ITEMS = typeof MAX_SELECTED_ITEMS !== 'undefined' ? MAX_SELECTED_ITEMS : 6;
    if (selectedTryOnItems.length > TRYON_MAX_ITEMS) {
        let msg = t('tryon_max_items', window.state?.locale) || `Mỗi lần thử đồ hiện hỗ trợ tối đa ${TRYON_MAX_ITEMS} món. Hãy bỏ bớt một món rồi thử lại.`;
        showToast(msg.replace('{count}', TRYON_MAX_ITEMS), 'warning');
        return;
    }

    if (state.gemsBalance < GEM_COST_STANDARD) {
        showToast(t('error_insufficient_gems'), 'error');
        chrome.tabs.create({ url: (typeof WEB_APP_BASE_URL !== 'undefined' ? WEB_APP_BASE_URL : '') + '/profile' });
        return;
    }

    // ── GUARD 0.5: Await triedTryOnContexts hydration ──
    // [Domain:DuplicatePrevention] STEP 3.5 — Wait for chrome.storage to load tried contexts.
    // Without this, on sidebar reload the guard checks against an empty array and passes.
    // Timeout: 2s max to avoid blocking UX if storage is slow/broken.
    if (window._triedContextsReadyPromise) {
        try {
            await Promise.race([
                window._triedContextsReadyPromise,
                new Promise((resolve) => setTimeout(resolve, 2000)),
            ]);
        } catch (_) { /* non-critical — proceed with best-effort guard */ }
    }

    // ── GUARD 1: In-memory dedup key — block if same combo is active or already completed ──
    // [Domain:DuplicatePrevention] STEP 4 — Hash-based dedup for model+clothing combo.
    const dedupKey = _buildTryOnDedupKey(state.modelImage, selectedTryOnItems);
    if (_activeTryOnKeys.has(dedupKey)) {
        console.warn('[DEBUG-TRYON] ⛔ BLOCKED: identical try-on request already in flight.', dedupKey.substring(0, 80));
        showToast('Yêu cầu thử đồ này đang được xử lý, vui lòng đợi...', 'warning');
        return;
    }
    if (!state.mixMatchMode && _completedTryOnKeys.has(dedupKey)) {
        if (state._isRegenerateRequest) {
            const regenCount = _regenerateCountByKey.get(dedupKey) || 0;
            if (regenCount >= _REGEN_BLOCK_THRESHOLD) {
                console.warn('[DEBUG-TRYON] ⛔ BLOCKED: regenerate limit reached for combo.', dedupKey.substring(0, 80));
                showToast(t('regenerate_limit_reached') || 'Bạn đã thử lại bộ đồ này quá nhiều lần. Hãy thử ảnh khác.', 'error');
                return;
            }
            if (regenCount >= _REGEN_WARN_THRESHOLD && typeof window.showConfirmDialog === 'function') {
                const proceed = await window.showConfirmDialog({
                    type: 'warning',
                    title: t('regenerate_many_title') || 'Nhiều lần thử lại',
                    message: (t('regenerate_many_message') || 'Bạn đã thử lại bộ đồ này {count} lần. Mỗi lần tốn gems. Hãy cân nhắc dùng ảnh khác.\n\nVẫn tiếp tục?')
                        .replace('{count}', regenCount),
                    icon: '🔄',
                    confirmText: t('continue') || 'Tiếp tục',
                    cancelText: t('cancel') || 'Huỷ',
                });
                if (!proceed) return;
            }
        } else {
            console.warn('[DEBUG-TRYON] ⛔ BLOCKED: identical try-on already completed in this session.', dedupKey.substring(0, 80));
            showToast('Bộ đồ này đã được thử rồi. Hãy đổi ảnh mẫu hoặc chọn món đồ khác.', 'warning');
            return;
        }
    }

    const duplicateTryOnInfo = typeof window.getDuplicateTryOnSelectionInfo === 'function'
        ? window.getDuplicateTryOnSelectionInfo(selectedTryOnItems, { modelImage: state.modelImage || null })
        : null;

    if (duplicateTryOnInfo?.isDuplicate && !state.mixMatchMode) {
        if (!window._pendingDuplicateRetry) {
            window._pendingDuplicateRetry = true;
            if (typeof window.updateUI === 'function') window.updateUI();

            const itemLabel = selectedTryOnItems.length === 1
                ? (selectedTryOnItems[0]?.name || getCategoryLabel(selectedTryOnItems[0]?.category) || 'Món đồ này')
                : `${selectedTryOnItems.length} món đồ`;

            if (duplicateTryOnInfo.existingResult && typeof window.showResultInline === 'function') {
                const confirmed = await window.showConfirmDialog({
                    type: 'tryon',
                    title: 'Đã có kết quả!',
                    message: `Bạn đã thử ${itemLabel} với ảnh mẫu này rồi. Xem lại kết quả đã lưu hoặc nhấn "Vẫn thử lại" để tạo lại.`,
                    icon: '👀',
                    confirmText: 'Xem lại',
                    cancelText: 'Đóng'
                });

                if (confirmed) {
                    window._pendingDuplicateRetry = false;
                    if (typeof window.updateUI === 'function') window.updateUI();

                    showResultInline(duplicateTryOnInfo.existingResult);
                    state.currentResultId = duplicateTryOnInfo.existingResult.id;
                    state.resultImage = duplicateTryOnInfo.existingResult.imageUrl || null;
                    if (typeof window.updateGalleryUI === 'function') {
                        updateGalleryUI();
                    }
                }
            } else {
                showToast(`Bạn đã thử ${itemLabel} với ảnh mẫu này rồi. Nhấn lại để tiếp tục.`, 'warning');
            }
            return;
        } else {
            // Second click: Proceed with retry
            window._pendingDuplicateRetry = false;
            if (typeof window.updateUI === 'function') window.updateUI();
        }
    } else {
        window._pendingDuplicateRetry = false;
    }

    if (
        typeof window.shouldWarnBeforeRetryTryOn === 'function'
        && window.shouldWarnBeforeRetryTryOn(selectedTryOnItems, { modelImage: state.modelImage || null })
    ) {
        // We only warn if it's not a hard duplicate but still suspicious. Allow it though.
        const itemLabel = selectedTryOnItems.length === 1
            ? (selectedTryOnItems[0]?.name || getCategoryLabel(selectedTryOnItems[0]?.category) || 'Món đồ này')
            : `${selectedTryOnItems.length} món đồ`;
        showToast(`Bạn đã thử ${itemLabel} với ảnh mẫu này rồi.`, 'warning');
    }

    const useMock = event?.shiftKey;

    // ── GUARD 2: Model image quality — catch obviously bad images before spending gems ──
    // [Domain:ModelValidation] Basic client-side checks for model image quality.
    // Full body photos should be portrait or square, minimum 200px tall.
    if (state.modelImage && typeof loadImageForValidation === 'function') {
        try {
            const modelImgInfo = await loadImageForValidation(state.modelImage);
            if (modelImgInfo) {
                const { width: mw, height: mh } = modelImgInfo;
                const modelWarnings = [];

                // Check 1: Too small — likely thumbnail or icon
                if (mw < 200 || mh < 200) {
                    modelWarnings.push(t('model_quality.too_small') || `⚠️ Ảnh mẫu quá nhỏ (${mw}×${mh}px) — kết quả sẽ kém chất lượng`);
                }

                // Check 2: Extreme landscape — unlikely to be a body photo
                const modelRatio = mw / mh;
                if (modelRatio > 2.5) {
                    modelWarnings.push(t('model_quality.landscape') || '⚠️ Ảnh mẫu nằm ngang — hãy dùng ảnh đứng (chụp toàn thân)');
                }

                // Check 3: Extremely tiny — probably icon/avatar
                if (mw < 100 && mh < 100) {
                    showToast(t('model_quality.icon') || 'Ảnh mẫu quá nhỏ (icon/avatar). Hãy dùng ảnh toàn thân rõ nét.', 'error');
                    return;
                }

                // Check 4: Canvas-based analysis (blur, multi-person, body detection, compression, watermark)
                if (typeof analyzeImageSharpness === 'function') {
                    let modelAnalysis = null;
                    try {
                        modelAnalysis = analyzeImageSharpness(modelImgInfo.img, mw, mh);
                    } catch (canvasErr) {
                        if (window.fetchImageViaBackground && state.modelImage.startsWith('http')) {
                            try {
                                const dataUrl = await fetchImageViaBackground(state.modelImage);
                                if (dataUrl) {
                                    const bgImg = await loadImageForValidation(dataUrl);
                                    if (bgImg) {
                                        modelAnalysis = analyzeImageSharpness(bgImg.img, bgImg.width, bgImg.height);
                                    }
                                }
                            } catch (_) { /* skip analysis */ }
                        }
                    }

                    if (modelAnalysis) {
                        if (modelAnalysis.isBlurry) {
                            modelWarnings.push(t('model_quality.blurry') || '⚠️ Ảnh mẫu bị mờ — kết quả thử đồ có thể kém');
                        }
                        if (modelAnalysis.multiplePeople) {
                            modelWarnings.push(t('model_quality.multiple_people') || '⚠️ Phát hiện nhiều người trong ảnh — AI có thể nhầm lẫn. Hãy dùng ảnh 1 người');
                        }
                        if (!modelAnalysis.onModel && modelAnalysis.skinRegions === 0 && mw >= 200 && mh >= 200) {
                            modelWarnings.push(t('model_quality.no_body') || '⚠️ Không phát hiện người trong ảnh — hãy dùng ảnh chụp cơ thể');
                        }
                        if (modelAnalysis.onModel && modelAnalysis.skinRegions === 1 && mh < 600 && mw < 500 && mh / mw > 1.2) {
                            modelWarnings.push(t('model_quality.face_only') || '💡 Ảnh có vẻ chỉ chụp khuôn mặt — ảnh toàn thân cho kết quả tốt hơn');
                        }
                        if (modelAnalysis.variance < 50 && modelAnalysis.colorStdDev < 20 && mw >= 300 && mh >= 300) {
                            modelWarnings.push(t('model_quality.compressed') || '⚠️ Ảnh bị nén nhiều — hãy dùng ảnh gốc để có kết quả tốt hơn');
                        }
                        if (modelAnalysis.hasTextOverlay) {
                            modelWarnings.push(t('model_quality.text_overlay') || '⚠️ Ảnh có chữ/watermark — có thể ảnh hưởng chất lượng thử đồ');
                        }
                    }
                }

                if (modelWarnings.length > 0 && typeof window.showConfirmDialog === 'function') {
                    const proceed = await window.showConfirmDialog({
                        type: 'warning',
                        title: t('model_quality.title') || 'Ảnh mẫu có vấn đề',
                        message: modelWarnings.join('\n') + '\n\n' + (t('model_quality.continue_question') || 'Vẫn tiếp tục thử đồ?'),
                        icon: '📸',
                        confirmText: t('continue') || 'Tiếp tục',
                        cancelText: t('cancel') || 'Huỷ',
                    });
                    if (!proceed) return;
                }
            }
        } catch (modelValidErr) {
            // Non-blocking — skip validation if error (CORS, etc.)
            console.warn('[DEBUG-TRYON] Model image validation skipped:', modelValidErr.message);
        }
    }

    // Unified confirmation: gem cost + quality warnings + transfer mode — 1 dialog duy nhất
    if (window.deepValidateBeforeTryOn) {
        const qualityCheck = await deepValidateBeforeTryOn(selectedTryOnItems, {
            gemCost: GEM_COST_STANDARD,
            currentBalance: state.gemsBalance,
        });
        if (!qualityCheck.proceed) return;
    }

    const tryonRequestId = globalThis.crypto?.randomUUID?.() || `tryon-${Date.now()}`;
    state.activeTryOnRequestId = tryonRequestId;
    state.canCancelTryOn = true;
    state.isCancellingTryOn = false;
    showLoading(true, useMock ? t('running_simulation') : t('processing'));
    setLoadingStage('preparing');
    if (window.refreshLoadingCancelButton) {
        window.refreshLoadingCancelButton();
    }

    state.tryonProcessing = true;
    // [Domain:DuplicatePrevention] STEP 5 — Lock the dedup key BEFORE sending to backend.
    _activeTryOnKeys.add(dedupKey);

    const tryOnMode = resolveTryOnModeForSelection(selectedTryOnItems);
    console.log('[DEBUG-TRYON] mode:', tryOnMode);
    console.log('[DEBUG-TRYON] Confirmed by user, starting processing...');
    let progressInterval = null;
    let isTryOnSuccess = false;
    try {
        const clothingImagesPayload = await Promise.all(selectedTryOnItems.map(async (item, idx) => {
            let imagePayload = item.imageUrl;

            // Convert local assets to base64
            if (imagePayload && imagePayload.startsWith('/assets/')) {
                try {
                    const extUrl = chrome.runtime.getURL(imagePayload.substring(1));
                    const res = await fetch(extUrl);
                    const blob = await res.blob();
                    imagePayload = await new Promise((resolve) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(reader.result);
                        reader.readAsDataURL(blob);
                    });
                } catch (e) { console.error('Base64 convert error:', e) }
            } else if (imagePayload?.startsWith('http') && window.fetchImageViaBackground) {
                try {
                    const dataUrl = await fetchImageViaBackground(imagePayload, item.sourceUrl || state.clothingSourceUrl || null);
                    if (dataUrl) imagePayload = dataUrl;
                    else console.warn('[DEBUG-TRYON] fetchImageViaBackground returned empty for:', imagePayload?.substring(0, 60));
                } catch (proxyErr) {
                    console.warn('[DEBUG-TRYON] fetchImageViaBackground failed, keeping URL:', proxyErr?.message, imagePayload?.substring(0, 60));
                }
            }

            return buildTryOnPayloadItem(item, idx, tryOnMode, imagePayload);
        }));
        const primaryClothingImage = clothingImagesPayload.find(i => i.is_primary)?.image || state.clothingImage;

        console.log('[DEBUG-TRYON] 📤 Sending PROCESS_TRYON message to background...');
        console.log('[DEBUG-TRYON] clothingImagesPayload:', clothingImagesPayload.length, 'items');

        // Convert modelImage to base64 if it's a local asset
        let finalModelImage = state.modelImage;
        if (finalModelImage && finalModelImage.startsWith('/assets/')) {
            try {
                const extUrl = chrome.runtime.getURL(finalModelImage.substring(1));
                const res = await fetch(extUrl);
                const blob = await res.blob();
                finalModelImage = await new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result);
                    reader.readAsDataURL(blob);
                });
            } catch (e) { console.error('Base64 convert error:', e) }
        }

        setLoadingStage('uploading', {
            progress: 30,
            note: 'Đang tải ảnh lên hệ thống AI...',
        });

        const sendTimestamp = Date.now();
        let response;
        try {
            // Delay generating stage briefly so user sees "uploading" transition
            const _uploadingVisualDelay = new Promise(r => setTimeout(r, 600));

            // Stage-aware progress simulation — maps to real backend phases:
            //   30-38%: Uploading images to Edge Function
            //   38-55%: AI model warming up, prompt assembly
            //   55-72%: AI generating image (heaviest phase)
            //   72-82%: Post-processing, guard checks on server side
            const PROGRESS_PHASES = [
                { target: 38, duration: 3000,  note: 'Đang tải ảnh lên hệ thống AI...' },
                { target: 55, duration: 15000, note: 'AI đang phân tích phong cách và thể hình...' },
                { target: 72, duration: 40000, note: 'AI đang dựng outfit mới và tinh chỉnh chi tiết...' },
                { target: 82, duration: 60000, note: 'Đang kiểm tra chất lượng ảnh trên server...' },
            ];
            let currentPhaseIndex = 0;
            let phaseStartTime = Date.now();
            let phaseStartProgress = 30;

            await _uploadingVisualDelay;
            setLoadingStage('generating', {
                progress: 35,
                note: PROGRESS_PHASES[0].note,
            });

            progressInterval = setInterval(() => {
                const phase = PROGRESS_PHASES[currentPhaseIndex];
                if (!phase) return;

                const elapsed = Date.now() - phaseStartTime;
                // Ease-out curve: fast start, slow approach to target
                const ratio = Math.min(1, elapsed / phase.duration);
                const eased = 1 - Math.pow(1 - ratio, 2.5);
                const currentProgress = phaseStartProgress + (phase.target - phaseStartProgress) * eased;

                updateProgress(Math.min(currentProgress, phase.target));

                // Advance to next phase when close enough to target
                if (ratio >= 0.92 && currentPhaseIndex < PROGRESS_PHASES.length - 1) {
                    phaseStartProgress = phase.target;
                    phaseStartTime = Date.now();
                    currentPhaseIndex++;
                    const nextPhase = PROGRESS_PHASES[currentPhaseIndex];
                    if (nextPhase) {
                        const stageNote = document.getElementById('loading-stage-note');
                        if (stageNote) stageNote.textContent = nextPhase.note;
                    }
                }
            }, 400);

            // Read user's provider preference from storage (set via Settings panel).
            // Default try-on path is OpenRouter-only; fallback is enabled only for explicit auto mode.
            let preferredProvider = 'openrouter';
            let allowFallback = false;
            let userReplicateKey = null;
            try {
                if (typeof window.getProviderPreference === 'function') {
                    const provPref = await window.getProviderPreference();
                    preferredProvider = provPref.provider || 'openrouter';
                    userReplicateKey = provPref.replicateKey || null;
                } else {
                    // Fallback: read directly from storage
                    const providerSetting = await chrome.storage.local.get('fitly_provider_preference');
                    const saved = providerSetting?.fitly_provider_preference;
                    if (saved === 'openrouter' || saved === 'replicate' || saved === 'auto') {
                        preferredProvider = saved;
                    }
                }
                // Allow fallback for 'auto' mode only
                allowFallback = (preferredProvider === 'auto');
            } catch (_) { /* best-effort — use default */ }

            response = await chrome.runtime.sendMessage({
                type: 'PROCESS_TRYON',
                data: {
                    tryon_id: tryonRequestId,
                    person_image: finalModelImage,
                    clothing_images: clothingImagesPayload,
                    clothing_image: primaryClothingImage,
                    source_url: state.clothingSourceUrl,
                    quality: 'standard',
                    use_mock: useMock,
                    bypass_cache: false || state.mixMatchMode || window._pendingDuplicateRetry,
                    provider_preference: preferredProvider,
                    disable_provider_fallback: !allowFallback,
                    // User's own Replicate key (optional, takes precedence over system key)
                    replicate_api_key: userReplicateKey || undefined,
                    tryon_mode: tryOnMode
                }
            });
        } catch (sendErr) {
            console.error('[DEBUG-TRYON] ❌ chrome.runtime.sendMessage FAILED:', sendErr);
            console.error('[DEBUG-TRYON] Error name:', sendErr.name, '| message:', sendErr.message);
            console.error('[DEBUG-TRYON] This usually means Service Worker was killed mid-processing');
            throw sendErr;
        }
        const responseTime = Date.now() - sendTimestamp;
        console.log('[DEBUG-TRYON] 📥 Response received in', responseTime, 'ms');
        console.log('[DEBUG-TRYON] response:', JSON.stringify(response, null, 2));

        clearInterval(progressInterval);
        progressInterval = null;

        // Smooth transition: response received from server = 85% done
        updateProgress(85);

        if (!response) {
            console.error('[DEBUG-TRYON] ❌ Response is null/undefined — SW có thể đã bị kill');
            showErrorOverlay(true, 'Không nhận được phản hồi từ background. Vui lòng thử lại.');
            return;
        }

        if (response.success) {
            // Progress 85→92%: client-side validation + display preparation
            setLoadingStage('finalizing', {
                progress: 90,
                note: response.cached
                    ? 'Đang kiểm tra lại kết quả đã lưu trong cache.'
                    : 'Đang kiểm tra chất lượng ảnh và chuẩn bị hiển thị.',
            });
            if (elements.loadingText) elements.loadingText.textContent = t('checking_image');

            if (response.cached) {
                console.warn('[DEBUG-TRYON] ⚠️ Backend returned cached result — this is a cache HIT, not a fresh try-on. Reusing existing result, no gem deduction, no duplicate card.');
                // CACHE HIT: reuse the existing result without creating a duplicate card or deducting gems.
                // Find the existing result in state.results that matches this result_image_url.
                const existingResult = state.results.find(r => {
                    try {
                        // Normalize: strip query params (CDN tokens, signed URLs)
                        const normalize = (u) => {
                            if (!u || !u.startsWith('http')) return '';
                            try { return new URL(u).origin + new URL(u).pathname; }
                            catch { return u; }
                        };
                        return normalize(r.imageUrl || '') === normalize(response.result_image_url || '');
                    } catch { return false; }
                });

                if (existingResult) {
                    // Show the existing result inline (reuse card, no duplicate)
                    showResultInline(existingResult);
                    showSuccessOverlay(true, t('success'));
                    setTimeout(() => showSuccessOverlay(false), 2000);
                    updateGalleryUI();
                    showToast('Kết quả đã có sẵn — đang hiển thị lại.', 'info');
                    state.currentResultId = existingResult.id;
                    state.resultImage = existingResult.imageUrl;
                } else {
                    // Edge case: cache hit but no matching result in state (rare).
                    // This means the result exists in DB but was somehow not loaded into local state.
                    // Create a minimal result card so user can at least see/access it.
                    console.warn('[DEBUG-TRYON] Cache hit but no matching result in state — creating minimal record from cache data.');
                    addResult(response.result_image_url, selectedTryOnItems?.[0]?.imageUrl || state.clothingImage, state.modelImage, null, response.tryon_id || null, {
                        gemsUsed: 0, // No gems for cache hits
                        quality: response.quality || 'standard',
                        status: 'completed',
                        completedAt: new Date().toISOString(),
                        modelUrl: state.modelImage || null,
                        isCachedResult: true, // Marker to signal no gem deduction
                    });
                }

                // Track the try-on context (mark as tried) without deducting gems
                if (typeof window.markClothingAsTried === 'function') {
                    window.markClothingAsTried(selectedTryOnItems, { modelImage: state.modelImage || null });
                }

                // No gem deduction for cache hits — backend already returned gems_remaining unchanged
                if (response.gems_remaining !== undefined) {
                    state.gemsBalance = response.gems_remaining;
                }
                // Gems were not deducted by backend for cache hits (gems_used=0) — nothing to do

                isTryOnSuccess = true;
                updateUI();
                return;
            }

            // ── FRESH TRY-ON (not cached) ──────────────────────────────────────
            console.warn('[DEBUG-TRYON] ⚠️ Backend returned FRESH result — AI provider was invoked. Proceeding with normal flow.');

            const imageValidation = await validateTryOnResult(response.result_image_url);

            if (!imageValidation.valid) {
                console.error('[Fitly] Result image validation failed, requesting refund...');
                try {
                    const refundResponse = await chrome.runtime.sendMessage({
                        type: 'REFUND_GEMS',
                        data: {
                            reason: 'Invalid result image: ' + imageValidation.error,
                            amount: response.gems_used || GEM_COST_STANDARD,
                            tryonId: response.tryon_id,
                            maxBalance: state.gemsBalance + (response.gems_used || GEM_COST_STANDARD)
                        }
                    });
                    if (refundResponse?.success && refundResponse.newBalance !== undefined) {
                        state.gemsBalance = refundResponse.newBalance;
                    }
                } catch (refundError) {
                    console.error('[Fitly] Refund request failed:', refundError);
                }
                showErrorOverlay(true, imageValidation.error, {
                    diagnostic: `URL: ${response.result_image_url?.substring(0, 80)}... | Code: ${imageValidation.errorCode || 'unknown'}`,
                });
                updateUI();
                return;
            }

            // Check if this exact result_image_url is already in state.results (duplicate from another path).
            // This guards against the case where the AI returned the same image URL as an existing result.
            const isDuplicateResult = state.results.some(r => {
                try {
                    const normalize = (u) => {
                        if (!u || !u.startsWith('http')) return '';
                        try { return new URL(u).origin + new URL(u).pathname; }
                        catch { return u; }
                    };
                    return normalize(r.imageUrl || '') === normalize(response.result_image_url || '');
                } catch { return false; }
            });

            if (isDuplicateResult) {
                console.warn('[DEBUG-TRYON] Duplicate result detected — AI returned the same image as an existing result. Reusing existing card.');
                const existingResult = state.results.find(r => {
                    try {
                        const normalize = (u) => {
                            if (!u || !u.startsWith('http')) return '';
                            try { return new URL(u).origin + new URL(u).pathname; }
                            catch { return u; }
                        };
                        return normalize(r.imageUrl || '') === normalize(response.result_image_url || '');
                    } catch { return false; }
                });
                if (existingResult) {
                    showResultInline(existingResult);
                    showSuccessOverlay(true, t('success'));
                    setTimeout(() => showSuccessOverlay(false), 2000);
                    updateGalleryUI();
                    state.currentResultId = existingResult.id;
                    state.resultImage = existingResult.imageUrl;
                }
                if (typeof window.markClothingAsTried === 'function') {
                    window.markClothingAsTried(selectedTryOnItems, { modelImage: state.modelImage || null });
                }
                if (response.gems_remaining !== undefined) {
                    state.gemsBalance = response.gems_remaining;
                } else {
                    // Request went through (non-cached), so gems were spent
                    state.gemsBalance -= response.gems_used || GEM_COST_STANDARD;
                }
                isTryOnSuccess = true;
                updateUI();
                return;
            }

            const firstClothingUrl = selectedTryOnItems?.[0]?.imageUrl || state.clothingImage;
            addResult(response.result_image_url, firstClothingUrl, state.modelImage, null, response.tryon_id || null, {
                gemsUsed: response.gems_used,
                quality: response.quality || 'standard',
                status: 'completed',
                completedAt: new Date().toISOString(),
                modelUrl: state.modelImage || null,
            });

            // Track the full try-on context so tried-state remains model-aware.
            if (typeof window.markClothingAsTried === 'function') {
                window.markClothingAsTried(selectedTryOnItems, { modelImage: state.modelImage || null });
            }
            // Use server-authoritative balance if available, fallback to manual deduction
            if (response.gems_remaining !== undefined) {
                state.gemsBalance = response.gems_remaining;
            } else {
                state.gemsBalance -= response.gems_used || GEM_COST_STANDARD;
            }

            // Save test data for Test Results Panel
            state._lastTryonModelImage = state.modelImage;
            state._lastTryonClothingImages = selectedTryOnItems.map(i => ({ ...i }));
            state._lastTryonResultImage = response.result_image_url;
            state._lastTryonPrompt = response.prompt_used || '(Backend không trả về prompt)';
            state._lastTryonTimestamp = Date.now();



            await loadUserModels();
            await loadRecentClothing();
            updateProgress(100);
            isTryOnSuccess = true;
            updateUI();
        } else {
            const errorMessage = response.error || t('error_occurred');
            const errorCode = response.errorCode;
            console.error('[DEBUG-TRYON] ❌ Try-on FAILED');
            console.error('[DEBUG-TRYON] errorCode:', errorCode);
            console.error('[DEBUG-TRYON] errorMessage:', errorMessage);
            console.error('[DEBUG-TRYON] Full response:', JSON.stringify(response));

            if (errorCode === 'USER_CANCELLED') {
                if (response.gems_remaining !== undefined) {
                    state.gemsBalance = response.gems_remaining;
                } else {
                    const latestBalance = await chrome.runtime.sendMessage({ type: 'GET_GEMS_BALANCE' }).catch(() => null);
                    if (latestBalance?.success && latestBalance.balance !== undefined) {
                        state.gemsBalance = latestBalance.balance;
                    }
                }
                updateUI();
                showToast(errorMessage || t('tryon_stopped_no_charge', window.state?.locale), 'info');
                return;
            }

            // Xử lý error dựa trên errorCode thay vì keyword matching
            // Chỉ logout khi errorCode === 'AUTH_EXPIRED' (token thực sự hết hạn và refresh fail)

            if (errorCode === 'TIMEOUT') {
                // Timeout — Edge Function mất quá lâu.
                // FIX: Attempt server-side refund to cover the edge case where the server
                // already deducted gems before timing out (server process may have completed
                // after Edge timeout but before client noticed). maxBalance prevents over-refund.
                const preTryonBalance = state.gemsBalance + (response.gems_used || GEM_COST_STANDARD);
                const refundResponse = await chrome.runtime.sendMessage({
                    type: 'REFUND_GEMS',
                    data: {
                        reason: 'Try-on timeout',
                        amount: response.gems_used || GEM_COST_STANDARD,
                        tryonId: response.tryon_id || tryonRequestId,
                        maxBalance: preTryonBalance,
                    }
                }).catch(() => null);
                if (refundResponse?.success && refundResponse.newBalance !== undefined) {
                    state.gemsBalance = refundResponse.newBalance;
                }
                updateUI();
                showErrorOverlay(true, errorMessage || 'Xử lý ảnh quá lâu. Gems đã được hoàn nếu bị trừ. Vui lòng thử lại sau.');
                return;
            }

            if (errorCode === 'NETWORK_ERROR') {
                // Network error — mất kết nối.
                // FIX: Same as TIMEOUT — attempt refund to protect user against double-charge
                // if the server deducted gems but the response never reached us.
                const preTryonBalance = state.gemsBalance + (response.gems_used || GEM_COST_STANDARD);
                const refundResponse = await chrome.runtime.sendMessage({
                    type: 'REFUND_GEMS',
                    data: {
                        reason: 'Network error during try-on',
                        amount: response.gems_used || GEM_COST_STANDARD,
                        tryonId: response.tryon_id || tryonRequestId,
                        maxBalance: preTryonBalance,
                    }
                }).catch(() => null);
                if (refundResponse?.success && refundResponse.newBalance !== undefined) {
                    state.gemsBalance = refundResponse.newBalance;
                }
                updateUI();
                showErrorOverlay(true, errorMessage || 'Lỗi kết nối. Gems đã được hoàn nếu bị trừ. Vui lòng kiểm tra mạng và thử lại.');
                return;
            }

            if (errorCode === 'AUTH_EXPIRED') {
                // Auth expired — token hết hạn và refresh cũng fail
                // KHÔNG auto-logout → giữ state (selectedItems, modelImage) để user retry sau khi re-login
                console.error('[DEBUG-TRYON] 🔴 AUTH_EXPIRED detected — hiện thông báo re-login (KHÔNG auto-logout)');
                console.error('[DEBUG-TRYON] Lý do: Token hết hạn + refresh thất bại');
                showAuthExpiredOverlay();
                return;
            }

            if (errorCode === 'CONTENT_BLOCKED') {
                updateUI();
                const signal = response.signal;
                if (signal === 'CELEBRITY') {
                    showErrorOverlay(true, t('content_blocked_celebrity') || t('content_blocked_message'));
                } else {
                    showErrorOverlay(true, t('content_blocked_message'));
                }
                return;
            }

            if (BACKEND_REFUNDED_TRYON_ERROR_CODES.has(errorCode)) {
                if (response.gems_remaining !== undefined) {
                    state.gemsBalance = response.gems_remaining;
                }
                updateUI();
                showErrorOverlay(true, errorMessage, {
                    diagnostic: buildBackendGuardDiagnostic(response),
                });
                return;
            }

            // Other errors — show error overlay, KHÔNG logout
            // Nếu có refund, backend sẽ tự động xử lý và trả về balance mới
            if (response.refunded && response.newBalance !== undefined) {
                state.gemsBalance = response.newBalance;
                updateUI();
            }

            const diagnosticMsg = [];
            if (response.errorCode) diagnosticMsg.push(`Code: ${response.errorCode}`);
            if (response.detail) diagnosticMsg.push(`Detail: ${response.detail}`);
            if (response.provider_debug) diagnosticMsg.push(`Debug: ${JSON.stringify(response.provider_debug)}`);

            showErrorOverlay(true, errorMessage, {
                diagnostic: diagnosticMsg.length > 0 ? diagnosticMsg.join(' | ') : undefined
            });
        }
    } catch (error) {
        console.error('[DEBUG-TRYON] ❌ OUTER CATCH — unexpected error:', error);
        console.error('[DEBUG-TRYON] Error type:', error.constructor?.name);
        console.error('[DEBUG-TRYON] Error message:', error.message);
        console.error('[DEBUG-TRYON] Stack:', error.stack);
        showErrorOverlay(true, t('processing_error'));
    } finally {
        clearInterval(progressInterval);
        state.tryonProcessing = false;
        // [Domain:DuplicatePrevention] STEP 7 — Release the active key, mark as completed ONLY on success.
        _activeTryOnKeys.delete(dedupKey);
        if (isTryOnSuccess) {
            _completedTryOnKeys.add(dedupKey);
            _persistCompletedKeys();
            if (state._isRegenerateRequest) {
                const prevCount = _regenerateCountByKey.get(dedupKey) || 0;
                _regenerateCountByKey.set(dedupKey, prevCount + 1);
                _persistRegenerateCounts();
            }
            // Reset selected items and primary clothing image after a successful try-on
            state.selectedItems = [];
            state.clothingImage = null;
            state.clothingSourceUrl = null;
            if (window.saveSelectedItems) {
                window.saveSelectedItems().catch(() => {});
            }
            if (window.updateUI) {
                window.updateUI();
            }
            if (window.renderClothingHistory) {
                window.renderClothingHistory();
            }
        }
        state.activeTryOnRequestId = null;
        state.canCancelTryOn = false;
        state.isCancellingTryOn = false;
        if (window.refreshLoadingCancelButton) {
            window.refreshLoadingCancelButton();
        }
        showLoading(false);
    }
}

// Expose ra window
window.validateImageUrl = validateImageUrl;
window.validateTryOnResult = validateTryOnResult;
window.processTryOn = processTryOn;
window.cancelActiveTryOn = cancelActiveTryOn;
window.resolveTryOnModeForSelection = resolveTryOnModeForSelection;
window.buildTryOnPayloadItem = buildTryOnPayloadItem;
