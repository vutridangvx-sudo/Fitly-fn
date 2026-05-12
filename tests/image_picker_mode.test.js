/**
 * File: image_picker_mode.test.js
 * Purpose: Regression tests for picking the real product image under zoom/slider overlays.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const scriptCode = readFileSync(
    join(__dirname, '..', 'content_scripts', 'image_picker_mode.js'),
    'utf-8'
);

const originalCanvasGetContext = HTMLCanvasElement.prototype.getContext;
const originalCanvasToDataURL = HTMLCanvasElement.prototype.toDataURL;
const originalElementsFromPoint = document.elementsFromPoint;

function setRect(element, { left, top, width, height }) {
    element.getBoundingClientRect = () => ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({ left, top, width, height }),
    });
}

function flushAsyncWork() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('image_picker_mode', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        delete window.__fitlyPickerActive;
        window.__fitlyPickerTestHooks = {};
        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });

        Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
            configurable: true,
            value: vi.fn(() => ({ drawImage: vi.fn() })),
        });
        Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
            configurable: true,
            value: vi.fn(() => 'data:image/jpeg;base64,rendered-from-picker'),
        });
    });

    afterEach(() => {
        document.body.innerHTML = '';
        delete window.__fitlyPickerActive;
        delete window.__fitlyPickerTestHooks;
        document.elementsFromPoint = originalElementsFromPoint;

        Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
            configurable: true,
            value: originalCanvasGetContext,
        });
        Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
            configurable: true,
            value: originalCanvasToDataURL,
        });

        vi.restoreAllMocks();
    });

    it('selects the underlying product image when a zoom button sits on top of it', async () => {
        const container = document.createElement('div');
        container.className = 'product-media-container';
        setRect(container, { left: 0, top: 0, width: 320, height: 420 });

        const zoomButton = document.createElement('button');
        zoomButton.className = 'product__media-toggle';
        setRect(zoomButton, { left: 240, top: 16, width: 56, height: 56 });

        const image = document.createElement('img');
        image.className = 'image-magnify-lightbox';
        image.setAttribute(
            'srcset',
            'https://cdn.example.com/product-small.jpg?width=550 550w, https://cdn.example.com/product-large.jpg?width=1946 1946w'
        );
        image.src = 'https://cdn.example.com/product-small.jpg?width=550';
        Object.defineProperty(image, 'complete', { configurable: true, value: true });
        Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 1200 });
        Object.defineProperty(image, 'naturalHeight', { configurable: true, value: 1600 });
        setRect(image, { left: 0, top: 0, width: 320, height: 420 });

        container.appendChild(zoomButton);
        container.appendChild(image);
        document.body.appendChild(container);

        document.elementsFromPoint = vi.fn(() => [zoomButton, container, image]);

        window.eval(scriptCode);
        const overlay = window.__fitlyPickerTestHooks.overlay;
        expect(overlay).toBeTruthy();

        overlay.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            clientX: 260,
            clientY: 40,
        }));
        await flushAsyncWork();

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'CONTEXT_TRYON_IMAGE',
            data: {
                srcUrl: 'data:image/jpeg;base64,rendered-from-picker',
                originalUrl: 'https://cdn.example.com/product-large.jpg?width=1946',
                pageUrl: window.location.href,
            }
        });
        expect(image.crossOrigin).toBeNull();
        expect(window.__fitlyPickerTestHooks.cleanedUp).toBe(true);
    });

    it('keeps the picker open and shows guidance when the click misses a valid image', async () => {
        const nonImage = document.createElement('div');
        nonImage.className = 'product-copy';
        setRect(nonImage, { left: 0, top: 0, width: 320, height: 160 });
        document.body.appendChild(nonImage);

        document.elementsFromPoint = vi.fn(() => [nonImage]);

        window.eval(scriptCode);
        const overlay = window.__fitlyPickerTestHooks.overlay;
        const banner = window.__fitlyPickerTestHooks.banner;

        overlay.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            clientX: 48,
            clientY: 48,
        }));
        await flushAsyncWork();

        expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
        expect(window.__fitlyPickerTestHooks.cleanedUp).not.toBe(true);
        expect(banner.innerHTML).toContain('Khong bat duoc anh nay');
    });
});
