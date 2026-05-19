/**
 * File: prompt_engine/PersonDescriber.ts
 * Purpose: Pass 1 of 2-pass approach — extract detailed text description of the person in IMAGE_B
 * Layer: Application
 * Domain: PromptEngine → [identity anchoring]
 *
 * Data Contract:
 * - Input:  personImageUrl (string), replicateApiKey (string)
 * - Output: PersonDescription (structured text anchor for identity preservation)
 *
 * Flow: Send IMAGE_B to Gemini Vision (text-only, cheap) → get structured description
 * Purpose: Gives the generation pass a strong TEXT-based identity anchor,
 *          reducing visual drift when Gemini processes both person + garment images.
 *
 * Cost: ~0.001$ per call (text-only output, no image generation)
 * Latency: ~2-4 seconds
 */

export type OcclusionLevel = 'none' | 'light' | 'medium' | 'heavy'

export interface FaceBBox {
    /** Normalized coordinates 0-1 relative to image dimensions */
    x: number
    y: number
    width: number
    height: number
}

export interface OcclusionInfo {
    level: OcclusionLevel
    /** Estimated percentage of face visible (0-100) */
    faceVisibilityPercent: number
    /** Which face regions are partially or fully occluded */
    occludedRegions: string[]
    /** Type of headwear detected */
    headwearType: string
    /** Whether a chin strap or similar jaw-occluding element is present */
    hasChinStrap: boolean
    /** Approximate face bounding box (visible portion) */
    faceBBox: FaceBBox | null
}

export interface PersonDescription {
    /** Full text description to inject into generation prompt */
    descriptionText: string
    /** Whether the description was successfully generated (false = fallback used) */
    fromVision: boolean
    /** Occlusion analysis — parsed from the same API call */
    occlusion: OcclusionInfo
}

const PERSON_DESCRIBE_PROMPT = `You are an expert at describing people in photos for identity preservation.

Analyze the person in this image and provide a DETAILED description. This description will be used to ensure the person's identity is preserved when editing their clothing.

Return ONLY this exact format (no other text):

FACE: [detailed face description - eye shape/color, nose shape, lip shape, jawline, skin tone, any facial hair, expression, beauty marks, wrinkles]
HAIR: [hair color, length, style, parting, texture]
BODY: [build/frame, approximate height category, visible skin tone]
POSE: [exact pose - arm positions, leg positions, head angle, body facing direction]
BACKGROUND: [detailed background description - setting, objects, colors, lighting direction]
CURRENT_CLOTHING: [what they are currently wearing - describe each visible garment]
ACCESSORIES: [any visible accessories - glasses, watch, jewelry, hat, bag, etc.]
ETHNICITY_CUES: [perceived ethnicity/race - this MUST be preserved exactly in the output]
HEADWEAR_OCCLUSION: [none/light/medium/heavy] — none: no headwear; light: cap/beanie only covering top of head; medium: hat with brim near eyes or partial face shadow; heavy: helmet/hard hat covering forehead approaching eyes with chin strap
FACE_VISIBILITY_PERCENT: [integer 0-100 estimating how much of the face area is unobstructed]
OCCLUDED_REGIONS: [comma-separated list of occluded face parts from: forehead, eyes_partial, eyebrows, temples, jaw, chin, ears — or "none"]
HEADWEAR_TYPE: [specific type: none, cap, beanie, hard_hat, helmet, sun_hat, hood, turban, other]
HAS_CHIN_STRAP: [yes/no]
FACE_BBOX: [x,y,width,height as normalized 0.0-1.0 values representing the visible face bounding box relative to full image — e.g. 0.3,0.1,0.4,0.5]`

const DEFAULT_OCCLUSION: OcclusionInfo = {
    level: 'none',
    faceVisibilityPercent: 100,
    occludedRegions: [],
    headwearType: 'none',
    hasChinStrap: false,
    faceBBox: null,
}

export class PersonDescriber {
    private replicateApiKey: string

    constructor(replicateApiKey: string) {
        this.replicateApiKey = replicateApiKey
    }

    /**
     * Describe the person in IMAGE_B using Gemini Vision (text-only, cheap).
     * Returns a structured text description to anchor identity in the generation pass.
     */
    async describe(personImageUrl: string): Promise<PersonDescription> {
        console.log('[PersonDescriber] 🔍 Describing person...')
        const start = Date.now()

        try {
            const response = await fetch(
                'https://api.replicate.com/v1/models/google/gemini-2.5-flash-preview/predictions',
                {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${this.replicateApiKey}`,
                        'Content-Type': 'application/json',
                        'Prefer': 'wait=30',
                    },
                    body: JSON.stringify({
                        input: {
                            prompt: PERSON_DESCRIBE_PROMPT,
                            image_input: [personImageUrl],
                        },
                    }),
                }
            )

            if (!response.ok) {
                throw new Error(`Replicate API error ${response.status}: ${await response.text()}`)
            }

            const prediction = await response.json()
            let output = prediction.output

            // Poll if not yet complete
            if (prediction.status !== 'succeeded' && prediction.urls?.get) {
                output = await this.pollForResult(prediction.urls.get)
            }

            const descriptionText = typeof output === 'string' ? output : output?.[0] || ''

            if (!descriptionText || descriptionText.length < 50) {
                throw new Error('Description too short or empty')
            }

            const occlusion = PersonDescriber.parseOcclusion(descriptionText)
            console.log(`[PersonDescriber] ✅ Done in ${Date.now() - start}ms (${descriptionText.length} chars, occlusion=${occlusion.level})`)
            return { descriptionText, fromVision: true, occlusion }
        } catch (error) {
            console.error('[PersonDescriber] ❌ Error, using empty description:', error)
            return { descriptionText: '', fromVision: false, occlusion: { ...DEFAULT_OCCLUSION } }
        }
    }

    /**
     * Format the description as a prompt injection block.
     * Only returns content if description was successfully generated.
     */
    static formatAsPromptBlock(description: PersonDescription): string {
        if (!description.fromVision || !description.descriptionText) {
            return ''
        }

        return `
═══════════════════════════════════════════
PERSON IDENTITY ANCHOR (from pre-analysis of IMAGE_B):
═══════════════════════════════════════════
The following description was extracted from IMAGE_B BEFORE any editing.
Your output person MUST match this description EXACTLY. Any deviation = identity failure.

${description.descriptionText}

USE THIS AS YOUR GROUND TRUTH for the person's identity.
If your output conflicts with this description → you have drifted → REDO.
═══════════════════════════════════════════`
    }

    /**
     * Parse occlusion info from the description text.
     * Extracts structured data from the HEADWEAR_OCCLUSION and related fields.
     */
    static parseOcclusion(descriptionText: string): OcclusionInfo {
        const result: OcclusionInfo = { ...DEFAULT_OCCLUSION }

        try {
            // Parse HEADWEAR_OCCLUSION level
            const levelMatch = descriptionText.match(/HEADWEAR_OCCLUSION:\s*(none|light|medium|heavy)/i)
            if (levelMatch) {
                result.level = levelMatch[1].toLowerCase() as OcclusionLevel
            }

            // Parse FACE_VISIBILITY_PERCENT
            const visMatch = descriptionText.match(/FACE_VISIBILITY_PERCENT:\s*(\d+)/i)
            if (visMatch) {
                result.faceVisibilityPercent = Math.min(100, Math.max(0, parseInt(visMatch[1], 10)))
            }

            // Parse OCCLUDED_REGIONS
            const regionsMatch = descriptionText.match(/OCCLUDED_REGIONS:\s*(.+)/i)
            if (regionsMatch) {
                const raw = regionsMatch[1].trim().toLowerCase()
                if (raw !== 'none') {
                    result.occludedRegions = raw.split(',').map(s => s.trim()).filter(Boolean)
                }
            }

            // Parse HEADWEAR_TYPE
            const typeMatch = descriptionText.match(/HEADWEAR_TYPE:\s*(\S+)/i)
            if (typeMatch) {
                result.headwearType = typeMatch[1].toLowerCase()
            }

            // Parse HAS_CHIN_STRAP
            const strapMatch = descriptionText.match(/HAS_CHIN_STRAP:\s*(yes|no)/i)
            if (strapMatch) {
                result.hasChinStrap = strapMatch[1].toLowerCase() === 'yes'
            }

            // Parse FACE_BBOX
            const bboxMatch = descriptionText.match(/FACE_BBOX:\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i)
            if (bboxMatch) {
                result.faceBBox = {
                    x: parseFloat(bboxMatch[1]),
                    y: parseFloat(bboxMatch[2]),
                    width: parseFloat(bboxMatch[3]),
                    height: parseFloat(bboxMatch[4]),
                }
            }
        } catch (e) {
            console.warn('[PersonDescriber] ⚠️ Failed to parse occlusion info:', e)
        }

        return result
    }

    /**
     * Check if occlusion level qualifies as "heavy" — triggers special handling.
     */
    static isHeavyOcclusion(occlusion: OcclusionInfo): boolean {
        return occlusion.level === 'heavy' ||
            (occlusion.faceVisibilityPercent < 65 && occlusion.hasChinStrap) ||
            (occlusion.level === 'medium' && occlusion.occludedRegions.includes('eyes_partial'))
    }

    private async pollForResult(url: string): Promise<string> {
        const maxWait = 30000
        const start = Date.now()
        while (Date.now() - start < maxWait) {
            const res = await fetch(url, {
                headers: { 'Authorization': `Bearer ${this.replicateApiKey}` },
            })
            const data = await res.json()
            if (data.status === 'succeeded') {
                return typeof data.output === 'string' ? data.output : data.output?.[0] || ''
            }
            if (data.status === 'failed' || data.status === 'canceled') {
                throw new Error(`PersonDescriber prediction ${data.status}: ${data.error}`)
            }
            await new Promise(r => setTimeout(r, 2000))
        }
        throw new Error('PersonDescriber poll timeout')
    }
}
