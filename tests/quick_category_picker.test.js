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

        vi.setSystemTime(new Date('2026-04-02T00:00:01.500Z'));
        overlay?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        overlay?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        await expect(pickerPromise).resolves.toBeNull();
        vi.advanceTimersByTime(200);
        expect(document.querySelector('.quick-category-picker-overlay')).toBeNull();
    });

    it('reuses the open picker when the same captured image arrives again', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-02T00:00:00Z'));

        const firstPromise = window.showQuickCategoryPicker('https://cdn.example.com/coat.jpg');
        const firstOverlay = document.querySelector('.quick-category-picker-overlay');
        const secondPromise = window.showQuickCategoryPicker('https://cdn.example.com/coat.jpg');

        expect(secondPromise).toBe(firstPromise);
        expect(document.querySelectorAll('.quick-category-picker-overlay')).toHaveLength(1);
        expect(document.querySelector('.quick-category-picker-overlay')).toBe(firstOverlay);

        document.querySelector('[data-category="top"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.querySelector('.qcp-confirm-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        await expect(firstPromise).resolves.toEqual({ category: 'top', isOwned: false });
        vi.advanceTimersByTime(200);
    });

    it('allows hairstyle/headwear to be selected and preselected', async () => {
        vi.useFakeTimers();

        const pickerPromise = window.showQuickCategoryPicker('https://cdn.example.com/hat.jpg', {
            defaultCategory: 'hairstyle',
        });

        const hairstyleChip = document.querySelector('[data-category="hairstyle"]');
        expect(hairstyleChip).not.toBeNull();
        expect(hairstyleChip?.classList.contains('active')).toBe(true);
        expect(document.querySelector('.qcp-confirm-btn')?.disabled).toBe(false);

        document.querySelector('.qcp-confirm-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        await expect(pickerPromise).resolves.toEqual({ category: 'hairstyle', isOwned: false });
        vi.advanceTimersByTime(200);
    });
});
