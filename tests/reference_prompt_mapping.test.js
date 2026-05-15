import { describe, expect, it } from 'vitest'

import {
  buildCopyOutfitContentParts,
  buildDirectOutfitTransferPrompt,
  buildStyleItemsContentParts,
  buildTryOnPrompt,
  resolveTryOnMode,
} from '../supabase/functions/lib/legacy_prompt_builder.ts'

describe('reference prompt mapping', () => {
  it('maps single-item flow to style_items by default', () => {
    const mode = resolveTryOnMode(undefined, [
      { category: 'top', image: 'https://example.com/shirt.jpg', name: 'Graphic Tee' },
    ])

    expect(mode).toBe('style_items')
  })

  it('maps multi-item flow to style_items', () => {
    const mode = resolveTryOnMode(undefined, [
      { category: 'top', image: 'https://example.com/top.jpg', name: 'Top' },
      { category: 'bottom', image: 'https://example.com/bottom.jpg', name: 'Bottom' },
    ])

    expect(mode).toBe('style_items')
  })

  it('does not downgrade multi-item flow to copy_outfit when a stale full_outfit flag is present', () => {
    const mode = resolveTryOnMode('copy_outfit', [
      { category: 'dress', image: 'https://example.com/dress.jpg', name: 'Dress', transfer_mode: 'full_outfit' },
      { category: 'shoes', image: 'https://example.com/shoes.jpg', name: 'Shoes' },
    ])

    expect(mode).toBe('style_items')
  })

  it('keeps explicit single-item full_outfit requests in copy_outfit mode', () => {
    const mode = resolveTryOnMode(undefined, [
      { category: 'top', image: 'https://example.com/shirt.jpg', name: 'Graphic Tee', transfer_mode: 'full_outfit' },
    ])

    expect(mode).toBe('copy_outfit')
  })

  it('builds sandwich content parts for copy outfit mode', () => {
    const parts = buildCopyOutfitContentParts({
      bodyImageUrl: 'https://example.com/body.jpg',
      referenceImageUrl: 'https://example.com/outfit.jpg',
      prompt: 'OUTFIT TRANSFER - TWO-PHASE PROCESS',
    })

    expect(parts).toHaveLength(7)
    expect(parts[0].text).toContain('OUTFIT TRANSFER - TWO-PHASE PROCESS')
    expect(parts[2].image_url.url).toBe('https://example.com/body.jpg')
    expect(parts[4].image_url.url).toBe('https://example.com/outfit.jpg')
    expect(parts[6].image_url.url).toBe('https://example.com/body.jpg')
  })

  it('builds interleaved item labels and images for style mode', () => {
    const parts = buildStyleItemsContentParts({
      bodyImageUrl: 'https://example.com/body.jpg',
      prompt: 'VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED',
      clothingItems: [
        { category: 'bottom', name: 'Blue Jeans', image: 'https://example.com/jeans.jpg', color: 'beige', material: 'cotton twill', fit_intent: 'relaxed' },
        { category: 'top', name: 'White Shirt', image: 'https://example.com/shirt.jpg', color: 'white', material: 'cotton rib', pattern: 'solid', fit_intent: 'regular' },
      ],
      clothingImageUrls: [
        'https://example.com/shirt.jpg',
        'https://example.com/jeans.jpg',
      ],
    })

    expect(parts[0].text).toContain('VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED')
    expect(parts[2].image_url.url).toBe('https://example.com/body.jpg')
    expect(parts[4].text).toContain('White Shirt')
    expect(parts[4].text).toContain('Use EXACT color/material/pattern/fit from this image.')
    expect(parts[4].text).toContain('Dominant color: white.')
    expect(parts[4].text).toContain('Fit intention: regular.')
    expect(parts[5].image_url.url).toBe('https://example.com/shirt.jpg')
    expect(parts[6].text).toContain('Blue Jeans')
    expect(parts[6].text).toContain('Dominant color: beige.')
    expect(parts[6].text).toContain('Material: cotton twill.')
    expect(parts[7].image_url.url).toBe('https://example.com/jeans.jpg')
  })

  it('adds a final identity anchor image in style mode', () => {
    const parts = buildStyleItemsContentParts({
      bodyImageUrl: 'https://example.com/body.jpg',
      prompt: 'VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED',
      clothingItems: [
        { category: 'top', name: 'White Shirt', image: 'https://example.com/shirt.jpg' },
      ],
      clothingImageUrls: [
        'https://example.com/shirt.jpg',
      ],
    })

    expect(parts.at(-2)?.text).toContain('ORIGINAL PERSON AGAIN')
    expect(parts.at(-1)?.image_url?.url).toBe('https://example.com/body.jpg')
  })

  it('adds subtype-specific placement hints for accessories in style mode', () => {
    const parts = buildStyleItemsContentParts({
      bodyImageUrl: 'https://example.com/body.jpg',
      prompt: 'VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED',
      clothingItems: [
        { category: 'accessories', name: 'Slim gold watch', sub_category: 'watch', image: 'https://example.com/watch.jpg' },
        { category: 'accessories', name: 'Cat-eye sunglasses', sub_category: 'eyewear', image: 'https://example.com/glasses.jpg' },
      ],
      clothingImageUrls: [
        'https://example.com/watch.jpg',
        'https://example.com/glasses.jpg',
      ],
    })

    expect(parts[4].text).toContain('wear on the wrist')
    expect(parts[6].text).toContain('wear on the face')
  })

  it('uses the reference repo prompt text for style mode', () => {
    const prompt = buildTryOnPrompt({
      systemPrompt: '',
      quality: 'standard',
      clothingItems: [
        { category: 'top', name: 'White Shirt', image: 'https://example.com/shirt.jpg' },
      ],
    })

    expect(prompt).toContain('VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED')
    expect(prompt).toContain('IDENTITY PRESERVATION (CRITICAL)')
    expect(prompt).toContain('CLOTHING TO APPLY: White Shirt')
    expect(prompt).toContain('Preserve the EXACT same age group and developmental stage')
    expect(prompt).toContain('HEAD-TO-BODY ratio must remain identical')
    expect(prompt).toContain('Chest / bust / pectoral size, projection, contour, spacing, and underbust line')
    expect(prompt).toContain('The clothing reference person\'s chest / bust / torso silhouette is irrelevant')
    expect(prompt).toContain('CANVAS SIZE LOCK')
    expect(prompt).toContain('output image width, height, and aspect ratio MUST match')
    expect(prompt).toContain('Do NOT change the output canvas to square')
    expect(prompt).toContain('camera distance, framing, crop, headroom, footroom')
    expect(prompt).toContain('Do NOT zoom in, zoom out, auto-crop, recrop, or reframe the person')
    expect(prompt).toContain('full-body/head-to-toe')
    expect(prompt).toContain('hardhat, helmet, glasses, or safety gear')
    expect(prompt).toContain('EYE / FACE ANCHORING (MOST CRITICAL)')
    expect(prompt).toContain('Freeze the entire region from eyebrows to cheekbones')
    expect(prompt).toContain('eyelid crease depth')
    expect(prompt).toContain('HEAD / NECK / SHOULDER SEAM LOCK')
    expect(prompt).toContain('Do NOT generate a new torso and paste the original head onto it')
    expect(prompt).toContain('chin-to-neck-to-collar alignment must remain anatomically continuous')
    expect(prompt).toContain('Do NOT idealize, standardize, athleticize')
    expect(prompt).toContain('Do NOT age-up, age-down, mature, infantilize')
    expect(prompt).toContain('FIT INTENTION: preserve oversized/relaxed/fitted silhouette exactly')
    expect(prompt).toContain('Loose fabric may hide the chest contour')
  })

  it('adds one-piece conversion safeguards for top-only replacements', () => {
    const prompt = buildTryOnPrompt({
      systemPrompt: '',
      quality: 'standard',
      clothingItems: [
        { category: 'top', name: 'Graphic Tee', image: 'https://example.com/shirt.jpg' },
      ],
    })

    expect(prompt).toContain('ONE-PIECE CONVERSION RULE (TOP ONLY)')
    expect(prompt).toContain('new top + separate skirt/pants')
    expect(prompt).toContain('never as "new top pasted onto a dress"')
    expect(prompt).toContain('NO DOUBLE-LAYER / NO GHOST GARMENT RULE')
  })

  it('adds one-piece conversion safeguards to per-item style content for tops', () => {
    const parts = buildStyleItemsContentParts({
      bodyImageUrl: 'https://example.com/body.jpg',
      prompt: 'VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED',
      clothingItems: [
        { category: 'top', name: 'Graphic Tee', image: 'https://example.com/shirt.jpg' },
      ],
      clothingImageUrls: [
        'https://example.com/shirt.jpg',
      ],
    })

    expect(parts[4].text).toContain('NEVER paste it over an existing dress bodice')
  })

  it('locks torso silhouette in copy outfit mode prompt', () => {
    const prompt = buildDirectOutfitTransferPrompt('standard', '', {
      category: 'top',
      name: 'Relaxed summer outfit',
      color: 'khaki',
      material: 'linen',
      fit_intent: 'relaxed',
      silhouette_notes: 'Loose drape through the torso',
    })

    expect(prompt).toContain('Their EXACT torso silhouette')
    expect(prompt).toContain('Do NOT extract the model\'s chest, bust, pectoral shape')
    expect(prompt).toContain('For women: do NOT enlarge, shrink, lift, round, flatten, or push-up the bust')
    expect(prompt).toContain('For men: do NOT enlarge, shrink, flatten, or redefine the chest / pectoral shape')
    expect(prompt).toContain('Their EXACT age group and developmental stage')
    expect(prompt).toContain('Do NOT age-up, age-down, mature, infantilize')
    expect(prompt).toContain('The garment must adapt to the original body')
    expect(prompt).toContain('Do NOT make the torso look fitter, more athletic')
    expect(prompt).toContain('Outfit reference contains a relaxed silhouette.')
    expect(prompt).toContain('Ignore model torso. Copy only garment cut, color, fabric, and layering.')
    expect(prompt).toContain('CANVAS SIZE LOCK')
    expect(prompt).toContain('output image width, height, and aspect ratio MUST match')
    expect(prompt).toContain('Do NOT change the output canvas to square')
    expect(prompt).toContain('Do NOT zoom in, zoom out, auto-crop, recrop, or reframe the person')
    expect(prompt).toContain('Preserve headroom, footroom, margins, and body placement in the frame')
    expect(prompt).toContain('EYE / FACE ANCHORING (MOST CRITICAL)')
    expect(prompt).toContain('eyebrow-to-eye spacing')
    expect(prompt).toContain('HEAD / NECK / SHOULDER SEAM LOCK')
    expect(prompt).toContain('Do NOT generate a new torso and paste the original head onto it')
    expect(prompt).toContain('collar must wrap around the original neck naturally')
  })

  it('allows explicit headwear replacement in copy outfit mode prompt', () => {
    const prompt = buildDirectOutfitTransferPrompt('standard', '', {
      category: 'dress',
      name: 'Dubai full set',
      headwear_mode: 'replace_reference',
    })

    expect(prompt).toContain('HEADWEAR REPLACEMENT MODE')
    expect(prompt).toContain('replace the TARGET PERSON\'s existing hardhat/helmet/hat')
    expect(prompt).toContain('Treat the reference headwear as a required part of the requested outfit')
    expect(prompt).toContain('its lower edge must stay above the eyebrows')
    expect(prompt).not.toContain('If the TARGET PERSON wears a hardhat, helmet, glasses, or safety gear, preserve it exactly')
  })

  it('allows explicit headwear replacement in style mode prompt', () => {
    const prompt = buildTryOnPrompt({
      systemPrompt: '',
      quality: 'standard',
      clothingItems: [
        { category: 'dress', name: 'Dubai full set', image: 'https://example.com/outfit.jpg', headwear_mode: 'replace_reference' },
      ],
    })

    expect(prompt).toContain('HEADWEAR REPLACEMENT MODE')
    expect(prompt).toContain('replace the original person\'s existing hardhat/helmet/hat')
    expect(prompt).toContain('Treat the reference headwear as a required part of the requested outfit')
    expect(prompt).toContain('its lower edge must stay above the eyebrows')
    expect(prompt).not.toContain('If the original person wears a hardhat, helmet, glasses, or safety gear, preserve it exactly')
  })

  it('describes AI-generated hairstyle without requiring a hairstyle reference image', () => {
    const prompt = buildTryOnPrompt({
      systemPrompt: '',
      quality: 'standard',
      clothingItems: [
        { category: 'top', name: 'White Shirt', image: 'https://example.com/shirt.jpg' },
        { category: 'hairstyle', name: 'AI tự tạo kiểu tóc', hairstyle_mode: 'auto' },
      ],
    })

    expect(prompt).toContain('AI tự tạo kiểu tóc')
    expect(prompt).toContain('AUTO HAIRSTYLE STYLING')
    expect(prompt).toContain('Choose a flattering hairstyle that matches the outfit')
    expect(prompt).toContain('Keep the person\'s face, skin tone, body, pose, and visible hairline unchanged')
    expect(prompt).toContain('If headwear covers all hair, keep the headwear and hidden hair unchanged')
    expect(prompt).toContain('Keep the EXACT same face, hairline, skin tone, body shape from the original photo')
    expect(prompt).not.toContain('Keep the EXACT same face, hair, skin tone, body shape from the original photo')
    expect(prompt).not.toContain('you MAY remove it')
    expect(prompt).not.toContain('MAY remove it')
  })

  it('allows explicit headwear removal for AI-generated hairstyle prompts', () => {
    const prompt = buildTryOnPrompt({
      systemPrompt: '',
      quality: 'standard',
      clothingItems: [
        { category: 'top', name: 'White Shirt', image: 'https://example.com/shirt.jpg' },
        {
          category: 'hairstyle',
          name: 'AI tự tạo kiểu tóc',
          hairstyle_mode: 'auto',
          headwear_mode: 'remove_for_hairstyle',
        },
      ],
    })

    expect(prompt).toContain('HEADWEAR REMOVAL FOR HAIRSTYLE (EXPLICIT USER CHOICE)')
    expect(prompt).toContain('remove existing headwear only as needed to reveal the generated hairstyle')
    expect(prompt).toContain('Keep the person\'s face, skin tone, body, pose, crop, and background unchanged')
  })

  it('keeps AI-generated hairstyle as text-only style guidance in content parts', () => {
    const parts = buildStyleItemsContentParts({
      bodyImageUrl: 'https://example.com/body.jpg',
      prompt: 'VIRTUAL CLOTHING TRY-ON - STRICT ACCURACY REQUIRED',
      clothingItems: [
        { category: 'top', name: 'White Shirt', image: 'https://example.com/shirt.jpg' },
        { category: 'hairstyle', name: 'AI tự tạo kiểu tóc', hairstyle_mode: 'auto' },
      ],
      clothingImageUrls: [
        'https://example.com/shirt.jpg',
      ],
    })

    expect(parts.some(part => part.text?.includes('AUTO HAIRSTYLE STYLING'))).toBe(true)
    expect(parts.filter(part => part.type === 'image_url' && part.image_url.url === 'https://example.com/shirt.jpg')).toHaveLength(1)
  })
})
