/**
 * File: user_model_manager.test.js
 * Purpose: Unit tests for user_model_manager.js fallback public model loading
 * Layer: Testing
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    demoState: {
        gemsBalance: 50,
        wardrobe: [],
        outfits: [],
        modelImage: null,
        recentClothing: [],
        userModels: [],
        defaultModelId: null,
    },
    SUPABASE_AUTH_KEY: 'test-anon-key',
    SUPABASE_AUTH_URL: 'https://test.supabase.co',
}));

const mockGetAuthToken = vi.fn();
const mockIsDemoMode = vi.fn();
vi.mock('../background/auth_state_manager.js', () => ({
    getAuthToken: (...args) => mockGetAuthToken(...args),
    isDemoMode: (...args) => mockIsDemoMode(...args),
}));

vi.mock('../background/image_compressor.js', () => ({
    compressImageBlob: vi.fn(),
    createThumbnailBase64: vi.fn(),
    generateImageHash: vi.fn(() => 'hash'),
    generatePixelHash: vi.fn(() => 'pixel-hash'),
    blobToBase64: vi.fn(),
    COMPRESS_MAX_DIMENSION: 1024,
    COMPRESS_QUALITY: 0.8,
}));

vi.mock('../background/debug_logger.js', () => ({
    log: vi.fn(),
}));

const mockFetch = vi.fn();
global.fetch = mockFetch;

import { handleGetUserModels } from '../background/user_model_manager.js';

describe('handleGetUserModels', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();
        mockFetch.mockReset();
        mockGetAuthToken.mockResolvedValue(null);
        mockIsDemoMode.mockResolvedValue(false);
    });

    it('returns packaged public model fallbacks in demo mode', async () => {
        mockIsDemoMode.mockResolvedValue(true);

        const result = await handleGetUserModels();

        expect(result.success).toBe(true);
        expect(result.models.length).toBeGreaterThan(0);
        expect(result.models.some(model => model.isPublic)).toBe(true);
        expect(result.models.some(model => (model.url || model.imageUrl) === '/assets/models/ai_generated/ai_male.png')).toBe(true);
    });

    it('uses packaged public model fallbacks without fetching legacy cloud public models', async () => {
        const result = await handleGetUserModels();

        expect(mockFetch).not.toHaveBeenCalled();
        expect(result.success).toBe(true);
        expect(result.models.some(model => model.isPublic)).toBe(true);
        expect(result.models.some(model => (model.url || model.imageUrl) === '/assets/models/ai_generated/ai_female.png')).toBe(true);
    });

    it('keeps uploaded models and appends packaged full-body public models for authenticated users', async () => {
        mockGetAuthToken.mockResolvedValue('token');
        await chrome.storage.local.set({
            user: {
                id: 'user-1',
            },
        });
        mockFetch
            .mockResolvedValueOnce({
                ok: true,
                json: async () => [
                    {
                        id: 'user-model-1',
                        image_url: 'https://cdn.example.com/user-model-1.jpg',
                        source: 'upload',
                        is_default: true,
                        created_at: '2026-04-28T10:00:00.000Z',
                    },
                ],
            })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => [],
            });

        const result = await handleGetUserModels();

        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(result.success).toBe(true);
        expect(result.models.some(model => model.id === 'user-model-1')).toBe(true);
        expect(result.models.some(model => (model.url || model.imageUrl) === '/assets/models/ai_generated/ai_male.png')).toBe(true);
        expect(result.defaultModelId).toBe('user-model-1');
    });

    it('respects hidden public model URLs when using packaged fallbacks', async () => {
        await chrome.storage.local.set({
            hidden_public_model_urls: ['/assets/models/ai_generated/ai_male.png'],
        });
        mockIsDemoMode.mockResolvedValue(true);

        const result = await handleGetUserModels();

        expect(result.models.some(model => (model.url || model.imageUrl) === '/assets/models/ai_generated/ai_male.png')).toBe(false);
        expect(result.models.some(model => (model.url || model.imageUrl) === '/assets/models/ai_generated/ai_female.png')).toBe(true);
    });
});
