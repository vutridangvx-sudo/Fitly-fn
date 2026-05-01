/**
 * File: manage_all_outfits_page.test.js
 * Purpose: Regression tests for the All Outfits grid context menu.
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
    join(__dirname, '..', 'sidebar', 'modules', 'manage_all_outfits_page.js'),
    'utf-8'
);

function mountSidebarDom() {
    const dom = new JSDOM(indexHtml);
    document.body.innerHTML = dom.window.document.body.innerHTML;
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('all outfits context menu', () => {
    beforeEach(() => {
        mountSidebarDom();
        window.t = vi.fn((key) => {
            if (key === 'all_outfits.continue_styling') return 'Phối tiếp';
            if (key === 'all_outfits.apply_reference_outfit') return 'Mặc outfit này';
            return '';
        });
        global.t = window.t;
        window.escapeHtml = vi.fn((value) => value);
        global.escapeHtml = window.escapeHtml;
        window.state = { results: [] };
        global.state = window.state;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        const menu = document.getElementById('ao-context-menu');
        menu?.remove();
        vi.restoreAllMocks();
    });

    it('shows only edit and delete actions in the more menu', () => {
        window.showOutfitContextMenu({ clientX: 120, clientY: 180 }, 'outfit-1');

        const items = [...document.querySelectorAll('#ao-context-menu .ao-ctx-item')];
        const actions = items.map((item) => item.getAttribute('data-action'));
        const labels = items.map((item) => item.textContent.replace(/\s+/g, ' ').trim());

        expect(actions).toEqual(['edit', 'delete']);
        expect(labels).toEqual(['edit Chỉnh sửa', 'delete Chuyển vào thùng rác']);
        expect(labels.join(' ')).not.toContain('Thử lại');
        expect(labels.join(' ')).not.toContain('Tải về');
    });

    it('renders the continue styling CTA and routes the click to the styling helper', async () => {
        chrome.runtime.sendMessage.mockImplementation(async ({ type }) => {
            if (type === 'GET_OUTFITS') {
                return {
                    success: true,
                    outfits: [{
                        id: 'outfit-1',
                        name: 'Factory Look',
                        result_image_url: 'https://example.com/outfit.jpg',
                        clothing_image_url: 'https://example.com/shirt.jpg',
                        model_image_url: 'https://example.com/model.jpg',
                        created_at: '2026-03-05T10:00:00.000Z',
                    }],
                };
            }

            if (type === 'GET_DELETED_OUTFITS') {
                return { success: true, outfits: [] };
            }

            return { success: true };
        });

        window.continueStylingFromOutfit = vi.fn(async () => true);
        global.continueStylingFromOutfit = window.continueStylingFromOutfit;

        await window.initOutfitsView();

        const btn = document.querySelector('.ao-qa-btn-main[data-action="continue-styling"]');
        expect(btn).not.toBeNull();
        expect(btn.textContent).toContain('Phối tiếp');

        btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await Promise.resolve();

        expect(window.continueStylingFromOutfit).toHaveBeenCalledWith(expect.objectContaining({
            id: 'outfit-1',
            name: 'Factory Look',
            imageUrl: 'https://example.com/outfit.jpg',
            clothingUrl: 'https://example.com/shirt.jpg',
            modelUrl: 'https://example.com/model.jpg',
        }));
    });

    it('renders imported web outfits with a copy-to-model CTA instead of style-more text', async () => {
        chrome.runtime.sendMessage.mockImplementation(async ({ type }) => {
            if (type === 'GET_OUTFITS') {
                return {
                    success: true,
                    outfits: [{
                        id: 'outfit-web-1',
                        name: 'Google Look',
                        result_image_url: 'https://example.com/google-look.jpg',
                        clothing_image_url: null,
                        model_image_url: null,
                        source_type: 'external',
                        created_at: '2026-03-05T10:00:00.000Z',
                    }],
                };
            }

            if (type === 'GET_DELETED_OUTFITS') {
                return { success: true, outfits: [] };
            }

            return { success: true };
        });

        await window.initOutfitsView();

        const btn = document.querySelector('.ao-qa-btn-main[data-action="continue-styling"]');
        expect(btn).not.toBeNull();
        expect(btn.textContent).toContain('Mặc outfit này');
        expect(btn.textContent).not.toContain('Phối tiếp');
        expect(btn.querySelector('.material-symbols-outlined')?.textContent).toContain('checkroom');
    });
});
