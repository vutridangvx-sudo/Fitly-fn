import { describe, expect, it } from 'vitest'

import {
  buildGarmentFidelityContentParts,
  parseGarmentFidelityVerdict,
} from '../supabase/functions/lib/garment_fidelity_guard.ts'

describe('garment fidelity guard', () => {
  it('builds multimodal prompt with lower-body color strictness', () => {
    const parts = buildGarmentFidelityContentParts({
      candidateResultImageUrl: 'https://example.com/result.jpg',
      referenceImageUrl: 'https://example.com/reference.jpg',
      originalPersonImageUrl: 'https://example.com/person.jpg',
      category: 'bottom',
      label: 'Pleated trousers',
      expectedColor: 'cream',
      expectedMaterial: 'cotton twill',
      expectedPattern: 'solid',
    })

    expect(parts[0].text).toContain('Hard mismatch rules')
    expect(parts[0].text).toContain('white -> ivory -> cream')
    expect(parts[0].text).toContain('beige -> khaki -> taupe')
    expect(parts[0].text).toContain('Be strict about lower-body garments')
    expect(parts[2].image_url.url).toBe('https://example.com/reference.jpg')
    expect(parts[4].image_url.url).toBe('https://example.com/result.jpg')
    expect(parts[6].image_url.url).toBe('https://example.com/person.jpg')
  })

  it('parses hard mismatch JSON payload', () => {
    const result = parseGarmentFidelityVerdict('{"match":false,"severity":"hard","reason":"cream drifted to khaki"}')

    expect(result.match).toBe(false)
    expect(result.severity).toBe('hard')
    expect(result.reason).toContain('khaki')
    expect(result.verdict).toBe('HARD_MISMATCH')
  })

  it('treats malformed verdict as assumed pass', () => {
    const result = parseGarmentFidelityVerdict('not json')

    expect(result.match).toBe(true)
    expect(result.verdict).toBe('ASSUMED_PASS')
  })
})
