import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../extension/config.js', () => ({
  supabase: {},
}))

vi.mock('../background/auth_state_manager.js', () => ({
  isDemoMode: vi.fn(async () => false),
  getAuthToken: vi.fn(async () => 'user-token'),
}))

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
  demoState: { gemsBalance: 50 },
  SUPABASE_AUTH_KEY: 'test-anon-key',
  SUPABASE_AUTH_URL: 'https://test.supabase.co',
}))

vi.mock('../background/recent_clothing_manager.js', () => ({
  handleSaveRecentClothing: vi.fn(async () => undefined),
}))

vi.mock('../background/image_compressor.js', () => ({
  COMPRESS_MAX_DIMENSION: 1024,
  COMPRESS_QUALITY: 0.85,
  blobToBase64: vi.fn(async () => 'data:image/jpeg;base64,compressed'),
  compressImageBlob: vi.fn(async blob => blob),
}))

vi.mock('../background/auth_handlers.js', () => ({
  isGuestMode: vi.fn(async () => false),
}))

vi.mock('../background/debug_logger.js', () => ({
  log: vi.fn(),
}))

vi.mock('../background/resolve_tryon_auth.js', () => ({
  resolveTryOnAuth: vi.fn(async () => ({ accessToken: 'user-token' })),
}))

vi.mock('../background/call_edge_with_retry.js', () => ({
  callEdgeWithRetry: vi.fn(async () => {
    const error = new Error('Kết quả không giữ đúng màu quần/váy tham chiếu. Gems đã được hoàn lại.')
    error.errorCode = 'GARMENT_COLOR_MISMATCH'
    error.tryon_id = 'tryon-fidelity-fail'
    error.gems_remaining = 37
    error.guard_results = { garment_fidelity: 'failed' }
    error.warning_codes = ['GARMENT_FIDELITY_REFINED']
    error.refunded = true
    throw error
  }),
}))

vi.mock('../background/upload_tryon_result.js', () => ({
  uploadAndPersistResult: vi.fn(async () => 'https://example.com/final.png'),
}))

import { handleProcessTryOn } from '../background/process_tryon.js'

describe('handleProcessTryOn guard error passthrough', () => {
  beforeEach(() => {
    global.chrome = {
      runtime: {
        getPlatformInfo: vi.fn(async () => ({})),
        sendMessage: vi.fn(async () => undefined),
      },
      storage: {
        session: {
          set: vi.fn(async () => undefined),
          remove: vi.fn(async () => undefined),
        },
      },
    }
  })

  it('returns guard metadata from typed edge errors', async () => {
    const response = await handleProcessTryOn({
      tryon_id: 'tryon-fidelity-fail',
      person_image: 'data:image/jpeg;base64,model',
      clothing_images: [{ image: 'data:image/jpeg;base64,cloth', category: 'bottom' }],
      quality: 'standard',
    })

    expect(response).toMatchObject({
      success: false,
      errorCode: 'GARMENT_COLOR_MISMATCH',
      tryon_id: 'tryon-fidelity-fail',
      gems_remaining: 37,
      guard_results: { garment_fidelity: 'failed' },
      warning_codes: ['GARMENT_FIDELITY_REFINED'],
      refunded: true,
    })
  })
})
