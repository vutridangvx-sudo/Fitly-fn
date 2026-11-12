/**
 * File: check-and-deduct-gems/index.ts
 * Purpose: Kiểm tra balance và trừ gems atomically cho bất kỳ action nào
 * Layer: Application
 *
 * Data Contract:
 * - Input:  { action: string, gem_cost?: number }
 * - Output: { success: boolean, balance_before: number, balance_after: number, cost: number }
 *
 * Flow:
 * 1. Validate JWT → extract user_id
 * 2. Lookup gem_cost từ gem_costs table (hoặc dùng override)
 * 3. Check balance >= cost
 * 4. Deduct atomically via deduct_gems_atomic RPC (RPC tự ghi gem_transactions)
 * 5. Return result
 *
 * Security Note:
 * - gem_cost override chỉ chấp nhận khi <= giá trong DB (không cho user tự giảm giá)
 * - Atomic transaction ngăn race condition
 */

// @ts-nocheck — Deno runtime file

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { createCorsHeaders } from '../lib/security_headers.ts'

interface DeductRequest {
  action: string    // 'tryon' | 'outfit_transfer' | 'edit_result' | 'analyze_outfit' | 'add_wardrobe'
  gem_cost?: number // Optional override (must be >= DB cost)
}

serve(async (req) => {
  const origin = req.headers.get('Origin');
  const corsHeaders = createCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // 1. Validate JWT
    const xUserToken = req.headers.get('X-User-Token')
    const authHeader = req.headers.get('Authorization')
    const tokenPart = xUserToken || authHeader?.replace('Bearer ', '') || ''

    if (!tokenPart) {
      return new Response(JSON.stringify({ error: 'Missing authorization' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${tokenPart}` } },
    })
    const serviceClient = createClient(supabaseUrl, serviceRoleKey)

    const { data: { user }, error: authError } = await userClient.auth.getUser(tokenPart)
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // 2. Parse request
    const body: DeductRequest = await req.json()
    const { action, gem_cost: costOverride } = body

    if (!action) {
      return new Response(JSON.stringify({ error: 'Missing action' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // 3. Lookup gem cost from gem_costs table
    const { data: costConfig, error: costError } = await serviceClient
      .from('gem_costs')
      .select('gem_cost')
      .eq('feature_name', action)
      .eq('is_active', true)
      .single()

    if (costError || !costConfig) {
      console.error(`[check-and-deduct-gems] Unknown action: ${action}`, costError)
      return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Use DB cost, or override only if >= DB cost (prevent user lowering price)
    const gemCost = (costOverride && costOverride >= costConfig.gem_cost)
      ? costOverride
      : costConfig.gem_cost

    // 4. Check balance
    const { data: profile } = await userClient
      .from('profiles')
      .select('gems_balance')
      .eq('id', user.id)
      .single()

    if (!profile) {
      return new Response(JSON.stringify({ error: 'Profile not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    if (profile.gems_balance < gemCost) {
      return new Response(JSON.stringify({
        error: 'INSUFFICIENT_GEMS',
        message: `Không đủ gems. Cần ${gemCost}, hiện có ${profile.gems_balance}.`,
        gems_balance: profile.gems_balance,
        gems_required: gemCost,
      }), { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // 5. Deduct gems atomically
    const { data: newBalance, error: deductError } = await serviceClient.rpc('deduct_gems_atomic', {
      p_user_id: user.id,
      p_amount: gemCost,
      p_tryon_id: null,
    })

    if (deductError) {
      console.error('[check-and-deduct-gems] Deduct error:', deductError)
      return new Response(JSON.stringify({ error: 'GEM_DEDUCTION_FAILED' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // deduct_gems_atomic đã ghi gem_transactions — không ghi thêm (tránh sổ cái bị trừ 2 lần)

    console.log(`[check-and-deduct-gems] ✅ ${action}: ${gemCost} gems deducted for user ${user.id}`)

    return new Response(JSON.stringify({
      success: true,
      action,
      cost: gemCost,
      balance_before: profile.gems_balance,
      balance_after: typeof newBalance === 'number' ? newBalance : profile.gems_balance - gemCost,
    }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (error) {
    console.error('[check-and-deduct-gems] Unexpected error:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
