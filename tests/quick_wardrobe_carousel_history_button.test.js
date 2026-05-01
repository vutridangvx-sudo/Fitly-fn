/**
 * File: quick_wardrobe_carousel_history_button.test.js
 * Purpose: Keep the quick wardrobe carousel wired to the tried-item detail modal.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'manage_wardrobe_page.js'),
    'utf-8'
);

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('quick wardrobe carousel history action', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div class="quick-wardrobe-carousel-container">
                <div id="quick-wardrobe-carousel"></div>
            </div>
        `;

        chrome.storage.local.get.mockReset();
        chrome.storage.local.get.mockResolvedValue({});

        window.t = vi.fn((key, vars = {}) => vars.default || key);
        global.t = window.t;
        window.hasItemBeenTried = vi.fn(() => true);
        global.hasItemBeenTried = window.hasItemBeenTried;
        window.openClothingItemHistoryDetail = vi.fn(async () => {});
        global.openClothingItemHistoryDetail = window.openClothingItemHistoryDetail;
        window.loadCachedFallback = vi.fn(async () => {});
        global.loadCachedFallback = window.loadCachedFallback;
        window.fetchImageViaBackground = vi.fn(async () => null);
        global.fetchImageViaBackground = window.fetchImageViaBackground;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.deleteClothingFromHistory = vi.fn();
        global.deleteClothingFromHistory = window.deleteClothingFromHistory;
        window.saveClothingToWardrobe = vi.fn();
        global.saveClothingToWardrobe = window.saveClothingToWardrobe;
        window.clearInlineResult = vi.fn();
        global.clearInlineResult = window.clearInlineResult;

        window.state = {
            recentClothing: [{
                id: 'history-1',
                imageUrl: 'https://cdn.example.com/item.jpg',
                originalUrl: 'https://origin.example.com/item.jpg',
                sourceUrl: 'https://shop.example.com/products/1',
                name: 'History Tee',
                category: 'top',
                saved: false,
            }],
            selectedItems: [],
            clothingImage: null,
            clothingSourceUrl: null,
            modelImage: null,
            gemsBalance: 0,
        };
        global.state = window.state;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('opens the tried-item history modal from the carousel shortcut', async () => {
        window.renderQuickWardrobeCarousel();

        const historyBtn = document.querySelector('.quick-carousel-history-btn');
        expect(historyBtn).not.toBeNull();

        historyBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(window.openClothingItemHistoryDetail).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'history-1' })
        );
    });
});
