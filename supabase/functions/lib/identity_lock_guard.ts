/**
 * File: identity_lock_guard.ts
 * Purpose: Verify and refine try-on outputs when generated body geometry drifts
 *          from the original person.
 *
 * Phase 1 Hardenings:
 *  - Structured JSON output instead of free-form MATCH/MISMATCH regex parsing
 *  - Face API (Face++ / Azure Face) as tiebreaker for ambiguous cases
 */

import {
  OPENROUTER_API_BASE,
  callOpenRouterWithRetry,
  type OpenRouterContentPart,
} from './openrouter_executor.ts'

function getEnv(name: string): string {
  const denoGlobal = globalThis as typeof globalThis & {
    Deno?: { env?: { get?: (key: string) => string | undefined } }
  }

  return denoGlobal.Deno?.env?.get?.(name) || ''
}

// ─── Face API Configuration ───────────────────────────────────────────────────
// Set FACE_API_PROVIDER = 'facepp' | 'azure' and configure env vars below.
// Face++ recommended for Phase 1 (better free tier).
export type FaceApiProvider = 'facepp' | 'azure'

export interface FaceApiConfig {
  provider: FaceApiProvider
  faceppApiKey: string
  faceppApiSecret: string
  azureFaceKey: string
  azureFaceEndpoint: string
  configured: boolean
}

export function readFaceApiConfig(): FaceApiConfig {
  const requestedProvider = getEnv('FACE_API_PROVIDER')
  const provider: FaceApiProvider = requestedProvider === 'azure' ? 'azure' : 'facepp'
  const faceppApiKey = getEnv('FACEPP_API_KEY')
  const faceppApiSecret = getEnv('FACEPP_API_SECRET')
  const azureFaceKey = getEnv('AZURE_FACE_KEY')
  const azureFaceEndpoint = getEnv('AZURE_FACE_ENDPOINT')
  const configured = provider === 'facepp'
    ? Boolean(faceppApiKey && faceppApiSecret)
    : Boolean(azureFaceKey && azureFaceEndpoint)

  return {
    provider,
    faceppApiKey,
    faceppApiSecret,
    azureFaceKey,
    azureFaceEndpoint,
    configured,
  }
}

export interface IdentityLockVerifyResult {
  match: boolean
  verdict: 'MATCH' | 'MISMATCH' | 'UNCERTAIN'
  confidence: number  // 0.0–1.0
  reason: string
  source: 'vision' | 'face_api' | 'error_assumed_match'
}

export interface IdentityLockRefineResult {
  imageUrl: string | null
  model: string | null
  success: boolean
}

export interface IdentityLockChangeScope {
  requestedCategories?: string[]
}

/** Environment check for Face API availability */
export function isFaceApiConfigured(): boolean {
  return readFaceApiConfig().configured
}

const OPENROUTER_VISION_VERIFIER_MODEL = 'google/gemini-2.5-flash'

// ─── Structured JSON Output Prompt ───────────────────────────────────────────

function normalizeCategory(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '_')
}

function uniqueCategories(categories: string[] | undefined): string[] {
  return Array.from(
    new Set(
      (categories || [])
        .map(normalizeCategory)
        .filter(Boolean),
    ),
  )
}

function categoryAllowedZone(category: string): string {
  switch (category) {
    case 'top':
      return 'upper-body garment surface: neckline, sleeves, shirt/blouse/tee panels, and fabric drape over the torso'
    case 'outerwear':
      return 'outerwear surface over the upper body: jacket/coat/cardigan panels, sleeves, collar, and open-front drape'
    case 'bottom':
      return 'lower-body garment surface: waistband, hips, thighs, knees, pant/skirt legs, hems, and covered ankle area'
    case 'dress':
    case 'jumpsuit':
    case 'full_outfit':
      return 'requested outfit garment surface across upper and lower body, including neckline, waist, skirt/pant legs, and hems'
    case 'shoes':
      return 'footwear surface at the feet only'
    case 'accessory':
    case 'accessories':
      return 'the accessory placement area only, such as face, head, neck, shoulder, waist, hand, or wrist depending on the item'
    case 'hairstyle':
      return 'visible uncovered hair only; do NOT alter, remove, or replace any hat, helmet, hood, headscarf, cap, glasses, or safety gear unless explicit headwear replacement mode is enabled'
    default:
      return `${category} item surface only`
  }
}

export function buildIdentityLockChangeScopeInstruction(
  scope?: IdentityLockChangeScope,
): string {
  const categories = uniqueCategories(scope?.requestedCategories)
  if (categories.length === 0) {
    return `REQUESTED CHANGE SCOPE:
- No explicit garment scope was provided, so use the strict whole-person identity/body lock.
- Clothing may change only where clearly required by the try-on result; body anatomy, pose, framing, and untouched regions must remain identical.`
  }

  const zones = categories.map(category => `- ${category}: ${categoryAllowedZone(category)}`).join('\n')

  return `REQUESTED CHANGE SCOPE:
The user intentionally requested these item categories:
${zones}

Scope-aware decision rules:
- Do NOT mark MISMATCH solely because clothing color, fabric, cut, waistband, hemline, sleeve line, pant-leg width, skirt shape, or garment silhouette changes inside the requested garment zones.
- Compare anatomy and landmarks underneath the garment, not the old garment's surface silhouette.
- If IMAGE A has bulky, loose, boxy, padded, or thick clothing and IMAGE B replaces it with a thinner or more fitted requested garment, do NOT treat the removed clothing bulk as torso/body drift. Judge unchanged anatomy using head size, neck, shoulder anchors, arm spacing, waist/hip landmark position, pose, crop, and physically plausible drape on the same body.
- Reject only when the anatomical landmarks themselves move, scale, or become copied from the clothing reference person.
- Still mark MISMATCH if head size, neck geometry, shoulder width, arm length, leg length, anatomical waist/hip position, stance, pose, camera framing, crop, visible body coverage, or background structure changes.
- Still mark MISMATCH if an unrequested region changes. For example, a bottom-only request must preserve the face, head/headwear unless explicit headwear replacement is requested, upper-body clothing, arms/hands, background, and upper-torso landmarks. A hairstyle request permits changing visible uncovered hair ONLY — it does NOT permit removing, replacing, or altering any hat, helmet, hood, headscarf, cap, or headwear.
- A changed garment fit is acceptable only when it remains physically draped on the original person's unchanged body.`
}

function buildStructuredIdentityVerifyPrompt(
  allowHeadwearReplacement: boolean,
  scope?: IdentityLockChangeScope,
  headwearContext?: string,
): string {
  const headwearNote = headwearContext
    ? `\nHEAD REGION CONTEXT: ${headwearContext}\n`
    : ''

  return `Compare IMAGE A (original person) and IMAGE B (try-on result).

CRITICAL GOAL: Determine if IMAGE B shows the SAME person as IMAGE A.

Respond with ONLY valid JSON (no markdown, no explanation outside the JSON):
{
  "verdict": "MATCH" | "MISMATCH" | "UNCERTAIN",
  "confidence": 0.0–1.0,
  "reason": "brief explanation of why"
}
${headwearNote}
${buildEyeVerificationRule(allowHeadwearReplacement)}
${buildHeadNeckShoulderVerificationRule()}
${buildHeadwearVerificationRule(allowHeadwearReplacement)}
${buildIdentityLockChangeScopeInstruction(scope)}

Additional checks:
- Face identity: eyes, nose, lips, jawline, cheekbone structure, facial proportions
- Skin tone consistency across face, neck, arms, hands
- Age / developmental stage must stay the same (child stays child, adult stays adult)
- Head-to-body proportion: head size, neck, shoulders, torso width
- Body geometry: arm length, leg length, stance, pose, camera framing
- If IMAGE A is full-body and IMAGE B becomes waist-up or cropped => MISMATCH
- If IMAGE B borrows body shape from the reference clothing photo => MISMATCH

Return JSON only.`
}

// ─── Face API Comparison ─────────────────────────────────────────────────────

export interface FaceCompareResult {
  similarity: number  // 0.0–1.0
  match: boolean
  error?: string
}

/**
 * Compare two image URLs using Face++ Compare API.
 * Returns cosine similarity of face embeddings.
 * Threshold: ≥ 0.68 → MATCH, < 0.68 → MISMATCH
 */
async function compareFacesFacePP(
  imageUrl1: string,
  imageUrl2: string,
): Promise<FaceCompareResult> {
  try {
    const config = readFaceApiConfig()
    const formData = new FormData()
    formData.append('api_key', config.faceppApiKey)
    formData.append('api_secret', config.faceppApiSecret)
    formData.append('image_url1', imageUrl1)
    formData.append('image_url2', imageUrl2)
    formData.append('mode', 'one_face_in_one') // Compare one face vs one face

    const response = await fetch('https://api-us.faceplusplus.com/facepp/v3/compare', {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(10000),
    })

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      return { similarity: 0, match: false, error: `Face++ HTTP ${response.status}: ${text}` }
    }

    const data = await response.json() as { confidence?: number; thresholds?: number[] }

    // Face++ returns confidence (0–100) and thresholds array (e1e-4, 1e-3, 1e-2)
    // thresholds[2] = 1e-2 level = ~68% confidence = good match threshold
    const confidence = (data.confidence ?? 0) / 100
    const threshold = data.thresholds?.[2] ?? 68  // 1e-2 threshold as fraction

    return {
      similarity: confidence,
      match: confidence >= (threshold / 100),
    }
  } catch (error) {
    return {
      similarity: 0,
      match: false,
      error: String(error instanceof Error ? error.message : error),
    }
  }
}

/**
 * Compare two image URLs using Azure Face API.
 * Returns face similarity score.
 */
async function compareFacesAzure(
  imageUrl1: string,
  imageUrl2: string,
): Promise<FaceCompareResult> {
  try {
    const config = readFaceApiConfig()
    // Step 1: Detect faces in both images
    const detectFace = async (url: string): Promise<{ faceId: string } | null> => {
      const response = await fetch(
        `${config.azureFaceEndpoint}face/v1.0/detect?returnFaceId=true`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Ocp-Apim-Subscription-Key': config.azureFaceKey,
          },
          body: JSON.stringify({ url }),
          signal: AbortSignal.timeout(10000),
        },
      )
      if (!response.ok) return null
      const faces = await response.json() as Array<{ faceId: string }>
      return faces[0] || null
    }

    const [face1, face2] = await Promise.all([
      detectFace(imageUrl1),
      detectFace(imageUrl2),
    ])

    if (!face1 || !face2) {
      return { similarity: 0, match: false, error: 'No face detected in one or both images' }
    }

    // Step 2: Verify — compare the two face IDs
    const verifyResponse = await fetch(
      `${config.azureFaceEndpoint}face/v1.0/verify`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Ocp-Apim-Subscription-Key': config.azureFaceKey,
        },
        body: JSON.stringify({
          faceId1: face1.faceId,
          faceId2: face2.faceId,
        }),
        signal: AbortSignal.timeout(5000),
      },
    )

    if (!verifyResponse.ok) {
      return { similarity: 0, match: false, error: `Azure verify HTTP ${verifyResponse.status}` }
    }

    const data = await verifyResponse.json() as { isIdentical: boolean; confidence: number }
    return {
      similarity: data.confidence ?? 0,
      match: data.isIdentical,
    }
  } catch (error) {
    return {
      similarity: 0,
      match: false,
      error: String(error instanceof Error ? error.message : error),
    }
  }
}

export async function compareFaceEmbeddings(
  imageUrl1: string,
  imageUrl2: string,
): Promise<FaceCompareResult> {
  const config = readFaceApiConfig()
  if (config.provider === 'facepp') {
    return compareFacesFacePP(imageUrl1, imageUrl2)
  } else {
    return compareFacesAzure(imageUrl1, imageUrl2)
  }
}

function buildHeadwearVerificationRule(allowHeadwearReplacement: boolean): string {
  if (!allowHeadwearReplacement) {
    return `8) ACCESSORY / HEADWEAR LOCK:
   - if IMAGE A has a hardhat, helmet, hat, glasses, or safety gear, IMAGE B must preserve it naturally`
  }

  return `8) ACCESSORY / HEADWEAR MODE:
   - intentional headwear replacement is allowed for this request
   - do NOT mark IMAGE B as mismatch just because IMAGE A's hardhat/helmet/hat is replaced by different reference headwear
   - the face below the eyebrows, eye shape, nose, jawline, head-to-body ratio, neck/shoulder geometry, and natural seam alignment must still match IMAGE A
   - the replacement headwear must sit naturally on top of the head and must NOT distort the face`
}

function buildEyeVerificationRule(allowHeadwearReplacement: boolean): string {
  const headwearLine = allowHeadwearReplacement
    ? '   - if replacement headwear is present, its lower edge must stay above the eyebrows and must NEVER alter any feature below the eyebrows'
    : '   - any headwear, glasses, or safety gear must sit naturally without changing any feature below the eyebrows'

  return `2) EYE REGION LOCK:
   - eye shape, eyelid crease depth, iris color, pupil size, eyebrow position, eyebrow-to-eye spacing, inter-pupil distance, and under-eye texture must remain identical
   - if IMAGE B makes the eyes larger, smaller, rounder, narrower, sharper, smoother, or more beautified than IMAGE A => MISMATCH
   - treat the eyebrow-to-cheekbone region as frozen identity geometry copied from IMAGE A
${headwearLine}`
}

function buildHeadNeckShoulderVerificationRule(): string {
  return `HEAD / NECK / SHOULDER SEAM LOCK:
   - head cannot look pasted onto a newly generated torso
   - head tilt, chin position, neck length/thickness, shoulder slope, shoulder width, and upper-chest anchor points must match IMAGE A
   - chin-to-neck-to-collar alignment must be anatomically continuous with no hard seam, floating head, stretched neck, shifted collar, or mismatched lighting
   - if the garment neckline changes, the collar/neck opening must still wrap around IMAGE A's original neck naturally`
}

function buildHeadwearRefinementRule(allowHeadwearReplacement: boolean): string {
  if (!allowHeadwearReplacement) {
    return `ACCESSORY / HEADWEAR LOCK:
- If INPUT B includes a hardhat, helmet, hat, glasses, or safety gear, preserve it exactly and naturally.`
  }

  return `ACCESSORY / HEADWEAR MODE:
- Intentional headwear replacement is enabled for this request.
- If INPUT A or the clothing references clearly include replacement headwear, apply that headwear onto INPUT B and remove INPUT B's existing hardhat/helmet/hat.
- Keep the face region from eyebrows to chin identical to INPUT B.
- The replacement headwear must sit naturally on top of the head and must NOT distort eye shape, eyebrow position, nose, jawline, ethnicity, or head-to-body ratio.
- If the references do NOT clearly include headwear, preserve INPUT B's original headwear instead of inventing one.`
}

function buildEyeRefinementRule(allowHeadwearReplacement: boolean): string {
  const headwearLine = allowHeadwearReplacement
    ? '- If replacement headwear is applied, its lower edge must stay above the eyebrows and must NEVER alter any feature below the eyebrows.'
    : '- Any preserved headwear, glasses, or safety gear must sit naturally without changing any feature below the eyebrows.'

  return `NON-NEGOTIABLE EYE / FACE LOCK:
- Freeze the entire region from eyebrows to cheekbones from INPUT B.
- Preserve EXACT eye shape, eyelid crease depth, iris color, pupil size, inter-pupil distance, eyebrow position, eyebrow-to-eye spacing, and under-eye texture from INPUT B.
- Do NOT enlarge, shrink, round, narrow, sharpen, beautify, or smooth the eyes or under-eye area.
${headwearLine}`
}

function buildHeadNeckShoulderRefinementRule(): string {
  return `HEAD / NECK / SHOULDER SEAM LOCK:
- Do NOT generate a new torso and paste INPUT B's head onto it.
- Preserve INPUT B's exact head tilt, chin position, neck length, neck thickness, shoulder slope, shoulder width, and upper-chest anchor points.
- The chin-to-neck-to-collar alignment must stay anatomically continuous with no cut line, floating head, stretched neck, shifted shoulder base, or mismatched lighting.
- The collar edge must wrap around INPUT B's original neck naturally and follow INPUT B's camera perspective.
- If the garment neckline differs from INPUT B's original clothing, reconstruct only the garment edge and newly exposed skin; do NOT move the head, jaw, throat, collarbones, shoulders, or upper chest.`
}

function buildIdentityLockVerifyPrompt(
  allowHeadwearReplacement: boolean,
  scope?: IdentityLockChangeScope,
): string {
  return `Compare IMAGE A (original person) and IMAGE B (try-on result).

CRITICAL GOAL: IMAGE B must be the SAME PERSON as IMAGE A, with the SAME body geometry.
If IMAGE B looks like a different person OR the body proportions drift, return MISMATCH.

Check strictly:
1) Face identity: eyes, nose, lips, jawline, cheekbone structure, facial proportions
${buildEyeVerificationRule(allowHeadwearReplacement)}
3) Skin tone consistency: face, neck, arms, hands
4) AGE / DEVELOPMENT LOCK:
   - apparent age group and developmental stage must stay the same
   - if IMAGE A is a child, IMAGE B must remain the same child and must NOT look like a teen or adult
   - if IMAGE A is a teen or adult, IMAGE B must not become childlike or otherwise shift age group
5) HEAD-TO-BODY PROPORTION LOCK:
   - head size relative to shoulders must stay the same
   - neck thickness/length must stay the same
   - shoulder width and torso width must stay the same
6) BODY GEOMETRY LOCK:
   - torso length, arm length, hand size, leg length, waist position, stance width
   - pose, posture, camera angle, framing
   - camera distance, crop tightness, headroom, footroom, and visible body coverage must stay the same
   - if IMAGE A is full-body/head-to-toe and IMAGE B becomes waist-up, chest-up, or knee-up => MISMATCH
   - if IMAGE B looks zoomed-in, auto-cropped, or reframed compared with IMAGE A => MISMATCH
7) TORSO SILHOUETTE LOCK:
   - chest / bust / pectoral size, projection, contour, spacing, and underbust line must stay the same
   - ribcage width, upper-torso thickness, abdomen volume, waist curve, and hip width must stay the same
   - if IMAGE B borrows the clothing model's bust/chest shape or changes feminine/masculine torso cues => MISMATCH
   - if IMAGE B makes the same person look more athletic, more muscular, leaner, broader-chested, more toned, or more standardized than IMAGE A => MISMATCH
   - if loose/baggy clothing hides the torso, compare shoulder line, clavicle zone, ribcage width, upper-arm spacing, and where fabric tension starts
   - do NOT assume a fitter torso just because the outfit in IMAGE B looks cleaner or more fashionable
${buildHeadwearVerificationRule(allowHeadwearReplacement)}
9) ${buildHeadNeckShoulderVerificationRule()}
10) Background structure and perspective

${buildIdentityLockChangeScopeInstruction(scope)}

If ANY check fails or is uncertain => MISMATCH.
Answer EXACTLY one word:
- MATCH
- MISMATCH`
}

function buildIdentityLockRefinementPrompt(
  allowHeadwearReplacement: boolean,
  scope?: IdentityLockChangeScope,
): string {
  return `IDENTITY LOCK REFINEMENT (STRICT)

INPUT A: Draft try-on result image (use this ONLY as the outfit / garment source)
INPUT B: Original target person image (ABSOLUTE identity, body geometry, pose, and background source)

TASK:
- Extract ONLY garment details from INPUT A: item type, color, pattern, logo, material, layering.
- Re-apply those garments onto INPUT B.
- Preserve INPUT B exactly for: face, hairline, ears, neck skin, arms, hands, body proportions, pose, camera framing, and background.
- Preserve INPUT B exactly for camera distance, crop tightness, headroom, footroom, and the amount of body visible.
- If INPUT B is full-body/head-to-toe, the output MUST remain full-body/head-to-toe. Do NOT zoom in or crop tighter.
- Preserve INPUT B exactly for age group and developmental stage. If INPUT B is a child, the output must remain the same child.

${buildIdentityLockChangeScopeInstruction(scope)}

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
- Use shoulder slope, clavicle width, arm-to-torso spacing, ribcage width, and drape tension from INPUT B when chest contour is obscured.

${buildEyeRefinementRule(allowHeadwearReplacement)}

${buildHeadwearRefinementRule(allowHeadwearReplacement)}

${buildHeadNeckShoulderRefinementRule()}

STRICT RULES:
- Never copy person identity from INPUT A.
- Never copy body geometry, pose, or background from INPUT A.
- If there is any head/neck seam mismatch, correct it to natural anatomy.
- Keep clothing details photorealistic and faithful to references.

OUTPUT: One corrected photorealistic image where person identity and body geometry are from INPUT B and outfit is preserved from INPUT A.`
}

export function buildIdentityVerificationContentParts(params: {
  originalPersonImageUrl: string
  candidateResultImageUrl: string
  allowHeadwearReplacement?: boolean
  requestedCategories?: string[]
}): OpenRouterContentPart[] {
  return [
    {
      type: 'text',
      text: buildIdentityLockVerifyPrompt(Boolean(params.allowHeadwearReplacement), {
        requestedCategories: params.requestedCategories,
      }),
    },
    { type: 'text', text: 'IMAGE A (original person):' },
    { type: 'image_url', image_url: { url: params.originalPersonImageUrl } },
    { type: 'text', text: 'IMAGE B (try-on result):' },
    { type: 'image_url', image_url: { url: params.candidateResultImageUrl } },
  ]
}

export function buildIdentityRefinementContentParts(params: {
  draftResultImageUrl: string
  originalPersonImageUrl: string
  clothingReferenceImageUrls: string[]
  clothingReferenceLabels?: string[]
  allowHeadwearReplacement?: boolean
  requestedCategories?: string[]
}): OpenRouterContentPart[] {
  const parts: OpenRouterContentPart[] = [
    {
      type: 'text',
      text: buildIdentityLockRefinementPrompt(Boolean(params.allowHeadwearReplacement), {
        requestedCategories: params.requestedCategories,
      }),
    },
    { type: 'text', text: '=== INPUT A: DRAFT TRY-ON RESULT (extract garments only) ===' },
    { type: 'image_url', image_url: { url: params.draftResultImageUrl } },
    { type: 'text', text: '=== INPUT B: ORIGINAL TARGET PERSON (identity and body geometry source) ===' },
    { type: 'image_url', image_url: { url: params.originalPersonImageUrl } },
  ]

  if (params.clothingReferenceImageUrls.length > 0) {
    parts.push({ type: 'text', text: '=== CLOTHING REFERENCES (preserve these garments accurately) ===' })
    params.clothingReferenceImageUrls.forEach((url, index) => {
      const label = params.clothingReferenceLabels?.[index] || `REFERENCE ITEM ${index + 1}`
      parts.push({ type: 'text', text: label })
      parts.push({ type: 'image_url', image_url: { url } })
    })
  }

  return parts
}

interface StructuredVerdict {
  verdict: 'MATCH' | 'MISMATCH' | 'UNCERTAIN'
  confidence: number
  reason: string
}

function extractJsonObject(rawContent: string): string | null {
  const match = rawContent.match(/\{[\s\S]*\}/)
  return match ? match[0] : null
}

function parseStructuredVerdict(rawContent: string): StructuredVerdict {
  const jsonText = extractJsonObject(rawContent)
  if (!jsonText) {
    // Fallback to old regex method
    const normalized = String(rawContent || '').trim().toUpperCase().replace(/[^A-Z]/g, '')
    if (normalized === 'MATCH') {
      return { verdict: 'MATCH', confidence: 0.5, reason: 'Parsed via legacy regex (no JSON)' }
    }
    if (normalized === 'MISMATCH') {
      return { verdict: 'MISMATCH', confidence: 0.5, reason: 'Parsed via legacy regex (no JSON)' }
    }
    return { verdict: 'UNCERTAIN', confidence: 0, reason: `Could not parse: ${rawContent.substring(0, 50)}` }
  }

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>
    const verdictRaw = String(parsed.verdict || '').toUpperCase()
    const verdict: StructuredVerdict['verdict'] =
      verdictRaw === 'MATCH' ? 'MATCH'
        : verdictRaw === 'MISMATCH' ? 'MISMATCH'
          : 'UNCERTAIN'
    const confidence = typeof parsed.confidence === 'number'
      ? Math.max(0, Math.min(1, parsed.confidence))
      : verdict === 'MATCH' ? 0.75 : verdict === 'MISMATCH' ? 0.75 : 0.3
    const reason = typeof parsed.reason === 'string' ? parsed.reason : ''

    return { verdict, confidence, reason }
  } catch {
    return {
      verdict: 'UNCERTAIN',
      confidence: 0,
      reason: `JSON parse failed for: ${jsonText.substring(0, 80)}`,
    }
  }
}

// Legacy function kept for backward compatibility
export function parseIdentityLockVerdict(rawVerdict: string): { match: boolean; verdict: string } {
  const structured = parseStructuredVerdict(rawVerdict)
  return {
    match: structured.verdict === 'MATCH',
    verdict: structured.verdict,
  }
}

// ─── Dynamic Face Similarity Threshold ───────────────────────────────────────
// Hairstyle-only changes should have higher threshold because only hair changes —
// face should be nearly identical. Hat/headwear replacement is slightly more lenient
// because the forehead region changes.
// Heavy occlusion (helmet + chin strap) → STRICTER threshold because the visible
// face area is small and must be preserved exactly.

export type OcclusionLevelParam = 'none' | 'light' | 'medium' | 'heavy'

function getFaceSimilarityThreshold(
  requestedCategories?: string[],
  occlusionLevel?: OcclusionLevelParam,
): number {
  let baseThreshold = 0.68

  const normalized = (requestedCategories || []).map(c => c.trim().toLowerCase())

  // Hairstyle-only: face must be nearly identical (only hair pixels change)
  const isHairstyleOnly = normalized.length === 1 && normalized[0] === 'hairstyle'
  if (isHairstyleOnly) {
    baseThreshold = 0.80
  } else if (normalized.includes('hairstyle')) {
    // Hairstyle + other items: still stricter than default
    baseThreshold = 0.75
  } else if (normalized.some(c => c === 'hat' || c === 'headwear')) {
    // Hat/headwear replacement: forehead region changes, slightly more lenient
    baseThreshold = 0.72
  }

  // Occlusion-aware adjustment:
  // When face is heavily occluded, the VISIBLE portion must be preserved even more strictly.
  // Raise threshold to catch subtle eye/face distortions caused by AI hallucinating under the hat.
  // EXCEPTION: when hairstyle is requested, hair changes near the headwear-face boundary
  // naturally lower face similarity — don't compound with occlusion bump.
  const hasHairstyleCategory = normalized.includes('hairstyle')
  if (!hasHairstyleCategory) {
    if (occlusionLevel === 'heavy') {
      baseThreshold = Math.max(baseThreshold, 0.82)
    } else if (occlusionLevel === 'medium') {
      baseThreshold = Math.max(baseThreshold, 0.76)
    }
  } else if (occlusionLevel === 'heavy' || occlusionLevel === 'medium') {
    // Hairstyle + occlusion: hair changes overlap with face boundary → lower threshold
    baseThreshold = Math.min(baseThreshold, 0.72)
  }

  return baseThreshold
}

/**
 * Phase 1-hardened identity verification.
 *
 * Strategy:
 *  1. Structured JSON vision check (Gemini Flash) — unambiguous parse, no regex
 *  2. If verdict is UNCLEAR or confidence < 0.75 → Face API tiebreaker (Face++ / Azure)
 *  3. Fail closed: any error defaults to NO_MATCH (refund) unless explicitly verified
 */
export async function verifyIdentityLock(
  apiKey: string,
  params: {
    originalPersonImageUrl: string
    candidateResultImageUrl: string
    allowHeadwearReplacement?: boolean
    requestedCategories?: string[]
    headwearContext?: string
    occlusionLevel?: OcclusionLevelParam
  }
): Promise<IdentityLockVerifyResult> {
  try {
    // Step 1 — Structured vision check
    const structuredParts: OpenRouterContentPart[] = [
      {
        type: 'text',
        text: buildStructuredIdentityVerifyPrompt(
          Boolean(params.allowHeadwearReplacement),
          { requestedCategories: params.requestedCategories },
          params.headwearContext,
        ),
      },
      { type: 'text', text: 'IMAGE A (original person):' },
      { type: 'image_url', image_url: { url: params.originalPersonImageUrl } },
      { type: 'text', text: 'IMAGE B (try-on result):' },
      { type: 'image_url', image_url: { url: params.candidateResultImageUrl } },
    ]

    const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://fitly.app',
        'X-Title': 'Fitly Identity Lock Guard',
      },
      body: JSON.stringify({
        model: OPENROUTER_VISION_VERIFIER_MODEL,
        messages: [{ role: 'user', content: structuredParts }],
      }),
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      console.error('[IdentityLockGuard] Verification HTTP error:', response.status, errorText)
      return {
        match: false,
        verdict: 'UNCERTAIN',
        confidence: 0,
        reason: `Vision API HTTP error ${response.status}`,
        source: 'error_assumed_match',
      }
    }

    const data = await response.json()
    const rawContent = String(data.choices?.[0]?.message?.content || '').trim()
    const structured = parseStructuredVerdict(rawContent)
    console.log(
      `[IdentityLockGuard] Structured verdict: ${structured.verdict} ` +
      `(confidence=${structured.confidence}) | reason: ${structured.reason} | raw: ${rawContent.substring(0, 100)}`
    )

    // Step 2 — High-confidence cases: resolve immediately
    if (structured.verdict === 'MATCH' && structured.confidence >= 0.85) {
      return {
        match: true,
        verdict: 'MATCH',
        confidence: structured.confidence,
        reason: structured.reason,
        source: 'vision',
      }
    }
    if (structured.verdict === 'MATCH' && structured.confidence >= 0.75) {
      return {
        match: true,
        verdict: 'MATCH',
        confidence: structured.confidence,
        reason: structured.reason || 'Vision verifier returned a sufficiently confident MATCH',
        source: 'vision',
      }
    }
    if (structured.verdict === 'MISMATCH' && structured.confidence >= 0.85) {
      return {
        match: false,
        verdict: 'MISMATCH',
        confidence: structured.confidence,
        reason: structured.reason,
        source: 'vision',
      }
    }

    // Step 3 — Ambiguous cases: use Face API as tiebreaker
    if (structured.confidence < 0.75 || structured.verdict === 'UNCERTAIN') {
      if (isFaceApiConfigured()) {
        // Dynamic threshold: hairstyle-only changes should have higher face similarity
        // because only hair changes — face should be nearly identical
        const faceThreshold = getFaceSimilarityThreshold(params.requestedCategories, params.occlusionLevel)
        console.log(`[IdentityLockGuard] Ambiguous verdict — calling Face API tiebreaker (threshold=${faceThreshold})`)
        const faceResult = await compareFaceEmbeddings(
          params.originalPersonImageUrl,
          params.candidateResultImageUrl,
        )
        console.log(
          `[IdentityLockGuard] Face API similarity=${faceResult.similarity.toFixed(3)} ` +
          `match=${faceResult.match} threshold=${faceThreshold} error=${faceResult.error ?? 'none'}`
        )

        if (faceResult.error) {
          console.warn('[IdentityLockGuard] Face API error, falling back to conservative decision:', faceResult.error)
        } else if (faceResult.similarity >= faceThreshold) {
          return {
            match: true,
            verdict: 'MATCH',
            confidence: faceResult.similarity,
            reason: `Face API confirmed match (similarity=${faceResult.similarity.toFixed(3)} >= threshold ${faceThreshold}) — vision was uncertain`,
            source: 'face_api',
          }
        } else {
          return {
            match: false,
            verdict: 'MISMATCH',
            confidence: faceResult.similarity,
            reason: `Face API similarity ${faceResult.similarity.toFixed(3)} below threshold ${faceThreshold} — vision was uncertain`,
            source: 'face_api',
          }
        }
      }
    }

    // Step 4 — Fallback: conservative — treat unclear as mismatch (refund)
    return {
      match: false,
      verdict: structured.verdict || 'UNCERTAIN',
      confidence: structured.confidence,
      reason: `No Face API configured; conservative fallback. Vision: ${structured.reason}`,
      source: 'error_assumed_match',
    }
  } catch (error) {
    console.error('[IdentityLockGuard] Verification error:', error)
    return {
      match: false,
      verdict: 'UNCERTAIN',
      confidence: 0,
      reason: `Unexpected error: ${error instanceof Error ? error.message : String(error)}`,
      source: 'error_assumed_match',
    }
  }
}

export async function refineIdentityLock(
  apiKey: string,
  params: {
    draftResultImageUrl: string
    originalPersonImageUrl: string
    clothingReferenceImageUrls: string[]
    clothingReferenceLabels?: string[]
    allowHeadwearReplacement?: boolean
    requestedCategories?: string[]
  }
): Promise<IdentityLockRefineResult> {
  try {
    const result = await callOpenRouterWithRetry(
      apiKey,
      buildIdentityRefinementContentParts(params),
      1,
    )

    return {
      imageUrl: result.imageUrl,
      model: result.model,
      success: true,
    }
  } catch (error) {
    console.error('[IdentityLockGuard] Refinement error:', error)
    return {
      imageUrl: null,
      model: null,
      success: false,
    }
  }
}
