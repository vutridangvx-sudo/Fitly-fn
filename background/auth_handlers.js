/**
 * File: auth_handlers.js
 * Purpose: Xử lý đăng nhập, đăng xuất, lưu trữ token, và refresh token
 * Layer: Application / Feature
 * * Data Contract:
 * - Exports: handleStoreAuthToken, handleGoogleSignIn, handleAuthSuccess, handleLogout, proactiveTokenRefresh, startProactiveRefreshTimer, stopProactiveRefreshTimer
 */

import { updateCachedAuthState, refreshAuthToken, forceRefreshToken } from './auth_state_manager.js';
import { getT } from './i18n_manager.js';
import { demoState, SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL, saveDemoState } from './ENVIRONMENT_CONFIG.js';
import { startAutoSync, stopAutoSync, syncFromCloud } from './cloud_sync.js';
import { getAuthToken } from './auth_state_manager.js';
import { supabase } from '../extension/config.js';
import { log } from './debug_logger.js';
import { handleSocialLogin as handleSharedSocialLogin } from './auth_social.js';

/**
 * Shared auth finalization — called after any successful login/token acquisition.
 * Consolidates the common flow: setSession → store user → fetch profile → startAutoSync → broadcast.
 */
async function _finalizeAuthSession({ accessToken, refreshToken, user, broadcastToTabs = false }) {
    // STEP 1: Set session in Supabase client (single source of truth)
    if (accessToken && refreshToken) {
        try {
            await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        } catch (e) {
            console.warn('[AUTH] setSession failed (non-blocking):', e.message);
        }
    }

    // STEP 2: Store user info (non-auth data)
    if (user) {
        await chrome.storage.local.set({ user, cached_user: user });
    }

    await chrome.storage.local.remove(['guest_mode', 'guest_gems_balance']);
    await updateCachedAuthState();

    // STEP 3: Fetch and cache profile
    if (accessToken) {
        try {
            const profileData = await fetchProfileFromSupabase(accessToken);
            if (profileData?.profile) {
                await chrome.storage.local.set({ cached_profile: profileData.profile });
                demoState.gemsBalance = profileData.profile.gems_balance || 0;
            }
        } catch (error) {
            console.warn('[AUTH] Profile fetch failed (non-blocking):', error.message);
        }
    }

    // STEP 4: Start sync + broadcast
    startAutoSync();
    setTimeout(() => syncFromCloud(), 1000);

    chrome.runtime.sendMessage({ type: 'AUTH_STATE_CHANGED', authenticated: true }).catch(() => { });

    if (broadcastToTabs) {
        chrome.tabs.query({}, (tabs) => {
            tabs.forEach(tab => {
                chrome.tabs.sendMessage(tab.id, { type: 'AUTH_STATE_CHANGED', authenticated: true }).catch(() => { });
            });
        });
    }
}


export async function fetchProfileFromSupabase(accessToken) {
    try {
        const tokenData = await chrome.storage.local.get('user');
        const userId = tokenData.user?.id;

        if (!userId) return null;

        const response = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}`, {
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'apikey': SUPABASE_AUTH_KEY,
            }
        });

        if (response.ok) {
            const data = await response.json();
            return { profile: data[0] };
        }
    } catch (error) {
        console.error('[auth_handlers] fetchProfileFromSupabase error:', error);
    }
    return null;
}

export async function handleStoreAuthToken(payload) {
    if (payload.authenticated) {
        await _finalizeAuthSession({
            accessToken: payload.access_token,
            refreshToken: payload.refresh_token,
            user: payload.user,
        });
        return { success: true };
    } else {
        return await handleLogout();
    }
}

export async function handleGoogleSignIn() {
    log('[AUTH] handleGoogleSignIn called');
    try {
        // MV3 service workers do not allow dynamic import() at runtime.
        // Keep Google OAuth on the shared, statically imported code path.
        return await handleSharedSocialLogin({ provider: 'google' });
    } catch (error) {
        console.error('[Fitly] Google Sign In exception:', error);
        if (error.message?.includes('canceled') || error.message?.includes('closed')) {
            return { success: false, error: 'Bạn đã đóng cửa sổ đăng nhập' };
        }
        return {
            success: false,
            error: 'Đã xảy ra lỗi khi đăng nhập với Google: ' + error.message
        };
    }
}

async function _saveOAuthSession(sessionData, supabaseUrl, anonKey) {
    // Fetch user info if not included in session data
    let user = sessionData.user;
    if (!user && sessionData.access_token) {
        try {
            const r = await fetch(`${supabaseUrl}/auth/v1/user`, {
                headers: {
                    'Authorization': `Bearer ${sessionData.access_token}`,
                    'apikey': anonKey,
                }
            });
            if (r.ok) user = await r.json();
        } catch (fetchErr) {
            console.warn('[_saveOAuthSession] Could not fetch user info:', fetchErr.message);
        }
    }

    await _finalizeAuthSession({
        accessToken: sessionData.access_token,
        refreshToken: sessionData.refresh_token,
        user,
    });
}

export async function handleAuthSuccess(session) {
    log('[AUTH] handleAuthSuccess called');

    if (!session || !session.access_token) {
        console.error('[Fitly] Invalid session data');
        return { success: false, error: 'Invalid session' };
    }

    try {
        await _finalizeAuthSession({
            accessToken: session.access_token,
            refreshToken: session.refresh_token,
            user: session.user,
        });
        return { success: true };
    } catch (error) {
        console.error('[Fitly] Auth success handling error:', error);
        return { success: false, error: error.message };
    }
}

export async function handleLogout() {
    stopProactiveRefreshTimer();

    // Get current token from Supabase BEFORE clearing
    let currentToken = null;
    try {
        const { data: { session } } = await supabase.auth.getSession();
        currentToken = session?.access_token;
    } catch (_) { }

    // Sign out from Supabase client (clears ChromeStorageAdapter)
    try {
        await supabase.auth.signOut();
    } catch (e) {
        console.warn('[handleLogout] signOut error:', e.message);
    }

    // Clean up all auth-related + cached data from chrome.storage
    const allData = await chrome.storage.local.get(null);
    const supabaseKeys = Object.keys(allData).filter(k => k.startsWith('sb-'));

    await chrome.storage.local.remove([
        // Legacy keys (may still exist from old versions)
        'auth_token',
        'refresh_token',
        'expires_at',
        'fitly_auth_session',
        'fitly_auth_user',
        // Supabase native key
        'fitly-auth-token',
        // User data
        'user',
        'cached_user',
        'cached_profile',
        'demo_wardrobe',
        'recent_clothing',
        'user_models',
        'default_model_id',
        'model_image',
        // Model picker visibility/tombstone state must not bleed across accounts.
        'hidden_public_models',
        'hidden_public_model_urls',
        'fitly_deleted_model_ids',
        'fitly_deleted_model_urls',
        'hide_all_public_models',
        ...supabaseKeys,
    ]);

    // Revoke server-side session (requires Bearer token)
    try {
        const headers = { 'apikey': SUPABASE_AUTH_KEY };
        if (currentToken) {
            headers['Authorization'] = `Bearer ${currentToken}`;
        }
        await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
            method: 'POST',
            headers,
        });
    } catch (logoutErr) {
        console.warn('[handleLogout] Server-side logout failed (non-blocking):', logoutErr.message);
    }

    // Reset demoState with EMPTY arrays — NOT mock data.
    // Mock data should only appear on very first run (before any user interaction).
    // After logout, user expects a clean slate, not mock items resurrecting.
    Object.assign(demoState, {
        gemsBalance: 50,
        wardrobe: [],
        outfits: [],
        modelImage: null,
        recentClothing: [],
        userModels: [],
        defaultModelId: null,
    });

    // Persist empty state — prevents mock data from resurrecting on SW restart
    await saveDemoState();

    stopAutoSync();

    // Broadcast logout to all extension pages (sidebar, popup) and content scripts
    chrome.runtime.sendMessage({ type: 'AUTH_STATE_CHANGED', authenticated: false })
        .catch(() => { });
    chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
            chrome.tabs.sendMessage(tab.id, { type: 'AUTH_STATE_CHANGED', authenticated: false }).catch(() => { });
        });
    });

    return { success: true };
}

// DISABLED: Alarm-based proactive refresh không cần thiết trong SW ephemeral context.
// autoRefreshToken đã tắt (config.js), manual forceRefreshToken() được gọi trước mỗi expensive op.
// Giữ function stubs để tránh break callers (handleLogout, etc.).
export async function proactiveTokenRefresh() { /* no-op */ }
export function startProactiveRefreshTimer() { /* no-op */ }
export function stopProactiveRefreshTimer() { /* no-op */ }

// Re-export from extracted modules for backward compatibility
export { handleEmailLogin, handleEmailRegister } from './auth_email.js';
export { handleSocialLogin } from './auth_social.js';


export async function handleGetAuthState() {
    try {
        // Use Supabase client directly — single source of truth
        const { data: { session }, error } = await supabase.auth.getSession();

        if (error || !session?.access_token || !session?.user) {
            // No valid session OR missing user data → not authenticated
            // Check guest mode
            const guestData = await chrome.storage.local.get('guest_mode');
            if (guestData.guest_mode) {
                const gemsData = await chrome.storage.local.get('guest_gems_balance');
                return {
                    authenticated: false,
                    guestMode: true,
                    profile: { gems_balance: gemsData.guest_gems_balance ?? 3 }
                };
            }

            return { authenticated: false };
        }

        // ── FIX ❶: Validate token TTL — session tồn tại KHÔNG có nghĩa token còn hạn ──
        const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
        const ttlSeconds = Math.floor((expiresAtMs - Date.now()) / 1000);
        log('[AUTH] Token TTL:', ttlSeconds, 's');

        if (ttlSeconds < 60) {
            // Token sắp hết hoặc đã hết hạn → try refresh
            console.warn('[AUTH] Token expired/near-expiry (TTL:', ttlSeconds, 's) → attempting refresh...');
            try {
                const freshToken = await forceRefreshToken(true);
                if (!freshToken) {
                    console.error('[AUTH] ❌ Token expired + refresh failed → returning unauthenticated');
                    return { authenticated: false, tokenExpired: true };
                }
                log('[AUTH] ✅ Token refreshed successfully');
                // Re-get session sau refresh để lấy user data mới nhất
                const { data: { session: refreshedSession } } = await supabase.auth.getSession();
                if (refreshedSession?.user) {
                    await chrome.storage.local.remove(['guest_mode', 'guest_gems_balance']);
                    await chrome.storage.local.set({ user: refreshedSession.user });
                    const profileData = await fetchProfileFromSupabase(refreshedSession.access_token);
                    if (profileData) {
                        startAutoSync();
                        return { success: true, authenticated: true, user: refreshedSession.user, ...profileData };
                    }
                    return {
                        success: true,
                        authenticated: true,
                        user: refreshedSession.user,
                        profile: { email: refreshedSession.user?.email || '', gems_balance: 0 }
                    };
                }
            } catch (refreshErr) {
                console.error('[handleGetAuthState] Refresh attempt failed:', refreshErr);
                return { authenticated: false, tokenExpired: true };
            }
        }
        // ── END FIX ❶ ──

        // Session valid → clear guest mode, fetch profile
        await chrome.storage.local.remove(['guest_mode', 'guest_gems_balance']);
        await chrome.storage.local.set({ user: session.user });

        const profileData = await fetchProfileFromSupabase(session.access_token);
        if (profileData) {
            startAutoSync();
            return { success: true, authenticated: true, user: session.user, ...profileData };
        }

        return {
            success: true,
            authenticated: true,
            user: session.user,
            profile: { email: session.user?.email || '', gems_balance: 0 }
        };

    } catch (error) {
        console.error('[Fitly] Auth check failed:', error);

        // Code crash (TypeError, ReferenceError) → KHÔNG tin cache, trả false
        // Chỉ trust cache cho lỗi network/offline thật sự
        if (error instanceof TypeError || error instanceof ReferenceError) {
            console.warn('[Fitly] Auth check crashed (code error), returning unauthenticated');
            return { authenticated: false };
        }

        // Offline fallback — cached data only
        const cached = await chrome.storage.local.get(['cached_user', 'cached_profile']);
        if (cached.cached_user) {
            return { success: true, authenticated: true, user: cached.cached_user, profile: cached.cached_profile, offline: true };
        }

        return { authenticated: false };
    }
}



// Enable guest mode - allows using extension without authentication with limited features
export async function handleEnableGuestMode() {
    try {
        // Set guest mode flag
        await chrome.storage.local.set({ guest_mode: true });

        // Initialize guest gems balance
        const GUEST_FREE_GEMS = 3;
        demoState.gemsBalance = GUEST_FREE_GEMS;
        await chrome.storage.local.set({ guest_gems_balance: GUEST_FREE_GEMS });

        log('[Fitly] Guest mode enabled with', GUEST_FREE_GEMS, 'free gems');

        return {
            success: true,
            gemsBalance: GUEST_FREE_GEMS,
            message: 'Guest mode enabled'
        };
    } catch (error) {
        console.error('Enable guest mode failed:', error);
        return { success: false, error: error.message };
    }
}

// Check if guest mode is enabled
export async function isGuestMode() {
    const data = await chrome.storage.local.get('guest_mode');
    return data.guest_mode === true;
}

/**
 * [Domain:Privacy] GDPR Art.17 — Right to Erasure
 * Gọi Edge Function delete-user-data để xóa toàn bộ dữ liệu server-side.
 * Sau đó xóa local storage và logout.
 */
export async function handleDeleteUserData() {
    // STEP 1: Validate auth
    let accessToken = null;
    let userId = null;
    try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token;
        userId = session?.user?.id;
    } catch (_) { }

    if (!accessToken || !userId) {
        return { success: false, error: 'NOT_AUTHENTICATED' };
    }

    // STEP 2: Call Edge Function delete-user-data
    let serverSuccess = false;
    try {
        const resp = await fetch(`${SUPABASE_URL}/functions/v1/delete-user-data`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'apikey': SUPABASE_AUTH_KEY,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ user_id: userId }),
        });
        const result = await resp.json().catch(() => ({}));
        serverSuccess = resp.ok && result.success !== false;
        if (!serverSuccess) {
            console.warn('[DELETE_USER_DATA] Edge function error:', result.error || resp.status);
        }
    } catch (networkErr) {
        console.warn('[DELETE_USER_DATA] Edge function unreachable (offline?):', networkErr.message);
    }

    // STEP 3: Xóa toàn bộ local storage (bất kể server thành công hay không)
    try {
        const allData = await chrome.storage.local.get(null);
        const supabaseKeys = Object.keys(allData).filter(k => k.startsWith('sb-'));
        await chrome.storage.local.clear();
        log('[DELETE_USER_DATA] Local storage cleared');
    } catch (storageErr) {
        console.warn('[DELETE_USER_DATA] Local clear failed:', storageErr.message);
    }

    // STEP 4: Reset demo state
    Object.assign(demoState, {
        gemsBalance: 0,
        wardrobe: [],
        outfits: [],
        modelImage: null,
        recentClothing: [],
        userModels: [],
        defaultModelId: null,
    });
    await saveDemoState();
    stopAutoSync();

    // STEP 5: Sign out from Supabase
    try {
        await supabase.auth.signOut();
    } catch (_) { }

    // STEP 6: Broadcast auth change
    chrome.runtime.sendMessage({ type: 'AUTH_STATE_CHANGED', authenticated: false }).catch(() => { });
    chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
            chrome.tabs.sendMessage(tab.id, { type: 'AUTH_STATE_CHANGED', authenticated: false }).catch(() => { });
        });
    });

    return {
        success: true,
        serverSuccess,
        partial: !serverSuccess,
    };
}
