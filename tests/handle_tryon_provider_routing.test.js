import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'

const SCRIPT_PATH = resolve(process.cwd(), 'sidebar/modules/handle_tryon_processing.js')

describe('sidebar try-on provider routing', () => {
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
    sendMessage = vi.fn().mockResolvedValue({
      success: false,
      errorCode: 'AUTH_EXPIRED',
      error: 'session expired',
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
    window.t = key => key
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

  it('defaults to Auto with provider fallback', async () => {
    await window.processTryOn()
    expect(sendMessage.mock.calls[0][0].data).toMatchObject({
      provider_preference: 'auto', disable_provider_fallback: false,
    })
  })

  it('honors a saved OpenRouter-only preference', async () => {
    window.chrome.storage.local = { get: vi.fn().mockResolvedValue({ fitly_provider_preference: 'openrouter' }) }
    await window.processTryOn()

    expect(sendMessage).toHaveBeenCalledTimes(1)
    const [{ type, data }] = sendMessage.mock.calls[0]

    expect(type).toBe('PROCESS_TRYON')
    expect(data.provider_preference).toBe('openrouter')
    expect(data.disable_provider_fallback).toBe(true)
  })

  it('filters AI hairstyle items out of mix-match try-on requests', async () => {
    window.state.mixMatchMode = true
    window.state.selectedItems = [
      {
        category: 'top',
        name: 'White shirt',
        imageUrl: 'data:image/png;base64,shirt',
      },
      {
        category: 'hairstyle',
        name: 'AI tự tạo kiểu tóc',
        imageUrl: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
        isAutoHairstyle: true,
        hairstyleMode: 'auto',
        hairstyle_mode: 'auto',
      },
    ]

    await window.processTryOn()

    expect(sendMessage).toHaveBeenCalledTimes(1)
    const [{ data }] = sendMessage.mock.calls[0]

    expect(data.tryon_mode).toBe('style_items')
    expect(data.bypass_cache).toBe(true)
    expect(data.clothing_images).toHaveLength(1)
    expect(data.clothing_images[0]).toMatchObject({
      category: 'top',
      image: 'data:image/png;base64,shirt',
    })
    expect(data.clothing_images.some(item => item.category === 'hairstyle')).toBe(false)
  })
})
