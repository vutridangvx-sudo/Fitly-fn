/**
 * File: call_edge_with_retry.js
 * Purpose: Call Supabase Edge Function for try-on with timeout + 401 auto-retry
 * Layer: Application / Infrastructure
 * Domain: API → [try-on flow]
 *
 * Data Contract:
 * - Input:  { modelImage, clothingImages, quality, accessToken, tryOnMode }
 * - Output: parsed JSON result from Edge Function
 * - Throws: typed error { errorCode, message, retry_after? }
 *
 * Extracted from: process_tryon.js handleProcessTryOn (lines 296-412)
 */

import { forceRefreshToken } from './auth_state_manager.js';
import { SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';

const EDGE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_RETRY_DELAYS_MS = [2000, 5000, 10000]; // 2s, 5s, 10s exponential backoff

async function _readErrorPayload(response) {
    const jsonBody = await response.clone().json().catch(() => null);
    const textBody = await response.clone().text().catch(() => '');
    const normalizedText = typeof textBody === 'string' ? textBody.trim() : '';

    return {
        jsonBody,
        textBody: normalizedText,
    };
}

/**
 * Call the process-tryon Edge Function with automatic 401/403/429 handling.
 *
 * @param {object} params
 * @param {string} params.modelImage - Base64 or URL of model image
 * @param {Array}  params.clothingImages - Array of clothing image objects
 * @param {string} params.quality - 'standard' or 'hd'
 * @param {string} params.accessToken - JWT access token
 * @param {string} [params.tryOnMode] - 'copy_outfit' | 'style_items'
 * @param {boolean} [params.bypassCache] - Skip server-side result cache and force a fresh AI run
 * @param {string} [params.providerPreference] - 'replicate' | 'openrouter' | 'auto'
 * @param {boolean} [params.disableProviderFallback] - Force a single provider path (defaults to true for try-on)
 * @param {string} [params.tryonId] - Client-generated UUID so the request can be cancelled mid-flight
 * @param {AbortSignal} [params.signal] - Optional external abort signal
 * @returns {object} Parsed JSON result from Edge Function
 * @throws {{ errorCode: string, message: string, retry_after?: number }}
 */
export async function callEdgeWithRetry({
    modelImage,
    clothingImages,
    quality,
    accessToken,
    tryOnMode,
    providerPreference = 'openrouter',
    bypassCache = false,
    disableProviderFallback = true,
    tryonId = null,
    replicateApiKey = null,
    signal = null,
}) {
    log('[EDGE] Calling Edge Function...');
    const edgeCallStart = Date.now();

    // First attempt
    let response;
    try {
        response = await _callTryOnEdge(accessToken, {
            modelImage,
            clothingImages,
            quality,
            tryOnMode,
            providerPreference,
            bypassCache,
            disableProviderFallback,
            tryonId,
            replicateApiKey,
            signal,
        });
    } catch (fetchErr) {
        if (fetchErr.name === 'AbortError') {
            const timeoutErr = new Error('Xử lý ảnh quá lâu (timeout). Vui lòng thử lại.');
            timeoutErr.errorCode = 'TIMEOUT';
            throw timeoutErr;
        }
        throw fetchErr;
    }

    const edgeCallTime = Date.now() - edgeCallStart;
    log('[EDGE] Edge Function responded in', edgeCallTime, 'ms | status:', response.status);

    // 401/403 → force refresh token and retry once
    if (!response.ok && (response.status === 401 || response.status === 403)) {
        const errBody = await response.clone().json().catch(() => ({}));
        console.error('[EDGE] ❌ Got', response.status, '| body:', JSON.stringify(errBody));
        log('[EDGE] Force refreshing token for retry...');

        let newAccessToken;
        try {
            newAccessToken = await forceRefreshToken(true);
            if (newAccessToken && newAccessToken === accessToken) {
                console.error('[EDGE] ⚠️ Retry token is SAME as original — no actual refresh');
                newAccessToken = null;
            }
        } catch (refreshErr) {
            console.error('[EDGE] ❌ forceRefreshToken threw on retry:', refreshErr.message);
            newAccessToken = null;
        }

        if (!newAccessToken) {
            const authErr = new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
            authErr.errorCode = 'AUTH_EXPIRED';
            throw authErr;
        }

        // Retry with new token
        log('[EDGE] Token refreshed, retrying call...');
        try {
            response = await _callTryOnEdge(newAccessToken, {
                modelImage,
                clothingImages,
                quality,
                tryOnMode,
                providerPreference,
                bypassCache,
                disableProviderFallback,
                tryonId,
                replicateApiKey,
                signal,
            });
        } catch (retryFetchErr) {
            if (retryFetchErr.name === 'AbortError') {
                const retryTimeoutErr = new Error('Xử lý ảnh quá lâu (timeout). Vui lòng thử lại.');
                retryTimeoutErr.errorCode = 'TIMEOUT';
                throw retryTimeoutErr;
            }
            throw retryFetchErr;
        }
        log('[EDGE] Retry call status:', response.status);

        // Retry also got auth error
        if (!response.ok && (response.status === 401 || response.status === 403)) {
            const retryAuthErr = new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
            retryAuthErr.errorCode = 'AUTH_EXPIRED';
            throw retryAuthErr;
        }
    }

    // FIX (MEDIUM #9): Handle HTTP 429 rate limit with exponential backoff.
    if (!response.ok && response.status === 429) {
        const { jsonBody: errBody } = await _readErrorPayload(response);
        const errorBody = errBody || {};
        const retryAfterHeader = response.headers.get('Retry-After');
        let waitMs = null;

        // Priority 1: Retry-After header (seconds)
        if (retryAfterHeader) {
            const parsed = parseInt(retryAfterHeader, 10);
            if (Number.isFinite(parsed) && parsed > 0) {
                waitMs = parsed * 1000;
                console.warn('[EDGE] 429 with Retry-After header:', parsed, 's');
            }
        }

        // Priority 2: retry_after from response body
        if (!waitMs && errorBody?.retry_after) {
            const parsed = parseInt(errorBody.retry_after, 10);
            if (Number.isFinite(parsed) && parsed > 0) {
                waitMs = parsed * 1000;
                console.warn('[EDGE] 429 with retry_after from body:', parsed, 's');
            }
        }

        // Priority 3: exponential backoff from fixed delays
        if (!waitMs) {
            for (let i = 0; i < RATE_LIMIT_RETRY_DELAYS_MS.length; i++) {
                const delay = RATE_LIMIT_RETRY_DELAYS_MS[i];
                console.warn(`[EDGE] 429 — waiting ${delay}ms before retry (attempt ${i + 1}/${RATE_LIMIT_RETRY_DELAYS_MS.length})`);
                if (signal?.aborted) {
                    const cancelErr = new Error('Yêu cầu đã bị dừng.');
                    cancelErr.errorCode = 'USER_CANCELLED';
                    throw cancelErr;
                }
                await new Promise(resolve => setTimeout(resolve, delay));
                log('[EDGE] Retrying after backoff...');
                try {
                    response = await _callTryOnEdge(accessToken, {
                        modelImage, clothingImages, quality, tryOnMode,
                        providerPreference, bypassCache, disableProviderFallback, tryonId, signal,
                    });
                } catch (retryErr) {
                    if (retryErr.name === 'AbortError') {
                        const tErr = new Error('Xử lý ảnh quá lâu (timeout). Vui lòng thử lại.');
                        tErr.errorCode = 'TIMEOUT';
                        throw tErr;
                    }
                    throw retryErr;
                }
                if (response.ok) {
                    return await response.json();
                }
                if (response.status !== 429) break;
            }
        } else {
            // Use Retry-After / retry_after with max cap of 60s
            const cappedWaitMs = Math.min(waitMs, 60_000);
            console.warn(`[EDGE] 429 — waiting ${cappedWaitMs}ms (from server)`);
            if (signal?.aborted) {
                const cancelErr = new Error('Yêu cầu đã bị dừng.');
                cancelErr.errorCode = 'USER_CANCELLED';
                throw cancelErr;
            }
            await new Promise(resolve => setTimeout(resolve, cappedWaitMs));
            log('[EDGE] Retrying after server-requested wait...');
            try {
                response = await _callTryOnEdge(accessToken, {
                    modelImage, clothingImages, quality, tryOnMode,
                    providerPreference, bypassCache, disableProviderFallback, tryonId, signal,
                });
            } catch (retryErr) {
                if (retryErr.name === 'AbortError') {
                    const tErr = new Error('Xử lý ảnh quá lâu (timeout). Vui lòng thử lại.');
                    tErr.errorCode = 'TIMEOUT';
                    throw tErr;
                }
                throw retryErr;
            }
            if (response.ok) {
                return await response.json();
            }
        }

        // Exhausted all retries — surface as RATE_LIMITED
        if (!response.ok && response.status === 429) {
            const limitErr = new Error('Quá nhiều yêu cầu. Vui lòng chờ ít phút rồi thử lại.');
            limitErr.errorCode = 'RATE_LIMITED';
            limitErr.retry_after = null;
            throw limitErr;
        }
    }

    // Non-auth, non-rate-limit errors
    if (!response.ok) {
        const { jsonBody, textBody } = await _readErrorPayload(response);
        const errorResult = jsonBody || {};
        const message = errorResult.message
            || errorResult.error
            || textBody
            || `Lỗi AI try-on (${response.status})`;
        const apiErr = new Error(message);
        apiErr.errorCode = errorResult.error || `HTTP_${response.status}`;
        apiErr.retry_after = errorResult.retry_after ?? null;
        apiErr.detail = errorResult.detail ?? null;
        apiErr.provider_debug = errorResult.provider_debug ?? null;
        apiErr.signal = errorResult.signal ?? null;
        apiErr.tryon_id = errorResult.tryon_id ?? null;
        apiErr.gems_remaining = errorResult.gems_remaining;
        apiErr.warning_codes = Array.isArray(errorResult.warning_codes) ? errorResult.warning_codes : [];
        apiErr.guard_results = errorResult.guard_results ?? null;
        apiErr.guard_debug = errorResult.guard_debug ?? null;
        apiErr.refunded = errorResult.refunded === true;
        throw apiErr;
    }

    return await response.json();
}

/**
 * Execute a single Edge Function call with timeout.
 */
function _callTryOnEdge(token, {
    modelImage,
    clothingImages,
    quality,
    tryOnMode,
    providerPreference,
    bypassCache,
    disableProviderFallback,
    tryonId,
    replicateApiKey = null,
    signal: externalSignal,
}) {
    const controller = new AbortController();
    const abortFromExternal = () => {
        controller.abort(externalSignal?.reason || new DOMException('The operation was aborted.', 'AbortError'));
    };
    if (externalSignal) {
        if (externalSignal.aborted) {
            abortFromExternal();
        } else {
            externalSignal.addEventListener('abort', abortFromExternal, { once: true });
        }
    }
    const timeoutId = setTimeout(() => controller.abort(), EDGE_TIMEOUT_MS);

    return fetch(`${SUPABASE_URL}/functions/v1/process-tryon`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
            'Authorization': `Bearer ${SUPABASE_AUTH_KEY}`,
            'X-User-Token': token,
            'apikey': SUPABASE_AUTH_KEY,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model_image: modelImage,
            clothing_images: clothingImages,
            quality: quality || 'standard',
            bypass_cache: !!bypassCache,
            provider_preference: providerPreference || 'openrouter',
            disable_provider_fallback: !!disableProviderFallback,
            tryon_mode: tryOnMode || undefined,
            tryon_id: tryonId || undefined,
            // User's own Replicate API key (optional override, validated client-side before sending)
            ...(replicateApiKey ? { replicate_api_key: replicateApiKey } : {}),
        }),
    }).finally(() => {
        clearTimeout(timeoutId);
        if (externalSignal) {
            externalSignal.removeEventListener('abort', abortFromExternal);
        }
    });
}
