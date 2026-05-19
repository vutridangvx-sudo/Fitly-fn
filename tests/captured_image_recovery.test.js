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

async function flushAsyncWork() {
    await Promise.resolve();
    await Promise.resolve();
}

describe('handleIncomingCapturedClothingImage', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <main id="main-content" class="hidden"></main>
            <section id="wardrobe-section"></section>
        `;

        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });
        chrome.runtime.onMessage = {
            addListener: vi.fn(),
        };
        chrome.storage.session = {
            get: vi.fn().mockResolvedValue({}),
            remove: vi.fn().mockResolvedValue(),
        };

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

    it('does not toggle the same item back off when duplicate capture handlers share one picker result', async () => {
        let resolvePicker;
        const sharedPickerPromise = new Promise((resolve) => {
            resolvePicker = resolve;
        });

        window.resolveUsableImageForSidebar.mockResolvedValue({
            ok: true,
            displayUrl: 'data:image/jpeg;base64,proxied-image',
            via: 'proxy',
        });
        window.showQuickCategoryPicker = vi.fn(() => sharedPickerPromise);
        global.showQuickCategoryPicker = window.showQuickCategoryPicker;
        window.toggleClothingSelection = vi.fn((item) => {
            window.state.selectedItems.push(item);
        });
        global.toggleClothingSelection = window.toggleClothingSelection;

        const first = window.handleIncomingCapturedClothingImage({
            imageUrl: 'https://cdn.example.com/item.jpg',
            originalUrl: 'https://cdn.example.com/item.jpg',
            sourceUrl: 'https://shop.example.com/products/1',
            saveToHistory: false,
            trackRecentCapture: false,
        });

        const second = window.handleIncomingCapturedClothingImage({
            imageUrl: 'https://cdn.example.com/item.jpg',
            originalUrl: 'https://cdn.example.com/item.jpg',
            sourceUrl: 'https://shop.example.com/products/1',
            saveToHistory: false,
            trackRecentCapture: true,
        });

        resolvePicker({ category: 'top', isOwned: false });

        const [firstResult, secondResult] = await Promise.all([first, second]);

        expect(firstResult.success).toBe(true);
        expect(secondResult).toEqual({ success: false, skipped: 'dedup-after-picker' });
        expect(window.toggleClothingSelection).toHaveBeenCalledTimes(1);
        expect(window.state.selectedItems).toHaveLength(1);
    });

    it('clears matching pending context-menu image after direct capture succeeds', async () => {
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });
        chrome.storage.session.get.mockResolvedValue({
            pending_clothing_image: 'https://cdn.example.com/outfit.jpg',
            pending_original_url: 'https://cdn.example.com/outfit.jpg',
            pending_source_url: 'https://shop.example.com/products/outfit',
        });
        window.resolveUsableImageForSidebar.mockResolvedValue({
            ok: true,
            displayUrl: 'data:image/jpeg;base64,proxied-outfit',
            via: 'proxy',
        });
        window.showQuickCategoryPicker = vi.fn().mockResolvedValue({ category: 'outfit', isOwned: false });
        global.showQuickCategoryPicker = window.showQuickCategoryPicker;
        window.listenForMessages();

        const handler = chrome.runtime.onMessage.addListener.mock.calls[0][0];
        handler({
            type: 'CAPTURE_IMAGE',
            imageUrl: 'https://cdn.example.com/outfit.jpg',
            originalUrl: 'https://cdn.example.com/outfit.jpg',
            sourceUrl: 'https://shop.example.com/products/outfit',
            detectedCategory: null,
        });

        await flushAsyncWork();
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(window.toggleClothingSelection).toHaveBeenCalledWith(expect.objectContaining({
            category: 'outfit',
        }));
        expect(chrome.storage.session.remove).toHaveBeenCalledWith([
            'pending_clothing_image',
            'pending_source_url',
            'pending_original_url',
            'pending_detected_category',
        ]);
    });

    it('opens the wardrobe modal from direct message payload when the sidebar is already open', async () => {
        window.state.authenticated = true;
        window.listenForMessages();

        const handler = chrome.runtime.onMessage.addListener.mock.calls[0][0];
        const item = {
            imageUrl: 'data:image/jpeg;base64,web-item',
            originalUrl: 'https://shop.example.com/images/web-item.jpg',
            pageUrl: 'https://shop.example.com/products/web-item',
            detectedCategory: 'top',
            sourceName: 'shop.example.com',
        };

        handler({
            type: 'SHOW_WARDROBE_CATEGORY_MODAL',
            item,
        });
        await flushAsyncWork();

        expect(window.openAddWardrobeModal).toHaveBeenCalledWith(item);
        expect(chrome.storage.session.get).not.toHaveBeenCalled();
        expect(chrome.storage.session.remove).toHaveBeenCalledWith(['pending_wardrobe_item']);
    });
});
