/**
 * File: manage_selected_clothing_items_history_refresh.test.js
 * Purpose: Regression test for keeping the quick history carousel in sync.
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

describe('loadRecentClothing quick history sync', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div id="clothing-history-grid"></div>
            <section id="wardrobe-section" class="hidden"></section>
        `;

        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({
            success: true,
            items: [{
                id: 'history-1',
                imageUrl: 'https://example.com/item.jpg',
                originalUrl: 'https://example.com/item.jpg',
                sourceUrl: 'https://shop.example.com/item',
                category: 'top',
                name: 'History Tee',
                saved: false,
            }],
        });

        window.state = {
            authenticated: false,
            recentClothing: [],
            selectedItems: [],
            selectedCategory: 'top',
        };
        global.state = window.state;

        window.t = vi.fn((key, vars = {}) => vars.default || key);
        global.t = window.t;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.renderWardrobeGrid = vi.fn();
        global.renderWardrobeGrid = window.renderWardrobeGrid;
        window.renderQuickWardrobeCarousel = vi.fn();
        global.renderQuickWardrobeCarousel = window.renderQuickWardrobeCarousel;
        window.renderCreatedOutfitsList = vi.fn();
        global.renderCreatedOutfitsList = window.renderCreatedOutfitsList;
        window.cacheLocalUploadImages = vi.fn();
        global.cacheLocalUploadImages = window.cacheLocalUploadImages;
        window.fetchImageViaBackground = vi.fn();
        global.fetchImageViaBackground = window.fetchImageViaBackground;
        window.loadCachedFallback = vi.fn();
        global.loadCachedFallback = window.loadCachedFallback;

        loadModule();
        window.renderQuickWardrobeCarousel.mockClear();
        window.renderWardrobeGrid.mockClear();
        window.renderCreatedOutfitsList.mockClear();
        window.updateUI.mockClear();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('refreshes the quick wardrobe carousel after recent clothing reloads', async () => {
        const initialCarouselCalls = window.renderQuickWardrobeCarousel.mock.calls.length;
        await window.loadRecentClothing();

        expect(window.state.recentClothing).toHaveLength(1);
        expect(window.state.recentClothing[0].id).toBe('history-1');
        expect(window.renderQuickWardrobeCarousel).toHaveBeenCalledTimes(initialCarouselCalls + 1);
    });

    it('re-renders tried-state views after hydrating hidden ids and tried urls from storage', async () => {
        document.getElementById('wardrobe-section')?.classList.remove('hidden');
        chrome.storage.local.get.mockResolvedValue({
            hidden_clothing_ids: [],
            fitly_tried_clothing_urls: ['https://example.com/item.jpg'],
        });

        const initialCarouselCalls = window.renderQuickWardrobeCarousel.mock.calls.length;
        const initialWardrobeCalls = window.renderWardrobeGrid.mock.calls.length;
        const initialOutfitCalls = window.renderCreatedOutfitsList.mock.calls.length;
        const initialUiCalls = window.updateUI.mock.calls.length;
        await window.loadHiddenClothingIds();

        expect(window.renderQuickWardrobeCarousel).toHaveBeenCalledTimes(initialCarouselCalls + 1);
        expect(window.renderWardrobeGrid).toHaveBeenCalledTimes(initialWardrobeCalls + 1);
        expect(window.renderCreatedOutfitsList).toHaveBeenCalledTimes(initialOutfitCalls + 1);
        expect(window.updateUI).toHaveBeenCalledTimes(initialUiCalls + 1);
    });
});
