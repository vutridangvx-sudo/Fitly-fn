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

export async function getT(key, vars = {}) {
    try {
        const data = await chrome.storage.local.get('extension_locale');
        return translateWithFallback(key, data.extension_locale || 'en', vars);
    } catch {
        return translateWithFallback(key, 'en', vars);
    }
}
