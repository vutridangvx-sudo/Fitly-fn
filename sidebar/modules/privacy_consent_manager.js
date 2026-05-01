/**
 * File: privacy_consent_manager.js
 * Purpose: Manage privacy consent for biometric image uploads (GDPR Art.9)
 * Layer: Presentation + Domain
 * Domain: Privacy / Trust
 * Deps: state_and_config.js, confirm_dialog.js (pattern), i18n
 *
 * Flow:
 * 1. On first model upload → show privacy consent modal
 * 2. User must check checkbox + click accept → consent stored in chrome.storage
 * 3. Subsequent uploads skip modal if consent already granted
 * 4. Provides revokePrivacyConsent() for Settings/Delete-All flow
 */

// =====================================================
// CONSENT STATE
// =====================================================

const PRIVACY_CONSENT_KEY = 'fitly_privacy_consent';

/**
 * Check if user has already given privacy consent
 * @returns {Promise<{granted: boolean, timestamp: string|null}>}
 */
async function checkPrivacyConsent() {
    try {
        const data = await chrome.storage.local.get(PRIVACY_CONSENT_KEY);
        const consent = data[PRIVACY_CONSENT_KEY];
        if (consent && consent.granted && consent.timestamp) {
            return { granted: true, timestamp: consent.timestamp };
        }
        return { granted: false, timestamp: null };
    } catch (err) {
        console.warn('[Privacy] Failed to check consent:', err);
        return { granted: false, timestamp: null };
    }
}

/**
 * Store privacy consent with timestamp
 * @returns {Promise<void>}
 */
async function storePrivacyConsent() {
    const consentRecord = {
        granted: true,
        timestamp: new Date().toISOString(),
        version: '1.0',
    };
    await chrome.storage.local.set({ [PRIVACY_CONSENT_KEY]: consentRecord });
    console.log('[Privacy] Consent stored:', consentRecord);
}

/**
 * Revoke privacy consent (for "Delete All Data" flow)
 * @returns {Promise<void>}
 */
async function revokePrivacyConsent() {
    await chrome.storage.local.remove(PRIVACY_CONSENT_KEY);
    console.log('[Privacy] Consent revoked');
}

// =====================================================
// CONSENT MODAL — CSS INJECTION
// =====================================================

function injectPrivacyConsentCSS() {
    if (document.getElementById('fitly-privacy-consent-style')) return;

    const style = document.createElement('style');
    style.id = 'fitly-privacy-consent-style';
    style.textContent = `
        /* ===== PRIVACY CONSENT MODAL ===== */
        .privacy-consent-backdrop {
            position: fixed;
            inset: 0;
            z-index: 99999;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(0, 0, 0, 0.6);
            backdrop-filter: blur(6px);
            -webkit-backdrop-filter: blur(6px);
            animation: prv-backdrop-in 0.25s ease-out;
        }

        .privacy-consent-backdrop.closing {
            animation: prv-backdrop-out 0.2s ease-in forwards;
        }

        @keyframes prv-backdrop-in {
            from { opacity: 0; }
            to   { opacity: 1; }
        }

        @keyframes prv-backdrop-out {
            from { opacity: 1; }
            to   { opacity: 0; }
        }

        .privacy-consent-dialog {
            background: var(--color-card, #ffffff);
            border: 1px solid var(--color-border-dark, #e7e5e4);
            border-radius: 20px;
            padding: 24px 20px 20px;
            width: 310px;
            max-width: 92vw;
            max-height: 85vh;
            overflow-y: auto;
            box-shadow: 0 16px 48px rgba(0,0,0,0.12), 0 4px 16px rgba(141,110,99,0.08);
            animation: prv-dialog-in 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            position: relative;
        }

        .privacy-consent-dialog.closing {
            animation: prv-dialog-out 0.2s ease-in forwards;
        }

        @keyframes prv-dialog-in {
            from { transform: scale(0.7) translateY(20px); opacity: 0; }
            to   { transform: scale(1) translateY(0);      opacity: 1; }
        }

        @keyframes prv-dialog-out {
            from { transform: scale(1) translateY(0);      opacity: 1; }
            to   { transform: scale(0.85) translateY(10px); opacity: 0; }
        }

        /* Icon */
        .privacy-consent-icon {
            width: 64px;
            height: 64px;
            border-radius: 50%;
            margin: 0 auto 14px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 28px;
            background: radial-gradient(circle, rgba(76,175,80,0.15) 0%, rgba(76,175,80,0.05) 100%);
            box-shadow: 0 0 0 10px rgba(76,175,80,0.04);
            animation: prv-icon-bounce 0.4s 0.1s cubic-bezier(0.175, 0.885, 0.32, 1.275) both;
        }

        @keyframes prv-icon-bounce {
            0%   { transform: scale(0.5); opacity: 0; }
            70%  { transform: scale(1.12); }
            100% { transform: scale(1); opacity: 1; }
        }

        /* Title & Description */
        .privacy-consent-title {
            font-size: 16px;
            font-weight: 700;
            color: var(--color-foreground, #4a4a4a);
            margin: 0 0 10px;
            text-align: center;
            line-height: 1.35;
        }

        .privacy-consent-commitments {
            list-style: none;
            padding: 0;
            margin: 0 0 14px;
        }

        .privacy-consent-commitments li {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            font-size: 12.5px;
            color: var(--color-foreground-secondary, #6b7280);
            line-height: 1.5;
            padding: 5px 0;
        }

        .privacy-consent-commitments li .prv-icon {
            flex-shrink: 0;
            font-size: 15px;
            margin-top: 1px;
        }

        /* Checkbox */
        .privacy-consent-checkbox-wrap {
            display: flex;
            align-items: flex-start;
            gap: 10px;
            background: var(--color-background-secondary, #f9f7f5);
            border: 1px solid var(--color-border-dark, #e7e5e4);
            border-radius: 12px;
            padding: 12px;
            margin-bottom: 14px;
            cursor: pointer;
            transition: border-color 0.2s, background 0.2s;
        }

        .privacy-consent-checkbox-wrap:hover {
            border-color: var(--color-primary, #8d6e63);
        }

        .privacy-consent-checkbox-wrap input[type="checkbox"] {
            flex-shrink: 0;
            width: 18px;
            height: 18px;
            margin-top: 2px;
            accent-color: #4caf50;
            cursor: pointer;
        }

        .privacy-consent-checkbox-label {
            font-size: 12px;
            color: var(--color-foreground, #4a4a4a);
            line-height: 1.5;
        }

        .privacy-consent-checkbox-label a {
            color: #8d6e63;
            text-decoration: underline;
            font-weight: 600;
        }

        /* Buttons */
        .privacy-consent-buttons {
            display: flex;
            gap: 10px;
        }

        .privacy-consent-btn {
            flex: 1;
            height: 42px;
            border-radius: 12px;
            border: none;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
            letter-spacing: 0.01em;
        }

        .privacy-consent-btn:active {
            transform: scale(0.96);
        }

        .privacy-consent-btn-cancel {
            background: var(--color-background-secondary, #f5f0eb);
            color: var(--color-foreground, #4a4a4a);
            border: 1px solid var(--color-border-dark, #e7e5e4);
        }

        .privacy-consent-btn-cancel:hover {
            border-color: var(--color-primary, #bcaaa4);
        }

        .privacy-consent-btn-accept {
            background: linear-gradient(135deg, #66bb6a, #43a047);
            color: #fff;
            box-shadow: 0 4px 12px rgba(76,175,80,0.3);
        }

        .privacy-consent-btn-accept:hover:not(:disabled) {
            box-shadow: 0 6px 18px rgba(76,175,80,0.4);
            transform: translateY(-1px);
        }

        .privacy-consent-btn-accept:disabled {
            opacity: 0.45;
            cursor: not-allowed;
            transform: none;
            box-shadow: none;
        }

        /* Privacy link */
        .privacy-consent-footer {
            text-align: center;
            margin-top: 10px;
        }

        .privacy-consent-footer a {
            font-size: 11px;
            color: var(--color-foreground-secondary, #8d8d8d);
            text-decoration: underline;
        }

        /* Trust badge (reusable) */
        .fitly-trust-badge {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 10.5px;
            color: #43a047;
            font-weight: 600;
            padding: 4px 8px;
            border-radius: 8px;
            background: rgba(76,175,80,0.08);
        }

        .fitly-trust-badge .material-symbols-outlined {
            font-size: 13px;
        }
    `;
    document.head.appendChild(style);
}

// =====================================================
// CONSENT MODAL — SHOW
// =====================================================

/**
 * Show privacy consent modal.
 * Returns Promise<boolean> — true if user accepted, false if declined.
 */
function showPrivacyConsentModal() {
    injectPrivacyConsentCSS();

    return new Promise((resolve) => {
        const backdrop = document.createElement('div');
        backdrop.className = 'privacy-consent-backdrop';

        const dialog = document.createElement('div');
        dialog.className = 'privacy-consent-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-label', t('privacy_consent.title'));

        // [Domain:Privacy] STEP 1 — Icon
        const iconWrap = document.createElement('div');
        iconWrap.className = 'privacy-consent-icon';
        iconWrap.textContent = '🔒';

        // [Domain:Privacy] STEP 2 — Title
        const titleEl = document.createElement('div');
        titleEl.className = 'privacy-consent-title';
        titleEl.textContent = t('privacy_consent.title');

        // [Domain:Privacy] STEP 3 — Commitments list
        const commitments = document.createElement('ul');
        commitments.className = 'privacy-consent-commitments';

        const commitmentItems = [
            { icon: '🛡️', key: 'privacy_consent.commit_private' },
            { icon: '⏳', key: 'privacy_consent.commit_auto_delete' },
            { icon: '🚫', key: 'privacy_consent.commit_no_train' },
            { icon: '🗑️', key: 'privacy_consent.commit_delete_anytime' },
        ];

        commitmentItems.forEach(({ icon, key }) => {
            const li = document.createElement('li');
            const iconSpan = document.createElement('span');
            iconSpan.className = 'prv-icon';
            iconSpan.textContent = icon;
            const textSpan = document.createElement('span');
            textSpan.textContent = t(key);
            li.appendChild(iconSpan);
            li.appendChild(textSpan);
            commitments.appendChild(li);
        });

        // [Domain:Privacy] STEP 4 — Checkbox
        const checkboxWrap = document.createElement('label');
        checkboxWrap.className = 'privacy-consent-checkbox-wrap';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = 'privacy-consent-checkbox';

        const checkboxLabel = document.createElement('span');
        checkboxLabel.className = 'privacy-consent-checkbox-label';
        checkboxLabel.innerHTML = t('privacy_consent.checkbox_label');

        checkboxWrap.appendChild(checkbox);
        checkboxWrap.appendChild(checkboxLabel);

        // [Domain:Privacy] STEP 5 — Buttons
        const buttonsDiv = document.createElement('div');
        buttonsDiv.className = 'privacy-consent-buttons';

        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'privacy-consent-btn privacy-consent-btn-cancel';
        cancelBtn.textContent = t('privacy_consent.decline_btn');

        const acceptBtn = document.createElement('button');
        acceptBtn.className = 'privacy-consent-btn privacy-consent-btn-accept';
        acceptBtn.textContent = t('privacy_consent.accept_btn');
        acceptBtn.disabled = true; // Disabled until checkbox is checked

        buttonsDiv.appendChild(cancelBtn);
        buttonsDiv.appendChild(acceptBtn);

        // [Domain:Privacy] STEP 6 — Footer link
        const footer = document.createElement('div');
        footer.className = 'privacy-consent-footer';
        const privacyLink = document.createElement('a');
        privacyLink.href = '#';
        privacyLink.textContent = t('privacy_consent.read_policy');
        privacyLink.addEventListener('click', (e) => {
            e.preventDefault();
            // Open privacy policy — in-extension page or external
            if (typeof openHelpPage === 'function') {
                openHelpPage();
            }
        });
        footer.appendChild(privacyLink);

        // Assemble
        dialog.appendChild(iconWrap);
        dialog.appendChild(titleEl);
        dialog.appendChild(commitments);
        dialog.appendChild(checkboxWrap);
        dialog.appendChild(buttonsDiv);
        dialog.appendChild(footer);
        backdrop.appendChild(dialog);
        document.body.appendChild(backdrop);

        // Focus management
        setTimeout(() => cancelBtn.focus(), 50);

        // [Domain:Privacy] STEP 7 — Checkbox enables accept button
        checkbox.addEventListener('change', () => {
            acceptBtn.disabled = !checkbox.checked;
        });

        // Close helper
        function closeModal(result) {
            backdrop.classList.add('closing');
            dialog.classList.add('closing');
            setTimeout(() => {
                backdrop.remove();
                resolve(result);
            }, 200);
        }

        // Button handlers
        acceptBtn.addEventListener('click', async () => {
            if (!checkbox.checked) return;
            await storePrivacyConsent();
            closeModal(true);
        });

        cancelBtn.addEventListener('click', () => closeModal(false));

        // Backdrop click → cancel
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeModal(false);
        });

        // ESC → cancel
        const handleEsc = (e) => {
            if (e.key === 'Escape') {
                document.removeEventListener('keydown', handleEsc);
                closeModal(false);
            }
        };
        document.addEventListener('keydown', handleEsc);
    });
}

// =====================================================
// GATE: Require consent before model upload
// =====================================================

/**
 * Ensure privacy consent before proceeding with model upload.
 * Returns true if consent is granted (existing or newly obtained).
 * Returns false if user declined.
 *
 * @returns {Promise<boolean>}
 */
async function ensurePrivacyConsent() {
    const { granted } = await checkPrivacyConsent();
    if (granted) return true;

    // Show consent modal
    const accepted = await showPrivacyConsentModal();
    return accepted;
}

// =====================================================
// TRUST BADGE HELPER
// =====================================================

/**
 * Create a small trust badge element
 * @param {string} textKey - i18n key for badge text
 * @returns {HTMLElement}
 */
function createTrustBadge(textKey = 'privacy_consent.trust_badge') {
    const badge = document.createElement('span');
    badge.className = 'fitly-trust-badge';
    badge.innerHTML = `<span class="material-symbols-outlined">verified_user</span>${t(textKey)}`;
    return badge;
}

// =====================================================
// EXPOSE GLOBALLY
// =====================================================

window.ensurePrivacyConsent = ensurePrivacyConsent;
window.checkPrivacyConsent = checkPrivacyConsent;
window.revokePrivacyConsent = revokePrivacyConsent;
window.showPrivacyConsentModal = showPrivacyConsentModal;
window.createTrustBadge = createTrustBadge;
