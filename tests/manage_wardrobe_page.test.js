/**
 * File: manage_wardrobe_page.test.js
 * Purpose: Regression tests for wardrobe card actions and context menu clarity.
 *
 * NOTE: Tests updated to reflect current card design:
 * - Ownership is shown as an icon button (.clothing-ownership-toggle) with title attribute
 * - Direct toggle-ownership via icon button updates state and re-renders
 * - Context menu is invoked via showWardrobeContextMenu() function
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    more: 'Thêm',
    clothing: 'Trang phục',
    delete: 'Xóa',
    open_product: 'Xem sản phẩm',
    suggest_style: 'Phối đồ',
    currently_selected: 'Đang chọn',
    wardrobe_item_count: '1 món',
    delete_confirm: 'Xóa khỏi tủ đồ?',
    delete_clothing_message: 'Món đồ này sẽ bị xóa khỏi tủ đồ của bạn.',
    close: 'Hủy',
    'try_on_button.try_now': 'Thử đồ ngay',
    'clothing_history.select_tooltip': 'Click để chọn',
    'wardrobe_ownership.owned': 'Đã có',
    'wardrobe_ownership.not_owned': 'Muốn mua',
    'wardrobe_ownership.mark_owned': 'Đánh dấu là đã có',
    'wardrobe_ownership.mark_not_owned': 'Chuyển sang muốn mua',
    'wardrobe_ownership.toggled_owned': 'Đã đánh dấu là đã có',
    'wardrobe_ownership.toggled_not_owned': 'Đã chuyển sang muốn mua',
    'wardrobe_ownership.remove_from_wardrobe': 'Xóa khỏi tủ đồ',
};

function mountSidebarDom() {
    const parser = new DOMParser();
    const doc = parser.parseFromString(indexHtml, 'text/html');
    document.body.innerHTML = doc.body.innerHTML;
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('wardrobe page card cleanup', () => {
    beforeEach(async () => {
        mountSidebarDom();
        await chrome.storage.local.clear();
        chrome.runtime.sendMessage.mockReset();

        window.t = vi.fn((key) => translations[key] || key);
        global.t = window.t;
        window.getCategoryLabel = vi.fn((category) => category === 'top' ? 'Áo' : category);
        global.getCategoryLabel = window.getCategoryLabel;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.quickTryClothing = vi.fn(async () => {});
        global.quickTryClothing = window.quickTryClothing;
        window.handleStyleSuggestion = vi.fn();
        global.handleStyleSuggestion = window.handleStyleSuggestion;
        window.showCollectionPicker = vi.fn();
        global.showCollectionPicker = window.showCollectionPicker;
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
        window.openProductPage = vi.fn();
        global.openProductPage = window.openProductPage;
        window.showConfirmDialog = vi.fn(async () => true);
        global.showConfirmDialog = window.showConfirmDialog;
        window.loadCachedFallback = vi.fn();
        global.loadCachedFallback = window.loadCachedFallback;
        window.fetchImageViaBackground = vi.fn(async () => null);
        global.fetchImageViaBackground = window.fetchImageViaBackground;
        window._normalizeTrackedUrl = vi.fn((url) => url);
        global._normalizeTrackedUrl = window._normalizeTrackedUrl;

        window.state = {
            recentClothing: [{
                id: 'wardrobe-1',
                imageUrl: 'https://example.com/item.jpg',
                sourceUrl: 'https://shop.example.com/product',
                name: 'Factory Tee',
                category: 'top',
                is_owned: false,
                is_favorite: false,
            }],
            selectedItems: [],
            clothingImage: null,
            clothingSourceUrl: null,
        };
        global.state = window.state;

        loadModule();
        window.setupWardrobeGridDelegation();
        window.renderWardrobeGrid();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        document.getElementById('wardrobe-context-menu')?.remove();
        vi.restoreAllMocks();
    });

    it('renders ownership as an icon button with correct title for not-owned item', () => {
        const card = document.querySelector('.clothing-history-item');
        // Current design: ownership is an icon toggle button, not a text badge
        const ownershipBtn = card?.querySelector('[data-action="toggle-ownership"]');
        const visitBtn = card?.querySelector('[data-action="visit"]');

        // Not-owned item should have "Muốn mua" as the button title
        expect(ownershipBtn).not.toBeNull();
        expect(ownershipBtn?.title).toBe('Muốn mua');
        expect(ownershipBtn?.classList.contains('is-wishlist')).toBe(true);
        expect(ownershipBtn?.classList.contains('is-owned')).toBe(false);

        // Card should still have a visit (product link) button
        expect(visitBtn?.getAttribute('title')).toBe('Xem sản phẩm');
        expect(visitBtn?.querySelector('.material-symbols-outlined')?.textContent?.trim()).toBe('open_in_new');
    });

    it('shows the context menu with ownership and delete actions when showWardrobeContextMenu is called', () => {
        const fakeEvent = { clientX: 120, clientY: 180, stopPropagation: vi.fn() };
        window.showWardrobeContextMenu(fakeEvent, 'wardrobe-1', 'https://example.com/item.jpg');

        const items = [...document.querySelectorAll('#wardrobe-context-menu .wardrobe-ctx-item')];
        const actions = items.map((item) => item.getAttribute('data-action'));

        expect(actions).toEqual(['toggle-ownership', 'delete']);
        expect(items[1].textContent).toContain('Xóa khỏi tủ đồ');
    });

    it('updates ownership via direct icon button click and re-renders with new state', async () => {
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });

        const ownershipBtn = document.querySelector('[data-action="toggle-ownership"]');
        ownershipBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'UPDATE_WARDROBE_ITEM',
            data: { itemId: 'wardrobe-1', is_owned: true },
        });
        expect(window.state.recentClothing[0].is_owned).toBe(true);

        // After re-render, button title should reflect new owned state
        const updatedBtn = document.querySelector('[data-action="toggle-ownership"]');
        expect(updatedBtn?.title).toBe('Đã có');
        expect(window.showToast).toHaveBeenCalledWith('Đã đánh dấu là đã có', 'success');
    });
});
