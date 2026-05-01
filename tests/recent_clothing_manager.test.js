/**
 * File: recent_clothing_manager.test.js
 * Purpose: Regression tests for deleting wardrobe-backed recent clothing items.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    demoState: { recentClothing: [] },
}));

const mockGetAuthToken = vi.fn();
vi.mock('../background/auth_state_manager.js', () => ({
    getAuthToken: (...args) => mockGetAuthToken(...args),
}));

vi.mock('../background/image_compressor.js', () => ({
    createThumbnailBase64: vi.fn(),
}));

const mockHandleAddToWardrobe = vi.fn();
vi.mock('../background/wardrobe_manager.js', () => ({
    handleAddToWardrobe: (...args) => mockHandleAddToWardrobe(...args),
}));

const mockFrom = vi.fn();
vi.mock('../extension/config.js', () => ({
    supabase: {
        from: (...args) => mockFrom(...args),
    },
}));

import { handleDeleteRecentClothing, handleSaveClothingToWardrobe } from '../background/recent_clothing_manager.js';

describe('handleDeleteRecentClothing', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();
        mockGetAuthToken.mockResolvedValue('test-token');
    });

    it('deletes legacy truncated cached records by matching the original full data URL', async () => {
        const fullDataUrl = `data:image/png;base64,${'C'.repeat(1200)}`;
        const legacyTruncatedUrl = `${fullDataUrl.substring(0, 500)}...`;

        await chrome.storage.local.set({
            user: { id: 'user-123' },
            recent_clothing: [
                {
                    id: 'clothing-1',
                    imageUrl: fullDataUrl,
                    originalUrl: fullDataUrl,
                },
            ],
            demo_wardrobe: [],
        });

        const directMatchIn = vi.fn().mockResolvedValue({ data: [], error: null });
        const directMatchSelect = vi.fn().mockReturnValue({ in: directMatchIn });

        const legacyCachedEqStorage = vi.fn().mockResolvedValue({
            data: [
                { id: 'db-legacy-1', image_url: legacyTruncatedUrl, storage_type: 'cached' },
            ],
            error: null,
        });
        const legacyCachedEqUser = vi.fn().mockReturnValue({ eq: legacyCachedEqStorage });
        const legacyCachedSelect = vi.fn().mockReturnValue({ eq: legacyCachedEqUser });

        const deleteByIds = vi.fn().mockResolvedValue({ error: null });
        const deleteQuery = vi.fn().mockReturnValue({ in: deleteByIds });

        let callCount = 0;
        mockFrom.mockImplementation(() => {
            callCount += 1;
            if (callCount === 1) return { select: directMatchSelect };
            if (callCount === 2) return { select: legacyCachedSelect };
            return { delete: deleteQuery };
        });

        const result = await handleDeleteRecentClothing({
            clothingId: 'clothing-1',
            imageUrl: fullDataUrl,
        });

        expect(result.success).toBe(true);
        expect(result.dbDeleted).toBe(true);
        expect(deleteByIds).toHaveBeenCalledWith('id', ['db-legacy-1']);

        const storage = await chrome.storage.local.get([
            'recent_clothing',
            'fitly_deleted_wardrobe_urls',
        ]);
        expect(storage.recent_clothing).toEqual([]);
        expect(storage.fitly_deleted_wardrobe_urls).toContain(fullDataUrl);
    });
});

describe('handleSaveClothingToWardrobe', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();
        mockHandleAddToWardrobe.mockResolvedValue({
            success: true,
            duplicate: true,
            item: {
                id: 'wardrobe-1',
                image_url: 'https://cdn.fitly.app/storage/item.jpg',
                source_url: 'https://shop.example.com/products/tee',
            },
        });
    });

    it('marks matching recent items as saved across image, original, and source URL variants', async () => {
        await chrome.storage.local.set({
            recent_clothing: [
                {
                    id: 'recent-web',
                    imageUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                    originalUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                    sourceUrl: 'https://shop.example.com/products/tee',
                    saved: false,
                },
                {
                    id: 'recent-storage',
                    imageUrl: 'https://cdn.fitly.app/storage/item.jpg',
                    originalUrl: 'https://shop.example.com/images/item.jpg?token=xyz',
                    sourceUrl: 'https://shop.example.com/products/tee',
                    saved: false,
                },
                {
                    id: 'recent-other',
                    imageUrl: 'https://shop.example.com/images/other.jpg',
                    originalUrl: 'https://shop.example.com/images/other.jpg',
                    sourceUrl: 'https://shop.example.com/products/other',
                    saved: false,
                },
            ],
        });

        const result = await handleSaveClothingToWardrobe({
            imageUrl: 'https://shop.example.com/images/item.jpg?token=abc',
            originalUrl: 'https://shop.example.com/images/item.jpg?token=abc',
            sourceUrl: 'https://shop.example.com/products/tee',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.duplicate).toBe(true);

        const storage = await chrome.storage.local.get('recent_clothing');
        const savedIds = storage.recent_clothing
            .filter((item) => item.saved === true)
            .map((item) => item.id);

        expect(savedIds).toContain('recent-web');
        expect(savedIds).toContain('recent-storage');
        expect(savedIds).not.toContain('recent-other');
    });
});
