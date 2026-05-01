/**
 * File: quick_category_picker.test.js
 * Purpose: Regression tests for quick category picker backdrop behavior.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'quick_category_picker.js'),
    'utf-8'
);

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('quick_category_picker backdrop guard', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        window.t = vi.fn((key) => key);
        global.t = window.t;
        global.requestAnimationFrame = (cb) => cb();

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('ignores the first backdrop click right after opening', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-02T00:00:00Z'));

        let resolved = false;
        const pickerPromise = window.showQuickCategoryPicker('https://cdn.example.com/coat.jpg');
        pickerPromise.then(() => {
            resolved = true;
        });

        const overlay = document.querySelector('.quick-category-picker-overlay');
        overlay?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await Promise.resolve();

        expect(resolved).toBe(false);
        expect(document.querySelector('.quick-category-picker-overlay')).not.toBeNull();

        window.dismissQuickCategoryPicker(null);
        vi.runAllTimers();
        await pickerPromise;
    });

    it('allows backdrop click after the guard window has passed', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-02T00:00:00Z'));

        const pickerPromise = window.showQuickCategoryPicker('https://cdn.example.com/coat.jpg');
        const overlay = document.querySelector('.quick-category-picker-overlay');

        vi.setSystemTime(new Date('2026-04-02T00:00:01.200Z'));
        overlay?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        await expect(pickerPromise).resolves.toBeNull();
        vi.advanceTimersByTime(200);
        expect(document.querySelector('.quick-category-picker-overlay')).toBeNull();
    });
});
