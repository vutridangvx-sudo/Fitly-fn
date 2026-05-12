/**
 * File: context_menus.js
 * Purpose: Xử lý các options click chuột phải (Thêm vào tủ đồ, Thử với Fitly)
 * Layer: Application / Controller
 * * Data Contract:
 * - Exports: createContextMenus, handleContextTryonImage, handleContextAddWardrobe
 */

import { inferCategoryFromUrl } from './infer_clothing_category_from_url.js';
import { log } from './debug_logger.js';

const AGGREGATOR_DOMAINS = [
    'google.', 'gstatic.com', 'googleapis.com', 'googleusercontent.com',
    'pinterest.', 'bing.com', 'yandex.', 'duckduckgo.com',
    'yahoo.com', 'facebook.com', 'instagram.com',
];

const NON_MERCHANT_CDNS = [
    'cloudinary.com', 'imgix.net', 'amazonaws.com', 'cloudfront.net', 'akamaized.net'
];

const CDN_TO_MERCHANT = {
    'cf.shopee.vn': 'shopee.vn',
    'cf.shopee.co.id': 'shopee.co.id',
    'cf.shopee.com.my': 'shopee.com.my',
    'cf.shopee.sg': 'shopee.sg',
    'cf.shopee.ph': 'shopee.ph',
    'cf.shopee.co.th': 'shopee.co.th',
    'cf.shopee.com.br': 'shopee.com.br',
    'down-vn.img.susercontent.com': 'shopee.vn',
    'down-id.img.susercontent.com': 'shopee.co.id',
    'down-my.img.susercontent.com': 'shopee.com.my',
    'img.lazcdn.com': 'lazada.vn',
    'lzd-img-global.slatic.net': 'lazada.vn',
    'vn-live.slatic.net': 'lazada.vn',
    'vn-live-01.slatic.net': 'lazada.vn',
    'salt.tikicdn.com': 'tiki.vn',
    'filebroker-cdn.lazada.vn': 'lazada.vn',
    'image.uniqlo.com': 'uniqlo.com',
    'static.zara.net': 'zara.com',
    'lp.hm.com': 'hm.com',
    'lp2.hm.com': 'hm.com',
    'image.hm.com': 'hm.com',
    'assets.adidas.com': 'adidas.com',
    'static.nike.com': 'nike.com',
    'images.asos-media.com': 'asos.com',
};

export function createContextMenus() {
    chrome.contextMenus.removeAll(() => {
        // Parent menu - xuất hiện khi right-click vào ảnh, link, video, hoặc bất kỳ đâu trên trang
        chrome.contextMenus.create({
            id: 'fitly-parent',
            title: 'Fitly Virtual Try-On',
            contexts: ['image', 'link', 'video', 'page']
        });

        chrome.contextMenus.create({
            id: 'fitly-try-on',
            parentId: 'fitly-parent',
            title: 'Thử đồ này với Fitly',
            contexts: ['image', 'link', 'video', 'page']
        });

        chrome.contextMenus.create({
            id: 'fitly-add-wardrobe',
            parentId: 'fitly-parent',
            title: 'Thêm vào tủ đồ',
            contexts: ['image', 'link', 'video', 'page']
        });

        chrome.contextMenus.create({
            id: 'fitly-region-capture',
            parentId: 'fitly-parent',
            title: 'Chọn vùng ảnh',
            contexts: ['image', 'link', 'video', 'page']
        });
    });
}

function isAggregatorDomain(hostname) {
    if (!hostname) return false;
    return AGGREGATOR_DOMAINS.some(agg => hostname.includes(agg));
}

function normalizeCandidateUrl(rawValue) {
    if (typeof rawValue !== 'string') return '';

    let value = rawValue.trim();
    if (!value) return '';
    if (value.startsWith('//')) value = `https:${value}`;

    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const url = new URL(value);
            const nestedKeys = ['q', 'url', 'imgrefurl', 'adurl', 'dest', 'source', 'u'];
            let nestedUrl = '';

            if (isAggregatorDomain(url.hostname)) {
                for (const key of nestedKeys) {
                    const nested = url.searchParams.get(key);
                    if (nested && nested.startsWith('http')) {
                        nestedUrl = nested;
                        break;
                    }
                }
            }

            if (nestedUrl) {
                value = nestedUrl;
                continue;
            }

            return url.toString();
        } catch (_) {
            try {
                const decoded = decodeURIComponent(value);
                if (decoded === value) return '';
                value = decoded;
            } catch (_decodeErr) {
                return '';
            }
        }
    }

    return '';
}

function collectUrlCandidatesFromUrl(rawUrl) {
    const candidates = new Set();
    if (typeof rawUrl !== 'string' || !rawUrl.trim().startsWith('http')) {
        return candidates;
    }

    candidates.add(rawUrl.trim());

    try {
        const url = new URL(rawUrl);
        const interestingParamNames = new Set(['q', 'url', 'imgrefurl', 'adurl', 'dest', 'source', 'u']);

        for (const [key, value] of url.searchParams.entries()) {
            if (!value) continue;
            if (interestingParamNames.has(key) || key.toLowerCase().includes('url')) {
                candidates.add(value);
            }
        }
    } catch (_) { /* invalid URL */ }

    return candidates;
}

function extractUrlCandidatesFromText(text) {
    const candidates = new Set();
    if (typeof text !== 'string' || !text.trim()) return candidates;

    const matches = text.match(/https?:\/\/[^\s"'<>]+|(?:www\.)?[\w.-]+\.[a-z]{2,}(?:\/[^\s"'<>]*)?/gi) || [];
    for (const match of matches) {
        const cleaned = match
            .replace(/[),.;]+$/, '')
            .replace(/^(?!https?:\/\/)(www\.)/i, 'https://$1');
        if (cleaned.includes('.') && !cleaned.startsWith('http')) {
            candidates.add(`https://${cleaned}`);
        } else {
            candidates.add(cleaned);
        }
    }

    return candidates;
}

function extractMerchantHostFromImageUrl(imageUrl) {
    if (typeof imageUrl !== 'string' || !imageUrl.startsWith('http')) return '';

    try {
        const imgHost = new URL(imageUrl).hostname.replace(/^www\./, '');

        if (CDN_TO_MERCHANT[imgHost]) return CDN_TO_MERCHANT[imgHost];

        for (const [cdnDomain, merchant] of Object.entries(CDN_TO_MERCHANT)) {
            if (imgHost.endsWith(cdnDomain) || imgHost.includes(cdnDomain.split('.')[0])) {
                return merchant;
            }
        }

        if (!isAggregatorDomain(imgHost) && !imgHost.includes('encrypted-tbn')) {
            const isGenericCdn = NON_MERCHANT_CDNS.some(cdn => imgHost.includes(cdn));
            if (!isGenericCdn) {
                const parts = imgHost.split('.');
                if (parts.length >= 2) {
                    return parts.slice(-2).join('.');
                }
            }
        }
    } catch (_) { /* invalid image URL */ }

    return '';
}

function scoreSourceUrl(urlString) {
    try {
        const url = new URL(urlString);
        const hostname = url.hostname.replace(/^www\./, '');
        if (isAggregatorDomain(hostname)) return Number.NEGATIVE_INFINITY;

        const path = url.pathname.toLowerCase();
        let score = 0;

        if (/\/products?\//.test(path)) score += 120;
        if (/\/(item|shop|dp|p)\//.test(path)) score += 60;
        if (path && path !== '/') {
            score += Math.min(path.split('/').filter(Boolean).length * 12, 36);
        }
        if (/\.(avif|bmp|gif|heic|heif|ico|jpe?g|jfif|png|svg|webp)$/i.test(path)) {
            score -= 80;
        }
        if (url.search) score += 5;
        if (url.hash) score -= 2;

        return score;
    } catch (_) {
        return Number.NEGATIVE_INFINITY;
    }
}

function extractRealSourceUrl(data) {
    const candidates = new Set();

    [
        data?.productUrl,
        data?.pageUrl,
        data?.srcUrl,
        data?.originalUrl,
    ].forEach((value) => {
        collectUrlCandidatesFromUrl(value).forEach(candidate => candidates.add(candidate));
    });

    extractUrlCandidatesFromText(data?.nearbyText || '').forEach(candidate => candidates.add(candidate));

    let bestUrl = '';
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const candidate of candidates) {
        const normalized = normalizeCandidateUrl(candidate);
        if (!normalized) continue;

        const score = scoreSourceUrl(normalized);
        if (score > bestScore) {
            bestUrl = normalized;
            bestScore = score;
        }
    }

    if (bestUrl) {
        return bestUrl;
    }

    const merchantHost = extractMerchantHostFromImageUrl(data?.originalUrl || data?.srcUrl || '');
    if (merchantHost && !isAggregatorDomain(merchantHost)) {
        return `https://${merchantHost}`;
    }

    return '';
}

function getEffectiveSourceUrl(data) {
    return extractRealSourceUrl(data) || data?.pageUrl || '';
}

/**
 * Extract the REAL source name from context data.
 * Aggregator domains (Google, Pinterest, Bing…) are NEVER returned.
 *
 * Priority:
 * 1. data.productUrl (anchor href → actual merchant link from content script)
 * 2. Parse Google redirect URL params from data.pageUrl (q, url, imgrefurl, adurl, dest)
 * 2.5. Parse imgrefurl/source params from data.srcUrl / data.originalUrl
 * 3. Map image CDN domain (data.originalUrl) to known merchants
 * 3.5. Extract base domain from non-aggregator image host
 * 4. data.pageUrl hostname (only if NOT an aggregator)
 * 5. Fallback: "Web import" (never returns aggregator domain)
 *
 * @param {{ productUrl?: string, pageUrl?: string, originalUrl?: string, srcUrl?: string }} data
 * @returns {string} Human-readable source name (e.g., "shopee.vn", "lazada.vn", "Web import")
 */
function extractRealSourceName(data) {
    const realSourceUrl = extractRealSourceUrl(data);
    if (realSourceUrl) {
        try {
            return new URL(realSourceUrl).hostname.replace(/^www\./, '');
        } catch (_) { /* invalid URL */ }
    }

    const merchantHost = extractMerchantHostFromImageUrl(data.originalUrl || data.srcUrl || '');
    if (merchantHost && !isAggregatorDomain(merchantHost)) {
        return merchantHost;
    }

    try {
        if (data.pageUrl) {
            const hostname = new URL(data.pageUrl).hostname.replace(/^www\./, '');
            if (hostname && !isAggregatorDomain(hostname)) {
                return hostname;
            }
        }
    } catch (_) { /* invalid pageUrl */ }

    return 'Web import';
}

export async function handleContextTryonImage(data, tab, skipOpen = false) {
    if (!tab) return { success: false, error: 'No tab context' };

    const effectiveSourceUrl = getEffectiveSourceUrl(data);

    // STEP 1: Mở sidePanel — bỏ qua nếu đã mở inline từ service_worker.js
    // Khi gọi từ hover button, service_worker.js đã gọi sidePanel.open() inline
    // để giữ user gesture context (SW module loading có thể làm hết hạn gesture).
    let sidebarOpened = skipOpen;
    if (!skipOpen) {
        try {
            await chrome.sidePanel.open({ windowId: tab.windowId });
            sidebarOpened = true;
        } catch (e) {
            console.warn('[Fitly] sidePanel.open with windowId failed:', e.message);
            try {
                await chrome.sidePanel.open({ tabId: tab.id });
                sidebarOpened = true;
            } catch (e2) {
                console.warn('[Fitly] sidePanel.open with tabId failed:', e2.message);
            }
        }
    }

    if (!sidebarOpened) {
        console.error('[Fitly] Could not open side panel at all');
        chrome.notifications.create('sidepanel-error-' + Date.now(), {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: 'Fitly',
            message: 'Không thể mở sidebar. Vui lòng click vào icon Fitly trên thanh công cụ.'
        });
        return { success: false, error: 'Could not open side panel' };
    }

    // STEP 2: Lưu pending image vào session storage (sidebar sẽ đọc khi init)
    try {
        const pendingImage = data.previewDataUrl || data.srcUrl;
        const originalUrl = data.originalUrl || data.srcUrl;
        console.log('[Fitly][DEBUG-CTX-HANDLER] handleContextTryonImage called');
        console.log('[Fitly][DEBUG-CTX-HANDLER] pendingImage:', pendingImage?.substring(0, 100) || 'NULL');
        console.log('[Fitly][DEBUG-CTX-HANDLER] originalUrl:', originalUrl?.substring(0, 100) || 'NULL');
        console.log('[Fitly][DEBUG-CTX-HANDLER] pageUrl:', data.pageUrl?.substring(0, 80) || 'NULL');

        // STEP 2b: Infer category from metadata (altText, productTitle, nearbyText, URL)
        let detectedCategory = null;
        if (typeof inferCategoryFromUrl === 'function') {
            const combinedText = [
                data.productTitle || '',
                data.altText || '',
                data.nearbyText || '',
                effectiveSourceUrl || data.pageUrl || ''
            ].filter(Boolean).join(' ');
            const inferred = inferCategoryFromUrl(combinedText);
            if (inferred && inferred !== 'unknown') {
                detectedCategory = inferred;
                console.log('[Fitly][DEBUG-CTX-HANDLER] Category inferred:', detectedCategory);
            }
        }

        await chrome.storage.session.set({
            pending_clothing_image: pendingImage,
            pending_original_url: originalUrl,
            pending_source_url: effectiveSourceUrl || null,
            pending_detected_category: detectedCategory || '',
        });
        console.log('[Fitly][DEBUG-CTX-HANDLER] ✅ Session storage set successfully');
    } catch (e) {
        console.warn('[Fitly][DEBUG-CTX-HANDLER] ❌ Error setting session storage:', e);
    }

    // STEP 3: Gửi message đến tab content script (nếu đang lắng nghe)
    const captureImage = data.previewDataUrl || data.srcUrl;
    const originalUrl = data.originalUrl || data.srcUrl;
    // Re-read detectedCategory from what we computed above by inferring again (or read from closure)
    let detectedCategoryForMsg = null;
    if (typeof inferCategoryFromUrl === 'function') {
        const combinedText = [
            data.productTitle || '',
            data.altText || '',
            data.nearbyText || '',
            effectiveSourceUrl || data.pageUrl || ''
        ].filter(Boolean).join(' ');
        const inferred = inferCategoryFromUrl(combinedText);
        if (inferred && inferred !== 'unknown') {
            detectedCategoryForMsg = inferred;
        }
    }
    chrome.tabs.sendMessage(tab.id, {
        type: 'CAPTURE_IMAGE',
        imageUrl: captureImage,
        originalUrl: originalUrl,
        sourceUrl: effectiveSourceUrl || null,
        detectedCategory: detectedCategoryForMsg || null,
    }).catch(() => { });

    // STEP 3b: Gửi CAPTURE_IMAGE qua chrome.runtime.sendMessage — đến sidebar trực tiếp
    // Sidebar dùng chrome.runtime.onMessage, KHÔNG nhận chrome.tabs.sendMessage.
    // Đảm bảo sidebar nhận ảnh ngay khi listener đã sẵn sàng.
    chrome.runtime.sendMessage({
        type: 'CAPTURE_IMAGE',
        imageUrl: captureImage,
        originalUrl: originalUrl,
        sourceUrl: effectiveSourceUrl || null,
        detectedCategory: detectedCategoryForMsg || null,
    }).catch(() => { });

    // STEP 4: Gửi SHOW_PENDING_CLOTHING đến sidebar với retry
    // Sidebar cần thời gian để init (auth check, load models, setup listeners...)
    // Retry nhiều lần vì không biết sidebar mất bao lâu để sẵn sàng
    const sendPendingClothing = () => {
        chrome.runtime.sendMessage({
            type: 'SHOW_PENDING_CLOTHING'
        }).catch(() => { });
    };

    // Retry: 500ms/1.5s/3s/6s/10s — cover sidebar init 0.5-10 giây
    // - 500ms: sidebar đã load nhanh (cached, auth remember)
    // - 1.5s/3s: sidebar init bình thường
    // - 6s/10s: sidebar auth check timeout (5s) + data loads
    setTimeout(sendPendingClothing, 500);
    setTimeout(sendPendingClothing, 1500);
    setTimeout(sendPendingClothing, 3000);
    setTimeout(sendPendingClothing, 6000);
    setTimeout(sendPendingClothing, 10000);

    return { success: true };
}

export async function handleContextAddWardrobe(data, tab, skipOpen = false) {
    if (!tab) return { success: false, error: 'No tab context' };

    try {
        const effectiveSourceUrl = getEffectiveSourceUrl(data);

        // STEP 1: Mở sidebar — bỏ qua nếu đã mở inline từ service_worker.js
        let sidebarOpened = skipOpen;
        if (!skipOpen) {
            try {
                await chrome.sidePanel.open({ windowId: tab.windowId });
                sidebarOpened = true;
            } catch (e) {
                console.warn('[Fitly] sidePanel.open with windowId failed:', e.message);
                try {
                    await chrome.sidePanel.open({ tabId: tab.id });
                    sidebarOpened = true;
                } catch (e2) {
                    console.warn('[Fitly] sidePanel.open with tabId failed:', e2.message);
                }
            }
        }

        if (!sidebarOpened) {
            console.error('[Fitly] Could not open side panel for wardrobe');
            chrome.notifications.create('sidepanel-error-' + Date.now(), {
                type: 'basic',
                iconUrl: 'icons/icon128.png',
                title: 'Fitly',
                message: 'Không thể mở sidebar. Vui lòng click vào icon Fitly trên thanh công cụ.'
            });
            return { success: false, error: 'Could not open side panel' };
        }

        // STEP 2: Extract REAL source name — not just current page hostname
        // FIX #10: On aggregator pages (Google Shopping, Google Images, Pinterest),
        // data.pageUrl is the aggregator domain. data.productUrl (from anchor href)
        // contains the actual merchant URL.
        const sourceName = extractRealSourceName(data);

        // STEP 3: Build context text to detect category
        let contextText = '';
        if (data.altText) contextText += ' ' + data.altText;
        if (data.productTitle) contextText += ' ' + data.productTitle;
        if (data.nearbyText) contextText += ' ' + data.nearbyText;
        if (effectiveSourceUrl) contextText += ' ' + effectiveSourceUrl;

        // STEP 4: Auto-detect category
        const detectedCategory = inferCategoryFromUrl(data.srcUrl, effectiveSourceUrl || data.pageUrl, contextText);
        log('[Fitly] Detected category:', detectedCategory, '| context:', contextText.trim().slice(0, 80));

        // STEP 5: Store pending wardrobe item vào session storage để sidebar đọc
        const originalUrl = data.originalUrl || data.srcUrl;
        const pendingWardrobeItem = {
            imageUrl: data.srcUrl,
            originalUrl: originalUrl,
            pageUrl: effectiveSourceUrl,
            detectedCategory: detectedCategory,
            sourceName: sourceName,
            productTitle: data.productTitle || '',
            altText: data.altText || '',
        };
        await chrome.storage.session.set({
            pending_wardrobe_item: pendingWardrobeItem
        });
        log('[Fitly] Stored pending wardrobe item | source:', sourceName, '| productUrl:', data.productUrl?.slice(0, 60) || 'N/A');

        // STEP 6: Gửi message đến sidebar để mở modal — retry nhiều lần
        // Include the item payload so an already-open sidebar does not depend on
        // a second async read from storage.session. Session storage remains the
        // fallback for a sidebar that is still loading.
        const sendWardrobeModal = () => {
            chrome.runtime.sendMessage({
                type: 'SHOW_WARDROBE_CATEGORY_MODAL',
                item: pendingWardrobeItem,
            }).catch(() => { });
        };

        sendWardrobeModal();

        // Retry: 500ms/1.5s/3s/6s/10s — cover sidebar init 0.5-10 giây
        setTimeout(sendWardrobeModal, 500);
        setTimeout(sendWardrobeModal, 1500);
        setTimeout(sendWardrobeModal, 3000);
        setTimeout(sendWardrobeModal, 6000);
        setTimeout(sendWardrobeModal, 10000);

        return { success: true };
    } catch (error) {
        console.error('[Fitly] Error in handleContextAddWardrobe:', error);
        chrome.notifications.create('wardrobe-error-' + Date.now(), {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: 'Fitly',
            message: 'Không thể mở tủ đồ. Vui lòng thử lại: ' + error.message
        });
        return { success: false, error: String(error) };
    }
}
