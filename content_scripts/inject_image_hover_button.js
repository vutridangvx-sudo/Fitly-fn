/**
 * File: inject_image_hover_button.js
 * Purpose: Hiển thị nút hover "Thử đồ" + "Thêm vào tủ đồ" trên ảnh quần áo thời trang
 * Layer: Content Script / UI Overlay
 *
 * Input: Ảnh quần áo đã qua bộ lọc detect_fashion_page + detect_clothing_image
 * Output: Floating buttons (try-on + wardrobe) khi hover,
 *         gửi message CONTEXT_TRYON_IMAGE / CONTEXT_ADD_WARDROBE đến background
 *
 * Flow:
 * 1. Check isFashionPage() — nếu false → early return
 * 2. Load locale preference from storage
 * 3. Scan ảnh qua isLikelyClothingImage() filter
 * 4. Gắn Shadow DOM host → tạo isolated buttons bên trong shadow root
 * 5. Click button → gửi message đến background service worker
 * 6. MutationObserver theo dõi DOM mới (lazy load, infinite scroll)
 *
 * Security: Shadow DOM mode: 'closed' — website JS không thể truy cập buttons.
 * Edge Cases: Lazy-loaded images, CSS background images, SPA navigation,
 *             overflow:hidden parents, z-index wars.
 *
 * v2.0: Shadow DOM isolation — CSS website KHÔNG THỂ override button styles.
 */

(function () {
    'use strict';

    // Tránh inject nhiều lần trên CÙNG MỘT page load
    if (window.__fitlyHoverScriptLoaded) return;
    window.__fitlyHoverScriptLoaded = true;



    // Track URL hiện tại để detect SPA navigation
    let currentInitUrl = '';
    let hoverButtonsInitialized = false;

    // ==========================================
    // LOCALE SETUP
    // ==========================================

    let currentLocale = 'en';

    /** Get localized text for hover button keys */
    function tBtn(key) {
        if (window.i18n && typeof window.i18n.t === 'function') {
            return window.i18n.t(`hover_btn.${key}`, currentLocale);
        }
        const fallback = {
            try_on: 'Try On',
            add_wardrobe: 'Wardrobe',
            loading: 'Opening...',
            adding: 'Adding...',
            added: 'Added!',
            reload_page: 'Reload page',
            tooltip_try: 'Try on with Fitly',
            tooltip_wardrobe: 'Add to Fitly wardrobe',
        };
        return fallback[key] || key;
    }

    /** Load locale preference asynchronously */
    async function loadLocale() {
        try {
            const data = await chrome.storage.local.get('extension_locale');
            if (data.extension_locale) {
                currentLocale = data.extension_locale;
                return;
            }
        } catch (e) {
            // storage unavailable — ignore
        }
        const browserLang = (navigator.language || '').split('-')[0];
        const supported = ['en', 'vi', 'ja', 'ko', 'zh', 'th', 'id', 'es', 'fr'];
        if (supported.includes(browserLang)) {
            currentLocale = browserLang;
        }
    }

    function getActionIconSvg(icon) {
        const icons = {
            tryOn: `
                <svg class="fitly-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M9 6.2 12 4.6l3 1.6 2.8 1.1-1.5 3.5-2.3-.8V19a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V10l-2.3.8-1.5-3.5L9 6.2Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M10.4 8.1h3.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
                </svg>
            `,
            wardrobe: `
                <svg class="fitly-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M9.5 6.5a2.5 2.5 0 1 1 5 0c0 1.1-.6 1.8-1.4 2.4l-1.1.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
                    <path d="M4.5 14.5 12 10l7.5 4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M7.5 14.8V17a2 2 0 0 0 2 2h5a2 2 0 0 0 2-2v-2.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
            `,
            loading: `
                <svg class="fitly-icon fitly-icon--spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.8" opacity="0.3"/>
                    <path d="M19.5 12A7.5 7.5 0 0 0 12 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                </svg>
            `,
            success: `
                <svg class="fitly-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.7"/>
                    <path d="m8.7 12.2 2.2 2.2 4.5-4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
            `,
            error: `
                <svg class="fitly-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 7.5v4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                    <circle cx="12" cy="15.7" r="0.9" fill="currentColor"/>
                    <path d="M10.3 4.9 4.8 14.2A2 2 0 0 0 6.5 17h11a2 2 0 0 0 1.7-2.8l-5.5-9.3a2 2 0 0 0-3.4 0Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
                </svg>
            `,
            trigger: `
                <svg class="fitly-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M9.5 6.5a2.5 2.5 0 1 1 5 0c0 1.1-.6 1.8-1.4 2.4l-1.1.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
                    <path d="M4.5 14.5 12 10l7.5 4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M8.2 17.8h7.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
                </svg>
            `
        };

        return icons[icon] || icons.tryOn;
    }

    function renderActionContent(icon, label) {
        return `
            <span class="fitly-hover-btn__icon fitly-icon-shell--${icon}" aria-hidden="true">${getActionIconSvg(icon)}</span>
            <span class="fitly-hover-btn__label">${label}</span>
        `;
    }

    function renderTriggerContent() {
        return `<span class="fitly-compact-trigger__icon" aria-hidden="true">${getActionIconSvg('trigger')}</span>`;
    }

    // ==========================================
    // SHADOW DOM BUTTON STYLES (isolated from website CSS)
    // ==========================================

    /**
     * All button CSS lives INSIDE Shadow DOM.
     * Website CSS CANNOT reach these styles — complete isolation.
     * This is the single source of truth for button appearance.
     */
    function getShadowStyles() {
        return `
            :host {
                all: initial !important;
                position: absolute !important;
                top: 0 !important;
                right: 0 !important;
                z-index: 2147483647 !important;
                pointer-events: none !important;
                display: block !important;
            }

            *, *::before, *::after {
                box-sizing: border-box;
                margin: 0;
                padding: 0;
            }

            /* ===== FULL MODE: 2 buttons ===== */
            .fitly-hover-container {
                position: absolute;
                display: flex;
                flex-direction: column;
                gap: 8px;
                top: 12px;
                right: 12px;
                opacity: 0;
                transform: translateY(4px) scale(0.98);
                transition: opacity 0.22s ease, transform 0.22s ease;
                pointer-events: none;
            }
            .fitly-hover-container.visible {
                opacity: 1;
                transform: translateY(0) scale(1);
                pointer-events: all;
            }

            .fitly-hover-btn {
                display: flex;
                align-items: center;
                gap: 8px;
                min-height: 38px;
                padding: 4px 14px 4px 4px;
                color: #5c473d;
                font-size: 12px;
                font-weight: 700;
                font-family: 'Manrope', 'Avenir Next', 'Segoe UI', sans-serif;
                letter-spacing: 0.01em;
                border: 1px solid rgba(141, 110, 99, 0.18);
                border-radius: 999px;
                cursor: pointer;
                white-space: nowrap;
                pointer-events: all;
                transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, background 0.15s ease, color 0.15s ease;
                line-height: 1.2;
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                box-shadow: 0 10px 24px rgba(86, 66, 54, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.68);
                /* FIX #3: Prevent slider from interpreting touch as drag */
                touch-action: manipulation;
                -webkit-user-select: none;
                user-select: none;
            }
            .fitly-hover-btn:hover {
                transform: translateY(-1px);
            }
            .fitly-hover-btn:active {
                transform: scale(0.98);
            }

            .fitly-hover-btn__icon,
            .fitly-compact-trigger__icon {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }

            .fitly-hover-btn__icon {
                width: 28px;
                height: 28px;
                border-radius: 999px;
                color: #fffaf6;
                box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
                background: linear-gradient(135deg, #b79b8f, #8d6e63);
            }

            .fitly-hover-btn__label {
                display: inline-flex;
                align-items: center;
                padding-top: 1px;
            }

            .fitly-icon {
                width: 15px;
                height: 15px;
                stroke: currentColor;
                display: block;
            }

            .fitly-icon--spin {
                animation: fitly-icon-spin 0.85s linear infinite;
                transform-origin: center;
            }

            @keyframes fitly-icon-spin {
                to { transform: rotate(360deg); }
            }

            .fitly-btn-tryon {
                background: linear-gradient(180deg, rgba(255, 251, 248, 0.98), rgba(243, 232, 226, 0.94));
            }
            .fitly-btn-tryon:hover {
                box-shadow: 0 14px 28px rgba(86, 66, 54, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.72);
            }
            .fitly-icon-shell--tryOn {
                background: linear-gradient(135deg, #a7867a, #86665a);
            }

            .fitly-btn-wardrobe {
                background: linear-gradient(180deg, rgba(252, 248, 243, 0.98), rgba(239, 231, 223, 0.95));
            }
            .fitly-btn-wardrobe:hover {
                box-shadow: 0 14px 28px rgba(86, 66, 54, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.72);
            }
            .fitly-icon-shell--wardrobe {
                background: linear-gradient(135deg, #ccb4a4, #ac8877);
            }

            .fitly-icon-shell--loading {
                background: linear-gradient(135deg, #bda79b, #927468);
            }

            .fitly-icon-shell--success {
                background: linear-gradient(135deg, #93a98a, #6f8a68);
            }

            .fitly-icon-shell--error {
                background: linear-gradient(135deg, #d98274, #b74f45);
            }

            /* ===== COMPACT MODE: single Fitly icon button ===== */
            .fitly-compact-shell {
                position: absolute;
                top: 6px;
                right: 6px;
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                gap: 6px;
                pointer-events: none;
            }
            .fitly-compact-shell.interactive {
                pointer-events: auto;
            }

            .fitly-compact-trigger {
                position: relative;
                width: 34px;
                height: 34px;
                border-radius: 50%;
                border: 1px solid rgba(141, 110, 99, 0.18);
                background: linear-gradient(180deg, rgba(255, 251, 247, 0.98), rgba(242, 232, 224, 0.94));
                box-shadow: 0 10px 24px rgba(86, 66, 54, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.7);
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                line-height: 1;
                opacity: 0;
                transition: opacity 0.2s ease, transform 0.15s ease;
                pointer-events: none;
                color: #8d6e63;
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                /* FIX #3: Prevent slider from interpreting touch as drag */
                touch-action: manipulation;
                -webkit-user-select: none;
                user-select: none;
            }
            .fitly-compact-trigger.visible {
                opacity: 1;
                pointer-events: all;
            }
            .fitly-compact-trigger:hover {
                transform: translateY(-1px) scale(1.05);
                box-shadow: 0 14px 28px rgba(86, 66, 54, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.72);
            }

            /* ===== COMPACT DROPDOWN ===== */
            .fitly-compact-dropdown {
                position: relative;
                display: none;
                flex-direction: column;
                gap: 5px;
                background: linear-gradient(180deg, rgba(255, 251, 247, 0.98), rgba(244, 236, 229, 0.96));
                backdrop-filter: blur(14px);
                -webkit-backdrop-filter: blur(14px);
                border-radius: 16px;
                padding: 6px;
                box-shadow: 0 16px 32px rgba(86, 66, 54, 0.18);
                border: 1px solid rgba(141, 110, 99, 0.16);
                min-width: 146px;
            }
            .fitly-compact-dropdown.open {
                display: flex;
            }

            .fitly-compact-dropdown-item {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 5px 10px 5px 5px;
                color: #5c473d;
                font-size: 12px;
                font-weight: 700;
                font-family: 'Manrope', 'Avenir Next', 'Segoe UI', sans-serif;
                border: 1px solid transparent;
                border-radius: 999px;
                cursor: pointer;
                white-space: nowrap;
                background: rgba(255, 250, 246, 0.78);
                box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5);
                transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
                line-height: 1.2;
            }
            .fitly-compact-dropdown-item:hover {
                background: rgba(246, 239, 232, 0.98);
                border-color: rgba(141, 110, 99, 0.14);
                transform: translateX(-1px);
            }
        `;
    }

    // ==========================================
    // CLEANUP — Remove buttons from previous page (SPA navigation)
    // ==========================================

    function cleanupExistingButtons() {
        document.querySelectorAll('[data-fitly-shadow-host]').forEach(el => el.remove());
        document.querySelectorAll('[data-fitly-attached]').forEach(el => {
            delete el.dataset.fitlyAttached;
        });
    }

    // ==========================================
    // WAIT FOR FASHION PAGE DETECTION
    // ==========================================

    function waitForFashionDetection(callback) {
        let attempts = 0;
        const maxAttempts = 20;

        function check() {
            if (typeof window.__fitlyIsFashionPage !== 'undefined') {

                callback(window.__fitlyIsFashionPage);
                return;
            }
            attempts++;
            if (attempts < maxAttempts) {
                setTimeout(check, 250);
            } else {

                const fallback = typeof window.__fitlyDetectFashionPage === 'function'
                    ? window.__fitlyDetectFashionPage()
                    : false;

                callback(fallback);
            }
        }
        check();
    }

    // ==========================================
    // INITIAL + SPA NAVIGATION HANDLER
    // ==========================================

    function hasGenericProductSignals() {
        try {
            const path = window.location.pathname || '';
            if (/(^|\/)(product|products|item|shop|p)(\/|$|-)/i.test(path)) return true;

            if (document.querySelector('meta[property="og:type"][content="product"]')) return true;
            if (document.querySelector('[itemtype*="schema.org/Product"]')) return true;
            if (document.querySelector('[class*="product"], [id*="product"], [data-product]')) return true;
            if (document.querySelector('button[name="add"], button[id*="add"], [data-add-to-cart], [class*="add-to-cart"]')) return true;

            const largeImages = Array.from(document.querySelectorAll('img')).filter(img => {
                const rect = img.getBoundingClientRect();
                return rect.width >= 220 && rect.height >= 220;
            });
            return largeImages.length >= 2;
        } catch (_) {
            return false;
        }
    }

    async function handleFashionDetectionResult(isFashion) {
        const isProductPage = window.__fitlyIsProductPage === true;
        const isGenericProductPage = hasGenericProductSignals();
        window.__fitlyIsGenericProductPage = isGenericProductPage;
        const shouldShowButtons = isFashion || isProductPage || isGenericProductPage;


        if (!shouldShowButtons) {

            if (hoverButtonsInitialized) {
                cleanupExistingButtons();
                hoverButtonsInitialized = false;
            }
            return;
        }
        await loadLocale();
        cleanupExistingButtons();
        currentInitUrl = window.location.href;
        hoverButtonsInitialized = true;

        initHoverButtons();
    }

    // Initial detection
    waitForFashionDetection(handleFashionDetectionResult);

    // Listen for SPA navigation re-detection
    window.addEventListener('fitly:fashion-detection-ready', (e) => {
        const isFashion = e.detail?.isFashion ?? false;
        handleFashionDetectionResult(isFashion);
    });

    // Re-render hover controls immediately when locale changes in extension settings.
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local' || !changes.extension_locale) return;

        const nextLocale = changes.extension_locale.newValue;
        if (!nextLocale || nextLocale === currentLocale) return;

        currentLocale = nextLocale;
        if (!hoverButtonsInitialized) return;

        cleanupExistingButtons();
        initHoverButtons();
    });

    // ==========================================
    // MAIN INITIALIZATION
    // ==========================================

    function initHoverButtons() {

        const COMPACT_THRESHOLD = 250;
        const MIN_IMAGE_SIZE = 120;
        const COMPACT_TRIGGER_HIDE_DELAY_MS = 1800;
        const COMPACT_DROPDOWN_HIDE_DELAY_MS = 1200;
        const FULL_HOVER_HIDE_DELAY_MS = 1500;

        // FIX #8: Shared debounce state across full-mode and compact-mode factories.
        // Declared at initHoverButtons scope so both factories share the same reference.
        let _wardrobeBtnLastClick = 0;
        const WARDROBE_CLICK_DEBOUNCE_MS = 600;

        // FIX #7: Per-container URL dedup using WeakMap.
        // Maps scroll container → Set<baseUrl>. WeakMap value is GC'd when container is removed,
        // preventing unbounded memory growth on long SPA sessions.
        const containerProcessedUrls = new WeakMap();

        /**
         * Check if a base URL has already been processed for this container.
         * Returns true (skip) if already seen; otherwise marks it as seen.
         */
        function markUrlProcessed(container, baseUrl) {
            if (!container || !baseUrl) return false;
            let urls = containerProcessedUrls.get(container);
            if (!urls) {
                urls = new Set();
                containerProcessedUrls.set(container, urls);
            }
            if (urls.has(baseUrl)) return true;  // already processed
            urls.add(baseUrl);
            return false;
        }

        /**
         * Get a stable reference container for dedup scoping.
         * Falls back to document.body so URLs are scoped to the page.
         */
        function getDedupContainer() {
            return document.body;
        }

        /**
         * FIX #3: Block slider pointer events on button elements.
         * Sliders (Flickity/Swiper/native) listen mousedown/touchstart on whole container.
         * Without this, clicking the button triggers a swipe instead.
         */
        function blockSliderEvents(btnElement) {
            ['mousedown', 'touchstart', 'pointerdown'].forEach(evt => {
                btnElement.addEventListener(evt, (e) => {
                    e.stopPropagation();
                }, { capture: true });
            });
        }

        /**
         * FIX #10: Extract real product URL from anchor element.
         * On aggregator pages (Google Shopping, Google Images, Pinterest),
         * the anchor href often contains a redirect URL to the actual merchant.
         * This extracts the real destination URL for proper source attribution.
         *
         * @param {HTMLElement} anchorElement - The container/wrapper element
         * @returns {string} The product URL, or '' if not found
         */
        function extractProductUrl(anchorElement) {
            if (!anchorElement) return '';

            const currentHost = window.location.hostname;
            const isGooglePage = currentHost.includes('google.');

            // ──────────────────────────────────────────────
            // STEP 0 (Google-specific): Extract merchant URL from data attributes
            // Google Shopping uses data-lpage, data-purl, data-merchant-url on product cards.
            // These are the most reliable source for the actual merchant link.
            // ──────────────────────────────────────────────
            if (isGooglePage) {
                const googleDataAttrs = ['data-lpage', 'data-purl', 'data-merchant-url', 'data-offer-url'];
                // Walk up DOM to find product card with Google data attributes
                let walker = anchorElement;
                for (let depth = 0; walker && walker !== document.body && depth < 10; depth++) {
                    for (const attr of googleDataAttrs) {
                        const val = walker.getAttribute?.(attr);
                        if (val && val.startsWith('http')) {
                            try {
                                const merchant = new URL(val);
                                if (!merchant.hostname.includes('google.')) return val;
                            } catch (_) { /* skip invalid */ }
                        }
                    }
                    walker = walker.parentElement;
                }

                // Google Images: side panel source link (various selectors used by Google)
                const googleImgSourceSelectors = [
                    'a[data-navigation-url]',       // Google Images detail panel
                    'a[jsname][data-url]',           // Google Images source link
                    'a.Ia3Uof',                      // older Google Images pattern
                    'cite',                           // merchant URL shown as text
                ];
                const nearbyContainer = anchorElement.closest?.('[data-id], [data-ri], [data-ci], [jscontroller]');
                if (nearbyContainer) {
                    for (const sel of googleImgSourceSelectors) {
                        try {
                            const el = nearbyContainer.querySelector(sel);
                            if (el) {
                                // For <cite>, extract text as URL
                                if (el.tagName === 'CITE') {
                                    const citeText = el.textContent?.trim();
                                    if (citeText && /^[\w.-]+\.\w{2,}/.test(citeText)) {
                                        return 'https://' + citeText.split(' ')[0].replace(/›.*$/, '').trim();
                                    }
                                }
                                const dataUrl = el.getAttribute('data-navigation-url')
                                    || el.getAttribute('data-url')
                                    || el.href;
                                if (dataUrl && dataUrl.startsWith('http')) {
                                    try {
                                        if (!new URL(dataUrl).hostname.includes('google.')) return dataUrl;
                                    } catch (_) { /* skip */ }
                                }
                            }
                        } catch (_) { /* skip */ }
                    }
                }

                // Google Shopping: /aclk?... with adurl= or dest= parameter
                const allAnchors = anchorElement.querySelectorAll?.('a[href]') || [];
                for (const a of allAnchors) {
                    try {
                        const aUrl = new URL(a.href);
                        if (aUrl.pathname.includes('/aclk') || aUrl.pathname.includes('/url')) {
                            const dest = aUrl.searchParams.get('adurl')
                                || aUrl.searchParams.get('dest')
                                || aUrl.searchParams.get('q')
                                || aUrl.searchParams.get('url');
                            if (dest && dest.startsWith('http') && !new URL(dest).hostname.includes('google.')) {
                                return dest;
                            }
                        }
                    } catch (_) { /* skip */ }
                }

                // Google: extract merchant name from nearby text elements (e.g., "shopee.vn" label)
                const merchantLabelSelectors = [
                    '[data-merchant-name]',  // data attribute with merchant name
                    '.aULzUe',               // Google Shopping merchant label
                    '.LbUacb',               // alternative merchant label
                ];
                if (nearbyContainer) {
                    for (const sel of merchantLabelSelectors) {
                        try {
                            const el = nearbyContainer.querySelector(sel);
                            if (el) {
                                const merchantName = el.getAttribute('data-merchant-name') || el.textContent?.trim();
                                if (merchantName && /^[\w.-]+\.\w{2,}$/.test(merchantName)) {
                                    return 'https://' + merchantName;
                                }
                            }
                        } catch (_) { /* skip */ }
                    }
                }
            }

            // ──────────────────────────────────────────────
            // STEP 1: Find closest <a> with href
            // ──────────────────────────────────────────────
            const linkEl = anchorElement.tagName === 'A'
                ? anchorElement
                : anchorElement.closest?.('a[href]') || anchorElement.querySelector?.('a[href]');
            if (!linkEl?.href) return '';

            const href = linkEl.href;

            // STEP 2: Skip internal/javascript/anchor-only links
            if (!href.startsWith('http')) return '';

            try {
                const linkUrl = new URL(href);

                // STEP 3: Parse Google redirect URLs (/url?q=https://shopee.vn/...)
                if (isGooglePage && linkUrl.hostname.includes('google.')) {
                    const realUrl = linkUrl.searchParams.get('q')
                        || linkUrl.searchParams.get('url')
                        || linkUrl.searchParams.get('imgrefurl')
                        || linkUrl.searchParams.get('adurl')
                        || linkUrl.searchParams.get('dest');
                    if (realUrl && realUrl.startsWith('http')) {
                        try {
                            if (!new URL(realUrl).hostname.includes('google.')) return realUrl;
                        } catch (_) { /* skip */ }
                    }
                }

                // STEP 4: If link points to a DIFFERENT domain than current page → it's a product link
                if (linkUrl.hostname !== currentHost && !linkUrl.hostname.includes('google.')) {
                    return href;
                }
            } catch (_) { /* invalid URL — skip */ }

            return '';
        }

        // ==========================================
        // SHADOW DOM BUTTON FACTORY — FULL MODE
        // ==========================================

        /**
         * Create a Shadow DOM host with full-mode buttons (Try On + Wardrobe).
         * Shadow DOM ensures COMPLETE CSS isolation from website styles.
         */
        function createFullButtonShadow(imageUrl, pageUrl, sourceElement, anchorElement) {
            const host = document.createElement('div');
            host.setAttribute('data-fitly-shadow-host', '1');
            // pointer-events:auto on host so mouse can traverse from anchor to shadow buttons
            // without hitting a dead zone that triggers anchor's mouseleave
            host.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483647;pointer-events:none;';

            const shadow = host.attachShadow({ mode: 'closed' });

            // Inject all styles into shadow — completely isolated
            const styleEl = document.createElement('style');
            styleEl.textContent = getShadowStyles();
            shadow.appendChild(styleEl);

            // Container for buttons
            const container = document.createElement('div');
            container.className = 'fitly-hover-container';

            // BUTTON 1: Try On
            const tryOnBtn = document.createElement('button');
            tryOnBtn.className = 'fitly-hover-btn fitly-btn-tryon';
            tryOnBtn.innerHTML = renderActionContent('tryOn', tBtn('try_on'));
            tryOnBtn.title = tBtn('tooltip_try');

            // FIX #3: Block slider from capturing pointer events on button
            blockSliderEvents(tryOnBtn);

            tryOnBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation(); // FIX #1: Block slider + lightbox handlers
                tryOnBtn.innerHTML = renderActionContent('loading', tBtn('loading'));
                tryOnBtn.style.opacity = '0.7';

                try {
                    // FIX #2: Real deadline — resolveImageForTransfer can hang on slow CDNs.
                    // Promise.race ensures we always reset the button state within 12 seconds.
                    const IMAGE_RESOLVE_TIMEOUT_MS = 12000;

                    const work = (async () => {
                        const resolved = await resolveImageForTransfer(imageUrl, sourceElement, pageUrl, anchorElement);
                        const meta = typeof window.__fitlyExtractProductMetadata === 'function'
                            ? window.__fitlyExtractProductMetadata(sourceElement, anchorElement)
                            : {};
                        await chrome.runtime.sendMessage({
                            type: 'CONTEXT_TRYON_IMAGE',
                            data: {
                                srcUrl: resolved.transferUrl,
                                originalUrl: resolved.originalUrl,
                                pageUrl: pageUrl || window.location.href,
                                productUrl: extractProductUrl(anchorElement),
                                altText: meta.altText || '',
                                productTitle: meta.productTitle || '',
                                nearbyText: meta.nearbyText || '',
                            }
                        });
                    })();

                    await Promise.race([
                        work,
                        new Promise((_, reject) =>
                            setTimeout(() => reject(new Error('Image resolve timeout')), IMAGE_RESOLVE_TIMEOUT_MS)
                        ),
                    ]);
                } catch (err) {
                    console.warn('[Fitly] Failed to send CONTEXT_TRYON_IMAGE:', err);
                    if (err?.message?.includes('Image resolve timeout')) {
                        // Timeout — CDN is slow; show informative error
                        tryOnBtn.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        tryOnBtn.style.background = 'linear-gradient(180deg, #fff3f2, #ffe7e4)';
                        tryOnBtn.style.color = '#b42318';
                        tryOnBtn.style.borderColor = 'rgba(180, 35, 24, 0.18)';
                        setTimeout(() => {
                            tryOnBtn.innerHTML = renderActionContent('tryOn', tBtn('try_on'));
                            tryOnBtn.style.background = '';
                            tryOnBtn.style.color = '';
                            tryOnBtn.style.borderColor = '';
                            tryOnBtn.style.opacity = '1';
                        }, 4000);
                        return;
                    }
                    if (err?.message?.includes('Extension context invalidated') ||
                        err?.message?.includes('Could not establish connection')) {
                        tryOnBtn.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        tryOnBtn.style.background = 'linear-gradient(180deg, #fff3f2, #ffe7e4)';
                        tryOnBtn.style.color = '#b42318';
                        tryOnBtn.style.borderColor = 'rgba(180, 35, 24, 0.18)';
                        return;
                    }
                }

                setTimeout(() => {
                    tryOnBtn.innerHTML = renderActionContent('tryOn', tBtn('try_on'));
                    tryOnBtn.style.opacity = '1';
                    tryOnBtn.style.background = '';
                    tryOnBtn.style.color = '';
                    tryOnBtn.style.borderColor = '';
                }, 2000);
            });

            // BUTTON 2: Wardrobe
            const wardrobeBtn = document.createElement('button');
            wardrobeBtn.className = 'fitly-hover-btn fitly-btn-wardrobe';
            wardrobeBtn.innerHTML = renderActionContent('wardrobe', tBtn('add_wardrobe'));
            wardrobeBtn.title = tBtn('tooltip_wardrobe');

            // FIX #3: Block slider from capturing pointer events on button
            blockSliderEvents(wardrobeBtn);

            // FIX #3: Debounce rapid clicks — prevents race conditions during fast-fashion browsing.
            // FIX #8: _wardrobeBtnLastClick declared at initHoverButtons scope (shared with compact mode).
            wardrobeBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation(); // FIX #1: Block slider + lightbox handlers
                const now = Date.now();
                if (now - _wardrobeBtnLastClick < WARDROBE_CLICK_DEBOUNCE_MS) return;
                _wardrobeBtnLastClick = now;

                wardrobeBtn.innerHTML = renderActionContent('loading', tBtn('adding'));
                wardrobeBtn.style.opacity = '0.7';

                try {
                    // FIX #2: Real deadline — resolveImageForTransfer can hang on slow CDNs.
                    const IMAGE_RESOLVE_TIMEOUT_MS = 12000;

                    const work = (async () => {
                        const resolved = await resolveImageForTransfer(imageUrl, sourceElement, pageUrl, anchorElement);
                        const meta = typeof window.__fitlyExtractProductMetadata === 'function'
                            ? window.__fitlyExtractProductMetadata(sourceElement, anchorElement)
                            : {};
                        await chrome.runtime.sendMessage({
                            type: 'CONTEXT_ADD_WARDROBE',
                            data: {
                                srcUrl: resolved.transferUrl,
                                originalUrl: resolved.originalUrl,
                                pageUrl: pageUrl || window.location.href,
                                productUrl: extractProductUrl(anchorElement),
                                altText: meta.altText || '',
                                productTitle: meta.productTitle || '',
                                nearbyText: meta.nearbyText || '',
                            }
                        });
                    })();

                    await Promise.race([
                        work,
                        new Promise((_, reject) =>
                            setTimeout(() => reject(new Error('Image resolve timeout')), IMAGE_RESOLVE_TIMEOUT_MS)
                        ),
                    ]);
                } catch (err) {
                    console.warn('[Fitly] Failed to send CONTEXT_ADD_WARDROBE:', err);
                    if (err?.message?.includes('Image resolve timeout')) {
                        wardrobeBtn.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        wardrobeBtn.style.background = 'linear-gradient(180deg, #fff3f2, #ffe7e4)';
                        wardrobeBtn.style.color = '#b42318';
                        wardrobeBtn.style.borderColor = 'rgba(180, 35, 24, 0.18)';
                        setTimeout(() => {
                            wardrobeBtn.innerHTML = renderActionContent('wardrobe', tBtn('add_wardrobe'));
                            wardrobeBtn.style.background = '';
                            wardrobeBtn.style.color = '';
                            wardrobeBtn.style.borderColor = '';
                            wardrobeBtn.style.opacity = '1';
                        }, 4000);
                        return;
                    }
                    if (err?.message?.includes('Extension context invalidated') ||
                        err?.message?.includes('Could not establish connection')) {
                        wardrobeBtn.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        wardrobeBtn.style.background = 'linear-gradient(180deg, #fff3f2, #ffe7e4)';
                        wardrobeBtn.style.color = '#b42318';
                        wardrobeBtn.style.borderColor = 'rgba(180, 35, 24, 0.18)';
                        return;
                    }
                }

                wardrobeBtn.innerHTML = renderActionContent('success', tBtn('added'));
                wardrobeBtn.style.opacity = '1';
                // FIX #1 (BUG-MEDIUM): Remove duplicate — single reset timeout is sufficient.
                setTimeout(() => {
                    wardrobeBtn.innerHTML = renderActionContent('wardrobe', tBtn('add_wardrobe'));
                    wardrobeBtn.style.background = '';
                    wardrobeBtn.style.color = '';
                    wardrobeBtn.style.borderColor = '';
                }, 2500);
            });

            container.appendChild(tryOnBtn);
            container.appendChild(wardrobeBtn);
            shadow.appendChild(container);

            return { host, shadow, container, tryOnBtn, wardrobeBtn };
        }

        // ==========================================
        // SHADOW DOM BUTTON FACTORY — COMPACT MODE
        // ==========================================

        function createCompactButtonShadow(imageUrl, pageUrl, sourceElement, anchorElement) {
            const host = document.createElement('div');
            host.setAttribute('data-fitly-shadow-host', '1');
            // pointer-events:none on host — compact mode uses wrapper.interactive for targeted pointer control
            host.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483647;pointer-events:none;';

            const shadow = host.attachShadow({ mode: 'closed' });

            const styleEl = document.createElement('style');
            styleEl.textContent = getShadowStyles();
            shadow.appendChild(styleEl);

            // Wrapper for trigger + dropdown
            const wrapper = document.createElement('div');
            wrapper.className = 'fitly-compact-shell';

            // Trigger button (Fitly icon)
            const trigger = document.createElement('button');
            trigger.className = 'fitly-compact-trigger';
            trigger.innerHTML = renderTriggerContent();
            trigger.title = 'Fitly';

            // Dropdown menu
            const dropdown = document.createElement('div');
            dropdown.className = 'fitly-compact-dropdown';

            let closeDropdownTimer = null;
            // Flag-based hover tracking — wrapper.matches(':hover') unreliable in closed Shadow DOM
            let _wrapperHovered = false;

            function setCompactInteractive(isInteractive) {
                wrapper.classList.toggle('interactive', Boolean(isInteractive));
            }

            function clearCloseDropdownTimer() {
                if (closeDropdownTimer) {
                    clearTimeout(closeDropdownTimer);
                    closeDropdownTimer = null;
                }
            }

            function closeDropdown() {
                clearCloseDropdownTimer();
                dropdown.classList.remove('open');
            }

            function scheduleCloseDropdown() {
                clearCloseDropdownTimer();
                closeDropdownTimer = window.setTimeout(() => {
                    if (_wrapperHovered) {
                        closeDropdownTimer = null;
                        return;
                    }
                    dropdown.classList.remove('open');
                    closeDropdownTimer = null;
                }, COMPACT_DROPDOWN_HIDE_DELAY_MS);
            }

            function keepCompactMenuAlive() {
                clearCloseDropdownTimer();
                setCompactInteractive(true);
                trigger.classList.add('visible');
            }

            // Try On action
            const tryOnItem = document.createElement('button');
            tryOnItem.className = 'fitly-compact-dropdown-item';
            tryOnItem.innerHTML = renderActionContent('tryOn', tBtn('try_on'));

            blockSliderEvents(tryOnItem);
            tryOnItem.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation(); // FIX #1
                tryOnItem.innerHTML = renderActionContent('loading', tBtn('loading'));
                try {
                    // FIX #2: Real deadline — replace dead setTimeout(()=>{}, 5000) + clearTimeout pattern.
                    const IMAGE_RESOLVE_TIMEOUT_MS = 12000;
                    const work = (async () => {
                        const resolved = await resolveImageForTransfer(imageUrl, sourceElement, pageUrl, anchorElement);
                        const meta = typeof window.__fitlyExtractProductMetadata === 'function'
                            ? window.__fitlyExtractProductMetadata(sourceElement, anchorElement)
                            : {};
                        await chrome.runtime.sendMessage({
                            type: 'CONTEXT_TRYON_IMAGE',
                            data: {
                                srcUrl: resolved.transferUrl,
                                originalUrl: resolved.originalUrl,
                                pageUrl: pageUrl || window.location.href,
                                productUrl: extractProductUrl(anchorElement),
                                altText: meta.altText || '',
                                productTitle: meta.productTitle || '',
                                nearbyText: meta.nearbyText || '',
                            }
                        });
                    })();
                    await Promise.race([
                        work,
                        new Promise((_, reject) =>
                            setTimeout(() => reject(new Error('Image resolve timeout')), IMAGE_RESOLVE_TIMEOUT_MS)
                        ),
                    ]);
                } catch (err) {
                    console.warn('[Fitly] Failed to send CONTEXT_TRYON_IMAGE:', err);
                    if (err?.message?.includes('Image resolve timeout')) {
                        tryOnItem.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        setTimeout(() => {
                            tryOnItem.innerHTML = renderActionContent('tryOn', tBtn('try_on'));
                            closeDropdown();
                        }, 4000);
                        return;
                    }
                    if (err?.message?.includes('Extension context invalidated') ||
                        err?.message?.includes('Could not establish connection')) {
                        tryOnItem.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        return;
                    }
                }
                setTimeout(() => {
                    tryOnItem.innerHTML = renderActionContent('tryOn', tBtn('try_on'));
                    closeDropdown();
                }, 1500);
            });

            // Wardrobe action
            const wardrobeItem = document.createElement('button');
            wardrobeItem.className = 'fitly-compact-dropdown-item';
            wardrobeItem.innerHTML = renderActionContent('wardrobe', tBtn('add_wardrobe'));

            blockSliderEvents(wardrobeItem);
            wardrobeItem.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation(); // FIX #1
                // FIX #3: Debounce rapid wardrobe clicks (SHEIN marathon scenario).
                const now = Date.now();
                if (now - _wardrobeBtnLastClick < WARDROBE_CLICK_DEBOUNCE_MS) return;
                _wardrobeBtnLastClick = now;

                wardrobeItem.innerHTML = renderActionContent('loading', tBtn('adding'));
                try {
                    // FIX #2: Real deadline.
                    const IMAGE_RESOLVE_TIMEOUT_MS = 12000;
                    const work = (async () => {
                        const resolved = await resolveImageForTransfer(imageUrl, sourceElement, pageUrl, anchorElement);
                        const meta = typeof window.__fitlyExtractProductMetadata === 'function'
                            ? window.__fitlyExtractProductMetadata(sourceElement, anchorElement)
                            : {};
                        await chrome.runtime.sendMessage({
                            type: 'CONTEXT_ADD_WARDROBE',
                            data: {
                                srcUrl: resolved.transferUrl,
                                originalUrl: resolved.originalUrl,
                                pageUrl: pageUrl || window.location.href,
                                productUrl: extractProductUrl(anchorElement),
                                altText: meta.altText || '',
                                productTitle: meta.productTitle || '',
                                nearbyText: meta.nearbyText || '',
                            }
                        });
                    })();
                    await Promise.race([
                        work,
                        new Promise((_, reject) =>
                            setTimeout(() => reject(new Error('Image resolve timeout')), IMAGE_RESOLVE_TIMEOUT_MS)
                        ),
                    ]);
                } catch (err) {
                    console.warn('[Fitly] Failed to send CONTEXT_ADD_WARDROBE:', err);
                    if (err?.message?.includes('Image resolve timeout')) {
                        wardrobeItem.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        setTimeout(() => {
                            wardrobeItem.innerHTML = renderActionContent('wardrobe', tBtn('add_wardrobe'));
                        }, 4000);
                        return;
                    }
                    if (err?.message?.includes('Extension context invalidated') ||
                        err?.message?.includes('Could not establish connection')) {
                        wardrobeItem.innerHTML = renderActionContent('error', tBtn('reload_page'));
                        return;
                    }
                }
                setTimeout(() => {
                    wardrobeItem.innerHTML = renderActionContent('success', tBtn('added'));
                }, 400);
                setTimeout(() => {
                    wardrobeItem.innerHTML = renderActionContent('wardrobe', tBtn('add_wardrobe'));
                    closeDropdown();
                }, 2000);
            });

            dropdown.appendChild(tryOnItem);
            dropdown.appendChild(wardrobeItem);

            // Toggle dropdown on click
            blockSliderEvents(trigger);
            trigger.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation(); // FIX #1
                clearCloseDropdownTimer();
                setCompactInteractive(true);
                dropdown.classList.toggle('open');
            });

            wrapper.addEventListener('mouseenter', () => {
                _wrapperHovered = true;
                keepCompactMenuAlive();
            });
            wrapper.addEventListener('mouseleave', () => {
                _wrapperHovered = false;
                scheduleCloseDropdown();
            });

            wrapper.appendChild(trigger);
            wrapper.appendChild(dropdown);
            shadow.appendChild(wrapper);

            return { host, shadow, trigger, wrapper, keepCompactMenuAlive, closeDropdown };
        }

        function isFitlyOwnedNode(node) {
            return !!node?.closest?.('[data-fitly-shadow-host]');
        }

        const PRODUCT_CARD_CONTEXT_SELECTOR = [
            '.product-block',
            '.image-cont',
            '.product-grid',
            '.collection-listing',
            '[class*="product-card"]',
            '[class*="product-item"]'
        ].join(', ');

        const PRODUCT_DETAIL_CONTEXT_SELECTOR = [
            '[itemtype*="schema.org/Product"]',
            '[data-product-id]',
            '[data-item-id]',
            '[class*="product-detail"]',
            '[class*="productDetail"]',
            '[class*="product-page"]',
            '[class*="productPage"]',
            '[class*="product-main"]',
            '[class*="productMain"]',
            '[class*="pdp"]'
        ].join(', ');

        const PRODUCT_CARD_LINK_WRAPPER_SELECTOR = [
            'a[href]',
            '[role="link"]',
            '[data-product-link]'
        ].join(', ');

        const BLOCKED_OVERLAY_SURFACE_SELECTOR = [
            '.modal',
            'dialog',
            '[role="dialog"]',
            '.gallery-viewer-modal',
            '.quickbuy-container',
            '[class*="lightbox"]',
            '[class*="drawer"]'
        ].join(', ');

        function isDisplayHiddenElement(element) {
            if (!element || element.nodeType !== Node.ELEMENT_NODE) return true;
            if (element.hidden || element.hasAttribute?.('hidden')) return true;
            if (element.inert || element.hasAttribute?.('inert')) return true;

            try {
                const style = window.getComputedStyle(element);
                return style.display === 'none' || style.visibility === 'hidden';
            } catch (_) {
                return true;
            }
        }

        function isCollapsedQuickbuyContainer(element) {
            if (!element?.classList?.contains('quickbuy-container')) return false;

            const rect = element.getBoundingClientRect?.();
            if (!rect) return false;
            return rect.width < 4 || rect.height < 4;
        }

        function shouldIgnoreAriaHiddenAncestor(ancestor) {
            if (!ancestor || ancestor.nodeType !== Node.ELEMENT_NODE) return false;
            if (ancestor.getAttribute?.('aria-hidden') !== 'true') return false;
            if (!ancestor.matches?.(PRODUCT_CARD_LINK_WRAPPER_SELECTOR)) return false;
            if (!ancestor.closest?.(PRODUCT_CARD_CONTEXT_SELECTOR)) return false;
            if (ancestor.matches?.(BLOCKED_OVERLAY_SURFACE_SELECTOR)) return false;
            if (isDisplayHiddenElement(ancestor)) return false;

            return true;
        }

        function hasBlockingHiddenAncestor(element) {
            let current = element;
            let depth = 0;

            while (current && current !== document.documentElement && depth < 20) {
                if (current.nodeType !== Node.ELEMENT_NODE) {
                    current = current.parentElement;
                    depth += 1;
                    continue;
                }

                if (isCollapsedQuickbuyContainer(current)) {
                    return true;
                }

                if (current.hidden || current.hasAttribute?.('hidden')) return true;
                if (current.inert || current.hasAttribute?.('inert')) return true;

                try {
                    const style = window.getComputedStyle(current);
                    if (style.display === 'none' || style.visibility === 'hidden') {
                        return true;
                    }
                } catch (_) {
                    return true;
                }

                if (current.getAttribute?.('aria-hidden') === 'true' && !shouldIgnoreAriaHiddenAncestor(current)) {
                    return true;
                }

                current = current.parentElement;
                depth += 1;
            }

            return false;
        }

        function isInsideBlockedOverlaySurface(element) {
            const surface = element?.closest?.(BLOCKED_OVERLAY_SURFACE_SELECTOR);
            if (!surface) return false;

            if (isCollapsedQuickbuyContainer(surface)) {
                return true;
            }

            return hasBlockingHiddenAncestor(surface);
        }

        function isVisuallyAvailableElement(element) {
            if (!element?.isConnected) return false;

            const rect = element.getBoundingClientRect?.();
            if (!rect || rect.width < 40 || rect.height < 40) return false;

            try {
                const style = window.getComputedStyle(element);
                if (style.display === 'none' || style.visibility === 'hidden') return false;
                if (parseFloat(style.opacity || '1') < 0.05) return false;
            } catch (_) {
                return false;
            }

            if (hasBlockingHiddenAncestor(element)) {
                return false;
            }

            return true;
        }

        function getClosestCarouselSlide(element) {
            return element?.closest?.([
                // Shopify Dawn / generic
                '.slider__item[data-media-id]', '.slider__item[role="group"]', '[data-media-id][role="group"]',
                // Swiper.js
                '.swiper-slide',
                // Splide.js
                '.splide__slide',
                // Flickity
                '.flickity-slider > .carousel-cell', '.carousel-cell', '.flickity-slider > *',
                // Slick
                '.slick-slide',
                // Embla Carousel
                '.embla__slide',
                // Glide.js
                '.glide__slide',
                // Generic patterns
                '[data-slide]', '[data-slide-index]', '[data-swiper-slide-index]',
                '[role="group"][aria-roledescription="slide"]',
            ].join(', ')) || null;
        }

        function isActiveCarouselSlide(slide) {
            if (!slide) return false;

            const classList = slide.classList;
            if (
                classList?.contains('is-active') ||
                classList?.contains('is-selected') ||
                classList?.contains('is-current') ||
                classList?.contains('is-initial-select') || // Flickity
                classList?.contains('swiper-slide-active') ||
                classList?.contains('splide__slide--active') ||
                classList?.contains('slick-active') ||      // Slick
                classList?.contains('slick-current') ||     // Slick
                classList?.contains('glide__slide--active') || // Glide
                classList?.contains('embla__slide--active')    // Embla (custom)
            ) {
                return true;
            }

            if (slide.getAttribute?.('aria-current') === 'true') return true;
            if (slide.getAttribute?.('aria-hidden') === 'false') return true;
            if (slide.getAttribute?.('data-active') === 'true') return true;
            if (slide.getAttribute?.('data-slick-index') !== null && classList?.contains('slick-active')) return true;

            return false;
        }

        function hasExplicitActiveSiblingSlide(slide) {
            const siblings = Array.from(slide?.parentElement?.children || []);
            return siblings.some((sibling) => sibling !== slide && isActiveCarouselSlide(sibling));
        }

        function isInsideInactiveCarouselSlide(element) {
            const slide = getClosestCarouselSlide(element);
            if (!slide) return false;

            const mediaContext = slide.closest?.(
                'media-gallery, .media-gallery, .main-image, carousel-slider, .product-gallery, .product-media-wrapper, ' +
                '.flickity-enabled, .slick-slider, .slick-list, .swiper-container, .swiper, .splide, .embla, .glide, ' +
                '[class*="carousel"], [class*="slider"], [class*="gallery"]'
            );
            if (!mediaContext) return false;

            if (isActiveCarouselSlide(slide)) return false;
            return hasExplicitActiveSiblingSlide(slide);
        }

        function isProductMediaStateMutationTarget(node) {
            if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
            if (node.hasAttribute?.('data-fitly-shadow-host')) return false;

            if (node.matches?.(
                '.slider__item, .product-media-wrapper, .product-media, media-gallery, .media-gallery, carousel-slider, .main-image, ' +
                '.flickity-slider, .slick-track, .slick-list, .swiper-wrapper, .splide__track, .embla__container, .glide__track'
            )) {
                return true;
            }

            return !!node.closest?.(
                'media-gallery, .media-gallery, carousel-slider, .main-image, .slider__item[data-media-id], .product-media-wrapper[data-media-id], ' +
                '.flickity-enabled, .slick-slider, .swiper-container, .swiper, .splide, .embla, .glide, ' +
                '[class*="carousel"], [class*="product-gallery"]'
            );
        }

        function addLiveImageCandidate(candidateMap, element, pointX, pointY, stackIndex, depth, pointIndex, preferredElement, anchorRect) {
            if (!element || isFitlyOwnedNode(element)) return;
            if (!isVisuallyAvailableElement(element)) return;

            const rect = element.getBoundingClientRect?.();
            if (!rect || pointX < rect.left || pointX > rect.right || pointY < rect.top || pointY > rect.bottom) {
                return;
            }

            const liveImageUrl = getImageUrl(element);
            if (!liveImageUrl) return;

            let score = 220 - (stackIndex * 24) - (depth * 14) - (pointIndex * 8);
            if (element.tagName === 'IMG') score += 26;
            if (element.tagName === 'PICTURE') score += 10;
            if (preferredElement && element === preferredElement) score += 30;
            if (preferredElement?.contains?.(element)) score += 16;
            if (element?.contains?.(preferredElement)) score += 20;

            if (anchorRect) {
                const overlapWidth = Math.max(0, Math.min(rect.right, anchorRect.right) - Math.max(rect.left, anchorRect.left));
                const overlapHeight = Math.max(0, Math.min(rect.bottom, anchorRect.bottom) - Math.max(rect.top, anchorRect.top));
                const overlapArea = overlapWidth * overlapHeight;
                const anchorArea = Math.max(1, anchorRect.width * anchorRect.height);
                score += Math.round((overlapArea / anchorArea) * 40);
            }

            const existing = candidateMap.get(element);
            if (!existing || score > existing.score) {
                candidateMap.set(element, {
                    element,
                    imageUrl: liveImageUrl,
                    score,
                });
            }
        }

        function collectLiveImageCandidatesFromNode(node, pointX, pointY, stackIndex, pointIndex, candidateMap, preferredElement, anchorRect) {
            let current = node;
            let depth = 0;

            while (current && current !== document.body && depth < 5) {
                addLiveImageCandidate(candidateMap, current, pointX, pointY, stackIndex, depth, pointIndex, preferredElement, anchorRect);

                if (current.tagName === 'PICTURE') {
                    addLiveImageCandidate(candidateMap, current.querySelector('img'), pointX, pointY, stackIndex, depth + 1, pointIndex, preferredElement, anchorRect);
                }

                if (typeof current.querySelector === 'function') {
                    addLiveImageCandidate(candidateMap, current.querySelector('img'), pointX, pointY, stackIndex, depth + 1, pointIndex, preferredElement, anchorRect);
                    addLiveImageCandidate(
                        candidateMap,
                        current.querySelector('[style*="background-image"], [style*="background:"]'),
                        pointX,
                        pointY,
                        stackIndex,
                        depth + 1,
                        pointIndex,
                        preferredElement,
                        anchorRect
                    );
                }

                current = current.parentElement;
                depth += 1;
            }
        }

        function findLiveImageCandidate(sourceElement, anchorElement, fallbackImageUrl) {
            const referenceElement = anchorElement || sourceElement;
            const anchorRect = referenceElement?.getBoundingClientRect?.();

            if (!anchorRect || anchorRect.width < 40 || anchorRect.height < 40) {
                return {
                    element: sourceElement,
                    imageUrl: fallbackImageUrl,
                };
            }

            const points = [
                [anchorRect.left + (anchorRect.width / 2), anchorRect.top + (anchorRect.height / 2)],
                [anchorRect.left + (anchorRect.width / 2), anchorRect.top + (anchorRect.height * 0.35)],
                [anchorRect.left + (anchorRect.width * 0.35), anchorRect.top + (anchorRect.height / 2)],
                [anchorRect.left + (anchorRect.width * 0.65), anchorRect.top + (anchorRect.height / 2)],
            ];

            const candidateMap = new Map();

            points.forEach(([pointX, pointY], pointIndex) => {
                if (pointX < 0 || pointY < 0 || pointX > window.innerWidth || pointY > window.innerHeight) {
                    return;
                }

                const stack = typeof document.elementsFromPoint === 'function'
                    ? document.elementsFromPoint(pointX, pointY)
                    : [document.elementFromPoint(pointX, pointY)];

                stack
                    .filter(Boolean)
                    .filter(node => !isFitlyOwnedNode(node))
                    .forEach((node, stackIndex) => {
                        collectLiveImageCandidatesFromNode(
                            node,
                            pointX,
                            pointY,
                            stackIndex,
                            pointIndex,
                            candidateMap,
                            sourceElement,
                            anchorRect
                        );
                    });
            });

            if (candidateMap.size === 0) {
                [sourceElement, anchorElement].filter(Boolean).forEach((element, index) => {
                    addLiveImageCandidate(
                        candidateMap,
                        element,
                        anchorRect.left + (anchorRect.width / 2),
                        anchorRect.top + (anchorRect.height / 2),
                        index,
                        0,
                        0,
                        sourceElement,
                        anchorRect
                    );
                });
            }

            const ranked = [...candidateMap.values()].sort((a, b) => b.score - a.score);
            return ranked[0] || {
                element: sourceElement,
                imageUrl: fallbackImageUrl,
            };
        }

        /**
         * Cascading fallback chain to resolve an image URL for try-on transfer.
         * Priority:
         *   1. Canvas draw  — browser already has pixel data, no CORS needed
         *   2. Blob URL     — blob: URLs are internal, always accessible
         *   3. SW proxy     — chrome.runtime to background SW → base64 (CORS bypass)
         *   4. Raw URL      — pass-through; edge case for known-broken images
         *
         * @param {string} imageUrl       - Resolved image URL from DOM
         * @param {Element} sourceElement - DOM element (for canvas draw attempt)
         * @param {string} sourcePageUrl - Referrer URL
         * @param {Element} anchorElement - Container element
         * @returns {Promise<{transferUrl: string, originalUrl: string}>}
         */
        // FIX: Wait for lazy-loaded image to finish loading before canvas draw.
        // onelife.vn, Shopee and similar sites use lazy loading — img.naturalWidth === 0
        // until the image scrolls into view. We wait up to 3s then retry canvas.
        async function waitForImageLoad(imgEl, timeoutMs = 3000) {
            if (!imgEl || imgEl.tagName !== 'IMG') return;
            if (imgEl.complete && imgEl.naturalWidth > 0) return; // already loaded
            return new Promise((resolve) => {
                const timer = setTimeout(resolve, timeoutMs);
                imgEl.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
                imgEl.addEventListener('error', () => { clearTimeout(timer); resolve(); }, { once: true });
                // Trigger load if src is set but browser hasn't started fetching
                if (!imgEl.src && (imgEl.dataset.src || imgEl.dataset.lazySrc)) {
                    imgEl.src = imgEl.dataset.src || imgEl.dataset.lazySrc;
                }
            });
        }

        async function resolveImageForTransfer(imageUrl, sourceElement, sourcePageUrl = window.location.href, anchorElement = sourceElement) {
            const liveCandidate = findLiveImageCandidate(sourceElement, anchorElement, imageUrl);
            const resolvedElement = liveCandidate?.element || sourceElement;
            const resolvedImageUrl = liveCandidate?.imageUrl || imageUrl;
            const originalUrl = resolvedImageUrl;

            if (!resolvedImageUrl) return { transferUrl: resolvedImageUrl, originalUrl };
            if (resolvedImageUrl.startsWith('data:')) return { transferUrl: resolvedImageUrl, originalUrl };

            // ── Step 1: Canvas draw ──────────────────────────────────────────
            if (resolvedElement?.tagName === 'IMG') {
                // FIX: If image hasn't loaded yet (lazy), wait up to 3s before canvas
                if (!resolvedElement.complete || !resolvedElement.naturalWidth) {
                    await waitForImageLoad(resolvedElement, 3000);
                }
                const fromCanvas = imageElementToDataUrl(resolvedElement);
                if (fromCanvas) return { transferUrl: fromCanvas, originalUrl };
            }

            // ── Step 2: Blob URL ─────────────────────────────────────────────
            if (resolvedImageUrl.startsWith('blob:')) {
                try {
                    const response = await fetch(resolvedImageUrl);
                    if (response.ok) {
                        const blob = await response.blob();
                        const dataUrl = await blobToDataUrl(blob);
                        return { transferUrl: dataUrl || resolvedImageUrl, originalUrl };
                    }
                } catch (_) { /* noop */ }
                return { transferUrl: resolvedImageUrl, originalUrl };
            }

            // ── Step 3: Background SW proxy (CORS bypass) ───────────────────
            if (resolvedImageUrl.startsWith('http')) {
                const swResult = await fetchViaServiceWorker(resolvedImageUrl, sourcePageUrl);
                if (swResult) return { transferUrl: swResult, originalUrl };
            }

            // ── Step 4: Raw URL as last resort ───────────────────────────────
            return { transferUrl: resolvedImageUrl, originalUrl };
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
                ctx.drawImage(imgEl, 0, 0, w, h);
                return canvas.toDataURL('image/jpeg', 0.9);
            } catch (_) {
                return null;
            }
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
            } catch (_) {
                return null;
            }
        }

        /**
         * Fetch an image URL through the background service worker.
         * The SW has extension host permissions — it bypasses CORS entirely.
         * Used for all HTTP/CDN images where canvas draw is unavailable.
         *
         * @param {string} imageUrl     - Image URL to fetch
         * @param {string} referrerUrl  - Referrer URL for origin attribution
         * @returns {Promise<string|null>} base64 data URL, or null on failure
         */
        async function fetchViaServiceWorker(imageUrl, referrerUrl) {
            try {
                const response = await chrome.runtime.sendMessage({
                    type: 'FETCH_IMAGE_FOR_CACHE',
                    imageUrl,
                    referrer: referrerUrl || window.location.href,
                });

                if (response?.success && response.base64) {
                    return response.base64;
                }

                // Fallback: if SW proxy failed, try direct fetch as last resort.
                // Will fail for CORS-blocked CDNs but gives a clear null.
                const direct = await fetchUrlToDataUrl(imageUrl, referrerUrl);
                return direct;
            } catch (err) {
                console.warn('[Fitly] SW proxy failed, falling back to direct fetch:', err?.message);
                const direct = await fetchUrlToDataUrl(imageUrl, referrerUrl);
                return direct;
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

        // ==========================================
        // IMAGE DETECTION & ATTACHMENT
        // ==========================================

        /**
         * FIX #6: Normalize image URL for Shopify CDN compatibility.
         * - Protocol-relative // → https://
         * - .heic → .jpg (Shopify CDN auto-converts)
         * - Request width=800 (high quality but not excessive)
         */
        function normalizeImageUrl(url) {
            if (!url) return url;
            // Fix protocol-relative URL
            if (url.startsWith('//')) {
                url = 'https:' + url;
            }
            // Shopify CDN: request jpg instead of heic
            if (url.includes('.heic')) {
                url = url.replace('.heic', '.jpg');
            }
            return url;
        }

        /**
         * FIX #4: Extract base URL for deduplication.
         * Strips query params (width=1456 vs width=138 are the same image).
         */
        function getBaseImageUrl(url) {
            if (!url) return '';
            return url.replace(/\?.*$/, '');
        }

        function extractLargestSrcFromSrcset(srcset) {
            if (!srcset) return '';
            const candidates = srcset.split(',')
                .map(part => part.trim().split(/\s+/))
                .filter(part => part[0]);
            if (candidates.length === 0) return '';

            let bestUrl = candidates[0][0];
            let bestScore = 0;
            for (const [url, descriptor] of candidates) {
                if (!url) continue;
                let score = 0;
                if (descriptor && descriptor.endsWith('w')) {
                    score = parseInt(descriptor, 10) || 0;
                } else if (descriptor && descriptor.endsWith('x')) {
                    score = Math.round((parseFloat(descriptor) || 0) * 1000);
                }
                if (score >= bestScore) {
                    bestScore = score;
                    bestUrl = url;
                }
            }
            return bestUrl;
        }

        function getElementImageArea(el) {
            if (!el) return 0;
            const rect = el.getBoundingClientRect?.();
            if (rect?.width && rect?.height) return rect.width * rect.height;
            if (el.tagName === 'IMG') {
                const naturalWidth = Number(el.naturalWidth || 0);
                const naturalHeight = Number(el.naturalHeight || 0);
                return naturalWidth * naturalHeight;
            }
            return 0;
        }

        function looksLikeNonProductAsset(url, el) {
            const combined = [
                url || '',
                el?.alt || '',
                el?.title || '',
                el?.getAttribute?.('aria-label') || '',
                el?.className || '',
                el?.id || '',
            ].join(' ').toLowerCase();

            return /\b(logo|voucher|promo|banner|badge|icon|sprite|avatar|ads?|advert|tracking|pixel|spacer|placeholder|loading|spinner)\b/i.test(combined);
        }

        function isShopeeProductPage() {
            const host = window.location.hostname || '';
            if (!/(^|\.)shopee\./i.test(host)) return false;
            return /\/product\/\d+\/\d+|\b-i\.\d+\.\d+/i.test(window.location.href || '');
        }

        /**
         * Shopee overlays voucher/logo/ad images on top of product pages. A right-click
         * can target that overlay instead of the garment. Prefer the largest product
         * image in the page's product-detail area, or visible largest image fallback.
         */
        function findShopeePrimaryProductImage(contextElement) {
            if (!isShopeeProductPage()) return null;

            const root = contextElement?.closest?.(PRODUCT_DETAIL_CONTEXT_SELECTOR) || document.body;
            const imgs = Array.from(root.querySelectorAll?.('img') || [])
                .filter(img => isVisuallyAvailableElement(img))
                .map(img => ({
                    element: img,
                    imageUrl: getImageUrl(img),
                    area: getElementImageArea(img),
                }))
                .filter(candidate => candidate.imageUrl && candidate.area >= 40000)
                .filter(candidate => !looksLikeNonProductAsset(candidate.imageUrl, candidate.element))
                .sort((a, b) => b.area - a.area);

            return imgs[0] || null;
        }

        /**
         * Lấy URL ảnh từ element (img src hoặc CSS background-image)
         * Ưu tiên data-src/data-lazy/data-original cho lazy-loaded images
         * FIX #6: All URLs normalized (protocol-relative, .heic format)
         */
        function getImageUrl(el) {
            if (el.tagName === 'IMG') {
                // FIX #10: Check srcset BEFORE currentSrc to prefer highest-resolution variant.
                // Browser's currentSrc may be a downscaled responsive variant; srcset contains
                // higher-resolution alternatives the browser chose not to use.

                // 1. Native srcset attribute (highest priority — contains the best available image)
                const nativeSrcset = el.getAttribute('srcset');
                if (nativeSrcset) {
                    const srcsetUrl = extractLargestSrcFromSrcset(nativeSrcset);
                    if (srcsetUrl && (srcsetUrl.startsWith('http') || srcsetUrl.startsWith('//')) && !isPlaceholderUrl(srcsetUrl)) {
                        return normalizeImageUrl(srcsetUrl);
                    }
                }

                // 2. Lazy srcset variants (data-srcset, data-lazy-srcset, etc.)
                const lazySrcset = el.dataset.srcset || el.dataset.srcSet
                    || el.dataset.lazySrcset || el.dataset.lazySrcSet
                    || el.getAttribute('data-srcset') || el.getAttribute('data-srcSet')
                    || el.getAttribute('data-lazy-srcset') || el.getAttribute('data-lazy-srcSet');
                if (lazySrcset) {
                    const srcsetUrl = extractLargestSrcFromSrcset(lazySrcset);
                    if (srcsetUrl && (srcsetUrl.startsWith('http') || srcsetUrl.startsWith('//')) && !isPlaceholderUrl(srcsetUrl)) {
                        return normalizeImageUrl(srcsetUrl);
                    }
                }

                // 3. Lazy data-src (platforms like ZARA, ASOS that use dataset attributes)
                const lazySrc = el.dataset.src || el.dataset.lazySrc
                    || el.dataset.lazy || el.dataset.original
                    || el.dataset.thumbSrc || '';
                if (lazySrc && (lazySrc.startsWith('http') || lazySrc.startsWith('//')) && !isPlaceholderUrl(lazySrc)) {
                    return normalizeImageUrl(lazySrc);
                }

                // 4. currentSrc — browser-resolved (may be downscaled WebP)
                const current = el.currentSrc || el.src || '';
                if (current && (current.startsWith('http') || current.startsWith('//')) && !isPlaceholderUrl(current)) {
                    return normalizeImageUrl(current);
                }

                // 5. Final fallback to el.src
                const src = el.src || '';
                if (src && (src.startsWith('http') || src.startsWith('//')) && !isPlaceholderUrl(src)) {
                    return normalizeImageUrl(src);
                }
            }
            // Background-image fallback (unchanged)
            const bg = window.getComputedStyle(el).backgroundImage;
            if (bg && bg !== 'none') {
                const match = bg.match(/url\(["']?([^"')]+)["']?\)/);
                if (match && (match[1].startsWith('http') || match[1].startsWith('//')) && !isPlaceholderUrl(match[1])) {
                    return normalizeImageUrl(match[1]);
                }
            }
            return null;
        }

        function isPlaceholderUrl(url) {
            return /\b(lazy|placeholder|loading|spinner|blank|pixel|spacer|transparent)\b/i.test(url);
        }

        /**
         * FIX #8: Check if element is inside a video context.
         * Prevents floating buttons from appearing on video elements,
         * video posters, video thumbnails, and video player containers.
         */
        function isInsideVideoContext(el) {
            // Direct: element is a <video>
            if (el.tagName === 'VIDEO') return true;

            // Poster image of a <video> element (img with same src as video poster)
            if (el.tagName === 'IMG') {
                const closestVideo = el.parentElement?.querySelector('video');
                if (closestVideo && closestVideo.poster && el.src === closestVideo.poster) {
                    return true;
                }
            }

            // Climb DOM: check if any ancestor is a video-related container
            let parent = el.parentElement;
            let depth = 0;
            while (parent && parent !== document.body && depth < 8) {
                // Direct video parent
                if (parent.tagName === 'VIDEO') return true;

                // Common video player selectors
                const cl = parent.className || '';
                const id = parent.id || '';
                const combined = (cl + ' ' + id).toLowerCase();

                if (
                    combined.includes('video') ||
                    combined.includes('player') ||
                    combined.includes('youtube') ||
                    combined.includes('vimeo') ||
                    combined.includes('wistia') ||
                    combined.includes('jwplayer') ||
                    combined.includes('plyr') ||
                    combined.includes('html5-video') ||
                    combined.includes('video-js') ||
                    combined.includes('mejs') ||
                    combined.includes('flowplayer')
                ) {
                    // Confirm: must also contain a <video> or <iframe> to avoid false positives
                    if (
                        parent.querySelector('video') ||
                        parent.querySelector('iframe[src*="youtube"]') ||
                        parent.querySelector('iframe[src*="vimeo"]') ||
                        parent.querySelector('iframe[src*="wistia"]')
                    ) {
                        return true;
                    }
                }

                // Data attributes indicating video
                if (
                    parent.hasAttribute('data-video-id') ||
                    parent.hasAttribute('data-video-url') ||
                    parent.hasAttribute('data-ytid') ||
                    parent.hasAttribute('data-vimeo-id')
                ) {
                    return true;
                }

                parent = parent.parentElement;
                depth++;
            }

            return false;
        }

        /**
         * FIX #9: Detect hover-swap stacked images pattern.
         * Many fashion sites stack 2 <img> elements (front/back) and swap on hover.
         * When hovering, the secondary image covers the primary's Fitly buttons.
         * Solution: detect this pattern and attach button to the CONTAINER instead.
         *
         * Pattern signature:
         * - Parent container with 2+ <img> children
         * - Images have similar rendered dimensions
         * - Images have DIFFERENT src URLs
         * - Parent has position: relative
         * - Images are stacked (position: absolute, or both occupy same space)
         *
         * @param {HTMLElement} img - The image element to check
         * @returns {HTMLElement|null} The container element, or null if not hover-swap
         */
        function detectHoverSwapContainer(img) {
            const parent = img.parentElement;
            if (!parent) return null;

            // Get all direct img children (avoid :scope for max compatibility)
            const siblingImgs = Array.from(parent.children).filter(c => c.tagName === 'IMG');
            if (siblingImgs.length < 2) return null;

            // Check: images must have different URLs and similar dimensions
            const imgRect = img.getBoundingClientRect();
            let hasStackedSibling = false;

            for (const sibling of siblingImgs) {
                if (sibling === img) continue;

                const sibRect = sibling.getBoundingClientRect();
                // Same approximate position and size → stacked
                const sameArea = (
                    Math.abs(sibRect.width - imgRect.width) < 40 &&
                    Math.abs(sibRect.height - imgRect.height) < 40 &&
                    Math.abs(sibRect.left - imgRect.left) < 40 &&
                    Math.abs(sibRect.top - imgRect.top) < 40
                );

                if (sameArea) {
                    const sibUrl = getImageUrl(sibling);
                    const imgUrl = getImageUrl(img);
                    // Different URLs = hover swap (not duplicate)
                    if (sibUrl && imgUrl && sibUrl !== imgUrl) {
                        hasStackedSibling = true;
                        break;
                    }
                }
            }

            if (!hasStackedSibling) return null;

            // Confirmed hover-swap pattern: mark all sibling imgs to prevent
            // individual processing, return container
            for (const sibling of siblingImgs) {
                sibling.dataset.fitlyAttached = '1';
            }

            return parent;
        }

        let pendingProductMediaReinject = false;

        function hasActiveHoverControls() {
            return !!document.querySelector('[data-fitly-shadow-host][data-fitly-interactive="1"]');
        }

        function markHoverControlsActive(host, isActive) {
            if (!host) return;
            if (isActive) {
                host.dataset.fitlyInteractive = '1';
            } else {
                delete host.dataset.fitlyInteractive;
                flushPendingProductMediaReinject();
            }
        }

        function requestProductMediaReinject() {
            if (hasActiveHoverControls()) {
                pendingProductMediaReinject = true;
                return;
            }
            pendingProductMediaReinject = false;
            reinjectButtons();
        }

        function flushPendingProductMediaReinject() {
            if (!pendingProductMediaReinject || hasActiveHoverControls()) return;
            pendingProductMediaReinject = false;
            reinjectButtons();
        }

        function attachHoverButton(el) {
            if (el.dataset.fitlyAttached) return;
            el.dataset.fitlyAttached = '1';

            const imgSrc = (el.currentSrc || el.src || el.dataset.src || '').slice(-60);

            if (!isVisuallyAvailableElement(el)) {
                delete el.dataset.fitlyAttached;
                return;
            }

            if (isInsideInactiveCarouselSlide(el)) {
                delete el.dataset.fitlyAttached;
                return;
            }

            // FIX #8: Skip images inside video contexts (video players, posters, thumbnails)
            if (isInsideVideoContext(el)) {
                return;
            }

            // L3 Filter: kiểm tra ảnh có phải quần áo không
            if (typeof window.__fitlyIsLikelyClothingImage === 'function') {
                if (!window.__fitlyIsLikelyClothingImage(el)) {

                    return;
                }
            }

            const imageUrl = getImageUrl(el);
            if (!imageUrl) {

                return;
            }

            const rect = el.getBoundingClientRect();

            // FIX #4: Skip thumbnails — rendered width/height < 200px
            if (rect.width < 200 || rect.height < 200) {

                if (el.tagName === 'IMG' && !el.complete && (rect.width === 0 || rect.height === 0)) {
                    el.addEventListener('load', () => {
                        delete el.dataset.fitlyAttached;
                        attachHoverButton(el);
                    }, { once: true });
                }
                return;
            }

            // FIX #4: Skip images in hidden modals/lightboxes
            if (hasBlockingHiddenAncestor(el) || isInsideBlockedOverlaySurface(el)) {
                return;
            }

            // FIX #4: Deduplicate by base URL (same image at different sizes)
            // FIX #9: For hover-swap containers, use a container key instead of individual URLs
            // FIX #6 (BUG-LOW): Use hoverSwapContainer as dedup key when present (not hardcoded document.body).
            //   WeakMap values are GC'd automatically when the container is removed from the DOM,
            //   preventing unbounded memory growth on long SPA sessions.
            const hoverSwapContainer = detectHoverSwapContainer(el);
            const dedupKey = hoverSwapContainer || document.body;
            if (hoverSwapContainer) {
                const containerKey = '__hoverswap__' + (hoverSwapContainer.className || '') + '_' + hoverSwapContainer.childElementCount;
                if (markUrlProcessed(dedupKey, containerKey)) return;
            } else {
                const baseUrl = getBaseImageUrl(imageUrl);
                if (markUrlProcessed(dedupKey, baseUrl)) return;
            }

            // FIX #4: Shopify-specific — skip if URL width param < 300 (thumbnail)
            const widthMatch = imageUrl.match(/width=(\d+)/);
            if (widthMatch && parseInt(widthMatch[1]) < 300) {
                return;
            }

            // STEP 1: Find best anchor element for button placement
            // FIX #2: Smarter container finding — climb DOM to escape overflow:hidden
            // FIX #9: Use hover-swap container as anchor if detected
            let anchor = el;

            if (hoverSwapContainer) {
                // Hover-swap pattern detected: anchor to the container
                anchor = hoverSwapContainer;
                if (anchor.dataset.fitlyAttached && anchor.querySelector('[data-fitly-shadow-host]')) return;
                anchor.dataset.fitlyAttached = '1';
            } else {
                const parent = el.parentElement;
                if (parent) {
                    if (parent.tagName === 'A' || parent.tagName === 'PICTURE' || parent.tagName === 'FIGURE') {
                        anchor = parent;
                        if (anchor.dataset.fitlyAttached) return;
                        anchor.dataset.fitlyAttached = '1';
                    } else {
                        // FIX #2: Find safe container by climbing DOM tree
                        let safeContainer = findSafeContainer(el);
                        if (safeContainer && safeContainer !== el) {
                            anchor = safeContainer;
                            if (anchor.dataset.fitlyAttached) return;
                            anchor.dataset.fitlyAttached = '1';
                        }
                    }
                }
            }

            // STEP 2: Ensure anchor has position for absolute children
            const pos = window.getComputedStyle(anchor).position;
            if (pos === 'static') {
                anchor.style.position = 'relative';
            }

            // STEP 3: Fix overflow:hidden on anchor + ancestors (up to 5 levels)
            // Shadow DOM host has position:absolute inside anchor, needs to be visible
            try {
                const anchorOv = window.getComputedStyle(anchor).overflow;
                if (anchorOv === 'hidden' || anchorOv === 'clip') {
                    anchor.style.overflow = 'visible';
                }
            } catch (e) { /* skip */ }

            // FIX: REMOVED the ancestor overflow: visible loop.
            // Forcing overflow: visible on ancestors breaks grid/scroller layouts on sites like Facebook.
            // If a button is clipped, it's better than breaking the entire page layout.

            const isCompact = rect.width < COMPACT_THRESHOLD;

            if (isCompact) {
                // COMPACT MODE — Shadow DOM with single icon trigger + dropdown
                const { host, trigger, wrapper, keepCompactMenuAlive, closeDropdown } = createCompactButtonShadow(imageUrl, window.location.href, el, anchor);
                anchor.appendChild(host);

                let hideTriggerTimer = null;
                // Flag-based hover tracking — :hover on shadow DOM elements is unreliable
                let isHoveringAnchor = false;
                let isHoveringHost = false;

                function isAnyHovered() {
                    return isHoveringAnchor || isHoveringHost;
                }

                function clearHideTriggerTimer() {
                    if (hideTriggerTimer) {
                        clearTimeout(hideTriggerTimer);
                        hideTriggerTimer = null;
                    }
                }

                function showTrigger() {
                    clearHideTriggerTimer();
                    keepCompactMenuAlive();
                    trigger.classList.add('visible');
                    markHoverControlsActive(host, true);
                }

                function scheduleHideTrigger() {
                    clearHideTriggerTimer();
                    hideTriggerTimer = window.setTimeout(() => {
                        if (isAnyHovered()) {
                            hideTriggerTimer = null;
                            return;
                        }
                        closeDropdown();
                        trigger.classList.remove('visible');
                        wrapper.classList.remove('interactive');
                        markHoverControlsActive(host, false);
                        hideTriggerTimer = null;
                    }, COMPACT_TRIGGER_HIDE_DELAY_MS);
                }

                anchor.addEventListener('mouseenter', () => {
                    isHoveringAnchor = true;
                    showTrigger();
                });
                anchor.addEventListener('mouseleave', () => {
                    isHoveringAnchor = false;
                    scheduleHideTrigger();
                });
                // Host bridges the gap: when mouse enters host area, cancel hide
                host.addEventListener('mouseenter', () => {
                    isHoveringHost = true;
                    showTrigger();
                });
                host.addEventListener('mouseleave', () => {
                    isHoveringHost = false;
                    scheduleHideTrigger();
                });
                wrapper.addEventListener('mouseleave', scheduleHideTrigger);
            } else {
                // FULL MODE — Shadow DOM with 2 buttons
                const { host, container } = createFullButtonShadow(imageUrl, window.location.href, el, anchor);
                anchor.appendChild(host);

                let hideContainerTimer = null;
                // Flag-based hover tracking — :hover on shadow DOM elements is unreliable
                let isHoveringAnchor = false;
                let isHoveringHost = false;

                function isAnyHovered() {
                    return isHoveringAnchor || isHoveringHost;
                }

                function clearHideContainerTimer() {
                    if (hideContainerTimer) {
                        clearTimeout(hideContainerTimer);
                        hideContainerTimer = null;
                    }
                }

                function showContainer() {
                    clearHideContainerTimer();
                    container.classList.add('visible');
                    markHoverControlsActive(host, true);
                    // Enable pointer events on host when buttons are visible
                    // so mouse can reach shadow buttons through host
                    host.style.pointerEvents = 'auto';
                }

                function scheduleHideContainer() {
                    clearHideContainerTimer();
                    hideContainerTimer = window.setTimeout(() => {
                        if (isAnyHovered()) {
                            hideContainerTimer = null;
                            return;
                        }
                        container.classList.remove('visible');
                        // Restore pointer-events:none when buttons hidden
                        // so host doesn't interfere with page interactions
                        host.style.pointerEvents = 'none';
                        markHoverControlsActive(host, false);
                        hideContainerTimer = null;
                    }, FULL_HOVER_HIDE_DELAY_MS);
                }

                anchor.addEventListener('mouseenter', () => {
                    isHoveringAnchor = true;
                    showContainer();
                });
                anchor.addEventListener('mouseleave', () => {
                    isHoveringAnchor = false;
                    scheduleHideContainer();
                });
                // Host bridges the anchor↔shadow gap:
                // When mouse leaves anchor but enters host (on way to buttons),
                // cancel the hide timer and keep buttons visible.
                host.addEventListener('mouseenter', () => {
                    isHoveringHost = true;
                    showContainer();
                });
                host.addEventListener('mouseleave', () => {
                    isHoveringHost = false;
                    scheduleHideContainer();
                });
                container.addEventListener('mouseenter', () => {
                    isHoveringHost = true;
                    showContainer();
                });
                container.addEventListener('mouseleave', () => {
                    isHoveringHost = false;
                    scheduleHideContainer();
                });
                container.addEventListener('focusin', showContainer);
                container.addEventListener('focusout', scheduleHideContainer);
            }
        }

        /**
         * FIX #2: Find a safe container that doesn't have overflow:hidden.
         * Climbs DOM tree from the image, looking for a container where
         * absolutely-positioned children won't be clipped.
         */
        function findSafeContainer(img) {
            // Skip for social media domains where layout is extremely fragile
            const isSocialMedia = /facebook\.com|instagram\.com|pinterest\.com/.test(window.location.hostname);

            let container = img.parentElement;
            if (!container) return document.body;

            // On social media, NEVER modify the parent's style. Just use it as is.
            if (isSocialMedia) return container;

            const maxDepth = 3;
            let current = container;
            for (let i = 0; i < maxDepth; i++) {
                if (!current || current === document.body) break;
                try {
                    const style = window.getComputedStyle(current);
                    const pos = style.position;
                    const isStatic = pos === 'static';

                    if (!isStatic) return current;

                    // Simple heuristic: if it's a small container, it's probably safe to make it relative
                    const rect = current.getBoundingClientRect();
                    if (rect.width > 0 && rect.width < 1000) {
                        current.style.position = 'relative';
                        return current;
                    }
                } catch (e) {
                    // Style calculation failed, skip this element
                }
                current = current.parentElement;
            }

            return container;
        }

        // ==========================================
        // SCAN & OBSERVE
        // ==========================================

        function scanImages(root = document) {
            const allImgs = root.querySelectorAll('img');

            allImgs.forEach(img => {
                if (!img.dataset.fitlyAttached) {
                    attachHoverButton(img);
                }
            });

            // Also scan for background-image elements
            const bgCandidates = root.querySelectorAll('[style*="background-image"], [style*="background:"]');

            bgCandidates.forEach(el => {
                if (!el.dataset.fitlyAttached) {
                    attachHoverButton(el);
                }
            });

            // Strategy: also check images found by orchestrator (if available)
            if (typeof window.__fitlyDetectProductImages === 'function') {
                const orchestratorImages = window.__fitlyDetectProductImages();

                for (const img of orchestratorImages) {
                    if (!img.dataset.fitlyAttached) {
                        attachHoverButton(img);
                    }
                }
            }
        }

        // FIX #5: Detect if this is a product detail page (single product, multiple images)
        // vs a listing page (multiple products, each with one image)
        const isProductDetailPage = window.__fitlyIsProductPage === true;

        /**
         * FIX #5 + #7: Reinject buttons — clear all existing buttons and re-scan.
         * Called when variant changes or slide changes on product detail pages.
         */
        function reinjectButtons() {
            // FIX #7: Clear scoped dedup so buttons can be re-attached with fresh images (variant change)
            containerProcessedUrls.delete(document.body);
            document.querySelectorAll('[data-fitly-shadow-host]').forEach(el => el.remove());
            document.querySelectorAll('[data-fitly-attached]').forEach(el => {
                delete el.dataset.fitlyAttached;
            });
            scanImages();
        }

        // Initial scan
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => scanImages());
        } else {
            setTimeout(() => scanImages(), 500);
        }

        // Delayed re-scans for lazy-loaded images and SPA content
        setTimeout(() => scanImages(), 2000);
        setTimeout(() => scanImages(), 5000);

        // MutationObserver — watch DOM changes
        let scanTimeout = null;
        const observer = new MutationObserver((mutations) => {
            if (scanTimeout) clearTimeout(scanTimeout);
            scanTimeout = setTimeout(() => {
                let shouldReinjectProductMedia = false;

                for (const mutation of mutations) {
                    // Handle attribute changes (src updated on existing images)
                    if (mutation.type === 'attributes') {
                        if (mutation.target.tagName === 'IMG') {
                            const img = mutation.target;
                            if (mutation.attributeName === 'src' || mutation.attributeName === 'srcset'
                                || mutation.attributeName === 'data-src' || mutation.attributeName === 'data-srcset') {
                                delete img.dataset.fitlyAttached;
                                attachHoverButton(img);
                            }
                        }

                        if (
                            isProductDetailPage &&
                            (mutation.attributeName === 'class' ||
                                mutation.attributeName === 'aria-hidden' ||
                                mutation.attributeName === 'hidden') &&
                            isProductMediaStateMutationTarget(mutation.target)
                        ) {
                            shouldReinjectProductMedia = true;
                        }
                        continue;
                    }

                    for (const node of mutation.addedNodes) {
                        if (node.nodeType !== Node.ELEMENT_NODE) continue;

                        // Skip our own shadow hosts
                        if (node.hasAttribute?.('data-fitly-shadow-host')) continue;

                        if (isProductDetailPage && isProductMediaStateMutationTarget(node)) {
                            shouldReinjectProductMedia = true;
                        }

                        if (node.tagName === 'IMG') {
                            attachHoverButton(node);
                            if (!node.complete) {
                                node.addEventListener('load', () => {
                                    delete node.dataset.fitlyAttached;
                                    attachHoverButton(node);
                                }, { once: true });
                            }
                        }
                        node.querySelectorAll?.('img').forEach(img => {
                            attachHoverButton(img);
                            if (!img.complete) {
                                img.addEventListener('load', () => {
                                    delete img.dataset.fitlyAttached;
                                    attachHoverButton(img);
                                }, { once: true });
                            }
                        });
                    }
                }

                if (shouldReinjectProductMedia) {
                    requestProductMediaReinject();
                }
            }, 300);
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src', 'srcset', 'data-src', 'data-srcset', 'class', 'aria-hidden', 'hidden'],
        });

        // ==========================================
        // FIX #7: VARIANT CHANGE LISTENER
        // ==========================================

        if (isProductDetailPage) {
            let currentVariant = new URLSearchParams(location.search).get('variant');

            // Method 1: Watch URL variant param changes (SPA navigation)
            const checkVariantChange = () => {
                const params = new URLSearchParams(location.search);
                const variant = params.get('variant');
                if (variant !== currentVariant) {
                    currentVariant = variant;
                    // Delay to let DOM update with new images
                    setTimeout(() => requestProductMediaReinject(), 400);
                }
            };

            // Method 2: Watch swatch buttons and variant selectors
            document.querySelectorAll(
                'input[name="Color"], .swatch-input, ' +
                '[data-option-index], variant-selects select, ' +
                'variant-radios input[type="radio"]'
            ).forEach(el => {
                el.addEventListener('change', () => {
                    setTimeout(() => requestProductMediaReinject(), 500);
                });
            });

            // Method 3: Listen for popstate (back/forward with variant)
            window.addEventListener('popstate', () => {
                setTimeout(() => {
                    checkVariantChange();
                }, 300);
            });

            // Method 4: Poll for URL changes (catches custom routers)
            setInterval(checkVariantChange, 2000);
        }

        // ==========================================
        // CONTEXT MENU DETECTOR
        // ==========================================

        document.addEventListener('contextmenu', (event) => {
            const imageInfo = detectImageFromContextMenu(event.target);

            if (imageInfo) {
                try {
                    chrome.runtime.sendMessage({
                        type: 'STORE_CONTEXT_MENU_IMAGE',
                        data: imageInfo
                    }).catch(err => {
                        console.warn('[Fitly] Failed to send context menu image:', err);
                    });
                } catch (err) {
                    console.warn('[Fitly] Error sending message:', err);
                }
            }
        }, true);

        function normalizeContextMenuText(value) {
            if (typeof value !== 'string') return '';
            return value.replace(/\s+/g, ' ').trim();
        }

        function getContextMenuAnchorElement(element) {
            if (!element || element.nodeType !== Node.ELEMENT_NODE) return null;
            if (element.tagName === 'A' && element.href) return element;
            return element.closest?.('a[href]') || element.querySelector?.('a[href]') || null;
        }

        function buildContextMenuImageInfo(sourceElement, anchorElement, fallback = {}) {
            if (!sourceElement) return null;

            const shopeePrimary = findShopeePrimaryProductImage(sourceElement);
            if (shopeePrimary?.element && shopeePrimary.element !== sourceElement) {
                sourceElement = shopeePrimary.element;
                anchorElement = getContextMenuAnchorElement(sourceElement)
                    || sourceElement.closest?.(PRODUCT_DETAIL_CONTEXT_SELECTOR)
                    || anchorElement;
            }

            const resolvedImageUrl = shopeePrimary?.imageUrl
                || getImageUrl(sourceElement)
                || sourceElement.currentSrc
                || sourceElement.src
                || '';
            if (!resolvedImageUrl) return null;

            const meta = typeof window.__fitlyExtractProductMetadata === 'function'
                ? window.__fitlyExtractProductMetadata(sourceElement, anchorElement || sourceElement)
                : {};

            return {
                url: resolvedImageUrl,
                altText: normalizeContextMenuText(
                    meta?.altText
                    || fallback.altText
                    || sourceElement.alt
                    || sourceElement.getAttribute?.('aria-label')
                    || sourceElement.getAttribute?.('title')
                    || ''
                ),
                nearbyText: normalizeContextMenuText(
                    meta?.nearbyText
                    || fallback.nearbyText
                    || getNearbyText(sourceElement)
                ),
                productTitle: normalizeContextMenuText(meta?.productTitle || ''),
                productUrl: normalizeContextMenuText(extractProductUrl(anchorElement || sourceElement) || ''),
            };
        }

        function detectImageFromContextMenu(element) {
            if (!element) return null;

            const shopeePrimary = findShopeePrimaryProductImage(element);
            if (shopeePrimary?.element) {
                return buildContextMenuImageInfo(
                    shopeePrimary.element,
                    getContextMenuAnchorElement(shopeePrimary.element)
                    || shopeePrimary.element.closest?.(PRODUCT_DETAIL_CONTEXT_SELECTOR),
                    {
                        altText: shopeePrimary.element.alt || '',
                        nearbyText: getNearbyText(shopeePrimary.element)
                    }
                );
            }

            // Walk up: find <img>, <picture>, or background image on ancestors
            let parentNode = element;
            let level = 0;
            while (parentNode && level < 6) {
                if (parentNode.tagName === 'IMG' && (parentNode.currentSrc || parentNode.src)) {
                    return buildContextMenuImageInfo(
                        parentNode,
                        getContextMenuAnchorElement(parentNode),
                        {
                            altText: parentNode.alt || '',
                            nearbyText: getNearbyText(parentNode)
                        }
                    );
                }
                if (parentNode.tagName === 'PICTURE') {
                    const picImg = parentNode.querySelector('img');
                    if (picImg && (picImg.currentSrc || picImg.src)) {
                        return buildContextMenuImageInfo(
                            picImg,
                            getContextMenuAnchorElement(picImg) || getContextMenuAnchorElement(parentNode),
                            {
                                altText: picImg.alt || '',
                                nearbyText: getNearbyText(picImg)
                            }
                        );
                    }
                }
                const parentBg = getImageUrl(parentNode);
                if (parentBg) {
                    return buildContextMenuImageInfo(
                        parentNode,
                        getContextMenuAnchorElement(parentNode),
                        {
                            altText: parentNode.getAttribute('aria-label') || parentNode.getAttribute('title') || '',
                            nearbyText: getNearbyText(parentNode)
                        }
                    );
                }
                parentNode = parentNode.parentElement;
                level++;
            }

            // Fallback: Child has <img>
            const childImg = element.querySelector('img');
            if (childImg && childImg.src) {
                return buildContextMenuImageInfo(
                    childImg,
                    getContextMenuAnchorElement(childImg) || getContextMenuAnchorElement(element),
                    {
                        altText: childImg.alt || '',
                        nearbyText: getNearbyText(childImg)
                    }
                );
            }

            // Fallback: <picture> element
            if (element.tagName === 'PICTURE') {
                const img = element.querySelector('img');
                if (img && img.src) {
                    return buildContextMenuImageInfo(
                        img,
                        getContextMenuAnchorElement(img) || getContextMenuAnchorElement(element),
                        {
                            altText: img.alt || '',
                            nearbyText: getNearbyText(img)
                        }
                    );
                }
            }

            return null;
        }

        function getNearbyText(element) {
            try {
                let text = element.textContent || '';
                if (element.parentElement) {
                    text += ' ' + element.parentElement.textContent;
                }
                if (element.previousElementSibling) {
                    text += ' ' + element.previousElementSibling.textContent;
                }
                if (element.nextElementSibling) {
                    text += ' ' + element.nextElementSibling.textContent;
                }
                text = text.replace(/\s+/g, ' ').trim();
                return text.slice(0, 200);
            } catch (e) {
                return '';
            }
        }
    }

})();
