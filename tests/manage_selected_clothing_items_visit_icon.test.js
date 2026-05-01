/**
 * File: manage_selected_clothing_items_visit_icon.test.js
 * Purpose: Keep product-link actions visually distinct from wishlist state.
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

function renderFixture() {
    document.body.innerHTML = `
        <div id="clothing-history-grid"></div>
        <button id="mix-match-toggle" type="button"></button>
        <div id="clothing-history-section" class="selection-section"></div>
        <div id="selected-items-bubbles" class="selected-items-bubbles"></div>
    `;
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('selected clothing product link action', () => {
    beforeEach(() => {
        renderFixture();

        window.state = {
            mixMatchMode: false,
            selectedCategory: 'top',
            selectedItems: [],
            recentClothing: [{
                id: 'item-1',
                imageUrl: 'https://example.com/item.jpg',
                sourceUrl: 'https://shop.example.com/p/1',
                category: 'top',
                name: 'Factory Tee',
                saved: false,
                tryCount: 0,
            }],
            clothingImage: null,
            clothingSourceUrl: null,
        };
        global.state = window.state;

        window.t = vi.fn((key) => {
            if (key === 'clothing_history.default_pose') return 'FRONT';
            if (key === 'clothing_history.select_tooltip') return 'Click để chọn';
            if (key === 'clothing_history.has_link_tooltip') return 'Có link sản phẩm';
            if (key === 'clothing_history.local_upload_tooltip') return 'Ảnh tải lên';
            if (key === 'clothing_history.quick_try_tooltip') return 'Thử ngay!';
            if (key === 'clothing_history.quick_try_button') return 'Thử';
            if (key === 'clothing_history.visit_product_page') return 'Xem sản phẩm';
            if (key === 'clothing_history.save_to_collection') return 'Lưu vào bộ sưu tập';
            if (key === 'delete') return 'Xóa';
            return key;
        });
        global.t = window.t;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.saveSelectedItems = vi.fn();
        global.saveSelectedItems = window.saveSelectedItems;
        window.cacheLocalUploadImages = vi.fn();
        global.cacheLocalUploadImages = window.cacheLocalUploadImages;

        loadModule();
        window.renderClothingHistory();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('renders the visit action with open_in_new instead of a cart glyph', () => {
        const visitBtn = document.querySelector('.visit-btn');

        expect(visitBtn).not.toBeNull();
        expect(visitBtn?.getAttribute('title')).toBe('Xem sản phẩm');
        expect(visitBtn?.querySelector('.material-symbols-outlined')?.textContent?.trim()).toBe('open_in_new');
        expect(visitBtn?.textContent).not.toContain('🛒');
    });
});
