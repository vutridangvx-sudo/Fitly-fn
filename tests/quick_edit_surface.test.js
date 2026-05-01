import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'

describe('quick edit surface', () => {
  it('exposes only the safe color-only quick edit UI', () => {
    const html = readFileSync(resolve(process.cwd(), 'sidebar/index.html'), 'utf8')
    const dom = new JSDOM(html)
    const { document } = dom.window

    const title = document.querySelector('.inline-edit-title')
    const caption = document.querySelector('.inline-edit-caption')
    const tabButtons = document.querySelectorAll('.edit-tab-btn')
    const panels = document.querySelectorAll('.edit-tab-panel')
    const colorButtons = document.querySelectorAll('.edit-tab-panel[data-panel="color"] .edit-suggestion-btn')

    expect(title?.textContent).toContain('Chỉnh nhanh')
    expect(caption?.textContent).toContain('giữ khuôn mặt')
    expect(tabButtons).toHaveLength(0)
    expect(panels).toHaveLength(1)
    expect(panels[0].getAttribute('data-panel')).toBe('color')
    expect(colorButtons.length).toBeGreaterThan(0)
  })
})
