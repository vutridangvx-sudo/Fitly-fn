/**
 * File: cancel-tryon/index.ts
 * Purpose: Cancel an in-flight try-on, stop the provider job, and refund gems once.
 * Layer: Application
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { cancelPrediction } from '../lib/replicate_client.ts'
import { createCorsHeaders } from '../lib/security_headers.ts'

function isUserCancelledMessage(message: unknown): boolean {
  return typeof message === 'string' && message.startsWith('USER_CANCELLED')
}

async function fetchCurrentBalance(
  client: any,
  userId: string,
): Promise<number> {
  const { data: profile } = await client
    .from('profiles')
    .select('gems_balance')
    .eq('id', userId)
    .single()

  return profile?.gems_balance || 0
}

serve(async (req: Request) => {
  const origin = req.headers.get('Origin')
  const corsHeaders = createCorsHeaders(origin)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    const xUserToken = req.headers.get('X-User-Token')
    const tokenPart = xUserToken || authHeader?.replace('Bearer ', '') || ''

    if (!tokenPart) {
      return new Response(JSON.stringify({ error: 'UNAUTHORIZED', message: 'Missing authorization token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // @ts-ignore: Deno runtime API
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    // @ts-ignore: Deno runtime API
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    // @ts-ignore: Deno runtime API
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${tokenPart}` } },
    })
    const serviceClient = createClient(supabaseUrl, serviceRoleKey)

    const { data: { user }, error: authError } = await userClient.auth.getUser(tokenPart)
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'UNAUTHORIZED', message: authError?.message || 'Invalid token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json().catch(() => ({}))
    const tryonId = typeof body.tryon_id === 'string' ? body.tryon_id.trim() : ''
    if (!tryonId) {
      return new Response(JSON.stringify({ error: 'INVALID_REQUEST', message: 'Missing tryon_id' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: tryonRecord, error: tryonError } = await userClient
      .from('tryon_history')
      .select('id, status, gems_used, replicate_prediction_id, error_message')
      .eq('id', tryonId)
      .single()

    if (tryonError || !tryonRecord) {
      return new Response(JSON.stringify({ error: 'TRYON_NOT_FOUND', message: 'Try-on record not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const currentBalance = await fetchCurrentBalance(userClient, user.id)

    if (tryonRecord.status === 'completed') {
      return new Response(JSON.stringify({
        tryon_id: tryonId,
        status: 'completed',
        refunded: false,
        already_finished: true,
        gems_remaining: currentBalance,
        message: 'Ảnh đã hoàn tất nên không thể dừng nữa.',
      }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (tryonRecord.status === 'failed') {
      return new Response(JSON.stringify({
        tryon_id: tryonId,
        status: 'failed',
        refunded: isUserCancelledMessage(tryonRecord.error_message),
        already_finished: true,
        gems_remaining: currentBalance,
        message: isUserCancelledMessage(tryonRecord.error_message)
          ? 'Lần thử này đã được dừng trước đó.'
          : 'Lần thử này đã kết thúc trước khi có thể dừng.',
      }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (tryonRecord.replicate_prediction_id) {
      try {
        await cancelPrediction(tryonRecord.replicate_prediction_id)
      } catch (cancelError) {
        console.warn('[cancel-tryon] Replicate cancellation failed:', cancelError)
      }
    }

    const cancelledAt = new Date().toISOString()
    const { data: transitioned, error: transitionError } = await serviceClient
      .from('tryon_history')
      .update({
        status: 'failed',
        error_message: 'USER_CANCELLED: User cancelled try-on',
        completed_at: cancelledAt,
      })
      .eq('id', tryonId)
      .eq('user_id', user.id)
      .eq('status', 'processing')
      .select('id')
      .maybeSingle()

    if (transitionError && transitionError.code !== 'PGRST116') {
      console.error('[cancel-tryon] Failed to transition try-on:', transitionError)
    }

    let refunded = false
    let gemsRemaining = currentBalance

    if (transitioned?.id) {
      const { data: newBalance, error: refundError } = await serviceClient.rpc('refund_gems_atomic', {
        p_user_id: user.id,
        p_amount: tryonRecord.gems_used,
        p_tryon_id: tryonId,
      })

      if (refundError) {
        console.error('[cancel-tryon] Failed to refund cancelled try-on:', refundError)
        gemsRemaining = await fetchCurrentBalance(userClient, user.id)
      } else {
        refunded = true
        gemsRemaining = typeof newBalance === 'number' ? newBalance : await fetchCurrentBalance(userClient, user.id)
      }
    } else {
      gemsRemaining = await fetchCurrentBalance(userClient, user.id)
    }

    return new Response(JSON.stringify({
      tryon_id: tryonId,
      status: 'cancelled',
      refunded,
      gems_remaining: gemsRemaining,
      message: 'Đã dừng thử đồ. Token không bị trừ.',
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    console.error('[cancel-tryon] Unexpected error:', error)
    return new Response(JSON.stringify({
      error: 'INTERNAL_ERROR',
      message: error instanceof Error ? error.message : 'Unexpected cancel error',
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
