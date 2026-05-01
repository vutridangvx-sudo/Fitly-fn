/**
 * File: register-email-user/index.ts
 * Purpose: Optional instant email signup path without sending confirmation email.
 * Layer: Application
 *
 * Security:
 * - Disabled by default via ALLOW_INSTANT_EMAIL_SIGNUP=false
 * - Uses service_role on the server only; never expose that key to the client
 * - Optional domain allowlist via INSTANT_EMAIL_SIGNUP_ALLOWED_DOMAINS
 * - Lightweight in-memory rate limiting per IP/email fingerprint
 *
 * Warning:
 * Enabling instant signup removes proof-of-email ownership for this path.
 * Only enable it if that tradeoff is intentional for your product.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { createCorsHeaders } from '../lib/security_headers.ts'
import { checkRateLimit, createRateLimitHeaders } from '../lib/rate_limiter.ts'

const RATE_LIMIT_MAX_REQUESTS = 5
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000

function jsonResponse(
    body: Record<string, unknown>,
    status: number,
    corsHeaders: Record<string, string>,
    extraHeaders: Headers = new Headers(),
) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...corsHeaders,
            ...Object.fromEntries(extraHeaders.entries()),
            'Content-Type': 'application/json',
        },
    })
}

function getRequestFingerprint(req: Request, email: string) {
    const forwardedFor = req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || ''
    const ip = forwardedFor.split(',')[0]?.trim()
    return ip || email.toLowerCase()
}

function getAllowedDomains() {
    const raw = Deno.env.get('INSTANT_EMAIL_SIGNUP_ALLOWED_DOMAINS') || ''
    return raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)
}

Deno.serve(async (req: Request) => {
    const origin = req.headers.get('origin')
    const corsHeaders = createCorsHeaders(origin)

    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    if (req.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders)
    }

    if ((Deno.env.get('ALLOW_INSTANT_EMAIL_SIGNUP') || '').toLowerCase() !== 'true') {
        return jsonResponse({
            error: 'Instant signup is disabled',
            code: 'instant_signup_disabled',
        }, 403, corsHeaders)
    }

    try {
        const body = await req.json().catch(() => ({}))
        const email = typeof body?.email === 'string' ? body.email.trim() : ''
        const password = typeof body?.password === 'string' ? body.password : ''
        const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : ''

        if (!email || !password) {
            return jsonResponse({
                error: 'Missing email or password',
                code: 'validation_failed',
            }, 400, corsHeaders)
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
        if (!emailRegex.test(email)) {
            return jsonResponse({
                error: 'Email is invalid',
                code: 'email_address_invalid',
            }, 400, corsHeaders)
        }

        if (password.length < 6) {
            return jsonResponse({
                error: 'Password should be at least 6 characters',
                code: 'weak_password',
            }, 400, corsHeaders)
        }

        const allowedDomains = getAllowedDomains()
        if (allowedDomains.length > 0) {
            const domain = email.split('@')[1]?.toLowerCase() || ''
            if (!allowedDomains.includes(domain)) {
                return jsonResponse({
                    error: 'Email domain is not allowed for instant signup',
                    code: 'instant_signup_domain_not_allowed',
                }, 403, corsHeaders)
            }
        }

        const rateLimitKey = `instant-signup:${getRequestFingerprint(req, email)}`
        const rateLimitResult = checkRateLimit(rateLimitKey, RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS)
        const rateLimitHeaders = createRateLimitHeaders(rateLimitResult, RATE_LIMIT_MAX_REQUESTS)
        if (!rateLimitResult.allowed) {
            return jsonResponse({
                error: 'Too many instant signup attempts',
                code: 'rate_limited',
                retry_after: rateLimitResult.retryAfter || 60,
            }, 429, corsHeaders, rateLimitHeaders)
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL')
        const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
        if (!supabaseUrl || !serviceRoleKey) {
            return jsonResponse({
                error: 'Server is not configured for instant signup',
                code: 'instant_signup_disabled',
            }, 500, corsHeaders, rateLimitHeaders)
        }

        const adminClient = createClient(supabaseUrl, serviceRoleKey, {
            auth: {
                autoRefreshToken: false,
                persistSession: false,
            },
        })

        const { data, error } = await adminClient.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: fullName ? { full_name: fullName } : undefined,
        })

        if (error) {
            const status = /already/i.test(error.message) ? 409 : 400
            return jsonResponse({
                error: error.message,
                code: error.code || '',
            }, status, corsHeaders, rateLimitHeaders)
        }

        if (!data?.user) {
            return jsonResponse({
                error: 'User was not created',
                code: 'instant_signup_failed',
            }, 500, corsHeaders, rateLimitHeaders)
        }

        return jsonResponse({
            success: true,
            user: {
                id: data.user.id,
                email: data.user.email,
                email_confirmed_at: data.user.email_confirmed_at,
            },
        }, 200, corsHeaders, rateLimitHeaders)
    } catch (error) {
        console.error('[register-email-user] Error:', error)
        return jsonResponse({
            error: error instanceof Error ? error.message : 'Internal server error',
        }, 500, corsHeaders)
    }
})
