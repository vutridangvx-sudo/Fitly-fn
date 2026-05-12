/**
 * File: manage_selected_clothing_items_hydration_race.test.js
 * Purpose: Guard against stale selectedItems hydration overwriting a newer runtime pick.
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

describe('selected items hydration race guard', () => {
    let resolveSelectedItemsGet;

    beforeEach(() => {
        if (typeof global.resetMockStorage === 'function') {
            global.resetMockStorage();
        }

        document.body.innerHTML = '<div id="clothing-history-grid"></div>';

        window.state = {
            mixMatchMode: false,
            selectedItems: [],
            selectedCategory: 'top',
            recentClothing: [],
            clothingImage: null,
            clothingSourceUrl: null,
            results: [],
            savedOutfitTryOnResults: [],
        };
        global.state = window.state;

        window.t = vi.fn((key, vars = {}) => vars.default || key);
        global.t = window.t;
        window.getCategoryLabel = vi.fn((category) => category);
        global.getCategoryLabel = window.getCategoryLabel;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.renderClothingHistory = vi.fn();
        global.renderClothingHistory = window.renderClothingHistory;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.renderWardrobeGrid = vi.fn();
        global.renderWardrobeGrid = window.renderWardrobeGrid;
        window.renderQuickWardrobeCarousel = vi.fn();
        global.renderQuickWardrobeCarousel = window.renderQuickWardrobeCarousel;
        window.renderCreatedOutfitsList = vi.fn();
        global.renderCreatedOutfitsList = window.renderCreatedOutfitsList;
        window.fetchImageViaBackground = vi.fn();
        global.fetchImageViaBackground = window.fetchImageViaBackground;
        window.cacheLocalUploadImages = vi.fn();
        global.cacheLocalUploadImages = window.cacheLocalUploadImages;
        window.loadCachedFallback = vi.fn();
        global.loadCachedFallback = window.loadCachedFallback;

        chrome.storage.local.get.mockReset();
        chrome.storage.local.set.mockReset();
        chrome.runtime.sendMessage.mockReset();

        chrome.storage.local.get.mockImplementation((keys) => {
            if (Array.isArray(keys) && keys.includes('selectedItems')) {
                return new Promise((resolve) => {
                    resolveSelectedItemsGet = resolve;
                });
            }
            return Promise.resolve({});
        });
        chrome.storage.local.set.mockResolvedValue();
        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({ success: true, items: [] });

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('keeps a newly selected item when stale storage hydration resolves later', async () => {
        const loadPromise = window.loadSelectedItems();

        window.toggleClothingSelection({
            id: 'capture-1',
            imageUrl: 'data:image/png;base64,new-pick',
            originalUrl: 'https://shop.example.com/images/new-pick.png',
            _originalUrl: 'https://shop.example.com/images/new-pick.png',
            category: 'top',
            sourceUrl: 'https://shop.example.com/products/new-pick',
            name: 'New pick',
        });

        resolveSelectedItemsGet({ selectedItems: [] });
        await loadPromise;

        expect(window.state.selectedItems).toHaveLength(1);
        expect(window.state.selectedItems[0]).toMatchObject({
            id: 'capture-1',
            imageUrl: 'data:image/png;base64,new-pick',
            category: 'top',
        });
        expect(window.state.clothingImage).toBe('data:image/png;base64,new-pick');
    });
});
