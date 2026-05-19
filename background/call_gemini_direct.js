/**
 * File: call_gemini_direct.js
 * Purpose: Call Google Generative AI (Gemini) API directly for virtual try-on
 * Layer: Application / Infrastructure
 * Domain: API → [try-on flow]
 *
 * Data Contract:
 * - Input:  { modelImage (base64/URL), clothingImages (array), quality }
 * - Output: { result_image (base64 data URL), tryon_id, gems_used, gems_remaining }
 * - Throws: typed error { errorCode, message }
 *
 * Features:
 * - Auto-discover available models via Google AI API
 * - Smart fallback: try models in priority order (newest + image-capable first)
 * - Cache working model to avoid repeated discovery
 *
 * NOTE: DEV/TESTING ONLY — requires a locally configured API key and bypasses auth/gems/rate-limit
 */

import { log } from './debug_logger.js';

// ─── CONFIG ──────────────────────────────────────────
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const DEV_GEMINI_API_KEY_STORAGE_KEY = 'fitly_dev_gemini_api_key';

/**
 * Fallback model list — đồng bộ với model đang chạy ổn định trong edge functions.
 * CHỈ dùng khi dynamic discovery thất bại.
 * Khi API trả danh sách models, hệ thống tự chọn model image-capable mới nhất
 * mà KHÔNG phụ thuộc vào list này → linh hoạt khi Google thêm/xóa model.
 *
 * Mapping từ edge functions (Replicate format → Google AI API format):
 *   process-tryon:    google/gemini-2.5-flash-image        → gemini-2.5-flash-image
 *   virtual-try-on:   google/gemini-3-pro-image-preview     → gemini-3-pro-image-preview
 *   virtual-try-on:   google/gemini-2.5-flash-image-preview → gemini-2.5-flash-image-preview
 *   refinement:       google/gemini-3.1-flash-image-preview → gemini-3.1-flash-image-preview
 */
const MODEL_PRIORITY = [
    'gemini-2.5-flash-image',                 // ✅ Đang chạy ổn định trong process-tryon
    'gemini-3-pro-image-preview',             // ✅ Primary model trong virtual-try-on
];

/** Model bị loại — preview không ổn định, dynamic discovery sẽ bỏ qua */
const BLOCKED_MODELS = [
    'gemini-3.1-flash-image-preview',
];

/**
 * Score a model name — số cao hơn = ưu tiên hơn.
 * Chiến lược: version cao → pro > flash → stable > exp → có 'image' keyword.
 */
function scoreModel(name) {
    let score = 0;
    // Version: extract X.Y hoặc X, nhân 100 để tạo khoảng cách lớn
    const verMatch = name.match(/(\d+)(?:\.(\d+))?/);
    if (verMatch) {
        score += (parseInt(verMatch[1]) * 100) + (parseInt(verMatch[2] || '0') * 10);
    }
    // Quality tier: pro > flash > others
    if (name.includes('pro')) score += 50;
    if (name.includes('flash')) score += 30;
    // Stability: stable > preview > exp
    if (name.includes('exp')) score -= 5;
    if (!name.includes('preview') && !name.includes('exp')) score += 10;
    // Image keyword bonus (strongly prefer dedicated image models)
    if (name.includes('image')) score += 40;
    return score;
}

/** Cache: model đã test thành công — tránh re-discover mỗi lần gọi */
let _cachedWorkingModel = null;
let _cacheExpiry = 0;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 phút
let _cachedApiKey = null;

async function getGeminiApiKey() {
    if (_cachedApiKey) {
        return _cachedApiKey;
    }

    const data = await chrome.storage.local.get([DEV_GEMINI_API_KEY_STORAGE_KEY]);
    const apiKey = String(data[DEV_GEMINI_API_KEY_STORAGE_KEY] || '').trim();

    if (!apiKey) {
        throw {
            errorCode: 'CONFIG_MISSING',
            message: `Gemini direct mode is disabled until ${DEV_GEMINI_API_KEY_STORAGE_KEY} is set in chrome.storage.local.`
        };
    }

    _cachedApiKey = apiKey;
    return apiKey;
}

// ─── MODEL DISCOVERY ─────────────────────────────────

/**
 * Query Google AI API để lấy danh sách models khả dụng.
 * Filter lấy models hỗ trợ generateContent.
 */
async function discoverAvailableModels() {
    try {
        const apiKey = await getGeminiApiKey();
        log('[GEMINI-DIRECT] 🔍 Discovering available models...');
        const resp = await fetch(`${API_BASE}/models?key=${apiKey}`);
        if (!resp.ok) {
            log('[GEMINI-DIRECT] ⚠️ Models list API failed:', resp.status);
            return null;
        }
        const data = await resp.json();
        const models = (data.models || [])
            .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
            .map(m => m.name.replace('models/', ''));
        log('[GEMINI-DIRECT] 📋 Available models:', models.length, 'found');
        return models;
    } catch (err) {
        log('[GEMINI-DIRECT] ⚠️ Model discovery failed:', err.message);
        return null;
    }
}

/**
 * Chọn model tốt nhất từ danh sách available models.
 * Chiến lược: DYNAMIC FIRST — tìm model có keyword 'image' từ API response,
 * sort theo score (version + tier + stability). Hardcode list chỉ là fallback.
 */
function selectBestModel(availableModels) {
    if (!availableModels || availableModels.length === 0) return null;

    // 1. DYNAMIC: Tìm tất cả model có keyword 'image' — loại bỏ blocked models
    const imageModels = availableModels.filter(m =>
        m.includes('image') && m.includes('gemini') && !BLOCKED_MODELS.includes(m)
    );
    if (imageModels.length > 0) {
        imageModels.sort((a, b) => scoreModel(b) - scoreModel(a));
        log('[GEMINI-DIRECT] ✅ Dynamic image model (best):', imageModels[0],
            '| score:', scoreModel(imageModels[0]),
            '| candidates:', imageModels.length);
        return imageModels[0];
    }

    // 2. FALLBACK: Match theo hardcode priority list
    for (const preferred of MODEL_PRIORITY) {
        if (availableModels.includes(preferred)) {
            log('[GEMINI-DIRECT] ✅ Fallback priority match:', preferred);
            return preferred;
        }
    }

    // 3. LAST RESORT: model gemini flash nào đó (có thể gen image nhưng không có keyword)
    const flashModels = availableModels.filter(m =>
        m.includes('flash') && m.includes('gemini')
    );
    if (flashModels.length > 0) {
        flashModels.sort((a, b) => scoreModel(b) - scoreModel(a));
        log('[GEMINI-DIRECT] ⚠️ Last resort flash model:', flashModels[0]);
        return flashModels[0];
    }

    return null;
}

/** Cached list of discovered available models */
let _cachedAvailableModels = null;

/**
 * Resolve model: check cache → discover → fallback to priority list.
 * Returns { preferred, availableModels } so caller can build smart try-order.
 */
async function resolveModel() {
    // Check cache
    if (_cachedWorkingModel && Date.now() < _cacheExpiry) {
        log('[GEMINI-DIRECT] 📦 Using cached model:', _cachedWorkingModel);
        return { preferred: _cachedWorkingModel, availableModels: _cachedAvailableModels };
    }

    // Discover via API
    const available = await discoverAvailableModels();
    _cachedAvailableModels = available;
    const best = selectBestModel(available);
    if (best) {
        _cachedWorkingModel = best;
        _cacheExpiry = Date.now() + CACHE_TTL_MS;
        return { preferred: best, availableModels: available };
    }

    // Fallback: return null, caller will use MODEL_PRIORITY
    log('[GEMINI-DIRECT] ⚠️ No model discovered, will try priority list sequentially');
    return { preferred: null, availableModels: null };
}

// ─── PROMPT ──────────────────────────────────────────

const TRYON_PROMPT = `VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED

YOU MUST FOLLOW THESE RULES EXACTLY:

1. IDENTITY PRESERVATION (CRITICAL):
   - Keep the EXACT same face, hair, skin tone, body shape from the original photo
   - Keep the EXACT same pose and background
   - Keep chest / bust / pectoral size, projection, contour, spacing, and underbust line EXACTLY the same
   - Keep ribcage width, upper-torso thickness, abdomen volume, waist curve, and hip width EXACTLY the same
   - For women: do NOT enlarge, shrink, lift, round, flatten, or push-up the bust
   - For men: do NOT enlarge, shrink, flatten, or redefine the chest / pectoral shape
   - Do NOT copy torso silhouette from the clothing model/reference image

2. CLOTHING PLACEMENT (CRITICAL):
   - SHOES must be WORN ON THE FEET of the person, NOT floating or placed beside them
   - TOPS/SHIRTS must replace the current top the person is wearing
   - BOTTOMS/PANTS must replace the current bottom the person is wearing
   - ACCESSORIES must be worn properly (hats on head, bags on shoulder, etc.)

3. COLOR & DESIGN ACCURACY (CRITICAL):
   - Each clothing item MUST have the EXACT SAME COLOR as shown in its reference image
   - Each clothing item MUST have the EXACT SAME PATTERN/DESIGN as its reference
   - Do NOT change or blend colors - use the EXACT colors from the clothing reference images

4. FABRIC & MATERIAL ACCURACY (CRITICAL):
   - Each clothing item MUST preserve the EXACT SAME FABRIC MATERIAL/TEXTURE from its reference image
   - Smooth polyester MUST remain smooth polyester, NOT become denim or canvas
   - Denim MUST remain denim, cotton MUST remain cotton, silk MUST remain silk
   - Pay attention to: shininess/matte finish, weave pattern, fabric thickness, stiffness
   - Do NOT substitute or approximate materials - a smooth navy jacket is NOT a denim jacket

5. REALISM:
   - Natural fabric draping and shadows matching the actual material type
   - Proper perspective matching the body pose
   - Garments must fit the original body without changing chest / bust / pectoral volume or torso silhouette
   - Seamless integration - should look like a real photo

OUTPUT: Generate ONE photorealistic image showing the person WEARING all specified items correctly with EXACT fabric materials preserved.`;

const TRYON_OUTFIT_PROMPT = `FULL OUTFIT TRANSFER - COPY ENTIRE LOOK TO NEW MODEL

YOU MUST FOLLOW THESE RULES EXACTLY:

1. FULL OUTFIT TRANSFER (CRITICAL):
   - Transfer the COMPLETE outfit from the reference image to the target person
   - This includes ALL clothing items: top, bottom, dress, shoes, belt, etc.
   - This INCLUDES HEADWEAR: hats, caps, beanies, helmets, headbands — transfer them ALL
   - This includes ALL visible accessories worn by the reference model
   - The result must show the target person wearing the EXACT SAME complete look

2. IDENTITY PRESERVATION (CRITICAL):
   - Keep the EXACT same face, skin tone, body shape from the TARGET person photo
   - Keep the EXACT same body proportions — do NOT copy body shape from reference
   - Keep chest / bust / pectoral size, projection, contour EXACTLY from target
   - For women: do NOT enlarge, shrink, lift, round, flatten, or push-up the bust
   - For men: do NOT enlarge, shrink, flatten, or redefine the chest / pectoral shape

3. POSE & FRAMING:
   - Use a natural full-body standing pose showing the complete outfit
   - Frame the image to show head-to-toe (full body shot)
   - Background should be clean/neutral unless the reference has a specific setting

4. COLOR & DESIGN ACCURACY (CRITICAL):
   - Every garment MUST have the EXACT SAME COLOR as in the reference outfit image
   - Every garment MUST have the EXACT SAME PATTERN/DESIGN as the reference
   - Headwear color and design must match EXACTLY
   - Do NOT change or blend colors — use EXACT colors from the reference

5. FABRIC & MATERIAL ACCURACY (CRITICAL):
   - Preserve the EXACT SAME FABRIC MATERIAL/TEXTURE for each item
   - Hat/cap material must match (cotton, wool, leather, etc.)

6. REALISM:
   - Natural fabric draping and shadows
   - Proper perspective matching the body pose
   - Seamless integration — should look like a real photo

OUTPUT: Generate ONE photorealistic FULL-BODY image showing the target person wearing the COMPLETE outfit from the reference, including headwear/hats if present.`;

// ─── HELPERS ──────────────────────────────────────────

/**
 * Convert image input to Gemini inlineData format.
 */
async function imageToBase64(imageInput) {
    if (imageInput.startsWith('data:')) {
        const match = imageInput.match(/^data:([^;]+);base64,(.+)$/);
        if (match) return { mimeType: match[1], base64Data: match[2] };
    }

    if (imageInput.startsWith('http')) {
        const response = await fetch(imageInput);
        if (!response.ok) throw new Error(`Failed to fetch image: ${response.status}`);
        const blob = await response.blob();
        const mimeType = blob.type || 'image/jpeg';
        const arrayBuffer = await blob.arrayBuffer();
        const uint8Array = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < uint8Array.length; i++) {
            binary += String.fromCharCode(uint8Array[i]);
        }
        return { mimeType, base64Data: btoa(binary) };
    }

    throw new Error('Unsupported image format: must be data URI or HTTP URL');
}

/**
 * Build Gemini generateContent request body.
 * @param {string} modelImage - Target person image
 * @param {Array} clothingImages - Clothing/outfit reference images
 * @param {string} [tryOnMode] - 'copy_outfit' uses full outfit transfer prompt
 */
async function buildRequestBody(modelImage, clothingImages, tryOnMode) {
    const parts = [];
    const prompt = tryOnMode === 'copy_outfit' ? TRYON_OUTFIT_PROMPT : TRYON_PROMPT;
    parts.push({ text: prompt });

    // IMAGE_A — Clothing (first)
    for (const clothing of clothingImages) {
        const imgData = clothing.image || clothing;
        const { mimeType, base64Data } = await imageToBase64(imgData);
        parts.push({ inlineData: { mimeType, data: base64Data } });
    }

    // IMAGE_B — Person (second)
    const { mimeType: modelMime, base64Data: modelData } = await imageToBase64(modelImage);
    parts.push({ inlineData: { mimeType: modelMime, data: modelData } });

    return {
        contents: [{ parts }],
        generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
        },
    };
}

/**
 * Extract generated image from Gemini response.
 */
function extractResultImage(responseData) {
    if (!responseData.candidates || responseData.candidates.length === 0) {
        const blockReason = responseData.promptFeedback?.blockReason;
        if (blockReason) {
            throw { errorCode: 'CONTENT_BLOCKED', message: `Nội dung bị chặn: ${blockReason}` };
        }
        throw { errorCode: 'NO_CANDIDATES', message: 'AI không trả về kết quả.' };
    }

    const candidate = responseData.candidates[0];
    if (candidate.finishReason === 'SAFETY') {
        throw { errorCode: 'SAFETY_BLOCKED', message: 'Ảnh bị chặn bởi safety filter. Thử ảnh khác.' };
    }

    const parts = candidate.content?.parts || [];

    for (const part of parts) {
        if (part.inlineData && part.inlineData.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            return `data:${mime};base64,${part.inlineData.data}`;
        }
    }

    for (const part of parts) {
        if (part.text) {
            log('[GEMINI-DIRECT] AI text response:', part.text.substring(0, 200));
            throw { errorCode: 'NO_IMAGE_OUTPUT', message: 'AI trả text thay vì ảnh. Ảnh đầu vào có thể không phù hợp.' };
        }
    }

    throw { errorCode: 'PARSE_ERROR', message: 'Không parse được kết quả từ AI.' };
}

/**
 * Call a specific model. Returns result or throws.
 */
async function callModelOnce(modelName, requestBody) {
    const apiKey = await getGeminiApiKey();
    const url = `${API_BASE}/models/${modelName}:generateContent?key=${apiKey}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
        });

        if (response.status === 404) {
            return { skip: true, reason: `Model ${modelName} not found (404)` };
        }
        if (response.status === 429) {
            return { skip: true, reason: `Model ${modelName} rate limited (429)` };
        }
        if (!response.ok) {
            const errText = await response.text().catch(() => '');
            // 400 with "not supported" → model doesn't support image generation
            if (response.status === 400 && (errText.includes('not supported') || errText.includes('responseModalities'))) {
                return { skip: true, reason: `Model ${modelName} does not support image generation` };
            }
            return { skip: true, reason: `Model ${modelName} error ${response.status}: ${errText.substring(0, 200)}` };
        }

        const data = await response.json();
        return { success: true, data };
    } catch (err) {
        if (err.name === 'AbortError') {
            throw { errorCode: 'TIMEOUT', message: 'Timeout 5 phút. Vui lòng thử lại.' };
        }
        return { skip: true, reason: `Model ${modelName} fetch error: ${err.message}` };
    } finally {
        clearTimeout(timeoutId);
    }
}

// ─── MAIN EXPORT ──────────────────────────────────────

/**
 * Call Google Gemini API directly for virtual try-on.
 * Auto-discovers and falls back through available models.
 */
export async function callGeminiDirect({ modelImage, clothingImages, quality, tryOnMode }) {
    log('[GEMINI-DIRECT] 🚀 Starting try-on...', tryOnMode ? `mode=${tryOnMode}` : '');
    const startTime = Date.now();

    // Build request body (shared across all model attempts)
    let requestBody;
    try {
        requestBody = await buildRequestBody(modelImage, clothingImages, tryOnMode);
        log('[GEMINI-DIRECT] Request ready, parts:', requestBody.contents[0].parts.length);
    } catch (err) {
        throw { errorCode: 'IMAGE_PREP_FAILED', message: `Lỗi chuẩn bị ảnh: ${err.message}` };
    }

    // Resolve preferred model + available models list
    const { preferred: preferredModel, availableModels } = await resolveModel();

    // Build try-order: CHỈ thử model đã xác nhận available từ API
    // Nếu discovery thất bại → fallback sang MODEL_PRIORITY (nhưng có thể 404)
    let modelsToTry;
    if (preferredModel && availableModels) {
        // Discovery thành công: thử preferred trước, rồi các image model available khác
        const otherImageModels = availableModels.filter(m =>
            m.includes('image') && m.includes('gemini') && m !== preferredModel && !BLOCKED_MODELS.includes(m)
        );
        modelsToTry = [preferredModel, ...otherImageModels];
    } else {
        // Discovery thất bại: fallback sang hardcode list
        modelsToTry = [...MODEL_PRIORITY];
    }

    log('[GEMINI-DIRECT] 📋 Models to try:', modelsToTry.length, '| preferred:', preferredModel || 'none');

    // Try each model until one works
    let lastError = null;
    for (const modelName of modelsToTry) {
        log(`[GEMINI-DIRECT] 🔄 Trying model: ${modelName}...`);

        const result = await callModelOnce(modelName, requestBody);

        if (result.skip) {
            log(`[GEMINI-DIRECT] ⏭️ Skipped: ${result.reason}`);
            lastError = result.reason;
            continue;
        }

        if (result.success) {
            try {
                const resultImage = extractResultImage(result.data);
                const elapsed = Date.now() - startTime;

                // Cache this working model
                _cachedWorkingModel = modelName;
                _cacheExpiry = Date.now() + CACHE_TTL_MS;

                log(`[GEMINI-DIRECT] ✅ Success with ${modelName} in ${elapsed}ms`);

                return {
                    result_image: resultImage,
                    result_image_url: resultImage,
                    tryon_id: 'direct-' + Date.now(),
                    gems_used: 0,
                    gems_remaining: -1,
                    cached: false,
                    prompt_used: `[Model: ${modelName}] ` + TRYON_PROMPT.substring(0, 80) + '...',
                    processing_time_ms: elapsed,
                    provider: 'google-ai-direct',
                    model: modelName,
                };
            } catch (extractErr) {
                log(`[GEMINI-DIRECT] ⚠️ ${modelName} returned data but extraction failed:`, extractErr.message);
                lastError = extractErr;
                // If it's a content/safety block, don't try other models — same input will fail
                if (extractErr.errorCode === 'SAFETY_BLOCKED' || extractErr.errorCode === 'CONTENT_BLOCKED') {
                    throw extractErr;
                }
                continue;
            }
        }
    }

    // All models failed
    const elapsed = Date.now() - startTime;
    log(`[GEMINI-DIRECT] ❌ All ${modelsToTry.length} models failed after ${elapsed}ms`);

    // Invalidate cache
    _cachedWorkingModel = null;
    _cacheExpiry = 0;

    throw lastError?.errorCode
        ? lastError
        : {
            errorCode: 'ALL_MODELS_FAILED',
            message: `Không có model nào khả dụng. Last error: ${lastError || 'unknown'}. Kiểm tra API key hoặc thử lại sau.`,
        };
}
