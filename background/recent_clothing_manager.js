/**
 * File: recent_clothing_manager.js
 * Purpose: Quản lý danh sách quần áo xem/thử đồ gần đây (Recent Clothing)
 * Layer: Application / Feature
 * * Data Contract:
 * - Exports: handleGetRecentClothing, handleSaveRecentClothing, handleDeleteRecentClothing
 */

import { demoState } from './ENVIRONMENT_CONFIG.js';
import { createThumbnailBase64 } from './image_compressor.js';
import { getAuthToken } from './auth_state_manager.js';
import { supabase } from '../extension/config.js';
import { handleAddToWardrobe } from './wardrobe_manager.js';

const LOCAL_DELETED_WARDROBE_URLS_KEY = 'fitly_deleted_wardrobe_urls';
const MAX_WARDROBE_TOMBSTONES = 200;
const LEGACY_CACHED_DATA_URL_DB_PREFIX_LENGTH = 500;

function normalizeTrackedUrl(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        return parsed.origin + parsed.pathname;
    } catch {
        return url;
    }
}

function collectTrackedUrlVariants(...values) {
    const variants = new Set();

    values.flat().forEach((value) => {
        if (typeof value !== 'string') return;
        const normalized = normalizeTrackedUrl(value);
        if (normalized) variants.add(normalized);
    });

    return variants;
}

function trackedVariantSetsOverlap(leftVariants, rightVariants) {
    if (!(leftVariants instanceof Set) || !(rightVariants instanceof Set)) return false;
    if (leftVariants.size === 0 || rightVariants.size === 0) return false;

    for (const candidate of leftVariants) {
        if (rightVariants.has(candidate)) return true;
    }

    return false;
}

function collectRecentClothingIdentityVariants(item = {}) {
    return collectTrackedUrlVariants(
        item.imageUrl,
        item.image_url,
        item.originalUrl,
        item.original_image_url,
        item._originalUrl,
        item.sourceUrl,
        item.source_url,
    );
}

function isWardrobeBackedItem(item = {}) {
    const id = item?.id ? String(item.id) : '';
    return item?.saved === true
        || Boolean(item?.storage_type)
        || Boolean(item?.image_hash)
        || Boolean(item?.original_image_url)
        || (Boolean(id) && !id.startsWith('clothing-') && !id.startsWith('capture-') && !id.startsWith('item-'));
}

function getRecentItemTimestamp(item = {}) {
    if (Number.isFinite(item.timestamp)) return item.timestamp;
    const createdAt = item.created_at || item.createdAt;
    if (createdAt) {
        const parsed = new Date(createdAt).getTime();
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
}

function mergeRecentClothingRecords(existing = {}, incoming = {}) {
    const incomingIsWardrobe = isWardrobeBackedItem(incoming);
    const existingIsWardrobe = isWardrobeBackedItem(existing);
    const primary = incomingIsWardrobe && !existingIsWardrobe ? incoming : existing;
    const secondary = primary === incoming ? existing : incoming;

    const imageUrl = primary.imageUrl || primary.image_url || secondary.imageUrl || secondary.image_url || '';
    const originalUrl = primary.originalUrl
        || primary.original_image_url
        || primary._originalUrl
        || secondary.originalUrl
        || secondary.original_image_url
        || secondary._originalUrl
        || imageUrl;
    const sourceUrl = primary.sourceUrl || primary.source_url || secondary.sourceUrl || secondary.source_url || '';
    const timestamp = Math.max(getRecentItemTimestamp(existing), getRecentItemTimestamp(incoming), Date.now());

    return {
        ...secondary,
        ...primary,
        id: primary.id || secondary.id,
        imageUrl,
        image_url: primary.image_url || primary.imageUrl || secondary.image_url || secondary.imageUrl || imageUrl,
        originalUrl,
        original_image_url: primary.original_image_url || primary.originalUrl || secondary.original_image_url || secondary.originalUrl || originalUrl,
        sourceUrl,
        source_url: primary.source_url || primary.sourceUrl || secondary.source_url || secondary.sourceUrl || sourceUrl,
        name: (primary.name && primary.name !== 'Item') ? primary.name : (secondary.name || primary.name || 'Item'),
        category: primary.category || secondary.category || null,
        subCategory: primary.subCategory || primary.sub_category || secondary.subCategory || secondary.sub_category || undefined,
        sub_category: primary.sub_category || primary.subCategory || secondary.sub_category || secondary.subCategory || undefined,
        sourceType: primary.sourceType || primary.source_type || secondary.sourceType || secondary.source_type || 'online',
        source_type: primary.source_type || primary.sourceType || secondary.source_type || secondary.sourceType || 'online',
        timestamp,
        tryCount: Math.max(Number(existing.tryCount) || 0, Number(incoming.tryCount) || 0),
        saved: Boolean(existing.saved || incoming.saved || incomingIsWardrobe || existingIsWardrobe),
        is_owned: primary.is_owned !== undefined ? primary.is_owned : secondary.is_owned,
        is_favorite: Boolean(primary.is_favorite || secondary.is_favorite),
        image_hash: primary.image_hash || secondary.image_hash || undefined,
        cachedKey: primary.cachedKey || primary.cached_key || secondary.cachedKey || secondary.cached_key || null,
    };
}

function findMatchingRecentClothingIndex(items, incoming) {
    if (!Array.isArray(items) || !incoming) return -1;

    const incomingId = incoming.id ? String(incoming.id) : '';
    const incomingHash = incoming.image_hash || incoming.imageHash || null;
    const incomingVariants = collectRecentClothingIdentityVariants(incoming);

    return items.findIndex(item => {
        if (!item) return false;
        if (incomingId && item.id && String(item.id) === incomingId) return true;
        if (incomingHash && (item.image_hash || item.imageHash) === incomingHash) return true;
        return trackedVariantSetsOverlap(incomingVariants, collectRecentClothingIdentityVariants(item));
    });
}

function dedupeRecentClothingItems(items = []) {
    const deduped = [];

    items.forEach(item => {
        if (!item) return;
        const matchIndex = findMatchingRecentClothingIndex(deduped, item);
        if (matchIndex >= 0) {
            deduped[matchIndex] = mergeRecentClothingRecords(deduped[matchIndex], item);
            return;
        }
        deduped.push(item);
    });

    return deduped;
}

function isDataImageUrl(url) {
    return typeof url === 'string' && /^data:image\//i.test(url.trim());
}

function isLegacyTruncatedDataImageUrl(url) {
    return isDataImageUrl(url) && url.endsWith('...');
}

function toLegacyTruncatedDataImageUrl(url) {
    if (!isDataImageUrl(url)) return null;
    if (url.length <= LEGACY_CACHED_DATA_URL_DB_PREFIX_LENGTH) return url;
    return `${url.substring(0, LEGACY_CACHED_DATA_URL_DB_PREFIX_LENGTH)}...`;
}

function matchesLegacyCachedDataUrl(dbUrl, candidateUrls, legacyCandidateUrls) {
    if (!dbUrl) return false;
    if (candidateUrls.includes(dbUrl) || legacyCandidateUrls.includes(dbUrl)) return true;
    if (!isLegacyTruncatedDataImageUrl(dbUrl)) return false;

    const dbPrefix = dbUrl.slice(0, -3);
    return candidateUrls.some(url => isDataImageUrl(url) && url.startsWith(dbPrefix));
}

/** Load tombstoned wardrobe image URLs (items user explicitly deleted) */
async function loadDeletedWardrobeUrls() {
    try {
        const data = await chrome.storage.local.get([LOCAL_DELETED_WARDROBE_URLS_KEY]);
        return new Set(data[LOCAL_DELETED_WARDROBE_URLS_KEY] || []);
    } catch (e) {
        return new Set();
    }
}

/** Persist a deleted wardrobe image URL to tombstone set */
async function addDeletedWardrobeUrl(imageUrl) {
    if (!imageUrl) return;
    try {
        const urls = await loadDeletedWardrobeUrls();
        urls.add(imageUrl);
        const arr = [...urls].slice(-MAX_WARDROBE_TOMBSTONES);
        await chrome.storage.local.set({ [LOCAL_DELETED_WARDROBE_URLS_KEY]: arr });
    } catch (e) {
        console.warn('[RecentClothing] Failed to persist deleted wardrobe URL:', e.message);
    }
}

export async function createClothingThumbnail(imageUrl) {
    if (!imageUrl || !imageUrl.startsWith('http')) return null;

    try {
        const response = await fetch(imageUrl, { headers: { 'Accept': 'image/*' } });
        if (!response.ok) return null;

        const blob = await response.blob();
        return await createThumbnailBase64(blob);
    } catch (e) {
        return null;
    }
}

export async function handleGetRecentClothing() {
    const data = await chrome.storage.local.get(['recent_clothing', 'demo_wardrobe']);
    let items = data.recent_clothing || [];

    // Load tombstoned URLs to prevent deleted items from resurrecting
    const deletedUrls = await loadDeletedWardrobeUrls();

    // Filter out tombstoned items from recent_clothing itself
    // Check both imageUrl and originalUrl against tombstones
    if (deletedUrls.size > 0) {
        items = items.filter(i => {
            const url = i.imageUrl || i.image_url;
            const origUrl = i.originalUrl || i.original_image_url;
            if (url && deletedUrls.has(url)) return false;
            if (origUrl && deletedUrls.has(origUrl)) return false;
            return true;
        });
    }

    items = dedupeRecentClothingItems(items);

    // [Domain:DataQuality] Filter out non-clothing images (icons, SVGs, tiny placeholders)
    // that may have been saved before the save-time guard was added
    items = items.filter(i => {
        const url = i.imageUrl || i.image_url || '';
        if (!url) return false;
        if (url.startsWith('data:image/svg')) return false;
        if (url.startsWith('data:') && url.length < 500) return false;
        if (url.startsWith('http')) {
            if (/\/favicon/i.test(url)) return false;
            if (/\/icon[s]?[\-\/_]/i.test(url)) return false;
            if (/\.svg(\?|$)/i.test(url)) return false;
            if (/\/sprite[s]?[\-\/_\.]/i.test(url)) return false;
            if (/\/logo[s]?[\-\/_\.]/i.test(url)) return false;
            if (/\/1x1[\-\/_\.]/i.test(url)) return false;
            if (/\/tracking[\-\/_\.]/i.test(url)) return false;
            if (/\/pixel[\-\/_\.]/i.test(url)) return false;
        }
        return true;
    });

    const wardrobeItems = data.demo_wardrobe || [];
    if (wardrobeItems.length > 0) {
        for (const wItem of wardrobeItems) {
            const url = wItem.image_url || wItem.imageUrl;
            const originalUrl = wItem.original_image_url || wItem.originalUrl || url;
            const sourceUrl = wItem.source_url || wItem.sourceUrl || '';
            // Skip if tombstoned (user previously deleted this item)
            if (url && deletedUrls.has(url)) continue;
            if (originalUrl && deletedUrls.has(originalUrl)) continue;

            const wardrobeEntry = {
                id: wItem.id,
                imageUrl: url,
                image_url: url,
                originalUrl,
                original_image_url: originalUrl,
                sourceUrl,
                source_url: sourceUrl,
                name: wItem.name || 'Item',
                category: wItem.category || null,
                subCategory: wItem.subCategory || wItem.sub_category || undefined,
                sub_category: wItem.subCategory || wItem.sub_category || undefined,
                sourceType: 'online',
                source_type: 'online',
                timestamp: wItem.created_at ? new Date(wItem.created_at).getTime() : Date.now(),
                tryCount: 0,
                saved: true,
                is_owned: wItem.is_owned,
                is_favorite: wItem.is_favorite,
                storage_type: wItem.storage_type,
                image_hash: wItem.image_hash,
            };

            const matchIndex = findMatchingRecentClothingIndex(items, wardrobeEntry);
            if (matchIndex >= 0) {
                items[matchIndex] = mergeRecentClothingRecords(items[matchIndex], wardrobeEntry);
                continue;
            }

            items.push(wardrobeEntry);
        }
    }

    items = dedupeRecentClothingItems(items);

    if (items.length === 0) {
        items = demoState.recentClothing;
    }

    return { success: true, items };
}

export async function handleSaveRecentClothing(data) {
    // [Domain:DataQuality] GUARD: Reject images that are clearly not clothing
    // (icons, favicons, SVGs, tiny placeholders) to prevent junk in wardrobe
    const imageUrl = data?.imageUrl || '';
    if (!imageUrl) return { success: false, error: 'No image URL' };
    if (imageUrl.startsWith('data:image/svg')) return { success: false, error: 'SVG not valid clothing' };
    if (imageUrl.startsWith('data:') && imageUrl.length < 500) return { success: false, error: 'Image too small' };
    if (imageUrl.startsWith('http')) {
        const NON_CLOTHING_PATTERNS = [
            /\/favicon/i, /\/icon[s]?[\-\/_]/i, /\.svg(\?|$)/i,
            /\/sprite[s]?[\-\/_\.]/i, /\/logo[s]?[\-\/_\.]/i,
            /\/badge[s]?[\-\/_\.]/i, /\/pixel[\-\/_\.]/i,
            /\/spacer[\-\/_\.]/i, /\/blank[\-\/_\.]/i,
            /\/1x1[\-\/_\.]/i, /\/tracking[\-\/_\.]/i,
        ];
        if (NON_CLOTHING_PATTERNS.some(p => p.test(imageUrl))) {
            return { success: false, error: 'Non-clothing image detected' };
        }
    }

    const storage = await chrome.storage.local.get('recent_clothing');
    let recentClothing = dedupeRecentClothingItems(storage.recent_clothing || []);
    const incomingOriginalUrl = data.originalUrl || data.original_image_url || data.imageUrl;

    const incomingRecord = {
        id: data.id,
        imageUrl: data.imageUrl,
        image_url: data.imageUrl,
        originalUrl: incomingOriginalUrl,
        original_image_url: incomingOriginalUrl,
        sourceUrl: data.sourceUrl || data.source_url || null,
        source_url: data.sourceUrl || data.source_url || null,
        name: data.name || null,
        category: data.category || null,
        sourceType: data.sourceType || null,
        cachedKey: data.cachedKey || null,
        saved: !!data.saved,
    };

    const existingIndex = findMatchingRecentClothingIndex(recentClothing, incomingRecord);
    if (existingIndex >= 0) {
        const exists = recentClothing[existingIndex];
        recentClothing.splice(existingIndex, 1);
        const merged = mergeRecentClothingRecords(exists, incomingRecord);
        merged.timestamp = Date.now();
        merged.tryCount = (exists.tryCount || 1) + 1;
        merged.saved = Boolean(exists.saved || data.saved);
        if (!merged.name && data.sourceUrl && !data.sourceUrl.startsWith('data:') && !data.sourceUrl.startsWith('blob:')) {
            try {
                const hostname = new URL(data.sourceUrl).hostname.replace(/^www\./, '');
                // Skip aggregator domains — they're not useful source names
                const _AGGREGATORS = ['google.', 'gstatic.com', 'pinterest.', 'bing.com', 'yandex.', 'facebook.com', 'instagram.com'];
                if (!_AGGREGATORS.some(agg => hostname.includes(agg))) {
                    merged.name = hostname;
                }
            } catch (_urlErr) {
                // Invalid URL format — name stays empty, fallback to 'Item'
            }
        }
        if (!merged.category && data.category) {
            merged.category = data.category;
        }
        recentClothing.unshift(merged);
    } else {
        const isLocalUpload = data.imageUrl?.startsWith('data:') || data.imageUrl?.startsWith('blob:');

        let name = data.name;
        if (!name && data.sourceUrl && !data.sourceUrl.startsWith('data:') && !data.sourceUrl.startsWith('blob:')) {
            try {
                const hostname = new URL(data.sourceUrl).hostname.replace(/^www\./, '');
                // Skip aggregator domains — they're not useful source names
                const _AGGREGATORS = ['google.', 'gstatic.com', 'pinterest.', 'bing.com', 'yandex.', 'facebook.com', 'instagram.com'];
                if (!_AGGREGATORS.some(agg => hostname.includes(agg))) {
                    name = hostname;
                }
            } catch (_urlErr) {
                // Invalid URL format — name stays empty, fallback to 'Item'
            }
        }

        const newItemId = 'clothing-' + Date.now();

        recentClothing.unshift({
            id: newItemId,
            imageUrl: data.imageUrl,
            originalUrl: incomingOriginalUrl,
            sourceUrl: data.sourceUrl,
            name: name || 'Item',
            category: data.category || null,
            sourceType: data.sourceType || (isLocalUpload ? 'local_upload' : 'online'),
            cachedKey: data.cachedKey || null,
            timestamp: Date.now(),
            tryCount: 1,
            saved: !!data.saved,
        });

        if (data.imageUrl && data.imageUrl.startsWith('http')) {
            setTimeout(async () => {
                try {
                    const thumb = await createClothingThumbnail(data.imageUrl);
                    if (thumb) {
                        const thumbStore = await chrome.storage.local.get('clothing_thumbnails');
                        const thumbnails = thumbStore.clothing_thumbnails || {};
                        thumbnails[newItemId] = thumb;
                        const keys = Object.keys(thumbnails);
                        if (keys.length > 20) {
                            const oldestKey = keys.reduce((a, b) => thumbnails[a].timestamp < thumbnails[b].timestamp ? a : b);
                            delete thumbnails[oldestKey];
                        }
                        await chrome.storage.local.set({ clothing_thumbnails: thumbnails });
                    }
                } catch (thumbErr) {
                    console.warn('[handleSaveRecentClothing] Background thumbnail creation failed:', thumbErr.message);
                }
            }, 0);
        }
    }

    if (recentClothing.length > 30) {
        recentClothing = recentClothing.slice(0, 30);
    }

    try {
        await chrome.storage.local.set({ recent_clothing: recentClothing });
        return { success: true };
    } catch (error) {
        return { success: false, error: 'Quota exceeded' };
    }
}

export async function handleDeleteRecentClothing(data) {
    // STEP 1: Xóa khỏi recent_clothing (local storage)
    // Also capture originalUrl from the item being deleted for comprehensive tombstoning
    const storage = await chrome.storage.local.get('recent_clothing');
    let recentClothing = storage.recent_clothing || [];
    const deletedItem = recentClothing.find(item => item.imageUrl === data.imageUrl);
    const originalUrl = deletedItem?.originalUrl || data.originalUrl || null;
    recentClothing = recentClothing.filter(item => item.imageUrl !== data.imageUrl);
    await chrome.storage.local.set({ recent_clothing: recentClothing });

    // STEP 2: Xóa khỏi demo_wardrobe cache (ngăn item tái xuất hiện khi merge)
    const wardrobeStorage = await chrome.storage.local.get('demo_wardrobe');
    let demoWardrobe = wardrobeStorage.demo_wardrobe || [];
    const beforeLen = demoWardrobe.length;
    demoWardrobe = demoWardrobe.filter(item => {
        const url = item.image_url || item.imageUrl;
        const origUrl = item.original_image_url || item.originalUrl;
        return url !== data.imageUrl && url !== originalUrl
            && origUrl !== data.imageUrl && origUrl !== originalUrl;
    });
    if (demoWardrobe.length !== beforeLen) {
        await chrome.storage.local.set({ demo_wardrobe: demoWardrobe });
    }

    // STEP 3: Xóa khỏi Supabase DB — by id OR by image_url fallback
    let dbDeleted = false;
    try {
        const token = await getAuthToken();
        if (token) {
            // 3a: Delete by UUID id if available
            if (data.clothingId && !data.clothingId.startsWith('clothing-') && !data.clothingId.startsWith('wardrobe-')) {
                const { error } = await supabase
                    .from('wardrobe_items')
                    .delete()
                    .eq('id', data.clothingId);
                if (error) {
                    console.warn('[Fitly] Failed to delete wardrobe item by id:', error.message);
                } else {
                    dbDeleted = true;
                    console.log('[Fitly] ✅ Wardrobe item deleted from DB by id:', data.clothingId);
                }
            }

            // 3b: FALLBACK — also delete by image_url to catch items with local prefix id
            // This handles the case where recent_clothing has 'clothing-XXX' id but
            // the same image exists in wardrobe_items table with a different UUID.
            if (!dbDeleted && data.imageUrl) {
                const urlsToDelete = [data.imageUrl];
                if (originalUrl && originalUrl !== data.imageUrl) urlsToDelete.push(originalUrl);

                const { data: matches, error: findErr } = await supabase
                    .from('wardrobe_items')
                    .select('id, image_url')
                    .in('image_url', urlsToDelete);

                let ids = (!findErr && matches && matches.length > 0)
                    ? matches.map(m => m.id)
                    : [];

                // Compatibility path for legacy cached fallback records that were incorrectly
                // persisted to DB as truncated data URLs ("data:image...").
                if (ids.length === 0) {
                    const legacyCandidateUrls = urlsToDelete
                        .map(toLegacyTruncatedDataImageUrl)
                        .filter(Boolean);
                    const tokenData = await chrome.storage.local.get('user');
                    const userId = tokenData.user?.id;

                    if (userId && legacyCandidateUrls.length > 0) {
                        const { data: cachedItems, error: cachedErr } = await supabase
                            .from('wardrobe_items')
                            .select('id, image_url, storage_type')
                            .eq('user_id', userId)
                            .eq('storage_type', 'cached');

                        if (!cachedErr && cachedItems?.length > 0) {
                            ids = cachedItems
                                .filter(item => matchesLegacyCachedDataUrl(
                                    item.image_url,
                                    urlsToDelete,
                                    legacyCandidateUrls
                                ))
                                .map(item => item.id);
                        }
                    }
                }

                if (ids.length > 0) {
                    const { error: delErr } = await supabase
                        .from('wardrobe_items')
                        .delete()
                        .in('id', ids);
                    if (!delErr) {
                        dbDeleted = true;
                        console.log('[Fitly] ✅ Wardrobe item deleted from DB by image_url:', ids);
                    } else {
                        console.warn('[Fitly] Failed to delete wardrobe item by image_url:', delErr.message);
                    }
                }
            }
        }
    } catch (e) {
        console.warn('[Fitly] Non-critical: failed to delete from Supabase:', e.message);
    }

    // STEP 4: Persist tombstone — prevent resurrection when demo_wardrobe is reloaded from cloud
    // Tombstone BOTH the current imageUrl AND originalUrl for comprehensive coverage
    if (data.imageUrl) {
        await addDeletedWardrobeUrl(data.imageUrl);
    }
    if (originalUrl && originalUrl !== data.imageUrl) {
        await addDeletedWardrobeUrl(originalUrl);
    }

    return { success: true, dbDeleted };
}

/**
 * handleDeleteWardrobeItem - Xoá trực tiếp wardrobe item từ Supabase DB + Storage
 * Input: { itemId: string (UUID) }
 * Output: { success: boolean, error?: string }
 *
 * Flow:
 * 1. Lấy item info từ DB (để biết image_url → storage path)
 * 2. Xoá record từ wardrobe_items table
 * 3. Xoá file ảnh từ Storage bucket
 * 4. Xoá khỏi demo_wardrobe local cache
 */
export async function handleDeleteWardrobeItem(data) {
    if (!data.itemId) {
        return { success: false, error: 'Item ID is required' };
    }

    try {
        const token = await getAuthToken();
        if (!token) {
            return { success: false, error: 'Not authenticated' };
        }

        // STEP 1: Get item to find storage path
        const { data: item, error: fetchErr } = await supabase
            .from('wardrobe_items')
            .select('id, image_url')
            .eq('id', data.itemId)
            .single();

        if (fetchErr) {
            console.warn('[Fitly] Could not fetch wardrobe item for delete:', fetchErr.message);
            // Still try to delete the record even if we can't get storage path
        }

        // STEP 2: Delete DB record
        const { error: deleteErr } = await supabase
            .from('wardrobe_items')
            .delete()
            .eq('id', data.itemId);

        if (deleteErr) {
            console.error('[Fitly] Failed to delete wardrobe item from DB:', deleteErr.message);
            return { success: false, error: deleteErr.message };
        }

        console.log('[Fitly] ✅ Wardrobe item deleted from DB:', data.itemId);

        // STEP 3: Delete from Storage (best-effort, non-blocking)
        if (item?.image_url) {
            try {
                const url = new URL(item.image_url);
                const pathParts = url.pathname.split('/storage/v1/object/public/users/');
                if (pathParts.length > 1) {
                    const storagePath = pathParts[1];
                    await supabase.storage.from('users').remove([storagePath]);
                    console.log('[Fitly] ✅ Storage file deleted:', storagePath);
                }
            } catch (storageErr) {
                // Non-critical: DB record already deleted
                console.warn('[Fitly] Could not delete storage file:', storageErr.message);
            }
        }

        // STEP 4: Also remove from demo_wardrobe local cache
        const wardrobeStorage = await chrome.storage.local.get('demo_wardrobe');
        let demoWardrobe = wardrobeStorage.demo_wardrobe || [];
        const localItem = demoWardrobe.find(w => w.id === data.itemId) || null;
        const beforeLen = demoWardrobe.length;
        demoWardrobe = demoWardrobe.filter(w => w.id !== data.itemId);
        if (demoWardrobe.length !== beforeLen) {
            await chrome.storage.local.set({ demo_wardrobe: demoWardrobe });
        }

        // Persist URL tombstone — prevent resurrection when wardrobe reloads from cloud
        if (item?.image_url) {
            await addDeletedWardrobeUrl(item.image_url);
        }
        if (localItem?.image_url && localItem.image_url !== item?.image_url) {
            await addDeletedWardrobeUrl(localItem.image_url);
        }
        if (localItem?.original_image_url && localItem.original_image_url !== item?.image_url) {
            await addDeletedWardrobeUrl(localItem.original_image_url);
        }

        return { success: true };
    } catch (error) {
        console.error('[Fitly] Exception in handleDeleteWardrobeItem:', error);
        return { success: false, error: error.message };
    }
}

/**
 * handleSaveClothingToWardrobe - Lưu một món đồ từ recent clothing vào wardrobe
 * Input: { imageUrl, sourceUrl, name, category }
 * Output: { success } hoặc { success: false, error }
 *
 * Flow:
 * 1. Gọi handleAddToWardrobe để thêm vào wardrobe
 * 2. Mark item trong recent clothing là đã saved
 */
export async function handleSaveClothingToWardrobe(data) {
    if (!data.imageUrl) {
        return { success: false, error: 'Image URL is required' };
    }

    const result = await handleAddToWardrobe({
        image_url: data.imageUrl,
        original_image_url: data.originalUrl || data.imageUrl,
        source_url: data.sourceUrl,
        name: data.name || 'Saved Item',
        category: data.category || 'other',
        storage_type: 'external',
    });

    if (result.success) {
        // Mark as saved trong recent clothing
        const storage = await chrome.storage.local.get('recent_clothing');
        let recentClothing = storage.recent_clothing || [];
        const targetVariants = collectTrackedUrlVariants(
            data.imageUrl,
            data.originalUrl,
            data.sourceUrl,
            result.item?.image_url,
            result.item?.imageUrl,
            result.item?.original_image_url,
            result.item?.originalUrl,
            result.item?.source_url,
            result.item?.sourceUrl,
        );

        recentClothing = recentClothing.map(item => {
            if (trackedVariantSetsOverlap(targetVariants, collectRecentClothingIdentityVariants(item))) {
                return {
                    ...item,
                    saved: true,
                    originalUrl: item.originalUrl || data.originalUrl || data.imageUrl,
                };
            }
            return item;
        });

        await chrome.storage.local.set({ recent_clothing: recentClothing });
    }

    return result;
}
