import { OPENROUTER_API_BASE } from './openrouter_executor.ts'

export const HEAD_STATE_MODEL = 'google/gemini-2.5-flash'

export type HeadwearType = 'none' | 'hat' | 'cap' | 'helmet' | 'hood' | 'headscarf' | 'turban' | 'beanie' | 'other'
export type HeadwearCoverage = 'none' | 'top_only' | 'top_and_sides' | 'full_wrap'
export type HairVisibility = 'full' | 'partial_front' | 'partial_sides' | 'minimal' | 'hidden'

export interface HeadStateAnalysis {
  has_headwear: boolean
  headwear_type: HeadwearType
  headwear_coverage: HeadwearCoverage
  hair_visibility: HairVisibility
  forehead_visible: boolean
  estimated_hair_color: string | null
  estimated_hair_length: 'short' | 'medium' | 'long' | 'unknown'
  confidence: number
}

export const DEFAULT_HEAD_STATE: HeadStateAnalysis = {
  has_headwear: false,
  headwear_type: 'none',
  headwear_coverage: 'none',
  hair_visibility: 'full',
  forehead_visible: true,
  estimated_hair_color: null,
  estimated_hair_length: 'unknown',
  confidence: 0,
}

const VALID_HEADWEAR_TYPES = new Set<HeadwearType>([
  'none', 'hat', 'cap', 'helmet', 'hood', 'headscarf', 'turban', 'beanie', 'other',
])
const VALID_COVERAGES = new Set<HeadwearCoverage>(['none', 'top_only', 'top_and_sides', 'full_wrap'])
const VALID_HAIR_VISIBILITIES = new Set<HairVisibility>([
  'full', 'partial_front', 'partial_sides', 'minimal', 'hidden',
])
const VALID_HAIR_LENGTHS = new Set(['short', 'medium', 'long', 'unknown'])

const HEAD_STATE_PROMPT = `Analyze the person's head region in this image. Respond with ONLY valid JSON, no markdown.

{
  "has_headwear": true/false,
  "headwear_type": "none"|"hat"|"cap"|"helmet"|"hood"|"headscarf"|"turban"|"beanie"|"other",
  "headwear_coverage": "none"|"top_only"|"top_and_sides"|"full_wrap",
  "hair_visibility": "full"|"partial_front"|"partial_sides"|"minimal"|"hidden",
  "forehead_visible": true/false,
  "estimated_hair_color": "black"|"brown"|"blonde"|"red"|"gray"|"white"|null,
  "estimated_hair_length": "short"|"medium"|"long"|"unknown",
  "confidence": 0.0-1.0
}

Definitions:
- headwear_type: what kind of head covering (none if bare head)
- headwear_coverage: how much of the head is covered
  - top_only: crown/top covered, sides and back of hair visible
  - top_and_sides: crown + sides covered, only front hair/bangs may be visible
  - full_wrap: entire head wrapped (hijab, full helmet, etc.)
- hair_visibility: how much natural hair is visible
  - full: all hair visible, no headwear blocking
  - partial_front: only front hair/bangs visible
  - partial_sides: only side hair visible
  - minimal: very little hair showing
  - hidden: no hair visible at all
- estimated_hair_color: best guess from visible hair, null if hair is completely hidden
- estimated_hair_length: best guess, "unknown" if too little hair is visible

If no person is in the image, return has_headwear=false, hair_visibility="full", confidence=0.

Return JSON only.`

export function parseHeadStateResponse(raw: string): HeadStateAnalysis {
  const jsonMatch = raw.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    return { ...DEFAULT_HEAD_STATE }
  }

  try {
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>

    const hasHeadwear = parsed.has_headwear === true
    const headwearType = VALID_HEADWEAR_TYPES.has(parsed.headwear_type as HeadwearType)
      ? (parsed.headwear_type as HeadwearType)
      : hasHeadwear ? 'other' : 'none'
    const headwearCoverage = VALID_COVERAGES.has(parsed.headwear_coverage as HeadwearCoverage)
      ? (parsed.headwear_coverage as HeadwearCoverage)
      : hasHeadwear ? 'top_and_sides' : 'none'
    const hairVisibility = VALID_HAIR_VISIBILITIES.has(parsed.hair_visibility as HairVisibility)
      ? (parsed.hair_visibility as HairVisibility)
      : hasHeadwear ? 'partial_front' : 'full'
    const foreheadVisible = typeof parsed.forehead_visible === 'boolean'
      ? parsed.forehead_visible
      : !hasHeadwear
    const hairColor = typeof parsed.estimated_hair_color === 'string' && parsed.estimated_hair_color.length > 0
      ? parsed.estimated_hair_color.toLowerCase()
      : null
    const hairLength = VALID_HAIR_LENGTHS.has(parsed.estimated_hair_length as string)
      ? (parsed.estimated_hair_length as HeadStateAnalysis['estimated_hair_length'])
      : 'unknown'
    const confidence = typeof parsed.confidence === 'number'
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0.5

    return {
      has_headwear: hasHeadwear,
      headwear_type: headwearType,
      headwear_coverage: headwearCoverage,
      hair_visibility: hairVisibility,
      forehead_visible: foreheadVisible,
      estimated_hair_color: hairColor,
      estimated_hair_length: hairLength,
      confidence,
    }
  } catch {
    return { ...DEFAULT_HEAD_STATE }
  }
}

export async function analyzeHeadState(
  apiKey: string,
  imageUrl: string,
): Promise<HeadStateAnalysis> {
  try {
    const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://fitly.app',
        'X-Title': 'Fitly Head State Analyzer',
      },
      body: JSON.stringify({
        model: HEAD_STATE_MODEL,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: HEAD_STATE_PROMPT },
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
        max_tokens: 200,
      }),
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) {
      console.warn(`[HeadStateAnalyzer] API HTTP error: ${response.status} — using defaults`)
      return { ...DEFAULT_HEAD_STATE }
    }

    const data = await response.json()
    const raw = String(data.choices?.[0]?.message?.content || '').trim()
    const result = parseHeadStateResponse(raw)
    console.log(
      `[HeadStateAnalyzer] headwear=${result.headwear_type} coverage=${result.headwear_coverage} ` +
      `hair=${result.hair_visibility} forehead=${result.forehead_visible} ` +
      `color=${result.estimated_hair_color ?? 'unknown'} length=${result.estimated_hair_length} ` +
      `confidence=${result.confidence.toFixed(2)}`
    )
    return result
  } catch (error) {
    console.warn('[HeadStateAnalyzer] Analysis failed, using defaults:', error)
    return { ...DEFAULT_HEAD_STATE }
  }
}
