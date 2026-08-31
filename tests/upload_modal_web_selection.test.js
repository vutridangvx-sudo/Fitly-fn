/**
 * File: upload_modal_web_selection.test.js
 * Purpose: Regression tests for the wardrobe upload modal web-pick flow.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const moduleCode = readFileSync(
    join(__dirname, '..', 'sidebar', 'modules', 'handle_upload_clothing_modal.js'),
    'utf-8'
);

function renderModalDom() {
    document.body.innerHTML = `
        <div id="upload-clothing-modal" class="upload-clothing-modal-overlay hidden">
            <div class="upload-clothing-card">
                <button id="close-upload-modal-btn" type="button">Close</button>
                <div class="upload-tabs">
                    <button id="upload-tab-btn-upload" class="upload-tab-btn active" type="button">Upload</button>
                    <button id="upload-tab-btn-web" class="upload-tab-btn" type="button">Web</button>
                </div>
                <div id="upload-content-upload" class="upload-tab-content">
                    <input type="file" id="upload-clothing-file-input" />
                    <div id="upload-drop-zone"></div>
                </div>
                <div id="upload-content-web" class="upload-tab-content hidden">
                    <div id="upload-web-picker-shell" class="upload-web-picker-shell">
                        <button id="upload-web-picker-trigger" class="upload-web-picker-trigger visual-placeholder" type="button">
                            <div class="placeholder-add-circle">
                                <span id="upload-web-picker-icon" class="material-symbols-outlined placeholder-plus-icon">add</span>
                            </div>
                            <span id="upload-web-picker-title" class="placeholder-main-label"></span>
                            <span id="upload-web-picker-hint" class="placeholder-hint"></span>
                        </button>
                        <div class="placeholder-actions upload-web-actions">
                            <button id="upload-region-capture-btn" class="sidebar-capture-btn" type="button">Chon vung</button>
                        </div>
                    </div>
                </div>
                <div class="upload-preview-area">
                    <img id="upload-preview-img" class="hidden" />
                    <div id="upload-preview-placeholder">Placeholder</div>
                </div>
                <div id="upload-loading-overlay" class="upload-loading-overlay hidden"></div>
                <div id="upload-error-banner" class="upload-error-banner hidden">
                    <span id="upload-error-text"></span>
                </div>
                <div class="upload-category-chips">
                    <button class="upload-category-chip" data-category="top" type="button">Top</button>
                    <button class="upload-category-chip" data-category="bottom" type="button">Bottom</button>
                    <button class="upload-category-chip" data-category="accessories" type="button">Accessories</button>
                </div>
                <button id="confirm-upload-clothing-btn" type="button" disabled>Save</button>
            </div>
        </div>
    `;
}

function loadModule() {
    delete window.openUploadClothingModal;
    delete window.closeUploadClothingModal;
    delete window.initUploadClothingModal;
    delete window.consumeUploadModalWebImage;
    window.eval(moduleCode);
}

async function flushAsyncWork() {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
}

describe('upload modal web selection', () => {
    beforeEach(() => {
        renderModalDom();
        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });
        chrome.storage.session = {
            remove: vi.fn().mockResolvedValue(),
        };

        window.requestAnimationFrame = (callback) => callback();
        global.requestAnimationFrame = window.requestAnimationFrame;

        window.state = { recentClothing: [] };
        global.state = window.state;

        const translations = {
            no_item_selected: 'Chua chon do',
            'upload_modal.web_pick_hint': 'Bam vao day de chon anh quan ao',
            'upload_modal.web_selected_title': 'Da chon anh tu web',
            'upload_modal.web_selected_hint': 'Bam de thay anh khac',
            photo_added_success: '✅ Đã lấy ảnh từ trang web. Chọn phân loại rồi lưu vào tủ đồ.',
        };
        window.t = vi.fn((key) => translations[key] || key);
        global.t = window.t;

        window.showToast = vi.fn();
        global.showToast = window.showToast;
        window.startImageSelection = vi.fn();
        global.startImageSelection = window.startImageSelection;
        window.startRegionCaptureSelection = vi.fn().mockResolvedValue({ success: true });
        global.startRegionCaptureSelection = window.startRegionCaptureSelection;

        loadModule();
        window.initUploadClothingModal();
    });

    afterEach(() => {
        delete window.openUploadClothingModal;
        delete window.closeUploadClothingModal;
        delete window.initUploadClothingModal;
        delete window.consumeUploadModalWebImage;
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('does not preselect unsupported hairstyle/headwear category when opened from legacy callers', () => {
        window.openUploadClothingModal({
            presetCategory: 'hairstyle',
            autoSelectSlot: true,
        });

        expect(document.querySelector('.upload-category-chip[data-category="hairstyle"]')).toBeNull();
        expect(document.querySelector('.upload-category-chip.active')).toBeNull();
        expect(document.getElementById('confirm-upload-clothing-btn').disabled).toBe(true);
    });

    it('claims picked web images into the upload preview when the web tab is active', async () => {
        window.openUploadClothingModal({ targetCategory: 'top' });
        document.getElementById('upload-tab-btn-web').click();

        const claimed = await window.consumeUploadModalWebImage({
            imageUrl: 'data:image/png;base64,picked-image',
            originalUrl: 'https://shop.example.com/images/top.png',
            sourceUrl: 'https://shop.example.com/products/top',
        });

        expect(claimed).toBe(true);
        expect(document.getElementById('upload-preview-img').src).toBe('data:image/png;base64,picked-image');
        expect(document.getElementById('upload-preview-img').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('upload-preview-placeholder').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('upload-web-picker-shell').classList.contains('has-selection')).toBe(true);
        expect(document.getElementById('upload-web-picker-selected-preview').src).toBe('data:image/png;base64,picked-image');
        expect(document.getElementById('upload-web-picker-selected-preview').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('confirm-upload-clothing-btn').disabled).toBe(false);
        expect(chrome.storage.session.remove).toHaveBeenCalledWith([
            'pending_clothing_image',
            'pending_source_url',
            'pending_original_url'
        ]);
        expect(window.showToast).toHaveBeenCalledWith(
            '✅ Đã lấy ảnh từ trang web. Chọn phân loại rồi lưu vào tủ đồ.',
            'success'
        );
    });

    it('reuses the existing page picker and region capture actions from selected items', async () => {
        window.openUploadClothingModal();
        document.getElementById('upload-tab-btn-web').click();

        document.getElementById('upload-web-picker-trigger').click();
        expect(window.startImageSelection).toHaveBeenCalledTimes(1);
        expect(document.getElementById('upload-web-picker-shell').classList.contains('is-loading')).toBe(true);
        expect(document.getElementById('upload-web-picker-title').textContent).toBe('Đang chờ bạn chọn ảnh');

        document.getElementById('upload-region-capture-btn').click();
        await flushAsyncWork();

        expect(window.startRegionCaptureSelection).toHaveBeenCalledWith({
            showStartToast: true,
            showFailureToast: false,
        });
    });

    it('shows an explicit failure state when a picked web image cannot be rendered', async () => {
        chrome.runtime.sendMessage.mockResolvedValue({ success: false, error: 'HTTP 403' });

        window.openUploadClothingModal({ targetCategory: 'top' });
        document.getElementById('upload-tab-btn-web').click();

        const claimed = await window.consumeUploadModalWebImage({
            imageUrl: 'https://blocked.example.com/top.jpg',
            originalUrl: 'https://blocked.example.com/top.jpg',
            sourceUrl: 'https://shop.example.com/products/top',
        });

        expect(claimed).toBe(true);
        expect(document.getElementById('upload-web-picker-shell').classList.contains('has-error')).toBe(true);
        expect(document.getElementById('upload-web-picker-title').textContent).toBe('Chưa lấy được ảnh');
        expect(document.getElementById('upload-preview-img').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('confirm-upload-clothing-btn').disabled).toBe(true);
        expect(document.getElementById('upload-error-banner').classList.contains('hidden')).toBe(false);
    });

    it('does not hijack captures while the upload tab is active', async () => {
        window.openUploadClothingModal({ targetCategory: 'top' });

        const claimed = await window.consumeUploadModalWebImage({
            imageUrl: 'data:image/png;base64,picked-image',
            originalUrl: 'https://shop.example.com/images/top.png',
        });

        expect(claimed).toBe(false);
        expect(document.getElementById('upload-preview-img').classList.contains('hidden')).toBe(true);
        expect(chrome.storage.session.remove).not.toHaveBeenCalled();
    });

    it('stops claiming captures as soon as the upload modal starts closing', async () => {
        window.openUploadClothingModal({ targetCategory: 'top' });
        document.getElementById('upload-tab-btn-web').click();

        window.closeUploadClothingModal();

        const claimed = await window.consumeUploadModalWebImage({
            imageUrl: 'data:image/png;base64,picked-image',
            originalUrl: 'https://shop.example.com/images/top.png',
        });

        expect(claimed).toBe(false);
        expect(document.getElementById('upload-preview-img').classList.contains('hidden')).toBe(true);
        await new Promise(resolve => setTimeout(resolve, 260));
    });

    it('ignores accidental backdrop click right after web selection is consumed', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-02T00:00:00Z'));

        window.openUploadClothingModal({ targetCategory: 'top' });
        document.getElementById('upload-tab-btn-web').click();

        await window.consumeUploadModalWebImage({
            imageUrl: 'data:image/png;base64,picked-image',
            originalUrl: 'https://shop.example.com/images/top.png',
            sourceUrl: 'https://shop.example.com/products/top',
        });

        const modal = document.getElementById('upload-clothing-modal');
        modal?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(modal?.classList.contains('hidden')).toBe(false);

        vi.setSystemTime(new Date('2026-04-02T00:00:01.200Z'));
        modal?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        vi.advanceTimersByTime(250);

        expect(modal?.classList.contains('hidden')).toBe(true);
    });
});
