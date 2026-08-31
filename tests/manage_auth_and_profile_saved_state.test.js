/**
 * File: manage_auth_and_profile_saved_state.test.js
 * Purpose: Regression tests for wardrobe saved-state detection in updateUI.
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

describe('auth/profile wardrobe saved-state detection', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <button id="clear-clothing-selection-btn" class="hidden"></button>
            <button id="add-clothing-to-wardrobe-btn" class="hidden"></button>
        `;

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
            tryOnBtn: document.createElement('button'),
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
            window.elements.tryOnBtn,
            window.elements.resultCount
        );

        window.state = {
            authenticated: true,
            gemsBalance: 10,
            modelImage: null,
            clothingImage: 'https://shop.example.com/images/item.jpg?token=abc',
            clothingSourceUrl: 'https://shop.example.com/products/tee',
            selectedItems: [{
                imageUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                originalUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                sourceUrl: 'https://shop.example.com/products/tee',
                category: 'top',
                name: 'Factory Tee',
            }],
            recentClothing: [{
                id: 'recent-1',
                imageUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                originalUrl: 'https://shop.example.com/images/item.jpg?token=abc',
                sourceUrl: 'https://shop.example.com/products/tee',
                saved: false,
            }],
            results: [],
        };
        global.state = window.state;

        window.t = vi.fn((key) => key);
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

        global.GEM_COST_STANDARD = 5;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('keeps Add to Wardrobe visible for a recent item that is not saved yet', () => {
        window.updateUI();

        expect(window.isTrackedItemSavedToWardrobe).toHaveBeenCalled();
        expect(document.getElementById('add-clothing-to-wardrobe-btn')?.classList.contains('hidden')).toBe(false);
    });

    it('hides Add to Wardrobe only when the current item has a saved wardrobe match', () => {
        window.isTrackedItemSavedToWardrobe.mockReturnValue(true);

        window.updateUI();

        expect(document.getElementById('add-clothing-to-wardrobe-btn')?.classList.contains('hidden')).toBe(true);
    });

    it('does not crash when selected item renderers have not loaded yet', () => {
        delete window.renderSelectedBubbles;
        delete global.renderSelectedBubbles;
        delete window.renderOutfitSlotsGrid;
        delete global.renderOutfitSlotsGrid;

        expect(() => window.updateUI()).not.toThrow();
    });
});
