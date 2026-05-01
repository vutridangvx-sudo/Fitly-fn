/**
 * File: upload_tryon_result.js
 * Purpose: Upload try-on result to permanent Supabase Storage + update DB record
 * Layer: Application / Infrastructure
 * Domain: Storage → [try-on flow]
 *
 * Data Contract:
 * - Input:  { tryonId, tempUrl } — tryon ID and temporary replicate URL
 * - Output: finalImageUrl (permanent URL or original tempUrl as fallback)
 *
 * Extracted from: process_tryon.js uploadTryonResultToStorage + result processing
 */

import { supabase } from '../extension/config.js';
import { getAuthToken } from './auth_state_manager.js';
import { SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';
import { createThumbnailBase64, enhanceTryOnResult } from './image_compressor.js';

/**
 * Upload try-on result image to permanent Supabase Storage,
 * update DB with permanent URL, and save thumbnail.
 *
 * @param {object} params
 * @param {string} params.tryonId - Try-on record ID
 * @param {string} params.tempUrl - Temporary result image URL (from Replicate)
 * @returns {string} Final permanent URL (or tempUrl as fallback)
 */
export async function uploadAndPersistResult({ tryonId, tempUrl }) {
    let finalImageUrl = tempUrl; // fallback if upload fails

    if (!tryonId || !tempUrl || !tempUrl.startsWith('http')) {
        return finalImageUrl;
    }

    try {
        const currentToken = await getAuthToken();
        const userData = await chrome.storage.local.get(['user']);
        const userId = userData.user?.id;

        if (!userId || !currentToken) {
            return finalImageUrl;
        }

        log('[UPLOAD] Uploading result to permanent storage...');
        const uploadData = await _uploadToStorage(tempUrl, userId, tryonId);

        if (uploadData?.publicUrl) {
            finalImageUrl = uploadData.publicUrl;
            log('[UPLOAD] ✅ Uploaded to permanent storage');

            // Update DB with permanent URL
            const updateResponse = await fetch(`${SUPABASE_URL}/rest/v1/tryon_history?id=eq.${tryonId}`, {
                method: 'PATCH',
                headers: {
                    'Authorization': `Bearer ${currentToken}`,
                    'apikey': SUPABASE_AUTH_KEY,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify({ result_image_url: finalImageUrl })
            });

            if (updateResponse.ok) {
                // Save thumbnail for gallery view
                if (uploadData.thumbnail) {
                    await _saveThumbnail(tryonId, uploadData.thumbnail);
                }
            } else {
                console.warn('[UPLOAD] Lỗi update permanent URL trong DB:', await updateResponse.text());
            }
        } else {
            console.warn('[UPLOAD] ⚠️ Upload failed — using temp URL (may expire)');
        }
    } catch (uploadErr) {
        console.error('[UPLOAD] Upload tryon result error:', uploadErr);
        // fallback: return temp URL — user sees image immediately, but may 404 later
    }

    return finalImageUrl;
}

/**
 * Upload image blob to Supabase Storage and generate thumbnail.
 * @returns {{ publicUrl: string, thumbnail: string|null } | null}
 */
async function _uploadToStorage(tempUrl, userId, tryonId) {
    try {
        const response = await fetch(tempUrl);
        const sourceBlob = await response.blob();
        const blob = await enhanceTryOnResult(sourceBlob);

        const fileExt = _resolveFileExtension(blob.type, tempUrl);
        const fileName = `${userId}/${tryonId}.${fileExt}`;

        const { error: uploadError } = await supabase
            .storage
            .from('tryon-results')
            .upload(fileName, blob, { contentType: blob.type || 'image/jpeg', upsert: true });

        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase
            .storage
            .from('tryon-results')
            .getPublicUrl(fileName);

        let thumbnailBase64 = null;
        try {
            thumbnailBase64 = await createThumbnailBase64(blob);
        } catch (thumbErr) {
            console.warn('[UPLOAD] Thumbnail creation failed (non-blocking):', thumbErr.message);
        }

        return { publicUrl, thumbnail: thumbnailBase64 };
    } catch (error) {
        console.error('[UPLOAD] Error uploading to storage:', error);
        return null;
    }
}

function _resolveFileExtension(blobType, fallbackUrl) {
    if (blobType === 'image/png') return 'png';
    if (blobType === 'image/webp') return 'webp';
    if (blobType === 'image/jpeg') return 'jpg';

    const rawExt = fallbackUrl?.split('.').pop()?.split('?')[0]?.toLowerCase();
    if (rawExt) return rawExt;
    return 'jpg';
}

/**
 * Save thumbnail to local storage for gallery fast-loading.
 */
async function _saveThumbnail(tryonId, thumbnailBase64) {
    try {
        const thumbStore = await chrome.storage.local.get('tryon_thumbnails');
        const thumbnails = thumbStore.tryon_thumbnails || {};
        thumbnails[tryonId] = thumbnailBase64;
        // Keep max 20 thumbnails
        const keys = Object.keys(thumbnails);
        if (keys.length > 20) {
            keys.slice(0, keys.length - 20).forEach(k => delete thumbnails[k]);
        }
        await chrome.storage.local.set({ tryon_thumbnails: thumbnails });
    } catch (err) {
        console.warn('[UPLOAD] Thumbnail save failed (non-blocking):', err.message);
    }
}
