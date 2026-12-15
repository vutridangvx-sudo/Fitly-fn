/**
 * File: wardrobe_manager.test.js
 * Purpose: Unit tests for wardrobe_manager.js — add, get, tombstone filtering
 * Layer: Testing
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock ENVIRONMENT_CONFIG
vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    MOCK_USER: { id: 'mock-user-123' },
    demoState: { outfits: [], gemsBalance: 100, wardrobe: [] },
    SUPABASE_AUTH_KEY: 'test-anon-key',
    SUPABASE_AUTH_URL: 'https://test.supabase.co',
}));

// Mock auth_state_manager
const mockGetAuthToken = vi.fn();
const mockIsDemoMode = vi.fn();
const mockIsGuestMode = vi.fn();
vi.mock('../background/auth_state_manager.js', () => ({
    getAuthToken: (...args) => mockGetAuthToken(...args),
    isDemoMode: (...args) => mockIsDemoMode(...args),
    isGuestMode: (...args) => mockIsGuestMode(...args),
}));

// Mock debug_logger
vi.mock('../background/debug_logger.js', () => ({
    log: vi.fn(),
}));

const mockHandleFetchImage = vi.fn();
vi.mock('../background/fetch_image_proxy_bypass_cors.js', () => ({
    handleFetchImage: (...args) => mockHandleFetchImage(...args),
}));

// Mock supabase client
const mockFrom = vi.fn();
const mockStorageFrom = vi.fn();
const mockSupabaseClient = {
    from: mockFrom,
    storage: {
        from: mockStorageFrom,
    },
};
vi.mock('../extension/config.js', () => ({
    supabase: {
        from: (...args) => mockFrom(...args),
        storage: {
            from: (...args) => mockStorageFrom(...args),
        },
    },
}));

// Mock image_compressor (hash utils for dedup)
const mockGenerateImageHash = vi.fn().mockReturnValue('string-hash-abc123');
const mockGeneratePixelHash = vi.fn().mockResolvedValue('pixel-hash-abc123');
vi.mock('../background/image_compressor.js', () => ({
    generateImageHash: (...args) => mockGenerateImageHash(...args),
    generatePixelHash: (...args) => mockGeneratePixelHash(...args),
    createThumbnailBase64: vi.fn().mockResolvedValue('data:image/jpeg;base64,thumb'),
}));

import { handleAddToWardrobe, handleGetWardrobe, handleUploadClothingToWardrobe } from '../background/wardrobe_manager.js';
import { demoState } from '../background/ENVIRONMENT_CONFIG.js';

describe('handleAddToWardrobe', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();
        demoState.wardrobe = [];
        mockIsDemoMode.mockResolvedValue(false);
        mockIsGuestMode.mockResolvedValue(false);
        mockHandleFetchImage.mockReset();
        mockStorageFrom.mockReset();
    });

    it('blocks guest users from adding', async () => {
        mockIsDemoMode.mockResolvedValue(true);
        mockIsGuestMode.mockResolvedValue(true);

        const result = await handleAddToWardrobe({
            image_url: 'https://img.com/shirt.jpg',
            category: 'top',
        });

        expect(result.success).toBe(false);
        expect(result.requireLogin).toBe(true);
    });

    it('adds item in demo mode', async () => {
        mockIsDemoMode.mockResolvedValue(true);
        mockIsGuestMode.mockResolvedValue(false);

        const result = await handleAddToWardrobe({
            image_url: 'https://img.com/shirt.jpg',
            name: 'Blue Shirt',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.item.name).toBe('Blue Shirt');
        expect(result.item.image_url).toBe('https://img.com/shirt.jpg');
    });

    it('detects duplicates in demo mode', async () => {
        mockIsDemoMode.mockResolvedValue(true);
        mockIsGuestMode.mockResolvedValue(false);

        await chrome.storage.local.set({
            demo_wardrobe: [
                { id: 'w-1', image_url: 'https://img.com/shirt.jpg', name: 'Existing' }
            ],
            demo_data_initialized: true,
        });

        const result = await handleAddToWardrobe({
            image_url: 'https://img.com/shirt.jpg',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Đã có');
    });

    it('routes outfit category to handleSaveOutfit', async () => {
        mockIsDemoMode.mockResolvedValue(true);
        mockIsGuestMode.mockResolvedValue(false);

        const result = await handleAddToWardrobe({
            image_url: 'https://img.com/outfit.jpg',
            category: 'outfit',
        });

        expect(result.savedAsOutfit).toBe(true);
    });

    it('adds to Supabase when authenticated', async () => {
        mockGetAuthToken.mockResolvedValue('test-token');
        await chrome.storage.local.set({ user: { id: 'user-123' } });

        // Mock supabase.from('wardrobe_items').select().eq().maybeSingle()
        const mockMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
        const mockEq = vi.fn().mockReturnValue({ maybeSingle: mockMaybeSingle });
        const mockSelect1 = vi.fn().mockReturnValue({ eq: mockEq });

        // Mock supabase.from('wardrobe_items').insert().select().single()
        const mockSingle = vi.fn().mockResolvedValue({
            data: { id: 'db-w-1', image_url: 'https://img.com/new.jpg', name: 'New Item', category: 'top' },
            error: null,
        });
        const mockSelect2 = vi.fn().mockReturnValue({ single: mockSingle });
        const mockInsert = vi.fn().mockReturnValue({ select: mockSelect2 });

        let callCount = 0;
        mockFrom.mockImplementation(() => {
            callCount++;
            if (callCount === 1) {
                // First call: select for dedup check
                return { select: mockSelect1 };
            }
            // Second call: insert
            return { insert: mockInsert };
        });

        const result = await handleAddToWardrobe({
            image_url: 'https://img.com/new.jpg',
            name: 'New Item',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.item.id).toBe('db-w-1');
    });

    it('uploads a stable snapshot for external web images before saving', async () => {
        mockGetAuthToken.mockResolvedValue('test-token');
        await chrome.storage.local.set({ user: { id: 'user-123' } });
        mockHandleFetchImage.mockResolvedValue({
            success: true,
            dataUrl: 'data:image/png;base64,c3RhYmxlLXNuYXBzaG90',
        });

        const mockUpload = vi.fn().mockResolvedValue({ data: { path: 'user-123/item.png' }, error: null });
        const mockGetPublicUrl = vi.fn().mockReturnValue({
            data: { publicUrl: 'https://storage.fitly.app/users/user-123/item.png' },
        });
        mockStorageFrom.mockReturnValue({
            upload: mockUpload,
            getPublicUrl: mockGetPublicUrl,
        });

        const mockSingle = vi.fn().mockResolvedValue({
            data: {
                id: 'db-w-stable',
                image_url: 'https://storage.fitly.app/users/user-123/item.png',
                name: 'Stable Item',
                category: 'top',
                source_url: 'https://shop.example.com/products/stable-item',
                storage_type: 'supabase',
            },
            error: null,
        });
        const mockSelect = vi.fn().mockReturnValue({ single: mockSingle });
        const mockInsert = vi.fn().mockReturnValue({ select: mockSelect });
        mockFrom.mockReturnValue({ insert: mockInsert });

        const result = await handleAddToWardrobe({
            image_url: 'https://cdn.example.com/item.jpg?token=expiring',
            original_image_url: 'https://cdn.example.com/item.jpg?token=expiring',
            source_url: 'https://shop.example.com/products/stable-item',
            name: 'Stable Item',
            category: 'top',
            storage_type: 'external',
        });

        expect(mockHandleFetchImage).toHaveBeenCalledWith({
            imageUrl: 'https://cdn.example.com/item.jpg?token=expiring',
            sourceUrl: 'https://shop.example.com/products/stable-item',
        });
        expect(mockUpload).toHaveBeenCalled();
        expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({
            image_url: 'https://storage.fitly.app/users/user-123/item.png',
            source_url: 'https://shop.example.com/products/stable-item',
            storage_type: 'supabase',
        }));
        expect(result.success).toBe(true);
        expect(result.item.image_url).toBe('https://storage.fitly.app/users/user-123/item.png');
    });

    it('detects duplicate via original_image_url in authenticated mode', async () => {
        mockGetAuthToken.mockResolvedValue('test-token');
        await chrome.storage.local.set({ user: { id: 'user-123' } });

        // First query (image_url check): no match
        const mockMaybeSingle1 = vi.fn().mockResolvedValue({ data: null, error: null });
        const mockEq1 = vi.fn().mockReturnValue({ maybeSingle: mockMaybeSingle1 });
        const mockSelect1 = vi.fn().mockReturnValue({ eq: mockEq1 });

        // Second query (original_image_url check): MATCH
        const existingItem = { id: 'existing-1', image_url: 'https://img.com/original.jpg', name: 'Existing' };
        const mockMaybeSingle2 = vi.fn().mockResolvedValue({ data: existingItem, error: null });
        const mockEq2 = vi.fn().mockReturnValue({ maybeSingle: mockMaybeSingle2 });
        const mockSelect2 = vi.fn().mockReturnValue({ eq: mockEq2 });

        let callCount = 0;
        mockFrom.mockImplementation(() => {
            callCount++;
            if (callCount === 1) return { select: mockSelect1 };
            return { select: mockSelect2 };
        });

        const result = await handleAddToWardrobe({
            image_url: 'https://img.com/resized.jpg',
            original_image_url: 'https://img.com/original.jpg',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.duplicate).toBe(true);
        expect(result.item.id).toBe('existing-1');
    });
});

// ==========================================
// handleUploadClothingToWardrobe — Duplicate Detection Tests
// ==========================================

describe('handleUploadClothingToWardrobe — duplicate detection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();
        demoState.wardrobe = [];
        mockIsDemoMode.mockResolvedValue(true);
        mockIsGuestMode.mockResolvedValue(false);
        mockGenerateImageHash.mockReturnValue('string-hash-abc123');
        mockGeneratePixelHash.mockResolvedValue(null); // fallback to string hash in test env
    });

    it('detects duplicate upload by hash in local cache (demo mode)', async () => {
        const testHash = 'string-hash-abc123';
        mockGenerateImageHash.mockReturnValue(testHash);

        // Pre-seed an item with the same hash
        await chrome.storage.local.set({
            demo_wardrobe: [
                { id: 'existing-1', image_url: 'data:image/png;base64,OLD', category: 'top', image_hash: testHash }
            ],
        });

        const result = await handleUploadClothingToWardrobe({
            base64Image: 'data:image/png;base64,SAME_IMAGE',
            name: 'Duplicate Shirt',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.duplicate).toBe(true);
        expect(result.item.id).toBe('existing-1');
    });

    it('allows upload when hash does NOT match existing items', async () => {
        mockGenerateImageHash.mockReturnValue('unique-hash-xyz');

        // Pre-seed with a DIFFERENT hash
        await chrome.storage.local.set({
            demo_wardrobe: [
                { id: 'existing-1', image_url: 'data:image/png;base64,OTHER', category: 'top', image_hash: 'different-hash' }
            ],
        });

        const result = await handleUploadClothingToWardrobe({
            base64Image: 'data:image/png;base64,NEW_IMAGE',
            name: 'New Shirt',
            category: 'top',
        });

        expect(result.success).toBe(true);
        expect(result.duplicate).toBeUndefined();
        expect(result.item.image_hash).toBe('unique-hash-xyz');
    });

    it('stores image_hash in newly created item', async () => {
        const expectedHash = 'store-this-hash';
        mockGenerateImageHash.mockReturnValue(expectedHash);

        const result = await handleUploadClothingToWardrobe({
            base64Image: 'data:image/png;base64,BRAND_NEW',
            name: 'Brand New Item',
            category: 'bottom',
        });

        expect(result.success).toBe(true);
        expect(result.item.image_hash).toBe(expectedHash);

        // Verify it's also in local storage
        const stored = await chrome.storage.local.get('demo_wardrobe');
        const savedItem = stored.demo_wardrobe.find(i => i.id === result.item.id);
        expect(savedItem.image_hash).toBe(expectedHash);
    });

    it('stores full base64 in cached fallback records when storage upload fails', async () => {
        mockIsDemoMode.mockResolvedValue(false);
        mockGetAuthToken.mockResolvedValue('test-token');
        await chrome.storage.local.set({ user: { id: 'user-123' } });

        const base64Image = `data:image/png;base64,${'A'.repeat(1200)}`;
        const originalFetch = global.fetch;
        global.fetch = vi.fn().mockResolvedValue({
            blob: vi.fn().mockResolvedValue(new Blob(['fallback'], { type: 'image/png' })),
        });
        mockGeneratePixelHash.mockResolvedValue('pixel-hash-fallback');

        const mockUpload = vi.fn().mockResolvedValue({
            data: null,
            error: { message: 'storage unavailable' },
        });
        mockStorageFrom.mockReturnValue({
            upload: mockUpload,
        });

        const mockSingle = vi.fn().mockResolvedValue({
            data: {
                id: 'db-cached-1',
                image_url: base64Image,
                name: 'Uploaded Item',
                category: 'top',
                storage_type: 'cached',
            },
            error: null,
        });
        const mockSelect = vi.fn().mockReturnValue({ single: mockSingle });
        const mockInsert = vi.fn().mockReturnValue({ select: mockSelect });
        mockFrom.mockReturnValue({ insert: mockInsert });

        try {
            const result = await handleUploadClothingToWardrobe({
                base64Image,
                name: 'Uploaded Item',
                category: 'top',
                storageType: 'cached',
            });

            expect(result.success).toBe(true);
            expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({
                image_url: base64Image,
                storage_type: 'cached',
                thumbnail_cached: true,
            }));

            const stored = await chrome.storage.local.get('demo_wardrobe');
            expect(stored.demo_wardrobe[0].image_url).toBe(base64Image);
        } finally {
            global.fetch = originalFetch;
        }
    });
});

describe('handleGetWardrobe', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage();
        demoState.wardrobe = [];
        mockIsDemoMode.mockResolvedValue(false);
        mockIsGuestMode.mockResolvedValue(false);
    });

    it('returns demo wardrobe in demo mode', async () => {
        mockIsDemoMode.mockResolvedValue(true);
        await chrome.storage.local.set({
            demo_wardrobe: [
                { id: 'w-1', image_url: 'https://img.com/1.jpg', category: 'top' },
                { id: 'w-2', image_url: 'https://img.com/2.jpg', category: 'bottom' },
            ],
            demo_data_initialized: true,
        });

        const result = await handleGetWardrobe();
        expect(result.success).toBe(true);
        expect(result.items).toHaveLength(2);
    });

    it('filters by category in demo mode', async () => {
        mockIsDemoMode.mockResolvedValue(true);
        await chrome.storage.local.set({
            demo_wardrobe: [
                { id: 'w-1', image_url: 'https://img.com/1.jpg', category: 'top' },
                { id: 'w-2', image_url: 'https://img.com/2.jpg', category: 'bottom' },
            ],
            demo_data_initialized: true,
        });

        const result = await handleGetWardrobe({ category: 'top' });
        expect(result.items).toHaveLength(1);
        expect(result.items[0].category).toBe('top');
    });

    it('returns local storage when not authenticated', async () => {
        mockGetAuthToken.mockResolvedValue(null);
        await chrome.storage.local.set({
            demo_wardrobe: [
                { id: 'w-local', image_url: 'https://img.com/local.jpg', category: 'top' }
            ],
        });

        const result = await handleGetWardrobe();
        expect(result.success).toBe(true);
        expect(result.items).toHaveLength(1);
    });

    it('fetches from Supabase when authenticated', async () => {
        mockGetAuthToken.mockResolvedValue('test-token');

        const mockOrder = vi.fn().mockReturnThis();
        const mockEqQuery = vi.fn().mockReturnThis();
        const mockSelectQuery = vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({
                data: [
                    { id: 'db-1', image_url: 'https://img.com/db1.jpg', category: 'top', created_at: '2024-01-01' }
                ],
                error: null,
            }),
        });

        mockFrom.mockReturnValue({ select: mockSelectQuery });

        const result = await handleGetWardrobe();
        expect(result.success).toBe(true);
    });

    it('filters tombstoned URLs from cloud data', async () => {
        mockGetAuthToken.mockResolvedValue('test-token');

        mockFrom.mockReturnValue({
            select: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({
                    data: [
                        { id: 'db-1', image_url: 'https://img.com/keep.jpg', category: 'top' },
                        { id: 'db-2', image_url: 'https://img.com/deleted.jpg', category: 'top' },
                    ],
                    error: null,
                }),
            }),
        });

        await chrome.storage.local.set({
            fitly_deleted_wardrobe_urls: ['https://img.com/deleted.jpg'],
        });

        const result = await handleGetWardrobe();
        expect(result.success).toBe(true);
        expect(result.items).toHaveLength(1);
        expect(result.items[0].image_url).toBe('https://img.com/keep.jpg');
    });

    it('keeps the full cached data URL when cloud data contains a legacy truncated fallback record', async () => {
        mockGetAuthToken.mockResolvedValue('test-token');

        const fullDataUrl = `data:image/png;base64,${'B'.repeat(1400)}`;
        const legacyTruncatedUrl = `${fullDataUrl.substring(0, 500)}...`;

        await chrome.storage.local.set({
            demo_wardrobe: [
                {
                    id: 'db-cached-legacy',
                    image_url: fullDataUrl,
                    original_image_url: 'https://shop.example.com/items/1',
                    category: 'top',
                    storage_type: 'cached',
                },
            ],
        });

        mockFrom.mockReturnValue({
            select: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({
                    data: [
                        {
                            id: 'db-cached-legacy',
                            image_url: legacyTruncatedUrl,
                            category: 'top',
                            storage_type: 'cached',
                            created_at: '2024-01-01T00:00:00.000Z',
                        },
                    ],
                    error: null,
                }),
            }),
        });

        const result = await handleGetWardrobe();
        expect(result.success).toBe(true);
        expect(result.items).toHaveLength(1);
        expect(result.items[0].image_url).toBe(fullDataUrl);
        expect(result.items[0].original_image_url).toBe('https://shop.example.com/items/1');

        const stored = await chrome.storage.local.get('demo_wardrobe');
        expect(stored.demo_wardrobe[0].image_url).toBe(fullDataUrl);
    });
});
