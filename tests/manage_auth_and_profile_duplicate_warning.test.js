/**
 * File: manage_auth_and_profile_duplicate_warning.test.js
 * Purpose: Ensure duplicate try-on selections are surfaced before submit.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'manage_auth_and_profile.js'),
    'utf-8'
);

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

function buildFixture() {
    document.body.innerHTML = `
        <button id="clear-clothing-selection-btn" class="hidden"></button>
        <button id="add-clothing-to-wardrobe-btn" class="hidden"></button>
        <div id="duplicate-tryon-warning" class="hidden"></div>
        <div id="duplicate-tryon-warning-text"></div>
    `;
}

describe('auth/profile duplicate try-on warning UI', () => {
    beforeEach(() => {
        buildFixture();

        window.elements = {
            mainContent: document.createElement('section'),
            gemsCount: document.createElement('span'),
            gemsDisplay: document.createElement('div'),
            profileBtn: document.createElement('button'),
            modelImage: document.createElement('img'),
            modelPlaceholder: document.createElement('div'),
            modelImageContainer: document.createElement('div'),
            clothingImage: document.createElement('img'),
            clothingPlaceholder: document.createElement('div'),
            clothingImageContainer: document.createElement('div'),
            selectedItemsBubbles: document.createElement('div'),
            tryOnBtn: document.createElement('button'),
            duplicateTryOnWarning: document.getElementById('duplicate-tryon-warning'),
            duplicateTryOnWarningText: document.getElementById('duplicate-tryon-warning-text'),
            resultCount: document.createElement('span'),
        };
        global.elements = window.elements;

        document.body.append(
            window.elements.modelImage,
            window.elements.modelPlaceholder,
            window.elements.modelImageContainer,
            window.elements.clothingImage,
            window.elements.clothingPlaceholder,
            window.elements.clothingImageContainer,
            window.elements.selectedItemsBubbles,
            window.elements.tryOnBtn,
            window.elements.resultCount
        );

        window.state = {
            authenticated: true,
            gemsBalance: 20,
            modelImage: 'https://cdn.fitly.app/models/model-a.jpg',
            clothingImage: 'https://shop.example.com/item.jpg',
            clothingSourceUrl: 'https://shop.example.com/pants',
            selectedItems: [{
                imageUrl: 'https://shop.example.com/item.jpg',
                category: 'bottom',
                name: 'Black Pants',
                sourceUrl: 'https://shop.example.com/pants',
            }],
            recentClothing: [],
            results: [],
        };
        global.state = window.state;

        window.t = vi.fn((key, vars = {}) => {
            if (key === 'try_on_button.try_now') return 'Try On Now';
            if (key === 'tries_remaining') return 'tries left';
            return vars?.default || key;
        });
        global.t = window.t;
        window.renderSelectedBubbles = vi.fn();
        global.renderSelectedBubbles = window.renderSelectedBubbles;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.renderMainImageActions = vi.fn();
        global.renderMainImageActions = window.renderMainImageActions;
        window.removeMainImageActions = vi.fn();
        global.removeMainImageActions = window.removeMainImageActions;
        window.fetchImageViaBackground = vi.fn().mockResolvedValue(null);
        global.fetchImageViaBackground = window.fetchImageViaBackground;
        window.isTrackedItemSavedToWardrobe = vi.fn(() => false);
        global.isTrackedItemSavedToWardrobe = window.isTrackedItemSavedToWardrobe;
        window.getDuplicateTryOnSelectionInfo = vi.fn(() => ({
            isDuplicate: false,
            existingResult: null,
            reason: null,
            itemCount: 1,
        }));
        global.getDuplicateTryOnSelectionInfo = window.getDuplicateTryOnSelectionInfo;

        global.GEM_COST_STANDARD = 5;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('enables the try-on button but shows an inline warning for duplicate selections', () => {
        window.getDuplicateTryOnSelectionInfo.mockReturnValue({
            isDuplicate: true,
            existingResult: { id: 'result-1' },
            reason: 'selection_result',
            itemCount: 1,
        });

        window.updateUI();

        expect(window.elements.tryOnBtn.disabled).toBe(false);
        expect(window.elements.tryOnBtn.classList.contains('is-duplicate-selection')).toBe(true);
        expect(window.elements.tryOnBtn.textContent).toContain('Already tried this combo');
        expect(window.elements.duplicateTryOnWarning.classList.contains('hidden')).toBe(false);
        expect(window.elements.duplicateTryOnWarningText.textContent).toContain('được thử rồi');
    });

    it('keeps the warning hidden when the current selection is new', () => {
        window.updateUI();

        expect(window.elements.tryOnBtn.disabled).toBe(false);
        expect(window.elements.tryOnBtn.classList.contains('is-duplicate-selection')).toBe(false);
        expect(window.elements.duplicateTryOnWarning.classList.contains('hidden')).toBe(true);
        expect(window.elements.tryOnBtn.textContent).toContain('Try On Now');
    });
});
