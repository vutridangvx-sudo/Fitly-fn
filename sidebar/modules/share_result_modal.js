/**
 * File: share_result_modal.js
 * Purpose: Custom social share modal — thay thế navigator.share (native OS)
 * Layer: UI (Presentation)
 * Domain: Share → [social share flow]
 *
 * Data Contract:
 * - Input:  imageUrl (string), title (string)
 * - Output: Opens modal with social share buttons
 *
 * Flow: openShareModal(imageUrl, title) → render overlay → user picks social
 * Refusal rule: imageUrl falsy → showToast error, không mở modal
 */

(function () {
    'use strict';

    // ============================================================================
    // STYLES — inject một lần duy nhất
    // ============================================================================
    const MODAL_STYLES = `
    .share-result-modal-overlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(4px);
        display: flex;
        align-items: flex-end;
        justify-content: center;
        opacity: 0;
        transition: opacity 0.2s ease;
        pointer-events: none;
    }
    .share-result-modal-overlay.open {
        opacity: 1;
        pointer-events: auto;
    }

    .share-result-modal {
        background: var(--color-surface, #ffffff);
        border-radius: 20px 20px 0 0;
        width: 100%;
        max-width: 420px;
        padding: 20px 20px 28px;
        transform: translateY(100%);
        transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
        box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.12);
    }
    .share-result-modal-overlay.open .share-result-modal {
        transform: translateY(0);
    }

    /* Header */
    .srm-header {
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        margin-bottom: 16px;
    }
    .srm-header-title {
        font-family: var(--font-family-body, 'Manrope', sans-serif);
        font-size: 16px;
        font-weight: 700;
        color: var(--color-foreground, #4a4a4a);
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .srm-close-btn {
        position: absolute;
        right: 0;
        top: 50%;
        transform: translateY(-50%);
        width: 32px;
        height: 32px;
        border: none;
        background: var(--color-background-secondary, #f5f0eb);
        border-radius: 50%;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-foreground-secondary, #8d8d8d);
        transition: background 0.15s;
    }
    .srm-close-btn:hover {
        background: var(--color-border-dark, #e7e5e4);
    }

    /* Preview card */
    .srm-preview {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px;
        background: var(--color-background-secondary, #f5f0eb);
        border-radius: 14px;
        margin-bottom: 16px;
    }
    .srm-preview-img {
        width: 56px;
        height: 70px;
        border-radius: 10px;
        object-fit: cover;
        background: var(--color-border, #f5f5f4);
        flex-shrink: 0;
    }
    .srm-preview-info {
        flex: 1;
        min-width: 0;
    }
    .srm-preview-title {
        font-weight: 600;
        font-size: 14px;
        color: var(--color-foreground, #4a4a4a);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .srm-preview-subtitle {
        font-size: 12px;
        color: var(--color-foreground-secondary, #8d8d8d);
        margin-top: 2px;
    }

    /* Social buttons */
    .srm-social-label {
        font-size: 13px;
        color: var(--color-foreground-secondary, #8d8d8d);
        margin-bottom: 10px;
        font-weight: 500;
    }
    .srm-social-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 8px;
        margin-bottom: 16px;
    }
    .srm-social-btn {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 12px 4px;
        border-radius: 14px;
        border: none;
        cursor: pointer;
        transition: all 0.15s ease;
        color: white;
        font-size: 10px;
        font-weight: 600;
        font-family: var(--font-family-body, 'Manrope', sans-serif);
    }
    .srm-social-btn:hover {
        opacity: 0.88;
        transform: translateY(-1px);
    }
    .srm-social-btn:active {
        transform: scale(0.95);
    }
    .srm-social-btn svg,
    .srm-social-btn .srm-social-icon {
        width: 22px;
        height: 22px;
    }
    .srm-social-btn.facebook { background: #1877F2; }
    .srm-social-btn.twitter { background: #1DA1F2; }
    .srm-social-btn.messenger { background: linear-gradient(135deg, #00C6FF, #0078FF); }
    .srm-social-btn.zalo { background: #0068FF; }
    .srm-social-btn.email {
        background: var(--color-background-secondary, #f5f0eb);
        color: var(--color-foreground, #4a4a4a);
    }

    /* Copy link */
    .srm-copy-label {
        font-size: 13px;
        color: var(--color-foreground-secondary, #8d8d8d);
        margin-bottom: 8px;
        font-weight: 500;
    }
    .srm-copy-row {
        display: flex;
        gap: 8px;
        margin-bottom: 16px;
    }
    .srm-copy-input {
        flex: 1;
        padding: 10px 12px;
        font-size: 12px;
        border: 1px solid var(--color-border-dark, #e7e5e4);
        border-radius: 10px;
        background: var(--color-background-secondary, #f5f0eb);
        color: var(--color-foreground, #4a4a4a);
        font-family: var(--font-family-body, 'Manrope', sans-serif);
        outline: none;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .srm-copy-btn {
        width: 40px;
        height: 40px;
        flex-shrink: 0;
        border: 1px solid var(--color-border-dark, #e7e5e4);
        border-radius: 10px;
        background: var(--color-surface, #ffffff);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-foreground-secondary, #8d8d8d);
        transition: all 0.15s;
    }
    .srm-copy-btn:hover {
        border-color: var(--color-primary, #bcaaa4);
        color: var(--color-primary-dark, #8d6e63);
    }
    .srm-copy-btn.copied {
        background: var(--color-primary-dark, #8d6e63);
        border-color: var(--color-primary-dark, #8d6e63);
        color: white;
    }

    /* Bottom actions */
    .srm-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
    }
    .srm-action-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 12px 16px;
        border-radius: 12px;
        font-family: var(--font-family-body, 'Manrope', sans-serif);
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
        border: 1px solid var(--color-border-dark, #e7e5e4);
        background: var(--color-surface, #ffffff);
        color: var(--color-foreground, #4a4a4a);
    }
    .srm-action-btn:hover {
        border-color: var(--color-primary, #bcaaa4);
        background: var(--color-background-secondary, #f5f0eb);
    }
    .srm-action-btn.primary {
        background: var(--color-primary-dark, #8d6e63);
        color: white;
        border-color: transparent;
    }
    .srm-action-btn.primary:hover {
        background: #795548;
    }
    .srm-action-btn .material-symbols-outlined {
        font-size: 18px;
    }
    `;

    let stylesInjected = false;
    function injectStyles() {
        if (stylesInjected) return;
        const style = document.createElement('style');
        style.textContent = MODAL_STYLES;
        document.head.appendChild(style);
        stylesInjected = true;
    }

    // ============================================================================
    // SVG ICONS for social buttons (inline — no external deps)
    // ============================================================================
    const ICONS = {
        facebook: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>`,
        twitter: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z"/></svg>`,
        messenger: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.654V24l4.088-2.242c1.092.301 2.246.464 3.443.464 6.627 0 12-4.975 12-11.111S18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26L10.732 8.2l3.131 3.26 5.886-3.26-6.558 6.763z"/></svg>`,
        zalo: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.49 10.272v-.45h1.347v6.322h-.77l-.144-.527a3.385 3.385 0 01-2.508 1.084c-1.927 0-3.203-1.554-3.203-3.455 0-1.9 1.276-3.454 3.203-3.454a3.34 3.34 0 012.075.48zm-2.18 5.266a2.275 2.275 0 002.3-2.316 2.275 2.275 0 00-2.3-2.315 2.275 2.275 0 00-2.3 2.315 2.275 2.275 0 002.3 2.316zM16.063 7h1.382v9.144h-1.382V7zM4.222 14.928c0 .527.45.834 1.048.834.869 0 1.584-.558 1.584-1.358v-.45l-1.19.074c-.95.06-1.442.403-1.442.9zm3.982.478a2.03 2.03 0 01-2.028 1.236c-1.265 0-2.355-.673-2.355-1.851 0-1.354 1.266-1.762 2.724-1.856l1.256-.074v-.252c0-.713-.45-1.109-1.236-1.109a1.3 1.3 0 00-1.37.923l-1.238-.37c.295-1.043 1.265-1.694 2.632-1.694 1.502 0 2.548.75 2.548 2.213v3.834H8.512l-.308-.478zM18.834 13.39c0-2.467 1.74-3.926 3.755-3.926 2.072 0 3.755 1.459 3.755 3.925 0 2.467-1.683 3.926-3.755 3.926-2.015 0-3.755-1.459-3.755-3.926zm6.169 0c0-1.655-1.01-2.743-2.414-2.743-1.345 0-2.413 1.088-2.413 2.742s1.068 2.743 2.413 2.743c1.404 0 2.414-1.088 2.414-2.743zM12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0z"/></svg>`,
        mail: `<span class="material-symbols-outlined srm-social-icon" style="font-size:22px;">mail</span>`,
        share: `<span class="material-symbols-outlined" style="font-size:20px;">share</span>`,
        close: `<span class="material-symbols-outlined" style="font-size:18px;">close</span>`,
        copy: `<span class="material-symbols-outlined" style="font-size:18px;">content_copy</span>`,
        check: `<span class="material-symbols-outlined" style="font-size:18px;">check</span>`,
    };

    // ============================================================================
    // MODAL LOGIC
    // ============================================================================
    let overlayEl = null;

    /**
     * openShareModal — Hiển thị custom social share modal
     * @param {string} imageUrl - URL ảnh kết quả try-on
     * @param {string} [title] - Tiêu đề hiển thị (default: 'Outfit Transfer Result')
     */
    function openShareModal(imageUrl, title) {
        if (!imageUrl) {
            if (window.showToast) showToast(window.t?.('no_image_to_share') || 'Không có ảnh để chia sẻ', 'error');
            return;
        }

        injectStyles();

        // Remove existing modal if any
        if (overlayEl) {
            overlayEl.remove();
            overlayEl = null;
        }

        const displayTitle = title || 'Outfit Transfer Result';
        const shareUrl = imageUrl;
        const encodedUrl = encodeURIComponent(shareUrl);
        const shareText = typeof t === "function" ? t("share_outfit_text", {default: `Xem outfit "${displayTitle}" của tôi! 👗✨`}).replace("{title}", displayTitle) : `Xem outfit "${displayTitle}" của tôi! 👗✨`;
        const encodedText = encodeURIComponent(shareText);
        const encodedTitle = encodeURIComponent(displayTitle);

        // Build modal HTML
        overlayEl = document.createElement('div');
        overlayEl.className = 'share-result-modal-overlay';
        overlayEl.innerHTML = `
            <div class="share-result-modal">
                <!-- Header -->
                <div class="srm-header">
                    <div class="srm-header-title">
                        ${ICONS.share}
                        <span>${typeof t === "function" ? t("share_outfit", {default: "Chia sẻ outfit"}) : "Chia sẻ outfit"}</span>
                    </div>
                    <button class="srm-close-btn" id="srm-close-btn">${ICONS.close}</button>
                </div>

                <!-- Preview -->
                <div class="srm-preview">
                    <img class="srm-preview-img" src="${imageUrl}" alt="${displayTitle}" />
                    <div class="srm-preview-info">
                        <div class="srm-preview-title">${displayTitle}</div>
                        <div class="srm-preview-subtitle">${typeof t === "function" ? t("ai_tryon_outfit", {default: "Outfit thử đồ AI"}) : "Outfit thử đồ AI"}</div>
                    </div>
                </div>

                <!-- Social buttons -->
                <div class="srm-social-label">${typeof t === "function" ? t("share_social", {default: "Chia sẻ qua mạng xã hội"}) : "Chia sẻ qua mạng xã hội"}</div>
                <div class="srm-social-grid">
                    <button class="srm-social-btn facebook" data-platform="facebook">
                        ${ICONS.facebook}
                        <span>Facebook</span>
                    </button>
                    <button class="srm-social-btn twitter" data-platform="twitter">
                        ${ICONS.twitter}
                        <span>Twitter</span>
                    </button>
                    <button class="srm-social-btn messenger" data-platform="messenger">
                        ${ICONS.messenger}
                        <span>Messenger</span>
                    </button>
                    <button class="srm-social-btn zalo" data-platform="zalo">
                        ${ICONS.zalo}
                        <span>Zalo</span>
                    </button>
                    <button class="srm-social-btn email" data-platform="email">
                        ${ICONS.mail}
                        <span>Email</span>
                    </button>
                </div>

                <!-- Copy Link -->
                <div class="srm-copy-label">${typeof t === "function" ? t("or_copy_link", {default: "Hoặc sao chép link"}) : "Hoặc sao chép link"}</div>
                <div class="srm-copy-row">
                    <input class="srm-copy-input" value="${shareUrl}" readonly />
                    <button class="srm-copy-btn" id="srm-copy-btn">${ICONS.copy}</button>
                </div>

                <!-- Bottom actions -->
                <div class="srm-actions">
                    <button class="srm-action-btn" id="srm-download-btn">
                        <span class="material-symbols-outlined">download</span>
                        ${typeof t === "function" ? t("download_image", {default: "Tải ảnh"}) : "Tải ảnh"}
                    </button>
                    <button class="srm-action-btn primary" id="srm-share-native-btn">
                        <span class="material-symbols-outlined">share</span>
                        ${typeof t === "function" ? t("share_other", {default: "Chia sẻ khác"}) : "Chia sẻ khác"}
                    </button>
                </div>
            </div>
        `;

        document.body.appendChild(overlayEl);

        // Trigger open animation
        requestAnimationFrame(() => {
            overlayEl.classList.add('open');
        });

        // ── EVENT BINDING ──
        // Close button
        overlayEl.querySelector('#srm-close-btn').addEventListener('click', closeShareModal);

        // Overlay click (outside modal)
        overlayEl.addEventListener('click', (e) => {
            if (e.target === overlayEl) closeShareModal();
        });

        // Escape key
        const escHandler = (e) => {
            if (e.key === 'Escape') closeShareModal();
        };
        document.addEventListener('keydown', escHandler, { once: true });

        // Social buttons
        overlayEl.querySelectorAll('.srm-social-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const platform = btn.dataset.platform;
                handleSocialShare(platform, shareUrl, shareText, displayTitle);
            });
        });

        // Copy link
        overlayEl.querySelector('#srm-copy-btn').addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(shareUrl);
                const copyBtn = overlayEl.querySelector('#srm-copy-btn');
                copyBtn.innerHTML = ICONS.check;
                copyBtn.classList.add('copied');
                if (window.showToast) showToast(window.t?.('link_copied') || 'Đã sao chép link!', 'success');
                setTimeout(() => {
                    if (copyBtn) {
                        copyBtn.innerHTML = ICONS.copy;
                        copyBtn.classList.remove('copied');
                    }
                }, 2000);
            } catch {
                if (window.showToast) showToast('Không thể sao chép', 'error');
            }
        });

        // Download
        overlayEl.querySelector('#srm-download-btn').addEventListener('click', async () => {
            try {
                const response = await fetch(imageUrl);
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `fitly-tryon-${Date.now()}.png`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
                if (window.showToast) showToast(window.t?.('image_downloaded') || 'Đã tải ảnh!', 'success');
            } catch {
                if (window.showToast) showToast('Không thể tải ảnh', 'error');
            }
        });

        // Native share (fallback)
        overlayEl.querySelector('#srm-share-native-btn').addEventListener('click', async () => {
            if (navigator.share) {
                try {
                    const response = await fetch(imageUrl);
                    const blob = await response.blob();
                    const file = new File([blob], 'fitly-tryon.png', { type: 'image/png' });
                    await navigator.share({ title: displayTitle, text: shareText, files: [file] });
                } catch (err) {
                    if (err.name !== 'AbortError') {
                        try {
                            await navigator.share({ title: displayTitle, text: shareText, url: shareUrl });
                        } catch { /* user cancelled */ }
                    }
                }
            } else {
                // Fallback: copy link
                try {
                    await navigator.clipboard.writeText(shareUrl);
                    if (window.showToast) showToast(window.t?.('link_copied') || 'Đã sao chép link!', 'success');
                } catch { /* ignore */ }
            }
        });
    }

    /**
     * closeShareModal — Đóng modal với animation
     */
    function closeShareModal() {
        if (!overlayEl) return;
        overlayEl.classList.remove('open');
        setTimeout(() => {
            if (overlayEl) {
                overlayEl.remove();
                overlayEl = null;
            }
        }, 300);
    }

    /**
     * handleSocialShare — Mở URL chia sẻ theo platform
     */
    function handleSocialShare(platform, url, text, title) {
        const encodedUrl = encodeURIComponent(url);
        const encodedText = encodeURIComponent(text);
        const encodedTitle = encodeURIComponent(title);

        const urls = {
            facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`,
            twitter: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedText}`,
            messenger: `https://www.facebook.com/dialog/send?link=${encodedUrl}&app_id=291494419107518&redirect_uri=${encodedUrl}`,
            zalo: `https://zalo.me/share?url=${encodedUrl}`,
            email: `mailto:?subject=${encodedTitle}&body=${encodedText}%0A${encodedUrl}`,
        };

        const shareUrlTarget = urls[platform];
        if (!shareUrlTarget) return;

        if (platform === 'email') {
            window.location.href = shareUrlTarget;
        } else {
            // Chrome extension: use chrome.tabs.create for reliability
            if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
                chrome.tabs.create({ url: shareUrlTarget });
            } else {
                window.open(shareUrlTarget, '_blank', 'width=600,height=500');
            }
        }

        closeShareModal();
    }

    // ============================================================================
    // EXPOSE
    // ============================================================================
    window.openShareModal = openShareModal;
    window.closeShareModal = closeShareModal;
})();
