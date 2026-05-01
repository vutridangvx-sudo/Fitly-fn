/**
 * File: tests/page_image_picker.test.js
 * Purpose: Regression tests for launching the page image picker from the sidebar.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'page_image_picker.js'),
    'utf-8'
);

function loadModule() {
    delete window.startFitlyPageImagePicker;
    window.eval(moduleCode);
}

describe('startFitlyPageImagePicker', () => {
    beforeEach(() => {
        loadModule();
    });

    afterEach(() => {
        delete window.startFitlyPageImagePicker;
        vi.restoreAllMocks();
    });

    it('injects the overlay picker on normal pages', async () => {
        const executeScript = vi.fn().mockResolvedValue([]);
        const showToast = vi.fn();
        const showCannotSelectModal = vi.fn();
        const translate = vi.fn(() => 'Click vao anh quan ao');

        const result = await window.startFitlyPageImagePicker(
            { id: 17, url: 'https://shop.example.com/products/dress' },
            {
                scriptingApi: { executeScript },
                showToast,
                showCannotSelectModal,
                translate,
            }
        );

        expect(executeScript).toHaveBeenCalledWith({
            target: { tabId: 17 },
            files: ['content_scripts/image_picker_mode.js']
        });
        expect(showToast).toHaveBeenCalledWith('Click vao anh quan ao');
        expect(showCannotSelectModal).not.toHaveBeenCalled();
        expect(result).toEqual({ success: true });
    });

    it('shows the protected-page modal instead of injecting on restricted URLs', async () => {
        const executeScript = vi.fn();
        const showToast = vi.fn();
        const showCannotSelectModal = vi.fn();

        const result = await window.startFitlyPageImagePicker(
            { id: 21, url: 'chrome://extensions/' },
            {
                scriptingApi: { executeScript },
                showToast,
                showCannotSelectModal,
            }
        );

        expect(executeScript).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
        expect(showCannotSelectModal).toHaveBeenCalledWith('protected');
        expect(result).toEqual({ success: false, reason: 'protected' });
    });

    it('falls back to the script error modal when injection fails', async () => {
        const executeScript = vi.fn().mockRejectedValue(new Error('Cannot access contents of url'));
        const showToast = vi.fn();
        const showCannotSelectModal = vi.fn();

        const result = await window.startFitlyPageImagePicker(
            { id: 34, url: 'https://shop.example.com/products/coat' },
            {
                scriptingApi: { executeScript },
                showToast,
                showCannotSelectModal,
            }
        );

        expect(showToast).not.toHaveBeenCalled();
        expect(showCannotSelectModal).toHaveBeenCalledWith('script');
        expect(result).toMatchObject({ success: false, reason: 'script' });
    });
});
