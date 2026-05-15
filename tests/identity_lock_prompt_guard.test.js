import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  buildIdentityRefinementContentParts,
  buildIdentityVerificationContentParts,
  parseIdentityLockVerdict,
} from '../supabase/functions/lib/identity_lock_guard.ts'

describe('identity lock prompt guard', () => {
  it('verification guard rejects body proportion drift', () => {
    const parts = buildIdentityVerificationContentParts({
      originalPersonImageUrl: 'https://example.com/person.jpg',
      candidateResultImageUrl: 'https://example.com/result.jpg',
      requestedCategories: ['full_outfit'],
    })

    expect(parts[0].text).toContain('HEAD-TO-BODY PROPORTION LOCK')
    expect(parts[0].text).toContain('AGE / DEVELOPMENT LOCK')
    expect(parts[0].text).toContain('if IMAGE A is a child, IMAGE B must remain the same child')
    expect(parts[0].text).toContain('EYE REGION LOCK')
    expect(parts[0].text).toContain('eyelid crease depth')
    expect(parts[0].text).toContain('eyebrow-to-cheekbone region as frozen identity geometry')
    expect(parts[0].text).toContain('TORSO SILHOUETTE LOCK')
    expect(parts[0].text).toContain('chest / bust / pectoral size')
    expect(parts[0].text).toContain('shoulder width and torso width')
    expect(parts[0].text).toContain('more athletic, more muscular, leaner')
    expect(parts[0].text).toContain('do NOT treat the removed clothing bulk as torso/body drift')
    expect(parts[0].text).toContain('compare shoulder line, clavicle zone, ribcage width')
    expect(parts[0].text).toContain('hardhat, helmet, hat, glasses, or safety gear')
    expect(parts[0].text).toContain('camera distance, crop tightness, headroom, footroom')
    expect(parts[0].text).toContain('full-body/head-to-toe')
    expect(parts[0].text).toContain('zoomed-in, auto-cropped, or reframed')
    expect(parts[0].text).toContain('HEAD / NECK / SHOULDER SEAM LOCK')
    expect(parts[0].text).toContain('head cannot look pasted onto a newly generated torso')
    expect(parts[0].text).toContain('chin-to-neck-to-collar alignment')
  })

  it('verification guard allows explicit headwear replacement when requested', () => {
    const parts = buildIdentityVerificationContentParts({
      originalPersonImageUrl: 'https://example.com/person.jpg',
      candidateResultImageUrl: 'https://example.com/result.jpg',
      allowHeadwearReplacement: true,
    })

    expect(parts[0].text).toContain('intentional headwear replacement is allowed')
    expect(parts[0].text).toContain('do NOT mark IMAGE B as mismatch')
    expect(parts[0].text).toContain('lower edge must stay above the eyebrows')
    expect(parts[0].text).not.toContain('IMAGE B must preserve it naturally')
  })

  it('refinement guard restores original body geometry', () => {
    const parts = buildIdentityRefinementContentParts({
      draftResultImageUrl: 'https://example.com/draft.jpg',
      originalPersonImageUrl: 'https://example.com/person.jpg',
      clothingReferenceImageUrls: ['https://example.com/shirt.jpg'],
      clothingReferenceLabels: ['REFERENCE ITEM 1: Blue Shirt'],
    })

    expect(parts[0].text).toContain('NON-NEGOTIABLE BODY GEOMETRY LOCK')
    expect(parts[0].text).toContain('NON-NEGOTIABLE EYE / FACE LOCK')
    expect(parts[0].text).toContain('If INPUT B is a child, the output must remain the same child')
    expect(parts[0].text).toContain('Age-specific facial maturity and child/adult proportions MUST remain identical')
    expect(parts[0].text).toContain('Chest / bust / pectoral size')
    expect(parts[0].text).toContain('Do NOT feminize or masculinize the torso')
    expect(parts[0].text).toContain('Do NOT slim the body, enlarge the head')
    expect(parts[0].text).toContain('Do NOT make the torso look fitter, more athletic')
    expect(parts[0].text).toContain('Freeze the entire region from eyebrows to cheekbones')
    expect(parts[0].text).toContain('eyebrow-to-eye spacing')
    expect(parts[0].text).toContain('preserve the same hidden torso volume')
    expect(parts[0].text).toContain('Do NOT age-up, age-down, mature, infantilize')
    expect(parts[0].text).toContain('hardhat, helmet, hat, glasses, or safety gear')
    expect(parts[0].text).toContain('camera distance, crop tightness, headroom, footroom')
    expect(parts[0].text).toContain('Do NOT zoom in or crop tighter')
    expect(parts[0].text).toContain('HEAD / NECK / SHOULDER SEAM LOCK')
    expect(parts[0].text).toContain('Do NOT generate a new torso and paste INPUT B\'s head onto it')
    expect(parts[0].text).toContain('collar edge must wrap around INPUT B\'s original neck naturally')
  })

  it('refinement guard allows replacing existing headwear when explicitly requested', () => {
    const parts = buildIdentityRefinementContentParts({
      draftResultImageUrl: 'https://example.com/draft.jpg',
      originalPersonImageUrl: 'https://example.com/person.jpg',
      clothingReferenceImageUrls: ['https://example.com/shirt.jpg'],
      allowHeadwearReplacement: true,
    })

    expect(parts[0].text).toContain('Intentional headwear replacement is enabled for this request')
    expect(parts[0].text).toContain('remove INPUT B\'s existing hardhat/helmet/hat')
    expect(parts[0].text).toContain('lower edge must stay above the eyebrows')
    expect(parts[0].text).not.toContain('preserve it exactly and naturally')
  })

  it('openrouter identity parser only accepts exact MATCH', () => {
    expect(parseIdentityLockVerdict('MATCH')).toEqual({ match: true, verdict: 'MATCH' })
    expect(parseIdentityLockVerdict('Answer: MATCH')).toEqual({ match: false, verdict: 'UNCERTAIN' })
    expect(parseIdentityLockVerdict('')).toEqual({ match: false, verdict: 'UNCERTAIN' })
  })

  it('hairstyle scope does NOT allow headwear changes in verification guard', () => {
    // BODY_SILHOUETTE_DRIFT fix: auto hairstyle must NOT enable headwear replacement.
    // The guard should still lock headwear when only hairstyle is requested.
    const parts = buildIdentityVerificationContentParts({
      originalPersonImageUrl: 'https://example.com/person.jpg',
      candidateResultImageUrl: 'https://example.com/result.jpg',
      allowHeadwearReplacement: false,
      requestedCategories: ['top', 'hairstyle'],
    })

    const prompt = parts[0].text
    // Headwear must be preserved (not replaced)
    expect(prompt).toContain('IMAGE B must preserve it naturally')
    expect(prompt).not.toContain('intentional headwear replacement is allowed')
    // Hairstyle scope must explicitly say headwear is off-limits
    expect(prompt).toContain('do NOT alter, remove, or replace any hat')
    expect(prompt).toContain('visible uncovered hair only')
    // Scope instruction must distinguish hairstyle from headwear replacement
    expect(prompt).toContain('A hairstyle request permits changing visible uncovered hair ONLY')
  })

  it('hairstyle scope does NOT allow headwear changes in refinement guard', () => {
    const parts = buildIdentityRefinementContentParts({
      draftResultImageUrl: 'https://example.com/draft.jpg',
      originalPersonImageUrl: 'https://example.com/person.jpg',
      clothingReferenceImageUrls: ['https://example.com/shirt.jpg'],
      allowHeadwearReplacement: false,
      requestedCategories: ['top', 'hairstyle'],
    })

    const prompt = parts[0].text
    // Headwear must be preserved (not replaced)
    expect(prompt).toContain('preserve it exactly and naturally')
    expect(prompt).not.toContain('Intentional headwear replacement is enabled')
  })

  it('replicate fallback prompts carry the same geometry checks', () => {
    const verifierSrc = readFileSync(
      resolve(process.cwd(), 'supabase/functions/lib/prompt_engine/IdentityVerifier.ts'),
      'utf8',
    )
    const refinerSrc = readFileSync(
      resolve(process.cwd(), 'supabase/functions/lib/prompt_engine/IdentityRefiner.ts'),
      'utf8',
    )

    expect(verifierSrc).toContain('Head-to-body ratio')
    expect(verifierSrc).toContain('Torso silhouette')
    expect(verifierSrc).toContain('Age consistency')
    expect(verifierSrc).toContain('If the original person is a child')
    expect(verifierSrc).toContain('Eye region lock')
    expect(verifierSrc).toContain('eyelid crease depth')
    expect(verifierSrc).toContain('do NOT treat the removed clothing bulk as torso/body drift')
    expect(verifierSrc).toContain('chest / bust / pectoral size')
    expect(verifierSrc).toContain('more athletic, more muscular, leaner')
    expect(verifierSrc).toContain('hardhat, helmet, hat, glasses, or safety gear')
    expect(verifierSrc).toContain('Intentional headwear replacement is allowed for this request')
    expect(verifierSrc).toContain('camera distance, crop tightness, headroom, footroom')
    expect(verifierSrc).toContain('zoomed-in, auto-cropped, or reframed')
    expect(refinerSrc).toContain('NON-NEGOTIABLE BODY GEOMETRY LOCK')
    expect(refinerSrc).toContain('NON-NEGOTIABLE EYE / FACE LOCK')
    expect(refinerSrc).toContain('same age group / developmental stage')
    expect(refinerSrc).toContain('Chest / bust / pectoral size')
    expect(refinerSrc).toContain('Do NOT feminize or masculinize the torso')
    expect(refinerSrc).toContain('Do NOT slim the body, enlarge the head')
    expect(refinerSrc).toContain('eyebrow-to-eye spacing')
    expect(refinerSrc).toContain('preserve the same hidden torso volume')
    expect(refinerSrc).toContain('Intentional headwear replacement is enabled for this request')
    expect(refinerSrc).toContain('camera distance, crop tightness, headroom, footroom')
    expect(refinerSrc).toContain('Do NOT zoom in, crop tighter')
    expect(verifierSrc).toContain("verdict === 'MATCH'")
  })
})
