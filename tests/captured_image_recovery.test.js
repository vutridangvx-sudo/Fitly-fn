/**
 * File: captured_image_recovery.test.js
 * Purpose: Regression tests for validating captured clothing images before selection.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'message_listener.js'),
    'utf-8'
);

function loadModule() {
    delete window.handleIncomingCapturedClothingImage;
    window.eval(moduleCode);
}

describe('handleIncomingCapturedClothingImage', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <main id="main-content" class="hidden"></main>
            <section id="wardrobe-section"></section>
        `;

        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });

        window.state = {
            selectedItems: [],
            selectedCategory: 'top',
            activePopups: [],
        };
        global.state = window.state;

        window.t = vi.fn((key, vars = {}) => {
            if (key === 'captured_item') return 'Captured item';
            if (vars && typeof vars === 'object' && typeof vars.default === 'string') {
                return vars.default;
            }
            return key;
        });
        global.t = window.t;
        window.getCategoryLabel = vi.fn(() => 'Top');
        global.getCategoryLabel = window.getCategoryLabel;
        window.toggleClothingSelection = vi.fn();
        global.toggleClothingSelection = window.toggleClothingSelection;
        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.checkAuthState = vi.fn();
        global.checkAuthState = window.checkAuthState;
        window.renderResultThumbnails = vi.fn();
        global.renderResultThumbnails = window.renderResultThumbnails;
        window.loadRecentClothing = vi.fn();
        global.loadRecentClothing = window.loadRecentClothing;
        window.showAuthSection = vi.fn();
        global.showAuthSection = window.showAuthSection;
        window.checkPendingClothingImage = vi.fn();
        global.checkPendingClothingImage = window.checkPendingClothingImage;
        window.openAddWardrobeModal = vi.fn();
        global.openAddWardrobeModal = window.openAddWardrobeModal;
        window.closeWardrobe = vi.fn(() => {
            document.getElementById('wardrobe-section')?.classList.add('hidden');
            document.getElementById('main-content')?.classList.remove('hidden');
        });
        global.closeWardrobe = window.closeWardrobe;

        window.resolveUsableImageForSidebar = vi.fn();
        window.showImageErrorModal = vi.fn();
        window.startRegionCaptureSelection = vi.fn();
        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        delete window.handleIncomingCapturedClothingImage;
        vi.restoreAllMocks();
    });

    it('adds the captured item immediately when the sidebar can render it', async () => {
        window.resolveUsableImageForSidebar.mockResolvedValue({
            ok: true,
            displayUrl: 'data:image/jpeg;base64,proxied-image',
            via: 'proxy',
        });

        const result = await window.handleIncomingCapturedClothingImage({
            imageUrl: 'https://cdn.example.com/item.jpg',
            originalUrl: 'https://cdn.example.com/item.jpg',
            sourceUrl: 'https://shop.example.com/products/1',
            saveToHistory: true,
            trackRecentCapture: true,
        });

        expect(result.success).toBe(true);
        expect(window.showImageErrorModal).not.toHaveBeenCalled();
        expect(window.toggleClothingSelection).toHaveBeenCalledWith(expect.objectContaining({
            imageUrl: 'data:image/jpeg;base64,proxied-image',
            originalUrl: 'https://cdn.example.com/item.jpg',
            _originalUrl: 'https://cdn.example.com/item.jpg',
            sourceUrl: 'https://shop.example.com/products/1',
            category: 'top',
        }));
        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'SAVE_RECENT_CLOTHING',
            data: expect.objectContaining({
                imageUrl: 'https://cdn.example.com/item.jpg',
                originalUrl: 'https://cdn.example.com/item.jpg',
                sourceUrl: 'https://shop.example.com/products/1',
            })
        });
        expect(window.state._lastCapturedUrl).toBe('https://cdn.example.com/item.jpg');
        expect(window.closeWardrobe).toHaveBeenCalledTimes(1);
        expect(document.getElementById('wardrobe-section')?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('main-content')?.classList.contains('hidden')).toBe(false);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(window.loadRecentClothing).toHaveBeenCalledTimes(1);
    });

    it('shows recovery actions instead of auto-selecting when the captured image is not renderable', async () => {
        window.resolveUsableImageForSidebar.mockResolvedValue({
            ok: false,
            displayUrl: 'https://cdn.example.com/blocked.jpg',
            reason: 'error',
            via: 'direct',
        });

        const result = await window.handleIncomingCapturedClothingImage({
            imageUrl: 'https://cdn.example.com/blocked.jpg',
            originalUrl: 'https://cdn.example.com/blocked.jpg',
            sourceUrl: 'https://shop.example.com/products/blocked',
            saveToHistory: true,
            trackRecentCapture: true,
        });

        expect(result.success).toBe(false);
        expect(result.requiresManualRecovery).toBe(true);
        expect(window.toggleClothingSelection).not.toHaveBeenCalled();
        expect(window.showImageErrorModal).toHaveBeenCalledTimes(1);

        const [, modalOptions] = window.showImageErrorModal.mock.calls[0];
        const useAnywayAction = modalOptions.actions.find((action) => action.action === 'use-anyway');
        expect(useAnywayAction).toBeTruthy();

        useAnywayAction.onClick();

        expect(window.toggleClothingSelection).toHaveBeenCalledWith(expect.objectContaining({
            imageUrl: 'https://cdn.example.com/blocked.jpg',
            originalUrl: 'https://cdn.example.com/blocked.jpg',
            _originalUrl: 'https://cdn.example.com/blocked.jpg',
        }));
        expect(window.showToast).toHaveBeenCalledWith(
            'The image was added, but if the preview breaks use region selection for a more stable capture.',
            'warning'
        );
        expect(window.closeWardrobe).toHaveBeenCalledTimes(1);
        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'SAVE_RECENT_CLOTHING',
            data: expect.objectContaining({
                imageUrl: 'https://cdn.example.com/blocked.jpg',
                originalUrl: 'https://cdn.example.com/blocked.jpg',
            })
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(window.loadRecentClothing).toHaveBeenCalledTimes(1);
    });

    it('shows a toast instead of silently closing when the captured item is already selected', async () => {
        window.state.selectedItems = [
            {
                imageUrl: 'https://cdn.example.com/item.jpg',
                originalUrl: 'https://cdn.example.com/item.jpg',
                _originalUrl: 'https://cdn.example.com/item.jpg',
            }
        ];
        window.resolveUsableImageForSidebar.mockResolvedValue({
            ok: true,
            displayUrl: 'https://cdn.example.com/item.jpg',
            via: 'direct',
        });

        const result = await window.handleIncomingCapturedClothingImage({
            imageUrl: 'https://cdn.example.com/item.jpg',
            originalUrl: 'https://cdn.example.com/item.jpg',
            sourceUrl: 'https://shop.example.com/products/1',
            saveToHistory: false,
            trackRecentCapture: false,
        });

        expect(result).toEqual({ success: false, skipped: 'dedup' });
        expect(window.toggleClothingSelection).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(
            'Món đồ này đã có trong lựa chọn hiện tại rồi.',
            'info'
        );
    });
});
