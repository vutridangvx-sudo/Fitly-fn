/**
 * File: manage_selected_clothing_items_tried_state.test.js
 * Purpose: Regression tests for tried/untried detection across URL variants.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'manage_selected_clothing_items.js'),
    'utf-8'
);

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('selected clothing tried-state tracking', () => {
    beforeEach(() => {
        if (typeof global.resetMockStorage === 'function') {
            global.resetMockStorage();
        }

        document.body.innerHTML = '';

        window.state = {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
            selectedItems: [],
            recentClothing: [{
                id: 'wardrobe-1',
                imageUrl: 'https://cdn.fitly.app/storage/user/item.jpg',
                originalUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                category: 'top',
                name: 'Factory Tee',
            }],
            results: [{
                id: 'result-1',
                clothingUrls: ['https://shop.example.com/images/item.jpg?token=abc'],
                modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
            }],
            savedOutfitTryOnResults: [],
        };
        global.state = window.state;

        window.t = vi.fn((key) => key);
        global.t = window.t;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.renderClothingHistory = vi.fn();
        global.renderClothingHistory = window.renderClothingHistory;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.saveSelectedItems = vi.fn();
        global.saveSelectedItems = window.saveSelectedItems;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('treats a stored wardrobe URL as tried when result history only has the original image URL', () => {
        expect(window.hasItemBeenTried('https://cdn.fitly.app/storage/user/item.jpg')).toBe(true);
    });

    it('keeps a newly added wardrobe item marked as not tried until a try-on exists', () => {
        window.state.results = [];
        window.state.recentClothing = [{
            id: 'wardrobe-2',
            imageUrl: 'https://cdn.fitly.app/storage/user/new-item.jpg',
            originalUrl: 'https://shop.example.com/images/new-item.jpg',
            category: 'top',
            name: 'Fresh Tee',
        }];

        expect(window.hasItemBeenTried('https://cdn.fitly.app/storage/user/new-item.jpg')).toBe(false);
    });

    it('does not warn for a saved wardrobe item that has not been tried with the current model', () => {
        window.state.results = [];
        window.state.savedOutfitTryOnResults = [];
        window.state.recentClothing = [{
            id: 'wardrobe-2',
            imageUrl: 'https://cdn.fitly.app/storage/user/new-item.jpg',
            originalUrl: 'https://shop.example.com/images/new-item.jpg',
            category: 'bottom',
            name: 'Fresh Pants',
            saved: true,
        }];

        expect(window.shouldWarnBeforeRetryTryOn(window.state.recentClothing, {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
        })).toBe(false);
    });

    it('does not treat the same item as tried when the active model is different', () => {
        window.state.modelImage = 'https://cdn.fitly.app/models/model-b.jpg';

        expect(window.hasItemBeenTried('https://cdn.fitly.app/storage/user/item.jpg')).toBe(false);
    });

    it('stores explicit try markers per item-model combination', () => {
        window.state.results = [];

        window.markClothingAsTried(window.state.recentClothing[0], {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
        });

        expect(window.hasItemBeenTried('https://cdn.fitly.app/storage/user/item.jpg')).toBe(true);
        expect(window.hasItemBeenTried('https://cdn.fitly.app/storage/user/item.jpg', {
            modelImage: 'https://cdn.fitly.app/models/model-b.jpg',
        })).toBe(false);
        expect(chrome.storage.local.set).toHaveBeenCalledWith(expect.objectContaining({
            fitly_tried_tryon_contexts: [
                expect.objectContaining({
                    modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
                }),
            ],
        }));
    });

    it('blocks retrying the same item with the same model', () => {
        expect(window.shouldWarnBeforeRetryTryOn(window.state.recentClothing, {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
        })).toBe(true);
    });

    it('allows the same item to be tried with a different model', () => {
        expect(window.shouldWarnBeforeRetryTryOn(window.state.recentClothing, {
            modelImage: 'https://cdn.fitly.app/models/model-b.jpg',
        })).toBe(false);
    });

    it('treats matching saved outfit cache as duplicate even when try-on history is empty', () => {
        window.state.results = [];
        window.state.savedOutfitTryOnResults = [
            {
                id: 'saved-outfit-1',
                imageUrl: 'https://cdn.fitly.app/results/saved-outfit-1.jpg',
                clothingUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                clothingUrls: ['https://shop.example.com/images/item.jpg?token=abc'],
                modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
                source: 'tryon',
                timestamp: 300,
            },
        ];

        const info = window.getDuplicateTryOnSelectionInfo(window.state.recentClothing, {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
        });

        expect(info.isDuplicate).toBe(true);
        expect(info.existingResult?.id).toBe('saved-outfit-1');
    });

    it('ignores external outfit cache entries for duplicate blocking', () => {
        window.state.results = [];
        window.state.savedOutfitTryOnResults = [
            {
                id: 'external-outfit-1',
                imageUrl: 'https://cdn.fitly.app/results/external-outfit-1.jpg',
                clothingUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                clothingUrls: ['https://shop.example.com/images/item.jpg?token=abc'],
                modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
                source: 'external',
                timestamp: 300,
            },
        ];

        const info = window.getDuplicateTryOnSelectionInfo(window.state.recentClothing, {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
        });

        expect(info.isDuplicate).toBe(false);
    });

    it('returns the latest matching result for the current item-model selection', () => {
        window.state.results = [
            {
                id: 'result-old',
                clothingUrls: ['https://shop.example.com/images/item.jpg?token=abc'],
                modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
                timestamp: 100,
            },
            {
                id: 'result-new',
                clothingUrls: ['https://shop.example.com/images/item.jpg?token=abc'],
                modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
                timestamp: 200,
            },
        ];

        const info = window.getDuplicateTryOnSelectionInfo(window.state.recentClothing, {
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
        });

        expect(info.isDuplicate).toBe(true);
        expect(['selection_result', 'item_result']).toContain(info.reason);
        expect(info.existingResult?.id).toBe('result-new');
    });
});
