/**
 * File: region_capture_mode.js
 * Purpose: Cho phép user kéo chọn vùng bất kỳ trên trang web để chụp screenshot — bypass anti-copy
 * Layer: Content Script / UI Overlay
 * Domain: Image Capture → [try-on flow]
 *
 * Data Contract:
 * - Input:  Inject vào tab khi user bấm "Chụp vùng" từ popup hoặc context menu
 * - Output: Gửi 'CAPTURE_REGION' với tọa độ {x, y, width, height, devicePixelRatio} → background crop → try-on
 *
 * Flow:
 * 1. Inject Shadow DOM overlay (full viewport, semi-transparent)
 * 2. User nhấn chuột + kéo → vẽ selection rectangle (crosshair cursor)
 * 3. Khi nhả chuột → gửi CAPTURE_REGION message → background crop screenshot
 * 4. ESC hoặc click không kéo → thoát
 *
 * Security: Shadow DOM mode: 'closed' — isolation hoàn toàn.
 * Edge Cases: High DPI screens, scrolled pages, iframe pages.
 */

(function () {
    'use strict';

    // Tránh inject nhiều lần
    if (window.__fitlyRegionCaptureActive) return;
    window.__fitlyRegionCaptureActive = true;

    // [Security] Escape HTML to prevent XSS in innerHTML usage
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    const MIN_CAPTURE_SIZE = 30; // Minimum selection size in CSS pixels

    // ==========================================
    // SHADOW DOM OVERLAY
    // ==========================================

    const host = document.createElement('div');
    host.setAttribute('data-fitly-region-capture-host', '1');
    host.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147483646;pointer-events:none;';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
        :host {
            all: initial !important;
        }

        .fitly-region-overlay {
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(0, 0, 0, 0.35);
            z-index: 2147483646;
            pointer-events: all;
            cursor: crosshair;
        }

        .fitly-region-banner {
            position: fixed;
            top: 16px;
            left: 50%;
            transform: translateX(-50%);
            background: linear-gradient(135deg, #0ea5e9, #7c3aed);
            color: white;
            padding: 10px 24px;
            border-radius: 24px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            font-size: 14px;
            font-weight: 600;
            box-shadow: 0 4px 20px rgba(14, 165, 233, 0.5);
            z-index: 2147483647;
            pointer-events: none;
            display: flex;
            align-items: center;
            gap: 8px;
            white-space: nowrap;
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            animation: fitly-region-slide-down 0.3s ease;
        }

        @keyframes fitly-region-slide-down {
            from { opacity: 0; transform: translateX(-50%) translateY(-20px); }
            to   { opacity: 1; transform: translateX(-50%) translateY(0); }
        }

        .fitly-region-banner kbd {
            background: rgba(255,255,255,0.2);
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 12px;
            font-family: inherit;
        }

        /* Selection rectangle */
        .fitly-selection-box {
            position: fixed;
            border: 2px solid #7c3aed;
            border-radius: 4px;
            background: rgba(124, 58, 237, 0.08);
            box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.3),
                        0 0 20px rgba(124, 58, 237, 0.15);
            z-index: 2147483647;
            pointer-events: none;
            display: none;
        }

        /* Selection handles (corner dots) */
        .fitly-selection-box::before,
        .fitly-selection-box::after {
            content: '';
            position: absolute;
            width: 8px;
            height: 8px;
            background: #7c3aed;
            border-radius: 50%;
            box-shadow: 0 0 4px rgba(124, 58, 237, 0.6);
        }
        .fitly-selection-box::before {
            top: -4px; left: -4px;
        }
        .fitly-selection-box::after {
            bottom: -4px; right: -4px;
        }

        /* Size indicator */
        .fitly-size-indicator {
            position: fixed;
            background: rgba(30, 30, 40, 0.9);
            color: white;
            padding: 4px 10px;
            border-radius: 6px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', monospace;
            font-size: 11px;
            font-weight: 500;
            z-index: 2147483647;
            pointer-events: none;
            display: none;
            backdrop-filter: blur(8px);
            -webkit-backdrop-filter: blur(8px);
            white-space: nowrap;
        }

        /* Darkened regions outside selection */
        .fitly-dim-top, .fitly-dim-bottom, .fitly-dim-left, .fitly-dim-right {
            position: fixed;
            background: rgba(0, 0, 0, 0.45);
            z-index: 2147483646;
            pointer-events: none;
            transition: none;
        }

        /* Processing overlay */
        .fitly-processing {
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(0, 0, 0, 0.6);
            z-index: 2147483647;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 12px;
            pointer-events: all;
        }

        .fitly-processing-spinner {
            width: 36px;
            height: 36px;
            border: 3px solid rgba(255,255,255,0.2);
            border-top-color: #7c3aed;
            border-radius: 50%;
            animation: fitly-spin 0.8s linear infinite;
        }

        @keyframes fitly-spin {
            to { transform: rotate(360deg); }
        }

        .fitly-processing-text {
            color: white;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            font-size: 14px;
            font-weight: 500;
        }
    `;
    shadow.appendChild(style);

    // Main overlay
    const overlay = document.createElement('div');
    overlay.className = 'fitly-region-overlay';
    shadow.appendChild(overlay);

    // Banner instruction
    const banner = document.createElement('div');
    banner.className = 'fitly-region-banner';
    banner.innerHTML = '📷 Kéo chọn vùng ảnh quần áo — <kbd>ESC</kbd> để huỷ';
    shadow.appendChild(banner);

    // Selection box
    const selectionBox = document.createElement('div');
    selectionBox.className = 'fitly-selection-box';
    shadow.appendChild(selectionBox);

    // Size indicator
    const sizeIndicator = document.createElement('div');
    sizeIndicator.className = 'fitly-size-indicator';
    shadow.appendChild(sizeIndicator);

    // Dim regions (4 rectangles around selection)
    const dimTop = document.createElement('div');
    dimTop.className = 'fitly-dim-top';
    const dimBottom = document.createElement('div');
    dimBottom.className = 'fitly-dim-bottom';
    const dimLeft = document.createElement('div');
    dimLeft.className = 'fitly-dim-left';
    const dimRight = document.createElement('div');
    dimRight.className = 'fitly-dim-right';
    // Initially hidden — shown only during drag
    [dimTop, dimBottom, dimLeft, dimRight].forEach(el => {
        el.style.display = 'none';
        shadow.appendChild(el);
    });

    // ==========================================
    // SELECTION STATE
    // ==========================================

    let isDragging = false;
    let startX = 0;
    let startY = 0;

    // ==========================================
    // EVENT HANDLERS
    // ==========================================

    function onMouseDown(e) {
        e.preventDefault();
        e.stopPropagation();
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;

        // Hide overlay background when starting selection
        overlay.style.background = 'transparent';

        // Show dim regions
        [dimTop, dimBottom, dimLeft, dimRight].forEach(el => {
            el.style.display = 'block';
        });

        // Reset selection box
        selectionBox.style.display = 'block';
        selectionBox.style.left = startX + 'px';
        selectionBox.style.top = startY + 'px';
        selectionBox.style.width = '0px';
        selectionBox.style.height = '0px';

        sizeIndicator.style.display = 'block';
    }

    function onMouseMove(e) {
        if (!isDragging) return;
        e.preventDefault();

        const currentX = e.clientX;
        const currentY = e.clientY;

        // Calculate selection rectangle (support drag in any direction)
        const x = Math.min(startX, currentX);
        const y = Math.min(startY, currentY);
        const w = Math.abs(currentX - startX);
        const h = Math.abs(currentY - startY);

        // Update selection box
        selectionBox.style.left = x + 'px';
        selectionBox.style.top = y + 'px';
        selectionBox.style.width = w + 'px';
        selectionBox.style.height = h + 'px';

        // Update dim regions
        const vpW = window.innerWidth;
        const vpH = window.innerHeight;

        // Top dim: full width, from top to selection top
        dimTop.style.top = '0';
        dimTop.style.left = '0';
        dimTop.style.width = vpW + 'px';
        dimTop.style.height = y + 'px';

        // Bottom dim: full width, from selection bottom to viewport bottom
        dimBottom.style.top = (y + h) + 'px';
        dimBottom.style.left = '0';
        dimBottom.style.width = vpW + 'px';
        dimBottom.style.height = (vpH - y - h) + 'px';

        // Left dim: from selection top to selection bottom, left edge to selection left
        dimLeft.style.top = y + 'px';
        dimLeft.style.left = '0';
        dimLeft.style.width = x + 'px';
        dimLeft.style.height = h + 'px';

        // Right dim: from selection top to selection bottom, selection right to right edge
        dimRight.style.top = y + 'px';
        dimRight.style.left = (x + w) + 'px';
        dimRight.style.width = (vpW - x - w) + 'px';
        dimRight.style.height = h + 'px';

        // Update size indicator
        sizeIndicator.textContent = `${Math.round(w)} × ${Math.round(h)} px`;
        sizeIndicator.style.left = (x + w + 8) + 'px';
        sizeIndicator.style.top = (y + h + 8) + 'px';

        // Keep indicator inside viewport
        const indRect = sizeIndicator.getBoundingClientRect();
        if (indRect.right > vpW - 8) {
            sizeIndicator.style.left = (x - indRect.width - 8) + 'px';
        }
        if (indRect.bottom > vpH - 8) {
            sizeIndicator.style.top = (y - indRect.height - 8) + 'px';
        }
    }

    function onMouseUp(e) {
        if (!isDragging) return;
        isDragging = false;
        e.preventDefault();
        e.stopPropagation();

        const currentX = e.clientX;
        const currentY = e.clientY;

        const x = Math.min(startX, currentX);
        const y = Math.min(startY, currentY);
        const w = Math.abs(currentX - startX);
        const h = Math.abs(currentY - startY);

        // Validate minimum size
        if (w < MIN_CAPTURE_SIZE || h < MIN_CAPTURE_SIZE) {
            // Too small — show feedback and reset
            banner.innerHTML = '⚠️ Vùng chọn quá nhỏ — hãy kéo rộng hơn';
            banner.style.background = 'linear-gradient(135deg, #dc2626, #f97316)';
            setTimeout(() => {
                banner.innerHTML = '📷 Kéo chọn vùng ảnh quần áo — <kbd>ESC</kbd> để huỷ';
                banner.style.background = 'linear-gradient(135deg, #0ea5e9, #7c3aed)';
            }, 2000);

            // Reset UI
            resetSelection();
            return;
        }

        // Valid selection — capture!
        captureRegion(x, y, w, h);
    }

    function onKeyDown(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            cleanup();
        }
    }

    // ==========================================
    // CAPTURE LOGIC
    // ==========================================

    function captureRegion(x, y, w, h) {
        // Hide the capture UI before captureVisibleTab runs, otherwise the
        // semi-transparent overlays get baked into the screenshot.
        hideUiForCapture();

        const dpr = window.devicePixelRatio || 1;
        try {
            chrome.runtime.sendMessage({
                type: 'CAPTURE_REGION',
                data: {
                    x: Math.round(x),
                    y: Math.round(y),
                    width: Math.round(w),
                    height: Math.round(h),
                    devicePixelRatio: dpr,
                    pageUrl: window.location.href
                }
            }, (response) => {
                if (chrome.runtime.lastError) {
                    console.warn('[Fitly Region] Message error:', chrome.runtime.lastError.message);
                    restoreUiAfterCaptureFailure('Không thể chụp. Thử reload trang.');
                    setTimeout(cleanup, 2000);
                    return;
                }

                if (response && response.success) {
                    cleanup();
                } else {
                    console.warn('[Fitly Region] Capture failed:', response?.error);
                    restoreUiAfterCaptureFailure(response?.error || 'Lỗi không xác định');
                    setTimeout(cleanup, 2000);
                }
            });
        } catch (err) {
            console.warn('[Fitly Region] Failed to send message:', err);
            restoreUiAfterCaptureFailure('Extension bị lỗi. Vui lòng reload trang.');
            setTimeout(cleanup, 2000);
        }
    }

    // ==========================================
    // UI HELPERS
    // ==========================================

    function resetSelection() {
        overlay.style.background = 'rgba(0, 0, 0, 0.35)';
        selectionBox.style.display = 'none';
        sizeIndicator.style.display = 'none';
        [dimTop, dimBottom, dimLeft, dimRight].forEach(el => {
            el.style.display = 'none';
        });
    }

    function hideSelectionUi() {
        selectionBox.style.display = 'none';
        sizeIndicator.style.display = 'none';
        banner.style.display = 'none';
        [dimTop, dimBottom, dimLeft, dimRight].forEach(el => {
            el.style.display = 'none';
        });
        overlay.style.background = 'transparent';
    }

    function hideUiForCapture() {
        hideSelectionUi();
        host.style.display = 'none';
    }

    function restoreUiAfterCaptureFailure(message) {
        host.style.display = '';
        banner.style.display = 'flex';
        overlay.style.background = 'rgba(0, 0, 0, 0.35)';
        selectionBox.style.display = 'block';
        sizeIndicator.style.display = 'block';

        showError(message);
    }

    function showError(message) {
        const processing = shadow.querySelector('.fitly-processing');
        if (processing) {
            processing.innerHTML = `
                <div class="fitly-processing-text" style="color: #fca5a5;">⚠️ ${escapeHtml(message)}</div>
            `;
            return;
        }

        banner.innerHTML = `⚠️ ${escapeHtml(message)}`;
        banner.style.background = 'linear-gradient(135deg, #dc2626, #f97316)';
    }

    // ==========================================
    // SETUP & CLEANUP
    // ==========================================

    function cleanup() {
        overlay.removeEventListener('mousedown', onMouseDown);
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('mouseup', onMouseUp, true);
        document.removeEventListener('keydown', onKeyDown, true);

        host.remove();
        window.__fitlyRegionCaptureActive = false;
    }

    // Bind events
    overlay.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('keydown', onKeyDown, true);

    // Auto-cleanup after 120 seconds (safety net)
    setTimeout(() => {
        if (window.__fitlyRegionCaptureActive) {
            cleanup();
        }
    }, 120000);

})();
