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

  it('passes through explicit headwear replacement mode for copy outfit requests', () => {
    const payload = window.buildTryOnPayloadItem({
      category: 'dress',
      name: 'Dubai Full Set',
      headwearMode: 'replace_reference',
    }, 0, 'copy_outfit', 'data:image/png;base64,ghi')

    expect(payload.headwear_mode).toBe('replace_reference')
    expect(payload.transfer_mode).toBe('full_outfit')
  })
})
