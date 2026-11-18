/**
 * File: call_openrouter_images_api.ts
 * Purpose: Gọi OpenRouter Images API (POST /api/v1/images) cho các model không chạy qua chat completions (Seedream)
 * Layer: Infrastructure (External API Gateway)
 * Domain: AI Processing → [virtual try-on, image edit]
 * Deps: read_image_dimensions.ts
 *
 * Data Contract:
 * - Input:  apiKey, contentParts (cùng định dạng chat: text + image_url, ảnh đã là data URL), model id
 * - Output: data URL của ảnh kết quả (data:image/...;base64,...)
 * - Request:  { model, prompt, input_references: [{ type: 'image_url', image_url: { url } }], aspect_ratio? }
 * - Response: { data: [{ b64_json, media_type }], usage?: { cost } }
 *
 * Lỗi được throw với mã HTTP trong message ("... error 400: ...") để retry/fallback logic
 * của callOpenRouterWithRetry xử lý giống chat completions.
 */

import { pickClosestAspectRatio, readImageDimensions } from './read_image_dimensions.ts'

export const OPENROUTER_IMAGES_ENDPOINT = 'https://openrouter.ai/api/v1/images'

/** Model chạy qua Images API thay vì chat completions. */
const IMAGES_API_MODEL_PREFIXES = ['bytedance-seed/']

export function isImagesApiModel(modelName: string): boolean {
  return IMAGES_API_MODEL_PREFIXES.some(prefix => modelName.startsWith(prefix))
}

export interface ImagesApiContentPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string }
}

/**
 * Chuyển content parts dạng chat → body Images API.
 * Thứ tự ảnh được giữ nguyên (prompt tham chiếu "Image 1", "Image 2"...).
 * aspect_ratio lấy theo ảnh đầu tiên (ảnh người mẫu) để kết quả không bị crop.
 */
export function buildImagesApiRequest(
  contentParts: ImagesApiContentPart[],
  modelName: string,
): Record<string, unknown> {
  const prompt = contentParts
    .filter(part => part.type === 'text' && part.text)
    .map(part => (part.text as string).trim())
    .filter(Boolean)
    .join('\n\n')

  const imageUrls = contentParts
    .filter(part => part.type === 'image_url' && part.image_url?.url)
    .map(part => (part.image_url as { url: string }).url)

  const body: Record<string, unknown> = {
    model: modelName,
    prompt,
    input_references: imageUrls.map(url => ({ type: 'image_url', image_url: { url } })),
  }

  const firstDataUrl = imageUrls.find(url => url.startsWith('data:'))
  const aspectRatio = firstDataUrl ? pickClosestAspectRatio(readImageDimensions(firstDataUrl)) : null
  if (aspectRatio) body.aspect_ratio = aspectRatio

  return body
}

export async function callOpenRouterImagesApi(
  apiKey: string,
  contentParts: ImagesApiContentPart[],
  modelName: string,
): Promise<string> {
  const requestBody = buildImagesApiRequest(contentParts, modelName)
  const refCount = (requestBody.input_references as unknown[]).length
  console.log(`[OpenRouter Images] Calling model=${modelName}, refs=${refCount}, aspect=${requestBody.aspect_ratio ?? 'default'}, prompt_len=${(requestBody.prompt as string).length}`)

  const response = await fetch(OPENROUTER_IMAGES_ENDPOINT, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://fitly.app',
      'X-Title': 'Fitly Virtual Try-On',
    },
    body: JSON.stringify(requestBody),
  })

  if (!response.ok) {
    const errorText = await response.text()
    console.error(`[OpenRouter Images] API error ${response.status}:`, errorText)
    throw new Error(`OpenRouter Images API error ${response.status}: ${errorText}`)
  }

  const data = await response.json()
  if (data?.error) {
    const code = data.error.code ?? 500
    throw new Error(`OpenRouter Images API error ${code}: ${data.error.message || 'unknown error'}`)
  }

  const first = Array.isArray(data?.data) ? data.data[0] : null
  if (first?.b64_json) {
    const mediaType = typeof first.media_type === 'string' && first.media_type.startsWith('image/')
      ? first.media_type
      : 'image/png'
    if (data.usage?.cost !== undefined) {
      console.log(`[OpenRouter Images] ✅ Got image (${mediaType}), cost=$${data.usage.cost}`)
    }
    return `data:${mediaType};base64,${first.b64_json}`
  }
  if (typeof first?.url === 'string' && first.url) {
    return first.url
  }

  throw new Error('OpenRouter Images API: no image in response')
}
