/**
 * File: model_image_pan.test.js
 * Purpose: Regression tests for draggable vertical panning in the model preview.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'manage_user_models.js'),
    'utf-8'
);

function renderFixture() {
    document.body.innerHTML = `
        <div id="model-image-container" class="image-container model-container has-image">
            <div id="model-placeholder" class="placeholder hidden"></div>
            <img id="model-image" class="preview-image" alt="Model">
        </div>
        <input id="model-upload-input" type="file" hidden>
    `;

    const container = document.getElementById('model-image-container');
    const image = document.getElementById('model-image');

    Object.defineProperty(container, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
            width: 240,
            height: 280,
            top: 0,
            left: 0,
            right: 240,
            bottom: 280,
        }),
    });

    Object.defineProperty(image, 'naturalWidth', {
        configurable: true,
        value: 1000,
    });

    Object.defineProperty(image, 'naturalHeight', {
        configurable: true,
        value: 1800,
    });

    image.src = 'https://example.com/model.jpg';

    return { container, image };
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

function dispatchPointer(element, type, clientY) {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientY,
    });

    Object.defineProperty(event, 'pointerId', {
        configurable: true,
        value: 1,
    });

    element.dispatchEvent(event);
}

describe('model image pan preview', () => {
    beforeEach(() => {
        const { container, image } = renderFixture();

        window.state = {
            modelImage: 'https://example.com/model.jpg',
            selectedModelId: 'model-1',
            modelImageOffsets: {},
            userModels: [],
            defaultModelId: null,
        };
        global.state = window.state;

        window.elements = {
            modelImageContainer: container,
            modelImage: image,
            modelPlaceholder: document.getElementById('model-placeholder'),
        };
        global.elements = window.elements;

        window.t = vi.fn((key, vars = {}) => vars.default || key);
        global.t = window.t;

        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;

        window.showToast = vi.fn();
        global.showToast = window.showToast;

        window.showConfirmDialog = vi.fn();
        global.showConfirmDialog = window.showConfirmDialog;

        window.requestAnimationFrame = (callback) => callback();

        global.ResizeObserver = class {
            observe() {}
            disconnect() {}
        };

        window.chrome = {
            storage: {
                local: {
                    get: vi.fn(() => Promise.resolve({})),
                    set: vi.fn(() => Promise.resolve()),
                    remove: vi.fn(() => Promise.resolve()),
                },
            },
            runtime: {
                sendMessage: vi.fn(),
            },
        };
        global.chrome = window.chrome;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        delete global.state;
        delete global.elements;
        delete global.chrome;
        delete global.ResizeObserver;
        vi.restoreAllMocks();
    });

    it('enables vertical panning and clamps the stored offset', () => {
        window.setupModelImagePanHandlers();
        window.syncModelImagePanState();

        const container = document.getElementById('model-image-container');
        const bounds = window.getModelImagePanBounds();

        expect(bounds.maxOffset).toBeGreaterThan(0);
        expect(container.classList.contains('model-pan-enabled')).toBe(true);

        dispatchPointer(container, 'pointerdown', 100);
        dispatchPointer(container, 'pointermove', 260);
        dispatchPointer(container, 'pointerup', 260);

        expect(window.state.modelImageOffsets['model-1']).toBe(bounds.maxOffset);
        expect(container.style.getPropertyValue('--model-image-offset-y')).toBe(`${bounds.maxOffset}px`);
    });

    it('suppresses the popup click immediately after dragging', () => {
        window.setupMainImageClickHandler();
        window.syncModelImagePanState();

        const container = document.getElementById('model-image-container');
        expect(document.body.children).toHaveLength(2);

        dispatchPointer(container, 'pointerdown', 120);
        dispatchPointer(container, 'pointermove', 210);
        dispatchPointer(container, 'pointerup', 210);

        container.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(document.body.children).toHaveLength(2);

        container.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(document.body.children).toHaveLength(3);
    });
});
