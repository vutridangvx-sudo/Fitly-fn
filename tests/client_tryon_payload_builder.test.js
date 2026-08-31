import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { beforeEach, describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'

const SCRIPT_PATH = resolve(process.cwd(), 'sidebar/modules/handle_tryon_processing.js')

describe('client try-on payload builder', () => {
  let window

  beforeEach(() => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      runScripts: 'dangerously',
      url: 'https://example.com',
    })

    window = dom.window
    window.state = { selectedItems: [] }
    window.elements = {}
    window.console = console
    window.t = key => key

    global.window = window
    global.document = window.document
    global.state = window.state
    global.elements = window.elements
    global.t = window.t

    window.eval(readFileSync(SCRIPT_PATH, 'utf8'))
  })

  it('preserves direct metadata fields in payload', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'top',
      name: 'Boxy tee',
      imageType: 'flatlay',
      color: 'cream',
      material: 'cotton rib',
      pattern: 'solid',
      fitIntent: 'oversized',
      silhouetteNotes: 'Loose chest drape',
    }, 0, 'copy_outfit', 'data:image/png;base64,abc')

    expect(payload.color).toBe('cream')
    expect(payload.material).toBe('cotton rib')
    expect(payload.pattern).toBe('solid')
    expect(payload.fit_intent).toBe('oversized')
    expect(payload.silhouette_notes).toBe('Loose chest drape')
    expect(payload.transfer_mode).toBe('full_outfit')
  })

  it('falls back to analysis metadata when direct fields are missing', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'bottom',
      name: 'Pleated trousers',
      analysis: {
        color: 'beige',
        material: 'cotton twill',
        pattern: 'solid',
        fit_intent: 'relaxed',
        silhouette_notes: 'Soft pleated fall',
      },
    }, 1, 'style_items', 'data:image/png;base64,def')

    expect(payload.color).toBe('beige')
    expect(payload.material).toBe('cotton twill')
    expect(payload.pattern).toBe('solid')
    expect(payload.fit_intent).toBe('relaxed')
    expect(payload.silhouette_notes).toBe('Soft pleated fall')
    expect(payload.transfer_mode).toBe('single_item')
  })

  it('does not pass through headwear replacement mode for copy outfit requests', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'dress',
      name: 'Dubai Full Set',
      headwearMode: 'replace_reference',
    }, 0, 'copy_outfit', 'data:image/png;base64,ghi')

    expect(payload.headwear_mode).toBeUndefined()
    expect(payload.transfer_mode).toBe('full_outfit')
  })

  it('does not create AI hairstyle payload modes', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'hairstyle',
      name: 'AI tự tạo kiểu tóc',
      imageUrl: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
      isAutoHairstyle: true,
    }, 2, 'style_items', 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E')

    expect(payload.category).toBe('hairstyle')
    expect(payload.name).toBe('AI tự tạo kiểu tóc')
    expect(payload.image).toBe('data:image/svg+xml,%3Csvg%3E%3C/svg%3E')
    expect(payload.hairstyle_mode).toBeUndefined()
    expect(payload.headwear_mode).toBeUndefined()
    expect(payload.transfer_mode).toBe('single_item')
  })

  it('does not pass through headwear removal mode for AI hairstyle requests', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'hairstyle',
      name: 'AI tự tạo kiểu tóc',
      imageUrl: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
      isAutoHairstyle: true,
      headwearMode: 'remove_for_hairstyle',
    }, 2, 'style_items', 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E')

    expect(payload.image).toBe('data:image/svg+xml,%3Csvg%3E%3C/svg%3E')
    expect(payload.hairstyle_mode).toBeUndefined()
    expect(payload.headwear_mode).toBeUndefined()
  })

  it('detects manual hairstyle or headwear references as unsupported for try-on', () => {
    expect(window.isUnsupportedHeadRegionTryOnItem({
      category: 'hairstyle',
      name: 'Bucket hat reference',
      imageUrl: 'https://example.com/bucket-hat.jpg',
    })).toBe(true)
    expect(window.isUnsupportedHeadRegionTryOnItem({
      category: 'accessories',
      subCategory: 'hat',
      name: 'Bucket hat reference',
      imageUrl: 'https://example.com/bucket-hat.jpg',
    })).toBe(true)
    expect(window.isUnsupportedHeadRegionTryOnItem({
      category: 'accessories',
      subCategory: 'bag',
      name: 'Leather bag',
      imageUrl: 'https://example.com/bag.jpg',
    })).toBe(false)
  })

  it('does not turn manual hairstyle slot references into headwear replacement mode', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'hairstyle',
      name: 'Bucket hat reference',
      imageUrl: 'https://example.com/bucket-hat.jpg',
    }, 1, 'style_items', 'data:image/png;base64,hat')

    expect(payload.category).toBe('hairstyle')
    expect(payload.sub_category).toBeUndefined()
    expect(payload.hairstyle_mode).toBeUndefined()
    expect(payload.headwear_mode).toBeUndefined()
    expect(payload.image).toBe('data:image/png;base64,hat')
  })

  it('keeps manual hairstyle-only references out of special modes', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'hairstyle',
      name: 'Short haircut reference',
      imageUrl: 'https://example.com/short-hair.jpg',
    }, 1, 'style_items', 'data:image/png;base64,hair')

    expect(payload.category).toBe('hairstyle')
    expect(payload.sub_category).toBeUndefined()
    expect(payload.headwear_mode).toBeUndefined()
    expect(payload.hairstyle_mode).toBeUndefined()
  })
})
