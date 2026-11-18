/**
 * File: read_image_dimensions.ts
 * Purpose: Đọc width/height từ header ảnh base64 (PNG / JPEG / WebP) và chọn aspect ratio gần nhất
 * Layer: Infrastructure (pure helpers)
 * Domain: AI Processing → [image generation sizing]
 * Deps: none
 *
 * Dùng để yêu cầu model sinh ảnh (Seedream qua OpenRouter Images API) giữ đúng tỷ lệ khung
 * của ảnh người mẫu — tránh bị crop/kéo giãn về 1:1.
 */

export const SUPPORTED_ASPECT_RATIOS = [
  '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9',
] as const

export interface ImageDimensions {
  width: number
  height: number
}

function base64ToBytes(base64: string, maxBytes: number): Uint8Array {
  // Chỉ decode phần đầu — đủ cho header (JPEG SOF có thể nằm sau EXIF nên lấy rộng)
  const charLimit = Math.ceil(maxBytes / 3) * 4
  const chunk = base64.slice(0, charLimit).replace(/[^A-Za-z0-9+/]/g, '')
  const usable = chunk.slice(0, chunk.length - (chunk.length % 4))
  const binary = atob(usable)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function readPng(b: Uint8Array): ImageDimensions | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null
  const width = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0
  const height = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0
  return { width, height }
}

function readJpeg(b: Uint8Array): ImageDimensions | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue }
    const marker = b[i + 1]
    // SOF0..SOF15 trừ DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = (b[i + 5] << 8) | b[i + 6]
      const width = (b[i + 7] << 8) | b[i + 8]
      return { width, height }
    }
    const segmentLength = (b[i + 2] << 8) | b[i + 3]
    if (segmentLength < 2) return null
    i += 2 + segmentLength
  }
  return null
}

function readWebp(b: Uint8Array): ImageDimensions | null {
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
  if (b.length < 30 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return null
  const chunk = tag(12)
  if (chunk === 'VP8 ') {
    return { width: ((b[27] << 8) | b[26]) & 0x3fff, height: ((b[29] << 8) | b[28]) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X') {
    return {
      width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)),
      height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)),
    }
  }
  return null
}

/** Đọc kích thước từ data URL hoặc base64 thuần. Trả null nếu không nhận dạng được. */
export function readImageDimensions(dataUrlOrBase64: string): ImageDimensions | null {
  if (typeof dataUrlOrBase64 !== 'string' || !dataUrlOrBase64) return null
  const base64 = dataUrlOrBase64.includes(',') ? dataUrlOrBase64.split(',')[1] : dataUrlOrBase64
  try {
    const bytes = base64ToBytes(base64, 128 * 1024)
    const dims = readPng(bytes) || readJpeg(bytes) || readWebp(bytes)
    return dims && dims.width > 0 && dims.height > 0 ? dims : null
  } catch {
    return null
  }
}

/** Chọn aspect ratio được hỗ trợ gần nhất (so sánh theo log tỷ lệ). */
export function pickClosestAspectRatio(dims: ImageDimensions | null): string | null {
  if (!dims || dims.width <= 0 || dims.height <= 0) return null
  const target = Math.log(dims.width / dims.height)
  let best: string = SUPPORTED_ASPECT_RATIOS[0]
  let bestDiff = Infinity
  for (const ratio of SUPPORTED_ASPECT_RATIOS) {
    const [w, h] = ratio.split(':').map(Number)
    const diff = Math.abs(Math.log(w / h) - target)
    if (diff < bestDiff) {
      bestDiff = diff
      best = ratio
    }
  }
  return best
}
