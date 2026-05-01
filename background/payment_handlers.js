/**
 * File: payment_handlers.js
 * Purpose: Xử lý trạng thái thanh toán, số dư Gems và danh sách gói gems
 * Layer: Application / Feature
 * * Data Contract:
 * - Exports: handleCheckPaymentStatus, handleGetGemsBalance, handleGetGemPackages
 */

import { isGuestMode } from './auth_handlers.js';
import { getAuthToken, forceRefreshToken } from './auth_state_manager.js';
import { demoState, SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';

export async function handleGetGemsBalance() {
    const guestMode = await isGuestMode();

    if (guestMode) {
        const data = await chrome.storage.local.get('guest_gems_balance');
        return { success: true, balance: data.guest_gems_balance ?? 3 };
    }

    try {
        // FIX (HIGH #8): Force refresh token before using it.
        // If the stored token is expired, getAuthToken() returns null and we'd silently
        // return balance: 0 with no error. forceRefreshToken() will attempt a refresh
        // first, giving us a valid token or a clear failure.
        let accessToken = await getAuthToken();
        if (!accessToken) {
            accessToken = await forceRefreshToken(true);
        }
        if (!accessToken) {
            return { success: false, error: 'Not authenticated', balance: null, tokenExpired: true };
        }

        const userData = await chrome.storage.local.get(['user']);
        const userId = userData.user?.id;

        if (!userId) return { success: false, error: 'No user ID', balance: null };

        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}&select=gems_balance`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'apikey': SUPABASE_AUTH_KEY,
                }
            }
        );

        // FIX (HIGH #8): Distinguish 401 from other errors — 401 means token expired despite our
        // pre-flight check (e.g., server-side token revocation). Return a clear signal so the
        // sidebar can show "Vui lòng đăng nhập lại" instead of silently showing 0 gems.
        if (response.status === 401) {
            console.warn('[handleGetGemsBalance] Got 401 despite token — may indicate token revoked server-side');
            return { success: false, error: 'Token revoked', balance: null, tokenExpired: true };
        }

        if (!response.ok) return { success: false, balance: null };
        const data = await response.json();
        const balance = data[0]?.gems_balance ?? 0;
        demoState.gemsBalance = balance;
        return { success: true, balance };
    } catch (error) {
        console.error('[handleGetGemsBalance] Exception:', error);
        return { success: false, error: error.message, balance: null };
    }
}

export async function handleCheckPaymentStatus() {
    try {
        const result = await handleGetGemsBalance();
        if (result.success) {
            demoState.gemsBalance = result.balance;
            return { success: true, balance: result.balance };
        }
        return result;
    } catch (error) {
        console.error('[Fitly] Check payment status error:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Fetch active gem packages từ database
 * Dùng anon key vì RLS policy cho phép public SELECT trên is_active=true
 * @returns {{ success: boolean, packages?: Array, error?: string }}
 */
export async function handleGetGemPackages() {
    try {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/gem_packages?is_active=eq.true&gateway_provider=eq.polar&order=gems.asc`,
            {
                headers: {
                    'apikey': SUPABASE_AUTH_KEY,
                    'Content-Type': 'application/json',
                }
            }
        );

        if (!response.ok) {
            console.error('[handleGetGemPackages] HTTP error:', response.status);
            return { success: false, packages: [], error: `HTTP ${response.status}` };
        }

        const packages = await response.json();
        console.log('[handleGetGemPackages] Found', packages.length, 'packages');
        return { success: true, packages };
    } catch (error) {
        console.error('[handleGetGemPackages] Exception:', error);
        return { success: false, packages: [], error: error.message };
    }
}
