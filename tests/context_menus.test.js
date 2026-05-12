/**
 * File: context_menus.test.js
 * Purpose: Regression tests for preserving merchant source metadata from context-menu flows.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockInferCategoryFromUrl = vi.fn(() => 'top');

vi.mock('../background/infer_clothing_category_from_url.js', () => ({
    inferCategoryFromUrl: (...args) => mockInferCategoryFromUrl(...args),
}));

vi.mock('../background/debug_logger.js', () => ({
    log: vi.fn(),
}));

import { handleContextAddWardrobe, handleContextTryonImage } from '../background/context_menus.js';

describe('context menu merchant source handling', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        mockInferCategoryFromUrl.mockReset();
        mockInferCategoryFromUrl.mockReturnValue('top');

        chrome.sidePanel = {
            open: vi.fn().mockResolvedValue(undefined),
        };
        chrome.storage.session = {
            set: vi.fn().mockResolvedValue(undefined),
        };
        chrome.tabs = {
            sendMessage: vi.fn().mockResolvedValue(undefined),
        };
        chrome.runtime.sendMessage = vi.fn().mockResolvedValue(undefined);
        chrome.notifications = {
            create: vi.fn(),
        };
    });

    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('stores the merchant product URL instead of the Google results URL for add-to-wardrobe', async () => {
        const tab = { id: 7, windowId: 3 };

        await handleContextAddWardrobe({
            srcUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
            pageUrl: 'https://www.google.com/search?q=blue+tee',
            productUrl: 'https://shop.example.com/products/blue-tee',
            productTitle: 'Blue Tee Classic',
            altText: 'Blue Tee',
            nearbyText: 'shop.example.com',
        }, tab, true);

        expect(chrome.storage.session.set).toHaveBeenCalledWith({
            pending_wardrobe_item: expect.objectContaining({
                imageUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
                pageUrl: 'https://shop.example.com/products/blue-tee',
                sourceName: 'shop.example.com',
                productTitle: 'Blue Tee Classic',
                altText: 'Blue Tee',
                detectedCategory: 'top',
            })
        });

        await vi.advanceTimersByTimeAsync(500);
        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'SHOW_WARDROBE_CATEGORY_MODAL',
            item: expect.objectContaining({
                imageUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
                pageUrl: 'https://shop.example.com/products/blue-tee',
            }),
        }));
    });

    it('uses the merchant product URL as sourceUrl for try-on captures', async () => {
        const tab = { id: 9, windowId: 4 };

        await handleContextTryonImage({
            srcUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
            pageUrl: 'https://www.google.com/search?q=blue+tee',
            productUrl: 'https://shop.example.com/products/blue-tee',
            productTitle: 'Blue Tee Classic',
            altText: 'Blue Tee',
            nearbyText: 'shop.example.com',
        }, tab, true);

        expect(chrome.storage.session.set).toHaveBeenCalledWith({
            pending_clothing_image: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
            pending_original_url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
            pending_source_url: 'https://shop.example.com/products/blue-tee',
            pending_detected_category: 'top',
        });

        expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(9, expect.objectContaining({
            type: 'CAPTURE_IMAGE',
            sourceUrl: 'https://shop.example.com/products/blue-tee',
            detectedCategory: 'top',
        }));

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'CAPTURE_IMAGE',
            sourceUrl: 'https://shop.example.com/products/blue-tee',
            detectedCategory: 'top',
        }));
    });

    it('recovers the merchant product URL from Google imgrefurl when productUrl is missing', async () => {
        const tab = { id: 11, windowId: 5 };

        await handleContextAddWardrobe({
            srcUrl: 'https://www.google.com/imgres?imgurl=https%3A%2F%2Fcdn.example.com%2Fkai-dress.jpg&imgrefurl=https%3A%2F%2Fmisterzimi.com%2Fproducts%2Fkai-dress-in-dusty',
            pageUrl: 'https://www.google.com/search?q=kai+dress+in+dusty',
            productTitle: 'Kai Dress In Dusty',
            altText: '',
            nearbyText: 'Mister Zimi',
        }, tab, true);

        expect(chrome.storage.session.set).toHaveBeenCalledWith({
            pending_wardrobe_item: expect.objectContaining({
                pageUrl: 'https://misterzimi.com/products/kai-dress-in-dusty',
                sourceName: 'misterzimi.com',
                productTitle: 'Kai Dress In Dusty',
            })
        });
    });
});
