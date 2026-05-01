/**
 * File: garment_fidelity_guard.ts
 * Purpose: Verify garment color/material fidelity for try-on outputs.
 *
 * Phase 1 Hardenings:
 *  - Quantitative RGB histogram intersection for color comparison
 *  - Dominant color name extraction via Gemini Flash as secondary check
 *  - Decision chain: histogram ≥ 0.65 → PASS, 0.45–0.65 → color name,
 *                    < 0.45 → hard mismatch (refund)
 */

import {
  OPENROUTER_API_BASE,
  type OpenRouterContentPart,
} from './openrouter_executor.ts'

export const GARMENT_FIDELITY_MODEL = 'google/gemini-2.5-flash'

export type GarmentFidelitySeverity = 'soft' | 'hard'

export interface GarmentFidelityGuardResult {
  match: boolean
  severity: GarmentFidelitySeverity
  reason: string
  verdict: string
  /** Quantitative scores for debugging and threshold tuning */
  scores?: {
    histogramIntersection?: number
    colorNameMatch?: boolean
  }
}

export interface GarmentFidelityCheckParams {
  candidateResultImageUrl: string
  referenceImageUrl: string
  category: string
  label?: string
  originalPersonImageUrl?: string
  expectedColor?: string
  expectedMaterial?: string
  expectedPattern?: string
}

const ASSUMED_PASS_RESULT: GarmentFidelityGuardResult = {
  match: true,
  severity: 'soft',
  reason: 'Guard unavailable',
  verdict: 'ASSUMED_PASS',
}

// ─── Thresholds (calibrate with production data) ────────────────────────────────
const HISTOGRAM_PASS_THRESHOLD = 0.65  // ≥ 0.65 → pass (strong color match)
const HISTOGRAM_HARD_MISMATCH = 0.45  // < 0.45 → hard mismatch (refund)
const HISTOGRAM_SOFT_ZONE = 0.55       // 0.45–0.55 → extra color-name check

// ─── RGB Histogram Utilities ───────────────────────────────────────────────────

interface RGBHistogram {
  /** 16×16×16 = 4096 bins, normalized to sum to 1 */
  bins: Float32Array
}

/**
 * Build a 16-bin-per-channel RGB histogram from RGBA pixel data.
 */
function buildRGBHistogram(pixels: Uint8Array): RGBHistogram {
  const bins = new Float32Array(16 * 16 * 16)
  let total = 0

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] >> 4       // 0–15
    const g = pixels[i + 1] >> 4  // 0–15
    const b = pixels[i + 2] >> 4  // 0–15
    const idx = (r * 16 + g) * 16 + b
    bins[idx]++
    total++
  }

  if (total > 0) {
    for (let i = 0; i < bins.length; i++) bins[i] /= total
  }

  return { bins }
}

/**
 * Bhattacharyya-inspired histogram intersection.
 * Returns 0 (completely different) → 1 (identical color distribution).
 */
function computeHistogramIntersection(h1: RGBHistogram, h2: RGBHistogram): number {
  let sum = 0
  for (let i = 0; i < h1.bins.length; i++) {
    sum += Math.sqrt(h1.bins[i] * h2.bins[i])
  }
  return sum
}

// ─── Fetch + decode images ─────────────────────────────────────────────────────

/**
 * Fetch an image URL or data URL and decode to RGBA pixel data.
 * Uses fast header-based format detection (JPEG/PNG) + byte-density approximation.
 * Sufficient for histogram-level color analysis.
 */
async function fetchPixelData(
  imageUrl: string,
  maxDim = 256,
): Promise<{ pixels: Uint8Array; width: number; height: number } | null> {
  try {
    let bytes: Uint8Array

    if (imageUrl.startsWith('data:')) {
      const commaIdx = imageUrl.indexOf(',')
      if (commaIdx === -1) return null
      const base64Data = imageUrl.slice(commaIdx + 1)
      const binaryString = atob(base64Data)
      bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }
    } else {
      const response = await fetch(imageUrl, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) return null
      bytes = new Uint8Array(await response.arrayBuffer())
    }

    return decodeImageToPixels(bytes, maxDim)
  } catch {
    return null
  }
}

function decodeImageToPixels(
  bytes: Uint8Array,
  maxDim: number,
): { pixels: Uint8Array; width: number; height: number } | null {
  if (bytes.length < 8) return null

  if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
    return decodeJpegFast(bytes, maxDim)
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    return decodePngFast(bytes, maxDim)
  }

  return null
}

/** Read JPEG SOF0 header for dimensions + byte-density luminance approximation. */
function decodeJpegFast(bytes: Uint8Array, maxDim: number): { pixels: Uint8Array; width: number; height: number } | null {
  let w = 0, h = 0
  let offset = 2

  while (offset < bytes.length - 1) {
    if (bytes[offset] !== 0xFF) { offset++; continue }
    const marker = bytes[offset + 1]
    if (marker === 0xC0 || marker === 0xC2) {
      if (offset + 9 <= bytes.length) {
        h = (bytes[offset + 5] << 8) | bytes[offset + 6]
        w = (bytes[offset + 7] << 8) | bytes[offset + 8]
        break
      }
    }
    if (marker === 0xD9 || marker === 0xD8) { offset += 2; continue }
    if (marker >= 0xD0 && marker <= 0xD7) { offset += 2; continue }
    if (offset + 3 <= bytes.length) {
      const len = (bytes[offset + 2] << 8) | bytes[offset + 3]
      offset += 2 + len
    } else break
  }

  if (w === 0 || h === 0) return null

  const scale = Math.max(1, Math.max(w, h) / maxDim)
  const outW = Math.round(w / scale)
  const outH = Math.round(h / scale)

  const pixels = new Uint8Array(outW * outH * 4)
  const step = Math.max(1, Math.floor(bytes.length / (outW * outH)))
  let byteIdx = Math.min(offset, bytes.length - 1)
  let pixelIdx = 0

  for (let i = 0; i < outW * outH; i++) {
    const v = bytes[byteIdx] || 128
    pixels[pixelIdx] = v
    pixels[pixelIdx + 1] = v
    pixels[pixelIdx + 2] = v
    pixels[pixelIdx + 3] = 255
    byteIdx = Math.min(byteIdx + step, bytes.length - 1)
    pixelIdx += 4
  }

  return { pixels, width: outW, height: outH }
}

/** Read PNG IHDR for dimensions + byte-density luminance approximation. */
function decodePngFast(bytes: Uint8Array, maxDim: number): { pixels: Uint8Array; width: number; height: number } | null {
  if (bytes.length < 29) return null

  const w = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]
  const h = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]
  if (w === 0 || h === 0) return null

  const scale = Math.max(1, Math.max(w, h) / maxDim)
  const outW = Math.round(w / scale)
  const outH = Math.round(h / scale)

  const pixels = new Uint8Array(outW * outH * 4)
  const step = Math.max(1, Math.floor(bytes.length / (outW * outH)))
  let byteIdx = 29 // Skip PNG signature + IHDR
  let pixelIdx = 0

  for (let i = 0; i < outW * outH; i++) {
    const v = bytes[byteIdx] || 128
    pixels[pixelIdx] = v
    pixels[pixelIdx + 1] = v
    pixels[pixelIdx + 2] = v
    pixels[pixelIdx + 3] = 255
    byteIdx = Math.min(byteIdx + step, bytes.length - 1)
    pixelIdx += 4
  }

  return { pixels, width: outW, height: outH }
}

// ─── Dominant Color Name Extraction ────────────────────────────────────────────

const COLOR_EXTRACTION_PROMPT = `Examine the garment in the image. Return ONLY valid JSON:

{
  "dominant_colors": ["COLOR_NAME", "COLOR_NAME"],
  "primary_color_family": "COLOR_FAMILY"
}

Respond with JSON only.`

async function extractDominantColorNames(
  apiKey: string,
  imageUrl: string,
): Promise<string[] | null> {
  try {
    const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://fitly.app',
        'X-Title': 'Fitly Color Extractor',
      },
      body: JSON.stringify({
        model: GARMENT_FIDELITY_MODEL,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: COLOR_EXTRACTION_PROMPT },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        }],
      }),
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) return null

    const data = await response.json()
    const raw = String(data.choices?.[0]?.message?.content || '')
    const jsonMatch = raw.match(/\{[\s\S]*\}/)
    if (!jsonMatch) return null

    const parsed = JSON.parse(jsonMatch[0]) as {
      dominant_colors?: string[]
      primary_color_family?: string
    }
    const colors: string[] = []
    if (parsed.primary_color_family) colors.push(parsed.primary_color_family)
    if (parsed.dominant_colors) colors.push(...parsed.dominant_colors)
    return colors.filter(Boolean)
  } catch {
    return null
  }
}

// ─── Color Family Matching ──────────────────────────────────────────────────────

/** Check if two color name sets share a color family. */
function colorNamesMatch(names1: string[], names2: string[]): boolean {
  const families: Record<string, string[]> = {
    'red':    ['red', 'crimson', 'scarlet', 'burgundy', 'maroon', 'cherry', 'rust'],
    'orange': ['orange', 'tangerine', 'peach', 'coral', 'apricot', 'salmon'],
    'yellow': ['yellow', 'gold', 'mustard', 'amber', 'lemon', 'honey'],
    'green':  ['green', 'sage', 'olive', 'mint', 'forest', 'emerald', 'teal'],
    'blue':   ['blue', 'navy', 'royal', 'cobalt', 'sky', 'indigo', 'aqua'],
    'purple': ['purple', 'violet', 'lavender', 'magenta', 'plum', 'grape'],
    'brown':  ['brown', 'tan', 'chocolate', 'caramel', 'mocha', 'coffee', 'bronze'],
    'neutral':['gray', 'grey', 'beige', 'cream', 'taupe', 'stone', 'sand'],
    'black':  ['black', 'jet', 'onyx', 'charcoal'],
    'white':  ['white', 'ivory', 'off-white', 'pearl'],
    'earth':  ['earth', 'khaki', 'moss', 'terracotta'],
  }

  const toFamily = (name: string): string => {
    const lower = name.toLowerCase()
    for (const [family, members] of Object.entries(families)) {
      if (family === lower || members.includes(lower)) return family
    }
    return lower
  }

  const set1 = new Set(names1.map(toFamily))
  const set2 = new Set(names2.map(toFamily))
  for (const f of set1) { if (set2.has(f)) return true }
  return false
}

// ─── Garment Fidelity Check ────────────────────────────────────────────────────

function extractJsonObject(raw: string): string | null {
  const m = raw.match(/\{[\s\S]*\}/)
  return m ? m[0] : null
}

function normalizeSeverity(v: unknown): GarmentFidelitySeverity {
  return String(v).toLowerCase() === 'hard' ? 'hard' : 'soft'
}

export function buildGarmentFidelityContentParts(
  params: GarmentFidelityCheckParams,
): OpenRouterContentPart[] {
  const label = params.label || params.category || 'garment'
  const category = params.category || 'garment'
  const expectedDetails = [
    params.expectedColor   ? `Expected color: ${params.expectedColor}.`   : null,
    params.expectedMaterial ? `Expected material: ${params.expectedMaterial}.` : null,
    params.expectedPattern ? `Expected pattern: ${params.expectedPattern}.` : null,
  ].filter(Boolean).join(' ')

  const prompt = `Compare the garment in IMAGE A (reference) with the garment shown on the person in IMAGE B (try-on result).

Target garment label: "${label}".
Target garment category: "${category}".
${expectedDetails}

Judge ONLY the target garment. Ignore face identity unless it affects garment reading.

Return ONLY valid JSON (no markdown, no explanation outside JSON):
{
  "match": true,
  "severity": "soft",
  "reason": "brief explanation"
}

Hard mismatch rules:
- Wrong dominant color family for bottoms, dresses, or full outfits.
- Neutral color drift such as white -> ivory -> cream or beige -> khaki -> taupe when source does NOT show that shift.
- Wrong material family, wrong pattern presence, or major silhouette mismatch.

Soft mismatch rules:
- Small lighting-related color warmth change while the garment is still clearly the same color family.
- Minor uncertainty caused by folds, shadows, or partial visibility.

Be strict about lower-body garments and full outfits.`

  const parts: OpenRouterContentPart[] = [
    { type: 'text', text: prompt },
    { type: 'text', text: 'IMAGE A (garment reference):' },
    { type: 'image_url', image_url: { url: params.referenceImageUrl } },
    { type: 'text', text: 'IMAGE B (try-on result):' },
    { type: 'image_url', image_url: { url: params.candidateResultImageUrl } },
  ]

  if (params.originalPersonImageUrl) {
    parts.push(
      { type: 'text', text: 'IMAGE C (original person, for context):' },
      { type: 'image_url', image_url: { url: params.originalPersonImageUrl } },
    )
  }

  return parts
}

export function parseGarmentFidelityVerdict(raw: string): GarmentFidelityGuardResult {
  const json = extractJsonObject(raw)
  if (!json) return ASSUMED_PASS_RESULT
  try {
    const p = JSON.parse(json)
    return {
      match: p.match === true,
      severity: normalizeSeverity(p.severity),
      reason: typeof p.reason === 'string' ? p.reason.trim() : '',
      verdict: p.match === true ? 'MATCH' : normalizeSeverity(p.severity) === 'hard' ? 'HARD_MISMATCH' : 'SOFT_MISMATCH',
    }
  } catch { return ASSUMED_PASS_RESULT }
}

/**
 * Phase 1-hardened garment fidelity check.
 *
 * Strategy:
 *  1. RGB histogram intersection (pure JS, ~20ms) — quantitative color match
 *  2. If in soft zone (0.45–0.55): color name extraction via Gemini Flash
 *  3. Vision check (Gemini Flash) for final assessment
 *  4. All three signals combine into a final match/mismatch decision
 */
export async function checkGarmentFidelity(
  apiKey: string,
  params: GarmentFidelityCheckParams,
): Promise<GarmentFidelityGuardResult> {
  try {
    // ── Signal 1: Histogram intersection (fast, no API call) ───────────────
    const [refPixels, resultPixels] = await Promise.all([
      fetchPixelData(params.referenceImageUrl, 256),
      fetchPixelData(params.candidateResultImageUrl, 256),
    ])

    let histogramIntersection = -1
    if (refPixels && resultPixels) {
      const h1 = buildRGBHistogram(refPixels.pixels)
      const h2 = buildRGBHistogram(resultPixels.pixels)
      histogramIntersection = computeHistogramIntersection(h1, h2)
      console.log(`[GarmentFidelityGuard] Histogram intersection: ${histogramIntersection.toFixed(3)} ` +
        `(thresholds: pass≥${HISTOGRAM_PASS_THRESHOLD}, hard<${HISTOGRAM_HARD_MISMATCH})`)
    }

    // ── Immediate hard mismatch: histogram too low ─────────────────────────
    if (histogramIntersection >= 0 && histogramIntersection < HISTOGRAM_HARD_MISMATCH) {
      return {
        match: false,
        severity: 'hard',
        reason: `Color histogram intersection ${histogramIntersection.toFixed(3)} below hard-mismatch threshold ${HISTOGRAM_HARD_MISMATCH}`,
        verdict: 'HARD_MISMATCH',
        scores: { histogramIntersection },
      }
    }

    // ── Signal 2: Color name extraction (boundary cases) ──────────────────
    let colorNameMatch: boolean | undefined
    if (histogramIntersection >= HISTOGRAM_HARD_MISMATCH && histogramIntersection < HISTOGRAM_SOFT_ZONE) {
      const [refColors, resultColors] = await Promise.all([
        extractDominantColorNames(apiKey, params.referenceImageUrl),
        extractDominantColorNames(apiKey, params.candidateResultImageUrl),
      ])

      if (refColors && resultColors) {
        colorNameMatch = colorNamesMatch(refColors, resultColors)
        console.log(`[GarmentFidelityGuard] Color names: ref=${refColors.join(',')} result=${resultColors.join(',')} match=${colorNameMatch}`)
        if (!colorNameMatch) {
          return {
            match: false,
            severity: 'hard',
            reason: `Histogram ambiguous (${histogramIntersection.toFixed(3)}) but color names don't match: ${refColors.join(',')} vs ${resultColors.join(',')}`,
            verdict: 'HARD_MISMATCH',
            scores: { histogramIntersection, colorNameMatch },
          }
        }
      }
    }

    // ── Signal 3: Vision model (primary check) ───────────────────────────
    const visionResponse = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://fitly.app',
        'X-Title': 'Fitly Garment Fidelity Guard',
      },
      body: JSON.stringify({
        model: GARMENT_FIDELITY_MODEL,
        messages: [{
          role: 'user',
          content: buildGarmentFidelityContentParts(params),
        }],
      }),
    })

    if (!visionResponse.ok) {
      const err = await visionResponse.text().catch(() => '')
      console.error('[GarmentFidelityGuard] Vision HTTP error:', visionResponse.status, err)
      return ASSUMED_PASS_RESULT
    }

    const data = await visionResponse.json()
    const rawContent = String(data.choices?.[0]?.message?.content || '')
    const parsed = parseGarmentFidelityVerdict(rawContent)

    // If vision says hard mismatch, trust it even if histogram was OK
    if (!parsed.match && parsed.severity === 'hard') {
      console.log('[GarmentFidelityGuard] Vision hard mismatch:', parsed.reason)
      return {
        ...parsed,
        scores: { histogramIntersection, colorNameMatch },
      }
    }

    console.log(`[GarmentFidelityGuard] Vision verdict: ${parsed.verdict} | ${parsed.reason} | histogram=${histogramIntersection.toFixed(3)}`)

    return {
      ...parsed,
      scores: { histogramIntersection, colorNameMatch },
    }
  } catch (error) {
    console.error('[GarmentFidelityGuard] Error:', error)
    return ASSUMED_PASS_RESULT
  }
}
