import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'sidebar/css/mixmatch.css'), 'utf8')
const resultActions = readFileSync(resolve(process.cwd(), 'sidebar/modules/handle_result_actions.js'), 'utf8')

describe('inline result compare image fit', () => {
  it('uses contain fit for both compare panels to avoid zoom-cropping the result', () => {
    expect(css).toMatch(/\.slider-image-before\s*\{[\s\S]*?object-fit:\s*contain;/)
    expect(css).toMatch(/\.slider-image-after\s*\{[\s\S]*?object-fit:\s*contain;/)
    expect(css).toMatch(/\.slider-image-before\s*\{[\s\S]*?width:\s*100%;/)
    expect(css).toMatch(/\.slider-image-after\s*\{[\s\S]*?width:\s*100%;/)
    expect(css).toMatch(/\.slider-image-before\s*\{[\s\S]*?max-width:\s*100%;/)
    expect(css).toMatch(/\.slider-image-after\s*\{[\s\S]*?max-width:\s*100%;/)
    expect(css).toContain('object-position: center top;')
  })

  it('drives compare frame aspect ratio from the original model image', () => {
    expect(css).toContain('aspect-ratio: var(--compare-image-aspect-ratio, 3 / 4);')
    expect(resultActions).toContain('syncCompareFrameAspectRatio(modelImage)')
    expect(resultActions).toContain("slider.style.setProperty('--compare-image-aspect-ratio'")
  })
})
