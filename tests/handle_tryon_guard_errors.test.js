import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'

const SCRIPT_PATH = resolve(process.cwd(), 'sidebar/modules/handle_tryon_processing.js')

describe('sidebar guard error handling', () => {
  let window
  let sendMessage
  const originalWindow = global.window
  const originalDocument = global.document

  beforeEach(() => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      runScripts: 'dangerously',
      url: 'https://example.com',
    })

    window = dom.window
    sendMessage = vi.fn(async message => {
      if (message.type === 'PROCESS_TRYON') {
        return {
          success: false,
          errorCode: 'ERROR_IMAGE',
          error: 'Kết quả trả về không hợp lệ (ảnh lỗi). Gems đã được hoàn lại.',
          tryon_id: 'tryon-error-image',
          gems_remaining: 49,
          refunded: true,
          guard_debug: { entropy: 0.2 },
          guard_results: { error_image: 'failed' },
        }
      }
      if (message.type === 'REFUND_GEMS') {
        throw new Error('sidebar must not request a second refund for backend-refunded guard errors')
      }
      return null
    })

    window.state = {
      modelImage: 'data:image/png;base64,model',
      selectedItems: [
        {
          category: 'top',
          name: 'Boxy tee',
          imageUrl: 'data:image/png;base64,cloth',
        },
      ],
      gemsBalance: 50,
      authenticated: true,
      clothingImage: 'data:image/png;base64,cloth',
      clothingSourceUrl: 'https://example.com/products/tee',
      results: [],
      tryonProcessing: false,
      locale: 'vi',
    }
    window.elements = {
      loadingProgressBar: { style: { width: '0' } },
      loadingText: null,
    }
    window.console = console
    window.t = (key, _localeOrOptions) => key
    window.showToast = vi.fn()
    window.updateUI = vi.fn()
    window.showLoading = vi.fn()
    window.setLoadingStage = vi.fn()
    window.updateProgress = vi.fn()
    window.showAuthExpiredOverlay = vi.fn()
    window.showErrorOverlay = vi.fn()
    window.showSuccessOverlay = vi.fn()
    window.refreshLoadingCancelButton = vi.fn()
    window.deepValidateBeforeTryOn = vi.fn().mockResolvedValue({ proceed: true })
    window.loadUserModels = vi.fn().mockResolvedValue(undefined)
    window.loadRecentClothing = vi.fn().mockResolvedValue(undefined)
    window.addResult = vi.fn()
    window.showResultInline = vi.fn()
    window.updateGalleryUI = vi.fn()
    window.fetchImageViaBackground = vi.fn().mockResolvedValue(null)
    window.getCategoryLabel = vi.fn(() => 'Áo')
    window._triedContextsReadyPromise = Promise.resolve()
    window.GEM_COST_STANDARD = 1
    window.MAX_SELECTED_ITEMS = 6
    Object.defineProperty(window, 'crypto', {
      value: {
        randomUUID: vi.fn(() => 'tryon-test-id'),
      },
      configurable: true,
    })

    global.window = window
    global.document = window.document
    global.state = window.state
    global.elements = window.elements
    global.t = window.t
    global.showToast = window.showToast
    global.updateUI = window.updateUI
    global.showLoading = window.showLoading
    global.setLoadingStage = window.setLoadingStage
    global.updateProgress = window.updateProgress
    global.showAuthExpiredOverlay = window.showAuthExpiredOverlay
    global.showErrorOverlay = window.showErrorOverlay
    global.showSuccessOverlay = window.showSuccessOverlay
    global.deepValidateBeforeTryOn = window.deepValidateBeforeTryOn
    global.loadUserModels = window.loadUserModels
    global.loadRecentClothing = window.loadRecentClothing
    global.addResult = window.addResult
    global.showResultInline = window.showResultInline
    global.updateGalleryUI = window.updateGalleryUI
    global.fetchImageViaBackground = window.fetchImageViaBackground
    global.getCategoryLabel = window.getCategoryLabel
    global.GEM_COST_STANDARD = window.GEM_COST_STANDARD
    global.MAX_SELECTED_ITEMS = window.MAX_SELECTED_ITEMS

    const chromeMock = {
      runtime: {
        sendMessage,
      },
      storage: {
        session: {
          set: vi.fn().mockResolvedValue(undefined),
          remove: vi.fn().mockResolvedValue(undefined),
          get: vi.fn().mockResolvedValue({}),
        },
      },
      tabs: {
        create: vi.fn(),
      },
    }
    window.chrome = chromeMock
    global.chrome = chromeMock

    window.eval(readFileSync(SCRIPT_PATH, 'utf8'))
  })

  afterEach(() => {
    global.window = originalWindow
    global.document = originalDocument
  })

  it('uses backend-refunded guard balance without requesting another refund', async () => {
    await window.processTryOn()

    expect(window.state.gemsBalance).toBe(49)
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sendMessage.mock.calls[0][0].type).toBe('PROCESS_TRYON')
    expect(window.showErrorOverlay).toHaveBeenCalledWith(
      true,
      'Kết quả trả về không hợp lệ (ảnh lỗi). Gems đã được hoàn lại.',
      expect.objectContaining({
        diagnostic: expect.stringContaining('ERROR_IMAGE'),
      }),
    )
  })
})
