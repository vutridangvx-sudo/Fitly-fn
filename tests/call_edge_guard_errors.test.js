import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../background/auth_state_manager.js', () => ({
  forceRefreshToken: vi.fn(async () => 'refreshed-user-token'),
}))

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
  SUPABASE_AUTH_KEY: 'test-anon-key',
  SUPABASE_AUTH_URL: 'https://test.supabase.co',
}))

import { callEdgeWithRetry } from '../background/call_edge_with_retry.js'

describe('callEdgeWithRetry guard error passthrough', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('preserves guard metadata from edge JSON errors', async () => {
    const errorPayload = {
      error: 'ERROR_IMAGE',
      message: 'Kết quả trả về không hợp lệ (ảnh lỗi). Gems đã được hoàn lại.',
      tryon_id: 'tryon-guard-error',
      gems_remaining: 42,
      guard_debug: { entropy: 0.3, edgeDensity: 0.1 },
      guard_results: { error_image: 'failed' },
      warning_codes: ['ERROR_IMAGE_DETECTED'],
      signal: 'ENTROPY',
      refunded: true,
    }

    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 422,
      clone() {
        return this
      },
      json: async () => errorPayload,
      text: async () => JSON.stringify(errorPayload),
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
      errorCode: 'ERROR_IMAGE',
      message: errorPayload.message,
      tryon_id: 'tryon-guard-error',
      gems_remaining: 42,
      guard_debug: errorPayload.guard_debug,
      guard_results: errorPayload.guard_results,
      warning_codes: errorPayload.warning_codes,
      signal: 'ENTROPY',
      refunded: true,
    })
  })
})
