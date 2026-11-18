/**
 * File: request_unsatisfied_refund.test.js | Purpose: Verify "Không hài lòng" refund is server-enforced for real users | Layer: Testing | Domain: Gems → refund | Deps: vitest, background/request_unsatisfied_refund.js
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
    SUPABASE_AUTH_KEY: 'test-anon-key',
    SUPABASE_AUTH_URL: 'https://test.supabase.co',
    demoState: { gemsBalance: 0 },
}));

const mockGetAuthToken = vi.fn();
const mockIsDemoMode = vi.fn();
vi.mock('../background/auth_state_manager.js', () => ({
    getAuthToken: (...args) => mockGetAuthToken(...args),
    isDemoMode: (...args) => mockIsDemoMode(...args),
}));

const mockIsGuestMode = vi.fn();
vi.mock('../background/auth_handlers.js', () => ({
    isGuestMode: (...args) => mockIsGuestMode(...args),
}));

vi.mock('../background/debug_logger.js', () => ({ log: vi.fn() }));

import { handleRefundGems } from '../background/request_unsatisfied_refund.js';

const TRYON_ID = '11111111-2222-4333-8444-555555555555';

function mockFetchResponse(status, body) {
    global.fetch = vi.fn().mockResolvedValue({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    });
}

describe('handleRefundGems (authenticated user)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockIsGuestMode.mockResolvedValue(false);
        mockIsDemoMode.mockResolvedValue(false);
        mockGetAuthToken.mockResolvedValue('user-jwt');
        chrome.runtime.sendMessage = vi.fn(() => Promise.resolve());
    });

    it('calls the refund edge function with only tryon_id + reason (never an amount)', async () => {
        mockFetchResponse(200, { success: true, refunded_amount: 5, gems_remaining: 42 });

        const result = await handleRefundGems({ tryonId: TRYON_ID, amount: 999999, maxBalance: 1e9, reason: 'bad' });

        expect(global.fetch).toHaveBeenCalledTimes(1);
        const [url, init] = global.fetch.mock.calls[0];
        expect(url).toBe('https://test.supabase.co/functions/v1/refund-unsatisfied-tryon');
        expect(init.headers['X-User-Token']).toBe('user-jwt');
        expect(JSON.parse(init.body)).toEqual({ tryon_id: TRYON_ID, reason: 'bad' });
        expect(result).toEqual({ success: true, gems_remaining: 42, newBalance: 42, refunded_amount: 5 });
    });

    it('rejects without a valid tryon_history id and does not call the server', async () => {
        global.fetch = vi.fn();
        const result = await handleRefundGems({ tryonId: 'not-a-uuid', amount: 10 });
        expect(result.success).toBe(false);
        expect(result.errorCode).toBe('REFUND_INVALID_INPUT');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('surfaces server refusal codes (e.g. already refunded)', async () => {
        mockFetchResponse(409, {
            success: false,
            error: 'REFUND_ALREADY_REFUNDED',
            message: 'Lần thử đồ này đã được hoàn gem trước đó.',
            gems_remaining: 7,
        });

        const result = await handleRefundGems({ tryonId: TRYON_ID });
        expect(result).toMatchObject({ success: false, errorCode: 'REFUND_ALREADY_REFUNDED', gems_remaining: 7 });
    });

    it('fails when user is not authenticated', async () => {
        mockGetAuthToken.mockResolvedValue(null);
        global.fetch = vi.fn();
        const result = await handleRefundGems({ tryonId: TRYON_ID });
        expect(result.success).toBe(false);
        expect(global.fetch).not.toHaveBeenCalled();
    });
});

describe('handleRefundGems (guest mode)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.resetMockStorage?.();
        mockIsGuestMode.mockResolvedValue(true);
        mockIsDemoMode.mockResolvedValue(false);
        chrome.runtime.sendMessage = vi.fn(() => Promise.resolve());
        global.fetch = vi.fn();
    });

    it('only adjusts the local simulated balance and never hits the backend', async () => {
        await chrome.storage.local.set({ guest_gems_balance: 20 });
        const result = await handleRefundGems({ amount: 5, maxBalance: 30 });
        expect(result.success).toBe(true);
        expect(result.newBalance).toBe(25);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('rejects oversized local refund amounts', async () => {
        const result = await handleRefundGems({ amount: 500 });
        expect(result.success).toBe(false);
    });
});
