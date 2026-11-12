/** File: fetch_gem_costs.test.js | Purpose: Sidebar gem prices come from the server-side ai_config | Layer: Testing | Domain: Gems → pricing | Deps: vitest, background/fetch_gem_costs.js */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    SUPABASE_AUTH_KEY: 'anon-key',
    SUPABASE_AUTH_URL: 'https://test.supabase.co',
}));
vi.mock('../background/debug_logger.js', () => ({ log: vi.fn() }));

import { handleGetGemCosts, normalizeGemCosts } from '../background/fetch_gem_costs.js';

describe('fetch_gem_costs', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage?.();
    });

    it('normalizes ai_config rows (edit is charged at standard price)', () => {
        expect(normalizeGemCosts({ cost_standard: 10, cost_hd: 15 })).toEqual({ standard: 10, hd: 15, edit: 10 });
        expect(normalizeGemCosts({ cost_standard: 5 })).toEqual({ standard: 5, hd: 5, edit: 5 });
        expect(normalizeGemCosts({ cost_standard: 0 })).toBeNull();
        expect(normalizeGemCosts(null)).toBeNull();
    });

    it('fetches only price columns and caches the result', async () => {
        global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ cost_standard: 10, cost_hd: 12 }] });

        const first = await handleGetGemCosts();
        expect(first).toEqual({ success: true, costs: { standard: 10, hd: 12, edit: 10 }, cached: false });
        expect(global.fetch.mock.calls[0][0]).toBe('https://test.supabase.co/rest/v1/ai_config?id=eq.default&select=cost_standard,cost_hd');

        const second = await handleGetGemCosts();
        expect(second.cached).toBe(true);
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('returns null costs on network failure without cache', async () => {
        global.fetch = vi.fn().mockRejectedValue(new Error('offline'));
        expect(await handleGetGemCosts({ forceRefresh: true })).toEqual({ success: false, costs: null, cached: true });
    });
});
