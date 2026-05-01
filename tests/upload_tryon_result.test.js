/**
 * File: upload_tryon_result.test.js
 * Purpose: Verify try-on results are enhanced before permanent upload
 * Layer: Testing
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    SUPABASE_AUTH_KEY: 'test-anon-key',
    SUPABASE_AUTH_URL: 'https://test.supabase.co',
}));

const mockGetAuthToken = vi.fn();
vi.mock('../background/auth_state_manager.js', () => ({
    getAuthToken: (...args) => mockGetAuthToken(...args),
}));

const mockEnhanceTryOnResult = vi.fn();
const mockCreateThumbnailBase64 = vi.fn();
vi.mock('../background/image_compressor.js', () => ({
    enhanceTryOnResult: (...args) => mockEnhanceTryOnResult(...args),
    createThumbnailBase64: (...args) => mockCreateThumbnailBase64(...args),
}));

vi.mock('../background/debug_logger.js', () => ({
    log: vi.fn(),
}));

import { uploadAndPersistResult } from '../background/upload_tryon_result.js';

describe('uploadAndPersistResult', () => {
    const publicUrl = 'https://cdn.supabase.co/storage/v1/object/public/tryon-results/user-1/tryon-1.jpg';
    let sourceBlob;
    let enhancedBlob;
    let uploadMock;
    let getPublicUrlMock;
    let fetchMock;

    beforeEach(async () => {
        vi.clearAllMocks();
        global.resetMockStorage();

        sourceBlob = new Blob(['source-image'], { type: 'image/webp' });
        enhancedBlob = new Blob(['enhanced-image'], { type: 'image/jpeg' });

        mockGetAuthToken.mockResolvedValue('mock-jwt-token');
        mockEnhanceTryOnResult.mockResolvedValue(enhancedBlob);
        mockCreateThumbnailBase64.mockResolvedValue('data:image/jpeg;base64,thumb');

        uploadMock = vi.fn().mockResolvedValue({ error: null });
        getPublicUrlMock = vi.fn().mockReturnValue({ data: { publicUrl } });

        const mockSupabase = global.getMockSupabase();
        mockSupabase.storage = {
            from: vi.fn(() => ({
                upload: uploadMock,
                getPublicUrl: getPublicUrlMock,
            })),
        };

        await chrome.storage.local.set({
            user: { id: 'user-1' },
        });

        fetchMock = vi.fn(async (url) => {
            if (url === 'https://temp.example/result.webp') {
                return {
                    blob: async () => sourceBlob,
                };
            }

            if (String(url).startsWith('https://test.supabase.co/rest/v1/tryon_history')) {
                return {
                    ok: true,
                    text: async () => '',
                };
            }

            throw new Error(`Unexpected fetch URL: ${url}`);
        });
        global.fetch = fetchMock;
    });

    it('enhances the try-on blob before uploading and saving the final URL', async () => {
        const result = await uploadAndPersistResult({
            tryonId: 'tryon-1',
            tempUrl: 'https://temp.example/result.webp',
        });

        expect(result).toBe(publicUrl);
        expect(mockEnhanceTryOnResult).toHaveBeenCalledWith(sourceBlob);
        expect(uploadMock).toHaveBeenCalledWith(
            'user-1/tryon-1.jpg',
            enhancedBlob,
            { contentType: 'image/jpeg', upsert: true }
        );
        expect(mockCreateThumbnailBase64).toHaveBeenCalledWith(enhancedBlob);

        const dbPatchCall = fetchMock.mock.calls.find(([url]) =>
            String(url).startsWith('https://test.supabase.co/rest/v1/tryon_history')
        );
        expect(dbPatchCall).toBeTruthy();
        expect(dbPatchCall[1].method).toBe('PATCH');
        expect(JSON.parse(dbPatchCall[1].body)).toEqual({ result_image_url: publicUrl });

        const thumbnails = await chrome.storage.local.get('tryon_thumbnails');
        expect(thumbnails.tryon_thumbnails['tryon-1']).toBe('data:image/jpeg;base64,thumb');
    });

    it('skips upload and keeps the temporary URL when auth context is missing', async () => {
        mockGetAuthToken.mockResolvedValue(null);

        const result = await uploadAndPersistResult({
            tryonId: 'tryon-1',
            tempUrl: 'https://temp.example/result.webp',
        });

        expect(result).toBe('https://temp.example/result.webp');
        expect(mockEnhanceTryOnResult).not.toHaveBeenCalled();
        expect(uploadMock).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
