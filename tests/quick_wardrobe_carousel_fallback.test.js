/**
 * File: quick_wardrobe_carousel_fallback.test.js
 * Purpose: Regression test for transient image failures in the quick history carousel.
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

describe('quick wardrobe carousel image fallback', () => {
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
        // Quick carousel only shows items that have been tried ("LỊCH SỬ ITEM ĐÃ THỬ")
        window.hasItemBeenTried = vi.fn(() => true);
        global.hasItemBeenTried = window.hasItemBeenTried;
        window.loadCachedFallback = vi.fn(async (img) => {
            img.style.display = 'none';
        });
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

    it('keeps the item mounted when the image cannot be loaded directly', async () => {
        window.renderQuickWardrobeCarousel();

        const card = document.querySelector('.quick-carousel-item');
        const img = card?.querySelector('img');

        img?.dispatchEvent(new Event('error'));
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(window.loadCachedFallback).toHaveBeenCalledTimes(1);
        expect(window.fetchImageViaBackground).toHaveBeenCalledWith(
            'https://origin.example.com/item.jpg',
            'https://shop.example.com/products/1'
        );
        expect(card?.style.display).not.toBe('none');
        expect(card?.title).toBe('Ảnh tạm thời không tải được');
    });
});
