/**
 * File: validate_clothing_image_quality.test.js
 * Purpose: Regression tests for single on-model outfit transfer selection.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';

const SCRIPT_PATH = resolve(process.cwd(), 'sidebar/modules/validate_clothing_image_quality.js');

describe('try-on confirmation dialog', () => {
    let window;

    beforeEach(() => {
        vi.useFakeTimers();

        const dom = new JSDOM('<!doctype html><html><body></body></html>', {
            runScripts: 'dangerously',
            url: 'https://example.com',
        });

        window = dom.window;
        window.state = {
            mixMatchMode: false,
            _dismissedQualityWarnings: new Set(),
        };
        window.console = console;
        window.t = (key, params) => {
            if (key === 'quality_warning.outfit_transfer_single') {
                return `👕 Chỉ lấy 1 món (${params?.category})`;
            }
            if (key === 'quality_warning.outfit_transfer_single_desc') {
                return `Chỉ lấy đúng ${params?.category} từ ảnh này`;
            }
            return key;
        };
        window.getCategoryLabel = () => 'Áo';
        window.injectConfirmDialogCSS = vi.fn();

        global.window = window;
        global.document = window.document;
        global.state = window.state;
        global.t = window.t;
        global.getCategoryLabel = window.getCategoryLabel;
        global.injectConfirmDialogCSS = window.injectConfirmDialogCSS;

        window.eval(readFileSync(SCRIPT_PATH, 'utf8'));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('lets a single on-model reference switch into copy_outfit and marks the item as full_outfit on confirm', async () => {
        const item = {
            imageUrl: 'https://example.com/look.jpg',
            category: 'top',
            name: 'Look reference',
            imageType: 'worn',
        };

        let resolved = null;
        window.showUnifiedTryOnDialog({
            allWarnings: [],
            gemCost: 1,
            currentBalance: 10,
            onModelItems: [item],
            items: [item],
        }, (result) => {
            resolved = result;
        });

        const copyOutfitBtn = document.querySelector('[data-tryon-mode="copy_outfit"]');
        expect(copyOutfitBtn).not.toBeNull();

        copyOutfitBtn?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        document.querySelector('[data-action="proceed"]')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

        await vi.advanceTimersByTimeAsync(250);

        expect(resolved?.proceed).toBe(true);
        expect(item.transferMode).toBe('full_outfit');
    });
});
