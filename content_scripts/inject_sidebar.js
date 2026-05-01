/**
 * File: inject_sidebar.js
 * Purpose: Content script để inject sidebar và lắng nghe image selection
 * 
 * Input: Messages từ service worker
 * Output: Image selection events, sidebar toggle
 * 
 * Flow:
 * 1. Lắng nghe messages từ background
 * 2. Bật chế độ chọn ảnh khi được yêu cầu
 * 3. Gửi image URL được chọn về sidebar
 * 4. Support for lazy-loaded images and modern image formats
 */

(function () {
    'use strict';

    let isSelectionMode = false;
    let selectedImages = new Set();
    let tooltip = null;

    // ==========================================
    // MESSAGE LISTENER
    // ==========================================

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        switch (message.type) {
            case 'CAPTURE_IMAGE':
                // Gửi image URL về sidebar
                chrome.runtime.sendMessage({
                    type: 'IMAGE_SELECTED',
                    imageUrl: message.imageUrl,
                    originalUrl: message.originalUrl || message.imageUrl,
                    sourceUrl: message.sourceUrl || null
                });
                sendResponse({ success: true });
                break;

            case 'START_IMAGE_SELECTION':
                enableImageSelection();
                sendResponse({ success: true });
                break;

            case 'STOP_IMAGE_SELECTION':
                disableImageSelection();
                sendResponse({ success: true });
                break;

            /**
             * GET_IMAGE_CONTEXT: Handled by the enhanced listener below (line ~1430)
             * that uses lastRightClickedElement for better accuracy.
             */

            default:
                sendResponse({ success: false, error: 'Unknown message type' });

        }
        return true;
    });

    // ==========================================
    // IMAGE SELECTION MODE
    // ==========================================

    function enableImageSelection() {
        if (isSelectionMode) return;

        isSelectionMode = true;
        document.body.style.cursor = 'crosshair';

        // Find all images including lazy-loaded ones
        const images = findAllImages();

        images.forEach(img => {
            if (isValidClothingImage(img)) {
                img.classList.add('vt-selectable');
                img.addEventListener('pointerdown', handleImagePointerDown, true);
                img.addEventListener('click', handleImageClick, true);
                img.addEventListener('mouseenter', handleImageHover);
                img.addEventListener('mouseleave', handleImageLeave);
                selectedImages.add(img);
            }
        });

        // Check if we found any images
        if (selectedImages.size === 0) {
            showNotification(window.t ? window.t('no_clothing_found') : '😔 Xin lỗi! Không tìm thấy ảnh quần áo phù hợp trên trang này', 'warning');
            showAlternativeOptions();
            disableImageSelection();
            return;
        }

        // Create tooltip
        createTooltip();

        // Add escape listener
        document.addEventListener('keydown', handleEscape);

        // Observe for new images (lazy loading)
        observeNewImages();

        showNotification(`Tìm thấy ${selectedImages.size} ảnh. Click để chọn.`);
    }

    // Show alternative options when image selection fails
    function showAlternativeOptions() {
        // Remove existing modal
        const existing = document.querySelector('.vt-alt-modal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.className = 'vt-alt-modal';
        modal.innerHTML = `
            <div class="vt-alt-content">
                <div class="vt-alt-header">
                    <span class="vt-alt-icon">😔</span>
                    <h3>${window.t ? window.t('cannot_get_image') : 'Không thể lấy ảnh từ trang này'}</h3>
                </div>
                <p>${window.t ? window.t('protected_image_help') : 'Một số trang web bảo vệ ảnh của họ. Đừng lo, bạn có thể thử các cách sau:'}</p>
                <div class="vt-alt-options">
                    <button class="vt-alt-btn vt-alt-url" data-action="paste-url">
                        <span class="vt-alt-btn-icon">🔗</span>
                        <span class="vt-alt-btn-text">
                            <strong>${window.t ? window.t('paste_image_url') : 'Dán URL ảnh'}</strong>
                            <small>${window.t ? window.t('copy_image_address') : 'Chuột phải vào ảnh → Copy image address'}</small>
                        </span>
                    </button>
                    <button class="vt-alt-btn vt-alt-upload" data-action="upload-image">
                        <span class="vt-alt-btn-icon">📤</span>
                        <span class="vt-alt-btn-text">
                            <strong>${window.t ? window.t('upload_image') : 'Tải ảnh lên'}</strong>
                            <small>${window.t ? window.t('upload_image_sub') : 'Chọn ảnh từ máy tính của bạn'}</small>
                        </span>
                    </button>
                    <button class="vt-alt-btn vt-alt-screenshot" data-action="screenshot">
                        <span class="vt-alt-btn-icon">📸</span>
                        <span class="vt-alt-btn-text">
                            <strong>${window.t ? window.t('screenshot') : 'Chụp màn hình'}</strong>
                            <small>${window.t ? window.t('screenshot_sub') : 'Chụp phần ảnh quần áo bạn muốn thử'}</small>
                        </span>
                    </button>
                </div>
                <input type="file" id="vt-alt-file-input" accept="image/*" style="display: none;">
                <button class="vt-alt-close">${window.t ? window.t('close') : 'Đóng'}</button>
            </div>
        `;
        document.body.appendChild(modal);

        // Add event listeners
        modal.querySelector('.vt-alt-close').addEventListener('click', () => {
            modal.remove();
        });

        // File input change listener
        modal.querySelector('#vt-alt-file-input').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                if (file.size > 10 * 1024 * 1024) {
                    showNotification(window.t ? window.t('image_too_large') : 'Ảnh quá lớn (tối đa 10MB)', 'error');
                    return;
                }
                if (!file.type.startsWith('image/')) {
                    showNotification(window.t ? window.t('select_image_file') : 'Vui lòng chọn file ảnh', 'error');
                    return;
                }

                const reader = new FileReader();
                reader.onload = (event) => {
                    chrome.runtime.sendMessage({
                        type: 'IMAGE_SELECTED',
                        imageUrl: event.target.result,
                        originalUrl: event.target.result,
                        sourceUrl: window.location.href
                    });
                    modal.remove();
                    showNotification(window.t ? window.t('get_image_success') : '✅ Đã tải ảnh lên!', 'success');
                };
                reader.readAsDataURL(file);
            }
        });

        modal.querySelectorAll('.vt-alt-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const action = btn.dataset.action;

                if (action === 'paste-url') {
                    modal.remove();
                    promptForImageUrl();
                } else if (action === 'upload-image') {
                    // Trigger file input
                    modal.querySelector('#vt-alt-file-input').click();
                } else if (action === 'screenshot') {
                    modal.remove();
                    showNotification('💡 Mẹo: Windows: Win+Shift+S | Mac: Cmd+Shift+4', 'info');
                }
            });
        });

        // Close when clicking outside
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.remove();
            }
        });
    }

    // Prompt user for image URL
    function promptForImageUrl() {
        const url = prompt(window.t ? window.t('paste_url_prompt') : 'Dán URL ảnh quần áo vào đây:\n(Chuột phải vào ảnh → Copy image address)');

        if (url && url.trim()) {
            validateAndUseImageUrl(url.trim());
        }
    }

    // Validate image URL and send to sidebar
    async function validateAndUseImageUrl(url) {
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            showNotification(window.t ? window.t('invalid_url_error') : '❌ URL không hợp lệ. Phải bắt đầu bằng http:// hoặc https://', 'error');
            return;
        }

        showNotification(window.t ? window.t('checking_image_info') : '🔄 Đang kiểm tra ảnh...', 'info');

        try {
            // Try to load the image
            const isValid = await testImageUrl(url);

            if (isValid) {
                const resolvedUrl = await normalizeImageForTransfer(url, null);
                chrome.runtime.sendMessage({
                    type: 'IMAGE_SELECTED',
                    imageUrl: resolvedUrl || url,
                    originalUrl: url,
                    sourceUrl: window.location.href
                });
                showNotification(window.t ? window.t('get_image_success') : '✅ Đã lấy ảnh thành công!', 'success');
            } else {
                showImageLoadError(url);
            }
        } catch (error) {
            console.error('Image validation error:', error);
            showImageLoadError(url);
        }
    }

    // Test if image URL is loadable
    function testImageUrl(url) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';

            const timeout = setTimeout(() => {
                resolve(false);
            }, 10000);

            img.onload = () => {
                clearTimeout(timeout);
                resolve(true);
            };

            img.onerror = () => {
                clearTimeout(timeout);
                // Still try to use it - some images block direct loading but work through API
                resolve(true);
            };

            img.src = url;
        });
    }

    // Show error when image can't be loaded
    function showImageLoadError(url) {
        // Remove existing modal
        const existing = document.querySelector('.vt-error-modal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.className = 'vt-error-modal';
        modal.innerHTML = `
            <div class="vt-error-content">
                <div class="vt-error-header">
                    <span class="vt-error-icon">😅</span>
                    <h3>${window.t ? window.t('image_unavailable') : 'Oops! Không thể tải ảnh này'}</h3>
                </div>
                <p>${window.t ? window.t('image_protected') : 'Trang web này có thể đang chặn việc lấy ảnh trực tiếp. Điều này khá phổ biến với các trang thương mại điện tử.'}</p>
                <div class="vt-error-suggestion">
                    <strong>${window.t ? window.t('suggestion_label') : '💡 Gợi ý:'}</strong>
                    <ol>
                        <li>${window.t ? window.t('suggest_save_first') : 'Thử lưu ảnh về máy trước'}</li>
                        <li>${window.t ? window.t('suggest_upload_sidebar') : 'Sau đó tải lên trong Fitly sidebar'}</li>
                    </ol>
                </div>
                <div class="vt-error-actions">
                    <button class="vt-error-btn vt-error-retry">${window.t ? window.t('retry_other_url') : 'Thử URL khác'}</button>
                    <button class="vt-error-btn vt-error-use-anyway">${window.t ? window.t('use_anyway') : 'Vẫn thử dùng URL này'}</button>
                    <button class="vt-error-btn vt-error-close">${window.t ? window.t('close') : 'Đóng'}</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Event listeners
        modal.querySelector('.vt-error-retry').addEventListener('click', () => {
            modal.remove();
            promptForImageUrl();
        });

        modal.querySelector('.vt-error-use-anyway').addEventListener('click', () => {
            modal.remove();
            chrome.runtime.sendMessage({
                type: 'IMAGE_SELECTED',
                imageUrl: url,
                originalUrl: url,
                sourceUrl: window.location.href
            });
            showNotification(window.t ? window.t('image_added_warning_local') : 'Đã thêm ảnh. Nếu không hiển thị, hãy thử lưu ảnh về máy.', 'warning');
        });

        modal.querySelector('.vt-error-close').addEventListener('click', () => {
            modal.remove();
        });

        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.remove();
            }
        });
    }

    function findAllImages() {
        const images = [];

        // Regular img elements
        document.querySelectorAll('img').forEach(img => images.push(img));

        // Background images in divs (common in product pages)
        document.querySelectorAll('[style*="background-image"]').forEach(el => {
            const style = el.getAttribute('style');
            const match = style.match(/url\(['"]?([^'"]+)['"]?\)/);
            if (match && match[1]) {
                // Create a fake img-like object for consistent handling
                el._vtImageUrl = match[1];
                images.push(el);
            }
        });

        // Picture elements with source
        document.querySelectorAll('picture source').forEach(source => {
            const srcset = source.getAttribute('srcset');
            if (srcset) {
                const parent = source.closest('picture');
                if (parent) {
                    const img = parent.querySelector('img');
                    if (img) images.push(img);
                }
            }
        });

        return images;
    }

    function isValidClothingImage(element) {
        // Get dimensions
        const rect = element.getBoundingClientRect();
        const width = rect.width || element.naturalWidth || 0;
        const height = rect.height || element.naturalHeight || 0;

        // Minimum size check (at least 100x100)
        if (width < 100 || height < 100) return false;

        // Skip very small images (icons, buttons)
        if (width < 50 && height < 50) return false;

        // Skip hidden images
        if (rect.width === 0 || rect.height === 0) return false;

        // Get image URL
        const src = getImageUrl(element);
        if (!src) return false;

        // Skip data URIs that are too small (probably icons)
        if (src.startsWith('data:') && src.length < 1000) return false;

        // Skip common non-clothing images
        const skipPatterns = [
            /logo/i,
            /icon/i,
            /avatar/i,
            /profile/i,
            /sprite/i,
            /banner/i,
            /badge/i,
            /rating/i,
            /star/i,
            /cart/i,
            /payment/i,
            /visa|mastercard|paypal/i,
            /placeholder/i,
            /loading/i,
            /spinner/i,
        ];

        for (const pattern of skipPatterns) {
            if (pattern.test(src)) return false;
        }

        return true;
    }

    function getImageUrl(element) {
        let url = null;
        // Check for our stored URL (for background images)
        if (element._vtImageUrl) url = element._vtImageUrl;

        if (!url) {
            // Prefer actual displayed source first (more reliable than lazy attributes)
            const currentSrc = element.currentSrc || element.src;
            if (currentSrc) url = currentSrc;
        }

        if (!url) {
            // Check srcset first for high-res images
            const srcset = element.getAttribute('srcset');
            if (srcset) {
                const sources = srcset.split(',').map(s => s.trim().split(/\s+/));
                // Get the largest image
                let largest = sources[sources.length - 1];
                if (largest && largest[0]) {
                    url = largest[0];
                }
            }
        }

        if (!url) {
            // Check data-src for lazy-loaded images
            const dataSrc = element.getAttribute('data-src') ||
                element.getAttribute('data-lazy-src') ||
                element.getAttribute('data-original');
            if (dataSrc) url = dataSrc;
        }

        if (!url) {
            // Regular src
            url = element.currentSrc || element.src;
        }

        // Đảm bảo URL là absolute
        if (url && !url.startsWith('http') && !url.startsWith('data:')) {
            try {
                return new URL(url, window.location.href).href;
            } catch (e) {
                return url;
            }
        }

        return url;
    }

    // Convert blob URLs to data URLs so sidebar can render them
    async function normalizeImageForTransfer(url, element) {
        if (!url) return null;
        if (url.startsWith('data:')) return url;
        if (element?.tagName === 'IMG') {
            const local = imageElementToDataUrl(element);
            if (local) return local;
        }
        if (url.startsWith('blob:')) {
            try {
                const response = await fetch(url);
                // BUG #9: Missing response.ok check — would call blob() on error status responses.
                if (!response.ok) throw new Error('Blob fetch not OK');
                const blob = await response.blob();
                return await blobToDataUrl(blob);
            } catch (err) {
                console.warn('[Fitly] Failed to convert blob URL:', err?.message || err);
                return url;
            }
        }
        if (url.startsWith('http')) {
            // BUG #2 (HIGH): Direct fetch fails on CORS-blocked CDN images (ZARA, H&M, ASOS).
            // Bypass CORS via the extension service worker, which has host permissions.
            const swResult = await fetchViaServiceWorker(url, window.location.href);
            if (swResult) return swResult;

            // Direct fetch as final fallback (may still CORS-block for strict CDNs).
            try {
                const response = await fetch(url, {
                    credentials: 'include',
                    referrer: window.location.href,
                    referrerPolicy: 'strict-origin-when-cross-origin'
                });
                if (response.ok) {
                    const blob = await response.blob();
                    if (blob.type.startsWith('image/') && blob.size <= 10 * 1024 * 1024) {
                        return await blobToDataUrl(blob);
                    }
                }
            } catch (_e) {
                // fallback to original URL
            }
        }
        return url;
    }

    // BUG #2 (HIGH): CORS bypass via extension service worker — same pattern as inject_image_hover_button.js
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

    function imageElementToDataUrl(imgEl) {
        if (!imgEl || imgEl.tagName !== 'IMG') return null;
        if (!imgEl.complete || !imgEl.naturalWidth || !imgEl.naturalHeight) return null;
        try {
            const maxDim = 1600;
            const scale = Math.min(maxDim / imgEl.naturalWidth, maxDim / imgEl.naturalHeight, 1);
            const w = Math.max(1, Math.round(imgEl.naturalWidth * scale));
            const h = Math.max(1, Math.round(imgEl.naturalHeight * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;
            // BUG #3 (HIGH): Enable CORS so canvas stays untainted for cross-origin images.
            // Without this, toDataURL() throws SecurityError on CORS-protected CDN images.
            imgEl.crossOrigin = 'anonymous';
            ctx.drawImage(imgEl, 0, 0, w, h);
            return canvas.toDataURL('image/jpeg', 0.9);
        } catch (_) {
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

    function suppressSelectionEvent(event) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') {
            event.stopImmediatePropagation();
        }
    }

    function handleImagePointerDown(event) {
        suppressSelectionEvent(event);
    }

    async function handleImageClick(event) {
        suppressSelectionEvent(event);

        const element = event.currentTarget;
        const imageUrl = getImageUrl(element);

        if (imageUrl) {
            showNotification('Đang xử lý ảnh...', 'info');
            const resolvedUrl = await normalizeImageForTransfer(imageUrl, element);
            // Send to sidebar
            chrome.runtime.sendMessage({
                type: 'IMAGE_SELECTED',
                imageUrl: resolvedUrl || imageUrl,
                originalUrl: imageUrl,
                sourceUrl: window.location.href
            });

            disableImageSelection();
            showNotification('Đã chọn ảnh!', 'success');
        }
    }

    function handleImageHover(event) {
        const element = event.currentTarget;
        const rect = element.getBoundingClientRect();

        if (tooltip) {
            tooltip.style.display = 'block';
            tooltip.style.left = `${rect.left + rect.width / 2}px`;
            tooltip.style.top = `${rect.top - 40}px`;
        }
    }

    function handleImageLeave() {
        if (tooltip) {
            tooltip.style.display = 'none';
        }
    }

    function disableImageSelection() {
        isSelectionMode = false;
        document.body.style.cursor = '';

        selectedImages.forEach(img => {
            img.classList.remove('vt-selectable');
            img.removeEventListener('pointerdown', handleImagePointerDown, true);
            img.removeEventListener('click', handleImageClick, true);
            img.removeEventListener('mouseenter', handleImageHover);
            img.removeEventListener('mouseleave', handleImageLeave);
        });
        selectedImages.clear();

        document.removeEventListener('keydown', handleEscape);

        // Remove tooltip
        if (tooltip) {
            tooltip.remove();
            tooltip = null;
        }

        // Disconnect observer
        if (window._vtObserver) {
            window._vtObserver.disconnect();
            window._vtObserver = null;
        }
    }

    function handleEscape(event) {
        if (event.key === 'Escape') {
            disableImageSelection();
            showNotification('Đã hủy chọn ảnh');
        }
    }

    // ==========================================
    // MUTATION OBSERVER (for lazy-loaded images)
    // ==========================================

    function observeNewImages() {
        if (window._vtObserver) return;

        window._vtObserver = new MutationObserver((mutations) => {
            if (!isSelectionMode) return;

            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (node.nodeName === 'IMG' && isValidClothingImage(node)) {
                        node.classList.add('vt-selectable');
                        node.addEventListener('pointerdown', handleImagePointerDown, true);
                        node.addEventListener('click', handleImageClick, true);
                        node.addEventListener('mouseenter', handleImageHover);
                        node.addEventListener('mouseleave', handleImageLeave);
                        selectedImages.add(node);
                    }
                });
            });
        });

        window._vtObserver.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    // ==========================================
    // UI HELPERS
    // ==========================================

    function createTooltip() {
        tooltip = document.createElement('div');
        tooltip.className = 'vt-tooltip';
        tooltip.textContent = 'Click để thử đồ';
        tooltip.style.display = 'none';
        document.body.appendChild(tooltip);
    }

    function showNotification(message, type = 'info') {
        // Remove existing notification
        const existing = document.querySelector('.vt-notification');
        if (existing) existing.remove();

        const icons = {
            success: '✓',
            error: '✗',
            warning: '⚠️',
            info: '👗'
        };

        const notification = document.createElement('div');
        notification.className = `vt-notification vt-notification-${type}`;
        notification.innerHTML = `
            <span class="vt-notification-icon">${icons[type] || icons.info}</span>
            <span class="vt-notification-text">${message}</span>
        `;
        document.body.appendChild(notification);

        // Remove after delay (longer for warnings/errors)
        const delay = (type === 'warning' || type === 'error') ? 5000 : 3000;
        setTimeout(() => {
            notification.classList.add('vt-notification-hide');
            setTimeout(() => notification.remove(), 300);
        }, delay);
    }

    // ==========================================
    // EXPOSE SHARED HELPERS for floating_result_popup.js
    // ==========================================

    window.__fitlyShowNotification = showNotification;
    window.__fitlyGetImageUrl = getImageUrl;

})();
