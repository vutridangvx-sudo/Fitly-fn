/**
 * File: extract_product_metadata.js
 * Purpose: Trích xuất text metadata (tên sản phẩm, mô tả, category) từ DOM xung quanh ảnh
 * Layer: Content Script / Utility
 * Domain: Detection → [wardrobe classification flow]
 *
 * Data Contract:
 * - Input: sourceElement (HTMLElement — ảnh gốc), anchorElement (HTMLElement — container)
 * - Output: { altText, productTitle, nearbyText } (strings)
 *
 * Flow:
 * 1. Lấy alt text từ <img> element
 * 2. Crawl DOM lên trên tìm product card container
 * 3. Trích xuất product title từ heading / class patterns
 * 4. Trích xuất nearby text (tên + mô tả ngắn)
 * 5. Fallback: JSON-LD structured data + og:title
 *
 * Edge Cases:
 * - Trang không có structured data → fallback sang heading gần nhất
 * - Lazy-loaded content → chỉ đọc text hiện có trong DOM
 * - Social media pages → giới hạn text extraction tránh noise
 */

(function () {
    'use strict';

    // Prevent multiple executions
    if (typeof window.__fitlyProductMetadataLoaded !== 'undefined') return;
    window.__fitlyProductMetadataLoaded = true;

    // ==========================================
    // PRODUCT CARD CONTAINER DETECTION
    // ==========================================

    /**
     * CSS selectors likely wrapping a product card.
     * Ordered by specificity — most specific first.
     */
    const PRODUCT_CARD_SELECTORS = [
        '[itemtype*="schema.org/Product"]',
        '[data-product]',
        '[data-product-id]',
        '[data-testid*="product"]',
        'article[class*="product"]',
        'article[class*="item"]',
        '[class*="product-card"]',
        '[class*="productCard"]',
        '[class*="product_card"]',
        '[class*="product-item"]',
        '[class*="productItem"]',
        '[class*="product_item"]',
        '[class*="product-tile"]',
        '[class*="ProductTile"]',
        '[class*="product-box"]',
        'li[class*="product"]',
        'div[class*="product"]',
        'figure',
    ];

    /**
     * CSS selectors for product title within a card.
     * Ordered by reliability — most reliable first.
     */
    const PRODUCT_TITLE_SELECTORS = [
        '[itemprop="name"]',
        '[class*="product-title"]',
        '[class*="productTitle"]',
        '[class*="product_title"]',
        '[class*="product-name"]',
        '[class*="productName"]',
        '[class*="product_name"]',
        '[class*="item-title"]',
        '[class*="item-name"]',
        '[data-testid*="title"]',
        '[data-testid*="name"]',
        'h1', 'h2', 'h3', 'h4',
        'a[class*="name"]',
        'a[class*="title"]',
        'span[class*="name"]',
        'span[class*="title"]',
        'p[class*="name"]',
        'p[class*="title"]',
    ];

    // ==========================================
    // CORE EXTRACTION
    // ==========================================

    /**
     * Find the nearest product card container by climbing DOM tree.
     * Goes up max 8 levels looking for a product-like container.
     *
     * @param {HTMLElement} element
     * @returns {HTMLElement|null}
     */
    function findProductCardContainer(element) {
        if (!element) return null;

        // Strategy 1: Check if element IS inside a product card (via closest)
        for (const selector of PRODUCT_CARD_SELECTORS) {
            try {
                const container = element.closest(selector);
                if (container) return container;
            } catch (_) { /* invalid selector — skip */ }
        }

        // Strategy 2: Climb DOM and look for containers with product-like patterns
        let current = element.parentElement;
        let depth = 0;
        while (current && current !== document.body && depth < 8) {
            const className = (current.className || '').toLowerCase();
            const id = (current.id || '').toLowerCase();
            const combined = className + ' ' + id;

            if (
                combined.includes('product') ||
                combined.includes('item-card') ||
                combined.includes('goods') ||
                combined.includes('listing')
            ) {
                return current;
            }

            // Common e-commerce card patterns: <li> or <article> inside a grid
            if (
                (current.tagName === 'LI' || current.tagName === 'ARTICLE') &&
                current.querySelector('img') &&
                (current.querySelector('a') || current.querySelector('[class*="price"]'))
            ) {
                return current;
            }

            current = current.parentElement;
            depth++;
        }

        return null;
    }

    /**
     * Extract product title from a container element.
     *
     * @param {HTMLElement} container
     * @returns {string}
     */
    function extractProductTitle(container) {
        if (!container) return '';

        for (const selector of PRODUCT_TITLE_SELECTORS) {
            try {
                const el = container.querySelector(selector);
                if (el) {
                    const text = cleanText(el.textContent);
                    // Title should be reasonable length (not a paragraph)
                    if (text && text.length >= 2 && text.length <= 200) {
                        return text;
                    }
                }
            } catch (_) { /* invalid selector — skip */ }
        }

        // Fallback: first <a> with short text (likely product link)
        const links = container.querySelectorAll('a');
        for (const link of links) {
            const text = cleanText(link.textContent);
            if (text && text.length >= 3 && text.length <= 150 && !isNavigationText(text)) {
                return text;
            }
        }

        return '';
    }

    /**
     * Extract nearby descriptive text from the product card.
     * Includes: category breadcrumb, short description, brand name.
     *
     * @param {HTMLElement} container
     * @returns {string}
     */
    function extractNearbyText(container) {
        if (!container) return '';

        const parts = [];

        // Brand name
        const brandSelectors = [
            '[itemprop="brand"]',
            '[class*="brand"]',
            '[class*="vendor"]',
            '[class*="designer"]',
        ];
        for (const sel of brandSelectors) {
            try {
                const el = container.querySelector(sel);
                if (el) {
                    const text = cleanText(el.textContent);
                    if (text && text.length <= 60) parts.push(text);
                    break;
                }
            } catch (_) { /* skip */ }
        }

        // Category / type indicators
        const categorySelectors = [
            '[class*="category"]',
            '[class*="type"]',
            '[class*="breadcrumb"]',
            '[itemprop="category"]',
        ];
        for (const sel of categorySelectors) {
            try {
                const el = container.querySelector(sel);
                if (el) {
                    const text = cleanText(el.textContent);
                    if (text && text.length <= 100) parts.push(text);
                    break;
                }
            } catch (_) { /* skip */ }
        }

        // Short description
        const descSelectors = [
            '[itemprop="description"]',
            '[class*="description"]',
            '[class*="subtitle"]',
        ];
        for (const sel of descSelectors) {
            try {
                const el = container.querySelector(sel);
                if (el) {
                    const text = cleanText(el.textContent);
                    if (text && text.length <= 200) parts.push(text);
                    break;
                }
            } catch (_) { /* skip */ }
        }

        return parts.join(' ').trim();
    }

    /**
     * Fallback: Extract product info from global page metadata.
     * Used when no local product card container is found.
     *
     * @returns {{ title: string, description: string }}
     */
    function extractGlobalProductMetadata() {
        let title = '';
        let description = '';

        // JSON-LD structured data
        try {
            const scripts = document.querySelectorAll('script[type="application/ld+json"]');
            for (const script of scripts) {
                const data = JSON.parse(script.textContent || '');
                const items = Array.isArray(data) ? data : [data];
                for (const item of items) {
                    if ((item['@type'] || '').toLowerCase() === 'product') {
                        title = title || item.name || '';
                        description = description || item.description || '';
                        if (item.category) description += ' ' + item.category;
                        break;
                    }
                }
                if (title) break;
            }
        } catch (_) { /* invalid JSON — skip */ }

        // og:title fallback
        if (!title) {
            const ogTitle = document.querySelector('meta[property="og:title"]');
            if (ogTitle) title = ogTitle.getAttribute('content') || '';
        }

        // h1 fallback (product pages typically have 1 h1)
        if (!title) {
            const h1 = document.querySelector('h1');
            if (h1) {
                const text = cleanText(h1.textContent);
                if (text && text.length <= 150) title = text;
            }
        }

        // Breadcrumb fallback
        if (!description) {
            const breadcrumb = document.querySelector('[class*="breadcrumb"], nav[aria-label*="breadcrumb"]');
            if (breadcrumb) {
                const text = cleanText(breadcrumb.textContent);
                if (text && text.length <= 200) description = text;
            }
        }

        return { title: title.trim(), description: description.trim() };
    }

    // ==========================================
    // MAIN PUBLIC API
    // ==========================================

    /**
     * Extract product metadata from the DOM context around an image.
     * Called by inject_image_hover_button.js when user clicks a button.
     *
     * @param {HTMLElement} sourceElement - The <img> or element with background-image
     * @param {HTMLElement} [anchorElement] - The container/wrapper element
     * @returns {{ altText: string, productTitle: string, nearbyText: string }}
     */
    function extractProductMetadata(sourceElement, anchorElement) {
        const result = {
            altText: '',
            productTitle: '',
            nearbyText: '',
        };

        if (!sourceElement) return result;

        // 1. Alt text from <img>
        if (sourceElement.tagName === 'IMG') {
            result.altText = cleanText(sourceElement.getAttribute('alt') || '');
        }

        // Also check if anchor contains an img
        if (!result.altText && anchorElement) {
            const img = anchorElement.querySelector('img');
            if (img) {
                result.altText = cleanText(img.getAttribute('alt') || '');
            }
        }

        // 1.5. Google-specific extraction: extract real product title + merchant from Google's DOM
        const isGooglePage = window.location.hostname.includes('google.');
        if (isGooglePage) {
            const googleContainer = (anchorElement || sourceElement)
                ?.closest?.('[data-id], [data-ri], [data-ci], [jscontroller], [data-docid], [data-ved]');

            if (googleContainer) {
                // Product title on Google Shopping/Images cards
                const googleTitleSelectors = [
                    'h3',                          // Primary heading in Google cards
                    '[role="heading"]',            // ARIA heading
                    'a[aria-label]',               // Labeled product links
                    '[class*="DKV0Md"]',           // Google Shopping title class
                    '[class*="rgm3e"]',            // Google Images title
                    '[data-snhf="0"] span',        // Shopping results span
                ];
                for (const sel of googleTitleSelectors) {
                    try {
                        const el = googleContainer.querySelector(sel);
                        if (el) {
                            const text = cleanText(
                                el.getAttribute('aria-label') || el.textContent || ''
                            );
                            if (text && text.length >= 3 && text.length <= 200) {
                                result.productTitle = text;
                                break;
                            }
                        }
                    } catch (_) { /* skip */ }
                }

                // Merchant name from Google's merchant labels
                const merchantSelectors = [
                    '[data-merchant-name]',        // Direct data attribute
                    'cite',                         // Merchant URL as text
                    '.aULzUe',                     // Google Shopping merchant label
                    '.LbUacb',                     // Alternative label
                    '.Ca4pJd',                     // Merchant name class
                    '.zPEcGd',                     // Another merchant label variant
                ];
                for (const sel of merchantSelectors) {
                    try {
                        const el = googleContainer.querySelector(sel);
                        if (el) {
                            let merchantName = el.getAttribute('data-merchant-name')
                                || cleanText(el.textContent || '');
                            // Clean cite text: "shopee.vn › ..." → "shopee.vn"
                            if (merchantName) {
                                merchantName = merchantName.split('›')[0].split('»')[0].trim();
                                if (merchantName.length >= 3 && merchantName.length <= 80) {
                                    result.nearbyText = (result.nearbyText ? result.nearbyText + ' ' : '')
                                        + merchantName;
                                    break;
                                }
                            }
                        }
                    } catch (_) { /* skip */ }
                }
            }

            // On Google pages, skip generic extraction if we found Google-specific data
            if (result.productTitle || result.nearbyText) {
                return result;
            }
        }

        // 2. Find product card container (standard e-commerce sites)
        const container = findProductCardContainer(anchorElement || sourceElement);

        if (container) {
            // 3. Product title from card
            result.productTitle = extractProductTitle(container);

            // 4. Nearby text (brand, category, description)
            result.nearbyText = extractNearbyText(container);
        }

        // 5. Fallback: global page metadata (useful on single product pages)
        // Skip on Google pages — we don't want Google's page title
        if (!result.productTitle && !isGooglePage) {
            const global = extractGlobalProductMetadata();
            result.productTitle = global.title;
            if (!result.nearbyText) {
                result.nearbyText = global.description;
            }
        }

        return result;
    }

    // ==========================================
    // HELPERS
    // ==========================================

    /**
     * Clean text: collapse whitespace, trim, cap length.
     */
    function cleanText(text) {
        if (!text || typeof text !== 'string') return '';
        return text
            .replace(/\s+/g, ' ')
            .replace(/[\n\r\t]+/g, ' ')
            .trim()
            .slice(0, 300);
    }

    /**
     * Check if text is likely navigation (not product text).
     */
    function isNavigationText(text) {
        const nav = /^(home|menu|search|cart|login|sign|account|about|contact|help|faq|shop all|view all|xem thêm|trang chủ|giỏ hàng|đăng nhập)$/i;
        return nav.test(text.trim());
    }

    // Expose globally for inject_image_hover_button.js
    window.__fitlyExtractProductMetadata = extractProductMetadata;

})();
