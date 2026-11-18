/**
 * File: openrouter_executor.ts
 * Purpose: OpenRouter API interaction — send prompt + images, get generated image
 * Layer: Infrastructure (External API Gateway)
 * Domain: AI Processing → [virtual try-on, image generation]
 *
 * Data Contract:
 * - Input:  API key (string), prompt (string), image URLs (string[])
 * - Output: Result image URL (string — base64 data URL or uploaded HTTP URL)
 * - Authorized consumer: process-tryon Edge Function ONLY
 *
 * Key Differences from Replicate:
 * - No polling needed — response is synchronous
 * - Output is base64 data URL (data:image/png;base64,...), not HTTP URL
 * - Uses OpenAI-compatible chat completions API
 *
 * Edge Cases: timeout, rate limit, model unavailable, no image in response
 *
 * Model không hỗ trợ chat completions (Seedream) được chuyển sang OpenRouter Images API
 * (call_openrouter_images_api.ts) — cùng input/output, cùng retry/fallback.
 */

import { callOpenRouterImagesApi, isImagesApiModel } from './call_openrouter_images_api.ts'

export const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1'
export const OPENROUTER_MODEL_CANDIDATES = [
  'google/gemini-3.1-flash-image-preview',
  'google/gemini-3-pro-image-preview',
  'google/gemini-2.5-flash-image',
]
export const OPENROUTER_MODEL = OPENROUTER_MODEL_CANDIDATES[0]
export const OPENROUTER_IMAGE_MAX_TOKENS = 1024

export interface OpenRouterImageResponse {
  type: 'image_url'
  image_url: { url: string }
}

export interface OpenRouterChoice {
  message: {
    role: string
    content: string | null
    images?: OpenRouterImageResponse[]
  }
  finish_reason: string
}

export interface OpenRouterResponse {
  id: string
  choices: OpenRouterChoice[]
  model: string
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    total_tokens: number
  }
  error?: { message: string; code: number }
}

export interface OpenRouterContentPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string }
}

export interface OpenRouterExecutionResult {
  imageUrl: string
  model: string
}

/**
 * Call OpenRouter API to generate an image from prompt + input images.
 * Returns the generated image as a base64 data URL.
 *
 * @param apiKey - OpenRouter API key (sk-or-...)
 * @param contentParts - Fully assembled multimodal content array
 * @returns base64 data URL of generated image (data:image/png;base64,...)
 * @throws Error if API fails or no image in response
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = ''
  const bytes = new Uint8Array(buffer)
  const len = bytes.byteLength
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function getOpenRouterImageMaxTokens(): number {
  const rawValue = (globalThis as {
    Deno?: { env?: { get?: (key: string) => string | undefined } }
  }).Deno?.env?.get?.('OPENROUTER_IMAGE_MAX_TOKENS')
  const parsedValue = Number(rawValue)

  if (!Number.isInteger(parsedValue) || parsedValue <= 0) {
    return OPENROUTER_IMAGE_MAX_TOKENS
  }

  return parsedValue
}

export async function callOpenRouter(
  apiKey: string,
  contentParts: OpenRouterContentPart[],
  modelName = OPENROUTER_MODEL
): Promise<string> {
  const imageCount = contentParts.filter(part => part.type === 'image_url').length
  const promptLength = contentParts
    .filter(part => part.type === 'text')
    .reduce((sum, part) => sum + (part.text?.length || 0), 0)

  console.log(`[OpenRouter] Calling model=${modelName}, images=${imageCount}, prompt_len=${promptLength}`)

  // Convert HTTP URLs to base64 Data URLs
  const resolvedContentParts = await Promise.all(contentParts.map(async (part) => {
    if (part.type === 'image_url' && part.image_url?.url && part.image_url.url.startsWith('http')) {
      try {
        const res = await fetch(part.image_url.url)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const arrayBuffer = await res.arrayBuffer()
        const mimeType = res.headers.get('content-type') || 'image/jpeg'
        const base64 = arrayBufferToBase64(arrayBuffer)
        return {
          ...part,
          image_url: { url: `data:${mimeType};base64,${base64}` }
        }
      } catch (e) {
        console.warn(`[OpenRouter] Failed to convert image to base64, falling back to URL`, e)
      }
    }
    return part
  }))

  if (isImagesApiModel(modelName)) {
    return await callOpenRouterImagesApi(apiKey, resolvedContentParts, modelName)
  }

  const requestBody = {
    model: modelName,
    messages: [
      {
        role: 'user',
        content: resolvedContentParts,
      },
    ],
    modalities: ['image', 'text'],
    max_tokens: getOpenRouterImageMaxTokens(),
  }

  const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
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
    console.error(`[OpenRouter] API error ${response.status}:`, errorText)
    throw new Error(`OpenRouter API error ${response.status}: ${errorText}`)
  }

  const data: OpenRouterResponse = await response.json()

  // Check for API-level error
  if (data.error) {
    throw new Error(`OpenRouter error: ${data.error.message} (code: ${data.error.code})`)
  }

  // Extract image from response
  const choice = data.choices?.[0]
  if (!choice) {
    throw new Error('OpenRouter: no choices in response')
  }

  const images = choice.message?.images
  if (!images || images.length === 0) {
    // Some models return image inline in content — check for base64 data URL in text
    const textContent = choice.message?.content
    if (textContent && textContent.includes('data:image/')) {
      const match = textContent.match(/(data:image\/[^;]+;base64,[A-Za-z0-9+/=]+)/)
      if (match) {
        console.log('[OpenRouter] ✅ Extracted image from text content')
        return match[1]
      }
    }
    throw new Error('OpenRouter: no images in response. Model may not support image output.')
  }

  const imageUrl = images[0].image_url?.url
  if (!imageUrl) {
    throw new Error('OpenRouter: image object missing url field')
  }

  console.log(`[OpenRouter] ✅ Got image: ${imageUrl.substring(0, 50)}... (${images.length} total)`)

  // Log usage if available
  if (data.usage) {
    console.log(`[OpenRouter] Usage: prompt=${data.usage.prompt_tokens}, completion=${data.usage.completion_tokens}`)
  }

  return imageUrl
}

/**
 * Execute OpenRouter call with retry logic.
 * Retries on transient errors (500, 502, 503, 429) with exponential backoff.
 *
 * @param apiKey - OpenRouter API key
 * @param contentParts - Assembled multimodal content
 * @param maxRetries - Max retry attempts (default: 2)
 * @returns base64 data URL of generated image
 */
export async function callOpenRouterWithRetry(
  apiKey: string,
  contentParts: OpenRouterContentPart[],
  maxRetries = 2,
  modelCandidates: string[] = OPENROUTER_MODEL_CANDIDATES,
): Promise<OpenRouterExecutionResult> {
  let lastError: Error | null = null

  for (const modelName of modelCandidates) {
    console.log(`[OpenRouter] ▶️ Trying model candidate: ${modelName}`)
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          const isRateLimit = lastError?.message.includes('429')
          const baseDelay = isRateLimit ? 8000 : 2000 * Math.pow(2, attempt - 1)
          const jitter = Math.random() * 1000
          const delay = baseDelay + jitter
          console.log(`[OpenRouter] ♻️ Retry ${attempt}/${maxRetries} on ${modelName} after ${Math.round(delay)}ms`)
          await new Promise(resolve => setTimeout(resolve, delay))
        }

        const imageUrl = await callOpenRouter(apiKey, contentParts, modelName)
        return { imageUrl, model: modelName }
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err))
        console.error(`[OpenRouter] ❌ ${modelName} attempt ${attempt + 1} failed:`, lastError.message)

        // Don't retry on most 4xx client errors (except 429 rate limit).
        // Move to next model candidate immediately.
        const errorStr = lastError.message
        const isRateLimit = errorStr.includes('429')
        const isInsufficientCredits =
          errorStr.includes('402') ||
          errorStr.toLowerCase().includes('requires more credits')
        const isClientFatal =
          errorStr.includes('400') ||
          errorStr.includes('401') ||
          isInsufficientCredits ||
          errorStr.includes('403') ||
          errorStr.includes('404') ||
          errorStr.includes('422')

        if (isInsufficientCredits) {
          console.log(`[OpenRouter] ⏭️ Aborting OpenRouter retries due to insufficient credits`)
          throw lastError
        }

        if (isClientFatal && !isRateLimit) {
          console.log(`[OpenRouter] ⏭️ Switching model due to client error on ${modelName}`)
          break;
        }
      }
    }
  }

  throw lastError || new Error('OpenRouter execution failed for all model candidates')
}
