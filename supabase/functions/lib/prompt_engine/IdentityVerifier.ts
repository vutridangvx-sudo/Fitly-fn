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
    reason?: string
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

function buildEyeRegionVerifyPrompt(): string {
    return `EYE REGION IDENTITY CHECK — Compare ONLY the eye region between IMAGE A and IMAGE B.

Focus EXCLUSIVELY on these measurements:
1) Eye SHAPE: round, almond, monolid, hooded, downturned, upturned — must be IDENTICAL
2) Eye OPENING HEIGHT: vertical aperture of each eye — must match exactly
3) Inter-pupil DISTANCE relative to face width — must be the same ratio
4) IRIS color and size relative to sclera (white of eye)
5) EYELID crease: depth, visibility, single vs double eyelid — must be identical
6) Under-eye TEXTURE: bags, creases, wrinkles, dark circles — must NOT be smoothed or removed
7) EYEBROW shape, thickness, arch height, and gap from upper eyelid
8) Canthal TILT: inner/outer corner angle — must match

COMMON AI FAILURES TO DETECT:
- Eyes made larger/rounder to look "prettier" after hairstyle change
- Monolid converted to double eyelid
- Under-eye bags smoothed away
- Eyebrows reshaped to "match" new hairstyle
- Eye color shifted warmer/cooler
- Inter-pupil distance changed (face width altered)

Return JSON:
{
  "eyes_match": true/false,
  "confidence": 0.0-1.0,
  "issues": ["list of specific differences found, or empty if match"]
}

If ANY eye measurement differs between IMAGE A and IMAGE B → eyes_match: false.
Be STRICT. Even subtle changes (slightly rounder, slightly larger, slightly smoother under-eye) count as a mismatch.`
}

export interface EyeRegionVerifyResult {
    eyesMatch: boolean
    confidence: number
    issues: string[]
}

export class IdentityVerifier {
    private replicateApiKey: string

    constructor(replicateApiKey: string) {
        this.replicateApiKey = replicateApiKey
    }

    /**
     * Verify ONLY the eye region between original and result.
     * Used as an additional check for hairstyle changes where eye drift is common.
     * Cheaper than full identity check — focuses on the #1 failure mode.
     */
    async verifyEyeRegion(
        originalPersonUrl: string,
        tryOnResultUrl: string,
    ): Promise<EyeRegionVerifyResult> {
        console.log('[IdentityVerifier] Running eye-region specific check...')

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
                            buildEyeRegionVerifyPrompt(),
                            '\nIMAGE A (original person — ground truth for eye region):',
                            '\nIMAGE B (result — check if eyes were altered):',
                        ].join('\n'),
                        image: originalPersonUrl,
                        image_b: tryOnResultUrl,
                    },
                }),
            })

            if (!response.ok) {
                const errorText = await response.text()
                console.error('[IdentityVerifier] Eye check API error:', response.status, errorText)
                return { eyesMatch: true, confidence: 0, issues: ['API error — assumed match'] }
            }

            const data = await response.json()
            const rawOutput = Array.isArray(data.output) ? data.output.join('') : (data.output || '')

            // Parse JSON from response
            const jsonMatch = rawOutput.match(/\{[\s\S]*\}/)
            if (!jsonMatch) {
                console.warn('[IdentityVerifier] Eye check: no JSON in response:', rawOutput.substring(0, 100))
                return { eyesMatch: true, confidence: 0, issues: ['No JSON response — assumed match'] }
            }

            const parsed = JSON.parse(jsonMatch[0])
            const eyesMatch = parsed.eyes_match === true
            const confidence = typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5
            const issues = Array.isArray(parsed.issues) ? parsed.issues.filter((i: unknown) => typeof i === 'string') : []

            console.log(`[IdentityVerifier] Eye check: match=${eyesMatch} confidence=${confidence} issues=${issues.length}`)
            return { eyesMatch, confidence, issues }

        } catch (error) {
            console.error('[IdentityVerifier] Eye check error:', error)
            return { eyesMatch: true, confidence: 0, issues: [`Error: ${error instanceof Error ? error.message : String(error)}`] }
        }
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
                return { match: true, verdict: 'API_ERROR_ASSUMED_MATCH', phase, reason: `Replicate API error ${response.status}` }
            }

            const data = await response.json()

            // Replicate returns output as string or array
            const rawOutput = Array.isArray(data.output) ? data.output.join('') : (data.output || '')
            const verdict = rawOutput.trim().toUpperCase().replace(/[^A-Z]/g, '')

            console.log(`[IdentityVerifier] Verdict (${phase}):`, verdict || 'EMPTY')

            const isMatch = verdict === 'MATCH'
            return { match: isMatch, verdict: verdict || 'EMPTY', phase, reason: rawOutput.trim().substring(0, 200) || verdict || 'no output' }

        } catch (error) {
            console.error(`[IdentityVerifier] Error (${phase}):`, error)
            // On error, assume match to avoid blocking
            return { match: true, verdict: 'ERROR_ASSUMED_MATCH', phase, reason: `Error: ${error instanceof Error ? error.message : String(error)}` }
        }
    }
}
