/**
 * File: i18n_manager.js
 * Purpose: Wrapper hỗ trợ lấy translation key bất đồng bộ từ chrome.storage
 * Layer: Shared Utility
 * * Data Contract:
 * - Exports: getT (hàm trả về string dịch)
 */

import '../lib/locales/en.js';
import '../lib/locales/vi.js';
import '../lib/locales/ja.js';
import '../lib/locales/ko.js';
import '../lib/locales/zh.js';
import '../lib/locales/th.js';
import '../lib/locales/id.js';
import '../lib/locales/es.js';
import '../lib/locales/fr.js';
import '../lib/i18n.js';

function translateWithFallback(key, locale, vars = {}) {
    const translator =
        (globalThis.i18n && typeof globalThis.i18n.t === 'function' ? globalThis.i18n.t : null) ||
        (typeof globalThis.t === 'function' ? globalThis.t : null);

    if (translator) {
        return translator(key, locale, vars);
    }

    const safeVars = vars && typeof vars === 'object' ? vars : {};
    return typeof safeVars.default === 'string' ? safeVars.default : key;
}

/**
 * Detect best locale from browser settings (works in service worker context).
 * Mirrors the logic in lib/i18n.js detectBrowserLocale().
 */
function detectBrowserLocale() {
    const SUPPORTED = ['en', 'vi', 'ja', 'ko', 'zh', 'th', 'id', 'es', 'fr'];
    const candidates = [
        ...(Array.isArray(globalThis.navigator?.languages) ? globalThis.navigator.languages : []),
        globalThis.navigator?.language,
    ].filter(Boolean);

    for (const lang of candidates) {
        const base = lang.split('-')[0];
        if (SUPPORTED.includes(lang)) return lang;
        if (SUPPORTED.includes(base)) return base;
    }

    return 'en';
}

export async function getT(key, vars = {}) {
    try {
        const data = await chrome.storage.local.get('extension_locale');
        const locale = data.extension_locale || detectBrowserLocale();
        return translateWithFallback(key, locale, vars);
    } catch {
        return translateWithFallback(key, detectBrowserLocale(), vars);
    }
}
