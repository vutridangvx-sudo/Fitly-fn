/**
 * File: manage_selected_clothing_items.js
 * Purpose: Quản lý danh sách clothing items đã chọn và lịch sử quần áo
 * Layer: Domain
 *
 * Input: Clothing item objects { id, imageUrl, name, category, sourceUrl }
 * Output: Cập nhật state.selectedItems, render bubbles, lưu vào chrome.storage
 *
 * Flow:
 * 1. toggleClothingSelection → add/remove/replace item theo category
 * 2. saveSelectedItems → persist vào chrome.storage.local
 * 3. loadSelectedItems → load từ storage khi init
 * 4. loadRecentClothing → fetch từ service worker
 * 5. renderClothingHistory → render grid với event listeners
 * 6. toggleHideClothingItem → ẩn/hiện item mà không xóa
 */

const LEGACY_TRIED_CLOTHING_STORAGE_KEY = 'fitly_tried_clothing_urls';
const TRYON_CONTEXTS_STORAGE_KEY = 'fitly_tried_tryon_contexts';
const MAX_TRIED_CONTEXTS = 500;

// Set of hidden item IDs (loaded from storage)
let hiddenClothingIds = new Set();
let triedClothingUrls = new Set();
let triedTryOnContexts = [];
let selectedItemsMutationVersion = 0;

// [Domain:DuplicatePrevention] Hydration gate — resolves when triedTryOnContexts is loaded.
// processTryOn awaits this to eliminate the async loading race.
let _resolveTriedContextsReady;
const _triedContextsReadyPromise = new Promise((resolve) => {
    _resolveTriedContextsReady = resolve;
});

// Ensure imageUrl is stable
function _normalizeTrackedUrl(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        return parsed.origin + parsed.pathname;
    } catch {
        return url;
    }
}

function _collectTrackedUrlVariants(...values) {
    const variants = new Set();

    values.flat().forEach((value) => {
        if (typeof value !== 'string') return;
        const normalized = _normalizeTrackedUrl(value);
        if (normalized) variants.add(normalized);
    });

    return variants;
}

function _collectTrackedIdentityVariants(target) {
    if (!target) return new Set();
    if (typeof target === 'string') {
        return _collectTrackedUrlVariants(target);
    }
    if (Array.isArray(target)) {
        const variants = new Set();
        target.forEach((entry) => {
            _collectTrackedIdentityVariants(entry).forEach((value) => variants.add(value));
        });
        return variants;
    }

    return _collectTrackedUrlVariants(
        target.imageUrl,
        target.originalUrl,
        target.original_image_url,
        target._originalUrl,
        target.sourceUrl,
        target.source_url,
    );
}

function _collectTrackedClothingIdentityVariants(target) {
    if (!target) return new Set();
    if (typeof target === 'string') {
        return _collectTrackedUrlVariants(target);
    }
    if (Array.isArray(target)) {
        const variants = new Set();
        target.forEach((entry) => {
            _collectTrackedClothingIdentityVariants(entry).forEach((value) => variants.add(value));
        });
        return variants;
    }

    return _collectTrackedUrlVariants(
        target.imageUrl,
        target.originalUrl,
        target.original_image_url,
        target._originalUrl,
        target.clothingUrl,
        target.clothing_image_url,
        target.clothingUrls,
        target.clothing_urls,
        // FIX: Track sourceUrl — Shopee and other scrapers store the CDN/thumbnail URL
        // in imageUrl, but the real product page or CDN URL with auth tokens in sourceUrl.
        // Without this, context records are empty when only sourceUrl is set, bypassing
        // the tried-state guard entirely.
        target.sourceUrl,
        target.source_url,
    );
}

function _collectModelIdentityVariants(target) {
    if (!target) return new Set();
    if (typeof target === 'string') {
        return _collectTrackedUrlVariants(target);
    }
    if (Array.isArray(target)) {
        return _collectTrackedUrlVariants(target);
    }

    return _collectTrackedUrlVariants(
        target.modelUrl,
        target.model_url,
        target.modelImage,
        target.model_image_url,
        target.imageUrl,
        target.url,
    );
}

function _trackedVariantSetsOverlap(leftVariants, rightVariants) {
    if (!(leftVariants instanceof Set) || !(rightVariants instanceof Set)) return false;
    if (leftVariants.size === 0 || rightVariants.size === 0) return false;

    for (const candidate of leftVariants) {
        if (rightVariants.has(candidate)) {
            return true;
        }
    }

    return false;
}

function _findTrackedRecentClothingMatch(trackedCandidates) {
    return _findTrackedRecentClothingMatches(trackedCandidates)[0] || null;
}

function _findTrackedRecentClothingMatches(trackedCandidates) {
    if (!(trackedCandidates instanceof Set) || trackedCandidates.size === 0) return [];
    if (!window.state || !Array.isArray(window.state.recentClothing)) return [];

    return window.state.recentClothing.filter((item) => {
        const itemTrackedCandidates = _collectTrackedIdentityVariants(item);
        return _trackedVariantSetsOverlap(trackedCandidates, itemTrackedCandidates);
    });
}

function _findTrackedRecentClothingMatchesByClothingCandidates(trackedCandidates) {
    if (!(trackedCandidates instanceof Set) || trackedCandidates.size === 0) return [];
    if (!window.state || !Array.isArray(window.state.recentClothing)) return [];

    return window.state.recentClothing.filter((item) => {
        const itemTrackedCandidates = _collectTrackedClothingIdentityVariants(item);
        return _trackedVariantSetsOverlap(trackedCandidates, itemTrackedCandidates);
    });
}

function _collectResolvedTrackedCandidates(target) {
    const trackedCandidates = _collectTrackedIdentityVariants(target);
    if (trackedCandidates.size === 0) return trackedCandidates;

    const matchedItem = _findTrackedRecentClothingMatch(trackedCandidates);
    if (matchedItem) {
        _collectTrackedIdentityVariants(matchedItem).forEach((value) => trackedCandidates.add(value));
    }

    return trackedCandidates;
}

function _collectResolvedTrackedClothingCandidates(target) {
    const trackedCandidates = _collectTrackedClothingIdentityVariants(target);
    if (trackedCandidates.size === 0) return trackedCandidates;

    const matchedItems = _findTrackedRecentClothingMatchesByClothingCandidates(trackedCandidates);
    matchedItems.forEach((item) => {
        _collectTrackedClothingIdentityVariants(item).forEach((value) => trackedCandidates.add(value));
    });

    return trackedCandidates;
}

const _resultTrackedVariantsCache = new WeakMap();

function _collectResultTrackedVariants(result) {
    if (!result || typeof result !== 'object') return new Set();
    if (_resultTrackedVariantsCache.has(result)) {
        return _resultTrackedVariantsCache.get(result);
    }

    const variants = _collectTrackedUrlVariants(
        result?.clothingUrl,
        result?.clothing_image_url,
        result?.clothingUrls,
        result?.clothing_urls,
        result?.clothing_image_urls,
    );

    _resultTrackedVariantsCache.set(result, variants);
    return variants;
}

function _isExternalOutfitResultRecord(result) {
    const source = String(result?.source || result?.sourceType || result?.source_type || '').toLowerCase();
    return source === 'external';
}

let _cachedResultPool = null;
let _cachedStateResultsRef = null;
let _cachedSavedOutfitRef = null;

function _getTryOnResultCandidates() {
    if (!window.state || typeof window.state !== 'object') return [];

    if (_cachedResultPool &&
        _cachedStateResultsRef === window.state.results &&
        _cachedSavedOutfitRef === window.state.savedOutfitTryOnResults) {
        return _cachedResultPool;
    }

    const resultPool = [];
    const seenKeys = new Set();
    const appendRecord = (record) => {
        if (!record || typeof record !== 'object') return;
        if (_isExternalOutfitResultRecord(record)) return;

        const modelVariants = _collectModelIdentityVariants(record?.modelUrl || record?.model_image_url || null);
        if (modelVariants.size === 0) return;

        const clothingVariants = _collectResultTrackedVariants(record);
        if (clothingVariants.size === 0) return;

        const imageKey = [..._collectTrackedUrlVariants(record?.imageUrl, record?.result_image_url)].sort()[0] || '';
        const historyId = String(record?.tryonHistoryId || record?.tryon_history_id || '');
        const recordId = String(record?.id || '');
        const fallbackKey = `${[...modelVariants].sort()[0] || ''}|${[...clothingVariants].sort()[0] || ''}`;
        const dedupKey = imageKey || historyId || recordId || fallbackKey;
        if (seenKeys.has(dedupKey)) return;

        seenKeys.add(dedupKey);
        resultPool.push(record);
    };

    if (Array.isArray(window.state.results)) {
        window.state.results.forEach(appendRecord);
    }
    if (Array.isArray(window.state.savedOutfitTryOnResults)) {
        window.state.savedOutfitTryOnResults.forEach(appendRecord);
    }

    _cachedResultPool = resultPool;
    _cachedStateResultsRef = window.state.results;
    _cachedSavedOutfitRef = window.state.savedOutfitTryOnResults;

    return resultPool;
}

function _resolveModelContext(options = {}) {
    const hasExplicitModel = Object.prototype.hasOwnProperty.call(options, 'modelImage')
        || Object.prototype.hasOwnProperty.call(options, 'modelUrl');
    const source = hasExplicitModel
        ? (options.modelImage || options.modelUrl || null)
        : (window.state?.modelImage || null);
    const variants = _collectModelIdentityVariants(source);

    return {
        variants,
        hasModelFilter: variants.size > 0,
        normalizedModelUrl: [...variants].sort()[0] || '',
    };
}

function _resultMatchesModelContext(result, options = {}) {
    const { hasModelFilter, variants: modelVariants } = _resolveModelContext(options);
    if (!hasModelFilter) return true;

    const resultModelVariants = _collectModelIdentityVariants(result?.modelUrl || result?.model_image_url || null);
    return _trackedVariantSetsOverlap(modelVariants, resultModelVariants);
}

function _normalizeTryOnContextRecord(record) {
    if (!record || typeof record !== 'object') return null;

    const clothingUrls = Array.from(_collectTrackedClothingIdentityVariants(record.clothingUrls || record.clothing_urls || []))
        .filter(Boolean)
        .sort();
    if (clothingUrls.length === 0) return null;

    const modelUrl = [..._collectModelIdentityVariants(record.modelUrl || record.model_url || null)].sort()[0] || '';
    return { modelUrl, clothingUrls };
}

function _areTryOnContextRecordsEqual(left, right) {
    if (!left || !right) return false;

    // Model match using overlap logic to handle resolved variants
    const leftModelVariants = _collectModelIdentityVariants(left.modelUrl);
    const rightModelVariants = _collectModelIdentityVariants(right.modelUrl);
    if (leftModelVariants.size > 0 && rightModelVariants.size > 0) {
        if (!_trackedVariantSetsOverlap(leftModelVariants, rightModelVariants)) return false;
    } else if ((left.modelUrl || '') !== (right.modelUrl || '')) {
        return false;
    }

    if (!Array.isArray(left.clothingUrls) || !Array.isArray(right.clothingUrls)) return false;

    // Resolve full clothing variants for both sides to handle variant expansion
    const leftClothingVariants = new Set();
    left.clothingUrls.forEach(url => {
        _collectResolvedTrackedClothingCandidates(url).forEach(v => leftClothingVariants.add(v));
    });

    const rightClothingVariants = new Set();
    right.clothingUrls.forEach(url => {
        _collectResolvedTrackedClothingCandidates(url).forEach(v => rightClothingVariants.add(v));
    });

    if (leftClothingVariants.size === 0 || rightClothingVariants.size === 0) return false;

    if (!_trackedVariantSetsOverlap(leftClothingVariants, rightClothingVariants)) return false;

    return true;
}

function _buildTryOnContextRecord(targets, options = {}) {
    const clothingUrls = Array.from(_collectResolvedTrackedClothingCandidates(targets)).sort();
    if (clothingUrls.length === 0) return null;

    const { normalizedModelUrl } = _resolveModelContext(options);
    return {
        modelUrl: normalizedModelUrl,
        clothingUrls,
    };
}

function _buildTryOnContextRecordFromResult(result) {
    return _normalizeTryOnContextRecord({
        modelUrl: result?.modelUrl || result?.model_image_url || null,
        clothingUrls: result?.clothingUrls || result?.clothing_urls || result?.clothing_image_urls || result?.clothingUrl || result?.clothing_image_url || [],
    });
}

function _tryOnContextMatchesItem(record, trackedCandidates, options = {}) {
    if (!record || !(trackedCandidates instanceof Set) || trackedCandidates.size === 0) return false;

    const recordClothingVariants = _collectTrackedUrlVariants(record.clothingUrls || []);
    if (!_trackedVariantSetsOverlap(trackedCandidates, recordClothingVariants)) {
        return false;
    }

    const { hasModelFilter, variants: modelVariants } = _resolveModelContext(options);
    if (!hasModelFilter) return true;

    const recordModelVariants = _collectModelIdentityVariants(record.modelUrl || null);
    return _trackedVariantSetsOverlap(modelVariants, recordModelVariants);
}

function _hasLegacyTryMarker(trackedCandidates, options = {}) {
    const { hasModelFilter } = _resolveModelContext(options);
    if (hasModelFilter) return false;

    for (const candidate of trackedCandidates) {
        if (triedClothingUrls.has(candidate)) {
            return true;
        }
    }

    return false;
}

function _hasExplicitTryContextForItem(trackedCandidates, options = {}) {
    return triedTryOnContexts.some((record) => _tryOnContextMatchesItem(record, trackedCandidates, options));
}

function _hasExplicitTryContextForSelection(targets, options = {}) {
    const selectionRecord = _buildTryOnContextRecord(targets, options);
    if (!selectionRecord) return false;

    return triedTryOnContexts.some((record) => _areTryOnContextRecordsEqual(record, selectionRecord));
}

function _syncTriedStateGlobals() {
    window.triedClothingUrls = triedClothingUrls;
    window.triedTryOnContexts = triedTryOnContexts;
}

function hasSuccessfulTryOnResultForItem(target, options = {}) {
    const trackedCandidates = target instanceof Set
        ? target
        : _collectResolvedTrackedCandidates(target);
    if (trackedCandidates.size === 0) return false;

    const resultPool = _getTryOnResultCandidates();
    if (resultPool.length === 0) return false;

    return resultPool.some((result) => {
        if (!_resultMatchesModelContext(result, options)) {
            return false;
        }

        const resultVariants = _collectResultTrackedVariants(result);
        return _trackedVariantSetsOverlap(trackedCandidates, resultVariants);
    });
}

function hasSuccessfulTryOnResultForSelection(targets, options = {}) {
    const selectionRecord = _buildTryOnContextRecord(targets, options);
    if (!selectionRecord) return false;

    const resultPool = _getTryOnResultCandidates();
    if (resultPool.length === 0) return false;

    return resultPool.some((result) => {
        const resultRecord = _buildTryOnContextRecordFromResult(result);
        return _areTryOnContextRecordsEqual(selectionRecord, resultRecord);
    });
}

function getLatestTryOnResultForSelection(targets, options = {}) {
    const selectionRecord = _buildTryOnContextRecord(targets, options);
    if (!selectionRecord) return null;

    const resultPool = _getTryOnResultCandidates();
    if (resultPool.length === 0) return null;

    return [...resultPool]
        .sort((a, b) => _getHistoryTimestamp(b) - _getHistoryTimestamp(a))
        .find((result) => {
            const resultRecord = _buildTryOnContextRecordFromResult(result);
            return _areTryOnContextRecordsEqual(selectionRecord, resultRecord);
        }) || null;
}

function getLatestTryOnResultForItem(target, options = {}) {
    const trackedCandidates = target instanceof Set
        ? target
        : _collectResolvedTrackedClothingCandidates(target);
    if (!(trackedCandidates instanceof Set) || trackedCandidates.size === 0) return null;

    const resultPool = _getTryOnResultCandidates();
    if (resultPool.length === 0) return null;

    return [...resultPool]
        .sort((a, b) => _getHistoryTimestamp(b) - _getHistoryTimestamp(a))
        .find((result) => {
            if (!_resultMatchesModelContext(result, options)) {
                return false;
            }

            const resultVariants = _collectResultTrackedVariants(result);
            return _trackedVariantSetsOverlap(trackedCandidates, resultVariants);
        }) || null;
}

function getDuplicateTryOnSelectionInfo(targets, options = {}) {
    const hasSelection = Array.isArray(targets)
        ? targets.length > 0
        : !!targets;
    const fallbackItemCount = Array.isArray(targets) ? targets.length : (targets ? 1 : 0);
    const baseInfo = {
        isDuplicate: false,
        existingResult: null,
        reason: null,
        itemCount: fallbackItemCount,
    };

    if (!hasSelection || (window.state && window.state.mixMatchMode)) return baseInfo;

    const selectionRecord = _buildTryOnContextRecord(targets, options);
    const trackedCandidates = targets instanceof Set
        ? targets
        : _collectResolvedTrackedClothingCandidates(targets);
    const itemCount = fallbackItemCount;

    const selectionResult = selectionRecord
        ? getLatestTryOnResultForSelection(targets, options)
        : null;
    if (selectionResult) {
        return {
            isDuplicate: true,
            existingResult: selectionResult,
            reason: 'selection_result',
            itemCount,
        };
    }

    if (!(trackedCandidates instanceof Set) || trackedCandidates.size === 0) {
        return { ...baseInfo, itemCount };
    }

    const itemResult = getLatestTryOnResultForItem(trackedCandidates, options);
    if (itemResult) {
        return {
            isDuplicate: true,
            existingResult: itemResult,
            reason: 'item_result',
            itemCount,
        };
    }

    if (selectionRecord && _hasExplicitTryContextForSelection(targets, options)) {
        return {
            isDuplicate: true,
            existingResult: null,
            reason: 'selection_context',
            itemCount,
        };
    }

    if (_hasExplicitTryContextForItem(trackedCandidates, options)) {
        return {
            isDuplicate: true,
            existingResult: null,
            reason: 'item_context',
            itemCount,
        };
    }

    return { ...baseInfo, itemCount };
}

function isTrackedItemVisibleInHistory(target) {
    const trackedCandidates = target instanceof Set
        ? target
        : _collectResolvedTrackedCandidates(target);
    if (trackedCandidates.size === 0) return false;

    if (!window.state || !Array.isArray(window.state.recentClothing)) return false;

    return window.state.recentClothing.some((item) => {
        const itemKey = item.id || item.imageUrl;
        if (itemKey && hiddenClothingIds.has(itemKey)) {
            return false;
        }

        const itemTrackedCandidates = _collectTrackedIdentityVariants(item);
        return _trackedVariantSetsOverlap(trackedCandidates, itemTrackedCandidates);
    });
}

function isTrackedItemSavedToWardrobe(target) {
    const trackedCandidates = target instanceof Set
        ? target
        : _collectResolvedTrackedCandidates(target);
    if (trackedCandidates.size === 0) return false;

    const matches = _findTrackedRecentClothingMatches(trackedCandidates);
    return matches.some((item) => item?.saved === true);
}

function shouldWarnBeforeRetryTryOn(target, options = {}) {
    const hasSelection = Array.isArray(target)
        ? target.length > 0
        : !!target;
    if (!hasSelection) return false;

    const trackedCandidates = target instanceof Set
        ? target
        : _collectResolvedTrackedCandidates(target);

    if (_hasExplicitTryContextForSelection(target, options)) {
        return true;
    }

    if (hasSuccessfulTryOnResultForSelection(target, options)) {
        return true;
    }

    if (trackedCandidates.size === 0) return false;

    return _hasExplicitTryContextForItem(trackedCandidates, options)
        || hasSuccessfulTryOnResultForItem(trackedCandidates, options);
}

function refreshClothingHistoryViews(options = {}) {
    const { includeWardrobe = false } = options;

    renderClothingHistory();

    if (typeof window.renderQuickWardrobeCarousel === 'function') {
        window.renderQuickWardrobeCarousel();
    }

    if (includeWardrobe && typeof window.renderWardrobeGrid === 'function') {
        const wardrobeSection = document.getElementById('wardrobe-section');
        const wardrobeVisible = !wardrobeSection || !wardrobeSection.classList.contains('hidden');

        if (wardrobeVisible) {
            window.renderWardrobeGrid();
        }
    }
}

function refreshTriedStateViews(options = {}) {
    const { includeWardrobe = true, includeOutfits = true } = options;
    const runRefresh = (name, callback) => {
        if (typeof callback !== 'function') return;
        try {
            Promise.resolve(callback()).catch((error) => {
                console.warn(`[Fitly] Failed to refresh ${name}:`, error);
            });
        } catch (error) {
            console.warn(`[Fitly] Failed to refresh ${name}:`, error);
        }
    };

    refreshClothingHistoryViews({ includeWardrobe });

    if (!includeOutfits) return;

    runRefresh('renderCreatedOutfitsList', window.renderCreatedOutfitsList);

    const wardrobeSection = document.getElementById('wardrobe-section');
    const wardrobeVisible = wardrobeSection && !wardrobeSection.classList.contains('hidden');
    const activeWardrobeTab = wardrobeVisible
        ? document.querySelector('.wardrobe-seg-btn.active')?.dataset?.wtab
        : null;

    if (wardrobeVisible && activeWardrobeTab && activeWardrobeTab !== 'clothing' && activeWardrobeTab !== 'collections') {
        if (typeof window.initOutfitsView === 'function') {
            runRefresh('initOutfitsView', window.initOutfitsView);
            return;
        }

        runRefresh('renderAllOutfitsGrid', window.renderAllOutfitsGrid);
    }
}


async function loadHiddenClothingIds() {
    try {
        const result = await chrome.storage.local.get([
            'hidden_clothing_ids',
            LEGACY_TRIED_CLOTHING_STORAGE_KEY,
            TRYON_CONTEXTS_STORAGE_KEY,
        ]);
        if (result.hidden_clothing_ids && Array.isArray(result.hidden_clothing_ids)) {
            hiddenClothingIds = new Set(result.hidden_clothing_ids);
        }
        triedClothingUrls = new Set(
            Array.isArray(result[LEGACY_TRIED_CLOTHING_STORAGE_KEY])
                ? result[LEGACY_TRIED_CLOTHING_STORAGE_KEY]
                : []
        );
        triedTryOnContexts = Array.isArray(result[TRYON_CONTEXTS_STORAGE_KEY])
            ? result[TRYON_CONTEXTS_STORAGE_KEY]
                .map((record) => _normalizeTryOnContextRecord(record))
                .filter(Boolean)
            : [];
        _syncTriedStateGlobals();
        // Signal that tried-state data is ready for consumers (e.g., processTryOn guard).
        if (_resolveTriedContextsReady) {
            _resolveTriedContextsReady();
            _resolveTriedContextsReady = null;
        }
        // Tried-state often hydrates after the first wardrobe render on reload.
        // Repaint tried-dependent views so badges do not disappear until another user action.
        refreshTriedStateViews({ includeWardrobe: true, includeOutfits: true });
        if (typeof window.updateUI === 'function') {
            window.updateUI();
        }
    } catch (error) {
        console.error('Failed to load hidden clothing ids:', error);
    }
}

function markClothingAsTried(...rawTargets) {
    let options = {};
    const maybeOptions = rawTargets[rawTargets.length - 1];
    if (
        maybeOptions
        && typeof maybeOptions === 'object'
        && !Array.isArray(maybeOptions)
        && (
            Object.prototype.hasOwnProperty.call(maybeOptions, 'modelImage')
            || Object.prototype.hasOwnProperty.call(maybeOptions, 'modelUrl')
        )
    ) {
        options = rawTargets.pop();
    }

    const nextRecord = _buildTryOnContextRecord(rawTargets.flat(), options);
    if (!nextRecord) return;

    const alreadyTracked = triedTryOnContexts.some((record) => _areTryOnContextRecordsEqual(record, nextRecord));
    if (alreadyTracked) return;

    triedTryOnContexts = [...triedTryOnContexts, nextRecord].slice(-MAX_TRIED_CONTEXTS);
    _syncTriedStateGlobals();

    try {
        chrome.storage.local.set({ [TRYON_CONTEXTS_STORAGE_KEY]: triedTryOnContexts });
    } catch (error) { }
}

/**
 * unmarkClothingAsTried — Xóa tried context khi user refund (không hài lòng).
 * Cho phép user thử lại cùng combo mà không bị chặn bởi duplicate detection.
 *
 * @param {object} result - Result object chứa clothingUrl/modelUrl để match context
 */
function unmarkClothingAsTried(result) {
    if (!result) return;

    const recordFromResult = _buildTryOnContextRecordFromResult(result);
    if (!recordFromResult) return;

    const prevLength = triedTryOnContexts.length;
    triedTryOnContexts = triedTryOnContexts.filter(
        (record) => !_areTryOnContextRecordsEqual(record, recordFromResult)
    );

    if (triedTryOnContexts.length === prevLength) return; // nothing removed

    _syncTriedStateGlobals();

    try {
        chrome.storage.local.set({ [TRYON_CONTEXTS_STORAGE_KEY]: triedTryOnContexts });
    } catch (error) { /* non-critical */ }
}

async function toggleHideClothingItem(itemId, imageUrl) {
    // Use imageUrl as fallback key if id is missing
    const key = itemId || imageUrl;
    if (!key) return;

    if (hiddenClothingIds.has(key)) {
        hiddenClothingIds.delete(key);
    } else {
        hiddenClothingIds.add(key);
        // Deselect if currently selected
        const hiddenIdx = state.selectedItems.findIndex(i => i.imageUrl === imageUrl);
        if (hiddenIdx > -1) {
            state.selectedItems.splice(hiddenIdx, 1);
            if (window.updateUI) updateUI();
        }
    }

    try {
        await chrome.storage.local.set({ 'hidden_clothing_ids': [...hiddenClothingIds] });
    } catch (error) {
        console.error('Failed to persist hidden clothing ids:', error);
    }

    refreshClothingHistoryViews({ includeWardrobe: true });
}

function markSelectedItemsMutation() {
    selectedItemsMutationVersion += 1;
    state._selectedItemsMutationVersion = selectedItemsMutationVersion;
    state._selectedItemsMutatedAt = Date.now();
}

function toggleClothingSelection(item) {
    if (!item.category || item.category === 'all' || item.category === 'unknown') {
        const cachedItem = state.recentClothing?.find(i => i.imageUrl === item.imageUrl);
        let fallbackCat = state.selectedCategory;
        if (!fallbackCat || fallbackCat === 'all' || fallbackCat === 'unknown') fallbackCat = 'top';
        item.category = cachedItem?.category || fallbackCat;
        if (item.category === 'all' || item.category === 'unknown') item.category = 'top'; // Strict guarantee
    }

    const incomingOriginalUrl = item._originalUrl || item.originalUrl || null;
    const existingIndex = state.selectedItems.findIndex(i =>
        i.imageUrl === item.imageUrl
        || (incomingOriginalUrl && (
            i._originalUrl === incomingOriginalUrl
            || i.originalUrl === incomingOriginalUrl
            || i.imageUrl === incomingOriginalUrl
        ))
    );

    if (existingIndex > -1) {
        // Deselect current item if it's already selected
        state.selectedItems.splice(existingIndex, 1);
        showToast(`${t('photo_deselected')}: ${getCategoryLabel(item.category)}`, 'info');
    } else {
        // SINGLE MODE: replace all items with the new one
        // EXCEPTION: accessories are supplementary — they should coexist
        // with the primary garment, not replace it (and vice versa).
        const SUPPLEMENTARY_CATEGORIES = new Set(['accessories']);
        const isSupplementary = SUPPLEMENTARY_CATEGORIES.has(item.category);
        if (!state.mixMatchMode) {
            if (state.selectedItems.length > 0) {
                if (isSupplementary) {
                    // Adding a supplementary item: keep existing garments, only replace same-category
                    // (handled by AUTO-REPLACE LOGIC below)
                } else {
                    // Adding a garment: keep supplementary items, replace other garments
                    state.selectedItems = state.selectedItems.filter(i => SUPPLEMENTARY_CATEGORIES.has(i.category));
                }
            }
        } else if (state.selectedItems.length >= MAX_SELECTED_ITEMS) {
            showToast(t('max_items_selected', { count: MAX_SELECTED_ITEMS }), 'warning');
            return false;
        }
        if (!item.imageType) {
            item.imageType = 'unknown';
        }
        if (!item.originalUrl && item._originalUrl) {
            item.originalUrl = item._originalUrl;
        }

        // AUTO-REPLACE LOGIC
        // 1. Same category (for all single category slots) -> remove the old one automatically
        const singleCategories = ['top', 'bottom', 'dress', 'outerwear', 'shoes', 'outfit'];
        if (singleCategories.includes(item.category)) {
            const removed = state.selectedItems.filter(i => i.category === item.category && i.id !== item.id);
            state.selectedItems = state.selectedItems.filter(i => i.category !== item.category);
            if (removed.length > 0) {
                // optional: showToast(`Đã thay thế ${getCategoryLabel(item.category)}`, 'info');
            }
        }

        // 2. Mutual exclusion between Dress / Outfit and Top/Bottom / other garments
        if (item.category === 'outfit') {
            const removed = state.selectedItems.filter(i => ['top', 'bottom', 'dress', 'outerwear', 'shoes'].includes(i.category));
            state.selectedItems = state.selectedItems.filter(i => !['top', 'bottom', 'dress', 'outerwear', 'shoes'].includes(i.category));
            if (removed.length > 0) {
                showToast(t('replaced_conflict_with_outfit', { default: 'Đã bỏ các trang phục cũ để chọn cả bộ (outfit)' }), 'info');
            }
        } else if (item.category === 'dress') {
            const removed = state.selectedItems.filter(i => ['top', 'bottom', 'outfit'].includes(i.category));
            state.selectedItems = state.selectedItems.filter(i => !['top', 'bottom', 'outfit'].includes(i.category));
            if (removed.length > 0) {
                showToast(t('replaced_conflict_with_dress', { default: 'Đã bỏ Áo/Quần để mặc Váy' }), 'info');
            }
        } else if (['top', 'bottom', 'outerwear', 'shoes'].includes(item.category)) {
            const hasDress = state.selectedItems.some(i => i.category === 'dress');
            const hasOutfit = state.selectedItems.some(i => i.category === 'outfit');
            if (hasDress && (item.category === 'top' || item.category === 'bottom')) {
                state.selectedItems = state.selectedItems.filter(i => i.category !== 'dress');
                showToast(t('replaced_dress_with_piece', { default: 'Đã bỏ Váy để mặc Áo/Quần' }), 'info');
            }
            if (hasOutfit) {
                state.selectedItems = state.selectedItems.filter(i => i.category !== 'outfit');
                showToast(t('replaced_outfit_with_piece', { default: 'Đã bỏ cả bộ để chọn trang phục lẻ' }), 'info');
            }
        }

        state.selectedItems.push(item);
        showToast(`${t('photo_selected')}: ${getCategoryLabel(item.category)}`, 'success');
    }

    // Sort selected items: Base layer (dress/top) -> Bottoms -> Outerwear -> Shoes -> Accessories
    const orderMap = { 'dress': 1, 'top': 2, 'bottom': 3, 'outerwear': 4, 'shoes': 5, 'accessories': 6 };
    state.selectedItems.sort((a, b) => (orderMap[a.category] || 9) - (orderMap[b.category] || 9));

    // STEP 1: Determine main display image — always prioritize dress/top as the "hero" image
    // The main large image is fixed to the primary garment (dress > top).
    // Adding secondary items (bottom, shoes, accessories) does NOT change the main image.
    const primaryCategories = ['dress', 'top'];

    if (state.selectedItems.length > 0) {
        const primaryItem = state.selectedItems.find(i => primaryCategories.includes(i.category));

        if (primaryItem) {
            // Always show the primary garment (dress/top) as main image
            state.clothingImage = primaryItem.imageUrl;
            state.clothingSourceUrl = primaryItem.sourceUrl;
        } else {
            // No primary garment — fallback to first item in list
            state.clothingImage = state.selectedItems[0].imageUrl;
            state.clothingSourceUrl = state.selectedItems[0].sourceUrl;
        }
    } else {
        state.clothingImage = null;
        state.clothingSourceUrl = null;
    }

    // Prevent late async hydration from overwriting a newer runtime selection.
    markSelectedItemsMutation();

    /* We trigger full UI updates */
    if (window.updateUI) updateUI();
    if (window.renderClothingHistory) renderClothingHistory();
    if (window.renderOutfitSlotsGrid) renderOutfitSlotsGrid();
    saveSelectedItems();

    // Tier 1: Quick image quality check (async, non-blocking)
    if (window.quickValidateClothingImage && existingIndex === -1) {
        quickValidateClothingImage(item.imageUrl).catch(() => { });
    }

    return true;
}

async function saveSelectedItems() {
    try {
        await chrome.storage.local.set({ 'selectedItems': state.selectedItems });
    } catch (error) {
        console.error('Failed to save selected items:', error);
    }
}

function validateAndCleanSelectedItems(items) {
    if (!Array.isArray(items)) return [];
    
    // Schema validation: ensure items have necessary fields
    let filtered = items.filter(i => i && typeof i === 'object' && i.imageUrl && i.category);
    
    // 1. Check outfit category
    const outfits = filtered.filter(i => i.category === 'outfit');
    if (outfits.length > 0) {
        // Outfit mutually excludes top/bottom/dress/outerwear/shoes
        const primaryOutfit = outfits[0];
        // Only keep accessories + the primary outfit
        filtered = filtered.filter(i => i.category === 'accessories' || i.id === primaryOutfit.id);
    } else {
        // 2. Check dress category
        const dresses = filtered.filter(i => i.category === 'dress');
        if (dresses.length > 0) {
            // Dress mutually excludes top/bottom/outfit
            const primaryDress = dresses[0];
            // Only keep outerwear/shoes/accessories + the primary dress
            filtered = filtered.filter(i => ['outerwear', 'shoes', 'accessories'].includes(i.category) || i.id === primaryDress.id);
        } else {
            // 3. Normal single garments logic if mixMatchMode is false
            if (!state.mixMatchMode) {
                const garments = filtered.filter(i => i.category !== 'accessories');
                if (garments.length > 1) {
                    // Keep only the first garment
                    const primaryGarment = garments[0];
                    filtered = filtered.filter(i => i.category === 'accessories' || i.id === primaryGarment.id);
                }
            }
        }
    }
    
    // 4. Ensure no duplicate categories for single-slot items
    const uniqueMap = new Map();
    const finalItems = [];
    
    for (const item of filtered) {
        const singleCategories = ['top', 'bottom', 'dress', 'outerwear', 'shoes', 'outfit'];
        if (singleCategories.includes(item.category)) {
            if (!uniqueMap.has(item.category)) {
                uniqueMap.set(item.category, item);
                finalItems.push(item);
            }
        } else {
            // accessories, etc. can coexist
            finalItems.push(item);
        }
    }
    
    return finalItems;
}

async function loadSelectedItems() {
    const loadStartedAt = state._selectedItemsMutationVersion || 0;
    try {
        const result = await chrome.storage.local.get(['selectedItems']);
        if ((state._selectedItemsMutationVersion || 0) !== loadStartedAt) {
            console.log('[Fitly] Skipping selectedItems hydration because a newer in-memory selection already exists');
            return;
        }
        if (result.selectedItems && Array.isArray(result.selectedItems)) {
            state.selectedItems = validateAndCleanSelectedItems(result.selectedItems);
            // Save cleaned state back to storage if changes were made
            if (state.selectedItems.length !== result.selectedItems.length) {
                saveSelectedItems().catch(() => {});
            }
            if (state.selectedItems.length > 0) {
                // Prioritize dress/top as main image, consistent with toggleClothingSelection
                const primaryItem = state.selectedItems.find(i => ['dress', 'top'].includes(i.category));
                const displayItem = primaryItem || state.selectedItems[0];
                state.clothingImage = displayItem.imageUrl;
                state.clothingSourceUrl = displayItem.sourceUrl;
            } else {
                state.clothingImage = null;
                state.clothingSourceUrl = null;
            }
            updateUI();
        }
    } catch (error) {
        console.error('Failed to load selected items:', error);
    }
}

async function loadRecentClothing() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_RECENT_CLOTHING' });
        if (response?.success && response.items) {
            state.recentClothing = response.items;
        }
    } catch (error) {
        console.error('Failed to load recent clothing:', error);
    }

    // STEP 2: Merge wardrobe items từ Supabase DB (nếu đã đăng nhập)
    // Giúp clothing tabs (Áo/Quần/Váy/Giày/Phụ kiện) hiển thị items đã lưu vào tủ
    if (state.authenticated) {
        try {
            const wardrobeRes = await chrome.runtime.sendMessage({ type: 'GET_WARDROBE', data: {} });
            if (wardrobeRes?.success && wardrobeRes.items?.length > 0) {
                // Dedup by BOTH URL AND ID to prevent duplicates when image URLs differ
                // (e.g., external URL in recent_clothing vs Supabase Storage URL in wardrobe)
                const existingUrls = new Set(
                    state.recentClothing.flatMap(i => [
                        i.imageUrl || i.image_url,
                        i.originalUrl || i.original_image_url || null,
                        i.sourceUrl || i.source_url || null,
                    ].filter(Boolean))
                );
                const existingIds = new Set(
                    state.recentClothing.map(i => i.id).filter(Boolean)
                );
                for (const wItem of wardrobeRes.items) {
                    let url = wItem.image_url || wItem.imageUrl;
                    const originalUrl = wItem.original_image_url || wItem.originalUrl || url;
                    const sourceUrl = wItem.source_url || '';

                    // FIX: Detect truncated data: URLs (legacy bug stored base64 truncated at 500 chars)
                    const isTruncatedDataUrl = url && url.startsWith('data:image/') && url.endsWith('...');
                    if (isTruncatedDataUrl) {
                        if (originalUrl && originalUrl.startsWith('http')) {
                            url = originalUrl;
                        } else if (sourceUrl && sourceUrl.startsWith('http')) {
                            url = sourceUrl;
                        }
                        if (url.startsWith('data:') && url.endsWith('...')) continue;
                    }

                    // Bỏ qua items category 'outfit' — không phải quần áo đơn lẻ
                    if (wItem.category === 'outfit') continue;
                    // Skip if ID already exists (strongest dedup — same DB record)
                    if (wItem.id && existingIds.has(wItem.id)) continue;
                    // Skip if URL already exists
                    if (!url || existingUrls.has(url) || existingUrls.has(originalUrl)) continue;
                    // Skip if sourceUrl matches (same product page = same item)
                    if (sourceUrl && sourceUrl.startsWith('http') && existingUrls.has(sourceUrl)) continue;

                    state.recentClothing.push({
                        id: wItem.id,
                        imageUrl: url,
                        originalUrl,
                        sourceUrl,
                        name: wItem.name || 'Item',
                        category: wItem.category || null,
                        subCategory: wItem.subCategory || wItem.sub_category || undefined,
                        sub_category: wItem.subCategory || wItem.sub_category || undefined,
                        sourceType: 'online',
                        timestamp: wItem.created_at ? new Date(wItem.created_at).getTime() : Date.now(),
                        tryCount: 0,
                        saved: true,
                        is_owned: wItem.is_owned === true,
                        is_favorite: wItem.is_favorite === true,
                    });
                    existingUrls.add(url);
                    if (originalUrl) existingUrls.add(originalUrl);
                    if (sourceUrl) existingUrls.add(sourceUrl);
                    if (wItem.id) existingIds.add(wItem.id);
                }
            }
        } catch (e) {
            // Non-critical: local history vẫn hiển thị được
            console.warn('[Fitly] Could not load wardrobe items for clothing tabs:', e.message);
        }
    }

    // STEP 3: Inject SAMPLE_WARDROBE_ITEMS if wardrobe is empty
    if (state.recentClothing.length === 0 && window.SAMPLE_WARDROBE_ITEMS) {
        state.recentClothing = window.SAMPLE_WARDROBE_ITEMS.map(i => ({ ...i }));
    }

    refreshClothingHistoryViews();
}

function renderClothingHistory() {
    const grid = document.getElementById('clothing-history-grid');
    if (!grid) return;

    if (state.recentClothing.length === 0) {
        grid.innerHTML = `<div class="clothing-history-empty">${t('clothing_history.empty_message')}</div>`;
        return;
    }

    // STEP 1: Filter items by the active category tab
    // Items without a category default to 'top' (most common case for quick-selected items)
    const activeCategory = state.selectedCategory || 'top';
    const filteredClothing = activeCategory === 'all'
        ? state.recentClothing
        : state.recentClothing.filter(item => {
            const itemCategory = item.category || 'top';
            return itemCategory === activeCategory;
        });

    if (filteredClothing.length === 0) {
        grid.innerHTML = `<div class="clothing-history-empty">${t('clothing_history.empty_category') || 'Chưa có item nào trong danh mục này'}</div>`;
        return;
    }

    // STEP 2: Filter out hidden items and non-clothing images
    const visibleClothing = filteredClothing.filter(item => {
        const itemKey = item.id || item.imageUrl;
        if (hiddenClothingIds.has(itemKey)) return false;
        // FIX: Filter out non-clothing images (icons, SVGs, tiny placeholders)
        if (typeof window._isLikelyNonClothingImage === 'function' && window._isLikelyNonClothingImage(item)) return false;
        return true;
    });

    if (visibleClothing.length === 0) {
        grid.innerHTML = `<div class="clothing-history-empty">${t('clothing_history.empty_category') || 'Chưa có item nào trong danh mục này'}</div>`;
        return;
    }

    grid.innerHTML = visibleClothing.map(item => {
        const isSelected = state.selectedItems.some(i => i.imageUrl === item.imageUrl);
        const isSaved = item.saved;
        const hasSourceUrl = item.sourceUrl && item.sourceUrl.startsWith('http');
        const isLocalUpload = item.sourceType === 'local_upload';
        const isSample = item.isSample;
        const wasTried = hasItemBeenTried(item);
        const poseLabel = item.name || item.pose || t('clothing_history.default_pose');
        const sampleBadgeText = t('sample_badge', { default: 'Sample' });

        return `
            <div class="clothing-history-item ${isSelected ? 'selected' : ''} ${isSaved ? 'saved' : ''} ${hasSourceUrl ? 'has-source' : ''}"
                 data-id="${item.id || ''}"
                 data-url="${item.imageUrl}"
                 data-category="${item.category || ''}"
                 data-source-url="${item.sourceUrl || ''}"
                 data-sub-category="${item.subCategory || item.sub_category || ''}"
                 data-source-type="${item.sourceType || 'online'}"
                 data-cached-key="${item.cachedKey || item.id || ''}"
                 title="${isSaved ? t('clothing_history.saved_tooltip') : t('clothing_history.select_tooltip')}${hasSourceUrl ? ` • ${t('clothing_history.has_link_tooltip')}` : ''}${isLocalUpload ? ` • ${t('clothing_history.local_upload_tooltip')}` : ''}">
                <img src="${item.imageUrl}" alt="Clothing" loading="lazy"
                     referrerpolicy="no-referrer"
                     data-cache-key="${item.cachedKey || item.id || ''}">
                <div class="thumbnail-overlay">
                    <span class="thumbnail-label">${poseLabel}</span>
                    ${isSample ? `<span class="clothing-badge sample-badge" style="background:var(--color-primary); color:white; padding:2px 4px; border-radius:4px; font-size:10px; margin-left:4px; line-height:1;">${sampleBadgeText}</span>` : ''}
                </div>
                ${item.tryCount > 1 ? `<span class="clothing-try-count">×${item.tryCount}</span>` : ''}
                <button class="clothing-quick-try" data-action="quick-try" title="${t('clothing_history.quick_try_tooltip')}">
                    ✨ ${t('clothing_history.quick_try_button')}
                </button>
                <div class="clothing-item-actions">
                    ${wasTried ? `<button class="clothing-action-btn history-btn" data-action="history-detail" title="${t('clothing_history.view_try_history', { default: 'Xem chi tiết lịch sử thử' })}"><span class="material-symbols-outlined">history</span></button>` : ''}
                    ${hasSourceUrl ? `<button class="clothing-action-btn visit-btn" data-action="visit" title="${t('clothing_history.visit_product_page')}"><span class="material-symbols-outlined">open_in_new</span></button>` : ''}
                    ${!isSaved ? `<button class="clothing-action-btn save-btn" data-action="save" title="${t('clothing_history.save_to_collection')}">♥</button>` : ''}
                    <button class="clothing-action-btn delete-btn" data-action="delete" title="${t('delete')}">×</button>
                </div>
            </div>
        `;
    }).join('');

    cacheLocalUploadImages();

    // Keep outfit slots grid in sync when clothing history re-renders
    if (window.renderOutfitSlotsGrid) renderOutfitSlotsGrid();

    grid.querySelectorAll('img[data-cache-key]').forEach(img => {
        img.addEventListener('error', async function () {
            const clothingId = this.closest('.clothing-history-item')?.dataset?.id;

            // Retry 1: Thử load thumbnail từ chrome.storage (cơ chế mới phòng URL chết)
            if (clothingId && !this.dataset.thumbnailTried) {
                this.dataset.thumbnailTried = 'true';
                try {
                    const thumbStore = await chrome.storage.local.get('clothing_thumbnails');
                    const thumb = thumbStore.clothing_thumbnails?.[clothingId];
                    if (thumb && this.src !== thumb) {
                        this.src = thumb;
                        return; // return để đợi event (nếu error tiếp thì sẽ chạy xuống các retry sau)
                    }
                } catch (_thumbErr) {
                    // Non-critical: thumbnail fallback is best-effort
                }
            }

            const cacheKey = this.dataset.cacheKey;
            // Retry 2: thử load qua cache IndexedDB (cho local upload cũ)
            if (cacheKey && typeof loadCachedFallback === 'function' && !this.dataset.idbTried) {
                this.dataset.idbTried = 'true';
                loadCachedFallback(this, cacheKey);
            }
            // Retry 3: thử fetch qua background service worker (bypass CORS)
            else if (!this.dataset.retried && this.src && this.src.startsWith('http')) {
                this.dataset.retried = 'true';
                fetchImageViaBackground(this.src, this.dataset.sourceUrl || null).then(dataUrl => {
                    if (dataUrl) {
                        this.src = dataUrl;
                        this.style.opacity = '1';
                    }
                }).catch(() => { });
            }
        }, { once: false });
    });

    grid.querySelectorAll('.clothing-history-item').forEach(item => {
        item.addEventListener('click', (e) => {
            if (e.target.closest('.clothing-item-actions')) return;
            const url = item.dataset.url;
            let itemCategory = item.dataset.category;
            const sourceUrl = item.dataset.sourceUrl;
            const subCategory = item.dataset.subCategory;
            const id = item.dataset.id;
            const name = item.querySelector('.thumbnail-label')?.textContent || 'Item';
            // Resolve real category from wardrobe data if not set in dataset
            if (!itemCategory && id) {
                const cachedItem = state.recentClothing?.find(i => i.id === id);
                itemCategory = cachedItem?.category || null;
            }
            toggleClothingSelection({
                id: id || `item-${Date.now()}`,
                imageUrl: url,
                name,
                category: itemCategory || state.selectedCategory || 'top',
                sourceUrl,
                subCategory: subCategory || undefined,
                sub_category: subCategory || undefined,
            });
        });

        item.querySelectorAll('.clothing-action-btn, .clothing-quick-try').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const action = btn.dataset.action;
                const url = item.dataset.url;
                const id = item.dataset.id;
                const sourceUrl = item.dataset.sourceUrl;
                const localItem = state.recentClothing?.find((candidate) =>
                    (id && String(candidate.id) === String(id))
                    || candidate.imageUrl === url
                );

                if (action === 'delete') {
                    await deleteClothingFromHistory(id, url);
                } else if (action === 'save') {
                    await saveClothingToWardrobe(localItem || url);
                } else if (action === 'history-detail') {
                    await openClothingItemHistoryDetail(localItem || {
                        id: id || null,
                        imageUrl: url,
                        sourceUrl,
                        category: item.dataset.category || null,
                        name: item.querySelector('.thumbnail-label')?.textContent || 'Item',
                    });
                } else if (action === 'quick-try') {
                    const itemCategory = item.dataset.category;
                    const subCategory = item.dataset.subCategory;
                    await quickTryClothing(url, sourceUrl, {
                        category: itemCategory || undefined,
                        itemId: id || undefined,
                        subCategory: subCategory || undefined,
                    });
                } else if (action === 'visit' && sourceUrl) {
                    openProductPage(sourceUrl);
                }
            });
        });
    });
}

async function deleteClothingFromHistory(clothingId, imageUrl) {
    if (clothingId && clothingId.startsWith('sample-')) {
        await toggleHideClothingItem(clothingId, imageUrl);
    }

    // Capture originalUrl for comprehensive tombstoning
    const localItem = state.recentClothing.find(i => i.imageUrl === imageUrl || i.id === clothingId);
    const originalUrl = localItem?.originalUrl || localItem?.original_image_url || null;

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'DELETE_RECENT_CLOTHING',
            data: { clothingId, imageUrl, originalUrl }
        });
        if (response?.success) {
            if (state.clothingImage === imageUrl) state.clothingImage = null;
            await loadRecentClothing();
            updateUI();
            showToast(t('result_deleted'), 'success');
        }
    } catch (error) {
        console.error('Failed to delete clothing:', error);
        showToast(t('photo_delete_error'), 'error');
    }
}

async function saveClothingToWardrobe(imageUrl) {
    const localItem = (imageUrl && typeof imageUrl === 'object')
        ? imageUrl
        : _findTrackedRecentClothingMatch(_collectResolvedTrackedCandidates(imageUrl)) || {
            imageUrl,
        };
    const requestPayload = {
        imageUrl: localItem?.imageUrl || imageUrl,
        originalUrl: localItem?.originalUrl || localItem?.original_image_url || localItem?.imageUrl || imageUrl,
        sourceUrl: localItem?.sourceUrl || localItem?.source_url || null,
        name: localItem?.name || null,
        category: localItem?.category || null,
    };

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'SAVE_CLOTHING_TO_WARDROBE',
            data: requestPayload
        });
        if (response?.success) {
            await loadRecentClothing();
            if (window.updateUI) updateUI();
            const translatedDuplicate = typeof t === 'function' ? t('wardrobe_duplicate') : null;
            const duplicateMessage = (!translatedDuplicate || translatedDuplicate === 'wardrobe_duplicate')
                ? (typeof t === 'function' ? t('wardrobe_duplicate', { default: 'Ảnh này đã có trong tủ đồ rồi' }) : 'Ảnh này đã có trong tủ đồ rồi')
                : translatedDuplicate;
            showToast(response.duplicate ? duplicateMessage : t('saved_to_collection'), response.duplicate ? 'info' : 'success');
        } else {
            showToast(response?.error || t('save_error'), 'error');
        }
    } catch (error) {
        console.error('Failed to save clothing:', error);
        showToast(t('save_error'), 'error');
    }
}

async function quickTryClothing(imageUrl, sourceUrl = null, options = {}) {
    const isSelected = state.selectedItems.some(i => i.imageUrl === imageUrl);
    let resolvedOriginalUrl = options.originalUrl || null;
    if (!isSelected) {
        // STEP 1: Resolve the REAL category from wardrobe data, not state.selectedCategory
        // Priority: explicit option → cached wardrobe item → selected category tab → 'top'
        let resolvedCategory = options.category || null;
        let resolvedName = options.name || null;
        let resolvedSubCategory = options.subCategory || null;
        let resolvedId = options.itemId || `quick-${Date.now()}`;

        const cachedItem = state.recentClothing?.find(i =>
            i.imageUrl === imageUrl
            || (options.itemId && String(i.id) === String(options.itemId))
        );
        if (cachedItem) {
            resolvedCategory = resolvedCategory || cachedItem.category || null;
            resolvedName = resolvedName || cachedItem.name || null;
            resolvedSubCategory = resolvedSubCategory || cachedItem.subCategory || cachedItem.sub_category || null;
            resolvedId = cachedItem.id || resolvedId;
            resolvedOriginalUrl = resolvedOriginalUrl || cachedItem.originalUrl || cachedItem.original_image_url || null;
            sourceUrl = sourceUrl || cachedItem.sourceUrl || cachedItem.source_url || null;
        }

        // Final fallback — only use state.selectedCategory if item truly has no category
        if (!resolvedCategory || resolvedCategory === 'all' || resolvedCategory === 'unknown') {
            resolvedCategory = state.selectedCategory || 'top';
        }

        const success = toggleClothingSelection({
            id: resolvedId,
            imageUrl,
            name: resolvedName || getCategoryLabel(resolvedCategory) || t('quick_try_item'),
            category: resolvedCategory,
            sourceUrl,
            originalUrl: resolvedOriginalUrl || imageUrl,
            _originalUrl: resolvedOriginalUrl || imageUrl,
            subCategory: resolvedSubCategory || undefined,
            sub_category: resolvedSubCategory || undefined,
        });
        if (!success) return;
    }

    if (state.modelImage) {
        if (state.gemsBalance >= GEM_COST_STANDARD) {
            showToast(t('processing_try_on'), 'info');
            await processTryOn();
        } else {
            showToast(t('not_enough_gems'), 'error');
        }
    } else {
        showToast(t('select_photo_first'), 'warning');
    }
}

async function clearClothingHistory() {
    if (!confirm(t('clear_all_confirm') + '?')) return;
    try {
        await chrome.storage.local.remove('recent_clothing');
        state.recentClothing = [];
        state.clothingImage = null;
        refreshClothingHistoryViews({ includeWardrobe: true });
        updateUI();
        showToast(t('history_cleared'), 'success');
    } catch (error) {
        console.error('Failed to clear history:', error);
    }
}

/**
 * Toggle visibility of the outfit slots section based on mixMatchMode.
 * When mix-match is OFF, the "Chọn đồ phối" section is hidden.
 */
function _syncOutfitSlotsVisibility() {
    const section = document.getElementById('clothing-history-section');
    const bubbles = document.getElementById('selected-items-bubbles');

    const targets = [section, bubbles].filter(Boolean);

    targets.forEach(el => {
        if (state.mixMatchMode) {
            el.classList.remove('mix-match-hidden');
        } else {
            el.classList.add('mix-match-hidden');
        }
    });
}

function _syncMixMatchToggleUI(toggleBtn) {
    if (!toggleBtn) return;
    toggleBtn.classList.toggle('active', state.mixMatchMode);
    _syncOutfitSlotsVisibility();
}

function _getLocalStorage(keys) {
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.local.get(keys, (result) => {
                const runtimeError = chrome.runtime?.lastError;
                if (runtimeError) {
                    reject(runtimeError);
                    return;
                }
                resolve(result || {});
            });
        } catch (error) {
            reject(error);
        }
    });
}

function _setLocalStorage(items) {
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.local.set(items, () => {
                const runtimeError = chrome.runtime?.lastError;
                if (runtimeError) {
                    reject(runtimeError);
                    return;
                }
                resolve();
            });
        } catch (error) {
            reject(error);
        }
    });
}

/**
 * Initialize the mix-match toggle button.
 * Loads persisted state from chrome.storage.local.
 */
function initMixMatchToggle() {
    const toggleBtn = document.getElementById('mix-match-toggle');
    if (!toggleBtn) return;
    if (toggleBtn.dataset.initialized === 'true') return;

    toggleBtn.dataset.initialized = 'true';

    let userInteracted = false;
    _syncMixMatchToggleUI(toggleBtn);

    // DESIGN: Load persisted mix-match mode from storage.
    // Only apply if the user hasn't interacted yet (click wins over late hydration).
    _getLocalStorage(['fitly_mix_match_mode']).then((result) => {
        if (!userInteracted && result.fitly_mix_match_mode === true) {
            state.mixMatchMode = true;
            _syncMixMatchToggleUI(toggleBtn);
        }
    }).catch(() => {
        // Non-critical — default stays false
    });

    toggleBtn.addEventListener('click', () => {
        userInteracted = true;
        state.mixMatchMode = !state.mixMatchMode;

        // Reset continue styling mode khi toggle mix-match — hiện lại vùng upload
        if (!state.mixMatchMode && state.continueStylingMode) {
            state.continueStylingMode = false;
            const clothingContainer = document.getElementById('clothing-image-container');
            if (clothingContainer) clothingContainer.classList.remove('hidden');
        }

        _syncMixMatchToggleUI(toggleBtn);

        // Persist
        _setLocalStorage({ fitly_mix_match_mode: state.mixMatchMode }).catch((error) => {
            console.error('[Fitly] Failed to persist mix-match mode:', error);
        });

        // When switching to single mode and multiple items selected, keep only primary
        if (state.mixMatchMode) {
            // Khi bật chế độ phối đồ, giữ nguyên các item đã chọn (context preservation).
            saveSelectedItems();
            if (window.updateUI) updateUI();
            if (window.renderClothingHistory) renderClothingHistory();
            if (window.renderOutfitSlotsGrid) renderOutfitSlotsGrid();
            showToast(t('mix_match_on'), 'info');
        } else if (!state.mixMatchMode && state.selectedItems.length > 1) {
            const primary = state.selectedItems.find(i => i.imageUrl === state.clothingImage) || state.selectedItems[0];
            state.selectedItems = [primary];
            state.clothingImage = primary.imageUrl;
            state.clothingSourceUrl = primary.sourceUrl;
            saveSelectedItems();
            if (window.updateUI) updateUI();
            if (window.renderClothingHistory) renderClothingHistory();
            showToast(t('mix_match_off_kept_primary'), 'info');
        } else {
            const modeLabel = state.mixMatchMode ? t('mix_match_on') : t('mix_match_off');
            showToast(modeLabel, 'info');
        }
    });
}

// Expose ra window
window.toggleClothingSelection = toggleClothingSelection;
window.saveSelectedItems = saveSelectedItems;
window.loadSelectedItems = loadSelectedItems;
window.loadRecentClothing = loadRecentClothing;
window.markSelectedItemsMutation = markSelectedItemsMutation;
window.initMixMatchToggle = initMixMatchToggle;
window.renderClothingHistory = renderClothingHistory;
window.deleteClothingFromHistory = deleteClothingFromHistory;
window.saveClothingToWardrobe = saveClothingToWardrobe;
window.quickTryClothing = quickTryClothing;
window.clearClothingHistory = clearClothingHistory;
window.loadHiddenClothingIds = loadHiddenClothingIds;
window.toggleHideClothingItem = toggleHideClothingItem;
window.setPrimaryItem = setPrimaryItem;
window._normalizeTrackedUrl = _normalizeTrackedUrl;
window.markClothingAsTried = markClothingAsTried;
window.refreshTriedStateViews = refreshTriedStateViews;
window.isTrackedItemSavedToWardrobe = isTrackedItemSavedToWardrobe;

// FIX: Load tried-state from storage on module init.
// Previously this file used _syncTriedStateGlobals() which ran before loadHiddenClothingIds()
// hydrated the arrays from chrome.storage.local. After a sidebar reload or SW restart,
// triedTryOnContexts was empty → duplicate-try-on guard passed silently → gems charged twice.
// loadHiddenClothingIds() is async so we fire it and forget — callers that need the data
// synchronously (rare) will find window.triedTryOnContexts populated on next tick.
loadHiddenClothingIds().catch(err => {
    console.warn('[Fitly] loadHiddenClothingIds failed on init:', err?.message);
    // Even on failure, unblock the gate so processTryOn doesn't hang forever.
    if (_resolveTriedContextsReady) {
        _resolveTriedContextsReady();
        _resolveTriedContextsReady = null;
    }
});

// Expose hydration gate so processTryOn can await it.
window._triedContextsReadyPromise = _triedContextsReadyPromise;

/**
 * Set a selected item as the primary (hero) display image.
 * Called when user clicks a bubble to change which item is shown large.
 */
function setPrimaryItem(item) {
    if (!item || item.imageUrl === state.clothingImage) return; // Already primary

    state.clothingImage = item.imageUrl;
    state.clothingSourceUrl = item.sourceUrl;

    if (window.updateUI) updateUI();
    if (window.renderClothingHistory) renderClothingHistory();
    showToast(`${getCategoryLabel(item.category) || 'Item'} — đã đặt làm item chính`, 'info');
}

/**
 * Checks if a clothing item has been tried on before.
 * Uses combo-aware try contexts and implicit history from state.results.
 */
function hasItemBeenTried(imageUrl, options = {}) {
    const trackedCandidates = _collectResolvedTrackedCandidates(imageUrl);
    if (trackedCandidates.size === 0) return false;

    if (_hasExplicitTryContextForItem(trackedCandidates, options)) {
        return true;
    }

    if (_hasLegacyTryMarker(trackedCandidates, options)) {
        return true;
    }

    return hasSuccessfulTryOnResultForItem(trackedCandidates, options);
}

function _escapeHistoryHtml(value) {
    if (typeof window.escapeHtml === 'function') {
        return window.escapeHtml(value ?? '');
    }

    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _getHistoryTimestamp(result) {
    if (!result) return 0;

    if (typeof result.historyTimestamp === 'number' && Number.isFinite(result.historyTimestamp)) {
        return result.historyTimestamp;
    }

    if (typeof result.timestamp === 'number' && Number.isFinite(result.timestamp)) {
        return result.timestamp;
    }

    const candidate = result.completedAt || result.createdAt || result.completed_at || result.created_at || null;
    if (!candidate) return 0;

    const parsed = new Date(candidate).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
}

function _formatHistoryAbsoluteTime(result) {
    const ts = _getHistoryTimestamp(result);
    if (!ts) return t('clothing_history.unknown_time', { default: 'Không rõ thời gian' });

    try {
        return new Intl.DateTimeFormat('vi-VN', {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(new Date(ts));
    } catch (_error) {
        return new Date(ts).toLocaleString();
    }
}

function _formatHistoryRelativeTime(result) {
    const ts = _getHistoryTimestamp(result);
    if (!ts) return t('clothing_history.just_now', { default: 'Vừa xong' });

    if (typeof window.getTimeAgo === 'function') {
        return window.getTimeAgo(ts);
    }

    const diffMs = Math.max(0, Date.now() - ts);
    const diffMinutes = Math.round(diffMs / 60000);
    if (diffMinutes < 1) return t('clothing_history.just_now', { default: 'Vừa xong' });
    if (diffMinutes < 60) return `${diffMinutes} ${t('minutes', { default: 'phút' })} ${t('ago', { default: 'trước' })}`;

    const diffHours = Math.round(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} ${t('hours', { default: 'giờ' })} ${t('ago', { default: 'trước' })}`;

    const diffDays = Math.round(diffHours / 24);
    return `${diffDays} ${t('days', { default: 'ngày' })} ${t('ago', { default: 'trước' })}`;
}

function _formatHistoryQualityLabel(value) {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!normalized) return '';
    if (normalized === 'hd') return 'HD';
    if (normalized === 'standard') return t('quality_standard', { default: 'Standard' });
    if (normalized === 'edit') return t('edit', { default: 'Edit' });
    return normalized.toUpperCase();
}

function _formatHistoryModelLabel(result) {
    const rawModelUrl = result?.modelUrl || result?.model_image_url || '';
    if (!rawModelUrl) return '';
    if (rawModelUrl.startsWith('data:')) {
        return t('clothing_history.local_model_label', { default: 'Mẫu đã tải lên' });
    }

    try {
        const parsed = new URL(rawModelUrl);
        const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
        const readable = decodeURIComponent(lastSegment)
            .replace(/\.[^.]+$/, '')
            .replace(/[-_]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!readable) {
            return t('clothing_history.model_label_fallback', { default: 'Ảnh mẫu' });
        }

        const shortened = readable.length > 20 ? `${readable.slice(0, 20).trim()}…` : readable;
        return t('clothing_history.model_label', { default: `Mẫu ${shortened}` });
    } catch (_error) {
        return t('clothing_history.model_label_fallback', { default: 'Ảnh mẫu' });
    }
}

function _getHistoryImageCount(result) {
    const clothingUrls = Array.isArray(result?.clothingUrls)
        ? result.clothingUrls
        : Array.isArray(result?.clothing_urls)
            ? result.clothing_urls
            : Array.isArray(result?.clothing_image_urls)
                ? result.clothing_image_urls
                : [];
    const directUrl = result?.clothingUrl || result?.clothing_image_url || null;
    return new Set([...clothingUrls, directUrl].filter((url) => typeof url === 'string' && url)).size;
}

function getTryOnHistoryForClothingItem(target, options = {}) {
    const limit = Number.isFinite(options.limit) && options.limit > 0 ? options.limit : Infinity;
    const trackedCandidates = _collectResolvedTrackedCandidates(target);
    if (trackedCandidates.size === 0) return [];

    const resultPool = _getTryOnResultCandidates();
    if (resultPool.length === 0) return [];

    const seenKeys = new Set();
    const matchedResults = [];

    [...resultPool]
        .sort((a, b) => _getHistoryTimestamp(b) - _getHistoryTimestamp(a))
        .forEach((result) => {
            if (matchedResults.length >= limit) return;

            if (!_resultMatchesModelContext(result, options)) {
                return;
            }

            const resultVariants = _collectResultTrackedVariants(result);
            if (!_trackedVariantSetsOverlap(trackedCandidates, resultVariants)) {
                return;
            }

            const resultKey = String(result.tryonHistoryId || result.id || result.imageUrl || matchedResults.length);
            if (seenKeys.has(resultKey)) return;
            seenKeys.add(resultKey);

            matchedResults.push({
                ...result,
                historyKey: resultKey,
                historyTimestamp: _getHistoryTimestamp(result),
            });
        });

    return matchedResults;
}

function _buildClothingHistoryDetailModal() {
    const modal = document.createElement('div');
    modal.id = 'clothing-history-detail-modal';
    modal.className = 'item-history-detail-modal hidden';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = `
        <div class="item-history-detail-modal__backdrop" data-action="close"></div>
        <div class="item-history-detail-modal__sheet" role="dialog" aria-modal="true" aria-labelledby="item-history-detail-title">
            <button type="button" class="item-history-detail-modal__close" data-action="close" aria-label="${t('close', { default: 'Đóng' })}">
                <span class="material-symbols-outlined">close</span>
            </button>
            <div class="item-history-detail-modal__hero">
                <div class="item-history-detail-modal__preview">
                    <img id="item-history-detail-preview" src="" alt="" referrerpolicy="no-referrer">
                </div>
                <div class="item-history-detail-modal__summary">
                    <span class="item-history-detail-modal__eyebrow">${t('clothing_history.history_title', { default: 'Chi tiết lịch sử thử đồ' })}</span>
                    <h3 id="item-history-detail-title"></h3>
                    <p id="item-history-detail-meta" class="item-history-detail-modal__meta"></p>
                    <div id="item-history-detail-stats" class="item-history-detail-modal__stats"></div>
                </div>
            </div>
            <div id="item-history-detail-list" class="item-history-detail-modal__list"></div>
        </div>
    `;

    modal.addEventListener('click', (event) => {
        if (event.target?.dataset?.action === 'close') {
            closeClothingItemHistoryDetail();
            return;
        }

        const actionBtn = event.target.closest('[data-history-action]');
        if (!actionBtn) return;

        const resultKey = actionBtn.dataset.historyResultKey;
        if (!resultKey) return;

        const result = (window.__fitlyActiveClothingHistoryEntries || []).find((entry) => String(entry.historyKey) === String(resultKey));
        if (!result?.imageUrl) return;

        if (actionBtn.dataset.historyAction === 'preview') {
            if (typeof window.openImagePopup === 'function') {
                window.openImagePopup(result.imageUrl);
            } else {
                window.open(result.imageUrl, '_blank', 'noopener,noreferrer');
            }
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            closeClothingItemHistoryDetail();
        }
    });

    document.body.appendChild(modal);
    return modal;
}

function ensureClothingHistoryDetailModal() {
    return document.getElementById('clothing-history-detail-modal') || _buildClothingHistoryDetailModal();
}

function closeClothingItemHistoryDetail() {
    const modal = document.getElementById('clothing-history-detail-modal');
    if (!modal) return;

    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
    window.__fitlyActiveClothingHistoryEntries = [];
}

function _renderClothingHistoryDetailStats(entries, target) {
    if (!entries.length) {
        return `<span class="item-history-detail-modal__stat item-history-detail-modal__stat--empty">${t('clothing_history.history_empty', { default: 'Chưa có lần thử đồ nào được lưu cho item này.' })}</span>`;
    }

    const latestEntry = entries[0];
    const visibleCount = entries.length;
    const recordedTryCount = Number.isFinite(target?.tryCount) ? target.tryCount : 0;
    const countLabel = recordedTryCount > visibleCount
        ? t('clothing_history.history_recent_count', { default: `Hiển thị ${visibleCount}/${recordedTryCount} lượt gần nhất` })
        : t('clothing_history.history_count', { default: `${visibleCount} lượt thử` });

    return `
        <span class="item-history-detail-modal__stat">${countLabel}</span>
        <span class="item-history-detail-modal__stat">${t('clothing_history.last_try_at', { default: `Lần gần nhất ${_formatHistoryRelativeTime(latestEntry)}` })}</span>
    `;
}

function _renderClothingHistoryDetailEntries(entries, options = {}) {
    const showModelLabel = options.showModelLabel === true;
    if (!entries.length) {
        return `
            <div class="item-history-detail-modal__empty">
                <span class="material-symbols-outlined">history_toggle_off</span>
                <p>${t('clothing_history.history_empty_hint', { default: 'Khi item này được dùng để thử đồ, các kết quả sẽ hiện ở đây.' })}</p>
            </div>
        `;
    }

    return entries.map((entry, index) => {
        const historyTime = _formatHistoryRelativeTime(entry);
        const absoluteTime = _formatHistoryAbsoluteTime(entry);
        const qualityLabel = _formatHistoryQualityLabel(entry.quality);
        const gemsLabel = Number.isFinite(entry.gemsUsed)
            ? `${entry.gemsUsed} ${t('gems', { default: 'gems' })}`
            : '';
        const imageCount = _getHistoryImageCount(entry);
        const itemCountLabel = imageCount > 1
            ? t('clothing_history.items_applied', { default: `${imageCount} item phối cùng` })
            : t('clothing_history.single_item_applied', { default: '1 item' });

        const modelLabel = showModelLabel ? _formatHistoryModelLabel(entry) : '';
        const chips = [qualityLabel, gemsLabel, itemCountLabel, modelLabel].filter(Boolean);

        return `
            <article class="item-history-detail-entry" data-history-result-key="${_escapeHistoryHtml(entry.historyKey)}">
                <button type="button" class="item-history-detail-entry__thumb" data-history-action="preview" data-history-result-key="${_escapeHistoryHtml(entry.historyKey)}" title="${t('clothing_history.preview_result', { default: 'Mở ảnh kết quả' })}">
                    <img src="${_escapeHistoryHtml(entry.imageUrl || '')}" alt="${t('clothing_history.history_entry_alt', { default: `Kết quả lần thử ${index + 1}` })}" loading="lazy" referrerpolicy="no-referrer">
                </button>
                <div class="item-history-detail-entry__body">
                    <div class="item-history-detail-entry__topline">
                        <strong>${t('clothing_history.try_number', { default: `Lần thử #${index + 1}` })}</strong>
                        <span>${_escapeHistoryHtml(historyTime)}</span>
                    </div>
                    <div class="item-history-detail-entry__subline">${_escapeHistoryHtml(absoluteTime)}</div>
                    <div class="item-history-detail-entry__chips">
                        ${chips.map((chip) => `<span class="item-history-detail-entry__chip">${_escapeHistoryHtml(chip)}</span>`).join('')}
                    </div>
                </div>
            </article>
        `;
    }).join('');
}

async function openClothingItemHistoryDetail(target, options = {}) {
    const normalizedTarget = target && typeof target === 'object'
        ? target
        : _findTrackedRecentClothingMatch(_collectResolvedTrackedCandidates(target)) || {
            imageUrl: typeof target === 'string' ? target : '',
            name: t('selected_item.label', { default: 'Item' }),
        };

    if ((!Array.isArray(window.state?.results) || window.state.results.length === 0) && typeof window.loadResults === 'function') {
        try {
            await window.loadResults();
        } catch (_error) {
            // Best-effort only.
        }
    }

    const hasExplicitModel = Object.prototype.hasOwnProperty.call(options, 'modelImage')
        || Object.prototype.hasOwnProperty.call(options, 'modelUrl');
    const activeModelImage = hasExplicitModel
        ? (options.modelImage || options.modelUrl || null)
        : (window.state?.modelImage || null);
    const entries = getTryOnHistoryForClothingItem(normalizedTarget, {
        limit: 12,
        modelImage: activeModelImage,
    });
    const modal = ensureClothingHistoryDetailModal();
    const preview = modal.querySelector('#item-history-detail-preview');
    const titleEl = modal.querySelector('#item-history-detail-title');
    const metaEl = modal.querySelector('#item-history-detail-meta');
    const statsEl = modal.querySelector('#item-history-detail-stats');
    const listEl = modal.querySelector('#item-history-detail-list');

    const displayName = normalizedTarget?.name || getCategoryLabel(normalizedTarget?.category) || t('selected_item.label', { default: 'Item' });
    const categoryLabel = normalizedTarget?.category ? getCategoryLabel(normalizedTarget.category) : '';
    const ownershipLabel = normalizedTarget?.saved
        ? t('your_wardrobe', { default: 'Trong tủ đồ' })
        : t('clothing_history.unsaved_source', { default: 'Lịch sử gần đây' });

    if (preview) {
        preview.src = normalizedTarget?.imageUrl || '';
        preview.alt = displayName;
    }
    if (titleEl) titleEl.textContent = displayName;
    if (metaEl) metaEl.textContent = [categoryLabel, ownershipLabel].filter(Boolean).join(' • ');
    if (statsEl) statsEl.innerHTML = _renderClothingHistoryDetailStats(entries, normalizedTarget);
    if (listEl) {
        listEl.innerHTML = _renderClothingHistoryDetailEntries(entries, {
            showModelLabel: !activeModelImage,
        });
    }

    window.__fitlyActiveClothingHistoryEntries = entries;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
}

window.hasItemBeenTried = hasItemBeenTried;
window.getTryOnHistoryForClothingItem = getTryOnHistoryForClothingItem;
window.openClothingItemHistoryDetail = openClothingItemHistoryDetail;
window.closeClothingItemHistoryDetail = closeClothingItemHistoryDetail;
window.hasSuccessfulTryOnResultForItem = hasSuccessfulTryOnResultForItem;
window.isTrackedItemVisibleInHistory = isTrackedItemVisibleInHistory;
window.getDuplicateTryOnSelectionInfo = getDuplicateTryOnSelectionInfo;
window.shouldWarnBeforeRetryTryOn = shouldWarnBeforeRetryTryOn;
window.unmarkClothingAsTried = unmarkClothingAsTried;
