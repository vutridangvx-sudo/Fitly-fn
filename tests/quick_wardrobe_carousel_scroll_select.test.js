/**
 * File: quick_wardrobe_carousel_scroll_select.test.js
 * Purpose: Regression tests for loading and selecting tried items from the quick carousel.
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

function makeRecentClothing(count) {
    return Array.from({ length: count }, (_, index) => ({
        id: `history-${index + 1}`,
        imageUrl: `https://cdn.example.com/item-${index + 1}.jpg`,
        originalUrl: `https://origin.example.com/item-${index + 1}.jpg`,
        sourceUrl: `https://shop.example.com/products/${index + 1}`,
        name: `History Item ${index + 1}`,
        category: index % 2 === 0 ? 'top' : 'bottom',
        saved: true,
    }));
}

describe('quick wardrobe carousel horizontal loading and selection', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div id="quick-wardrobe-section" class="quick-wardrobe-carousel-container hidden">
                <div id="quick-wardrobe-carousel"></div>
            </div>
        `;

        chrome.storage.local.get.mockReset();
        chrome.storage.local.get.mockResolvedValue({});

        window.t = vi.fn((key, vars = {}) => vars.default || key);
        global.t = window.t;
        window.hasItemBeenTried = vi.fn(() => true);
        global.hasItemBeenTried = window.hasItemBeenTried;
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
        window.scrollTo = vi.fn();

        window.state = {
            recentClothing: makeRecentClothing(28),
            selectedItems: [],
            clothingImage: null,
            clothingSourceUrl: null,
            modelImage: null,
            gemsBalance: 0,
            mixMatchMode: false,
        };
        global.state = window.state;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
        delete window.toggleClothingSelection;
        delete global.toggleClothingSelection;
    });

    it('loads more items when the carousel scrolls near the end', () => {
        window.renderQuickWardrobeCarousel();

        const carousel = document.getElementById('quick-wardrobe-carousel');
        expect(document.querySelectorAll('.quick-carousel-item')).toHaveLength(20);

        Object.defineProperty(carousel, 'clientWidth', { value: 320, configurable: true });
        Object.defineProperty(carousel, 'scrollWidth', { value: 960, configurable: true });
        carousel.scrollLeft = 620;
        carousel.dispatchEvent(new Event('scroll'));

        expect(document.querySelectorAll('.quick-carousel-item')).toHaveLength(28);
    });

    it('lets mouse dragging scroll the horizontal item strip', () => {
        window.renderQuickWardrobeCarousel();

        const carousel = document.getElementById('quick-wardrobe-carousel');
        carousel.scrollLeft = 0;

        carousel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 120 }));
        carousel.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 70 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

        expect(carousel.scrollLeft).toBeGreaterThan(0);
    });

    it('uses the shared selection flow so mix-match can add or replace by category', () => {
        const sharedSelect = vi.fn(() => true);
        window.toggleClothingSelection = sharedSelect;
        global.toggleClothingSelection = sharedSelect;
        window.state.mixMatchMode = true;

        window.renderQuickWardrobeCarousel();
        document.querySelector('.quick-carousel-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(sharedSelect).toHaveBeenCalledWith(expect.objectContaining({
            id: 'history-1',
            imageUrl: 'https://cdn.example.com/item-1.jpg',
            originalUrl: 'https://origin.example.com/item-1.jpg',
            category: 'top',
        }));
    });
});
