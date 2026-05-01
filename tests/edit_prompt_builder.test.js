import { describe, expect, it } from 'vitest'

import {
  buildIsolatedEditPrompt,
  buildIsolatedEditPromptWithReference,
  resolveEditScope,
} from '../supabase/functions/lib/edit_prompt_builder.ts'

describe('edit_prompt_builder', () => {
  it('keeps identity, geometry, and background locked for non-scene edits', () => {
    const prompt = buildIsolatedEditPromptWithReference('change the clothing color to white', 'color')

    expect(resolveEditScope('change the clothing color to white')).toBe('color')
    expect(prompt).toContain('Do NOT regenerate a new person')
    expect(prompt).toContain('HEAD-TO-BODY ratio')
    expect(prompt).toContain('chest / bust / pectoral size')
    expect(prompt).toContain('hardhat, helmet, glasses, or safety gear')
    expect(prompt).toContain('BACKGROUND ABSOLUTE LOCK')
    expect(prompt).toContain('Do NOT move the person to a studio or new location')
    expect(prompt).toContain('Change only the garment color requested by the user')
  })

  it('switches to background-change mode only for scene edits', () => {
    const prompt = buildIsolatedEditPrompt('change background to a professional photography studio', 'scene')

    expect(resolveEditScope('change background to a professional photography studio')).toBe('scene')
    expect(prompt).toContain('BACKGROUND CHANGE MODE')
    expect(prompt).toContain('replace only the scene behind the person')
    expect(prompt).toContain('Keep the person\'s size in frame, floor contact, perspective, shadows, clothing, and body geometry unchanged')
    expect(prompt).toContain('Change only the environment behind the subject')
    expect(prompt).not.toContain('BACKGROUND ABSOLUTE LOCK')
  })
})
