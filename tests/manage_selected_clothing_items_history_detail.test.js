/**
 * File: manage_selected_clothing_items_history_detail.test.js
 * Purpose: Regression tests for the tried-item history detail modal.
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

describe('tried item history detail modal', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="clothing-history-grid"></div>';

        window.state = {
            modelImage: null,
            selectedItems: [],
            recentClothing: [{
                id: 'wardrobe-1',
                imageUrl: 'https://cdn.fitly.app/storage/user/item.jpg',
                originalUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                sourceUrl: 'https://shop.example.com/products/tee',
                category: 'top',
                name: 'Factory Tee',
                saved: true,
                tryCount: 3,
            }],
            results: [
                {
                    id: 'result-older',
                    imageUrl: 'https://cdn.fitly.app/results/older.jpg',
                    clothingUrls: ['https://shop.example.com/images/item.jpg?token=xyz'],
                    modelUrl: 'https://cdn.fitly.app/models/model-b.jpg',
                    timestamp: new Date('2026-03-20T10:00:00.000Z').getTime(),
                    gemsUsed: 2,
                    quality: 'standard',
                },
                {
                    id: 'result-newer',
                    imageUrl: 'https://cdn.fitly.app/results/newer.jpg',
                    clothingUrls: ['https://shop.example.com/images/item.jpg?token=abc'],
                    modelUrl: 'https://cdn.fitly.app/models/model-a.jpg',
                    timestamp: new Date('2026-03-25T10:00:00.000Z').getTime(),
                    gemsUsed: 4,
                    quality: 'hd',
                },
            ],
        };
        global.state = window.state;

        window.t = vi.fn((key, vars = {}) => vars.default || key);
        global.t = window.t;
        window.getCategoryLabel = vi.fn((category) => category === 'top' ? 'Áo' : category);
        global.getCategoryLabel = window.getCategoryLabel;
        window.getTimeAgo = vi.fn((timestamp) => {
            if (timestamp === new Date('2026-03-25T10:00:00.000Z').getTime()) return '7 ngày trước';
            return '12 ngày trước';
        });
        global.getTimeAgo = window.getTimeAgo;
        window.openImagePopup = vi.fn();
        global.openImagePopup = window.openImagePopup;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.cacheLocalUploadImages = vi.fn();
        global.cacheLocalUploadImages = window.cacheLocalUploadImages;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        delete window.__fitlyActiveClothingHistoryEntries;
        vi.restoreAllMocks();
    });

    it('collects matching try-on history across original and stored clothing URLs', () => {
        const entries = window.getTryOnHistoryForClothingItem(window.state.recentClothing[0]);

        expect(entries).toHaveLength(2);
        expect(entries[0].id).toBe('result-newer');
        expect(entries[1].id).toBe('result-older');
    });

    it('renders the history detail modal and previews a selected result', async () => {
        await window.openClothingItemHistoryDetail(window.state.recentClothing[0]);

        const modal = document.getElementById('clothing-history-detail-modal');
        const title = document.getElementById('item-history-detail-title');
        const stats = document.getElementById('item-history-detail-stats');
        const previewButtons = [...document.querySelectorAll('[data-history-action="preview"]')];

        expect(modal).not.toBeNull();
        expect(modal?.classList.contains('hidden')).toBe(false);
        expect(title?.textContent).toBe('Factory Tee');
        expect(stats?.textContent).toContain('Hiển thị 2/3 lượt gần nhất');
        expect(previewButtons).toHaveLength(2);
        expect(document.getElementById('item-history-detail-list')?.textContent).toContain('Mẫu');

        previewButtons[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(window.openImagePopup).toHaveBeenCalledWith('https://cdn.fitly.app/results/newer.jpg');
    });

    it('filters item history to the active model when one is selected', () => {
        window.state.modelImage = 'https://cdn.fitly.app/models/model-a.jpg';

        const entries = window.getTryOnHistoryForClothingItem(window.state.recentClothing[0]);

        expect(entries).toHaveLength(1);
        expect(entries[0].id).toBe('result-newer');
    });
});
