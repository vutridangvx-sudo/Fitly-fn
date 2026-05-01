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
        item.sourceUrl,
        item.source_url,
    );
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

    const wardrobeItems = data.demo_wardrobe || [];
    if (wardrobeItems.length > 0) {
        // Dedup by BOTH URL AND ID to prevent duplicates when image URLs differ
        // (e.g., external URL in recent_clothing vs Supabase Storage URL in wardrobe)
        const existingUrls = new Set(
            items.flatMap(i => [
                i.imageUrl || i.image_url,
                i.originalUrl || i.original_image_url || null,
                i.sourceUrl || i.source_url || null,
            ].filter(Boolean))
        );
        const existingIds = new Set(
            items.map(i => i.id).filter(Boolean)
        );
        for (const wItem of wardrobeItems) {
            const url = wItem.image_url || wItem.imageUrl;
            const originalUrl = wItem.original_image_url || wItem.originalUrl || url;
            const sourceUrl = wItem.source_url || '';
            // Skip if tombstoned (user previously deleted this item)
            if (url && deletedUrls.has(url)) continue;
            // Skip if ID already exists (strongest dedup — same DB record)
            if (wItem.id && existingIds.has(wItem.id)) continue;
            // Skip if URL already exists
            if (url && (existingUrls.has(url) || existingUrls.has(originalUrl))) continue;
            // Skip if sourceUrl matches an existing item (same product page = same item)
            if (sourceUrl && sourceUrl.startsWith('http') && existingUrls.has(sourceUrl)) continue;
            items.push({
                id: wItem.id,
                imageUrl: url,
                originalUrl,
                sourceUrl,
                name: wItem.name || 'Item',
                category: wItem.category || null,
                sourceType: 'online',
                timestamp: wItem.created_at ? new Date(wItem.created_at).getTime() : Date.now(),
                tryCount: 0,
                saved: true,
            });
            existingUrls.add(url);
            if (originalUrl) existingUrls.add(originalUrl);
            if (sourceUrl) existingUrls.add(sourceUrl);
            if (wItem.id) existingIds.add(wItem.id);
        }
    }

    if (items.length === 0) {
        items = demoState.recentClothing;
    }

    return { success: true, items };
}

export async function handleSaveRecentClothing(data) {
    const storage = await chrome.storage.local.get('recent_clothing');
    let recentClothing = storage.recent_clothing || [];
    const incomingOriginalUrl = data.originalUrl || data.imageUrl;

    const exists = recentClothing.find(item =>
        item.imageUrl === data.imageUrl
        || (item.originalUrl && item.originalUrl === incomingOriginalUrl)
    );
    if (exists) {
        recentClothing = recentClothing.filter(item =>
            item.id !== exists.id
        );
        exists.imageUrl = data.imageUrl;
        exists.originalUrl = incomingOriginalUrl;
        exists.timestamp = Date.now();
        exists.tryCount = (exists.tryCount || 1) + 1;
        if (!exists.name && data.sourceUrl && !data.sourceUrl.startsWith('data:') && !data.sourceUrl.startsWith('blob:')) {
            try {
                const hostname = new URL(data.sourceUrl).hostname.replace(/^www\./, '');
                // Skip aggregator domains — they're not useful source names
                const _AGGREGATORS = ['google.', 'gstatic.com', 'pinterest.', 'bing.com', 'yandex.', 'facebook.com', 'instagram.com'];
                if (!_AGGREGATORS.some(agg => hostname.includes(agg))) {
                    exists.name = hostname;
                }
            } catch (_urlErr) {
                // Invalid URL format — name stays empty, fallback to 'Item'
            }
        }
        if (!exists.category && data.category) {
            exists.category = data.category;
        }
        recentClothing.unshift(exists);
    } else {
        const isLocalUpload = data.imageUrl.startsWith('data:') || data.imageUrl.startsWith('blob:');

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
