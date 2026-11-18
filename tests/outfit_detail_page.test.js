/**
 * File: outfit_detail_page.test.js
 * Purpose: Regression tests for the outfit detail studio page.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = dirname(fileURLToPath(import.meta.url));
const indexHtml = readFileSync(
    join(__dirname, '..', 'sidebar', 'index.html'),
    'utf-8'
);
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'manage_outfit_detail.js'),
    'utf-8'
);

function mountSidebarDom() {
    const dom = new JSDOM(indexHtml);
    document.body.innerHTML = dom.window.document.body.innerHTML;
}

function loadModule() {
    const moduleFunction = new Function(moduleCode);
    moduleFunction();
}

describe('outfit detail studio', () => {
    beforeEach(async () => {
        mountSidebarDom();
        await chrome.storage.local.clear();
        chrome.runtime.sendMessage.mockReset();

        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.t = vi.fn(() => '');
        global.t = window.t;
        window.getTimeAgo = vi.fn(() => '2 giờ trước');
        global.getTimeAgo = window.getTimeAgo;
        window.patchAllOutfitRecord = vi.fn();
        global.patchAllOutfitRecord = window.patchAllOutfitRecord;
        window.renderCreatedOutfitsList = vi.fn();
        global.renderCreatedOutfitsList = window.renderCreatedOutfitsList;
        window.updateUI = vi.fn();
        global.updateUI = window.updateUI;
        window.renderClothingHistory = vi.fn();
        global.renderClothingHistory = window.renderClothingHistory;
        window.renderOutfitSlotsGrid = vi.fn();
        global.renderOutfitSlotsGrid = window.renderOutfitSlotsGrid;
        window.saveSelectedItems = vi.fn(async () => {});
        global.saveSelectedItems = window.saveSelectedItems;
        window.deleteOutfit = vi.fn();
        global.deleteOutfit = window.deleteOutfit;
        window.showConfirmDialog = vi.fn(async () => true);
        global.showConfirmDialog = window.showConfirmDialog;
        window.fixBrokenImage = vi.fn();
        global.fixBrokenImage = window.fixBrokenImage;
        window.hideResultInline = vi.fn();
        global.hideResultInline = window.hideResultInline;

        window.state = {
            modelImage: null,
            clothingImage: null,
            clothingSourceUrl: null,
            selectedItems: [],
            mixMatchMode: false,
            selectedModelId: 'saved-model-1',
            defaultModelId: 'saved-model-1',
            userModels: [{
                id: 'saved-model-1',
                url: 'https://example.com/user-model.jpg',
                imageUrl: 'https://example.com/user-model.jpg',
            }],
            currentResultId: 'result-1',
            selectedResultIds: ['result-1'],
        };
        global.state = window.state;

        loadModule();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('loads saved draft state and opens as a dedicated studio page', async () => {
        document.getElementById('wardrobe-section')?.classList.remove('hidden');
        document.getElementById('wardrobe-outfits-container')?.classList.remove('hidden');
        document.querySelectorAll('.wardrobe-seg-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-wtab') === 'outfits');
        });

        await chrome.storage.local.set({
            fitly_outfit_editor_drafts: {
                'outfit-1': {
                    ratio: '9:16',
                    activeTab: 'od-tool-filter',
                    bgKey: 'clay',
                    filterKey: 'vivid',
                    filterStrength: 48,
                    outfitName: 'Studio Save',
                    title: 'Layer Title',
                    hashtag: '#FactoryStyle',
                    sticker: '🔥',
                    updatedAt: Date.now(),
                },
            },
        });

        await window.openOutfitDetail({
            id: 'outfit-1',
            name: 'Factory Look',
            imageUrl: 'https://example.com/look.jpg',
            timestamp: Date.now(),
            source: 'ai',
        });

        expect(document.getElementById('outfit-detail-panel')?.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('wardrobe-outfits-container')?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('od-outfit-name-input')?.value).toBe('Studio Save');
        expect(document.getElementById('od-main-text-input')?.value).toBe('Layer Title');
        expect(document.getElementById('od-hashtag-input')?.value).toBe('#FactoryStyle');
        expect(document.getElementById('od-source-badge')?.textContent).toBe('AI try-on');
        expect(document.getElementById('od-time-badge')?.textContent).toBe('2 giờ trước');
        expect(document.querySelector('.od-ratio-btn.active')?.getAttribute('data-ratio')).toBe('9:16');
        expect(document.querySelector('.od-style-card.active')?.getAttribute('data-style-key')).toBe('after-dark');
        expect(document.querySelector('.od-filter-chip.active')?.getAttribute('data-filter-key')).toBe('vivid');
        expect(document.querySelector('.od-sticker-chip.active')?.getAttribute('data-sticker-value')).toBe('🔥');
        expect(document.getElementById('od-layer-host')?.textContent).toContain('Layer Title');

        window.closeOutfitDetail();
        expect(document.getElementById('outfit-detail-panel')?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('wardrobe-outfits-container')?.classList.contains('hidden')).toBe(false);
    });

    it('does not reopen the outfits container after closing detail on the clothing tab', async () => {
        document.getElementById('wardrobe-section')?.classList.remove('hidden');
        document.getElementById('wardrobe-outfits-container')?.classList.remove('hidden');
        document.querySelectorAll('.wardrobe-seg-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-wtab') === 'outfits');
        });

        await window.openOutfitDetail({
            id: 'outfit-rogue-1',
            name: 'Shift Look',
            imageUrl: 'https://example.com/shift-look.jpg',
            timestamp: Date.now(),
            source: 'ai',
        });

        document.querySelectorAll('.wardrobe-seg-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-wtab') === 'clothing');
        });

        window.closeOutfitDetail();

        expect(document.getElementById('outfit-detail-panel')?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('wardrobe-outfits-container')?.classList.contains('hidden')).toBe(true);
    });

    it('persists draft changes and renames the underlying outfit', async () => {
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });

        await window.openOutfitDetail({
            id: 'outfit-2',
            name: 'Daily Look',
            imageUrl: 'https://example.com/daily.jpg',
            timestamp: Date.now(),
            source: 'local',
        });

        const outfitNameInput = document.getElementById('od-outfit-name-input');
        const titleInput = document.getElementById('od-main-text-input');
        const hashtagInput = document.getElementById('od-hashtag-input');
        const ratioButton = document.querySelector('.od-ratio-btn[data-ratio="3:4"]');
        const stickerButton = document.querySelector('.od-sticker-chip[data-sticker-value]');
        const stickerValue = stickerButton?.getAttribute('data-sticker-value');

        outfitNameInput.value = 'Editorial Moss';
        outfitNameInput.dispatchEvent(new Event('input', { bubbles: true }));

        titleInput.value = 'Weekend Layer';
        titleInput.dispatchEvent(new Event('input', { bubbles: true }));

        hashtagInput.value = '#MossMood';
        hashtagInput.dispatchEvent(new Event('input', { bubbles: true }));

        ratioButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        stickerButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        const saved = await window.odSaveChanges();
        const stored = await chrome.storage.local.get('fitly_outfit_editor_drafts');
        const draft = stored.fitly_outfit_editor_drafts?.['outfit-2'];

        expect(saved).toBe(true);
        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'RENAME_OUTFIT',
            data: { id: 'outfit-2', name: 'Editorial Moss' },
        });
        expect(Array.isArray(draft.layers)).toBe(true);
        expect(draft).toMatchObject({
            ratio: '3:4',
            outfitName: 'Editorial Moss',
            title: 'Weekend Layer',
            hashtag: '#MossMood',
            sticker: stickerValue,
        });
        expect(window.patchAllOutfitRecord).toHaveBeenCalledWith('outfit-2', { name: 'Editorial Moss' });
        expect(window.showToast).toHaveBeenCalledWith('Đã lưu studio outfit.', 'success');
        expect(document.getElementById('od-save-btn')?.textContent).toBe('Lưu');
    });

    it('uses a saved outfit result as the base model for continued styling', async () => {
        document.getElementById('wardrobe-section')?.classList.remove('hidden');
        document.getElementById('main-content')?.classList.add('hidden');
        document.getElementById('clothing-history-section')?.classList.add('mix-match-hidden');
        document.getElementById('selected-items-bubbles')?.classList.add('mix-match-hidden');

        window.state.clothingImage = 'https://example.com/old-item.jpg';
        window.state.clothingSourceUrl = 'https://example.com/product';
        window.state.selectedItems = [{
            id: 'old-item',
            imageUrl: 'https://example.com/old-item.jpg',
            category: 'top',
        }];

        const ok = await window.continueStylingFromOutfit({
            id: 'outfit-3',
            name: 'Line Worker',
            imageUrl: 'https://example.com/result.jpg',
        });

        const persisted = await chrome.storage.local.get('fitly_mix_match_mode');

        expect(ok).toBe(true);
        expect(window.state.modelImage).toBe('https://example.com/result.jpg');
        expect(window.state.selectedModelId).toBeNull();
        expect(window.state.currentResultId).toBeNull();
        expect(window.state.selectedResultIds).toEqual([]);
        expect(window.state.clothingImage).toBeNull();
        expect(window.state.clothingSourceUrl).toBeNull();
        expect(window.state.selectedItems).toEqual([]);
        expect(window.state.mixMatchMode).toBe(true);
        expect(persisted.fitly_mix_match_mode).toBe(true);
        expect(document.getElementById('wardrobe-section')?.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('main-content')?.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('mix-match-toggle')?.classList.contains('active')).toBe(true);
        expect(document.getElementById('clothing-history-section')?.classList.contains('mix-match-hidden')).toBe(false);
        expect(document.getElementById('selected-items-bubbles')?.classList.contains('mix-match-hidden')).toBe(false);
        expect(window.saveSelectedItems).toHaveBeenCalled();
        expect(window.hideResultInline).toHaveBeenCalled();
        expect(window.updateUI).toHaveBeenCalled();
        expect(window.renderClothingHistory).toHaveBeenCalled();
        expect(window.renderOutfitSlotsGrid).toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith('This outfit is now your base model. Pick new items to keep styling.', 'success');
    });

    it('loads imported web outfits as reference clothing instead of replacing the user model', async () => {
        document.getElementById('wardrobe-section')?.classList.remove('hidden');
        document.getElementById('main-content')?.classList.add('hidden');

        window.state.modelImage = 'https://example.com/old-wrong-model.jpg';
        window.state.selectedModelId = null;

        const ok = await window.continueStylingFromOutfit({
            id: 'outfit-web-1',
            name: 'Web Outfit',
            imageUrl: 'https://example.com/reference-outfit.jpg',
            source: 'external',
        });

        const persisted = await chrome.storage.local.get('fitly_mix_match_mode');

        expect(ok).toBe(true);
        expect(window.state.modelImage).toBe('https://example.com/user-model.jpg');
        expect(window.state.selectedModelId).toBe('saved-model-1');
        expect(window.state.clothingImage).toBe('https://example.com/reference-outfit.jpg');
        expect(window.state.selectedItems).toEqual([expect.objectContaining({
            imageUrl: 'https://example.com/reference-outfit.jpg',
            category: 'outfit',
            transferMode: 'full_outfit',
            isReferenceOnly: true,
        })]);
        expect(window.state.mixMatchMode).toBe(false);
        expect(window.state.continueStylingMode).toBe(false);
        expect(persisted.fitly_mix_match_mode).toBe(false);
        expect(document.getElementById('mix-match-toggle')?.classList.contains('active')).toBe(false);
        expect(window.showToast).toHaveBeenCalledWith(
            'Đã nạp outfit tham chiếu. Bấm "Thử đồ" để chuyển outfit này sang mẫu của bạn.',
            'success'
        );
    });
});
