/**
 * File: request_unsatisfied_refund.js | Purpose: Hoàn gem "Không hài lòng" — guest/demo cục bộ, user thật qua Edge Function | Layer: Application / Infrastructure | Domain: Gems → [refund flow] | Deps: auth_state_manager, auth_handlers, ENVIRONMENT_CONFIG, debug_logger
 *
 * Data Contract:
 * - Input:  { tryonId: UUID (tryon_history.id), reason?: string, amount?: number (guest/demo only), maxBalance?: number (guest/demo only) }
 * - Output: { success: true, gems_remaining, newBalance, refunded_amount } | { success: false, error, errorCode? }
 *
 * Security Note:
 * - User đăng nhập: client KHÔNG quyết định số gem. Edge Function `refund-unsatisfied-tryon`
 *   hoàn đúng gems_used, 1 lần / try-on, trong 24h, giới hạn số lần / ngày (enforced trong DB).
 * - Guest/demo: chỉ là số dư giả lập trong chrome.storage, không chạm backend.
 */

import { isDemoMode, getAuthToken } from './auth_state_manager.js';
import { isGuestMode } from './auth_handlers.js';
import { demoState, SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_MAX_REFUND = 10;          // Guest/demo only — must match frontend GEM_COST_STANDARD
const LOCAL_MAX_PER_WINDOW = 3;
const LOCAL_WINDOW_MS = 60_000;
const _localRefundWindow = { count: 0, windowStart: 0 };

function _broadcastBalance(balance) {
    if (typeof balance !== 'number') return;
    demoState.gemsBalance = balance;
    chrome.runtime.sendMessage({ type: 'GEMS_BALANCE_UPDATED', balance }).catch(() => { });
}

function _allowLocalRefund() {
    const now = Date.now();
    if (now - _localRefundWindow.windowStart > LOCAL_WINDOW_MS) {
        _localRefundWindow.count = 0;
        _localRefundWindow.windowStart = now;
    }
    if (_localRefundWindow.count >= LOCAL_MAX_PER_WINDOW) return false;
    _localRefundWindow.count++;
    return true;
}

/** Guest/demo: số dư giả lập, không có giá trị thật. */
async function _refundLocalBalance(data, guestMode) {
    const amount = Number(data.amount) || 1;
    if (amount <= 0 || amount > LOCAL_MAX_REFUND) {
        return { success: false, error: 'Invalid refund amount' };
    }
    if (!_allowLocalRefund()) {
        return { success: false, error: 'Quá nhiều yêu cầu hoàn gem. Vui lòng thử lại sau.' };
    }

    let currentBalance = demoState.gemsBalance;
    if (guestMode) {
        const stored = await chrome.storage.local.get('guest_gems_balance');
        currentBalance = stored.guest_gems_balance ?? demoState.gemsBalance;
    }

    let refund = amount;
    if (typeof data.maxBalance === 'number') {
        refund = Math.min(amount, Math.max(0, data.maxBalance - currentBalance));
        if (refund <= 0) {
            return { success: true, gems_remaining: currentBalance, newBalance: currentBalance, capped: true };
        }
    }

    const newBalance = currentBalance + refund;
    if (guestMode) await chrome.storage.local.set({ guest_gems_balance: newBalance });
    _broadcastBalance(newBalance);
    return { success: true, gems_remaining: newBalance, newBalance, refunded_amount: refund };
}

/** User thật: toàn bộ kiểm tra nằm ở server. */
async function _refundOnServer(data) {
    const tryonId = typeof data.tryonId === 'string' ? data.tryonId.trim() : '';
    if (!UUID_REGEX.test(tryonId)) {
        return { success: false, error: 'Không xác định được lần thử đồ để hoàn gem.', errorCode: 'REFUND_INVALID_INPUT' };
    }

    const token = await getAuthToken();
    if (!token) return { success: false, error: 'Unauthorized', errorCode: 'UNAUTHORIZED' };

    const response = await fetch(`${SUPABASE_URL}/functions/v1/refund-unsatisfied-tryon`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${SUPABASE_AUTH_KEY}`,
            'X-User-Token': token,
            'apikey': SUPABASE_AUTH_KEY,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tryon_id: tryonId, reason: typeof data.reason === 'string' ? data.reason : null }),
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok || payload.success !== true) {
        if (typeof payload.gems_remaining === 'number') _broadcastBalance(payload.gems_remaining);
        return {
            success: false,
            error: payload.message || payload.error || `Refund failed (${response.status})`,
            errorCode: payload.error || null,
            gems_remaining: payload.gems_remaining,
        };
    }

    _broadcastBalance(payload.gems_remaining);
    return {
        success: true,
        gems_remaining: payload.gems_remaining,
        newBalance: payload.gems_remaining,
        refunded_amount: payload.refunded_amount,
    };
}

/**
 * Handle REFUND_GEMS message from sidebar.
 * @param {object} data
 * @returns {Promise<object>}
 */
export async function handleRefundGems(data = {}) {
    log('[Fitly] Processing gem refund:', data.reason, 'tryonId:', data.tryonId);
    try {
        const guestMode = await isGuestMode();
        const demoMode = await isDemoMode();
        if (guestMode || demoMode) {
            return await _refundLocalBalance(data, guestMode);
        }
        return await _refundOnServer(data);
    } catch (error) {
        console.error('[Fitly] handleRefundGems error:', error);
        return { success: false, error: error.message };
    }
}
