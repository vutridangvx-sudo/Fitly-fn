import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

describe('background/i18n_manager', () => {
    beforeEach(() => {
        vi.resetModules();
        global.resetMockStorage?.();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('returns localized strings in the background context', async () => {
        await chrome.storage.local.set({ extension_locale: 'vi' });

        const { getT } = await import('../background/i18n_manager.js');

        await expect(getT('register_success')).resolves.toBe('Đăng ký thành công! Vui lòng kiểm tra email.');
    });

    it('does not crash when no global translator is available', async () => {
        const { getT } = await import('../background/i18n_manager.js');
        const originalI18n = globalThis.i18n;
        const originalT = globalThis.t;

        delete globalThis.i18n;
        delete globalThis.t;

        await expect(getT('missing_key', { default: 'Fallback text' })).resolves.toBe('Fallback text');

        globalThis.i18n = originalI18n;
        globalThis.t = originalT;
    });
});
