/**
 * File: auth_listener.js
 * Purpose: Content script lắng nghe auth state từ web app
 *
 * Security boundary:
 * - Chỉ nhận message từ chính window của https://fitly.app
 * - Không forward payload/session malformed vào privileged service worker
 * - Không dùng wildcard targetOrigin khi request auth state
 */

(function () {
    'use strict';

    const FITLY_WEB_ORIGIN = 'https://fitly.app';
    const EXTENSION_AUTH_MESSAGE = 'FITLY_AUTH_STATE';
    const AUTH_SUCCESS_MESSAGE = 'FITLY_AUTH_SUCCESS';

    function isNonEmptyString(value, maxLength = 10000) {
        return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
    }

    function looksLikeJwt(value) {
        if (!isNonEmptyString(value, 12000)) return false;
        const parts = value.split('.');
        return parts.length === 3 && parts.every(part => /^[A-Za-z0-9_-]+$/.test(part));
    }

    function isValidUser(user) {
        if (!user || typeof user !== 'object' || Array.isArray(user)) return false;
        return isNonEmptyString(user.id, 256);
    }

    function isValidSession(session) {
        if (!session || typeof session !== 'object' || Array.isArray(session)) return false;
        if (!looksLikeJwt(session.access_token)) return false;
        if (!isNonEmptyString(session.refresh_token, 12000)) return false;
        if (session.user !== undefined && session.user !== null && !isValidUser(session.user)) return false;
        return true;
    }

    function isValidAuthStatePayload(payload) {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
        if (payload.authenticated === false) return true;
        if (payload.authenticated !== true) return false;
        return looksLikeJwt(payload.access_token)
            && isNonEmptyString(payload.refresh_token, 12000)
            && isValidUser(payload.user);
    }

    window.addEventListener('message', (event) => {
        // event.source alone is insufficient: any same-page script can postMessage.
        // Lock the bridge to the exact production web origin as a first security boundary.
        if (event.source !== window || event.origin !== FITLY_WEB_ORIGIN) return;

        const message = event.data;
        if (!message || typeof message !== 'object' || Array.isArray(message)) return;

        if (message.type === EXTENSION_AUTH_MESSAGE) {
            if (!isValidAuthStatePayload(message.payload)) {
                console.warn('[FitlyExt] Rejected malformed auth-state payload');
                return;
            }

            chrome.runtime.sendMessage({
                type: 'STORE_AUTH_TOKEN',
                payload: message.payload
            }).catch((error) => {
                console.error('[FitlyExt] Failed to store auth token:', error);
            });
            return;
        }

        if (message.type === AUTH_SUCCESS_MESSAGE) {
            if (!isValidSession(message.session)) {
                console.warn('[FitlyExt] Rejected malformed auth-success session');
                return;
            }

            chrome.runtime.sendMessage({
                type: 'AUTH_SUCCESS',
                session: message.session
            }).catch((error) => {
                console.error('[FitlyExt] Failed to process auth success:', error);
            });
        }
    });

    // Request auth state only from the trusted web app origin.
    window.postMessage({ type: 'FITLY_REQUEST_AUTH' }, FITLY_WEB_ORIGIN);
})();
