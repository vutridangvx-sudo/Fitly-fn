/**
 * File: collection_manager.js
 * Purpose: CRUD operations for wardrobe collections (lightweight boards)
 * Layer: Application / Feature
 * Domain: Wardrobe → Collections
 *
 * Data Contract:
 * - Exports: handleCreateCollection, handleGetCollections, handleUpdateCollection,
 *            handleDeleteCollection, handleAddToCollection, handleRemoveFromCollection,
 *            handleGetCollectionItems
 *
 * Security: All Supabase queries run behind RLS (user_id = auth.uid())
 */

import { supabase } from '../extension/config.js';
import { isDemoMode, isGuestMode, getAuthToken } from './auth_state_manager.js';
import { MOCK_USER } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';
import { handleAddToWardrobe } from './wardrobe_manager.js';
import { handleSaveOutfit } from './outfit_manager.js';

const LOCAL_COLLECTIONS_KEY = 'fitly_collections';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// ==========================================
// DEMO MODE HELPERS
// ==========================================

async function _getLocalCollections() {
    const data = await chrome.storage.local.get(LOCAL_COLLECTIONS_KEY);
    return data[LOCAL_COLLECTIONS_KEY] || [];
}

async function _setLocalCollections(collections) {
    await chrome.storage.local.set({ [LOCAL_COLLECTIONS_KEY]: collections });
}

function isUuid(value) {
    return typeof value === 'string' && UUID_RE.test(value.trim());
}

function normalizeImageUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
    } catch {
        return url.trim();
    }
}

function firstNonEmptyString(...values) {
    for (const value of values) {
        if (typeof value !== 'string') continue;
        const trimmed = value.trim();
        if (trimmed) return trimmed;
    }
    return '';
}

function buildImageCandidates(item = {}) {
    return [...new Set(
        [
            item.imageUrl,
            item.image_url,
            item.originalUrl,
            item.original_image_url,
            item.result_image_url,
            item.clothing_image_url,
        ]
            .map(normalizeImageUrl)
            .filter(Boolean)
    )];
}

function hasMatchingImage(item, imageCandidates) {
    if (!imageCandidates?.length) return false;
    const itemCandidates = buildImageCandidates(item);
    return itemCandidates.some(candidate => imageCandidates.includes(candidate));
}

async function getLocalArray(key) {
    const data = await chrome.storage.local.get([key]);
    return Array.isArray(data[key]) ? data[key] : [];
}

async function resolveClothingCollectionItemId(itemId) {
    if (isUuid(itemId)) {
        return { success: true, itemId };
    }

    const [recentClothing, cachedWardrobe] = await Promise.all([
        getLocalArray('recent_clothing'),
        getLocalArray('demo_wardrobe'),
    ]);

    const sourceItem = recentClothing.find(item => String(item?.id) === String(itemId))
        || cachedWardrobe.find(item => String(item?.id) === String(itemId))
        || null;

    const imageCandidates = buildImageCandidates(sourceItem);
    const existingWardrobeItem = cachedWardrobe.find(item =>
        isUuid(item?.id)
        && (String(item.id) === String(itemId) || hasMatchingImage(item, imageCandidates))
    );

    if (existingWardrobeItem?.id) {
        return { success: true, itemId: existingWardrobeItem.id };
    }

    if (!sourceItem) {
        return { success: false, error: 'Không tìm thấy item để thêm vào bộ sưu tập' };
    }

    const imageUrl = firstNonEmptyString(sourceItem.image_url, sourceItem.imageUrl);
    if (!imageUrl) {
        return { success: false, error: 'Item không có ảnh để thêm vào bộ sưu tập' };
    }

    const saveResult = await handleAddToWardrobe({
        image_url: imageUrl,
        original_image_url: firstNonEmptyString(
            sourceItem.original_image_url,
            sourceItem.originalUrl,
            sourceItem.image_url,
            sourceItem.imageUrl
        ) || null,
        source_url: firstNonEmptyString(sourceItem.source_url, sourceItem.sourceUrl) || '',
        name: firstNonEmptyString(sourceItem.name) || 'Item',
        category: firstNonEmptyString(sourceItem.category) || 'other',
        storage_type: firstNonEmptyString(sourceItem.storage_type, sourceItem.storageType) || 'external',
        is_owned: sourceItem.is_owned,
    });

    if (!saveResult?.success) {
        return {
            success: false,
            error: saveResult?.error || 'Không thể lưu item vào tủ đồ trước khi thêm vào bộ sưu tập',
            requireLogin: saveResult?.requireLogin,
        };
    }

    if (!isUuid(saveResult?.item?.id)) {
        return { success: false, error: 'Item chưa được đồng bộ, vui lòng thử lại sau' };
    }

    return { success: true, itemId: saveResult.item.id };
}

async function resolveOutfitCollectionItemId(itemId) {
    if (isUuid(itemId)) {
        return { success: true, itemId };
    }

    const [cachedResults, cachedOutfits] = await Promise.all([
        getLocalArray('fitly_results'),
        getLocalArray('fitly_saved_outfits'),
    ]);

    const sourceResult = cachedResults.find(item =>
        String(item?.id) === String(itemId)
        || String(item?.outfitId) === String(itemId)
        || String(item?.tryonHistoryId) === String(itemId)
    ) || null;

    if (isUuid(sourceResult?.outfitId)) {
        return { success: true, itemId: sourceResult.outfitId };
    }

    const sourceOutfit = cachedOutfits.find(item => String(item?.id) === String(itemId)) || null;
    if (isUuid(sourceOutfit?.id)) {
        return { success: true, itemId: sourceOutfit.id };
    }

    const imageCandidates = buildImageCandidates(sourceResult || sourceOutfit);
    const existingOutfit = cachedOutfits.find(item =>
        isUuid(item?.id) && hasMatchingImage(item, imageCandidates)
    );

    if (existingOutfit?.id) {
        return { success: true, itemId: existingOutfit.id };
    }

    const sourceItem = sourceResult || sourceOutfit;
    if (!sourceItem) {
        return { success: false, error: 'Không tìm thấy outfit để thêm vào bộ sưu tập' };
    }

    const resultImageUrl = firstNonEmptyString(sourceItem.result_image_url, sourceItem.imageUrl);
    if (!resultImageUrl) {
        return { success: false, error: 'Outfit không có ảnh để thêm vào bộ sưu tập' };
    }

    const saveResult = await handleSaveOutfit({
        name: firstNonEmptyString(sourceItem.name) || `Outfit ${new Date().toLocaleDateString('vi-VN')}`,
        result_image_url: resultImageUrl,
        clothing_image_url: firstNonEmptyString(sourceItem.clothing_image_url, sourceItem.clothingUrl) || null,
        model_image_url: firstNonEmptyString(sourceItem.model_image_url, sourceItem.modelUrl) || null,
        tryon_history_id: firstNonEmptyString(sourceItem.tryon_history_id, sourceItem.tryonHistoryId) || null,
        source_url: firstNonEmptyString(sourceItem.source_url, sourceItem.sourceUrl) || null,
        source_type: firstNonEmptyString(sourceItem.source_type, sourceItem.source) || 'tryon',
    });

    if (!saveResult?.success) {
        return {
            success: false,
            error: saveResult?.error || 'Không thể lưu outfit trước khi thêm vào bộ sưu tập',
            requireLogin: saveResult?.requireLogin,
        };
    }

    if (!isUuid(saveResult?.outfit?.id)) {
        return { success: false, error: 'Outfit chưa được đồng bộ, vui lòng thử lại sau' };
    }

    return { success: true, itemId: saveResult.outfit.id };
}

async function resolveCollectionItemId(itemId, itemType) {
    if (itemType === 'outfit') {
        return resolveOutfitCollectionItemId(itemId);
    }
    return resolveClothingCollectionItemId(itemId);
}

// ==========================================
// CREATE COLLECTION
// ==========================================

export async function handleCreateCollection(data) {
    if (!data.name?.trim()) {
        return { success: false, error: 'Collection name is required' };
    }

    const demoMode = await isDemoMode();

    if (demoMode) {
        const guest = await isGuestMode();
        if (guest) return { success: false, error: 'Cần đăng nhập', requireLogin: true };

        const collections = await _getLocalCollections();
        const newCollection = {
            id: 'col-' + Date.now(),
            user_id: MOCK_USER.id,
            name: data.name.trim(),
            emoji: data.emoji || '📁',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            items: [],
        };
        collections.unshift(newCollection);
        await _setLocalCollections(collections);
        log('[Fitly] Created collection (demo):', newCollection.name);
        return { success: true, collection: newCollection };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Cần đăng nhập', requireLogin: true };

        const userData = await chrome.storage.local.get('user');
        const userId = userData.user?.id;
        if (!userId) return { success: false, error: 'User not found' };

        const { data: newCol, error } = await supabase
            .from('wardrobe_collections')
            .insert({
                user_id: userId,
                name: data.name.trim(),
                emoji: data.emoji || '📁',
            })
            .select()
            .single();

        if (error) {
            console.error('[Fitly] Error creating collection:', error);
            return { success: false, error: error.message };
        }

        log('[Fitly] Created collection (DB):', newCol.name);
        return { success: true, collection: newCol };
    } catch (err) {
        console.error('[Fitly] Exception in handleCreateCollection:', err);
        return { success: false, error: err.message };
    }
}

// ==========================================
// GET COLLECTIONS
// ==========================================

export async function handleGetCollections() {
    const demoMode = await isDemoMode();

    if (demoMode) {
        const collections = await _getLocalCollections();
        return { success: true, collections };
    }

    try {
        const token = await getAuthToken();
        if (!token) {
            const collections = await _getLocalCollections();
            return { success: true, collections };
        }

        const { data: collections, error } = await supabase
            .from('wardrobe_collections')
            .select('*, collection_items(count)')
            .order('created_at', { ascending: false });

        if (error) {
            console.error('[Fitly] Error loading collections:', error);
            return { success: true, collections: [] };
        }

        // Map count from nested aggregate
        const mapped = collections.map(c => ({
            ...c,
            item_count: c.collection_items?.[0]?.count || 0,
        }));

        return { success: true, collections: mapped };
    } catch (err) {
        console.error('[Fitly] Exception in handleGetCollections:', err);
        return { success: true, collections: [] };
    }
}

// ==========================================
// UPDATE COLLECTION
// ==========================================

export async function handleUpdateCollection(data) {
    if (!data.id) return { success: false, error: 'Collection ID required' };

    const demoMode = await isDemoMode();

    if (demoMode) {
        const collections = await _getLocalCollections();
        const idx = collections.findIndex(c => c.id === data.id);
        if (idx === -1) return { success: false, error: 'Collection not found' };

        if (data.name) collections[idx].name = data.name.trim();
        if (data.emoji) collections[idx].emoji = data.emoji;
        collections[idx].updated_at = new Date().toISOString();

        await _setLocalCollections(collections);
        return { success: true, collection: collections[idx] };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Not authenticated' };

        const updates = { updated_at: new Date().toISOString() };
        if (data.name) updates.name = data.name.trim();
        if (data.emoji) updates.emoji = data.emoji;

        const { data: updated, error } = await supabase
            .from('wardrobe_collections')
            .update(updates)
            .eq('id', data.id)
            .select()
            .single();

        if (error) return { success: false, error: error.message };
        return { success: true, collection: updated };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ==========================================
// DELETE COLLECTION
// ==========================================

export async function handleDeleteCollection(data) {
    if (!data.id) return { success: false, error: 'Collection ID required' };

    const demoMode = await isDemoMode();

    if (demoMode) {
        let collections = await _getLocalCollections();
        collections = collections.filter(c => c.id !== data.id);
        await _setLocalCollections(collections);
        return { success: true };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Not authenticated' };

        // CASCADE will delete collection_items too
        const { error } = await supabase
            .from('wardrobe_collections')
            .delete()
            .eq('id', data.id);

        if (error) return { success: false, error: error.message };
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ==========================================
// ADD ITEM TO COLLECTION
// ==========================================

export async function handleAddToCollection(data) {
    if (!data.collectionId || !data.itemId) {
        return { success: false, error: 'collectionId and itemId required' };
    }

    const demoMode = await isDemoMode();

    if (demoMode) {
        const collections = await _getLocalCollections();
        const col = collections.find(c => c.id === data.collectionId);
        if (!col) return { success: false, error: 'Collection not found' };

        if (!col.items) col.items = [];
        const exists = col.items.find(i => i.item_id === data.itemId);
        if (exists) return { success: true, message: 'Already in collection' };

        col.items.push({
            item_id: data.itemId,
            item_type: data.itemType || 'clothing',
            added_at: new Date().toISOString(),
        });
        await _setLocalCollections(collections);
        return { success: true };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Not authenticated' };

        const itemType = data.itemType || 'clothing';
        const resolvedItem = await resolveCollectionItemId(data.itemId, itemType);
        if (!resolvedItem?.success || !resolvedItem?.itemId) {
            return {
                success: false,
                error: resolvedItem?.error || 'Không thể xác định item để thêm vào bộ sưu tập',
                requireLogin: resolvedItem?.requireLogin,
            };
        }

        const { error } = await supabase
            .from('collection_items')
            .insert({
                collection_id: data.collectionId,
                item_id: resolvedItem.itemId,
                item_type: itemType,
            });

        if (error) {
            if (error.code === '23505') return { success: true, message: 'Already in collection' };
            return { success: false, error: error.message };
        }
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ==========================================
// REMOVE ITEM FROM COLLECTION
// ==========================================

export async function handleRemoveFromCollection(data) {
    if (!data.collectionId || !data.itemId) {
        return { success: false, error: 'collectionId and itemId required' };
    }

    const demoMode = await isDemoMode();

    if (demoMode) {
        const collections = await _getLocalCollections();
        const col = collections.find(c => c.id === data.collectionId);
        if (!col) return { success: false, error: 'Collection not found' };
        col.items = (col.items || []).filter(i => i.item_id !== data.itemId);
        await _setLocalCollections(collections);
        return { success: true };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Not authenticated' };

        const { error } = await supabase
            .from('collection_items')
            .delete()
            .eq('collection_id', data.collectionId)
            .eq('item_id', data.itemId);

        if (error) return { success: false, error: error.message };
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ==========================================
// GET COLLECTION ITEMS
// ==========================================

export async function handleGetCollectionItems(data) {
    if (!data.collectionId) return { success: false, error: 'collectionId required' };

    const demoMode = await isDemoMode();

    if (demoMode) {
        const collections = await _getLocalCollections();
        const col = collections.find(c => c.id === data.collectionId);
        if (!col) return { success: false, error: 'Collection not found' };
        return { success: true, items: col.items || [], collection: col };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: true, items: [] };

        // 1. Fetch collection_items basic data
        const { data: items, error } = await supabase
            .from('collection_items')
            .select('*')
            .eq('collection_id', data.collectionId)
            .order('added_at', { ascending: false });

        if (error) {
            console.error('[Fitly] Error loading collection items:', error);
            return { success: true, items: [] };
        }

        if (!items || items.length === 0) {
            return { success: true, items: [] };
        }

        // 2. Fetch related details
        const clothingIds = items.filter(i => i.item_type === 'clothing').map(i => i.item_id);
        const outfitIds = items.filter(i => i.item_type === 'outfit').map(i => i.item_id);

        let wardrobeMap = {};
        if (clothingIds.length > 0) {
            const { data: wardrobeData } = await supabase
                .from('wardrobe_items')
                .select('*')
                .in('id', clothingIds);
            if (wardrobeData) {
                wardrobeMap = wardrobeData.reduce((acc, curr) => {
                    acc[curr.id] = curr;
                    return acc;
                }, {});
            }
        }

        let outfitsMap = {};
        if (outfitIds.length > 0) {
            const { data: outfitData } = await supabase
                .from('saved_outfits')
                .select('*')
                .in('id', outfitIds);
            if (outfitData) {
                outfitsMap = outfitData.reduce((acc, curr) => {
                    // Normalize the outfit object to have an `image_url` property so the UI grid can read it
                    // manage_wardrobe_page.js falls back: imgUrl = item.image_url || item.imageUrl || ''
                    // saved_outfits has `result_image_url`
                    acc[curr.id] = {
                        ...curr,
                        image_url: curr.result_image_url,
                    };
                    return acc;
                }, {});
            }
        }

        // 3. Merge data
        const mergedItems = items.map(i => {
            let itemDetails = null;
            if (i.item_type === 'clothing') {
                itemDetails = wardrobeMap[i.item_id];
            } else if (i.item_type === 'outfit') {
                itemDetails = outfitsMap[i.item_id];
            }
            // Frontend manage_wardrobe_page.js references `ci.wardrobe_items` to get details,
            // regardless of whether it's clothing or outfit.
            return {
                ...i,
                wardrobe_items: itemDetails || null
            };
        });

        // Filter out any items where the related record was deleted, so we don't render empty thumbnails
        const validItems = mergedItems.filter(i => i.wardrobe_items !== null && i.wardrobe_items !== undefined);

        return { success: true, items: validItems };
    } catch (err) {
        console.error('[Fitly] Exception in handleGetCollectionItems:', err);
        return { success: true, items: [] };
    }
}
