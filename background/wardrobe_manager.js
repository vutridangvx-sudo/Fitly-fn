/**
 * File: wardrobe_manager.js
 * Purpose: Quản lý logic thêm, bớt, đọc dữ liệu tủ đồ (Wardrobe items) từ Local Storage hoặc Supabase
 * Layer: Application / Feature
 *
 * Data Contract:
 * - Exports: handleAddToWardrobe, handleGetWardrobe
 *
 * Special routing:
 * - data.category === 'outfit' → lưu vào saved_outfits (không phải wardrobe_items)
 *   Dùng cho ảnh người mẫu toàn thân được thêm từ web làm "Outfit inspiration"
 */

import { supabase } from '../extension/config.js';
import { isDemoMode, isGuestMode, getAuthToken } from './auth_state_manager.js';
import { quotaAwareWardrobeWrite } from './storage_quota_manager.js';
import { MOCK_USER, demoState } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';
import { handleSaveOutfit } from './outfit_manager.js';
import { handleFetchImage } from './fetch_image_proxy_bypass_cors.js';
import { generateImageHash, generatePixelHash, createThumbnailBase64 } from './image_compressor.js';

const STORAGE_TYPE_EXTERNAL = 'external';
const STORAGE_TYPE_SUPABASE = 'supabase';
const STORAGE_TYPE_CACHED = 'cached';

function isDataImageUrl(url) {
    return typeof url === 'string' && /^data:image\//i.test(url.trim());
}

function isHttpImageUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

function isLegacyTruncatedDataImageUrl(url) {
    return isDataImageUrl(url) && url.endsWith('...');
}

function normalizeStorageType(storageType, fallback = STORAGE_TYPE_EXTERNAL) {
    if (storageType === STORAGE_TYPE_EXTERNAL || storageType === STORAGE_TYPE_SUPABASE || storageType === STORAGE_TYPE_CACHED) {
        return storageType;
    }
    if (storageType === 'uploaded') return STORAGE_TYPE_SUPABASE;
    if (storageType === 'uploaded_fallback') return STORAGE_TYPE_CACHED;
    return fallback;
}

async function resolveExternalImageSnapshot(imageUrl, sourceUrl) {
    if (!isHttpImageUrl(imageUrl)) return null;

    const result = await handleFetchImage({
        imageUrl,
        sourceUrl: sourceUrl || null,
    });

    if (result?.success && result.dataUrl) {
        return result.dataUrl;
    }

    return null;
}

export async function handleAddToWardrobe(data) {
    const demoMode = await isDemoMode();
    const imageUrl = typeof data?.image_url === 'string' ? data.image_url.trim() : '';
    const requestedStorageType = typeof data?.storage_type === 'string' ? data.storage_type : '';
    const normalizedStorageType = normalizeStorageType(requestedStorageType, STORAGE_TYPE_EXTERNAL);
    const originalImageUrl = data?.original_image_url || data?.originalUrl || imageUrl || null;

    // STEP 0: Block guest user (chưa đăng nhập thực sự) — không phải demo mode cố ý
    if (demoMode) {
        const guest = await isGuestMode();
        if (guest) {
            console.warn('[Fitly] Blocked: guest user tried to add to wardrobe without login.');
            return { success: false, error: 'Cần đăng nhập để lưu vào tủ đồ', requireLogin: true };
        }
    }

    // STEP 1: Nếu user chọn category "outfit" → lưu vào saved_outfits, không vào wardrobe_items
    // Dùng cho ảnh người mẫu toàn thân / lookbook từ web
    if (data.category === 'outfit') {
        const result = await handleSaveOutfit({
            name: data.name || null,
            result_image_url: imageUrl,
            clothing_image_url: null,
            model_image_url: null,
            source_type: 'external',
            source_url: data.source_url || null,
        });
        // Tag response để modal biết đây là outfit (không phải wardrobe item)
        return { ...result, savedAsOutfit: true };
    }

    const shouldCreateStableSnapshot = Boolean(data?.category)
        && (isDataImageUrl(imageUrl) || requestedStorageType === STORAGE_TYPE_EXTERNAL);

    if (shouldCreateStableSnapshot) {
        const snapshotBase64 = isDataImageUrl(imageUrl)
            ? imageUrl
            : await resolveExternalImageSnapshot(imageUrl, data?.source_url || null);

        if (snapshotBase64) {
            const uploadedResult = await handleUploadClothingToWardrobe({
                base64Image: snapshotBase64,
                name: data.name,
                category: data.category,
                sourceUrl: data.source_url || '',
                storageType: STORAGE_TYPE_SUPABASE,
                originalImageUrl,
            });

            if (uploadedResult?.success || uploadedResult?.requireLogin) {
                return uploadedResult;
            }

            if (isDataImageUrl(imageUrl)) {
                return uploadedResult;
            }
        }
    }

    // STEP 2: Demo mode → in-memory + local storage
    if (demoMode) {
        const isOwned = data.is_owned !== undefined
            ? Boolean(data.is_owned)
            : (normalizedStorageType === STORAGE_TYPE_SUPABASE);
        const newItem = {
            id: 'wardrobe-' + Date.now(),
            user_id: MOCK_USER.id,
            image_url: imageUrl,
            name: data.name || 'New Item',
            category: data.category || 'other',
            source_url: data.source_url,
            storage_type: normalizedStorageType,
            original_image_url: originalImageUrl,
            is_owned: isOwned,
            created_at: new Date().toISOString(),
        };

        const storage = await chrome.storage.local.get(['demo_wardrobe', 'demo_data_initialized']);
        let wardrobe = storage.demo_data_initialized
            ? (storage.demo_wardrobe || [])
            : (storage.demo_wardrobe || []);

        // FIX (duplicate prevention): Normalize CDN URLs by stripping query strings before
        // dedup comparison. Same image served via different CDN params should not create
        // duplicate entries.
        const normalizeUrl = (url) => {
            if (!url || !url.startsWith('http')) return url;
            try {
                const parsed = new URL(url);
                return parsed.origin + parsed.pathname;
            } catch {
                return url;
            }
        };
        const normalizedImageUrl = normalizeUrl(imageUrl);
        const normalizedOriginalUrl = normalizeUrl(originalImageUrl);

        const exists = wardrobe.find(item => {
            if (!item) return false;
            if (normalizeUrl(item.image_url) === normalizedImageUrl) return true;
            if (normalizedOriginalUrl && normalizeUrl(item.original_image_url) === normalizedOriginalUrl) return true;
            return false;
        });
        if (exists) {
            return { success: true, item: exists, duplicate: true, message: 'Đã có trong tủ đồ' };
        }

        wardrobe.unshift(newItem);
        // FIX (HIGH #7): Use quota-aware write to prevent storage exhaustion.
        // quotaAwareWardrobeWrite evicts LRU base64-cached items before writing.
        const writeResult = await quotaAwareWardrobeWrite(wardrobe);
        if (!writeResult.success) {
            // Item not in wardrobe; report quota error so UI can surface it
            return { success: false, error: writeResult.error, quotaExceeded: true };
        }
        demoState.wardrobe = wardrobe;

        log('[Fitly] Added to wardrobe (demo):', newItem.name, 'Total:', wardrobe.length, '| evicted:', writeResult.evictedCount);
        return { success: true, item: newItem };
    }

    // STEP 3: Authenticated → Supabase
    try {
        const token = await getAuthToken();
        if (!token) {
            return { success: false, error: 'Cần đăng nhập để lưu vào tủ đồ' };
        }

        const tokenData = await chrome.storage.local.get('user');
        const userId = tokenData.user?.id;

        if (!userId) {
            return { success: false, error: 'Không tìm thấy thông tin người dùng' };
        }

        // Dedup: check both image_url AND original_image_url
        let existing = null;
        const { data: urlMatch } = await supabase
            .from('wardrobe_items')
            .select('id, image_url, original_image_url, name')
            .eq('image_url', imageUrl)
            .maybeSingle();
        existing = urlMatch;

        // FIX (HIGH #6): The previous fallback queried wardrobe_items.image_url = originalImageUrl,
        // but originalImageUrl is stored in the original_image_url column (not image_url).
        // This made the fallback check always fail — users could save the same item twice
        // under different CDN URLs.
        // NOTE: original_image_url column must exist in wardrobe_items table.
        // Run this SQL if the column doesn't exist:
        //   ALTER TABLE wardrobe_items ADD COLUMN IF NOT EXISTS original_image_url TEXT;
        if (!existing && originalImageUrl && originalImageUrl !== imageUrl) {
            const { data: origMatch } = await supabase
                .from('wardrobe_items')
                .select('id, image_url, original_image_url, name')
                .eq('original_image_url', originalImageUrl)
                .maybeSingle();
            existing = origMatch;
        }

        if (existing) {
            return { success: true, item: existing, duplicate: true, message: 'Đã có trong tủ đồ' };
        }

        const isOwned = data.is_owned !== undefined
            ? Boolean(data.is_owned)
            : (normalizedStorageType === STORAGE_TYPE_SUPABASE);
        const { data: newItem, error } = await supabase
            .from('wardrobe_items')
            .insert({
                user_id: userId,
                image_url: imageUrl,
                // FIX (MEDIUM #12): Store original_image_url to enable dedup across different CDN URLs.
                // Required for the fallback dedup check in HIGH #6 fix.
                original_image_url: originalImageUrl && originalImageUrl !== imageUrl ? originalImageUrl : null,
                name: data.name || 'New Item',
                category: data.category || 'other',
                source_url: data.source_url,
                storage_type: normalizedStorageType,
                thumbnail_cached: data.thumbnail_cached || false,
                is_owned: isOwned,
            })
            .select()
            .single();

        if (error) {
            console.error('[Fitly] Error inserting wardrobe item:', error);
            return { success: false, error: 'Không thể lưu vào tủ đồ' };
        }

        const storage = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = storage.demo_wardrobe || [];
        const cachedItem = originalImageUrl
            ? { ...newItem, original_image_url: originalImageUrl }
            : newItem;
        wardrobe.unshift(cachedItem);
        // FIX (HIGH #7): Use quota-aware write — even DB-mode users accumulate local cache
        const writeResult = await quotaAwareWardrobeWrite(wardrobe);
        if (!writeResult.success) {
            log('[Fitly] Quota exceeded during wardrobe cache write:', writeResult.error);
            // DB insert succeeded — item is saved. Only local cache write failed.
            // This is non-critical; the item will still appear on next GET_WARDROBE.
        }

        log('[Fitly] Added to wardrobe (DB):', cachedItem.name);
        return { success: true, item: cachedItem };

    } catch (error) {
        console.error('[Fitly] Exception in handleAddToWardrobe:', error);
        // FIX (MEDIUM #12): If the error indicates token expired during the DB operation,
        // return requireLogin: true so the sidebar can prompt re-login instead of silently failing.
        const msg = error?.message || '';
        if (
            msg.includes('Auth session missing')
            || msg.includes('JWT expired')
            || msg.includes('Invalid JWT')
            || msg.includes('401')
        ) {
            return { success: false, error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', requireLogin: true };
        }
        return { success: false, error: error.message };
    }
}

export async function handleGetWardrobe(data = {}) {
    const demoMode = await isDemoMode();

    if (demoMode) {
        const storage = await chrome.storage.local.get(['demo_wardrobe', 'demo_data_initialized']);
        let items = storage.demo_data_initialized
            ? (storage.demo_wardrobe || [])
            : (storage.demo_wardrobe || []);
        demoState.wardrobe = items;

        if (data.category) {
            items = items.filter(item => item.category === data.category);
        }
        return { success: true, items, total: items.length };
    }

    try {
        const token = await getAuthToken();
        if (!token) {
            const storage = await chrome.storage.local.get('demo_wardrobe');
            let items = storage.demo_wardrobe || [];
            if (data.category) {
                items = items.filter(item => item.category === data.category);
            }
            return { success: true, items, total: items.length };
        }

        let query = supabase
            .from('wardrobe_items')
            .select('*')
            .order('created_at', { ascending: false });

        if (data.category) {
            query = query.eq('category', data.category);
        }

        const { data: items, error } = await query;

        if (error) {
            console.error('[Fitly] Error loading wardrobe:', error);
            const storage = await chrome.storage.local.get('demo_wardrobe');
            let localItems = storage.demo_wardrobe || [];
            if (data.category) {
                localItems = localItems.filter(item => item.category === data.category);
            }
            return { success: true, items: localItems, total: localItems.length };
        }

        // Filter out tombstoned URLs before writing to local cache
        // This prevents deleted wardrobe items from resurrecting after re-login
        // Check BOTH image_url AND original_image_url against tombstones
        let filteredItems = items;
        try {
            const tombstoneStore = await chrome.storage.local.get(['fitly_deleted_wardrobe_urls']);
            const deletedUrls = new Set(tombstoneStore.fitly_deleted_wardrobe_urls || []);
            if (deletedUrls.size > 0) {
                filteredItems = items.filter(item => {
                    const url = item.image_url || item.imageUrl;
                    const origUrl = item.original_image_url || item.originalUrl;
                    if (url && deletedUrls.has(url)) return false;
                    if (origUrl && deletedUrls.has(origUrl)) return false;
                    return true;
                });
                if (filteredItems.length !== items.length) {
                    log('[Fitly] Filtered', items.length - filteredItems.length, 'tombstoned items from wardrobe cloud data');
                }
            }
        } catch (_) { /* tombstone check non-critical */ }

        // Preserve richer local-only metadata (original_image_url, image_hash, full cached data URLs)
        // when cloud rows are reloaded. This avoids replacing cached fallback images with legacy
        // truncated DB values after a new login/session restore.
        let hydratedItems = filteredItems;
        try {
            const localStore = await chrome.storage.local.get(['demo_wardrobe']);
            const localById = new Map(
                (localStore.demo_wardrobe || [])
                    .filter(item => item?.id)
                    .map(item => [item.id, item])
            );

            hydratedItems = filteredItems.map(item => {
                const localItem = item?.id ? localById.get(item.id) : null;

                const mergedItem = {
                    ...item,
                    ...(localItem?.original_image_url || localItem?.originalUrl
                        ? { original_image_url: localItem.original_image_url || localItem.originalUrl }
                        : {}),
                    ...(localItem?.image_hash ? { image_hash: localItem.image_hash } : {}),
                };

                const cloudUrl = item.image_url || item.imageUrl || '';
                const localUrl = localItem ? (localItem.image_url || localItem.imageUrl || '') : '';

                // Case 1: Cloud URL truncated but local has full data URL → use local
                if (isLegacyTruncatedDataImageUrl(cloudUrl)
                    && isDataImageUrl(localUrl)
                    && !isLegacyTruncatedDataImageUrl(localUrl)) {
                    mergedItem.image_url = localUrl;
                }
                // Case 2: Cloud URL truncated AND no local fallback → use original_image_url
                else if (isLegacyTruncatedDataImageUrl(cloudUrl)) {
                    const fallbackUrl = mergedItem.original_image_url
                        || item.original_image_url
                        || item.source_url || '';
                    if (fallbackUrl && fallbackUrl.startsWith('http')) {
                        mergedItem.image_url = fallbackUrl;
                    }
                }

                return mergedItem;
            });
        } catch (_) { /* hydration merge non-critical */ }

        // FIX (HIGH #7): Use quota-aware write. Eviction reads CURRENT storage state (the
        // pre-existing wardrobe in chrome.storage.local), not hydratedItems — so it correctly
        // demotes LRU base64 items from the old cache. If the DB wardrobe itself is too large
        // (all HTTP URLs, >10MB), eviction can't help but the write will fail gracefully.
        await quotaAwareWardrobeWrite(hydratedItems);
        demoState.wardrobe = hydratedItems;

        log('[Fitly] Loaded wardrobe from DB:', hydratedItems.length, 'items');
        return { success: true, items: hydratedItems, total: hydratedItems.length };

    } catch (error) {
        console.error('[Fitly] Exception in handleGetWardrobe:', error);
        const storage = await chrome.storage.local.get('demo_wardrobe');
        let items = storage.demo_wardrobe || [];
        if (data.category) {
            items = items.filter(item => item.category === data.category);
        }
        return { success: true, items, total: items.length };
    }
}

/**
 * handleUpdateWardrobeItem - Update metadata (name, category, is_favorite)
 * Input: { itemId, name?, category?, is_favorite? }
 * Output: { success, item? }
 */
export async function handleUpdateWardrobeItem(data) {
    if (!data.itemId) return { success: false, error: 'Item ID required' };

    const demoMode = await isDemoMode();

    if (demoMode) {
        const storage = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = storage.demo_wardrobe || [];
        const idx = wardrobe.findIndex(w => w.id === data.itemId);
        if (idx === -1) return { success: false, error: 'Item not found' };

        if (data.name !== undefined) wardrobe[idx].name = data.name;
        if (data.category !== undefined) wardrobe[idx].category = data.category;
        if (data.is_favorite !== undefined) wardrobe[idx].is_favorite = data.is_favorite;
        if (data.is_owned !== undefined) wardrobe[idx].is_owned = data.is_owned;

        // FIX (HIGH #7): Small metadata update — skip quota check, just write directly.
        // is_favorite / name changes don't change storage size meaningfully.
        await chrome.storage.local.set({ demo_wardrobe: wardrobe });
        demoState.wardrobe = wardrobe;
        return { success: true, item: wardrobe[idx] };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Not authenticated' };

        const updates = {};
        if (data.name !== undefined) updates.name = data.name;
        if (data.category !== undefined) updates.category = data.category;
        if (data.is_favorite !== undefined) updates.is_favorite = data.is_favorite;
        if (data.is_owned !== undefined) updates.is_owned = data.is_owned;

        const { data: updated, error } = await supabase
            .from('wardrobe_items')
            .update(updates)
            .eq('id', data.itemId)
            .select()
            .single();

        if (error) {
            console.error('[Fitly] Error updating wardrobe item:', error);
            return { success: false, error: error.message };
        }

        // Update local cache
        const storage = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = storage.demo_wardrobe || [];
        const localIdx = wardrobe.findIndex(w => w.id === data.itemId);
        if (localIdx !== -1) {
            wardrobe[localIdx] = { ...wardrobe[localIdx], ...updates };
            await chrome.storage.local.set({ demo_wardrobe: wardrobe });
        }

        log('[Fitly] Updated wardrobe item:', data.itemId);
        return { success: true, item: updated };
    } catch (err) {
        console.error('[Fitly] Exception in handleUpdateWardrobeItem:', err);
        return { success: false, error: err.message };
    }
}

/**
 * handleToggleWardrobeFavorite - Quick toggle is_favorite
 * Input: { itemId }
 * Output: { success, is_favorite }
 */
export async function handleToggleWardrobeFavorite(data) {
    if (!data.itemId) return { success: false, error: 'Item ID required' };

    const demoMode = await isDemoMode();

    if (demoMode) {
        const storage = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = storage.demo_wardrobe || [];
        const idx = wardrobe.findIndex(w => w.id === data.itemId);
        if (idx === -1) return { success: false, error: 'Item not found' };

        wardrobe[idx].is_favorite = !wardrobe[idx].is_favorite;
        // Small toggle — no quota impact
        await chrome.storage.local.set({ demo_wardrobe: wardrobe });
        demoState.wardrobe = wardrobe;
        return { success: true, is_favorite: wardrobe[idx].is_favorite };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Not authenticated' };

        // Fetch current state
        const { data: item, error: fetchErr } = await supabase
            .from('wardrobe_items')
            .select('id, is_favorite')
            .eq('id', data.itemId)
            .single();

        if (fetchErr || !item) return { success: false, error: 'Item not found' };

        const newFav = !item.is_favorite;

        const { error } = await supabase
            .from('wardrobe_items')
            .update({ is_favorite: newFav })
            .eq('id', data.itemId);

        if (error) return { success: false, error: error.message };

        // Update local cache
        const storage = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = storage.demo_wardrobe || [];
        const localIdx = wardrobe.findIndex(w => w.id === data.itemId);
        if (localIdx !== -1) {
            wardrobe[localIdx].is_favorite = newFav;
            await chrome.storage.local.set({ demo_wardrobe: wardrobe });
        }

        return { success: true, is_favorite: newFav };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

/**
 * Upload ảnh quần áo từ device/URL lên Supabase Storage → lưu vào wardrobe_items.
 * Nhận base64 image → upload to storage → insert DB record.
 *
 * @param {Object} data - { base64Image: string, name: string, category: string }
 * @returns {{ success: boolean, item?: object, error?: string, requireLogin?: boolean }}
 */
export async function handleUploadClothingToWardrobe(data) {
    const demoMode = await isDemoMode();

    // STEP 0: Block guest
    if (demoMode) {
        const guest = await isGuestMode();
        if (guest) {
            return { success: false, error: 'Cần đăng nhập để upload vào tủ đồ', requireLogin: true };
        }
    }

    const { base64Image, name, category, sourceUrl, originalImageUrl } = data;
    const uploadStorageType = normalizeStorageType(data.storageType, STORAGE_TYPE_SUPABASE);
    if (!base64Image) {
        return { success: false, error: 'Không có ảnh để upload' };
    }

    // STEP 0.5: Compute image hash for dedup (pixel hash preferred, string hash fallback)
    let imageHash = null;
    const stringHash = generateImageHash(base64Image);
    if (isDataImageUrl(base64Image)) {
        try {
            const resp = await fetch(base64Image);
            const blob = await resp.blob();
            imageHash = await generatePixelHash(blob);
        } catch (hashErr) {
            log('[Fitly] Pixel hash failed for wardrobe upload, using string hash:', hashErr?.message);
        }
    }
    imageHash = imageHash || stringHash;

    // STEP 0.6: Check local cache for duplicate by URL (before uploading to DB)
    if (originalImageUrl) {
        const localStore = await chrome.storage.local.get('demo_wardrobe');
        const localWardrobe = localStore.demo_wardrobe || [];
        const normalizeUrl = (url) => {
            if (!url || !url.startsWith('http')) return url;
            try {
                const parsed = new URL(url);
                return parsed.origin + parsed.pathname;
            } catch {
                return url;
            }
        };
        const normalizedOriginalUrl = normalizeUrl(originalImageUrl);
        const localUrlDuplicate = localWardrobe.find(item => {
            if (!item) return false;
            if (normalizeUrl(item.original_image_url) === normalizedOriginalUrl) return true;
            return false;
        });
        if (localUrlDuplicate) {
            log('[Fitly] Duplicate detected in local cache (URL match):', localUrlDuplicate.id);
            return { success: true, item: localUrlDuplicate, duplicate: true, message: 'Ảnh này đã có trong tủ đồ' };
        }
    }

    // STEP 0.7: Check local cache for duplicate by hash
    if (imageHash) {
        const localStore = await chrome.storage.local.get('demo_wardrobe');
        const localWardrobe = localStore.demo_wardrobe || [];
        const localDuplicate = localWardrobe.find(item =>
            item.image_hash && item.image_hash === imageHash
        );
        if (localDuplicate) {
            log('[Fitly] Duplicate detected in local cache (hash match):', localDuplicate.id);
            return { success: true, item: localDuplicate, duplicate: true, message: 'Ảnh này đã có trong tủ đồ' };
        }
    }

    // STEP 1: Demo mode → save base64 directly (no storage upload)
    if (demoMode) {
        const isOwnedDemo = data.is_owned !== undefined ? Boolean(data.is_owned) : true;
        const newItem = {
            id: 'wardrobe-' + Date.now(),
            user_id: MOCK_USER.id,
            image_url: base64Image, // Store base64 directly for demo
            name: name || 'Uploaded Item',
            category: category || 'other',
            source_url: sourceUrl || '',
            storage_type: normalizeStorageType(data.storageType, STORAGE_TYPE_CACHED),
            original_image_url: originalImageUrl || null,
            image_hash: imageHash,
            is_owned: isOwnedDemo,
            created_at: new Date().toISOString(),
        };

        const storage = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = storage.demo_wardrobe || [];
        wardrobe.unshift(newItem);
        // FIX (HIGH #7): Demo upload can be large (full base64) — enforce quota.
        const demoWrite = await quotaAwareWardrobeWrite(wardrobe);
        if (!demoWrite.success) {
            wardrobe.shift(); // Roll back the prepend
            return { success: false, error: demoWrite.error, quotaExceeded: true };
        }
        demoState.wardrobe = wardrobe;

        log('[Fitly] Uploaded to wardrobe (demo):', newItem.name);
        return { success: true, item: newItem };
    }

    // STEP 2: Authenticated → Upload to Supabase Storage + insert DB
    try {
        const token = await getAuthToken();
        if (!token) {
            return { success: false, error: 'Cần đăng nhập để upload vào tủ đồ', requireLogin: true };
        }

        const tokenData = await chrome.storage.local.get('user');
        const userId = tokenData.user?.id;
        if (!userId) {
            return { success: false, error: 'Không tìm thấy thông tin người dùng' };
        }

        const isOwned = data.is_owned !== undefined ? Boolean(data.is_owned) : true;

        // Convert base64 to Blob
        const base64Data = base64Image.split(',')[1];
        const mimeMatch = base64Image.match(/^data:([^;]+);/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const ext = mime.split('/')[1] || 'jpg';
        const byteString = atob(base64Data);
        const arrayBuffer = new ArrayBuffer(byteString.length);
        const uint8Array = new Uint8Array(arrayBuffer);
        for (let i = 0; i < byteString.length; i++) {
            uint8Array[i] = byteString.charCodeAt(i);
        }
        const blob = new Blob([uint8Array], { type: mime });

        // Upload to Supabase Storage
        const fileName = `${userId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { data: uploadData, error: uploadError } = await supabase
            .storage
            .from('users')
            .upload(fileName, blob, {
                contentType: mime,
                cacheControl: '31536000',
                upsert: false,
            });

        if (uploadError) {
            const uploadErrDetail = uploadError.message || uploadError.error || JSON.stringify(uploadError);
            console.error(`[Fitly] Storage upload error [${uploadError.statusCode || '?'}]:`, uploadErrDetail);
            // Fallback: nếu bucket chưa tồn tại, lưu trực tiếp base64 URL
            // (sẽ tạo bucket riêng nếu cần)
            return await _fallbackSaveWithBase64(
                userId,
                base64Image,
                name,
                category,
                sourceUrl,
                originalImageUrl,
                imageHash,
                isOwned
            );
        }

        // Get public URL
        const { data: urlData } = supabase
            .storage
            .from('users')
            .getPublicUrl(fileName);

        const publicUrl = urlData?.publicUrl;
        if (!publicUrl) {
            return await _fallbackSaveWithBase64(
                userId,
                base64Image,
                name,
                category,
                sourceUrl,
                originalImageUrl,
                imageHash,
                isOwned
            );
        }

        // STEP 2.5: DB dedup check by image_hash — catch duplicates even when local cache cleared
        if (imageHash) {
            try {
                const { data: hashExisting } = await supabase
                    .from('wardrobe_items')
                    .select('id, image_url, name, category')
                    .eq('user_id', userId)
                    .eq('image_hash', imageHash)
                    .maybeSingle();
                if (hashExisting) {
                    log('[Fitly] Duplicate detected in DB (hash match):', hashExisting.id);
                    return { success: true, item: hashExisting, duplicate: true, message: 'Ảnh này đã có trong tủ đồ' };
                }
            } catch (dbHashErr) {
                // Non-critical: continue with insert if hash check fails
                log('[Fitly] DB hash dedup check failed (non-critical):', dbHashErr?.message);
            }
        }

        // Insert DB record (with image_hash for future dedup)
        const insertPayload = {
            user_id: userId,
            image_url: publicUrl,
            name: name || 'Uploaded Item',
            category: category || 'other',
            source_url: sourceUrl || '',
            storage_type: uploadStorageType,
            is_owned: isOwned,
        };
        if (imageHash) insertPayload.image_hash = imageHash;

        const { data: newItem, error: dbError } = await supabase
            .from('wardrobe_items')
            .insert(insertPayload)
            .select()
            .single();

        if (dbError) {
            const errorDetail = dbError.message || dbError.details || dbError.hint || JSON.stringify(dbError);
            const errorCode = dbError.code || 'UNKNOWN';
            console.error(`[Fitly] DB insert error [${errorCode}]:`, errorDetail, dbError);
            return { success: false, error: `Không thể lưu vào tủ đồ (${errorCode}: ${errorDetail})` };
        }

        // Update local cache
        // FIX (HIGH #7): DB record is already saved — eviction of other items is acceptable here.
        const localStore = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = localStore.demo_wardrobe || [];
        const cachedItem = {
            ...newItem,
            ...(originalImageUrl ? { original_image_url: originalImageUrl } : {}),
            image_hash: imageHash,
        };
        wardrobe.unshift(cachedItem);
        const dbCacheWrite = await quotaAwareWardrobeWrite(wardrobe);
        if (!dbCacheWrite.success) {
            // DB record is already saved; user can still see it after re-sync.
            // Log but don't fail the upload — the DB record is the source of truth.
            console.warn('[Fitly] Local cache write failed after DB save:', dbCacheWrite.error);
        }

        // Save thumbnail for fallback display if main URL fails
        _saveWardrobeThumbnail(newItem.id, blob).catch(() => { });

        log('[Fitly] Uploaded to wardrobe (DB):', cachedItem.name, 'URL:', publicUrl);
        return { success: true, item: cachedItem };

    } catch (error) {
        console.error('[Fitly] Exception in handleUploadClothingToWardrobe:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Fallback: Khi upload lên bucket 'users' thất bại, thử upload lên 'clothing-history'
 * bucket (đã public + có RLS policy). Chỉ lưu base64 vào DB nếu TẤT CẢ storage đều thất bại.
 */
async function _fallbackSaveWithBase64(
    userId,
    base64Image,
    name,
    category,
    sourceUrl = '',
    originalImageUrl = null,
    imageHash = null,
    isOwned = true
) {
    try {
        let imageUrlForDb = base64Image;
        let storageType = STORAGE_TYPE_CACHED;

        // STEP 1: Try uploading to 'clothing-history' bucket as second attempt
        try {
            const base64Data = base64Image.split(',')[1];
            const mimeMatch = base64Image.match(/^data:([^;]+);/);
            const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
            const ext = mime.split('/')[1] || 'jpg';
            const byteString = atob(base64Data);
            const arrayBuffer = new ArrayBuffer(byteString.length);
            const uint8Array = new Uint8Array(arrayBuffer);
            for (let i = 0; i < byteString.length; i++) {
                uint8Array[i] = byteString.charCodeAt(i);
            }
            const fallbackBlob = new Blob([uint8Array], { type: mime });

            const fallbackFileName = `${userId}/${Date.now()}_fallback_${Math.random().toString(36).slice(2, 6)}.${ext}`;
            const { error: fallbackUploadErr } = await supabase
                .storage
                .from('clothing-history')
                .upload(fallbackFileName, fallbackBlob, {
                    contentType: mime,
                    cacheControl: '31536000',
                    upsert: false,
                });

            if (!fallbackUploadErr) {
                const { data: fallbackUrlData } = supabase
                    .storage
                    .from('clothing-history')
                    .getPublicUrl(fallbackFileName);
                if (fallbackUrlData?.publicUrl) {
                    imageUrlForDb = fallbackUrlData.publicUrl;
                    storageType = STORAGE_TYPE_SUPABASE;
                    log('[Fitly] Fallback uploaded to clothing-history bucket');
                }
            }
        } catch (bucketErr) {
            log('[Fitly] clothing-history bucket fallback also failed:', bucketErr.message);
        }

        // STEP 2: Insert DB record (with storage URL or base64 as last resort)
        const insertPayload = {
            user_id: userId,
            image_url: imageUrlForDb,
            name: name || 'Uploaded Item',
            category: category || 'other',
            source_url: sourceUrl || '',
            storage_type: storageType,
            thumbnail_cached: true,
            is_owned: isOwned,
        };
        if (imageHash) insertPayload.image_hash = imageHash;

        const { data: newItem, error } = await supabase
            .from('wardrobe_items')
            .insert(insertPayload)
            .select()
            .single();

        if (error) {
            return { success: false, error: 'Fallback save failed: ' + error.message };
        }

        // Store full base64 in local storage for display (even if DB has storage URL)
        // FIX (HIGH #7): DB record is saved; local cache is non-critical. Log on failure.
        const localStore = await chrome.storage.local.get('demo_wardrobe');
        let wardrobe = localStore.demo_wardrobe || [];
        const localItem = {
            ...newItem,
            image_url: imageUrlForDb,
            original_image_url: originalImageUrl || null,
            ...(imageHash ? { image_hash: imageHash } : {}),
        };
        wardrobe.unshift(localItem);
        const fallbackCacheWrite = await quotaAwareWardrobeWrite(wardrobe);
        if (!fallbackCacheWrite.success) {
            console.warn('[Fitly] Local cache write failed in fallback path:', fallbackCacheWrite.error);
        }

        // Save thumbnail from base64 for display fallback
        _saveWardrobeThumbnailFromBase64(newItem.id, base64Image).catch(() => { });

        log('[Fitly] Uploaded to wardrobe (fallback):', newItem.name);
        return { success: true, item: localItem };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

/**
 * Save thumbnail for a wardrobe item from a Blob.
 * Provides local fallback if the Supabase Storage URL fails to load.
 *
 * @param {string} itemId - Wardrobe item UUID
 * @param {Blob} blob - Image blob to create thumbnail from
 */
async function _saveWardrobeThumbnail(itemId, blob) {
    if (!itemId || !blob) return;
    try {
        const thumbBase64 = await createThumbnailBase64(blob);
        if (!thumbBase64) return;

        const thumbStore = await chrome.storage.local.get('clothing_thumbnails');
        const thumbnails = thumbStore.clothing_thumbnails || {};
        thumbnails[itemId] = thumbBase64;

        // Keep max 50 thumbnails (wardrobe items are more persistent than recent)
        const keys = Object.keys(thumbnails);
        if (keys.length > 50) {
            keys.slice(0, keys.length - 50).forEach(k => delete thumbnails[k]);
        }
        await chrome.storage.local.set({ clothing_thumbnails: thumbnails });
        log('[Fitly] Saved wardrobe thumbnail for:', itemId);
    } catch (err) {
        // Non-critical: thumbnail is a fallback mechanism
        console.warn('[Fitly] Wardrobe thumbnail save failed:', err.message);
    }
}

/**
 * Save thumbnail for a wardrobe item from a base64 data URL.
 *
 * @param {string} itemId - Wardrobe item UUID
 * @param {string} base64Image - Full base64 data URL
 */
async function _saveWardrobeThumbnailFromBase64(itemId, base64Image) {
    if (!itemId || !base64Image) return;
    try {
        const resp = await fetch(base64Image);
        const blob = await resp.blob();
        await _saveWardrobeThumbnail(itemId, blob);
    } catch (err) {
        console.warn('[Fitly] Wardrobe thumbnail (base64) save failed:', err.message);
    }
}
