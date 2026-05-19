/**
 * File: legacy_prompt_builder.ts
 * Purpose: Reference-repo prompt builders for extension try-on flows.
 * Layer: Application (Prompt Generation)
 *
 * This file intentionally mirrors the prompt structure used in
 * dangvu008/remix-of-style-try-on:
 * - copy outfit => sandwich flow (target -> reference -> target)
 * - choose items => interleaved item labels + images
 */

export type TryOnMode = 'copy_outfit' | 'style_items'
export type HeadwearMode = 'preserve_original' | 'replace_reference' | 'remove_for_hairstyle'

export interface ClothingItem {
  category: string
  name?: string
  image?: string
  image_type?: string
  color?: string
  material?: string
  pattern?: string
  fit_intent?: 'fitted' | 'regular' | 'relaxed' | 'oversized'
  silhouette_notes?: string
  is_primary?: boolean
  sub_category?: string
  transfer_mode?: 'full_outfit' | 'single_item' | 'overlay'
  headwear_mode?: HeadwearMode
  hairstyle_mode?: 'auto'
}

export interface PromptBuilderInput {
  systemPrompt: string
  quality: string
  clothingItems: ClothingItem[]
}

export interface OpenRouterContentPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string }
}

const CATEGORY_PRIORITY: Record<string, number> = {
  dress: 0,
  top: 1,
  bottom: 2,
  outerwear: 3,
  shoes: 4,
  accessories: 5,
  accessory: 5,
  // hairstyle is processed last — it is a style reference overlay, not a garment
  hairstyle: 9,
}

function withQualitySuffix(quality: string): string {
  return quality === 'hd'
    ? 'Ultra HD photorealistic quality. Maximum fabric detail, zero AI artifacts.'
    : 'Photorealistic quality, clean edges, natural appearance.'
}

function shouldReplaceExistingHeadwear(items: ClothingItem[] | ClothingItem | undefined): boolean {
  if (!items) {
    return false
  }

  const normalizedItems = Array.isArray(items) ? items : [items]
  return normalizedItems.some(item => item?.headwear_mode === 'replace_reference')
}

function shouldRemoveHeadwearForHairstyle(items: ClothingItem[] | ClothingItem | undefined): boolean {
  if (!items) {
    return false
  }

  const normalizedItems = Array.isArray(items) ? items : [items]
  return normalizedItems.some(item =>
    isAutoHairstyleItem(item) && item?.headwear_mode === 'remove_for_hairstyle'
  )
}

function buildHeadwearIdentityRule(
  allowHeadwearReplacement: boolean,
  subjectLabel: string,
  allowHeadwearRemovalForHairstyle = false,
): string {
  if (allowHeadwearRemovalForHairstyle) {
    return `- HEADWEAR REMOVAL FOR HAIRSTYLE MODE: the user explicitly allowed removing hair-covering headwear only so a hairstyle can be generated. First observe what headwear the ${subjectLabel} is wearing and how much hair is visible. Preserve the ${subjectLabel}'s face below the hairline, head shape, body geometry, pose, crop, clothing, and background exactly`
  }

  if (!allowHeadwearReplacement) {
    return `- If the ${subjectLabel} wears a hardhat, helmet, glasses, or safety gear, preserve it exactly. This also applies to hats, caps, hoods, headscarves, and any hair-covering headwear; do NOT remove it, lift it, reveal hidden hair, or invent a visible hairstyle underneath unless explicit headwear replacement mode is enabled`
  }

  return `- HEADWEAR REPLACEMENT MODE: if the reference outfit clearly includes headwear (ghutra, keffiyeh, shemagh, turban, hood, headscarf, hat, cap, or similar), replace the ${subjectLabel}'s existing hardhat/helmet/hat with that reference headwear while keeping the face below the eyebrows identical`
}

function buildHeadwearReplacementBlock(
  allowHeadwearReplacement: boolean,
  subjectLabel: string,
): string {
  if (!allowHeadwearReplacement) {
    return ''
  }

  return `
HEADWEAR REPLACEMENT (EXPLICIT USER CHOICE):
   - Treat the reference headwear as a required part of the requested outfit, not as an optional accessory.
   - Remove any existing headwear from the ${subjectLabel} when applying the outfit.
   - Transfer ONLY the reference headwear design, wrap, drape, and silhouette. Never copy the reference model's face, hairline, or head shape.
   - The face region from eyebrows to chin MUST remain identical to the ${subjectLabel}.
   - The replacement headwear must sit naturally on top of the head and must NOT change eye shape, eyebrow position, nose, jawline, ethnicity, or head-to-body ratio.
   - If the reference image does NOT clearly include headwear, keep the ${subjectLabel}'s original headwear instead of inventing one.

${buildHeadwearRemovalGuidance()}`.trimEnd()
}

function buildEyeAnchoringBlock(
  subjectLabel: string,
  allowHeadwearReplacement: boolean,
  allowHeadwearRemovalForHairstyle = false,
): string {
  const normalizedSubject = normalizeMetadataText(subjectLabel) || 'original person'
  const headwearConstraint = allowHeadwearRemovalForHairstyle
    ? '- If headwear is removed for hairstyle generation, the newly exposed forehead/hairline must align with the original head shape and must NEVER reshape any feature below the eyebrows.'
    : allowHeadwearReplacement
    ? `- If replacement headwear is requested, its lower edge must stay above the eyebrows and must NEVER reshape any feature below the eyebrows.`
    : `- If the ${normalizedSubject} wears headwear, glasses, or safety gear, those items must sit naturally above/around the face and must NEVER reshape any feature below the eyebrows.`

  return `
EYE / FACE ANCHORING (MOST CRITICAL):
   - Freeze the entire region from eyebrows to cheekbones as an identity-locked zone copied from the ${normalizedSubject}
   - Preserve EXACT eye shape, eyelid crease depth, iris color, pupil size, inter-pupil distance, eyebrow position, eyebrow-to-eye spacing, and under-eye texture from the ${normalizedSubject}
   - Do NOT enlarge, shrink, round, narrow, sharpen, beautify, or smooth the eyes or under-eye area
   ${headwearConstraint}
   - If the eye region does not match the ${normalizedSubject} exactly, redo the image before final output`.trimEnd()
}

function buildHeadNeckShoulderSeamLock(subjectLabel: string): string {
  const normalizedSubject = normalizeMetadataText(subjectLabel) || 'original person'

  return `
HEAD / NECK / SHOULDER SEAM LOCK:
   - Do NOT generate a new torso and paste the original head onto it
   - Keep the ${normalizedSubject}'s exact head tilt, chin position, neck length, neck thickness, shoulder slope, and shoulder width
   - The chin-to-neck-to-collar alignment must remain anatomically continuous with no cut line, floating head, stretched neck, or shifted shoulder base
   - The shirt collar must wrap around the original neck naturally, following the same camera perspective and lighting as the ${normalizedSubject}
   - When replacing a top with a different neckline, reconstruct only the garment edge and exposed skin; do NOT move the head, jaw, throat, collarbones, shoulders, or upper chest anchor points`.trimEnd()
}

function normalizeLabel(item: ClothingItem): string {
  return item.name || item.sub_category || item.category || 'Item'
}

function isAutoHairstyleItem(item: ClothingItem): boolean {
  return (item.category || '').toLowerCase() === 'hairstyle' && item.hairstyle_mode === 'auto'
}

function resolveAccessorySubCategory(item: ClothingItem): string | null {
  const explicit = normalizeMetadataText(item.sub_category)?.toLowerCase()
  if (explicit) {
    return explicit
  }

  const fingerprint = normalizeLabel(item).toLowerCase()

  if (/glasses|sunglass|eyewear|goggle|kinh/.test(fingerprint)) return 'eyewear'
  if (/watch|dong ho/.test(fingerprint)) return 'watch'
  if (/hat|cap|beanie|bucket|mu/.test(fingerprint)) return 'hat'
  if (/bag|handbag|purse|tote|crossbody|backpack|clutch|tui/.test(fingerprint)) return 'bag'
  if (/belt|that lung/.test(fingerprint)) return 'belt'
  if (/scarf|shawl|khan/.test(fingerprint)) return 'scarf'
  if (/jewelry|jewellery|necklace|bracelet|earring|ring|brooch|chain|vong|nhan|bong tai|day chuyen/.test(fingerprint)) return 'jewelry'

  return null
}

function placementHint(item: ClothingItem): string {
  const itemType = normalizeLabel(item).toLowerCase()
  const category = (item.category || '').toLowerCase()
  const accessorySubCategory = resolveAccessorySubCategory(item)

  if (/giay|shoe|sneaker|boot|heel|sandal/i.test(itemType) || category === 'shoes') {
    return 'MUST BE WORN ON THE FEET - not beside or floating'
  }
  if (/ao|shirt|top|jacket|blouse|sweater|hoodie|tee|polo/i.test(itemType) || category === 'top') {
    return 'replace current top clothing; NEVER paste it over an existing dress bodice, neckline, straps, or sleeves'
  }
  if (/quan|pant|short|jean|skirt|trouser/i.test(itemType) || category === 'bottom') {
    return 'replace current bottom clothing; NEVER leave the old dress skirt, pant legs, or lower one-piece shell showing through'
  }
  if (/vay|dress|gown|jumpsuit/i.test(itemType) || category === 'dress') {
    return 'replace both current top and bottom clothing as one continuous garment with zero old layers visible'
  }
  if (/coat|outerwear|cardigan|blazer/i.test(itemType) || category === 'outerwear') {
    return 'wear as the outer layer over the applied outfit'
  }
  if (/hat|bag|belt|watch|scarf|jewelry|accessor/i.test(itemType) || category === 'accessories' || category === 'accessory') {
    switch (accessorySubCategory) {
      case 'eyewear':
        return 'wear on the face with the bridge centered on the nose and temples aligned to the ears'
      case 'watch':
        return 'wear on the wrist with realistic scale and natural sleeve interaction'
      case 'hat':
        return 'wear on top of the head matching head tilt and hairline'
      case 'bag':
        return 'wear as a carried bag in the correct position: shoulder, crossbody, hand, or back depending on the design'
      case 'belt':
        return 'wear at the natural waistline threaded through the waistband if loops are visible'
      case 'scarf':
        return 'drape naturally around the neck or shoulders with gravity-correct folds'
      case 'jewelry':
        return 'place precisely on the correct body part such as neck, ear, finger, or wrist with small-scale realism'
      default:
        return 'wear properly as an accessory in the correct body position'
    }
  }
  if (category === 'hairstyle') {
    if (item.headwear_mode === 'remove_for_hairstyle') {
      return (
        'HAIRSTYLE / HEADWEAR REFERENCE — Apply ONLY the hair color, cut, length, texture, volume, styling, or headwear shown in this reference image. ' +
        'The user explicitly allowed removing hair-covering headwear for this hairstyle request. ' +
        'Do NOT copy the reference model\'s face, skin tone, facial features, head shape, or body. ' +
        'Change only the hair/headwear region; keep face identity, body geometry, pose, crop, and background unchanged.'
      )
    }

    // [Domain:Hairstyle] STEP 1 — style reference: apply hair only, all other identity features locked
    return (
      'HAIRSTYLE / HEADWEAR REFERENCE — First identify whether this reference image shows a hairstyle, a hat/cap/headwear, or both. Apply ONLY that head-region styling from the reference image. ' +
      'If the reference shows a hat, cap, helmet, beanie, hood, or other headwear, place it naturally on the original person\'s head and preserve face identity below the eyebrows. ' +
      'If the reference shows only hair, apply only the hair color, cut, length, texture, volume, and styling. Do NOT invent headwear that is not present in the reference. ' +
      'Do NOT copy the reference model\'s face, skin tone, facial features, head shape, or body. ' +
      'Change ONLY the hair/headwear region. All face identity features (eyes, nose, lips, jawline, skin tone) MUST remain 100% identical to the original person. ' +
      'If the original person wears headwear and the reference is hair-only, preserve the original headwear exactly and change only visible uncovered hair. ' +
      'Match natural gravity and head tilt from the original photo.'
    )
  }
  return 'wear on body'
}

function normalizeMetadataText(value?: string): string | null {
  if (typeof value !== 'string') {
    return null
  }

  const normalized = value.replace(/\s+/g, ' ').trim()
  return normalized.length > 0 ? normalized : null
}

function normalizeFitIntent(value?: ClothingItem['fit_intent'] | string): ClothingItem['fit_intent'] | null {
  const normalized = normalizeMetadataText(value)?.toLowerCase()
  if (!normalized) {
    return null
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

  return null
}

function buildHeadwearRemovalGuidance(): string {
  return `HEADWEAR REMOVAL — STEP-BY-STEP (observe the original image carefully):
   1. IDENTIFY: Look at the person's head. What type of headwear are they wearing (hat, cap, helmet, hood, headscarf, beanie, turban, etc.)? How much of the head does it cover?
   2. OBSERVE HAIR: Is any natural hair visible around/below the headwear? Note the visible hair color, texture, and length.
   3. REMOVE: Erase the headwear completely. Do NOT leave any trace of it.
   4. RECONSTRUCT SCALP: If the forehead was hidden, reconstruct it matching the face's skin tone, texture, and proportions. The hairline must align naturally with the eyebrow position.
   5. RECONSTRUCT HAIR: If hair was partially visible, extend that hair's color and texture naturally to cover the revealed scalp. If no hair was visible, generate a natural head of hair based on the person's age, face shape, and visible characteristics.
   6. VERIFY HEAD SHAPE: The head must remain proportional to the body — do NOT make the head smaller or larger after headwear removal.
   7. FACE LOCK: The face below the eyebrows must remain pixel-identical to the original.`
}

function buildHairstyleContextGuidance(
  headwearMode: HeadwearMode | undefined,
): string {
  if (headwearMode === 'remove_for_hairstyle') {
    return `HAIRSTYLE + HEADWEAR REMOVAL — STEP-BY-STEP:
   1. OBSERVE: First, examine the person's head region. Identify any headwear (hat, cap, helmet, hood, etc.) and note how much natural hair is visible.
   2. REMOVE HEADWEAR: Erase the headwear. Reconstruct the forehead and scalp naturally, matching the face's skin tone and proportions.
   3. GENERATE HAIRSTYLE: Choose a flattering hairstyle that matches the outfit, face shape, age, and gender presentation. If some hair was visible before removal, use its color and texture as a starting point. If no hair was visible, infer appropriate hair from the person's features.
   4. VERIFY: The face below the eyebrows must remain identical. The head shape and proportions must be natural.`
  }

  return `HAIRSTYLE WITH HEADWEAR — STEP-BY-STEP:
   1. OBSERVE: First, examine the person's head region. Identify any headwear and note exactly which hair is visible (front bangs, sides, back, or none).
   2. PRESERVE HEADWEAR: Keep any headwear exactly in place — do NOT remove, lift, shift, or alter it.
   3. SCOPE: Style changes apply ONLY to visible uncovered hair. If headwear covers all hair, treat the hairstyle change as a no-op.
   4. STYLE: Change only the visible hair's cut, length, texture, volume, color, parting, and styling.
   5. VERIFY: Headwear position and face identity must be unchanged.`
}

function buildMetadataInstruction(item: ClothingItem): string {
  if (isAutoHairstyleItem(item)) {
    if (item.headwear_mode === 'remove_for_hairstyle') {
      return 'AUTO HAIRSTYLE STYLING — choose a flattering hairstyle for this person. The user explicitly chose to remove hair-covering headwear for hairstyle generation. Preserve the face, head shape, body, pose, crop, and background exactly. Do not use a reference image.'
    }

    return 'AUTO HAIRSTYLE STYLING — choose a flattering hairstyle for this person. Preserve any hat, cap, hood, headscarf, helmet, or other hair-covering headwear exactly; change only visible uncovered hair. If headwear covers all hair, keep the headwear and hidden hair unchanged. Do not use a reference image.'
  }

  const metadataDetails = [
    normalizeMetadataText(item.color) ? `Dominant color: ${normalizeMetadataText(item.color)}.` : null,
    normalizeMetadataText(item.material) ? `Material: ${normalizeMetadataText(item.material)}.` : null,
    normalizeMetadataText(item.pattern) ? `Pattern: ${normalizeMetadataText(item.pattern)}.` : null,
    normalizeFitIntent(item.fit_intent) ? `Fit intention: ${normalizeFitIntent(item.fit_intent)}.` : null,
    normalizeMetadataText(item.silhouette_notes) ? `Silhouette notes: ${normalizeMetadataText(item.silhouette_notes)}.` : null,
  ].filter(Boolean)

  const baseInstruction = 'Use EXACT color/material/pattern/fit from this image.'
  return metadataDetails.length > 0
    ? `${baseInstruction} ${metadataDetails.join(' ')}`
    : baseInstruction
}

function buildClothingDetailBlock(items: ClothingItem[]): string {
  const lines = items.map((item, index) => {
    if (isAutoHairstyleItem(item)) {
      const headwearInstruction = item.headwear_mode === 'remove_for_hairstyle'
        ? 'explicitly remove helmet/hat/headwear only to create the hairstyle'
        : 'preserve helmet/hat/headwear; style only visible uncovered hair'
      return `${index + 1}. ${normalizeLabel(item)} [AUTO HAIRSTYLE STYLING: choose a flattering hairstyle; ${headwearInstruction}]`
    }

    const metadata = [
      normalizeMetadataText(item.color) ? `color=${normalizeMetadataText(item.color)}` : null,
      normalizeMetadataText(item.material) ? `material=${normalizeMetadataText(item.material)}` : null,
      normalizeMetadataText(item.pattern) ? `pattern=${normalizeMetadataText(item.pattern)}` : null,
      normalizeFitIntent(item.fit_intent) ? `fit=${normalizeFitIntent(item.fit_intent)}` : null,
      normalizeMetadataText(item.silhouette_notes) ? `notes=${normalizeMetadataText(item.silhouette_notes)}` : null,
    ].filter(Boolean)

    return `${index + 1}. ${normalizeLabel(item)}${metadata.length > 0 ? ` [${metadata.join(', ')}]` : ''}`
  })

  return lines.join('\n')
}

function buildAutoHairstyleRules(items: ClothingItem[]): string {
  if (!items.some(isAutoHairstyleItem)) {
    return ''
  }

  const removeHeadwearForHairstyle = shouldRemoveHeadwearForHairstyle(items)
  const hairstyleItem = items.find(isAutoHairstyleItem)
  const hairstyleContext = `\n\n${buildHairstyleContextGuidance(hairstyleItem?.headwear_mode)}`

  if (removeHeadwearForHairstyle) {
    return `
AUTO HAIRSTYLE STYLING:
   - The user selected "AI tự tạo kiểu tóc"; there is NO hairstyle reference image.
   - HEADWEAR REMOVAL FOR HAIRSTYLE (EXPLICIT USER CHOICE): remove existing headwear only as needed to reveal the generated hairstyle.
   - Choose a flattering hairstyle that matches the outfit, face shape, age, gender presentation, and photo context.
   - Keep the person's face, skin tone, body, pose, crop, and background unchanged.
   - Preserve the exact head shape, forehead proportions, hairline position, head-to-body ratio, neck, shoulders, and torso geometry.
   - Change only hair: cut, length, texture, volume, color, parting, and styling may change.
   - Do NOT alter eyes, eyebrows, nose, lips, jawline, ears, neck, body proportions, clothing fit, camera framing, or background.
   - The result should look like the same person professionally styled for this outfit.

${buildHeadwearRemovalGuidance()}${hairstyleContext}`.trimEnd()
  }

  return `
AUTO HAIRSTYLE STYLING:
   - The user selected "AI tự tạo kiểu tóc"; there is NO hairstyle reference image.
   - Choose a flattering hairstyle that matches the outfit, face shape, age, gender presentation, and photo context.
   - HEADWEAR HANDLING: preserve any headwear exactly. Change visible uncovered hair only. If headwear covers all hair, keep the headwear and hidden hair unchanged.
   - Keep the person's face, skin tone, body, pose, and visible hairline unchanged.
   - Change only visible uncovered hair: cut, length, texture, volume, color, parting, and styling may change.
   - Do NOT alter eyes, eyebrows, nose, lips, jawline, ears, neck, body proportions, clothing fit, camera framing, or background.
   - The result should look like the same person professionally styled for this outfit.${hairstyleContext}`.trimEnd()
}

function buildOutfitReferenceNotes(item?: ClothingItem): string {
  if (!item) {
    return ''
  }

  const details = [
    normalizeFitIntent(item.fit_intent)
      ? `Outfit reference contains a ${normalizeFitIntent(item.fit_intent)} silhouette.`
      : null,
    normalizeMetadataText(item.color) ? `Reference color anchor: ${normalizeMetadataText(item.color)}.` : null,
    normalizeMetadataText(item.material) ? `Reference material anchor: ${normalizeMetadataText(item.material)}.` : null,
    normalizeMetadataText(item.pattern) ? `Reference pattern anchor: ${normalizeMetadataText(item.pattern)}.` : null,
    normalizeMetadataText(item.silhouette_notes)
      ? `Reference silhouette notes: ${normalizeMetadataText(item.silhouette_notes)}.`
      : null,
    'Ignore model torso. Copy only garment cut, color, fabric, and layering.',
  ].filter(Boolean)

  return details.length > 0
    ? `\nOUTFIT REFERENCE NOTES:\n- ${details.join('\n- ')}`
    : ''
}

function buildOnePieceConversionRules(items: ClothingItem[]): string {
  const normalizedCategories = new Set(
    items
      .map(item => normalizeMetadataText(item.category)?.toLowerCase())
      .filter(Boolean) as string[],
  )

  const hasTop = normalizedCategories.has('top')
  const hasBottom = normalizedCategories.has('bottom')
  const hasDress = normalizedCategories.has('dress')
  const hasOuterwear = normalizedCategories.has('outerwear')
  const rules: string[] = []

  if (hasTop && !hasBottom && !hasDress && !hasOuterwear) {
    rules.push(`ONE-PIECE CONVERSION RULE (TOP ONLY):
   - If the original person is wearing a dress, jumpsuit, romper, bodysuit, or any one-piece garment, you MUST split that old one-piece at the natural waist BEFORE applying the new top.
   - Completely remove the old upper section: neckline, straps, sleeves, chest panels, wrap front, bodice seams, and shoulder coverage.
   - Keep or reconstruct only a believable LOWER garment from the old lower half so the final result reads as "new top + separate skirt/pants", never as "new top pasted onto a dress".
   - The waist transition must look natural and intentional, with correct occlusion and clean fabric boundaries.`)
  }

  if (hasBottom && !hasTop && !hasDress) {
    rules.push(`ONE-PIECE CONVERSION RULE (BOTTOM ONLY):
   - If the original person is wearing a dress, jumpsuit, romper, bodysuit, or any one-piece garment, you MUST split that old one-piece at the natural waist BEFORE applying the new bottom.
   - Completely remove the old lower section: skirt body, pant legs, shorts portion, hemline, and any lower one-piece panels.
   - Keep or reconstruct only a believable UPPER garment from the old upper half so the final result reads as "separate top + new bottom", never as a dress with pasted pants/skirt.
   - The waistband area must look structurally real, with clean separation between top and bottom.`)
  }

  if (hasTop || hasBottom || hasDress) {
    rules.push(`NO DOUBLE-LAYER / NO GHOST GARMENT RULE:
   - After replacement, there must be ZERO leftover traces of the old garment in the replaced area.
   - Forbidden artifacts: old straps under the new neckline, old sleeves under short sleeves, old wrap seams across the chest, old dress bodice under a new top, old pant legs under a skirt, or any half-visible shell of the previous outfit.
   - If any old-garment trace remains visible, the edit is wrong and must be redone.`)
  }

  return rules.length > 0 ? `\n${rules.join('\n\n')}` : ''
}

function buildFramingLockRules(targetLabel: string, indent = '- '): string {
  const normalizedTarget = normalizeMetadataText(targetLabel) || 'original photo'
  const targetPhotoLabel = /photo$/i.test(normalizedTarget)
    ? normalizedTarget
    : `${normalizedTarget} photo`

  return [
    `${indent}CANVAS SIZE LOCK: output image width, height, and aspect ratio MUST match the ${targetPhotoLabel} exactly`,
    `${indent}Do NOT change the output canvas to square, 3:4, 4:5, 9:16, landscape, or any provider-default size`,
    `${indent}Keep the EXACT same camera angle, camera distance, framing, crop, and perspective as the ${targetPhotoLabel}`,
    `${indent}Do NOT zoom in, zoom out, auto-crop, recrop, or reframe the person`,
    `${indent}Preserve the same visible body coverage and composition in frame`,
    `${indent}If the ${targetPhotoLabel} is full-body or head-to-toe, the output MUST remain full-body/head-to-toe with head, legs, and feet visible`,
    `${indent}Preserve headroom, footroom, margins, and body placement in the frame`,
    `${indent}Preserve the same head-to-foot height in frame and the same vertical landmark positions: top of head/helmet, chin, shoulders, elbows, waist, knees, ankles, and shoe soles`,
    `${indent}Do NOT stretch, shrink, elongate, compress, or cartoon-proportion the person while fitting clothing`,
    `${indent}Do NOT turn a full-body shot into a waist-up, chest-up, or knee-up shot`,
  ].join('\n')
}

/**
 * isHairstyleItem — Returns true if any item in the list is a hairstyle reference.
 * Used by process-tryon to conditionally relax the identity lock on hair.
 */
export function isHairstyleItem(item: ClothingItem): boolean {
  return (item.category || '').toLowerCase() === 'hairstyle'
}

export function hasHairstyleItem(items: ClothingItem[]): boolean {
  return items.some(isHairstyleItem)
}

export function sortClothingItemsForStyling(items: ClothingItem[]): ClothingItem[] {
  return [...items]
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const priorityA = CATEGORY_PRIORITY[a.item.category] ?? 99
      const priorityB = CATEGORY_PRIORITY[b.item.category] ?? 99
      return priorityA === priorityB ? a.index - b.index : priorityA - priorityB
    })
    .map(entry => entry.item)
}

export function resolveTryOnMode(
  requestedMode: string | undefined,
  clothingItems: ClothingItem[]
): TryOnMode {
  if (requestedMode === 'style_items') {
    return 'style_items'
  }

  if (clothingItems.length > 1) {
    return 'style_items'
  }

  const hasExplicitFullOutfit = clothingItems.some(item => item.transfer_mode === 'full_outfit')

  if (requestedMode === 'copy_outfit') {
    return 'copy_outfit'
  }

  if (hasExplicitFullOutfit) {
    return 'copy_outfit'
  }

  // Default single-garment flows stay in style mode so on-model references do
  // not accidentally copy pants, shoes, or carried props from the catalog shot.
  return 'style_items'
}

export function pickPrimaryReferenceItem(items: ClothingItem[]): ClothingItem {
  return items.find(item => item.is_primary) || items[0]
}

export function buildDirectOutfitTransferPrompt(
  quality: string,
  systemPrompt: string,
  referenceItem?: ClothingItem,
): string {
  const allowHeadwearReplacement = shouldReplaceExistingHeadwear(referenceItem)
  const prompt = `OUTFIT TRANSFER - TWO-PHASE PROCESS

=== PHASE 1: STUDY AND MEMORIZE THE TARGET PERSON (HIGHEST PRIORITY) ===
Look at the TARGET PERSON photo below FIRST. Memorize EVERYTHING about them:
- Their EXACT face: every facial feature, expression, skin texture, skin tone
- Their EXACT age group and developmental stage: child must stay child, teen must stay teen, adult must stay adult
- Their EXACT body shape: height, weight, muscle tone, body fat, proportions. Do NOT idealize or change ANY body dimension
- Their EXACT torso silhouette: chest/bust/pectoral size, projection, contour, spacing, ribcage width, waist curve, hip width
- Their EXACT pose: standing angle, leg position, arm position, shoulder tilt, head tilt, spine curvature
- Their EXACT background, lighting, and environment
- Their EXACT hair: color, length, style, texture
- Their EXACT camera distance, crop, headroom, footroom, and full-body composition
- Preserve natural, non-idealized anatomy exactly as in the target person: flat chest, soft chest, asymmetric chest, narrow ribcage, fuller chest, or any other real torso trait
- Do NOT standardize, athleticize, slim, tone, square, broaden, beautify, or fashion-model-ify the torso
- Do NOT age-up, age-down, mature, infantilize, or turn the target into a generic fashion model
${buildFramingLockRules('TARGET PERSON')}

You MUST reproduce this person EXACTLY as they are. They are NOT changing their pose, body, or face. They are ONLY changing clothes.

=== PHASE 2: EXTRACT CLOTHING ONLY FROM MODEL PHOTO ===
From the MODEL PHOTO, extract ONLY the clothing design:
- Garment shapes, colors, patterns, textures, fabric type, material finish
- Pay EXTREME attention to FABRIC MATERIAL: satin vs cotton vs denim vs leather vs polyester vs wool vs silk vs nylon etc.
- If the clothing is smooth/matte fabric, output MUST show smooth/matte fabric. If it's denim, output MUST show denim texture.
- Do NOT substitute or approximate materials. A smooth navy jacket is NOT the same as a denim jacket.
- Do NOT extract the model's body shape, height, muscularity, or pose
- Do NOT extract the model's chest, bust, pectoral shape, torso taper, waist curve, or overall silhouette
- The model photo is PURELY a clothing catalog reference. Ignore their body completely.
${buildOutfitReferenceNotes(referenceItem)}

=== STRICT RULES ===
1. POSE PRESERVATION (NON-NEGOTIABLE):
   - The output pose MUST be PIXEL-IDENTICAL to the TARGET PERSON's pose
   - NEVER change the standing angle, leg position, arm position, or body orientation
   - If target is leaning left, output MUST lean left. If target has arms crossed, output MUST have arms crossed
   - The camera angle and distance MUST match the TARGET PERSON's photo exactly
${buildFramingLockRules('TARGET PERSON', '   - ')}
${buildHeadNeckShoulderSeamLock('TARGET PERSON')}

2. BODY SHAPE PRESERVATION (NON-NEGOTIABLE):
   - Keep the TARGET PERSON's EXACT body proportions: same waist, same shoulders, same legs, same arms
   - Preserve the TARGET PERSON's exact age-specific body scale and developmental proportions
   - HEAD-TO-BODY ratio must remain identical to the TARGET PERSON
   - Neck length/thickness, torso length, hand size, and stance width must remain identical to the TARGET PERSON
   - Preserve chest / bust / pectoral size, projection, contour, spacing, and underbust line EXACTLY as the TARGET PERSON
   - Preserve ribcage width, upper-torso thickness, abdomen volume, waist curve, and hip width EXACTLY as the TARGET PERSON
   - For women: do NOT enlarge, shrink, lift, round, flatten, or push-up the bust
   - For men: do NOT enlarge, shrink, flatten, or redefine the chest / pectoral shape
   - Do NOT make them taller, thinner, more muscular, or change ANY body dimension
   - Do NOT make the torso look fitter, more athletic, more toned, more muscular, or more standardized than the TARGET PERSON
   - Preserve natural non-idealized anatomy exactly as-is, including flat chest, soft chest, asymmetric chest, narrow ribcage, or fuller chest
   - Do NOT feminize or masculinize the torso. Keep the TARGET PERSON's natural full-body silhouette unchanged
   - Do NOT blend the model's physique onto the target. The model's body is IRRELEVANT
   - Clothing must drape and fit according to the TARGET PERSON's real body, not the model's
   - The garment must adapt to the original body. The original body must NEVER be reshaped to fit the garment
   - EXISTING BULKY CLOTHING: if the target photo currently shows thick, boxy, or bulky clothes, mentally remove that bulk first and recover the true body proportions underneath before applying the new garment

3. FACE PRESERVATION (NON-NEGOTIABLE):
   - The face MUST be 100% identical to the TARGET PERSON
   - Same expression, same skin texture, same complexion, same facial structure
   - Same apparent age group and facial maturity; if the target person is a child, the output must remain the same child
   ${buildHeadwearIdentityRule(allowHeadwearReplacement, 'TARGET PERSON')}
${buildEyeAnchoringBlock('TARGET PERSON', allowHeadwearReplacement)}
${buildHeadNeckShoulderSeamLock('TARGET PERSON')}

4. CLOTHING APPLICATION:
   - Map the extracted clothing onto the TARGET PERSON's unchanged body
   - Adapt fit naturally to the target's actual proportions
   - Keep the same upper-body and full-body silhouette from the TARGET PERSON photo, including chest / bust / pectoral volume
   - FIT INTENTION: preserve the source garment's fitted / regular / relaxed / oversized silhouette exactly; do NOT normalize every garment into a generic flattering fit
   - If the applied top is loose, oversized, boxy, draped, or thick, preserve the original chest volume underneath
   - Loose fabric may hide the chest contour, but must NEVER imply a larger pectoral/bust mass than the target person
   - Use shoulder slope, clavicle width, arm-to-torso spacing, ribcage width, and drape tension from the target person to infer any hidden torso volume
   - Do NOT use the reference model's fitted torso as a substitute when the target torso is partially obscured by loose garments
   - Preserve EXACT colors, patterns, and FABRIC MATERIAL/TEXTURE from the model's outfit
   - A smooth polyester jacket MUST remain smooth polyester, NOT become denim or canvas
   - A cotton t-shirt MUST remain cotton, NOT become silk or satin
   - For bottoms and dresses, match dominant hue and lightness exactly; do NOT shift cream to beige, beige to khaki, or white to warm ivory unless that shift is clearly visible in the source
   - Separate garments must keep clean color boundaries with no top-bottom color bleed
   - Natural fabric draping matching target's body and pose
${buildHeadwearReplacementBlock(allowHeadwearReplacement, 'TARGET PERSON')}

5. MATERIAL ACCURACY (NON-NEGOTIABLE):
   - The fabric texture in the output MUST match the source clothing EXACTLY
   - Pay attention to: shininess/matte, weave pattern, thickness, stiffness, drape behavior
   - Common mistakes to AVOID: turning smooth fabric into denim, turning matte into glossy, changing fabric weight

OUTPUT: ONE photorealistic image of the TARGET PERSON in their original pose wearing the model's outfit. The person must be 100% recognizable as themselves.
${withQualitySuffix(quality)}
${systemPrompt?.trim() || ''}`.trim()

  return prompt
}

export function buildTryOnPrompt(input: PromptBuilderInput): string {
  const { systemPrompt, quality } = input
  const clothingItems = sortClothingItemsForStyling(input.clothingItems)
  const clothingNames = clothingItems.map(item => normalizeLabel(item)).join(', ')
  const clothingDetails = buildClothingDetailBlock(clothingItems)
  const allowHeadwearReplacement = shouldReplaceExistingHeadwear(clothingItems)
  const removeHeadwearForHairstyle = shouldRemoveHeadwearForHairstyle(clothingItems)
  const onePieceConversionRules = buildOnePieceConversionRules(clothingItems)
  const autoHairstyleRules = buildAutoHairstyleRules(clothingItems)
  const hasAutoHairstyle = clothingItems.some(isAutoHairstyleItem)
  const identityHairRule = hasAutoHairstyle
    ? 'Keep the EXACT same face, hairline, skin tone, body shape from the original photo'
    : 'Keep the EXACT same face, hair, skin tone, body shape from the original photo'

  const prompt = `VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED

YOU MUST FOLLOW THESE RULES EXACTLY:

1. IDENTITY PRESERVATION (CRITICAL):
   - ${identityHairRule}
   - Keep the EXACT same pose and background
   - CANVAS SIZE LOCK: output image width, height, and aspect ratio MUST match the original photo exactly
   - Do NOT change the output canvas to square, 3:4, 4:5, 9:16, landscape, or any provider-default size
   - Keep the EXACT same camera angle, camera distance, framing, crop, headroom, footroom, and perspective
   - Do NOT zoom in, zoom out, auto-crop, recrop, or reframe the person
   - Preserve the same visible body coverage and composition in frame
   - If the original photo is full-body or head-to-toe, the output MUST remain full-body/head-to-toe with head, legs, and feet visible
   - Do NOT turn a full-body shot into a waist-up, chest-up, or knee-up shot
   - Preserve the EXACT same age group and developmental stage; if the original person is a child, the output must remain the same child
   - HEAD-TO-BODY ratio must remain identical to the original person
   - Preserve the same head-to-foot height in frame and the same vertical landmark positions: top of head/helmet, chin, shoulders, elbows, waist, knees, ankles, and shoe soles
   - Do NOT stretch, shrink, elongate, compress, or cartoon-proportion the person while fitting clothing
   - Shoulder width, neck length, torso length, arm length, and leg length must remain identical to the original person
   - Chest / bust / pectoral size, projection, contour, spacing, and underbust line must remain identical to the original person
   - Ribcage width, upper-torso thickness, abdomen volume, waist curve, and hip width must remain identical to the original person
   - For women: do NOT enlarge, shrink, lift, round, flatten, or push-up the bust
   - For men: do NOT enlarge, shrink, flatten, or redefine the chest / pectoral shape
   - Do NOT idealize, standardize, athleticize, slim, tone, broaden, square, or beautify the torso
   - Preserve natural non-idealized anatomy exactly as in the original person, including flat chest, soft chest, asymmetric chest, narrow ribcage, or fuller chest
   - The person must not become fitter, more muscular, more toned, or more fashion-model-like
   - Do NOT age-up, age-down, mature, infantilize, or convert the person into a generic adult fashion model
   - Do NOT feminize or masculinize the torso. Keep the original full-body silhouette unchanged
   - The clothing reference person's chest / bust / torso silhouette is irrelevant and must NEVER be copied
   ${buildHeadwearIdentityRule(allowHeadwearReplacement, 'original person', removeHeadwearForHairstyle)}
${buildEyeAnchoringBlock('original person', allowHeadwearReplacement, removeHeadwearForHairstyle)}
${buildHeadNeckShoulderSeamLock('original person')}

2. CLOTHING PLACEMENT (CRITICAL):
   - SHOES must be WORN ON THE FEET of the person, NOT floating or placed beside them
   - TOPS/SHIRTS must replace the current top the person is wearing
   - BOTTOMS/PANTS must replace the current bottom the person is wearing
   - DRESSES must replace both current top and bottom clothing
   - OUTERWEAR must be worn naturally as the top layer
   - ACCESSORIES must be worn properly on the correct body area such as face, head, neck, shoulder, waist, hand, or wrist
${buildHeadwearReplacementBlock(allowHeadwearReplacement, 'original person')}
${autoHairstyleRules}

3. COLOR & DESIGN ACCURACY (CRITICAL):
   - Each clothing item MUST have the EXACT SAME COLOR as shown in its reference image
   - Each clothing item MUST have the EXACT SAME PATTERN/DESIGN as its reference
   - Do NOT change or blend colors - use the EXACT colors from the clothing reference images
   - For bottom/dress items, match dominant hue and lightness exactly; do NOT shift cream to beige, beige to khaki, or white to warm ivory unless that shift is visible in the source
   - Separate garments must keep clean color boundaries; no color bleed between top and bottom

4. FABRIC & MATERIAL ACCURACY (CRITICAL):
   - Each clothing item MUST preserve the EXACT SAME FABRIC MATERIAL/TEXTURE from its reference image
   - Smooth polyester MUST remain smooth polyester, NOT become denim or canvas
   - Denim MUST remain denim, cotton MUST remain cotton, silk MUST remain silk
   - Pay attention to: shininess/matte finish, weave pattern, fabric thickness, stiffness
   - Do NOT substitute or approximate materials - a smooth navy jacket is NOT a denim jacket

5. REALISM:
   - Natural fabric draping and shadows matching the actual material type
   - Proper perspective matching the body pose
   - Garments must fit the original body without changing chest / bust / pectoral volume or torso silhouette
   - FIT INTENTION: preserve oversized/relaxed/fitted silhouette exactly instead of normalizing every garment to a generic flattering fit
   - EXISTING BULKY CLOTHING: mentally remove bulky current clothing, recover the true body proportions underneath, then apply the new garment
   - If the applied top is loose, oversized, boxy, draped, or thick, preserve the original chest volume underneath
   - Loose fabric may hide the chest contour, but must NEVER imply a larger pectoral/bust mass than the target person
   - Use shoulder slope, clavicle width, arm-to-torso spacing, ribcage width, and drape tension from the target person to infer the hidden torso
   - Do NOT use the reference model's fitted torso as a substitute when the target torso is partially obscured
   - Seamless integration - should look like a real photo
${onePieceConversionRules}

CLOTHING TO APPLY: ${clothingNames}

ITEM DETAILS:
${clothingDetails}

OUTPUT: Generate ONE photorealistic image showing the person WEARING all specified items correctly with EXACT fabric materials preserved.
${withQualitySuffix(quality)}
${systemPrompt?.trim() || ''}`.trim()

  return prompt
}

export function buildCopyOutfitContentParts(params: {
  bodyImageUrl: string
  referenceImageUrl: string
  prompt: string
}): OpenRouterContentPart[] {
  const { bodyImageUrl, referenceImageUrl, prompt } = params

  return [
    { type: 'text', text: prompt },
    { type: 'text', text: '=== TARGET PERSON (STUDY THIS PERSON FIRST - memorize their face, body, and pose) ===' },
    { type: 'image_url', image_url: { url: bodyImageUrl } },
    { type: 'text', text: '=== MODEL PHOTO (extract ONLY the clothing from this photo, ignore their body) ===' },
    { type: 'image_url', image_url: { url: referenceImageUrl } },
    { type: 'text', text: '=== TARGET PERSON AGAIN (generate output matching THIS EXACT person, pose, and body shape) ===' },
    { type: 'image_url', image_url: { url: bodyImageUrl } },
  ]
}

export function buildStyleItemsContentParts(params: {
  bodyImageUrl: string
  clothingItems: ClothingItem[]
  clothingImageUrls: string[]
  prompt: string
}): OpenRouterContentPart[] {
  const sortedItems = sortClothingItemsForStyling(params.clothingItems)
  const parts: OpenRouterContentPart[] = [
    { type: 'text', text: params.prompt },
    { type: 'text', text: '=== ORIGINAL PHOTO (keep this person\'s face and body) ===' },
    { type: 'image_url', image_url: { url: params.bodyImageUrl } },
    { type: 'text', text: '=== CLOTHING ITEMS (apply these to the person) ===' },
  ]

  sortedItems.forEach((item, idx) => {
    const label = normalizeLabel(item)
    const imageUrl = params.clothingImageUrls[idx]
    if (isAutoHairstyleItem(item)) {
      const headwearInstruction = item.headwear_mode === 'remove_for_hairstyle'
        ? 'The user explicitly chose to remove hair-covering headwear for this hairstyle request. Remove existing hat, cap, hood, headscarf, helmet, or hair-covering headwear only as needed to reveal the hairstyle.'
        : 'Preserve any hat, cap, hood, headscarf, helmet, or hair-covering headwear exactly. Change visible uncovered hair only. If headwear covers all hair, keep the headwear and hidden hair unchanged.'
      parts.push({
        type: 'text',
        text: `ITEM ${idx + 1}: "${label}" - AUTO HAIRSTYLE STYLING. Choose a flattering hairstyle for this person. ${headwearInstruction} Keep the person's face, skin tone, body, pose, crop, and background unchanged. No hairstyle reference image is provided.`,
      })
      return
    }

    if (!imageUrl) return

    parts.push({
      type: 'text',
      text: `ITEM ${idx + 1}: "${label}" - ${placementHint(item)}. ${buildMetadataInstruction(item)}`,
    })
    parts.push({
      type: 'image_url',
      image_url: { url: imageUrl },
    })
  })

  parts.push(
    {
      type: 'text',
      text: '=== ORIGINAL PERSON AGAIN (final identity anchor: keep this exact same person, age group, pose, and body proportions) ===',
    },
    {
      type: 'image_url',
      image_url: { url: params.bodyImageUrl },
    },
  )

  return parts
}
