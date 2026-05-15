/**
 * File: prompt_engine/IdentityRefiner.ts
 * Purpose: When identity verification fails, re-generates image with strict identity lock
 * Layer: Application (Quality Recovery)
 * Domain: Try-On → [Pipeline refinement pass]
 *
 * Data Contract:
 * - Input:  original person image, draft result image, clothing reference images
 * - Output: refined image URL (or null if refinement fails)
 *
 * Flow: Build identity refinement prompt → call AI with draft + original → return corrected image
 * Ported from: fitly-source/supabase/functions/virtual-try-on/index.ts (lines 371-459)
 */

export interface RefinementResult {
    refinedImageUrl: string | null
    success: boolean
    error?: string
}

function buildScopeInstruction(requestedCategories: string[] = []): string {
    const categories = Array.from(
        new Set(
            requestedCategories
                .map(category => category.trim().toLowerCase())
                .filter(Boolean),
        ),
    )

    if (categories.length === 0) {
        return `REQUESTED CHANGE SCOPE:
- No explicit garment scope was provided. Apply the strict whole-person identity/body lock.`
    }

    return `REQUESTED CHANGE SCOPE:
- Intended categories: ${categories.join(', ')}
- Change only the requested item regions. Do not rewrite unrelated clothing or body areas.
- A requested garment may change color, fabric, cut, waistband, hemline, pant-leg width, sleeve line, or garment silhouette inside its own region.
- Preserve anatomy and landmarks underneath the garment: head size, neck, shoulders, arm length, leg length, anatomical waist/hip position, stance, pose, framing, crop, visible body coverage, background, and all unrequested regions.`
}

function buildIdentityRefinementPrompt(
    mode: string,
    allowHeadwearReplacement: boolean,
    requestedCategories: string[] = [],
): string {
    const headwearRule = allowHeadwearReplacement
        ? `ACCESSORY / HEADWEAR MODE:
- Intentional headwear replacement is enabled for this request.
- If INPUT A or the clothing references clearly include replacement headwear, apply that headwear onto INPUT B and remove INPUT B's existing hardhat/helmet/hat.
- Keep the face region from eyebrows to chin identical to INPUT B.
- The replacement headwear must sit naturally on top of the head and must NOT distort eye shape, eyebrow position, nose, jawline, ethnicity, or head-to-body ratio.
- If the references do NOT clearly include headwear, preserve INPUT B's original headwear instead of inventing one.`
        : `ACCESSORY / HEADWEAR LOCK:
- If INPUT B includes a hardhat, helmet, hat, glasses, or safety gear, preserve it exactly and naturally.`

    const eyeLockRule = allowHeadwearReplacement
        ? `NON-NEGOTIABLE EYE / FACE LOCK:
- Freeze the entire region from eyebrows to cheekbones from INPUT B.
- Preserve EXACT eye shape, eyelid crease depth, iris color, pupil size, inter-pupil distance, eyebrow position, eyebrow-to-eye spacing, and under-eye texture from INPUT B.
- Do NOT enlarge, shrink, round, narrow, sharpen, beautify, or smooth the eyes or under-eye area.
- If replacement headwear is applied, its lower edge must stay above the eyebrows and must NEVER alter any feature below the eyebrows.`
        : `NON-NEGOTIABLE EYE / FACE LOCK:
- Freeze the entire region from eyebrows to cheekbones from INPUT B.
- Preserve EXACT eye shape, eyelid crease depth, iris color, pupil size, inter-pupil distance, eyebrow position, eyebrow-to-eye spacing, and under-eye texture from INPUT B.
- Do NOT enlarge, shrink, round, narrow, sharpen, beautify, or smooth the eyes or under-eye area.
- Any preserved headwear, glasses, or safety gear must sit naturally without changing any feature below the eyebrows.`

    return `IDENTITY LOCK REFINEMENT (STRICT)

MODE: ${mode}
INPUT A: Draft try-on result image (use this as OUTFIT/APPLIED GARMENT source)
INPUT B: Original target person image (ABSOLUTE identity/pose/background source)

TASK:
- Extract ONLY garment details from INPUT A: item type, color, pattern, logo, material, layering.
- Re-apply those garments onto INPUT B.
- Preserve INPUT B exactly for: face, hairline, ears, neck skin, arms, hands,
  body proportions, pose, camera framing, and background.
- Preserve INPUT B exactly for camera distance, crop tightness, headroom, footroom,
  and the amount of body visible in frame.
- If INPUT B is full-body/head-to-toe, the output MUST remain full-body/head-to-toe.
  Do NOT zoom in, crop tighter, or convert it into a half-body shot.
- Preserve INPUT B exactly for the same age group / developmental stage. If INPUT B is a child, the output must remain the same child.

${buildScopeInstruction(requestedCategories)}

NON-NEGOTIABLE BODY GEOMETRY LOCK:
- Head size relative to shoulders and torso MUST remain identical to INPUT B.
- Age-specific facial maturity and child/adult proportions MUST remain identical to INPUT B.
- Neck length/thickness, shoulder width, torso length, arm length, hand size, leg length, and waist position MUST remain identical to INPUT B.
- Chest / bust / pectoral size, projection, contour, spacing, and underbust line MUST remain identical to INPUT B.
- Ribcage width, upper-torso thickness, abdomen volume, waist curve, and hip width MUST remain identical to INPUT B.
- For women: do NOT enlarge, shrink, lift, round, flatten, or push-up the bust.
- For men: do NOT enlarge, shrink, flatten, or redefine the chest / pectoral shape.
- Do NOT make the torso look fitter, more athletic, leaner, broader-chested, more toned, or more standardized than INPUT B.
- Preserve natural non-idealized anatomy from INPUT B exactly, including flat chest, soft chest, asymmetric chest, narrow ribcage, or fuller chest.
- Do NOT age-up, age-down, mature, infantilize, or convert the person into a generic fashion model.
- Do NOT slim the body, enlarge the head, narrow the shoulders, shorten the torso, or lengthen the limbs.
- Do NOT feminize or masculinize the torso or copy silhouette cues from INPUT A.
- If the applied garment is loose, oversized, boxy, draped, or thick, preserve the same hidden torso volume from INPUT B under the fabric.
- Use shoulder slope, clavicle width, arm-to-torso spacing, ribcage width, and drape tension from INPUT B when the chest contour is obscured.

${eyeLockRule}

${headwearRule}

STRICT RULES:
- Never copy person identity from INPUT A.
- Never copy body geometry, pose, or background from INPUT A.
- Never make the output look more toned, fit, muscular, or fashion-model-like than INPUT B.
- If there is any head/neck seam mismatch, correct it to natural anatomy.
- Keep clothing details photorealistic and faithful to references.

OUTPUT: One corrected photorealistic image where person identity is from INPUT B and outfit is preserved from INPUT A.`
}

export class IdentityRefiner {
    private replicateApiKey: string
    private replicateModel: string

    constructor(replicateApiKey: string, replicateModel: string = 'google/gemini-2.5-flash-image') {
        this.replicateApiKey = replicateApiKey
        this.replicateModel = replicateModel
    }

    /**
     * Attempt to refine a try-on result that failed identity verification.
     * Takes the draft result + original person image and re-generates with strict identity lock.
     */
    async refine(
        draftResultUrl: string,
        originalPersonUrl: string,
        clothingImageUrls: string[],
        isOutfitMode: boolean = false,
        allowHeadwearReplacement: boolean = false,
        requestedCategories: string[] = [],
    ): Promise<RefinementResult> {
        console.log('[IdentityRefiner] Starting identity refinement pass...')

        const mode = isOutfitMode ? 'FULL OUTFIT' : 'INDIVIDUAL ITEMS'

        // Build the refinement prompt
        const refinementPrompt = buildIdentityRefinementPrompt(
            mode,
            allowHeadwearReplacement,
            requestedCategories,
        )

        // Build multi-image prompt parts
        const promptParts = [
            refinementPrompt,
            '\n=== INPUT A: DRAFT TRY-ON RESULT (extract applied outfit from here) ===',
        ]

        // Add clothing reference labels
        if (clothingImageUrls.length > 0) {
            promptParts.push('\n=== CLOTHING REFERENCES (preserve these garments accurately) ===')
            clothingImageUrls.forEach((_, idx) => {
                promptParts.push(`REFERENCE ITEM ${idx + 1}`)
            })
        }

        promptParts.push('\n=== INPUT B: ORIGINAL TARGET PERSON (identity source — THIS is the person who must appear in the output) ===')

        try {
            // Call Replicate with person-first image order for identity anchoring
            // Images: [originalPerson (identity anchor), draftResult (outfit source), ...clothingRefs]
            const allImageUrls = [originalPersonUrl, draftResultUrl, ...clothingImageUrls]

            const response = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.replicateApiKey}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'wait',
                },
                body: JSON.stringify({
                    model: this.replicateModel,
                    input: {
                        prompt: promptParts.join('\n'),
                        image: allImageUrls[0],
                        ...(allImageUrls[1] ? { image_b: allImageUrls[1] } : {}),
                        ...(allImageUrls[2] ? { image_c: allImageUrls[2] } : {}),
                    },
                }),
            })

            if (!response.ok) {
                const errorText = await response.text()
                console.error('[IdentityRefiner] API error:', response.status, errorText)
                return { refinedImageUrl: null, success: false, error: `API error: ${response.status}` }
            }

            const data = await response.json()

            // Replicate image output — check for image URL in output
            const output = data.output
            let refinedImageUrl: string | null = null

            if (typeof output === 'string' && output.startsWith('http')) {
                refinedImageUrl = output
            } else if (Array.isArray(output)) {
                // Find first URL-like string in output
                refinedImageUrl = output.find((item: string) =>
                    typeof item === 'string' && (item.startsWith('http') || item.startsWith('data:image'))
                ) || null
            }

            if (refinedImageUrl) {
                console.log('[IdentityRefiner] Refinement successful — got corrected image')
                return { refinedImageUrl, success: true }
            }

            console.error('[IdentityRefiner] No image in refinement response')
            return { refinedImageUrl: null, success: false, error: 'No image in response' }

        } catch (error) {
            console.error('[IdentityRefiner] Error:', error)
            return {
                refinedImageUrl: null,
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error',
            }
        }
    }
}
