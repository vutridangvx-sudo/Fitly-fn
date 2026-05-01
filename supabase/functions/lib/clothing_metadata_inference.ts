/**
 * File: clothing_metadata_inference.ts
 * Purpose: Infer missing garment metadata from a single clothing reference image.
 */

import { OPENROUTER_API_BASE } from './openrouter_executor.ts'

export const CLOTHING_METADATA_MODEL = 'google/gemini-2.5-flash'

export type ClothingFitIntent = 'fitted' | 'regular' | 'relaxed' | 'oversized'

export interface ClothingMetadataCarrier {
  category?: string
  color?: string
  material?: string
  pattern?: string
  fit_intent?: string
  silhouette_notes?: string
}

export interface InferredClothingMetadata {
  color?: string
  material?: string
  pattern?: string
  fit_intent?: ClothingFitIntent
  silhouette_notes?: string
  confidence: number
}

const INFERABLE_CATEGORIES = new Set(['top', 'bottom', 'dress', 'outerwear'])

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

export function normalizeMetadataText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const normalized = normalizeWhitespace(value)
  return normalized.length > 0 ? normalized : undefined
}

export function normalizeFitIntent(value: unknown): ClothingFitIntent | undefined {
  const normalized = normalizeMetadataText(value)?.toLowerCase()
  if (!normalized) {
    return undefined
  }

  if (['fitted', 'slim', 'tailored', 'body-hugging'].includes(normalized)) {
    return 'fitted'
  }
  if (['regular', 'classic', 'standard'].includes(normalized)) {
    return 'regular'
  }
  if (['relaxed', 'loose', 'flowy', 'boxy'].includes(normalized)) {
    return 'relaxed'
  }
  if (['oversized', 'baggy', 'drop-shoulder'].includes(normalized)) {
    return 'oversized'
  }

  return undefined
}

export function shouldInferClothingMetadata(item: ClothingMetadataCarrier): boolean {
  const category = normalizeMetadataText(item.category)?.toLowerCase()
  if (!category || !INFERABLE_CATEGORIES.has(category)) {
    return false
  }

  return !normalizeMetadataText(item.color) || !normalizeFitIntent(item.fit_intent)
}

export function mergeClothingMetadata<T extends ClothingMetadataCarrier>(
  item: T,
  inferred: Partial<InferredClothingMetadata>,
): T & ClothingMetadataCarrier & { fit_intent?: ClothingFitIntent } {
  const category = normalizeMetadataText(item.category)?.toLowerCase()
  const inferable = !!category && INFERABLE_CATEGORIES.has(category)

  return {
    ...item,
    color: normalizeMetadataText(item.color) || normalizeMetadataText(inferred.color),
    material: normalizeMetadataText(item.material) || normalizeMetadataText(inferred.material),
    pattern: normalizeMetadataText(item.pattern) || normalizeMetadataText(inferred.pattern),
    fit_intent:
      normalizeFitIntent(item.fit_intent) ||
      normalizeFitIntent(inferred.fit_intent) ||
      (inferable ? 'regular' : undefined),
    silhouette_notes:
      normalizeMetadataText(item.silhouette_notes) ||
      normalizeMetadataText(inferred.silhouette_notes),
  }
}

function extractJsonObject(rawContent: string): string | null {
  const match = rawContent.match(/\{[\s\S]*\}/)
  return match ? match[0] : null
}

export function parseClothingMetadataResponse(rawContent: string): InferredClothingMetadata | null {
  const jsonText = extractJsonObject(rawContent)
  if (!jsonText) {
    return null
  }

  try {
    const parsed = JSON.parse(jsonText)
    const confidenceValue = typeof parsed.confidence === 'number'
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0

    return {
      color: normalizeMetadataText(parsed.color),
      material: normalizeMetadataText(parsed.material),
      pattern: normalizeMetadataText(parsed.pattern),
      fit_intent: normalizeFitIntent(parsed.fit_intent),
      silhouette_notes: normalizeMetadataText(parsed.silhouette_notes),
      confidence: confidenceValue,
    }
  } catch (_) {
    return null
  }
}

export async function inferClothingMetadata(
  apiKey: string,
  imageUrlOrDataUrl: string,
  category: string,
): Promise<InferredClothingMetadata> {
  const prompt = `Analyze this SINGLE clothing reference image.

Focus ONLY on the garment itself. Ignore the model's body, face, pose, props, and background.

Return ONLY compact JSON with the following fields:
{
  "color": "specific dominant color name",
  "material": "main visible material/fabric or 'unknown' if uncertain",
  "pattern": "solid/striped/checkered/floral/graphic/etc",
  "fit_intent": "fitted|regular|relaxed|oversized",
  "silhouette_notes": "short note about drape/boxy/flowy/tapered/cropped if visible",
  "confidence": 0.0
}

Rules:
- Category is "${category}".
- Distinguish neutral colors carefully: white, ivory, cream, beige, khaki, taupe, grey, navy, black.
- If the garment looks loose or baggy, indicate in fit_intent or silhouette_notes.
- If material cannot be confidently identified, set "material" to "unknown".
- No markdown, no explanation, JSON only.`

  const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://fitly.app',
      'X-Title': 'Fitly Clothing Metadata Inference',
    },
    body: JSON.stringify({
      model: CLOTHING_METADATA_MODEL,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageUrlOrDataUrl } },
          ],
        },
      ],
    }),
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    throw new Error(`Metadata inference failed (${response.status}): ${errorText}`)
  }

  const data = await response.json()
  const rawContent = String(data.choices?.[0]?.message?.content || '')
  const parsed = parseClothingMetadataResponse(rawContent)

  if (!parsed) {
    throw new Error('Metadata inference returned non-JSON content')
  }

  return parsed
}
