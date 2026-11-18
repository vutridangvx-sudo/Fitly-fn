/**
 * File: garment_extractor.ts
 * Purpose: Extract garment from model-worn clothing images to flat white background
 * Layer: Preprocessing
 * Domain: Try-On Pipeline → Image Preprocessing
 * Deps: openrouter_executor.ts
 *
 * Why: When clothing images contain a person wearing the garment, Gemini's generation
 * model copies that person's body proportions into the output. By extracting the garment
 * to a flat white background BEFORE generation, we remove the second body entirely,
 * eliminating the root cause of BODY_SILHOUETTE_DRIFT.
 */

import { callOpenRouterWithRetry, type OpenRouterContentPart } from './openrouter_executor.ts'

const EXTRACTOR_MODEL = 'google/gemini-2.5-flash-image'

export interface GarmentExtractionResult {
  extractedImageUrl: string | null
  skipped: boolean
  reason: string
}

const GARMENT_CATEGORIES_TO_EXTRACT = new Set([
  'top', 'bottom', 'dress', 'jumpsuit', 'outerwear',
])

export function shouldExtractGarment(category: string): boolean {
  return GARMENT_CATEGORIES_TO_EXTRACT.has(category.trim().toLowerCase())
}

function buildExtractionPrompt(category: string): string {
  return `Extract ONLY the ${category} garment from this image and place it on a plain WHITE background.

RULES:
- Output a SINGLE image showing ONLY the garment item (${category}) isolated on a clean white (#FFFFFF) background.
- Remove the person/model completely — no body parts, no skin, no hair, no face.
- Preserve the garment's EXACT: color, pattern, fabric texture, buttons, zippers, seams, pockets, logos, embellishments, hemline shape, collar shape, sleeve shape.
- Show the garment in a natural flat-lay or ghost-mannequin pose that reveals its full shape and construction.
- Do NOT crop the garment — show it completely from top edge to bottom edge.
- Do NOT add shadows, reflections, or any background elements.
- Do NOT simplify or stylize the garment — it must look photorealistic.
- Output at HIGH RESOLUTION (at least 1024px on longest side).

Output: One clean product photo of the isolated ${category} on white background.`
}

export async function extractGarmentFromImage(
  apiKey: string,
  imageUrl: string,
  category: string,
  modelName: string = EXTRACTOR_MODEL, // process-tryon truyền model rẻ nhất của profile
): Promise<GarmentExtractionResult> {
  if (!shouldExtractGarment(category)) {
    return { extractedImageUrl: null, skipped: true, reason: `Category "${category}" does not need extraction` }
  }

  try {
    const parts: OpenRouterContentPart[] = [
      { type: 'text', text: buildExtractionPrompt(category) },
      { type: 'image_url', image_url: { url: imageUrl } },
    ]

    const result = await callOpenRouterWithRetry(
      apiKey,
      parts,
      1,
      [modelName],
    )

    if (result.imageUrl) {
      console.log(`[GarmentExtractor] ✅ Extracted ${category} garment successfully`)
      return { extractedImageUrl: result.imageUrl, skipped: false, reason: 'ok' }
    }

    console.warn(`[GarmentExtractor] ⚠️ No image returned for ${category}, using original`)
    return { extractedImageUrl: null, skipped: true, reason: 'No image in response' }
  } catch (error) {
    console.warn(`[GarmentExtractor] ⚠️ Extraction failed for ${category}, using original:`, error)
    return { extractedImageUrl: null, skipped: true, reason: String(error instanceof Error ? error.message : error) }
  }
}

export async function detectHasModelInImage(
  apiKey: string,
  imageUrl: string,
): Promise<boolean> {
  try {
    const parts: OpenRouterContentPart[] = [
      {
        type: 'text',
        text: `Is there a person/model WEARING clothing in this image? Answer ONLY "YES" or "NO".
- YES = a human body (full or partial) is visible wearing the garment
- NO = the garment is shown as flatlay, on hanger, on mannequin without visible human skin, or product-only shot

Answer:`,
      },
      { type: 'image_url', image_url: { url: imageUrl } },
    ]

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://fitly.app',
        'X-Title': 'Fitly Garment Detector',
      },
      body: JSON.stringify({
        model: EXTRACTOR_MODEL,
        messages: [{ role: 'user', content: parts }],
        max_tokens: 10,
      }),
    })

    if (!response.ok) return false

    const data = await response.json()
    const answer = String(data.choices?.[0]?.message?.content || '').trim().toUpperCase()
    return answer.startsWith('YES')
  } catch {
    return false
  }
}

export async function maybeExtractGarment(
  apiKey: string,
  imageUrl: string,
  category: string,
  modelName: string = EXTRACTOR_MODEL,
): Promise<{ imageUrl: string; extracted: boolean }> {
  if (!shouldExtractGarment(category)) {
    return { imageUrl, extracted: false }
  }

  const hasModel = await detectHasModelInImage(apiKey, imageUrl)
  if (!hasModel) {
    console.log(`[GarmentExtractor] Image for "${category}" is already flat/product — skipping extraction`)
    return { imageUrl, extracted: false }
  }

  console.log(`[GarmentExtractor] Image for "${category}" has model wearing it — extracting garment`)
  const result = await extractGarmentFromImage(apiKey, imageUrl, category, modelName)

  if (result.extractedImageUrl) {
    return { imageUrl: result.extractedImageUrl, extracted: true }
  }

  return { imageUrl, extracted: false }
}
