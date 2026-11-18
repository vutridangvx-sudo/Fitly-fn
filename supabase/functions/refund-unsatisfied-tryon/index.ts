/**
 * File: refund-unsatisfied-tryon/index.ts
 * Purpose: Hoàn gem khi user bấm "Không hài lòng" — toàn bộ rule kiểm tra ở server
 * Layer: Application
 * Domain: Gems / Refund
 * Deps: migrations/021_harden_gem_security.sql (refund_unsatisfied_tryon RPC), lib/security_headers.ts
 *
 * Data Contract:
 * - Input:  { tryon_id: UUID, reason?: string }
 * - Output: { success: true, tryon_id, refunded_amount, gems_remaining }
 *         | { success: false, error: REFUND_* code, message, gems_remaining? }
 *
 * Security Note:
 * - Client KHÔNG gửi số gem; server hoàn đúng gems_used của try-on.
 * - 1 lần / try-on, trong 24h, tối đa 3 lần / 24h / user (enforced trong SQL, atomic).
 * - RPC chỉ service_role gọi được (REVOKE khỏi anon/authenticated).
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { createCorsHeaders } from '../lib/security_headers.ts'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const REFUND_ERRORS: Record<string, { status: number; message: string }> = {
  REFUND_TRYON_NOT_FOUND: { status: 404, message: 'Không tìm thấy lần thử đồ này.' },
  REFUND_ALREADY_REFUNDED: { status: 409, message: 'Lần thử đồ này đã được hoàn gem trước đó.' },
  REFUND_NOT_ELIGIBLE: { status: 409, message: 'Chỉ có thể hoàn gem cho kết quả đã hoàn tất.' },
  REFUND_NOTHING_TO_REFUND: { status: 409, message: 'Lần thử đồ này không bị trừ gem.' },
  REFUND_WINDOW_EXPIRED: { status: 409, message: 'Đã quá thời hạn 24 giờ để yêu cầu hoàn gem.' },
  REFUND_DAILY_LIMIT: { status: 429, message: 'Bạn đã đạt giới hạn hoàn gem trong 24 giờ.' },
  REFUND_USER_NOT_FOUND: { status: 404, message: 'Không tìm thấy tài khoản.' },
  REFUND_INVALID_INPUT: { status: 400, message: 'Yêu cầu hoàn gem không hợp lệ.' },
}

function json(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function resolveRefundErrorCode(message: unknown): string | null {
  if (typeof message !== 'string') return null
  const code = Object.keys(REFUND_ERRORS).find((key) => message.includes(key))
  if (code) return code
  // Unique index idx_gem_tx_unsatisfied_refund_once
  if (message.includes('idx_gem_tx_unsatisfied_refund_once')) return 'REFUND_ALREADY_REFUNDED'
  return null
}

serve(async (req: Request) => {
  const corsHeaders = createCorsHeaders(req.headers.get('Origin'))

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ success: false, error: 'METHOD_NOT_ALLOWED' }, 405, corsHeaders)
  }

  try {
    const xUserToken = req.headers.get('X-User-Token')
    const authHeader = req.headers.get('Authorization')
    const tokenPart = xUserToken || authHeader?.replace('Bearer ', '') || ''
    if (!tokenPart) {
      return json({ success: false, error: 'UNAUTHORIZED', message: 'Missing authorization token' }, 401, corsHeaders)
    }

    // @ts-ignore: Deno runtime API
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    // @ts-ignore: Deno runtime API
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: { user }, error: authError } = await serviceClient.auth.getUser(tokenPart)
    if (authError || !user) {
      return json({ success: false, error: 'UNAUTHORIZED', message: 'Invalid token' }, 401, corsHeaders)
    }

    const body = await req.json().catch(() => ({}))
    const tryonId = typeof body?.tryon_id === 'string' ? body.tryon_id.trim() : ''
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : null

    if (!UUID_REGEX.test(tryonId)) {
      return json({ success: false, error: 'REFUND_INVALID_INPUT', message: REFUND_ERRORS.REFUND_INVALID_INPUT.message }, 400, corsHeaders)
    }

    const { data, error: rpcError } = await serviceClient.rpc('refund_unsatisfied_tryon', {
      p_user_id: user.id,
      p_tryon_id: tryonId,
      p_reason: reason,
    })

    if (rpcError) {
      const code = resolveRefundErrorCode(rpcError.message)
      const { data: profile } = await serviceClient
        .from('profiles')
        .select('gems_balance')
        .eq('id', user.id)
        .maybeSingle()

      if (code) {
        const { status, message } = REFUND_ERRORS[code]
        return json({ success: false, error: code, message, gems_remaining: profile?.gems_balance ?? null }, status, corsHeaders)
      }

      console.error('[refund-unsatisfied-tryon] RPC failed:', rpcError)
      return json({ success: false, error: 'REFUND_FAILED', message: 'Không thể hoàn gem lúc này.' }, 500, corsHeaders)
    }

    const row = Array.isArray(data) ? data[0] : data
    console.log(`[refund-unsatisfied-tryon] ✅ user=${user.id} tryon=${tryonId} amount=${row?.refunded_amount}`)

    return json({
      success: true,
      tryon_id: tryonId,
      refunded_amount: row?.refunded_amount ?? 0,
      gems_remaining: row?.new_balance ?? null,
    }, 200, corsHeaders)
  } catch (error) {
    console.error('[refund-unsatisfied-tryon] Unexpected error:', error)
    return json({ success: false, error: 'INTERNAL_ERROR', message: 'Unexpected refund error' }, 500, corsHeaders)
  }
})
