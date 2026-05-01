/**
 * File: image_picker_mode.js
 * Purpose: Cho phép user chọn ảnh bất kỳ trên trang để thử đồ - hoạt động trên mọi trang web
 * Layer: Content Script / UI Overlay
 * Domain: Image Selection -> [try-on flow]
 *
 * Data Contract:
 * - Input:  Message injection từ popup/sidebar
 * - Output: Gửi 'CONTEXT_TRYON_IMAGE' với ảnh user chọn -> mở sidebar + try on
 *
 * Flow:
 * 1. Kích hoạt pick mode - overlay nhẹ + highlight ảnh khi hover
 * 2. User click ảnh -> resolve URL/data URL ổn định -> gửi CONTEXT_TRYON_IMAGE
 * 3. ESC hoặc click overlay (không phải ảnh) -> thoát pick mode
 *
 * Edge Cases:
 * - Zoom button/lightbox button nằm đè lên ảnh
 * - Slider/carousel đổi slide khi hover/click
 * - Blob URL, protocol-relative URL, ảnh bị chặn hotlink
 * - Background-image thay vì <img>
 */

(function () {
    'use strict';

    if (window.__fitlyPickerActive) return;
    window.__fitlyPickerActive = true;

    const MIN_IMG_SIZE = 80;
    const MAX_SCAN_DEPTH = 6;
    const TEST_HOOKS = window.__fitlyPickerTestHooks || null;
    const DEFAULT_BANNER_HTML = 'Click vao anh quan ao de thu do - <kbd>ESC</kbd> de huy';
    const BANNER_RESET_DELAY = 2200;

    const host = document.createElement('div');
    host.setAttribute('data-fitly-picker-host', '1');
    host.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147483646;pointer-events:none;';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: TEST_HOOKS ? 'open' : 'closed' });

    const style = document.createElement('style');
    style.textContent = `
        :host {
            all: initial !important;
        }
        .fitly-picker-overlay {
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(0, 0, 0, 0.25);
            z-index: 2147483646;
            pointer-events: all;
            cursor: crosshair;
        }
        .fitly-picker-banner {
            position: fixed;
            top: 16px;
            left: 50%;
            transform: translateX(-50%);
            background: linear-gradient(135deg, #7c3aed, #db2777);
            color: white;
            padding: 10px 24px;
            border-radius: 24px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            font-size: 14px;
            font-weight: 600;
            box-shadow: 0 4px 20px rgba(124, 58, 237, 0.5);
            z-index: 2147483647;
            pointer-events: none;
            display: flex;
            align-items: center;
            gap: 8px;
            white-space: nowrap;
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            animation: fitly-slide-down 0.3s ease;
        }
        .fitly-picker-banner[data-tone="warning"] {
            background: linear-gradient(135deg, #b45309, #dc2626);
        }
        .fitly-picker-banner[data-tone="error"] {
            background: linear-gradient(135deg, #991b1b, #7f1d1d);
        }
        @keyframes fitly-slide-down {
            from { opacity: 0; transform: translateX(-50%) translateY(-20px); }
            to   { opacity: 1; transform: translateX(-50%) translateY(0); }
        }
        .fitly-picker-banner kbd {
            background: rgba(255,255,255,0.2);
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 12px;
            font-family: inherit;
        }
    `;
    shadow.appendChild(style);

    const overlay = document.createElement('div');
    overlay.className = 'fitly-picker-overlay';
    shadow.appendChild(overlay);

    const banner = document.createElement('div');
    banner.className = 'fitly-picker-banner';
    banner.innerHTML = DEFAULT_BANNER_HTML;
    shadow.appendChild(banner);

    if (TEST_HOOKS) {
        TEST_HOOKS.host = host;
        TEST_HOOKS.shadow = shadow;
        TEST_HOOKS.overlay = overlay;
        TEST_HOOKS.banner = banner;
    }

    let currentHighlight = null;
    let highlightOutline = null;
    let bannerResetTimer = null;

    function resetBanner() {
        banner.innerHTML = DEFAULT_BANNER_HTML;
        delete banner.dataset.tone;
    }

    function flashBanner(message, tone = 'warning') {
        banner.innerHTML = message;
        banner.dataset.tone = tone;
        if (bannerResetTimer) {
            clearTimeout(bannerResetTimer);
        }
        bannerResetTimer = setTimeout(() => {
            bannerResetTimer = null;
            resetBanner();
        }, BANNER_RESET_DELAY);
    }

    function createHighlightOutline() {
        if (highlightOutline) return highlightOutline;
        highlightOutline = document.createElement('div');
        highlightOutline.setAttribute('data-fitly-highlight', '1');
        highlightOutline.style.cssText = `
            position: fixed;
            pointer-events: none;
            border: 3px solid #7c3aed;
            border-radius: 8px;
            box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.3), 0 4px 16px rgba(124, 58, 237, 0.4);
            z-index: 2147483647;
            transition: all 0.15s ease;
            display: none;
        `;
        document.body.appendChild(highlightOutline);
        return highlightOutline;
    }

    function rectContainsPoint(rect, x, y) {
        return rect
            && rect.width >= MIN_IMG_SIZE
            && rect.height >= MIN_IMG_SIZE
            && x >= rect.left
            && x <= rect.right
            && y >= rect.top
            && y <= rect.bottom;
    }

    function highlightElement(el) {
        if (!el || el === currentHighlight) return;
        currentHighlight = el;
        const outline = createHighlightOutline();
        const rect = el.getBoundingClientRect();
        outline.style.top = rect.top - 3 + 'px';
        outline.style.left = rect.left - 3 + 'px';
        outline.style.width = rect.width + 6 + 'px';
        outline.style.height = rect.height + 6 + 'px';
        outline.style.display = 'block';
    }

    function clearHighlight() {
        currentHighlight = null;
        if (highlightOutline) {
            highlightOutline.style.display = 'none';
        }
    }

    function isPickerOwnedNode(node) {
        return !!node?.closest?.('[data-fitly-picker-host], [data-fitly-highlight]');
    }

    function normalizeImageUrl(url) {
        if (!url || typeof url !== 'string') return null;
        const trimmed = url.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('//')) return `https:${trimmed}`;
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
            return trimmed;
        }
        try {
            return new URL(trimmed, window.location.href).href;
        } catch (_error) {
            return trimmed;
        }
    }

    function extractLargestSrcFromSrcset(srcset) {
        if (!srcset) return '';
        const candidates = srcset.split(',')
            .map((part) => part.trim().split(/\s+/))
            .filter((part) => part[0]);

        let bestUrl = '';
        let bestScore = -1;
        for (const [candidateUrl, descriptor] of candidates) {
            if (!candidateUrl) continue;
            let score = 0;
            if (descriptor?.endsWith('w')) {
                score = parseInt(descriptor, 10) || 0;
            } else if (descriptor?.endsWith('x')) {
                score = Math.round((parseFloat(descriptor) || 0) * 1000);
            }
            if (score >= bestScore) {
                bestScore = score;
                bestUrl = candidateUrl;
            }
        }
        return bestUrl;
    }

    function isPlaceholderUrl(url) {
        return /\b(lazy|placeholder|loading|spinner|blank|pixel|spacer|transparent)\b/i.test(url || '');
    }

    function getDataAttributeUrl(el, names) {
        for (const name of names) {
            const value = el.getAttribute(name);
            if (value) return normalizeImageUrl(value);
        }
        return null;
    }

    function getImageUrl(el) {
        if (!el) return null;

        const preferredDataAttrs = [
            'data-zoom-src',
            'data-zoom',
            'data-large-image',
            'data-large_image',
            'data-full-image',
            'data-full_image',
            'data-image',
            'data-src',
            'data-lazy-src',
            'data-original',
            'data-thumb-src',
        ];

        const directDataUrl = getDataAttributeUrl(el, preferredDataAttrs);
        if (directDataUrl && !isPlaceholderUrl(directDataUrl)) {
            return directDataUrl;
        }

        if (el.tagName === 'IMG') {
            const dataSrcset = el.getAttribute('data-srcset')
                || el.getAttribute('data-srcSet')
                || el.getAttribute('data-lazy-srcset')
                || el.getAttribute('data-lazy-srcSet');
            if (dataSrcset) {
                const candidate = normalizeImageUrl(extractLargestSrcFromSrcset(dataSrcset));
                if (candidate && !isPlaceholderUrl(candidate)) {
                    return candidate;
                }
            }

            const srcset = el.getAttribute('srcset');
            if (srcset) {
                const candidate = normalizeImageUrl(extractLargestSrcFromSrcset(srcset));
                if (candidate && !isPlaceholderUrl(candidate)) {
                    return candidate;
                }
            }

            const current = normalizeImageUrl(el.currentSrc || el.src || '');
            if (current && !isPlaceholderUrl(current)) {
                return current;
            }
        }

        try {
            const bg = window.getComputedStyle(el).backgroundImage;
            if (bg && bg !== 'none') {
                const match = bg.match(/url\(["']?([^"')]+)["']?\)/);
                if (match && match[1]) {
                    const bgUrl = normalizeImageUrl(match[1]);
                    if (bgUrl && !isPlaceholderUrl(bgUrl)) {
                        return bgUrl;
                    }
                }
            }
        } catch (_error) {
            // Ignore style read errors.
        }

        return null;
    }

    function imageElementToDataUrl(imgEl) {
        if (!imgEl || imgEl.tagName !== 'IMG') return null;
        if (!imgEl.complete || !imgEl.naturalWidth || !imgEl.naturalHeight) return null;

        try {
            const maxDim = 1600;
            const scale = Math.min(maxDim / imgEl.naturalWidth, maxDim / imgEl.naturalHeight, 1);
            const width = Math.max(1, Math.round(imgEl.naturalWidth * scale));
            const height = Math.max(1, Math.round(imgEl.naturalHeight * scale));
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;
            // FIX #11: Enable CORS so canvas stays untainted for cross-origin images
            imgEl.crossOrigin = 'anonymous';
            ctx.drawImage(imgEl, 0, 0, width, height);
            return canvas.toDataURL('image/jpeg', 0.9);
        } catch (_error) {
            return null;
        }
    }

    function blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    async function fetchUrlToDataUrl(url, referrerUrl) {
        try {
            const response = await fetch(url, {
                credentials: 'include',
                referrer: referrerUrl,
                referrerPolicy: 'strict-origin-when-cross-origin'
            });
            if (!response.ok) return null;
            const blob = await response.blob();
            if (!blob.type.startsWith('image/')) return null;
            if (blob.size > 10 * 1024 * 1024) return null;
            return await blobToDataUrl(blob);
        } catch (_error) {
            return null;
        }
    }

    // FIX #11: CORS bypass via extension service worker (same pattern as inject_image_hover_button.js)
    async function fetchViaServiceWorker(imageUrl, referrerUrl) {
        try {
            const response = await chrome.runtime.sendMessage({
                type: 'FETCH_IMAGE_FOR_CACHE',
                imageUrl,
                referrer: referrerUrl || window.location.href,
            });
            if (response?.success && response.base64) return response.base64;
            return null;
        } catch (_) {
            return null;
        }
    }

    async function resolveImageForTransfer(imageUrl, sourceElement, sourcePageUrl = window.location.href) {
        const originalUrl = imageUrl;
        if (!imageUrl) return { transferUrl: imageUrl, originalUrl };
        if (imageUrl.startsWith('data:')) return { transferUrl: imageUrl, originalUrl };

        if (sourceElement?.tagName === 'IMG') {
            const fromCanvas = imageElementToDataUrl(sourceElement);
            if (fromCanvas) {
                return { transferUrl: fromCanvas, originalUrl };
            }
        }

        if (imageUrl.startsWith('blob:')) {
            try {
                const response = await fetch(imageUrl);
                if (response.ok) {
                    const blob = await response.blob();
                    const dataUrl = await blobToDataUrl(blob);
                    return { transferUrl: dataUrl || imageUrl, originalUrl };
                }
            } catch (_error) {
                return { transferUrl: imageUrl, originalUrl };
            }
        }

        if (imageUrl.startsWith('http')) {
            const fetched = await fetchUrlToDataUrl(imageUrl, sourcePageUrl);
            if (fetched) {
                return { transferUrl: fetched, originalUrl };
            }
            // FIX #11: Try service worker proxy when direct fetch fails (CORS-blocked CDN images)
            const swFallback = await fetchViaServiceWorker(imageUrl, sourcePageUrl);
            if (swFallback) {
                return { transferUrl: swFallback, originalUrl };
            }
        }

        return { transferUrl: imageUrl, originalUrl };
    }

    function addCandidate(candidateMap, element, x, y, baseScore) {
        if (!element || isPickerOwnedNode(element)) return;

        const imageUrl = getImageUrl(element);
        if (!imageUrl) return;

        const rect = element.getBoundingClientRect();
        if (!rectContainsPoint(rect, x, y)) return;

        let score = baseScore;
        if (element.tagName === 'IMG') score += 20;
        if (element.tagName === 'PICTURE') score += 10;
        if (/product|gallery|media|image|photo|slider|carousel|magnify/i.test(element.className || '')) {
            score += 12;
        }
        if (rect.width >= 220 && rect.height >= 220) {
            score += 10;
        }

        const existing = candidateMap.get(element);
        if (!existing || score > existing.score) {
            candidateMap.set(element, {
                element,
                imageUrl,
                score,
            });
        }
    }

    function collectCandidatesFromNode(node, x, y, stackIndex, candidateMap) {
        let current = node;
        let depth = 0;

        while (current && depth < MAX_SCAN_DEPTH) {
            const depthPenalty = depth * 12;
            const stackPenalty = stackIndex * 8;
            const baseScore = 120 - depthPenalty - stackPenalty;

            addCandidate(candidateMap, current, x, y, baseScore);

            if (current.tagName === 'PICTURE') {
                addCandidate(candidateMap, current.querySelector('img'), x, y, baseScore - 4);
            }

            if (typeof current.querySelector === 'function') {
                addCandidate(candidateMap, current.querySelector('img'), x, y, baseScore - 10);
                addCandidate(candidateMap, current.querySelector('[style*="background-image"]'), x, y, baseScore - 14);
            }

            current = current.parentElement;
            depth += 1;
        }
    }

    function findImageAtPoint(x, y) {
        overlay.style.pointerEvents = 'none';
        const stack = typeof document.elementsFromPoint === 'function'
            ? document.elementsFromPoint(x, y)
            : [document.elementFromPoint(x, y)];
        overlay.style.pointerEvents = 'all';

        const candidateMap = new Map();
        stack
            .filter(Boolean)
            .filter((node) => !isPickerOwnedNode(node))
            .forEach((node, index) => collectCandidatesFromNode(node, x, y, index, candidateMap));

        const ranked = [...candidateMap.values()].sort((a, b) => b.score - a.score);
        return ranked[0] || null;
    }

    function onMouseMove(event) {
        const match = findImageAtPoint(event.clientX, event.clientY);
        if (match?.element) {
            highlightElement(match.element);
            overlay.style.cursor = 'pointer';
        } else {
            clearHighlight();
            overlay.style.cursor = 'crosshair';
        }
    }

    async function onMouseClick(event) {
        event.preventDefault();
        event.stopPropagation();

        const match = findImageAtPoint(event.clientX, event.clientY);
        if (!match?.element || !match.imageUrl) {
            flashBanner('Khong bat duoc anh nay. Thu click truc tiep vao anh san pham hoac nhan <kbd>ESC</kbd> de huy.', 'warning');
            return;
        }

        try {
            const resolved = await resolveImageForTransfer(match.imageUrl, match.element, window.location.href);
            const response = await chrome.runtime.sendMessage({
                type: 'CONTEXT_TRYON_IMAGE',
                data: {
                    srcUrl: resolved?.transferUrl || match.imageUrl,
                    originalUrl: resolved?.originalUrl || match.imageUrl,
                    pageUrl: window.location.href,
                }
            });
            if (response?.success === false) {
                throw new Error(response.error || 'Message rejected');
            }
            cleanup();
        } catch (error) {
            console.warn('[Fitly Picker] Failed to send message:', error);
            flashBanner('Fitly chua nhan duoc anh nay. Thu click lai vao anh hoac nhan <kbd>ESC</kbd> de huy.', 'error');
        }
    }

    function onKeyDown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            cleanup();
        }
    }

    function cleanup() {
        overlay.removeEventListener('mousemove', onMouseMove);
        overlay.removeEventListener('click', onMouseClick);
        document.removeEventListener('keydown', onKeyDown, true);
        if (bannerResetTimer) {
            clearTimeout(bannerResetTimer);
            bannerResetTimer = null;
        }

        clearHighlight();
        if (highlightOutline) {
            highlightOutline.remove();
            highlightOutline = null;
        }

        host.remove();
        window.__fitlyPickerActive = false;

        if (TEST_HOOKS) {
            TEST_HOOKS.cleanedUp = true;
        }
    }

    overlay.addEventListener('mousemove', onMouseMove);
    overlay.addEventListener('click', onMouseClick);
    document.addEventListener('keydown', onKeyDown, true);

    setTimeout(() => {
        if (window.__fitlyPickerActive) {
            cleanup();
        }
    }, 60000);
})();
