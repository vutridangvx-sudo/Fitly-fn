/**
 * File: tests/message_routing.test.js
 * Purpose: Test message routing — verify all message types route to correct handlers
 * Layer: Testing
 *
 * Strategy: Mock all handler imports and verify handleMessage dispatches correctly.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mock all handler modules BEFORE importing message_routing ──

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    FEATURES: { USE_LOCAL_API: false, SYNC_TO_CLOUD: false },
    SUPABASE_AUTH_URL: 'https://test.supabase.co',
    SUPABASE_AUTH_KEY: 'test-key'
}))

vi.mock('../background/session_ready_gate.js', () => ({
    sessionReady: Promise.resolve()
}))

const mockHandlers = {
    handleGetAuthState: vi.fn(() => ({ authenticated: true })),
    handleEnableGuestMode: vi.fn(() => ({ success: true })),
    handleEmailLogin: vi.fn(() => ({ success: true })),
    handleEmailRegister: vi.fn(() => ({ success: true })),
    handleSocialLogin: vi.fn(() => ({ success: true })),
    handleStoreAuthToken: vi.fn(() => ({ success: true })),
    handleGoogleSignIn: vi.fn(() => ({ success: true })),
    handleAuthSuccess: vi.fn(() => ({ success: true })),
    handleLogout: vi.fn(() => ({ success: true })),
}

vi.mock('../background/auth_handlers.js', () => mockHandlers)
vi.mock('../background/auth_state_manager.js', () => ({
    forceRefreshToken: vi.fn(() => 'fresh-token')
}))
vi.mock('../background/fetch_image_proxy_bypass_cors.js', () => ({
    handleFetchImage: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/wardrobe_manager.js', () => ({
    handleAddToWardrobe: vi.fn(() => ({ success: true })),
    handleGetWardrobe: vi.fn(() => ({ success: true, items: [] })),
    handleUploadClothingToWardrobe: vi.fn(() => ({ success: true })),
    handleUpdateWardrobeItem: vi.fn(() => ({ success: true })),
    handleToggleWardrobeFavorite: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/recent_clothing_manager.js', () => ({
    handleGetRecentClothing: vi.fn(() => []),
    handleSaveRecentClothing: vi.fn(() => ({ success: true })),
    handleDeleteRecentClothing: vi.fn(() => ({ success: true })),
    handleSaveClothingToWardrobe: vi.fn(() => ({ success: true })),
    handleDeleteWardrobeItem: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/process_tryon.js', () => ({
    handleProcessTryOn: vi.fn(() => ({ success: true })),
    handleRefundGems: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/process_edit.js', () => ({
    handleEditImage: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/outfit_manager.js', () => ({
    handleSaveOutfit: vi.fn(() => ({ success: true })),
    handleGetOutfits: vi.fn(() => []),
    handleGetTryonHistory: vi.fn(() => []),
    handleDeleteOutfit: vi.fn(() => ({ success: true })),
    handleGetDeletedOutfits: vi.fn(() => []),
    handleRestoreOutfit: vi.fn(() => ({ success: true })),
    handlePermanentDeleteOutfit: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/user_model_manager.js', () => ({
    handleGetUserModels: vi.fn(() => []),
    handleAddUserModel: vi.fn(() => ({ success: true })),
    handleDeleteUserModel: vi.fn(() => ({ success: true })),
    handleSetDefaultModel: vi.fn(() => ({ success: true })),
    handleGetDefaultModel: vi.fn(() => null),
    handleSaveModelImage: vi.fn(() => ({ success: true })),
    handleGetModelImage: vi.fn(() => null),
}))
vi.mock('../background/settings_manager.js', () => ({
    handleUpdateSettings: vi.fn(() => ({ success: true })),
    handleGetSettings: vi.fn(() => ({}))
}))
vi.mock('../background/cloud_sync.js', () => ({
    syncToCloud: vi.fn(() => ({ success: true })),
    syncFromCloud: vi.fn(() => ({ success: true }))
}))
vi.mock('../background/payment_handlers.js', () => ({
    handleCheckPaymentStatus: vi.fn(() => ({ status: 'active' })),
    handleGetGemsBalance: vi.fn(() => ({ balance: 100 })),
    handleGetGemPackages: vi.fn(() => [])
}))

// Chrome storage session mock
global.chrome = {
    ...global.chrome,
    storage: {
        ...global.chrome?.storage,
        local: {
            get: vi.fn(() => Promise.resolve({})),
            set: vi.fn(() => Promise.resolve()),
            remove: vi.fn(() => Promise.resolve())
        },
        session: {
            get: vi.fn(() => Promise.resolve({})),
            set: vi.fn(() => Promise.resolve()),
            remove: vi.fn(() => Promise.resolve())
        }
    }
}

// Import AFTER mocks are set up
const { handleMessage } = await import('../background/message_routing.js')

describe('message_routing', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    // ── Auth routes ──
    describe('auth message routing', () => {
        it('routes GET_AUTH_STATE', async () => {
            const result = await handleMessage({ type: 'GET_AUTH_STATE' })
            expect(mockHandlers.handleGetAuthState).toHaveBeenCalled()
            expect(result).toEqual({ authenticated: true })
        })

        it('routes ENABLE_GUEST_MODE', async () => {
            await handleMessage({ type: 'ENABLE_GUEST_MODE' })
            expect(mockHandlers.handleEnableGuestMode).toHaveBeenCalled()
        })

        it('routes LOGOUT', async () => {
            await handleMessage({ type: 'LOGOUT' })
            expect(mockHandlers.handleLogout).toHaveBeenCalled()
        })

        it('routes EMAIL_LOGIN with data', async () => {
            const data = { email: 'test@example.com', password: '123456' }
            await handleMessage({ type: 'EMAIL_LOGIN', data })
            expect(mockHandlers.handleEmailLogin).toHaveBeenCalledWith(data)
        })

        it('routes EMAIL_REGISTER with data', async () => {
            const data = { email: 'new@example.com', password: 'abc123' }
            await handleMessage({ type: 'EMAIL_REGISTER', data })
            expect(mockHandlers.handleEmailRegister).toHaveBeenCalledWith(data)
        })

        it('routes GOOGLE_SIGN_IN', async () => {
            await handleMessage({ type: 'GOOGLE_SIGN_IN' })
            expect(mockHandlers.handleGoogleSignIn).toHaveBeenCalled()
        })
    })

    // ── Core feature routes ──
    describe('core feature routing', () => {
        it('routes PROCESS_TRYON', async () => {
            const { handleProcessTryOn } = await import('../background/process_tryon.js')
            await handleMessage({ type: 'PROCESS_TRYON', data: { imageUrl: 'test.jpg' } })
            expect(handleProcessTryOn).toHaveBeenCalledWith({ imageUrl: 'test.jpg' })
        })

        it('routes ADD_TO_WARDROBE', async () => {
            const { handleAddToWardrobe } = await import('../background/wardrobe_manager.js')
            await handleMessage({ type: 'ADD_TO_WARDROBE', data: { url: 'img.jpg' } })
            expect(handleAddToWardrobe).toHaveBeenCalledWith({ url: 'img.jpg' })
        })

        it('routes GET_WARDROBE', async () => {
            const { handleGetWardrobe } = await import('../background/wardrobe_manager.js')
            await handleMessage({ type: 'GET_WARDROBE', data: {} })
            expect(handleGetWardrobe).toHaveBeenCalled()
        })

        it('routes EDIT_IMAGE', async () => {
            const { handleEditImage } = await import('../background/process_edit.js')
            await handleMessage({ type: 'EDIT_IMAGE', data: { prompt: 'change color' } })
            expect(handleEditImage).toHaveBeenCalledWith({ prompt: 'change color' })
        })
    })

    // ── Gems & Payment ──
    describe('payment routing', () => {
        it('routes GET_GEMS_BALANCE', async () => {
            const result = await handleMessage({ type: 'GET_GEMS_BALANCE' })
            expect(result).toEqual({ balance: 100 })
        })

        it('routes REFUND_GEMS', async () => {
            // FIX (LOW #15): Updated to use correct param name (tryonId, not outfitId).
            const { handleRefundGems } = await import('../background/process_tryon.js')
            await handleMessage({ type: 'REFUND_GEMS', data: { tryonId: 'tryon-123' } })
            expect(handleRefundGems).toHaveBeenCalledWith({ tryonId: 'tryon-123' })
        })
    })

    // ── Storage routes (inline in message_routing) ──
    describe('storage routing', () => {
        it('routes IMAGE_SELECTED → stores in session', async () => {
            const result = await handleMessage({ type: 'IMAGE_SELECTED', imageUrl: 'https://img.com/dress.jpg' })
            expect(chrome.storage.session.set).toHaveBeenCalledWith(expect.objectContaining({
                pending_clothing_image: 'https://img.com/dress.jpg',
                pending_original_url: 'https://img.com/dress.jpg',
                pending_source_url: null
            }))
            expect(result).toEqual({ success: true })
        })

        it('routes GET_PENDING_IMAGE → retrieves and clears', async () => {
            chrome.storage.session.get.mockResolvedValue({
                pending_clothing_image: 'https://img.com/top.jpg',
                pending_source_url: 'https://shop.com/product'
            })
            const result = await handleMessage({ type: 'GET_PENDING_IMAGE' })
            expect(result.imageUrl).toBe('https://img.com/top.jpg')
            expect(result.sourceUrl).toBe('https://shop.com/product')
            expect(chrome.storage.session.remove).toHaveBeenCalled()
        })

        it('routes GET_PENDING_IMAGE → returns null when empty', async () => {
            chrome.storage.session.get.mockResolvedValue({})
            const result = await handleMessage({ type: 'GET_PENDING_IMAGE' })
            expect(result.imageUrl).toBeNull()
        })

        it('routes FETCH_IMAGE_FOR_CACHE through the robust image proxy', async () => {
            const { handleFetchImage } = await import('../background/fetch_image_proxy_bypass_cors.js')
            handleFetchImage.mockReturnValueOnce({
                success: true,
                dataUrl: 'data:image/webp;base64,proxied-image'
            })

            const result = await handleMessage({
                type: 'FETCH_IMAGE_FOR_CACHE',
                imageUrl: 'https://cdn.example.com/item.webp',
                referrer: 'https://shop.example.com/product'
            })

            expect(handleFetchImage).toHaveBeenCalledWith({
                imageUrl: 'https://cdn.example.com/item.webp',
                sourceUrl: 'https://shop.example.com/product'
            })
            expect(result).toEqual({
                success: true,
                base64: 'data:image/webp;base64,proxied-image',
                dataUrl: 'data:image/webp;base64,proxied-image'
            })
        })
    })

    // ── Unknown message ──
    describe('error handling', () => {
        it('returns error for unknown message type', async () => {
            const result = await handleMessage({ type: 'UNKNOWN_TYPE' })
            expect(result.success).toBe(false)
            expect(result.error).toContain('Unknown message type')
        })

        it('routes GET_SERVER_URL', async () => {
            const result = await handleMessage({ type: 'GET_SERVER_URL' })
            expect(result.url).toBe('https://test.supabase.co')
        })
    })

    // ── Sync routes ──
    describe('sync routing', () => {
        it('routes SYNC_TO_CLOUD', async () => {
            const { syncToCloud } = await import('../background/cloud_sync.js')
            await handleMessage({ type: 'SYNC_TO_CLOUD' })
            expect(syncToCloud).toHaveBeenCalled()
        })

        it('routes SYNC_FROM_CLOUD', async () => {
            const { syncFromCloud } = await import('../background/cloud_sync.js')
            await handleMessage({ type: 'SYNC_FROM_CLOUD' })
            expect(syncFromCloud).toHaveBeenCalled()
        })
    })
})
