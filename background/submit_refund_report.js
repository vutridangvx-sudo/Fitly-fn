/**
 * File: submit_refund_report.js
 * Purpose: Upload composite image + INSERT refund_reports row khi user báo hoàn gem
 * Layer: Application / Infrastructure
 * Domain: Refund → [quality assurance flow]
 *
 * Data Contract:
 * - Input:  { tryonHistoryId, modelImageUrl, clothingImageUrl, resultImageUrl,
 *             compositeImageBase64, reason, refundAmount }
 * - Output: { success, reportId } | { success: false, error }
 *
 * Flow:
 * 1. Validate auth + input
 * 2. Upload composite image base64 → Supabase Storage bucket "refund-reports"
 * 3. INSERT row vào refund_reports table
 * 4. Return reportId
 *
 * Security: RLS ensures user can only INSERT for own user_id.
 * Edge Cases: Upload fail → still INSERT row without composite_image_url
 */

import { supabase } from '../extension/config.js';
import { getAuthToken } from './auth_state_manager.js';
import { SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';

/**
 * Handle SUBMIT_REFUND_REPORT message from sidebar.
 *
 * @param {object} data
 * @param {string}  data.tryonHistoryId     - ID of related tryon_history row
 * @param {string}  data.modelImageUrl      - Full-body model image URL
 * @param {string}  data.clothingImageUrl   - Clothing item image URL
 * @param {string}  data.resultImageUrl     - Try-on result image URL
 * @param {string}  data.compositeImageBase64 - Base64 composite image (3-in-1)
 * @param {string}  data.reason             - Refund reason text
 * @param {number}  data.refundAmount       - Gems refunded
 * @returns {{ success: boolean, reportId?: string, error?: string }}
 */
export async function handleSubmitRefundReport(data) {
    log('[REFUND_REPORT] Processing refund report submission');

    try {
        const token = await getAuthToken();
        if (!token) {
            return { success: false, error: 'Unauthorized' };
        }

        const userData = await chrome.storage.local.get(['user']);
        const userId = userData.user?.id;
        if (!userId) {
            return { success: false, error: 'User missing' };
        }

        // STEP 1: Generate report ID upfront for storage path
        const reportId = crypto.randomUUID();

        // STEP 2: Upload composite image to Storage (best-effort)
        let compositeImageUrl = null;
        if (data.compositeImageBase64) {
            compositeImageUrl = await _uploadCompositeImage(
                data.compositeImageBase64, userId, reportId
            );
        }

        // STEP 3: INSERT refund_reports row
        const insertPayload = {
            id: reportId,
            user_id: userId,
            tryon_history_id: data.tryonHistoryId || null,
            composite_image_url: compositeImageUrl,
            model_image_url: data.modelImageUrl || null,
            clothing_image_url: data.clothingImageUrl || null,
            result_image_url: data.resultImageUrl || null,
            reason: data.reason || 'User reported unsatisfied result',
            refund_amount: data.refundAmount || 0,
            status: 'pending',
        };

        const { error: insertError } = await supabase
            .from('refund_reports')
            .insert(insertPayload);

        if (insertError) {
            console.error('[REFUND_REPORT] DB insert failed:', insertError.message);
            return { success: false, error: 'Failed to save refund report' };
        }

        log('[REFUND_REPORT] ✅ Report saved:', reportId);
        return { success: true, reportId };

    } catch (error) {
        console.error('[REFUND_REPORT] Unexpected error:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Upload composite base64 image to Supabase Storage.
 * Returns public URL or null on failure.
 */
async function _uploadCompositeImage(base64Data, userId, reportId) {
    try {
        // Convert base64 → Blob
        const byteString = atob(base64Data.split(',')[1] || base64Data);
        const mimeMatch = base64Data.match(/^data:([^;]+);/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

        const arrayBuffer = new ArrayBuffer(byteString.length);
        const uint8Array = new Uint8Array(arrayBuffer);
        for (let i = 0; i < byteString.length; i++) {
            uint8Array[i] = byteString.charCodeAt(i);
        }
        const blob = new Blob([uint8Array], { type: mimeType });

        const fileExt = mimeType === 'image/png' ? 'png' : 'jpg';
        const filePath = `${userId}/${reportId}.${fileExt}`;

        const { error: uploadError } = await supabase
            .storage
            .from('refund-reports')
            .upload(filePath, blob, {
                contentType: mimeType,
                upsert: false,
            });

        if (uploadError) {
            console.warn('[REFUND_REPORT] Storage upload failed:', uploadError.message);
            return null;
        }

        // Get signed URL (valid 365 days — admin review timeframe)
        const { data: signedData, error: signedError } = await supabase
            .storage
            .from('refund-reports')
            .createSignedUrl(filePath, 60 * 60 * 24 * 365);

        if (signedError || !signedData?.signedUrl) {
            console.warn('[REFUND_REPORT] Signed URL failed, using path reference');
            return `refund-reports/${filePath}`;
        }

        return signedData.signedUrl;

    } catch (err) {
        console.warn('[REFUND_REPORT] Composite image upload error:', err.message);
        return null;
    }
}
