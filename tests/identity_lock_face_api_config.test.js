import { afterEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../supabase/functions/lib/identity_lock_guard.ts'

async function loadIdentityGuardWithEnv(env) {
  vi.resetModules()
  globalThis.Deno = {
    env: {
      get: key => env[key],
    },
  }
  return import(MODULE_PATH)
}

describe('identity lock Face API config', () => {
  afterEach(() => {
    delete globalThis.Deno
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('defaults to Face++ and reports configured when both Face++ secrets exist', async () => {
    const module = await loadIdentityGuardWithEnv({
      FACEPP_API_KEY: 'facepp-key',
      FACEPP_API_SECRET: 'facepp-secret',
    })

    expect(module.readFaceApiConfig()).toMatchObject({
      provider: 'facepp',
      configured: true,
    })
    expect(module.isFaceApiConfigured()).toBe(true)
  })

  it('reports Azure configured only when key and endpoint exist', async () => {
    const module = await loadIdentityGuardWithEnv({
      FACE_API_PROVIDER: 'azure',
      AZURE_FACE_KEY: 'azure-key',
      AZURE_FACE_ENDPOINT: 'https://example.cognitiveservices.azure.com/',
    })

    expect(module.readFaceApiConfig()).toMatchObject({
      provider: 'azure',
      configured: true,
    })
    expect(module.isFaceApiConfigured()).toBe(true)
  })

  it('reports missing config when required provider secrets are absent', async () => {
    const module = await loadIdentityGuardWithEnv({
      FACE_API_PROVIDER: 'facepp',
      FACEPP_API_KEY: 'facepp-key',
    })

    expect(module.readFaceApiConfig()).toMatchObject({
      provider: 'facepp',
      configured: false,
    })
    expect(module.isFaceApiConfigured()).toBe(false)
  })

  it('accepts a sufficiently confident vision MATCH without requiring Face API', async () => {
    const module = await loadIdentityGuardWithEnv({})
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              verdict: 'MATCH',
              confidence: 0.8,
              reason: 'Same identity and body landmarks; only requested garment changed.',
            }),
          },
        }],
      }),
    })))

    const result = await module.verifyIdentityLock('openrouter-key', {
      originalPersonImageUrl: 'https://example.test/original.jpg',
      candidateResultImageUrl: 'https://example.test/result.jpg',
      requestedCategories: ['full_outfit'],
    })

    expect(result).toMatchObject({
      match: true,
      verdict: 'MATCH',
      confidence: 0.8,
      source: 'vision',
    })
  })
})
