/**
 * File: sidebar_index_structure.test.js
 * Purpose: Guard against malformed sidebar HTML that leaks main UI under overlays.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = dirname(fileURLToPath(import.meta.url));
const indexHtml = readFileSync(
    join(__dirname, '..', 'sidebar', 'index.html'),
    'utf-8'
);

describe('sidebar index structure', () => {
    it('keeps wardrobe-related surfaces inside the app shell', () => {
        const parser = new DOMParser();
        const document = parser.parseFromString(indexHtml, 'text/html');

        const app = document.getElementById('app');
        const mainContent = document.getElementById('main-content');
        const inlineResultSection = document.getElementById('inline-result-section');
        const quickWardrobeContainer = document.querySelector('.quick-wardrobe-carousel-container');
        const createdOutfitsSection = document.getElementById('created-outfits-list-section');
        const wardrobeSection = document.getElementById('wardrobe-section');

        expect(app).not.toBeNull();
        expect(mainContent?.parentElement).toBe(app);
        expect(inlineResultSection?.parentElement).toBe(mainContent);
        // Quick wardrobe carousel is a standalone section (visible even without a result)
        expect(quickWardrobeContainer?.parentElement).toBe(mainContent);
        expect(createdOutfitsSection?.parentElement).toBe(mainContent);
        expect(wardrobeSection?.parentElement).toBe(app);
    });
});
