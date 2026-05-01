/**
 * File: session_ready_gate.js
 * Purpose: Promise gate để tránh MV3 race condition — message handler chờ session restore xong.
 * Layer: Infrastructure
 *
 * ARCHITECTURE NOTE (v2):
 * Trong MV3, Service Worker là ephemeral. Khi SW restart:
 * 1. Module code chạy lại → Supabase client được tạo mới (in-memory session = null)
 * 2. Message listener đăng ký SYNC → sẵn sàng nhận message ngay
 * 3. Session restore (từ ChromeStorageAdapter) là ASYNC → chưa xong
 * 4. Message đến giữa bước 2 và 3 → getSession() null → auth fail
 *
 * Fix (v1): sessionReady promise — resolve SAU KHI restoreSupabaseSession() hoàn tất.
 * Problem (v1): sessionReady is a module-level const. After SW restart, the new SW creates
 * a NEW Promise instance. If the sidebar is still holding a reference to the OLD Promise
 * (from the killed SW), that Promise is never resolved → sidebar blocks forever.
 *
 * Fix (v2): Use chrome.storage.session as the observable state instead of a Promise.
 * chrome.storage.session is shared across SW instances — the sidebar can observe it directly
 * without needing a module-level Promise reference. The Promise is still used for the
 * message handler (SW-internal), but the sidebar uses storage to determine readiness.
 *
 * Tách ra file riêng để tránh circular dependency:
 * service_worker.js → message_routing.js → session_ready_gate.js (←OK)
 * service_worker.js → session_ready_gate.js (←OK)
 */

const SESSION_READY_KEY = 'fitly_session_ready';

/**
 * Export a Promise that resolves when the session is ready.
 * Used by the message handler inside the SW (not exposed to sidebar).
 */
let _resolve;
export const sessionReady = new Promise(resolve => { _resolve = resolve; });

/**
 * Mark the session as ready and persist the flag so the sidebar (or any context)
 * can observe it even if they hold a stale Promise reference.
 */
export function markSessionReady() {
    _resolve();
    // FIX (HIGH #5): Persist to storage so sidebar can observe readiness even after SW restart.
    // chrome.storage.session is cross-instance — the new SW writes, sidebar reads.
    chrome.storage.session.set({ [SESSION_READY_KEY]: true }).catch(() => {});
}

/**
 * Check if session is already marked as ready in storage.
 * Called by contexts that cannot hold a stale Promise reference (e.g., sidebar).
 * @returns {Promise<boolean>}
 */
export async function isSessionReady() {
    try {
        const data = await chrome.storage.session.get(SESSION_READY_KEY);
        return data[SESSION_READY_KEY] === true;
    } catch {
        return false;
    }
}
