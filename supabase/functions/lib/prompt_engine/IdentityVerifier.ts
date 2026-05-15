/**
 * File: prompt_engine/IdentityVerifier.ts
 * Purpose: Post-generation identity verification — checks if AI preserved person's face
 * Layer: Application (Quality Gate)
 * Domain: Try-On → [Pipeline post-processing]
 *
 * Data Contract:
 * - Input:  original person image URL + generated result image URL
 * - Output: IdentityVerifyResult { match: boolean, verdict: string }
 *
 * Flow: Send both images to text-only AI model → parse MATCH/MISMATCH verdict
 * Ported from: fitly-source/supabase/functions/virtual-try-on/index.ts (lines 304-366)
 */

export interface IdentityVerifyResult {
    match: boolean
    verdict: string
    phase: 'initial' | 'refined'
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
- Do NOT return MISMATCH solely because requested garment color, fabric, cut, waistband, hemline, pant-leg width, sleeve line, or garment silhouette changed inside those intended item regions.
- Compare anatomy and landmarks underneath the garment, not the old garment's surface silhouette.
- If IMAGE A has bulky, loose, boxy, padded, or thick clothing and IMAGE B replaces it with a thinner or more fitted requested garment, do NOT treat the removed clothing bulk as torso/body drift. Judge unchanged anatomy using head size, neck, shoulder anchors, arm spacing, waist/hip landmark position, pose, crop, and physically plausible drape on the same body.
- Return MISMATCH only when the anatomical landmarks themselves move, scale, or appear copied from the clothing/model reference.
- Still return MISMATCH if head size, neck geometry, shoulder width, arm length, leg length, anatomical waist/hip position, stance, pose, framing, crop, visible body coverage, background, or any unrequested body/clothing region changed.`
}

function buildIdentityVerifyPrompt(
    allowHeadwearReplacement: boolean,
    requestedCategories: string[] = [],
): string {
    return `Compare IMAGE A (original person) and IMAGE B (try-on result).

CRITICAL GOAL: IMAGE B must be the SAME PERSON as IMAGE A.
If B looks like a different person (for example copied from clothing/model reference), return MISMATCH.

Check strictly:
1) Face identity (eyes, nose, lips, jawline, facial proportions)
2) Eye region lock: eye shape, eyelid crease depth, iris color, pupil size, eyebrow position, eyebrow-to-eye spacing, inter-pupil distance, and under-eye texture must remain identical
3) If IMAGE B makes the eyes larger, smaller, rounder, narrower, sharper, smoother, or more beautified than IMAGE A => MISMATCH
4) Treat the eyebrow-to-cheekbone region as frozen identity geometry copied from IMAGE A
5) ${allowHeadwearReplacement
        ? 'If replacement headwear appears, its lower edge must stay above the eyebrows and must NEVER alter any feature below the eyebrows'
        : 'Any headwear, glasses, or safety gear must sit naturally without changing any feature below the eyebrows'}
6) Skin tone consistency (face/neck/arms/hands)
7) Age consistency: same age group / developmental stage must stay the same
8) If the original person is a child, IMAGE B must remain the same child and must NOT look older, taller, or more mature
9) Head-neck-shoulder geometry and natural seam alignment
10) Head-to-body ratio: head size relative to shoulders/torso must stay the same
11) Body proportions: shoulder width, torso length, arm length, hand size, leg length, waist position
12) Torso silhouette: chest / bust / pectoral size, projection, contour, spacing, underbust line, ribcage width, waist curve, hip width
13) If IMAGE B borrows the clothing/model reference person's torso silhouette or changes feminine/masculine torso cues => MISMATCH
14) If IMAGE B makes the same person look more athletic, more muscular, leaner, broader-chested, more toned, or more standardized than IMAGE A => MISMATCH
15) If loose/baggy clothing hides the torso, compare shoulder line, clavicle zone, ribcage width, upper-arm spacing, and where fabric tension starts
16) Do NOT assume a fitter torso in IMAGE B just because the styling looks cleaner or more fashionable
17) Pose, camera angle, framing
    - camera distance, crop tightness, headroom, footroom, and visible body coverage must stay the same
    - if IMAGE A is full-body/head-to-toe and IMAGE B becomes waist-up, chest-up, or knee-up => MISMATCH
    - if IMAGE B looks zoomed-in, auto-cropped, or reframed compared with IMAGE A => MISMATCH
18) Background structure and perspective
19) ${allowHeadwearReplacement
        ? 'Intentional headwear replacement is allowed for this request. Do NOT treat a changed hardhat/helmet/hat as mismatch if the face below the eyebrows, eye shape, nose, jawline, head-to-body ratio, and neck/shoulder geometry still match IMAGE A.'
        : 'If IMAGE A has a hardhat, helmet, hat, glasses, or safety gear, IMAGE B must preserve it naturally'}

${buildScopeInstruction(requestedCategories)}

If ANY check fails or is uncertain => MISMATCH.
Answer EXACTLY one word:
- MATCH
- MISMATCH`
}

export class IdentityVerifier {
    private replicateApiKey: string

    constructor(replicateApiKey: string) {
        this.replicateApiKey = replicateApiKey
    }

    /**
     * Verify identity match between original person and try-on result.
     * Uses text-only Gemini model via Replicate — cheap API call (no image generation).
     */
    async verify(
        originalPersonUrl: string,
        tryOnResultUrl: string,
        phase: 'initial' | 'refined' = 'initial',
        allowHeadwearReplacement: boolean = false,
        requestedCategories: string[] = [],
    ): Promise<IdentityVerifyResult> {
        console.log(`[IdentityVerifier] Running identity check (${phase})...`)

        try {
            const response = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.replicateApiKey}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'wait',
                },
                body: JSON.stringify({
                    model: 'google/gemini-2.5-flash',
                    input: {
                        prompt: [
                            buildIdentityVerifyPrompt(allowHeadwearReplacement, requestedCategories),
                            '\nIMAGE A (original person):',
                            '\nIMAGE B (try-on result):',
                        ].join('\n'),
                        image: originalPersonUrl,
                        image_b: tryOnResultUrl,
                    },
                }),
            })

            if (!response.ok) {
                const errorText = await response.text()
                console.error(`[IdentityVerifier] API error (${phase}):`, response.status, errorText)
                // On API error, assume match to avoid blocking the flow
                return { match: true, verdict: 'API_ERROR_ASSUMED_MATCH', phase }
            }

            const data = await response.json()

            // Replicate returns output as string or array
            const rawOutput = Array.isArray(data.output) ? data.output.join('') : (data.output || '')
            const verdict = rawOutput.trim().toUpperCase().replace(/[^A-Z]/g, '')

            console.log(`[IdentityVerifier] Verdict (${phase}):`, verdict || 'EMPTY')

            const isMatch = verdict === 'MATCH'
            return { match: isMatch, verdict: verdict || 'EMPTY', phase }

        } catch (error) {
            console.error(`[IdentityVerifier] Error (${phase}):`, error)
            // On error, assume match to avoid blocking
            return { match: true, verdict: 'ERROR_ASSUMED_MATCH', phase }
        }
    }
}
