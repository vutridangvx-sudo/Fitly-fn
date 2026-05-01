import { describe, expect, it } from 'vitest'

import { buildProtectedEditRequest, resolveEditScope } from '../background/edit_request_builder.js'

describe('edit_request_builder', () => {
  it('locks identity, body geometry, and background for color edits', () => {
    const prompt = buildProtectedEditRequest('change the clothing color to white', 'color')

    expect(resolveEditScope('change the clothing color to white')).toBe('color')
    expect(prompt).toContain('Keep the exact same person identity')
    expect(prompt).toContain('Keep the same body geometry and proportions')
    expect(prompt).toContain('Keep the exact same background, location, objects, and composition')
    expect(prompt).toContain('Change only the garment color')
    expect(prompt.length).toBeLessThanOrEqual(500)
  })

  it('permits environment-only changes for scene edits without changing the subject', () => {
    const prompt = buildProtectedEditRequest('change background to an office', 'scene')

    expect(resolveEditScope('change background to an office')).toBe('scene')
    expect(prompt).toContain('Change only the background behind the person')
    expect(prompt).toContain('Do not change the subject or clothing while replacing the environment')
    expect(prompt).not.toContain('Keep the exact same background, location, objects, and composition')
    expect(prompt.length).toBeLessThanOrEqual(500)
  })
})
