import { describe, expect, it } from 'vitest'

const MODULE_PATH = '../supabase/functions/lib/head_state_analyzer.ts'

describe('head state analyzer', () => {
  describe('parseHeadStateResponse', () => {
    let parseHeadStateResponse

    it('loads module', async () => {
      const mod = await import(MODULE_PATH)
      parseHeadStateResponse = mod.parseHeadStateResponse
    })

    it('parses valid JSON with all fields', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: true,
        headwear_type: 'cap',
        headwear_coverage: 'top_and_sides',
        hair_visibility: 'partial_front',
        forehead_visible: false,
        estimated_hair_color: 'brown',
        estimated_hair_length: 'medium',
        confidence: 0.92,
      }))

      expect(result).toEqual({
        has_headwear: true,
        headwear_type: 'cap',
        headwear_coverage: 'top_and_sides',
        hair_visibility: 'partial_front',
        forehead_visible: false,
        estimated_hair_color: 'brown',
        estimated_hair_length: 'medium',
        confidence: 0.92,
      })
    })

    it('parses JSON wrapped in markdown code block', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse('```json\n{"has_headwear":false,"headwear_type":"none","headwear_coverage":"none","hair_visibility":"full","forehead_visible":true,"estimated_hair_color":"black","estimated_hair_length":"long","confidence":0.95}\n```')

      expect(result.has_headwear).toBe(false)
      expect(result.hair_visibility).toBe('full')
      expect(result.estimated_hair_color).toBe('black')
      expect(result.estimated_hair_length).toBe('long')
    })

    it('returns defaults for non-JSON garbage', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse('I cannot analyze this image')

      expect(result).toEqual(mod.DEFAULT_HEAD_STATE)
    })

    it('returns defaults for empty string', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse('')

      expect(result).toEqual(mod.DEFAULT_HEAD_STATE)
    })

    it('normalizes invalid enum values with headwear present', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: true,
        headwear_type: 'sombrero',
        headwear_coverage: 'partial',
        hair_visibility: 'some',
        forehead_visible: false,
        estimated_hair_color: 'brown',
        estimated_hair_length: 'shoulder-length',
        confidence: 0.7,
      }))

      expect(result.has_headwear).toBe(true)
      expect(result.headwear_type).toBe('other')
      expect(result.headwear_coverage).toBe('top_and_sides')
      expect(result.hair_visibility).toBe('partial_front')
      expect(result.estimated_hair_length).toBe('unknown')
    })

    it('normalizes invalid enum values without headwear', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: false,
        headwear_type: 'banana',
        headwear_coverage: 'xyz',
        hair_visibility: 'abc',
        confidence: 0.5,
      }))

      expect(result.has_headwear).toBe(false)
      expect(result.headwear_type).toBe('none')
      expect(result.headwear_coverage).toBe('none')
      expect(result.hair_visibility).toBe('full')
      expect(result.forehead_visible).toBe(true)
    })

    it('clamps confidence to [0, 1]', async () => {
      const mod = await import(MODULE_PATH)
      const over = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: false, headwear_type: 'none', headwear_coverage: 'none',
        hair_visibility: 'full', forehead_visible: true,
        estimated_hair_color: null, estimated_hair_length: 'short',
        confidence: 1.5,
      }))
      expect(over.confidence).toBe(1)

      const under = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: false, headwear_type: 'none', headwear_coverage: 'none',
        hair_visibility: 'full', forehead_visible: true,
        estimated_hair_color: null, estimated_hair_length: 'short',
        confidence: -0.3,
      }))
      expect(under.confidence).toBe(0)
    })

    it('handles helmet with full wrap correctly', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: true,
        headwear_type: 'helmet',
        headwear_coverage: 'full_wrap',
        hair_visibility: 'hidden',
        forehead_visible: false,
        estimated_hair_color: null,
        estimated_hair_length: 'unknown',
        confidence: 0.98,
      }))

      expect(result.has_headwear).toBe(true)
      expect(result.headwear_type).toBe('helmet')
      expect(result.headwear_coverage).toBe('full_wrap')
      expect(result.hair_visibility).toBe('hidden')
      expect(result.estimated_hair_color).toBeNull()
    })

    it('normalizes hair color to lowercase', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: false, headwear_type: 'none', headwear_coverage: 'none',
        hair_visibility: 'full', forehead_visible: true,
        estimated_hair_color: 'BLONDE',
        estimated_hair_length: 'long',
        confidence: 0.9,
      }))

      expect(result.estimated_hair_color).toBe('blonde')
    })

    it('treats empty string hair color as null', async () => {
      const mod = await import(MODULE_PATH)
      const result = mod.parseHeadStateResponse(JSON.stringify({
        has_headwear: true, headwear_type: 'helmet', headwear_coverage: 'full_wrap',
        hair_visibility: 'hidden', forehead_visible: false,
        estimated_hair_color: '',
        estimated_hair_length: 'unknown',
        confidence: 0.8,
      }))

      expect(result.estimated_hair_color).toBeNull()
    })
  })
})
