/**
 * File: wardrobe_filters_ui.test.js
 * Purpose: Regression tests for the compact wardrobe filters UI.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = dirname(fileURLToPath(import.meta.url));
const indexHtml = readFileSync(
    join(__dirname, '..', 'sidebar', 'index.html'),
    'utf-8'
);
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'manage_wardrobe_page.js'),
    'utf-8'
);

const translations = {
    clothing: 'Trang phục',
    currently_selected: 'Đang chọn',
    wardrobe_item_count: '{count} món',
    'clothing_history.select_tooltip': 'Click để chọn',
    'wardrobe_ownership.all': 'Tất cả',
    'wardrobe_ownership.owned': 'Đã có',
    'wardrobe_ownership.not_owned': 'Muốn mua',
    'try_on_button.try_now': 'Thử ngay',
    suggest_style: 'Phối đồ',
};

function mountSidebarDom() {
    const dom = new JSDOM(indexHtml);
    document.body.innerHTML = dom.window.document.body.innerHTML;
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('wardrobe compact filters ui', () => {
    beforeEach(async () => {
        mountSidebarDom();
        await chrome.storage.local.clear();
        chrome.runtime.sendMessage.mockReset();

        window.t = vi.fn((key, params) => {
            if (key === 'wardrobe_item_count') {
                return `${params?.count ?? 0} món`;
            }
            return translations[key] || key;
        });
        global.t = window.t;
        window.getCategoryLabel = vi.fn((category) => ({
            top: 'Áo',
            dress: 'Váy',
        }[category] || category));
        global.getCategoryLabel = window.getCategoryLabel;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.quickTryClothing = vi.fn(async () => {});
        global.quickTryClothing = window.quickTryClothing;
        window.toggleClothingSelection = vi.fn();
        global.toggleClothingSelection = window.toggleClothingSelection;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.renderClothingHistory = vi.fn();
        global.renderClothingHistory = window.renderClothingHistory;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.saveSelectedItems = vi.fn();
        global.saveSelectedItems = window.saveSelectedItems;
        window.hasItemBeenTried = vi.fn(() => false);
        global.hasItemBeenTried = window.hasItemBeenTried;
        // Filter changes re-render the grid on the next animation frame — run it synchronously
        vi.stubGlobal('requestAnimationFrame', (cb) => { cb(0); return 0; });

        window.state = {
            recentClothing: [
                {
                    id: 'owned-1',
                    imageUrl: 'https://example.com/owned.jpg',
                    sourceUrl: 'https://shop.example.com/owned',
                    name: 'Owned Tee',
                    category: 'top',
                    is_owned: true,
                    is_favorite: false,
                },
                {
                    id: 'wish-1',
                    imageUrl: 'https://example.com/wish.jpg',
                    sourceUrl: 'https://shop.example.com/wish',
                    name: 'Wishlist Dress',
                    category: 'dress',
                    is_owned: false,
                    is_favorite: false,
                },
            ],
            selectedItems: [],
            clothingImage: null,
            clothingSourceUrl: null,
        };
        global.state = window.state;

        loadModule();
        window.initWardrobe();
        window.renderWardrobeGrid();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('opens ownership filter as a vertical menu and filters the grid', () => {
        const filterBtn = document.getElementById('wardrobe-ownership-filter-btn');
        const menu = document.getElementById('wardrobe-ownership-menu');

        expect(filterBtn).toBeTruthy();
        expect(menu?.classList.contains('hidden')).toBe(true);

        filterBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(menu?.classList.contains('hidden')).toBe(false);

        const ownedOption = menu?.querySelector('[data-ownership="owned"]');
        ownedOption?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(menu?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('wardrobe-ownership-filter-label')?.textContent?.trim()).toBe('Đã có');
        expect(filterBtn?.classList.contains('is-active')).toBe(true);

        const cards = document.querySelectorAll('.clothing-history-item');
        expect(cards).toHaveLength(1);
        expect(cards[0]?.querySelector('.thumbnail-label')?.textContent?.trim()).toBe('Owned Tee');
    });

    it('treats wardrobe tried filter as any-model history instead of only the active model', () => {
        window.state.modelImage = 'https://example.com/models/model-b.jpg';
        window.hasItemBeenTried.mockImplementation((item, options = {}) => {
            const anyModel = Object.prototype.hasOwnProperty.call(options, 'modelImage') && options.modelImage === null;
            if (anyModel) {
                return item?.id === 'owned-1' || item?.id === 'wish-1';
            }

            return item?.id === 'owned-1';
        });

        const filterBtn = document.getElementById('wardrobe-ownership-filter-btn');
        const menu = document.getElementById('wardrobe-ownership-menu');

        filterBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(menu?.classList.contains('hidden')).toBe(false);

        const triedOption = menu?.querySelector('[data-ownership="tried"]');
        triedOption?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        const cards = [...document.querySelectorAll('.clothing-history-item')];
        expect(cards).toHaveLength(2);
        expect(cards.every((card) => card.classList.contains('was-tried'))).toBe(true);
    });

    it('keeps the smart header collapsed until the upward scroll is meaningful', () => {
        const wardrobeSection = document.getElementById('wardrobe-section');
        const wardrobeGrid = document.getElementById('wardrobe-grid');

        wardrobeGrid.scrollTop = 120;
        wardrobeGrid.dispatchEvent(new Event('scroll'));
        expect(wardrobeSection?.classList.contains('is-scrolling-down')).toBe(true);

        wardrobeGrid.scrollTop = 116;
        wardrobeGrid.dispatchEvent(new Event('scroll'));
        expect(wardrobeSection?.classList.contains('is-scrolling-down')).toBe(true);

        wardrobeGrid.scrollTop = 60;
        wardrobeGrid.dispatchEvent(new Event('scroll'));
        expect(wardrobeSection?.classList.contains('is-scrolling-down')).toBe(false);
    });
});
