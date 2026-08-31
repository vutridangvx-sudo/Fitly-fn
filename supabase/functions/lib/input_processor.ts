/**
 * File: input_processor.ts
 * Purpose: Validate and sanitize inputs for Edge Functions
 * Layer: Application (Input Validation)
 * Domain: Security → [all Edge Functions]
 *
 * Security:
 * - Prompt injection heuristics + input length limits
 * - Image size limits before decode/upload
 * - HTTPS-only remote image fetches
 * - Private/local address blocking + redirect re-validation
 */

// @ts-ignore: Deno runtime import
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_REDIRECTS = 3
const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
])

/**
 * Sanitize user input strings — detect prompt injection and enforce length limits.
 */
export function sanitizeInput(
  input: string,
  maxLength: number
): { valid: boolean; sanitized: string; error?: string } {
  if (!input) return { valid: true, sanitized: '' }

  if (input.length > maxLength) {
    return { valid: false, sanitized: '', error: `vượt quá ${maxLength} ký tự` }
  }

  const suspiciousRegex = /ignore.*instruction|bypass|system prompt|system message|jailbreak|forget.*previous|new instruction/i
  if (suspiciousRegex.test(input)) {
    return { valid: false, sanitized: '', error: 'chứa nội dung không được phép vi phạm chính sách bảo mật' }
  }

  const sanitized = input.replace(/["'\\]/g, '')
  return { valid: true, sanitized: sanitized.trim() }
}

/**
 * Generate a cache key from model image data, clothing images data, and quality.
 */
export async function generateCacheKey(
  modelImageData: string,
  clothingImagesData: string[],
  quality: string
): Promise<string> {
  const content = [
    `model:${normalizeCacheInput(modelImageData)}`,
    ...clothingImagesData.map((img, index) => `clothing_${index}:${normalizeCacheInput(img)}`),
    `quality:${normalizeCacheInput(quality)}`,
  ].join('|')
  const encoder = new TextEncoder()
  const data = encoder.encode(content)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

function normalizeCacheInput(input: string): string {
  return String(input || '').trim()
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.').map(Number)
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = parts
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || a >= 224
}

function isPrivateIpv6(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return host === '::'
    || host === '::1'
    || host.startsWith('fc')
    || host.startsWith('fd')
    || /^fe[89ab]/.test(host)
}

function validateRemoteImageUrl(rawUrl: string): URL {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Error('Invalid image URL')
  }

  if (url.protocol !== 'https:') {
    throw new Error('Only HTTPS image URLs are allowed')
  }
  if (url.username || url.password) {
    throw new Error('Image URL credentials are not allowed')
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!hostname
    || hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || isPrivateIpv4(hostname)
    || isPrivateIpv6(hostname)) {
    throw new Error('Private or local image URLs are not allowed')
  }

  return url
}

async function readResponseWithLimit(response: Response): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get('content-length') || 0)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
    throw new Error('Image too large (max 10MB)')
  }

  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    if (buffer.byteLength > MAX_IMAGE_BYTES) throw new Error('Image too large (max 10MB)')
    return buffer
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel().catch(() => undefined)
      throw new Error('Image too large (max 10MB)')
    }
    chunks.push(value)
  }

  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.byteLength
  }
  return output
}

async function fetchRemoteImageSafely(rawUrl: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  let currentUrl = validateRemoteImageUrl(rawUrl)

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    const response = await fetch(currentUrl.toString(), {
      redirect: 'manual',
      credentials: 'omit',
      headers: { 'Accept': 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8' },
    })

    if (response.status >= 300 && response.status < 400) {
      if (redirectCount === MAX_REDIRECTS) throw new Error('Too many image redirects')
      const location = response.headers.get('location')
      if (!location) throw new Error('Image redirect missing location')
      currentUrl = validateRemoteImageUrl(new URL(location, currentUrl).toString())
      continue
    }

    if (!response.ok) throw new Error(`Không fetch được ảnh (HTTP ${response.status})`)

    const contentType = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase()
    if (!ALLOWED_IMAGE_MIME.has(contentType)) {
      throw new Error(`Remote resource is not an allowed image type (${contentType || 'unknown'})`)
    }

    return { bytes: await readResponseWithLimit(response), contentType }
  }

  throw new Error('Unable to fetch image')
}

/**
 * Upload a base64-encoded image to Supabase Storage.
 */
export async function uploadBase64ToStorage(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  base64Data: string,
  _folder: string,
  mimeType = 'image/jpeg'
): Promise<string> {
  const normalizedMime = mimeType.toLowerCase().split(';', 1)[0]
  if (!ALLOWED_IMAGE_MIME.has(normalizedMime)) {
    throw new Error('Unsupported image MIME type')
  }

  const cleanBase64 = base64Data.replace(/^data:image\/[-+\w.]+;base64,/, '')
  // Base64 expands binary data by ~4/3. Reject before atob to avoid memory spikes.
  if (cleanBase64.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 16) {
    throw new Error('Image too large (max 10MB)')
  }

  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(cleanBase64), c => c.charCodeAt(0))
  } catch {
    throw new Error('Invalid base64 image data')
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('Image too large (max 10MB)')

  const ext = normalizedMime.includes('png') ? 'png'
    : normalizedMime.includes('webp') ? 'webp'
      : normalizedMime.includes('avif') ? 'avif'
        : normalizedMime.includes('gif') ? 'gif'
          : 'jpg'
  const filename = `${crypto.randomUUID()}.${ext}`
  const path = `${userId}/temp-inputs/${filename}`
  const { error } = await supabase.storage
    .from('user-models')
    .upload(path, bytes, { contentType: normalizedMime, upsert: false })
  if (error) throw new Error(`Storage upload failed: ${error.message}`)
  const { data: { publicUrl } } = supabase.storage.from('user-models').getPublicUrl(path)
  return publicUrl
}

/**
 * Upload an image from URL to Supabase Storage (tryon-results bucket).
 * Remote URL fetches are HTTPS-only, size-limited, and redirects are re-validated.
 */
export async function uploadUrlToStorage(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  imageUrl: string,
  _folder: string
): Promise<string> {
  const { bytes, contentType } = await fetchRemoteImageSafely(imageUrl)
  const ext = contentType.includes('png') ? 'png'
    : contentType.includes('webp') ? 'webp'
      : contentType.includes('avif') ? 'avif'
        : contentType.includes('gif') ? 'gif'
          : 'jpg'
  const filename = `${crypto.randomUUID()}.${ext}`
  const path = `${userId}/${filename}`
  const { error } = await supabase.storage
    .from('tryon-results')
    .upload(path, bytes, { contentType, upsert: false })
  if (error) throw new Error(`Storage upload failed: ${error.message}`)
  const { data: { publicUrl } } = supabase.storage.from('tryon-results').getPublicUrl(path)
  return publicUrl
}
