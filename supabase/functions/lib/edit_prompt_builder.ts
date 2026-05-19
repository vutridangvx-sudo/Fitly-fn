/**
 * File: edit_prompt_builder.ts
 * Purpose: Build edit prompts for preset-based outfit editing (no user text input)
 * Layer: Application (Prompt Construction)
 * Domain: Edit Mode → AI prompt
 *
 * Data Contract:
 * - Input: presetText (string) — hardcoded preset from UI buttons (safe, not user-typed)
 * - Output: string — complete AI prompt
 *
 * Security: No sanitization needed — presets are hardcoded in HTML data-suggestion attributes
 * Reference: remix-of-style-try-on/edit-try-on-result
 */

import type { OcclusionInfo } from './prompt_engine/PersonDescriber.ts'

export type EditScope = 'auto' | 'general' | 'color' | 'accessory' | 'style' | 'scene' | 'hairstyle'
export type EditHeadwearMode = 'preserve_original' | 'remove_for_hairstyle'

const VALID_EDIT_SCOPES = new Set<EditScope>(['auto', 'general', 'color', 'accessory', 'style', 'scene', 'hairstyle'])
const SCENE_REQUEST_PATTERN = /\b(background|scene|setting|location|studio|office|street|coffee shop|cafe|sunset|minimalist)\b/i
const COLOR_REQUEST_PATTERN = /\bcolor\b|\bwhite\b|\bblack\b|\bblue\b|\bred\b|\bbeige\b|\bnavy\b|\bgreen\b/i
const ACCESSORY_REQUEST_PATTERN = /\b(sunglasses|watch|hat|handbag|belt|earrings)\b/i
const STYLE_REQUEST_PATTERN = /\b(tuck|roll up|unbutton|blazer|neater|fitted|casual)\b/i
const HAIRSTYLE_REQUEST_PATTERN = /\b(hair|hairstyle|haircut|kiểu tóc|tóc)\b/i

export function resolveEditScope(
    presetText: string,
    editScope: EditScope = 'auto'
): Exclude<EditScope, 'auto'> {
    const normalizedScope = typeof editScope === 'string' ? editScope.trim().toLowerCase() as EditScope : 'auto'
    if (VALID_EDIT_SCOPES.has(normalizedScope) && normalizedScope !== 'auto') {
        return normalizedScope
    }

    const normalizedRequest = typeof presetText === 'string' ? presetText.replace(/\s+/g, ' ').trim() : ''
    if (!normalizedRequest) return 'general'
    if (SCENE_REQUEST_PATTERN.test(normalizedRequest)) return 'scene'
    if (COLOR_REQUEST_PATTERN.test(normalizedRequest)) return 'color'
    if (ACCESSORY_REQUEST_PATTERN.test(normalizedRequest)) return 'accessory'
    if (HAIRSTYLE_REQUEST_PATTERN.test(normalizedRequest)) return 'hairstyle'
    if (STYLE_REQUEST_PATTERN.test(normalizedRequest)) return 'style'
    return 'general'
}

function buildBackgroundRule(scope: Exclude<EditScope, 'auto'>): string {
    if (scope === 'scene') {
        return `BACKGROUND CHANGE MODE:
- The request explicitly targets the background/environment, so you may replace only the scene behind the person.
- Keep the person's size in frame, floor contact, perspective, shadows, clothing, and body geometry unchanged.
- Do NOT change the person, pose, crop, or camera distance while replacing the environment.`
    }

    return `BACKGROUND ABSOLUTE LOCK:
- Keep the background/environment from IMAGE 1 EXACTLY the same: same walls, floor, objects, colors, depth, and composition.
- Do NOT move the person to a studio or new location.
- Do NOT blur, simplify, replace, or restyle the background.`
}

function buildScopeRules(
    scope: Exclude<EditScope, 'auto'>,
    headwearMode: EditHeadwearMode = 'preserve_original',
): string {
    switch (scope) {
        case 'color':
            return `ALLOWED CHANGE SCOPE:
- Change only the garment color requested by the user.
- Keep the same garment type, cut, fit, fabric texture, seams, pockets, logos, folds, and layering.
- Recolor the existing garment only.`
        case 'accessory':
            return `ALLOWED CHANGE SCOPE:
- Add, remove, or adjust only the requested accessory.
- Keep the existing outfit unchanged except for the minimal natural interaction needed to place the accessory.
- Do NOT redesign the clothing or body to fit the accessory.`
        case 'style':
            return `ALLOWED CHANGE SCOPE:
- Make only the requested styling tweak, such as tucking, rolling sleeves, opening a button, or making the outfit look neater.
- Keep the same clothing pieces, body silhouette, and garment proportions.
- Do NOT reinterpret the entire look or replace the outfit.`
        case 'scene':
            return `ALLOWED CHANGE SCOPE:
- Change only the environment behind the subject according to the request.
- Keep the person's face, hair, body, clothing, pose, and framing unchanged.
- The person must remain anchored naturally in the same position and scale.`
        case 'hairstyle': {
            const faceFreeze = `
FACE FREEZE PROTOCOL (hairstyle edit — CRITICAL):
- The face region (hairline → chin, ear to ear) is a FROZEN ZONE. Zero pixels may change.
- BEFORE generating: mentally screenshot the entire face from the input image.
- The ONLY pixels that may change are: hair above the hairline, hair around/behind the ears, and hair at the back of the head.
- Eye shape, eye size, iris color, eyelid crease, under-eye texture, nose, lips, jawline, skin tone, forehead skin = PIXEL-IDENTICAL to input.
- Skin tone on temples, forehead edges, and around ears must match the original exactly — do NOT let the new hair color bleed into skin.
- AFTER generating: compare your output face against the input face. If ANY facial feature differs (especially eyes) → REDO.`

            if (headwearMode === 'remove_for_hairstyle') {
                return `ALLOWED CHANGE SCOPE:
- Change ONLY the person's hairstyle.
- Explicit headwear removal mode is enabled: remove headwear only as needed to reveal the requested hairstyle.
- OBSERVE FIRST: identify what headwear the person is wearing and how much hair is visible. If the forehead is hidden, reconstruct it matching the face skin tone and proportions with the hairline aligned to the eyebrow position.
- Preserve face identity, skin tone, head shape, body shape, pose, crop, clothing, background, and camera perspective.
- The face from hairline-down MUST remain 100% identical to the original person.
${faceFreeze}`
            }

            return `ALLOWED CHANGE SCOPE:
- Change ONLY the person's hairstyle according to the hairstyle reference image provided.
- Match the exact hair color, cut, length, texture, volume, and styling from the reference.
- OBSERVE FIRST: identify any headwear and note which hair is visible (front, sides, back, or none).
- If headwear is present, preserve it exactly and change only visible uncovered hair.
- If headwear covers all hair, treat the hairstyle change as a no-op and keep hidden hair unchanged.
- Do NOT change clothing, accessories, face identity, skin tone, body shape, or pose.
- The face from hairline-down MUST remain 100% identical to the original person.
${faceFreeze}`
        }
        default:
            return `ALLOWED CHANGE SCOPE:
- Change only the specific detail requested by the user.
- Leave all unrelated clothing details, person identity, body geometry, and scene unchanged.`
    }
}

/**
 * Build the HEAVY OCCLUSION FACE PROTOCOL block.
 * Injected when PersonDescriber detects heavy facial occlusion (helmet, hard hat with chin strap).
 * Cost: $0 extra — same generation call, just additional prompt text.
 */
function buildHeavyOcclusionProtocol(occlusion?: OcclusionInfo): string {
    if (!occlusion || occlusion.level === 'none' || occlusion.level === 'light') {
        return ''
    }

    const isHeavy = occlusion.level === 'heavy' ||
        (occlusion.hasChinStrap && occlusion.faceVisibilityPercent < 65)

    if (!isHeavy && occlusion.level === 'medium') {
        // Medium occlusion — lighter protocol
        return `
MEDIUM OCCLUSION AWARENESS:
- The subject wears headwear that partially shadows the face area.
- Preserve ALL visible facial features with pixel-level accuracy.
- The shadow pattern on the face from the headwear brim is part of the scene — keep it.
- Do NOT alter eye shape or eye opening height due to the shadow.`
    }

    // Heavy occlusion — full protocol
    const occludedList = occlusion.occludedRegions.length > 0
        ? occlusion.occludedRegions.join(', ')
        : 'forehead, temples'

    return `
═══════════════════════════════════════════
HEAVY OCCLUSION FACE PROTOCOL (CRITICAL):
═══════════════════════════════════════════
The subject wears a ${occlusion.headwearType || 'helmet/hard hat'} that significantly occludes the face.
${occlusion.hasChinStrap ? 'A chin strap is present, partially covering the jaw/chin area.' : ''}
Occluded regions: ${occludedList}
Estimated face visibility: ${occlusion.faceVisibilityPercent}%

ABSOLUTE RULES:
1. The VISIBLE face area (eyes, nose, cheeks, mouth) is PIXEL-LOCKED — zero changes allowed.
2. Do NOT attempt to reveal, reconstruct, or imagine hidden face areas under the headwear.
3. Eye shape, eye opening height, pupil position, iris color = EXACTLY as visible in input.
4. The shadow cast by the hat brim onto the face is PART OF THE SCENE — preserve it exactly.
5. Jaw/chin contour visible below any strap = maintain exactly as-is.
6. HEAD SIZE: actual head WITHOUT helmet ≈ 80-85% of helmet volume. Do NOT make head too large or too small.
7. Do NOT enlarge or shrink the head relative to the body when removing/changing headwear.
8. Forehead reconstruction (if removing hat): match skin tone from visible cheeks/nose bridge, maintain natural hairline position aligned with eyebrow height.
9. NEVER let the AI "improve" or "beautify" the face — preserve exactly including any imperfections.
10. If the chin strap is being removed: jaw shape underneath = continue the visible jawline contour naturally.
═══════════════════════════════════════════`
}

function buildSharedEditRules(
    scope: Exclude<EditScope, 'auto'>,
    identitySourceLabel: string,
    headwearMode: EditHeadwearMode = 'preserve_original',
    occlusion?: OcclusionInfo,
): string {
    // [Domain:Hairstyle] STEP 2 — when scope is 'hairstyle', drop "hairstyle" from identity lock
    const identityHairLock = scope === 'hairstyle'
        ? 'hairline'   // preserve hairline but NOT hairstyle itself — it is being changed
        : 'hairline, hairstyle'

    const occlusionBlock = buildHeavyOcclusionProtocol(occlusion)

    return `GLOBAL RULES:
- Treat this as a local correction to IMAGE 1. Do NOT regenerate a new person or a new composition from scratch.
- The output person MUST be recognizable as the SAME individual from ${identitySourceLabel}.
- Preserve exact face identity: eye shape, eyebrows, nose bridge width, lips, jawline, ears, skin tone, ${identityHairLock}, and expression.
- Preserve exact body geometry from IMAGE 1: HEAD-TO-BODY ratio, shoulder width, chest / bust / pectoral size, ribcage width, waist curve, arm length, leg length, hand size, and overall silhouette.
- Do NOT slim, widen, stretch, enlarge the head, shorten the torso, lengthen limbs, or make the person more athletic, toned, muscular, or fashion-model-like.
- Preserve the exact pose, stance, camera angle, crop, distance, perspective, and lighting from IMAGE 1.
- If the person wears a hardhat, helmet, glasses, or safety gear, preserve it exactly unless the request explicitly changes that item.
${occlusionBlock}
${buildBackgroundRule(scope)}

${buildScopeRules(scope, headwearMode)}

OUTPUT:
- Return one photorealistic corrected image.
- If any instruction conflicts, preserve the original identity, body geometry, and framing first.`
}

// =============================================
// STANDARD EDIT PROMPT (1 image — result only)
// =============================================

export function buildIsolatedEditPrompt(
    presetText: string,
    editScope: EditScope = 'auto',
    headwearMode: EditHeadwearMode = 'preserve_original',
    occlusion?: OcclusionInfo,
): string {
    const scope = resolveEditScope(presetText, editScope)
    return `IMAGE EDITING TASK - LOCAL CORRECTION ONLY

You will receive ONE image:
- IMAGE 1: the current try-on result that needs a minimal edit

EDIT REQUEST: "${presetText}"

${buildSharedEditRules(scope, 'IMAGE 1', headwearMode, occlusion)}`
}

// =============================================
// EDIT PROMPT WITH FACE REFERENCE (2 images)
// =============================================

/**
 * Build an edit prompt that uses a REFERENCE image for face identity preservation.
 * IMAGE 1 = current outfit to edit, IMAGE 2 = original person's photo (identity reference).
 */
export function buildIsolatedEditPromptWithReference(
    presetText: string,
    editScope: EditScope = 'auto',
    headwearMode: EditHeadwearMode = 'preserve_original',
    occlusion?: OcclusionInfo,
): string {
    const scope = resolveEditScope(presetText, editScope)
    return `IMAGE EDITING TASK - LOCAL CORRECTION ONLY

You will receive TWO images:
- IMAGE 1: the current try-on result. This is the authoritative source for body size, pose, framing, clothing placement, lighting, and background structure.
- IMAGE 2: the original person's unedited photo. This is the authoritative source for face identity and hair details.
${occlusion && (occlusion.level === 'heavy' || occlusion.level === 'medium') ? `
IDENTITY REFERENCE NOTE (occluded face):
- IMAGE 2 shows the person with ${occlusion.headwearType || 'headwear'} partially covering their face.
- Despite the occlusion, use the VISIBLE portions of the face as absolute ground truth.
- The visible eye region is your PRIMARY identity anchor — match exact eye shape, skin tone, nose bridge width, lip shape.
- Do NOT infer or imagine what hidden parts look like differently from what is visible.` : ''}

EDIT REQUEST: "${presetText}"

${buildSharedEditRules(scope, 'IMAGE 2', headwearMode, occlusion)}`
}
