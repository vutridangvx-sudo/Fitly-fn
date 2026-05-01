/**
 * File: auth_email.js
 * Purpose: Xử lý đăng nhập và đăng ký qua email + password (Supabase REST API)
 * Layer: Application / Feature
 *
 * Data Contract:
 * - Exports: handleEmailLogin, handleEmailRegister
 *
 * Dependencies:
 * - fetchProfileFromSupabase (from auth_handlers.js)
 * - getT (from i18n_manager.js)
 * - SUPABASE_URL, SUPABASE_AUTH_KEY (from ENVIRONMENT_CONFIG.js)
 */

import { getT } from './i18n_manager.js';
import { SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';
import { fetchProfileFromSupabase } from './auth_handlers.js';
import { supabase } from '../extension/config.js';

const INSTANT_EMAIL_REGISTER_FUNCTION = 'register-email-user';

/**
 * checkEmailOAuthProvider - Đoán OAuth provider dựa trên email domain
 *
 * Input: email string
 * Output: tên provider ('Google', 'Facebook') hoặc null
 *
 * Note: Không thể query auth.identities bằng anon key (RLS chặn),
 * nên dùng heuristic đơn giản. Khi function này được gọi,
 * nghĩa là email ĐÃ TỒN TẠI trong hệ thống (identities=[] hoặc already registered).
 */
async function checkEmailOAuthProvider(email) {
    if (!email) return null;
    const lowerEmail = email.toLowerCase();

    // Gmail domain → rất có thể đã đăng nhập Google OAuth
    if (lowerEmail.endsWith('@gmail.com') || lowerEmail.endsWith('@googlemail.com')) {
        return 'Google';
    }

    // Không xác định được provider cụ thể, nhưng email đã tồn tại
    // → trả null để hiện thông báo generic
    return null;
}

async function _mapRegisterError(email, errCode = '', errMsg = '') {
    if (errCode === 'email_address_invalid' || errMsg.includes('is invalid')) {
        return { success: false, error: await getT('invalid_email_format') };
    }
    if (
        errCode === 'user_already_exists'
        || errCode === 'email_exists'
        || errMsg.includes('User already registered')
        || errMsg.includes('already been registered')
        || errMsg.includes('already exists')
    ) {
        const oauthHint = await checkEmailOAuthProvider(email);
        if (oauthHint) {
            return { success: false, error: await getT('email_exists_oauth', { provider: oauthHint }) };
        }
        return { success: false, error: await getT('email_exists_login') };
    }
    if (errMsg.includes('Password should be at least') || errCode === 'weak_password') {
        return { success: false, error: await getT('password_too_short') };
    }
    if (errCode === 'over_email_send_rate_limit') {
        return { success: false, error: await getT('system_busy') };
    }
    if (errCode === 'over_request_rate_limit' || errCode === 'rate_limited' || errMsg.includes('Too many requests')) {
        return { success: false, error: await getT('system_busy') };
    }
    if (errCode === 'validation_failed') {
        return { success: false, error: await getT('invalid_register_info') };
    }
    if (errCode === 'instant_signup_disabled') {
        return {
            success: false,
            error: await getT('instant_signup_disabled', {
                default: 'Tính năng đăng ký không cần email xác nhận hiện chưa được bật.',
            }),
        };
    }
    if (errCode === 'instant_signup_domain_not_allowed') {
        return {
            success: false,
            error: await getT('instant_signup_domain_not_allowed', {
                default: 'Email này chưa được cho phép dùng chế độ đăng ký kích hoạt ngay.',
            }),
        };
    }

    return { success: false, error: errMsg || await getT('register_failed') };
}

async function _readResponsePayload(response) {
    const rawText = await response.text().catch(() => '');
    if (!rawText) {
        return { data: {}, rawText: '' };
    }

    try {
        return {
            data: JSON.parse(rawText),
            rawText,
        };
    } catch (_) {
        return {
            data: {},
            rawText,
        };
    }
}

async function _buildAuthNetworkError(error) {
    const technicalError = error?.message || String(error || 'Unknown network error');
    const configuredHost = (() => {
        try {
            return new URL(SUPABASE_URL).host;
        } catch (_) {
            return '';
        }
    })();
    const normalizedError = technicalError.toLowerCase();
    const hostLookupFailed = (
        normalizedError.includes('enotfound')
        || normalizedError.includes('err_name_not_resolved')
        || normalizedError.includes('could not resolve host')
        || normalizedError.includes('unknown host')
        || normalizedError.includes('dns')
    );

    if (configuredHost && hostLookupFailed) {
        return {
            success: false,
            error: await getT('auth_backend_host_unreachable', {
                host: configuredHost,
                default: `The configured Supabase host (${configuredHost}) could not be resolved. Check whether the project is active and the backend URL is correct.`,
            }),
            code: 'backend_host_unreachable',
            technicalError,
        };
    }

    return {
        success: false,
        error: await getT('auth_backend_unreachable', {
            default: 'Không thể kết nối máy chủ đăng ký. Vui lòng kiểm tra cấu hình Supabase/backend rồi thử lại.',
        }),
        code: 'network_error',
        technicalError,
    };
}

function _buildHttpStatusError(response, rawText = '') {
    const trimmedText = rawText.trim();
    if (response.status === 404) {
        return {
            errCode: 'instant_signup_unavailable',
            errMsg: 'Instant signup endpoint is unavailable',
        };
    }

    if (response.status >= 500) {
        return {
            errCode: 'instant_signup_unavailable',
            errMsg: trimmedText || 'Instant signup service is temporarily unavailable',
        };
    }

    return {
        errCode: '',
        errMsg: trimmedText,
    };
}

function _shouldFallbackToConfirmation(result = {}) {
    const loweredError = (result?.error || '').toLowerCase();
    return [
        result?.code === 'instant_signup_disabled',
        result?.code === 'instant_signup_domain_not_allowed',
        result?.code === 'instant_signup_unavailable',
        // Network error khi gọi edge function → fallback sang Supabase Auth REST
        // (edge function unreachable nhưng Auth REST có thể vẫn hoạt động)
        result?.code === 'network_error',
        loweredError.includes('instant signup'),
        loweredError.includes('unexpected response from signup service'),
        loweredError.includes('failed to fetch'),
    ].some(Boolean);
}

async function registerEmailWithoutConfirmation({ email, password, fullName } = {}) {
    try {
        const response = await fetch(`${SUPABASE_URL}/functions/v1/${INSTANT_EMAIL_REGISTER_FUNCTION}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_AUTH_KEY,
                'Authorization': `Bearer ${SUPABASE_AUTH_KEY}`,
            },
            body: JSON.stringify({
                email,
                password,
                fullName: fullName || '',
            }),
        });

        const { data, rawText } = await _readResponsePayload(response);
        if (!response.ok || data?.error) {
            const errorText = typeof data?.error === 'string' ? data.error : '';
            const statusError = _buildHttpStatusError(response, rawText);
            const errMsg = data?.error_description
                || data?.message
                || data?.msg
                || errorText
                || statusError.errMsg
                || 'Đăng ký thất bại.';
            const errCode = data?.error_code || data?.code || statusError.errCode || '';
            const mappedError = await _mapRegisterError(email, errCode, errMsg);
            return { ...mappedError, code: errCode };
        }

        return {
            success: true,
            user: data?.user || null,
        };
    } catch (error) {
        console.error('[AUTH-EMAIL] registerEmailWithoutConfirmation exception:', error);
        return await _buildAuthNetworkError(error);
    }
}

async function registerEmailWithConfirmation({ email, password, fullName } = {}) {
    try {
        const response = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_AUTH_KEY,
            },
            body: JSON.stringify({
                email,
                password,
                data: { full_name: fullName || '' },
            }),
        });

        const { data, rawText } = await _readResponsePayload(response);

        if (!response.ok || data.error) {
            const errorText = typeof data.error === 'string' ? data.error : '';
            const errMsg = data.error_description || data.message || data.msg || errorText || rawText || 'Đăng ký thất bại.';
            const errCode = data.error_code || data.code || '';
            if (errCode === 'over_email_send_rate_limit') {
                // User có thể đã được tạo nhưng email xác nhận không gửi được
                // → Thử đăng nhập trực tiếp luôn (auto-confirm workaround)
                console.warn('[Fitly] Email rate limit hit, attempting direct login as fallback...');
                try {
                    const loginResult = await handleEmailLogin({ email, password });
                    if (loginResult?.success) {
                        log('[Fitly] Fallback login after rate limit succeeded');
                        return loginResult;
                    }
                } catch (loginErr) {
                    console.warn('[Fitly] Fallback login failed:', loginErr);
                }
                return { success: false, error: await getT('system_busy') };
            }

            console.error('[Fitly] Register API error:', { errCode, errMsg, status: response.status });
            return await _mapRegisterError(email, errCode, errMsg);
        }

        // STEP 4: Kiểm tra xem cần xác nhận email không
        // Supabase trả về identities=[] nếu email đã tồn tại (ví dụ đã login Google) hoặc để chống email enumeration
        const userObj = data.user || data;
        if (userObj.identities && userObj.identities.length === 0) {
            const oauthHint = await checkEmailOAuthProvider(email);
            if (oauthHint) {
                return { success: false, error: await getT('email_exists_oauth', { provider: oauthHint }) };
            }
            return { success: false, error: await getT('email_exists_login') };
        }

        // STEP 5: Nếu có access_token → Supabase auto-confirm đã bật → đăng nhập luôn
        if (data.access_token) {
            // Lưu user data only — Supabase client quản lý fitly-auth-token qua setSession()
            await chrome.storage.local.set({ user: data.user });
            // Sync session vào Supabase client để refresh hoạt động đúng
            try {
                await supabase.auth.setSession({
                    access_token: data.access_token,
                    refresh_token: data.refresh_token,
                });
            } catch (_) { /* non-fatal */ }

            const profileData = await fetchProfileFromSupabase(data.access_token);
            log('[Fitly] Email register auto-confirmed, logged in:', email);
            return {
                success: true,
                needsVerification: false,
                email,
                authenticated: true,
                user: data.user,
                profile: profileData?.profile || { email: data.user?.email, gems_balance: 100 },
                gemsBalance: profileData?.profile?.gems_balance || 100,
            };
        }

        const needsVerification = !data.user?.email_confirmed_at;

        log('[Fitly] Email register success:', email, '| needsVerification:', needsVerification);

        // STEP 6: Nếu Supabase không yêu cầu xác nhận email (auto-confirm ON), lưu user data
        if (!needsVerification && data.access_token) {
            await chrome.storage.local.set({ user: data.user });
        }

        return {
            success: true,
            needsVerification,
            email,
        };
    } catch (error) {
        console.error('[AUTH-EMAIL] registerEmailWithConfirmation exception:', error);
        return await _buildAuthNetworkError(error);
    }
}

/**
 * handleEmailLogin - Đăng nhập bằng email + password qua Supabase REST API
 * Input: { email, password }
 * Output: { success, user, profile } hoặc { success: false, error }
 */
export async function handleEmailLogin({ email, password } = {}) {
    log('[AUTH-EMAIL] handleEmailLogin START');
    log('[AUTH-EMAIL] Timestamp:', new Date().toISOString());
    try {
        // STEP 1: Validate input
        if (!email || !password) {
            log('[AUTH-EMAIL] Validation failed: missing email or password');
            return { success: false, error: await getT('enter_email_password') };
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            log('[AUTH-EMAIL] Validation failed: invalid email format');
            return { success: false, error: await getT('invalid_email') };
        }

        // STEP 2: Gọi Supabase Auth REST API
        log('[AUTH-EMAIL] Calling Supabase Auth REST API...');
        const apiStart = Date.now();
        const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_AUTH_KEY,
            },
            body: JSON.stringify({ email, password }),
        });
        const apiTime = Date.now() - apiStart;
        log('[AUTH-EMAIL] API response in', apiTime, 'ms | status:', response.status);

        const data = await response.json();

        // STEP 3: Handle errors
        if (!response.ok || data.error) {
            const errorText = typeof data.error === 'string' ? data.error : '';
            const errMsg = data.error_description || data.message || data.msg || errorText || 'Đăng nhập thất bại.';
            const errCode = data.error_code || data.code || '';
            console.error('[AUTH-EMAIL] ❌ Login failed:', { errCode, errMsg, status: response.status });
            // Map lỗi Supabase sang tiếng Việt
            if (errMsg.includes('Invalid login credentials') || errCode === 'invalid_credentials') {
                const oauthHint = await checkEmailOAuthProvider(email);
                if (oauthHint) {
                    return { success: false, error: await getT('email_exists_oauth', { provider: oauthHint }) };
                }
                return { success: false, error: await getT('wrong_email_password') };
            }
            if (errMsg.includes('Email not confirmed') || errCode === 'email_not_confirmed') {
                return { success: false, error: await getT('confirm_email_first') };
            }
            if (errCode === 'email_address_invalid' || errMsg.includes('is invalid')) {
                return { success: false, error: await getT('invalid_email_format') };
            }
            if (errCode === 'over_request_rate_limit' || errMsg.includes('Too many requests')) {
                return { success: false, error: await getT('rate_limit_error') };
            }
            return { success: false, error: errMsg };
        }

        // STEP 4: Lưu user data (non-auth) vào chrome.storage.local
        // NOTE: KHÔNG ghi fitly-auth-token trực tiếp — Supabase client là single writer
        // qua ChromeStorageAdapter. Manual write gây dual-write conflict → session corrupt khi SW restart.
        const expiresAtMs = data.expires_at ? data.expires_at * 1000 : Date.now() + 3600000;
        const ttl = Math.floor((expiresAtMs - Date.now()) / 1000);
        log('[AUTH-EMAIL] ✅ Login success! userId:', data.user?.id, '| TTL:', ttl, 's');
        await chrome.storage.local.set({ user: data.user });
        log('[AUTH-EMAIL] User data saved');

        // STEP 4b: Đồng bộ session vào Supabase client in-memory state.
        // CRITICAL: Nếu không gọi setSession(), Supabase client sẽ không biết về session mới.
        // Mọi lần gọi refreshSession() tiếp theo sẽ fail với "Auth session missing!"
        log('[AUTH-EMAIL] Calling supabase.auth.setSession()...');
        try {
            const { error: setErr } = await supabase.auth.setSession({
                access_token: data.access_token,
                refresh_token: data.refresh_token,
            });
            if (setErr) {
                console.warn('[AUTH-EMAIL] setSession warning:', setErr.message);
            } else {
                log('[AUTH-EMAIL] ✅ Supabase client session set successfully');
            }
        } catch (setErr) {
            console.warn('[AUTH-EMAIL] setSession exception (non-fatal):', setErr.message);
        }

        // STEP 5: Đồng bộ profile
        log('[AUTH-EMAIL] Fetching profile from Supabase...');
        const profileData = await fetchProfileFromSupabase(data.access_token);
        log('[AUTH-EMAIL] Profile result:', profileData ? 'GOT PROFILE' : 'NO PROFILE');
        log('[AUTH-EMAIL] gems_balance:', profileData?.profile?.gems_balance || 0);

        log('[Fitly] Email login success:', data.user?.email);
        log('[AUTH-EMAIL] handleEmailLogin END (success)');
        return {
            success: true,
            authenticated: true,
            user: data.user,
            profile: profileData?.profile || { email: data.user?.email, gems_balance: 0 },
            gemsBalance: profileData?.profile?.gems_balance || 0,
        };
    } catch (error) {
        console.error('[AUTH-EMAIL] ❌ Exception:', error.message);
        console.error('[AUTH-EMAIL] Stack:', error.stack);
        log('[AUTH-EMAIL] handleEmailLogin END (error)');
        return { success: false, error: await getT('auth_network_error') };
    }
}

/**
 * handleEmailRegister - Đăng ký tài khoản mới qua Supabase REST API
 * Input: { email, password, fullName, sendConfirmationEmail }
 * Output: { success, needsVerification } hoặc { success: false, error }
 */
export async function handleEmailRegister({ email, password, fullName, sendConfirmationEmail = true } = {}) {
    try {
        // STEP 1: Validate input
        if (!email || !password) {
            return { success: false, error: await getT('enter_email_password') };
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return { success: false, error: await getT('invalid_email_format') };
        }

        if (password.length < 6) {
            return { success: false, error: await getT('password_too_short') };
        }

        // [Domain:Auth] STEP 2 — Nếu user bỏ chọn "Gửi email xác nhận", thử instant signup
        // trước rồi fallback sang confirmation flow. Nhưng KHÔNG chạy 2 sequential fetch
        // vì tổng thời gian có thể khiến SW bị kill → message port đóng → sidebar nhận
        // "Connection error". Thay vào đó, gọi trực tiếp confirmation flow khi fallback
        // cần thiết, vì nó nhanh hơn (chỉ 1 fetch).
        if (sendConfirmationEmail === false) {
            const createResult = await registerEmailWithoutConfirmation({ email, password, fullName });
            if (!createResult?.success) {
                if (_shouldFallbackToConfirmation(createResult)) {
                    console.warn('[AUTH-EMAIL] Instant signup unavailable, falling back to confirmation flow');
                    return await registerEmailWithConfirmation({ email, password, fullName });
                }
                return { success: false, error: createResult.error || await getT('register_failed') };
            }

            const loginResult = await handleEmailLogin({ email, password });
            if (loginResult?.success) {
                log('[Fitly] Instant email register success:', email);
                return {
                    ...loginResult,
                    success: true,
                    authenticated: true,
                    needsVerification: false,
                    email,
                    registeredWithoutConfirmation: true,
                };
            }

            return {
                success: false,
                error: loginResult?.error || await getT('register_created_login_failed', {
                    default: 'Tài khoản đã được tạo nhưng chưa thể đăng nhập ngay. Vui lòng thử đăng nhập lại.',
                }),
            };
        }

        return await registerEmailWithConfirmation({ email, password, fullName });
    } catch (error) {
        console.error('[Fitly] handleEmailRegister error:', error);
        return { success: false, error: await getT('auth_network_error') };
    }
}
