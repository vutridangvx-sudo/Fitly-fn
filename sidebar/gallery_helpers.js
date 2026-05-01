
function openGallery() {
    // Delegate to unified wardrobe with outfits tab
    if (window.openWardrobe) {
        openWardrobe('outfits');
        return;
    }
    // Fallback: old behavior
    const gallerySection = document.getElementById('result-section');
    if (gallerySection) {
        gallerySection.classList.remove('hidden');
        updateGalleryUI();
    }
}

function closeGallery() {
    const gallerySection = document.getElementById('result-section');
    if (gallerySection) {
        gallerySection.classList.add('hidden');
    }
}

/**
 * Chuẩn hoá URL ảnh nhận từ content script/context menu trước khi render trong sidebar.
 * Hỗ trợ protocol-relative URLs (`//cdn...`) và relative URLs (`/images/...`) dựa trên source page.
 */
function normalizeImageUrlForSidebar(imageUrl, sourceUrl) {
    if (!imageUrl || typeof imageUrl !== 'string') return imageUrl;

    const trimmedUrl = imageUrl.trim();
    if (!trimmedUrl) return trimmedUrl;
    if (trimmedUrl.startsWith('data:') || trimmedUrl.startsWith('blob:')) return trimmedUrl;
    if (trimmedUrl.startsWith('//')) return `https:${trimmedUrl}`;
    if (trimmedUrl.startsWith('http://') || trimmedUrl.startsWith('https://')) return trimmedUrl;

    if (sourceUrl && typeof sourceUrl === 'string' && sourceUrl.startsWith('http')) {
        try {
            return new URL(trimmedUrl, sourceUrl).href;
        } catch (_err) {
            return trimmedUrl;
        }
    }

    return trimmedUrl;
}

/**
 * probeImageRenderableForSidebar - Kiểm tra ảnh có render được thật trong sidebar hay không.
 * Không dùng canvas; chỉ cần xác nhận browser load được ảnh với kích thước hợp lệ.
 */
function probeImageRenderableForSidebar(imageUrl, timeoutMs = 5000) {
    return new Promise((resolve) => {
        if (!imageUrl || typeof imageUrl !== 'string') {
            resolve({ ok: false, reason: 'missing_url', width: 0, height: 0 });
            return;
        }

        const img = new Image();
        let settled = false;

        const finish = (ok, reason = null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            img.onload = null;
            img.onerror = null;
            if (!ok) {
                try { img.src = ''; } catch (_err) { /* noop */ }
            }
            resolve({
                ok,
                reason,
                width: img.naturalWidth || 0,
                height: img.naturalHeight || 0,
            });
        };

        const timeoutId = setTimeout(() => finish(false, 'timeout'), timeoutMs);

        img.onload = () => {
            const width = img.naturalWidth || 0;
            const height = img.naturalHeight || 0;
            const ok = width >= 16 && height >= 16;
            finish(ok, ok ? null : 'too_small');
        };
        img.onerror = () => finish(false, 'error');

        img.decoding = 'async';
        img.src = imageUrl;
    });
}

/**
 * resolveUsableImageForSidebar - Trả về phiên bản ảnh hiển thị được trong sidebar.
 * Nếu URL gốc không render được, thử proxy qua service worker rồi kiểm tra lại.
 */
async function resolveUsableImageForSidebar(imageUrl, sourceUrl) {
    const normalizedUrl = normalizeImageUrlForSidebar(imageUrl, sourceUrl);
    if (!normalizedUrl) {
        return { ok: false, displayUrl: normalizedUrl, normalizedUrl, reason: 'missing_url', via: 'direct' };
    }

    const directProbe = await probeImageRenderableForSidebar(normalizedUrl);
    if (directProbe.ok) {
        return { ok: true, displayUrl: normalizedUrl, normalizedUrl, reason: null, via: 'direct' };
    }

    if (!normalizedUrl.startsWith('http') || typeof window.fetchImageViaBackground !== 'function') {
        return {
            ok: false,
            displayUrl: normalizedUrl,
            normalizedUrl,
            reason: directProbe.reason || 'render_failed',
            via: 'direct',
        };
    }

    try {
        const proxiedDataUrl = await fetchImageViaBackground(normalizedUrl, sourceUrl || null);
        if (!proxiedDataUrl) {
            return {
                ok: false,
                displayUrl: normalizedUrl,
                normalizedUrl,
                reason: 'proxy_failed',
                via: 'proxy',
            };
        }

        const proxiedProbe = await probeImageRenderableForSidebar(proxiedDataUrl);
        if (proxiedProbe.ok) {
            return {
                ok: true,
                displayUrl: proxiedDataUrl,
                normalizedUrl,
                reason: directProbe.reason || null,
                via: 'proxy',
            };
        }

        return {
            ok: false,
            displayUrl: proxiedDataUrl,
            normalizedUrl,
            reason: proxiedProbe.reason || 'proxy_render_failed',
            via: 'proxy',
        };
    } catch (error) {
        console.warn('[Fitly] Failed to resolve usable sidebar image:', error?.message || error);
        return {
            ok: false,
            displayUrl: normalizedUrl,
            normalizedUrl,
            reason: 'proxy_exception',
            via: 'proxy',
        };
    }
}

/**
 * fetchImageViaBackground - Fetch ảnh qua service worker proxy (bypass CORS)
 * Service worker có host_permissions: <all_urls> nên fetch được mọi URL
 * 
 * Input: imageUrl (string), sourceUrl (string, optional)
 * Output: base64 data URL hoặc null
 *
 * Flow:
 * 1. Gọi FETCH_IMAGE message tới service worker
 * 2. Service worker fetch ảnh, convert sang base64
 * 3. Trả về data URL để set vào img.src
 * 4. Fallback: thử fetch trực tiếp nếu service worker fail
 */
async function fetchImageViaBackground(imageUrl, sourceUrl) {
    const normalizedUrl = normalizeImageUrlForSidebar(imageUrl, sourceUrl);
    if (!normalizedUrl || !normalizedUrl.startsWith('http')) return null;

    // Ưu tiên: proxy qua service worker (bypass CORS hoàn toàn)
    try {
        const response = await chrome.runtime.sendMessage({
            type: 'FETCH_IMAGE',
            data: { imageUrl: normalizedUrl, sourceUrl }
        });
        if (response?.success && response.dataUrl) {
            return response.dataUrl;
        }
    } catch (swError) {
        console.warn('[Fitly] Service worker proxy failed:', swError.message);
    }

    // Fallback: thử fetch trực tiếp (chỉ work cho CORS-friendly URLs)
    try {
        const fetchOptions = {
            mode: 'cors',
            referrerPolicy: sourceUrl ? 'no-referrer-when-downgrade' : 'no-referrer',
        };
        if (sourceUrl && sourceUrl.startsWith('http')) {
            fetchOptions.referrer = sourceUrl;
            fetchOptions.credentials = 'include';
        }
        const response = await fetch(normalizedUrl, fetchOptions);
        if (!response.ok) return null;
        const blob = await response.blob();
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch (error) {
        console.warn('[Fitly] Direct fetch also failed:', normalizedUrl, error.message);
        return null;
    }
}

/**
 * fixBrokenImage - Retry loading ảnh bị broken
 * Gán cho window.onerror handler hoặc gọi sau khi render
 *
 * Flow:
 * 1. Check ID -> Thử load tryon_thumbnails từ chrome.storage (ưu tiên)
 * 2. Gọi fetchImageViaBackground (service worker proxy) xử lý lỗi CORS
 * 3. Set img.src = data URL nếu tải cục bộ thành công
 */
async function fixBrokenImage(imgElement) {
    if (!imgElement || imgElement.dataset.fixed) return;
    imgElement.dataset.fixed = 'true';

    // Retry 1: Thử load fallback thumbnail cho tryon results
    const resultId = imgElement.dataset.id ||
        imgElement.closest('.gallery-card')?.dataset?.id ||
        imgElement.closest('.horizontal-outfit-card')?.dataset?.id;

    if (resultId) {
        try {
            const thumbStore = await chrome.storage.local.get('tryon_thumbnails');
            const thumb = thumbStore.tryon_thumbnails?.[resultId];
            if (thumb && imgElement.src !== thumb) {
                imgElement.src = thumb;
                imgElement.style.opacity = '1';
                // Reset fixed để cho phép retry tiếp nếu thumbnail bị lỗi (hiếm khi xảy ra vì là base64)
                imgElement.dataset.fixed = 'false';
                return;
            }
        } catch (_thumbErr) {
            // Non-critical: thumbnail fallback is best-effort
        }
    }

    const originalSrc = imgElement.src;
    if (!originalSrc || !originalSrc.startsWith('http')) return;
    const sourceUrl = imgElement.dataset.sourceUrl || null;

    // Show loading state
    imgElement.style.opacity = '0.5';

    fetchImageViaBackground(originalSrc, sourceUrl).then(dataUrl => {
        if (dataUrl) {
            imgElement.src = dataUrl;
            imgElement.style.opacity = '1';
        } else {
            imgElement.style.opacity = '0.3';
        }
    }).catch(() => {
        imgElement.style.opacity = '0.3';
    });
}

// Expose helpers
window.fetchImageViaBackground = fetchImageViaBackground;
window.fixBrokenImage = fixBrokenImage;
window.normalizeImageUrlForSidebar = normalizeImageUrlForSidebar;
window.probeImageRenderableForSidebar = probeImageRenderableForSidebar;
window.resolveUsableImageForSidebar = resolveUsableImageForSidebar;
