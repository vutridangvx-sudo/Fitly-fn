/**
 * File: handle_add_wardrobe_modal.test.js
 * Purpose: Regression tests for wardrobe modal naming fallbacks.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'handle_add_wardrobe_modal.js'),
    'utf-8'
);

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('handle_add_wardrobe_modal naming', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div id="wardrobe-category-modal" class="hidden">
                <button id="close-category-modal-btn"></button>
                <img id="category-modal-preview-img" />
                <div id="category-modal-img-placeholder" class="hidden"></div>
                <input id="category-modal-name" />
                <div id="wardrobe-quality-warning" class="hidden"></div>
                <div id="wardrobe-quality-warning-text"></div>
                <button id="wardrobe-quality-dismiss"></button>
                <button class="category-chip" data-category="dress"></button>
                <button id="confirm-add-wardrobe-btn">
                    <span class="material-symbols-outlined"></span>
                    <span>Lưu vào tủ đồ</span>
                </button>
            </div>
        `;

        window.t = vi.fn((key) => key);
        global.t = window.t;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        global.requestAnimationFrame = (cb) => cb();
        chrome.runtime.sendMessage.mockReset();

        loadModule();
        window.initAddWardrobeModal();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('derives a human-readable product name from the merchant product URL slug', () => {
        window.openAddWardrobeModal({
            imageUrl: 'https://cdn.example.com/kai-dress.jpg',
            pageUrl: 'https://misterzimi.com/products/kai-dress-in-dusty',
            sourceName: 'misterzimi.com',
            detectedCategory: 'dress',
            productTitle: '',
            altText: '',
        });

        expect(document.getElementById('category-modal-name')?.value).toBe('Kai Dress In Dusty');
    });

    it('keeps the modal open and shows a clear notice when the item already exists', async () => {
        chrome.runtime.sendMessage.mockResolvedValue({
            success: true,
            duplicate: true,
            item: {
                id: 'wardrobe-1',
                image_url: 'https://cdn.example.com/kai-dress.jpg',
            },
        });

        window.openAddWardrobeModal({
            imageUrl: 'https://cdn.example.com/kai-dress.jpg',
            pageUrl: 'https://misterzimi.com/products/kai-dress-in-dusty',
            sourceName: 'misterzimi.com',
            detectedCategory: 'dress',
            productTitle: '',
            altText: '',
            originalUrl: 'https://cdn.example.com/kai-dress.jpg',
        });

        document.getElementById('confirm-add-wardrobe-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(document.getElementById('wardrobe-category-modal')?.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('wardrobe-quality-warning')?.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('wardrobe-quality-warning-text')?.textContent).toContain('đã có trong tủ đồ');
        expect(window.showToast).toHaveBeenCalledWith(expect.stringContaining('đã có trong tủ đồ'), 'info');
        expect(document.getElementById('confirm-add-wardrobe-btn')?.disabled).toBe(false);
    });

    it('ignores the opening click on the backdrop before allowing outside-close', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-02T00:00:00Z'));

        window.openAddWardrobeModal({
            imageUrl: 'https://cdn.example.com/kai-dress.jpg',
            pageUrl: 'https://misterzimi.com/products/kai-dress-in-dusty',
            sourceName: 'misterzimi.com',
            detectedCategory: 'dress',
            productTitle: '',
            altText: '',
        });

        const modal = document.getElementById('wardrobe-category-modal');
        modal?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(modal?.classList.contains('hidden')).toBe(false);

        vi.setSystemTime(new Date('2026-04-02T00:00:00.500Z'));
        modal?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        vi.advanceTimersByTime(250);

        expect(modal?.classList.contains('hidden')).toBe(true);
    });
});
