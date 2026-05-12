/**
 * File: outfit_slots_layout.test.js
 * Purpose: Regression tests for outfit slots markup and behavior.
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
    join(__dirname, '..', 'sidebar', 'modules', 'manage_outfit_slots.js'),
    'utf-8'
);

function slotMarkup(category, label, icon) {
    return `
        <div class="outfit-slot" data-slot-category="${category}">
            <button type="button" class="outfit-slot-btn" data-slot-category="${category}" title="${label}">
                <div class="outfit-slot-empty">
                    <span class="material-symbols-outlined slot-icon">${icon}</span>
                    <span class="material-symbols-outlined slot-plus">add</span>
                </div>
                <div class="outfit-slot-filled hidden">
                    <img class="slot-thumb" src="" alt="">
                    <div class="slot-thumb-stack hidden" aria-hidden="true"></div>
                    <div class="slot-count-badge hidden" aria-hidden="true"></div>
                    <div class="slot-change-overlay">
                        <span>Đổi</span>
                    </div>
                </div>
            </button>
            <button type="button" class="slot-remove-btn hidden" title="Bỏ chọn" aria-label="Bỏ chọn ${label}">
                <span class="material-symbols-outlined">close</span>
            </button>
            <span class="slot-label">${label}</span>
        </div>
    `;
}

function renderFixture() {
    document.body.innerHTML = `
        <div id="outfit-slots-grid" class="outfit-slots-grid">
            ${slotMarkup('top', 'Áo', 'checkroom')}
            ${slotMarkup('bottom', 'Quần', 'crop_square')}
            ${slotMarkup('dress', 'Váy', 'crown')}
            ${slotMarkup('outerwear', 'Áo khoác', 'checkroom')}
            ${slotMarkup('shoes', 'Giày', 'footprint')}
            ${slotMarkup('accessories', 'Phụ kiện', 'eyeglasses')}
            ${slotMarkup('hairstyle', 'Kiểu tóc', 'content_cut')}
        </div>
        <div id="outfit-slot-counter" class="outfit-slot-counter">
            <span id="outfit-slot-count">0</span>/7
        </div>
        <div id="slot-dropdown-panel" class="slot-dropdown-panel hidden"></div>
        <span id="slot-dropdown-title"></span>
        <button id="slot-dropdown-filter-btn" type="button"></button>
        <button id="slot-dropdown-upload-btn" type="button"></button>
        <button id="slot-dropdown-ai-hairstyle-btn" type="button" class="hidden"></button>
        <div id="slot-dropdown-items"></div>
        <div id="slot-dropdown-empty" class="hidden">
            <button class="slot-dropdown-upload-empty-btn" type="button"></button>
            <button class="slot-dropdown-ai-hairstyle-empty-btn hidden" type="button"></button>
        </div>
    `;
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('outfit slots layout regression', () => {
    beforeEach(() => {
        renderFixture();

        window.state = {
            selectedItems: [],
            recentClothing: [],
            clothingImage: null,
            clothingSourceUrl: null
        };
        global.state = window.state;

        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.getCategoryLabel = vi.fn(category => category);
        global.getCategoryLabel = window.getCategoryLabel;
        window.saveSelectedItems = vi.fn();
        global.saveSelectedItems = window.saveSelectedItems;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.toggleClothingSelection = vi.fn(item => {
            window.state.selectedItems.push(item);
            return true;
        });
        global.toggleClothingSelection = window.toggleClothingSelection;
        window.openUploadClothingModal = vi.fn();
        global.openUploadClothingModal = window.openUploadClothingModal;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('keeps all seven slots as direct grid children with standalone remove buttons', () => {
        // Parse the real index.html into the jsdom document (same origin, no SecurityError)
        const parser = new DOMParser();
        const doc = parser.parseFromString(indexHtml, 'text/html');
        const grid = doc.querySelector('#outfit-slots-grid');
        const slots = Array.from(grid.children).filter(el => el.classList.contains('outfit-slot'));

        expect(slots).toHaveLength(7);

        slots.forEach(slot => {
            const directChildren = Array.from(slot.children);
            const slotBtn = directChildren.filter(el => el.classList.contains('outfit-slot-btn'));
            const removeBtn = directChildren.filter(el => el.classList.contains('slot-remove-btn'));
            const labels = directChildren.filter(el => el.classList.contains('slot-label'));

            expect(slotBtn).toHaveLength(1);
            expect(removeBtn).toHaveLength(1);
            expect(labels).toHaveLength(1);
            expect(slotBtn[0].contains(removeBtn[0])).toBe(false);
        });
    });

    it('renders all slots empty by default with remove buttons hidden', () => {
        window.initOutfitSlots();

        document.querySelectorAll('.outfit-slot').forEach(slotEl => {
            expect(slotEl.querySelector('.outfit-slot-filled')?.classList.contains('hidden')).toBe(true);
            expect(slotEl.querySelector('.slot-remove-btn')?.classList.contains('hidden')).toBe(true);
        });
        expect(document.getElementById('outfit-slot-count')?.textContent).toBe('0');
    });

    it('shows the selected slot thumbnail and remove button for a filled slot', () => {
        window.state.selectedItems = [{
            id: 'top-1',
            imageUrl: 'https://example.com/top-shirt.jpg',
            name: 'Blue Shirt',
            category: 'top'
        }];

        window.initOutfitSlots();

        const topSlot = document.querySelector('.outfit-slot[data-slot-category="top"]');
        const topThumb = topSlot?.querySelector('.slot-thumb');
        const topFilled = topSlot?.querySelector('.outfit-slot-filled');
        const topRemove = topSlot?.querySelector('.slot-remove-btn');
        const bottomRemove = document.querySelector('.outfit-slot[data-slot-category="bottom"] .slot-remove-btn');

        expect(topThumb?.getAttribute('src')).toContain('top-shirt.jpg');
        expect(topFilled?.classList.contains('hidden')).toBe(false);
        expect(topRemove?.classList.contains('hidden')).toBe(false);
        expect(bottomRemove?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('outfit-slot-count')?.textContent).toBe('1');
    });

    it('renders accessory selections as a stacked slot with a count badge', () => {
        window.state.selectedItems = [
            {
                id: 'acc-1',
                imageUrl: 'https://example.com/glasses.jpg',
                name: 'Glasses',
                category: 'accessories',
                subCategory: 'eyewear',
            },
            {
                id: 'acc-2',
                imageUrl: 'https://example.com/watch.jpg',
                name: 'Watch',
                category: 'accessories',
                subCategory: 'watch',
            },
        ];

        window.initOutfitSlots();

        const accessorySlot = document.querySelector('.outfit-slot[data-slot-category="accessories"]');
        const accessoryThumb = accessorySlot?.querySelector('.slot-thumb');
        const accessoryStack = accessorySlot?.querySelector('.slot-thumb-stack');
        const accessoryBadge = accessorySlot?.querySelector('.slot-count-badge');
        const accessoryImages = accessoryStack?.querySelectorAll('img') || [];

        expect(accessoryThumb?.classList.contains('hidden')).toBe(true);
        expect(accessoryStack?.classList.contains('hidden')).toBe(false);
        expect(accessoryImages).toHaveLength(2);
        expect(accessoryBadge?.textContent).toBe('+2');
        expect(accessoryBadge?.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('outfit-slot-count')?.textContent).toBe('1');
    });

    it('removes a selected item without opening the dropdown panel', () => {
        window.state.selectedItems = [{
            id: 'top-1',
            imageUrl: 'https://example.com/top-shirt.jpg',
            name: 'Blue Shirt',
            category: 'top',
            sourceUrl: 'https://example.com/product'
        }];
        window.state.clothingImage = 'https://example.com/top-shirt.jpg';
        window.state.clothingSourceUrl = 'https://example.com/product';

        window.initOutfitSlots();

        const removeBtn = document.querySelector('.outfit-slot[data-slot-category="top"] .slot-remove-btn');
        removeBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        const topSlot = document.querySelector('.outfit-slot[data-slot-category="top"]');
        expect(window.state.selectedItems).toHaveLength(0);
        expect(topSlot?.querySelector('.outfit-slot-filled')?.classList.contains('hidden')).toBe(true);
        expect(topSlot?.querySelector('.slot-remove-btn')?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('slot-dropdown-panel')?.classList.contains('hidden')).toBe(true);
        expect(window.updateUI).toHaveBeenCalled();
    });

    it('removes all accessories from the accessory slot while preserving other categories', () => {
        window.state.selectedItems = [
            {
                id: 'top-1',
                imageUrl: 'https://example.com/top-shirt.jpg',
                name: 'Blue Shirt',
                category: 'top',
                sourceUrl: 'https://example.com/top',
            },
            {
                id: 'acc-1',
                imageUrl: 'https://example.com/glasses.jpg',
                name: 'Glasses',
                category: 'accessories',
                subCategory: 'eyewear',
            },
            {
                id: 'acc-2',
                imageUrl: 'https://example.com/watch.jpg',
                name: 'Watch',
                category: 'accessories',
                subCategory: 'watch',
            },
        ];
        window.state.clothingImage = 'https://example.com/top-shirt.jpg';
        window.state.clothingSourceUrl = 'https://example.com/top';

        window.initOutfitSlots();

        const removeBtn = document.querySelector('.outfit-slot[data-slot-category="accessories"] .slot-remove-btn');
        removeBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(window.state.selectedItems).toHaveLength(1);
        expect(window.state.selectedItems[0].category).toBe('top');
        expect(window.state.clothingImage).toBe('https://example.com/top-shirt.jpg');
        expect(document.querySelector('.outfit-slot[data-slot-category="accessories"] .outfit-slot-filled')?.classList.contains('hidden')).toBe(true);
    });

    it('clicking a slot opens the dropdown panel (slot-plus triggers dropdown, not upload modal directly)', () => {
        window.initOutfitSlots();

        const slotBtn = document.querySelector('.outfit-slot[data-slot-category="top"] .outfit-slot-btn');
        slotBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        // Current design: clicking a slot opens the dropdown — upload modal is accessed inside dropdown
        expect(document.getElementById('slot-dropdown-panel')?.classList.contains('hidden')).toBe(false);
        expect(window.openUploadClothingModal).not.toHaveBeenCalled();
    });

    it('shows an AI hairstyle option only for the hairstyle dropdown', () => {
        window.initOutfitSlots();

        window.openSlotDropdown('hairstyle');
        expect(document.getElementById('slot-dropdown-ai-hairstyle-btn')?.classList.contains('hidden')).toBe(false);
        expect(document.querySelector('.slot-dropdown-ai-hairstyle-empty-btn')?.classList.contains('hidden')).toBe(false);

        window.openSlotDropdown('top');
        expect(document.getElementById('slot-dropdown-ai-hairstyle-btn')?.classList.contains('hidden')).toBe(true);
        expect(document.querySelector('.slot-dropdown-ai-hairstyle-empty-btn')?.classList.contains('hidden')).toBe(true);
    });

    it('selects AI-generated hairstyle as a removable hairstyle slot item', () => {
        window.initOutfitSlots();
        window.openSlotDropdown('hairstyle');

        document.getElementById('slot-dropdown-ai-hairstyle-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(window.state.selectedItems).toHaveLength(1);
        expect(window.state.selectedItems[0]).toMatchObject({
            category: 'hairstyle',
            name: 'AI tự tạo kiểu tóc',
            isAutoHairstyle: true,
        });
        expect(window.state.selectedItems[0].imageUrl).toContain('data:image/svg+xml');
        expect(document.querySelector('.outfit-slot[data-slot-category="hairstyle"] .outfit-slot-filled')?.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('slot-dropdown-panel')?.classList.contains('hidden')).toBe(true);
    });
});
