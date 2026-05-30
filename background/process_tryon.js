/**
 * File: process_tryon.js
 * Purpose: Orchestrate AI Virtual Try-On flow — auth, compress, call Edge, upload result
 * Layer: Application / Feature (Orchestrator)
 *
 * Data Contract:
 * - Exports: handleProcessTryOn, handleRefundGems
 *
 * REFACTOR NOTE: Logic extracted to sub-modules:
 * - resolve_tryon_auth.js  → auth + demo mode resolution
 * - call_edge_with_retry.js → Edge Function call + 401 retry
 * - upload_tryon_result.js  → permanent storage upload + DB update
 */

import { supabase } from '../extension/config.js';
import { isDemoMode, getAuthToken } from './auth_state_manager.js';
import { demoState, SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { handleSaveRecentClothing } from './recent_clothing_manager.js';
import { compressImageBlob, blobToBase64, COMPRESS_MAX_DIMENSION, COMPRESS_QUALITY } from './image_compressor.js';
import { isGuestMode } from './auth_handlers.js';
import { log } from './debug_logger.js';

import { resolveTryOnAuth } from './resolve_tryon_auth.js';
import { callEdgeWithRetry } from './call_edge_with_retry.js';
import { uploadAndPersistResult } from './upload_tryon_result.js';

const activeTryOnRequests = new Map();
const CANCEL_RETRY_DELAYS_MS = [150, 300, 600, 1000, 1500, 2200];
const _PENDING_TRYON_KEY = 'fitly_pending_tryon';

function _persistTryOnPhase(tryonId, phase, extra = {}) {
    chrome.storage.session.set({
        [_PENDING_TRYON_KEY]: { tryonId, phase, timestamp: Date.now(), ...extra }
    }).catch(() => { });
}

function _clearPendingTryOn() {
    chrome.storage.session.remove(_PENDING_TRYON_KEY).catch(() => { });
}

function _normalizeMetadataText(value) {
    if (typeof value !== 'string') return undefined;
    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized || undefined;
}

function _normalizeFitIntent(value) {
    const normalized = _normalizeMetadataText(value)?.toLowerCase();
    if (!normalized) return undefined;
    if (['fitted', 'slim', 'tailored', 'body-hugging'].includes(normalized)) return 'fitted';
    if (['regular', 'classic', 'standard'].includes(normalized)) return 'regular';
    if (['relaxed', 'loose', 'flowy', 'boxy'].includes(normalized)) return 'relaxed';
    if (['oversized', 'baggy', 'drop-shoulder'].includes(normalized)) return 'oversized';
    return undefined;
}

function _normalizeClothingPayloadItem(item = {}) {
    return {
        ...item,
        color: _normalizeMetadataText(item.color),
        material: _normalizeMetadataText(item.material),
        pattern: _normalizeMetadataText(item.pattern),
        fit_intent: _normalizeFitIntent(item.fit_intent),
        silhouette_notes: _normalizeMetadataText(item.silhouette_notes),
    };
}

function _buildCancelledResponse(cancelResult = {}, tryonId = null) {
    const alreadyFinished = cancelResult.already_finished === true;
    return {
        success: false,
        cancelled: !alreadyFinished,
        alreadyFinished,
        error: cancelResult.message || (alreadyFinished
            ? 'Ảnh đã hoàn tất nên không thể dừng nữa.'
            : 'Đã dừng thử đồ. Token không bị trừ.'),
        errorCode: 'USER_CANCELLED',
        tryon_id: cancelResult.tryon_id || tryonId || null,
        gems_remaining: cancelResult.gems_remaining,
        refunded: cancelResult.refunded === true,
    };
}

async function _cancelTryOnOnServer({ tryonId, accessToken }) {
    for (let attempt = 0; attempt < CANCEL_RETRY_DELAYS_MS.length; attempt++) {
        try {
            const response = await fetch(`${SUPABASE_URL}/functions/v1/cancel-tryon`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${SUPABASE_AUTH_KEY}`,
                    'X-User-Token': accessToken,
                    'apikey': SUPABASE_AUTH_KEY,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ tryon_id: tryonId }),
            });

            const payload = await response.json().catch(() => ({}));

            if (response.ok) {
                return {
                    success: true,
                    tryon_id: payload.tryon_id || tryonId,
                    status: payload.status || null,
                    refunded: payload.refunded === true,
                    gems_remaining: payload.gems_remaining,
                    already_finished: payload.already_finished === true || payload.status === 'completed',
                    message: payload.message || null,
                };
            }

            if (response.status === 404 || payload.error === 'TRYON_NOT_FOUND') {
                if (attempt < CANCEL_RETRY_DELAYS_MS.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, CANCEL_RETRY_DELAYS_MS[attempt]));
                    continue;
                }

                return {
                    success: true,
                    tryon_id: tryonId,
                    status: 'cancel_pending',
                    refunded: false,
                    message: 'Đã dừng thử đồ. Token sẽ không bị trừ.',
                };
            }

            return {
                success: false,
                tryon_id: tryonId,
                error: payload.message || payload.error || `Cancel try-on failed (${response.status})`,
            };
        } catch (error) {
            if (attempt < CANCEL_RETRY_DELAYS_MS.length - 1) {
                await new Promise(resolve => setTimeout(resolve, CANCEL_RETRY_DELAYS_MS[attempt]));
                continue;
            }

            return {
                success: false,
                tryon_id: tryonId,
                error: error.message || 'Không thể gửi yêu cầu dừng thử đồ.',
            };
        }
    }

    return {
        success: true,
        tryon_id: tryonId,
        status: 'cancel_pending',
        refunded: false,
        message: 'Đã dừng thử đồ. Token sẽ không bị trừ.',
    };
}

export async function handleProcessTryOn(data) {
    log('[TRYON] handleProcessTryOn START |', new Date().toISOString());
    const tryonId = data.tryon_id || globalThis.crypto?.randomUUID?.() || `tryon-${Date.now()}`;
    const requestState = {
        tryonId,
        controller: new AbortController(),
        cancelRequested: false,
        cancelPromise: null,
    };
    activeTryOnRequests.set(tryonId, requestState);

    // STEP 1: Resolve auth — may return demo response early
    let authResult;
    try {
        authResult = await resolveTryOnAuth(data);
    } catch (authErr) {
        activeTryOnRequests.delete(tryonId);
        return { success: false, error: authErr.message, errorCode: authErr.errorCode };
    }

    if (authResult.demoResponse) {
        activeTryOnRequests.delete(tryonId);
        return authResult.demoResponse;
    }

    const { accessToken } = authResult;

    // STEP 2: SW keep-alive — prevent Chrome from killing SW during long processing
    // Chrome MV3 gives 30s before termination; 25s keeps us safely within
    const keepAliveInterval = setInterval(() => {
        chrome.runtime.getPlatformInfo().catch(() => { });
    }, 25000);

    try {
        // STEP 3: Normalize + compress images
        const { modelImage, compressedClothing } = await _prepareImages(data);

        _persistTryOnPhase(tryonId, 'calling_edge');

        // STEP 4: Call Edge Function with OpenRouter-first routing
        const result = await callEdgeWithRetry({
            modelImage,
            clothingImages: compressedClothing,
            quality: data.quality || 'standard',
            accessToken,
            tryonId,
            tryOnMode: data.tryon_mode,
            providerPreference: data.provider_preference || 'openrouter',
            bypassCache: !!data.bypass_cache,
            disableProviderFallback: data.disable_provider_fallback !== undefined
                ? !!data.disable_provider_fallback
                : true,
            // User's own Replicate API key (optional override for system key)
            replicateApiKey: typeof data.replicate_api_key === 'string' && data.replicate_api_key.startsWith('r8_')
                ? data.replicate_api_key
                : undefined,
            signal: requestState.controller.signal,
        });

        // STEP 5: Save recent clothing
        if (compressedClothing.length > 0 && compressedClothing[0].image) {
            await handleSaveRecentClothing({
                imageUrl: compressedClothing[0].image,
                sourceUrl: data.source_url || '',
                name: compressedClothing[0].name,
            });
        }

        // STEP 6: Update gems balance
        if (result.gems_remaining !== undefined) {
            demoState.gemsBalance = result.gems_remaining;
            chrome.runtime.sendMessage({
                type: 'GEMS_BALANCE_UPDATED',
                balance: result.gems_remaining
            }).catch(() => { });
        }

        // STEP 7: Upload result to permanent storage
        _persistTryOnPhase(tryonId, 'uploading', { resultImageUrl: result.result_image_url });

        const finalImageUrl = await uploadAndPersistResult({
            tryonId: result.tryon_id,
            tempUrl: result.result_image_url,
        });

        return {
            success: true,
            result_image_url: finalImageUrl,
            result_image: result.result_image,
            tryon_id: result.tryon_id || tryonId,
            gems_used: result.gems_used,
            gems_remaining: result.gems_remaining,
            quality: data.quality || 'standard',
            cached: result.cached || false,
            prompt_used: result.prompt_used || null,
            provider: result.provider || result.provider_used || null,
            model: result.model || null,
            mode_used: result.mode_used || data.tryon_mode || null,
            warning: result.warning || null,
            warning_codes: result.warning_codes || [],
            guard_results: result.guard_results || null,
        };
    } catch (error) {
        if (error.errorCode === 'USER_CANCELLED' || (error.name === 'AbortError' && requestState.cancelRequested)) {
            const cancelResult = await (requestState.cancelPromise || Promise.resolve({
                success: true,
                tryon_id: tryonId,
                message: 'Đã dừng thử đồ. Token không bị trừ.',
            }));
            if (cancelResult?.success === false) {
                return {
                    success: false,
                    error: cancelResult.error || 'Không thể dừng thử đồ.',
                    errorCode: 'CANCEL_FAILED',
                };
            }
            return _buildCancelledResponse(cancelResult, tryonId);
        }

        // Typed errors from sub-modules
        if (error.errorCode) {
            return {
                success: false,
                error: error.message,
                errorCode: error.errorCode,
                retry_after: error.retry_after ?? null,
                detail: error.detail ?? null,
                provider_debug: error.provider_debug ?? null,
                signal: error.signal ?? null,
                tryon_id: error.tryon_id || tryonId || null,
                gems_remaining: error.gems_remaining,
                warning_codes: Array.isArray(error.warning_codes) ? error.warning_codes : [],
                guard_results: error.guard_results ?? null,
                guard_debug: error.guard_debug ?? null,
                refunded: error.refunded === true,
            };
        }
        // Network / unexpected errors
        console.error('[Fitly] Process try-on error:', error);
        if (error.name === 'AbortError') {
            return { success: false, error: 'Xử lý ảnh quá lâu. Vui lòng thử lại.', errorCode: 'TIMEOUT' };
        }
        return { success: false, error: 'Lỗi kết nối AI service. Vui lòng kiểm tra mạng.', errorCode: 'NETWORK_ERROR' };
    } finally {
        clearInterval(keepAliveInterval);
        activeTryOnRequests.delete(tryonId);
        _clearPendingTryOn();
    }
}

export async function handleCancelTryOn(data = {}) {
    const tryonId = data.tryon_id || data.tryonId;
    if (!tryonId) {
        return { success: false, error: 'Missing tryon_id' };
    }

    const accessToken = await getAuthToken();
    if (!accessToken) {
        return { success: false, error: 'Unauthorized' };
    }

    let requestState = activeTryOnRequests.get(tryonId);
    if (!requestState) {
        requestState = {
            tryonId,
            controller: null,
            cancelRequested: true,
            cancelPromise: null,
        };
        activeTryOnRequests.set(tryonId, requestState);
    }

    requestState.cancelRequested = true;

    if (!requestState.cancelPromise) {
        requestState.cancelPromise = _cancelTryOnOnServer({ tryonId, accessToken });
    }

    try {
        requestState.controller?.abort(new DOMException('User cancelled try-on.', 'AbortError'));
    } catch (_) {
        // Ignore controller abort issues; server-side cancel still handles the request.
    }

    const cancelResult = await requestState.cancelPromise;
    if (!cancelResult?.success) {
        if (!requestState.controller) {
            activeTryOnRequests.delete(tryonId);
        }
        return { success: false, error: cancelResult?.error || 'Không thể dừng thử đồ.' };
    }

    if (!requestState.controller) {
        activeTryOnRequests.delete(tryonId);
    }

    return {
        success: true,
        cancelled: cancelResult.already_finished !== true,
        alreadyFinished: cancelResult.already_finished === true,
        tryon_id: cancelResult.tryon_id || tryonId,
        gems_remaining: cancelResult.gems_remaining,
        refunded: cancelResult.refunded === true,
        message: cancelResult.message || (cancelResult.already_finished
            ? 'Ảnh đã hoàn tất nên không thể dừng nữa.'
            : 'Đã dừng thử đồ. Token không bị trừ.'),
    };
}

/**
 * Normalize clothing images array and compress large base64 images.
 */
async function _prepareImages(data) {
    let clothingImages = [];
    if (data.clothing_images && Array.isArray(data.clothing_images)) {
        clothingImages = data.clothing_images.map(item => _normalizeClothingPayloadItem(item));
    } else if (data.clothing_image) {
        clothingImages = [{
            image: data.clothing_image,
            category: data.clothing_category || 'top',
            name: data.clothing_name || 'Item',
            image_type: data.image_type || 'unknown',
            color: _normalizeMetadataText(data.color),
            material: _normalizeMetadataText(data.material),
            pattern: _normalizeMetadataText(data.pattern),
            fit_intent: _normalizeFitIntent(data.fit_intent),
            silhouette_notes: _normalizeMetadataText(data.silhouette_notes),
        }];
    }

    const compressedClothing = await Promise.all(clothingImages.map(async (item) => {
        if (item.image && item.image.startsWith('data:') && item.image.length > 500_000) {
            try {
                const resp = await fetch(item.image);
                const blob = await resp.blob();
                const compressedBlob = await compressImageBlob(blob, COMPRESS_MAX_DIMENSION, COMPRESS_QUALITY);
                return { ...item, image: await blobToBase64(compressedBlob) };
            } catch (_) { return item; }
        }
        return item;
    }));

    let modelImage = data.model_image || data.person_image;
    if (modelImage && modelImage.startsWith('data:') && modelImage.length > 500_000) {
        try {
            const resp = await fetch(modelImage);
            const blob = await resp.blob();
            const compressedBlob = await compressImageBlob(blob, COMPRESS_MAX_DIMENSION, COMPRESS_QUALITY);
            modelImage = await blobToBase64(compressedBlob);
        } catch (compressErr) {
            console.warn('[TRYON] Model image compression failed, using original:', compressErr.message);
        }
    }

    return { modelImage, compressedClothing };
}

// ============================================================================
// REFUND ABUSE PREVENTION — Rate-limit + validation (security fix)
// ============================================================================
const _refundRateLimit = new Map();  // key: userId → { count, windowStart }
const _REFUND_MAX_PER_WINDOW = 3;
const _REFUND_WINDOW_MS = 60_000;   // 1 minute
const _GEM_COST_STANDARD = 10;       // Must match frontend GEM_COST_STANDARD

/** Check rate limit — returns true if allowed, false if exceeded */
function _checkRefundRateLimit(userId) {
    const now = Date.now();

    // Memory cleanup: purge expired entries when Map grows large
    if (_refundRateLimit.size > 50) {
        for (const [key, entry] of _refundRateLimit) {
            if (now - entry.windowStart > _REFUND_WINDOW_MS * 2) {
                _refundRateLimit.delete(key);
            }
        }
    }

    const entry = _refundRateLimit.get(userId);

    if (!entry || (now - entry.windowStart) > _REFUND_WINDOW_MS) {
        // New window
        _refundRateLimit.set(userId, { count: 1, windowStart: now });
        return true;
    }

    if (entry.count >= _REFUND_MAX_PER_WINDOW) {
        return false;  // Rate limited
    }

    entry.count++;
    return true;
}

export async function handleRefundGems(data) {
    const guestMode = await isGuestMode();
    const demoMode = await isDemoMode();
    const refundAmount = data.amount || 1;

    log('[Fitly] Processing gem refund:', data.reason, 'Amount:', refundAmount);

    // FIX (LOW #15): Generate a refund audit ID so every refund operation is traceable.
    // The RPC stores p_tryon_id; when data.tryonId is absent or invalid, generate a UUID.
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let auditRefundId = null;
    if (data.tryonId && uuidRegex.test(data.tryonId)) {
        auditRefundId = data.tryonId;
    } else {
        try {
            auditRefundId = globalThis.crypto?.randomUUID?.() || null;
        } catch (e) {
            auditRefundId = null;
        }
    }

    // SECURITY: Validate refund amount — only allow standard gem cost
    if (refundAmount > _GEM_COST_STANDARD || refundAmount <= 0) {
        console.warn('[Fitly] Refund rejected: invalid amount', refundAmount, 'expected <=', _GEM_COST_STANDARD);
        return { success: false, error: 'Invalid refund amount' };
    }

    // SECURITY: maxBalance cap — refund must not push balance above pre-tryon level
    const maxBalance = typeof data.maxBalance === 'number' ? data.maxBalance : null;

    if (demoMode || guestMode) {
        // SECURITY: Guest/demo rate-limit using session key
        const guestKey = 'guest_' + (guestMode ? 'guest' : 'demo');
        if (!_checkRefundRateLimit(guestKey)) {
            return { success: false, error: 'Quá nhiều yêu cầu hoàn gem. Vui lòng thử lại sau.' };
        }

        let currentBalance = demoState.gemsBalance;
        if (guestMode) {
            const storageData = await chrome.storage.local.get('guest_gems_balance');
            currentBalance = storageData.guest_gems_balance ?? demoState.gemsBalance;
        }

        // SECURITY: Cap refund so balance never exceeds pre-tryon level
        let cappedRefund = refundAmount;
        if (maxBalance != null) {
            cappedRefund = Math.min(refundAmount, Math.max(0, maxBalance - currentBalance));
            if (cappedRefund <= 0) {
                return { success: true, gems_remaining: currentBalance, newBalance: currentBalance, capped: true };
            }
        }

        const newBalance = currentBalance + cappedRefund;
        demoState.gemsBalance = newBalance;

        if (guestMode) {
            await chrome.storage.local.set({ guest_gems_balance: newBalance });
        }

        chrome.runtime.sendMessage({
            type: 'GEMS_BALANCE_UPDATED',
            balance: newBalance
        }).catch(() => { });

        return { success: true, gems_remaining: newBalance };
    }

    try {
        const token = await getAuthToken();
        if (!token) return { success: false, error: 'Unauthorized' };

        const tokenData = await chrome.storage.local.get(['user']);
        const userId = tokenData.user?.id;
        if (!userId) return { success: false, error: 'User missing' };

        // SECURITY: Rate-limit per authenticated user
        if (!_checkRefundRateLimit(userId)) {
            console.warn('[Fitly] Refund rate-limited for user:', userId);
            return { success: false, error: 'Quá nhiều yêu cầu hoàn gem. Vui lòng thử lại sau.' };
        }

        // SECURITY: If maxBalance provided, cap refund to prevent balance exceeding pre-tryon level
        let cappedAmount = refundAmount;
        if (maxBalance != null) {
            // First get current balance to compute cap
            const { data: currentBal } = await supabase
                .from('profiles')
                .select('gems_balance')
                .eq('id', userId)
                .single();
            if (currentBal?.gems_balance != null) {
                cappedAmount = Math.min(refundAmount, Math.max(0, maxBalance - currentBal.gems_balance));
                if (cappedAmount <= 0) {
                    return { success: true, gems_remaining: currentBal.gems_balance, newBalance: currentBal.gems_balance, capped: true };
                }
            }
        }

        const { data: newBalance, error: rpcError } = await supabase.rpc('refund_gems_atomic', {
            p_user_id: userId,
            p_amount: cappedAmount,
            p_tryon_id: auditRefundId || null
        });

        if (rpcError) {
            console.error('[Fitly] DB Refund RPC failed:', rpcError.message, rpcError.code);
            return { success: false, error: 'Refund request failed: ' + rpcError.message };
        }

        const result = { gems_remaining: newBalance };

        if (result.gems_remaining !== undefined) {
            demoState.gemsBalance = result.gems_remaining;
            chrome.runtime.sendMessage({
                type: 'GEMS_BALANCE_UPDATED',
                balance: result.gems_remaining
            }).catch(() => { });
        }

        return { success: true, gems_remaining: result.gems_remaining, newBalance: result.gems_remaining };
    } catch (error) {
        console.error('[Fitly] handleRefundGems error:', error);
        return { success: false, error: error.message };
    }
}
