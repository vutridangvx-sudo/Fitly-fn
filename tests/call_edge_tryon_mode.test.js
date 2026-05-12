import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../background/auth_state_manager.js', () => ({
  forceRefreshToken: vi.fn(async () => 'refreshed-user-token'),
}))

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
  SUPABASE_AUTH_KEY: 'test-anon-key',
  SUPABASE_AUTH_URL: 'https://test.supabase.co',
}))

import { callEdgeWithRetry } from '../background/call_edge_with_retry.js'

describe('callEdgeWithRetry tryon mode passthrough', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    }))
  })

  it('sends tryon_mode to the edge function body', async () => {
    await callEdgeWithRetry({
      modelImage: 'data:image/jpeg;base64,model',
      clothingImages: [{ image: 'data:image/jpeg;base64,cloth' }],
      quality: 'standard',
      accessToken: 'user-token',
      tryOnMode: 'copy_outfit',
      bypassCache: true,
    })

    expect(global.fetch).toHaveBeenCalledTimes(1)
    const [, options] = global.fetch.mock.calls[0]
    const payload = JSON.parse(options.body)

    expect(payload.tryon_mode).toBe('copy_outfit')
    expect(payload.bypass_cache).toBe(true)
    expect(payload.provider_preference).toBe('openrouter')
    expect(payload.disable_provider_fallback).toBe(true)
    expect(payload.model_image).toContain('data:image/jpeg')
    expect(payload.clothing_images).toHaveLength(1)
  })

  it('keeps an explicit provider override', async () => {
    await callEdgeWithRetry({
      modelImage: 'data:image/jpeg;base64,model',
      clothingImages: [{ image: 'data:image/jpeg;base64,cloth' }],
      quality: 'standard',
      accessToken: 'user-token',
      providerPreference: 'replicate',
      bypassCache: true,
    })

    const [, options] = global.fetch.mock.calls[0]
    const payload = JSON.parse(options.body)

    expect(payload.provider_preference).toBe('replicate')
  })

  it('keeps an explicit fallback override', async () => {
    await callEdgeWithRetry({
      modelImage: 'data:image/jpeg;base64,model',
      clothingImages: [{ image: 'data:image/jpeg;base64,cloth' }],
      quality: 'standard',
      accessToken: 'user-token',
      providerPreference: 'openrouter',
      disableProviderFallback: false,
      bypassCache: true,
    })

    const [, options] = global.fetch.mock.calls[0]
    const payload = JSON.parse(options.body)

    expect(payload.provider_preference).toBe('openrouter')
    expect(payload.disable_provider_fallback).toBe(false)
  })

  it('surfaces raw 503 text when the edge gateway does not return JSON', async () => {
    const responseBody = 'upstream connect error or disconnect/reset before headers'
    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 503,
      clone() {
        return this
      },
      json: async () => {
        throw new Error('not json')
      },
      text: async () => responseBody,
      headers: {
        get: () => null,
      },
    }))

    await expect(callEdgeWithRetry({
      modelImage: 'data:image/jpeg;base64,model',
      clothingImages: [{ image: 'data:image/jpeg;base64,cloth' }],
      quality: 'standard',
      accessToken: 'user-token',
    })).rejects.toMatchObject({
      errorCode: 'HTTP_503',
      message: responseBody,
    })
  })
})
