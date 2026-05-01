/**
 * File: manage_auth_and_profile_results.test.js
 * Purpose: Regression tests for try-on result hydration from Supabase history.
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

describe('auth/profile result hydration', () => {
    beforeEach(() => {
        document.body.innerHTML = '';

        window.elements = {};
        global.elements = window.elements;
        window.state = {
            authenticated: true,
            results: [],
            nextResultId: 1,
            userModels: [],
            selectedItems: [],
            recentClothing: [],
            gemsBalance: 0,
            modelImage: null,
            clothingImage: null,
        };
        global.state = window.state;

        window.t = vi.fn((key) => key);
        global.t = window.t;
        window.updateGalleryUI = vi.fn();
        global.updateGalleryUI = window.updateGalleryUI;
        window.refreshTriedStateViews = vi.fn();
        global.refreshTriedStateViews = window.refreshTriedStateViews;
        window.renderSelectedBubbles = vi.fn();
        global.renderSelectedBubbles = window.renderSelectedBubbles;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;

        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({
            success: true,
            history: [{
                id: 'history-1',
                result_image_url: 'https://cdn.fitly.app/results/look.jpg',
                clothing_image_urls: [
                    'https://shop.example.com/top.jpg',
                    'https://shop.example.com/pants.jpg',
                ],
                created_at: '2026-03-29T00:00:00.000Z',
            }],
        });
        chrome.storage.local.get.mockReset();
        chrome.storage.local.get.mockResolvedValue({});

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('hydrates clothingUrls from tryon_history so tried-state can be reconstructed after reload', async () => {
        await window.loadResults();

        expect(window.state.results).toHaveLength(1);
        expect(window.state.results[0].clothingUrl).toBe('https://shop.example.com/top.jpg');
        expect(window.state.results[0].clothingUrls).toEqual([
            'https://shop.example.com/top.jpg',
            'https://shop.example.com/pants.jpg',
        ]);
        expect(window.refreshTriedStateViews).toHaveBeenCalledWith({
            includeWardrobe: true,
            includeOutfits: true,
        });
        expect(window.updateGalleryUI).toHaveBeenCalledTimes(1);
        expect(window.renderSelectedBubbles).toHaveBeenCalledTimes(1);
    });
});
