/**
 * File: collection_manager.test.js
 * Purpose: Unit tests for collection_manager.js local-id resolution before DB insert
 * Layer: Testing
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const COLLECTION_UUID = '11111111-1111-4111-8111-111111111111';
const WARDROBE_UUID = '22222222-2222-4222-8222-222222222222';
const WARDROBE_UUID_2 = '33333333-3333-4333-8333-333333333333';
const OUTFIT_UUID = '44444444-4444-4444-8444-444444444444';
const OUTFIT_UUID_2 = '55555555-5555-4555-8555-555555555555';
const TRYON_HISTORY_UUID = '66666666-6666-4666-8666-666666666666';

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    MOCK_USER: { id: 'mock-user-123' },
}));

const mockGetAuthToken = vi.fn();
const mockIsDemoMode = vi.fn();
const mockIsGuestMode = vi.fn();
vi.mock('../background/auth_state_manager.js', () => ({
    getAuthToken: (...args) => mockGetAuthToken(...args),
    isDemoMode: (...args) => mockIsDemoMode(...args),
    isGuestMode: (...args) => mockIsGuestMode(...args),
}));

vi.mock('../background/debug_logger.js', () => ({
    log: vi.fn(),
}));

const mockHandleAddToWardrobe = vi.fn();
vi.mock('../background/wardrobe_manager.js', () => ({
    handleAddToWardrobe: (...args) => mockHandleAddToWardrobe(...args),
}));

const mockHandleSaveOutfit = vi.fn();
vi.mock('../background/outfit_manager.js', () => ({
    handleSaveOutfit: (...args) => mockHandleSaveOutfit(...args),
}));

const mockFrom = vi.fn();
vi.mock('../extension/config.js', () => ({
    supabase: {
        from: (...args) => mockFrom(...args),
    },
}));

import { handleAddToCollection } from '../background/collection_manager.js';

describe('handleAddToCollection', () => {
    let mockInsert;

    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();

        mockIsDemoMode.mockResolvedValue(false);
        mockIsGuestMode.mockResolvedValue(false);
        mockGetAuthToken.mockResolvedValue('test-token');
        mockHandleAddToWardrobe.mockReset();
        mockHandleSaveOutfit.mockReset();

        mockInsert = vi.fn().mockResolvedValue({ error: null });
        mockFrom.mockImplementation((table) => {
            if (table === 'collection_items') {
                return { insert: mockInsert };
            }
            throw new Error(`Unexpected table: ${table}`);
        });
    });

    it('maps local clothing ids to existing cached wardrobe UUIDs', async () => {
        await chrome.storage.local.set({
            recent_clothing: [
                {
                    id: 'clothing-123',
                    imageUrl: 'https://cdn.example.com/shirt.jpg',
                    originalUrl: 'https://cdn.example.com/shirt.jpg',
                    name: 'Blue Shirt',
                    category: 'top',
                },
            ],
            demo_wardrobe: [
                {
                    id: WARDROBE_UUID,
                    image_url: 'https://storage.fitly.app/users/shirt.png',
                    original_image_url: 'https://cdn.example.com/shirt.jpg',
                    name: 'Blue Shirt',
                    category: 'top',
                },
            ],
        });

        const result = await handleAddToCollection({
            collectionId: COLLECTION_UUID,
            itemId: 'clothing-123',
            itemType: 'clothing',
        });

        expect(result).toEqual({ success: true });
        expect(mockHandleAddToWardrobe).not.toHaveBeenCalled();
        expect(mockInsert).toHaveBeenCalledWith({
            collection_id: COLLECTION_UUID,
            item_id: WARDROBE_UUID,
            item_type: 'clothing',
        });
    });

    it('persists local clothing items before adding them to a collection', async () => {
        await chrome.storage.local.set({
            recent_clothing: [
                {
                    id: 'clothing-456',
                    imageUrl: 'https://cdn.example.com/tee.jpg',
                    originalUrl: 'https://cdn.example.com/tee.jpg',
                    sourceUrl: 'https://shop.example.com/tee',
                    name: 'Weekend Tee',
                },
            ],
        });

        mockHandleAddToWardrobe.mockResolvedValue({
            success: true,
            item: { id: WARDROBE_UUID_2 },
        });

        const result = await handleAddToCollection({
            collectionId: COLLECTION_UUID,
            itemId: 'clothing-456',
            itemType: 'clothing',
        });

        expect(result).toEqual({ success: true });
        expect(mockHandleAddToWardrobe).toHaveBeenCalledWith({
            image_url: 'https://cdn.example.com/tee.jpg',
            original_image_url: 'https://cdn.example.com/tee.jpg',
            source_url: 'https://shop.example.com/tee',
            name: 'Weekend Tee',
            category: 'other',
            storage_type: 'external',
            is_owned: undefined,
        });
        expect(mockInsert).toHaveBeenCalledWith({
            collection_id: COLLECTION_UUID,
            item_id: WARDROBE_UUID_2,
            item_type: 'clothing',
        });
    });

    it('uses saved outfit ids cached on local try-on results', async () => {
        await chrome.storage.local.set({
            fitly_results: [
                {
                    id: 42,
                    imageUrl: 'https://cdn.example.com/result.png',
                    outfitId: OUTFIT_UUID,
                    tryonHistoryId: TRYON_HISTORY_UUID,
                },
            ],
        });

        const result = await handleAddToCollection({
            collectionId: COLLECTION_UUID,
            itemId: '42',
            itemType: 'outfit',
        });

        expect(result).toEqual({ success: true });
        expect(mockHandleSaveOutfit).not.toHaveBeenCalled();
        expect(mockInsert).toHaveBeenCalledWith({
            collection_id: COLLECTION_UUID,
            item_id: OUTFIT_UUID,
            item_type: 'outfit',
        });
    });

    it('persists local outfits before adding them to a collection', async () => {
        await chrome.storage.local.set({
            fitly_results: [
                {
                    id: 7,
                    name: 'Outfit nhanh',
                    imageUrl: 'https://cdn.example.com/result-2.png',
                    sourceUrl: 'https://shop.example.com/look',
                    tryonHistoryId: TRYON_HISTORY_UUID,
                },
            ],
        });

        mockHandleSaveOutfit.mockResolvedValue({
            success: true,
            outfit: { id: OUTFIT_UUID_2 },
        });

        const result = await handleAddToCollection({
            collectionId: COLLECTION_UUID,
            itemId: '7',
            itemType: 'outfit',
        });

        expect(result).toEqual({ success: true });
        expect(mockHandleSaveOutfit).toHaveBeenCalledWith({
            name: 'Outfit nhanh',
            result_image_url: 'https://cdn.example.com/result-2.png',
            clothing_image_url: null,
            model_image_url: null,
            tryon_history_id: TRYON_HISTORY_UUID,
            source_url: 'https://shop.example.com/look',
            source_type: 'tryon',
        });
        expect(mockInsert).toHaveBeenCalledWith({
            collection_id: COLLECTION_UUID,
            item_id: OUTFIT_UUID_2,
            item_type: 'outfit',
        });
    });
});
