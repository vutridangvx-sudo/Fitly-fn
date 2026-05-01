/**
 * File: polar-webhook/index.ts
 * Purpose: Nhận webhook từ Polar để nạp Gems cho người dùng sau khi thanh toán thành công
 * Layer: Application
 *
 * Flow:
 * 1. Xác thực webhook theo Standard Webhooks.
 * 2. Chỉ xử lý event `order.paid`.
 * 3. Resolve user/package từ metadata hoặc product mapping.
 * 4. Bỏ qua delivery trùng và cộng gems đúng một lần.
 */

// @ts-nocheck — Deno runtime file: deno.land và Deno.env không được VS Code TS server nhận dạng

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { Webhook } from 'npm:standardwebhooks'

import { createCorsHeaders } from '../lib/security_headers.ts'
import { getDecryptedKey } from '../lib/crypto_vault.ts'
import { extractPolarOrderContext } from '../lib/polar.ts'

async function findGemPackageForOrder(supabaseAdmin: ReturnType<typeof createClient>, orderContext: ReturnType<typeof extractPolarOrderContext>) {
  const lookupStrategies = [
    ['id', orderContext.packageId],
    ['gateway_product_id', orderContext.productId],
    ['gateway_price_id', orderContext.productPriceId],
  ] as const

  for (const [column, value] of lookupStrategies) {
    if (!value) continue

    const { data, error } = await supabaseAdmin
      .from('gem_packages')
      .select('id, name, gems, gateway_product_id, gateway_price_id')
      .eq(column, value)
      .maybeSingle()

    if (error) {
      console.warn(`[polar-webhook] Package lookup failed on ${column}:`, error.message)
      continue
    }

    if (data) {
      return data
    }
  }

  if (orderContext.gems) {
    return {
      id: orderContext.packageId,
      name: orderContext.packageName || 'Polar purchase',
      gems: orderContext.gems,
      gateway_product_id: orderContext.productId,
      gateway_price_id: orderContext.productPriceId,
    }
  }

  return null
}

serve(async (req) => {
  const origin = req.headers.get('Origin')
  const corsHeaders = createCorsHeaders(origin)
  corsHeaders['Access-Control-Allow-Headers'] += ', webhook-id, webhook-signature, webhook-timestamp'

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const payloadText = await req.text()

    let webhookSecret: string | null = null
    try {
      webhookSecret = await getDecryptedKey('polar_webhook')
    } catch (err) {
      console.warn('[polar-webhook] DB key read failed, trying env fallback:', err)
    }
    if (!webhookSecret) {
      webhookSecret = Deno.env.get('POLAR_WEBHOOK_SECRET') || null
    }

    const webhookId = req.headers.get('webhook-id')
    const webhookSignature = req.headers.get('webhook-signature')
    const webhookTimestamp = req.headers.get('webhook-timestamp')

    if (!webhookSecret || !webhookId || !webhookSignature || !webhookTimestamp) {
      console.error('[polar-webhook] Missing secret or Standard Webhooks headers')
      return new Response('Invalid webhook configuration', { status: 400 })
    }

    try {
      // The standardwebhooks library expects a base64-encoded secret.
      const verifier = new Webhook(btoa(webhookSecret))
      verifier.verify(payloadText, {
        'webhook-id': webhookId,
        'webhook-signature': webhookSignature,
        'webhook-timestamp': webhookTimestamp,
      })
    } catch (error) {
      console.error('[polar-webhook] Invalid webhook signature:', error)
      return new Response('Invalid signature', { status: 401 })
    }

    const payload = JSON.parse(payloadText)
    if (payload.type !== 'order.paid') {
      return new Response(JSON.stringify({ received: true, ignored: payload.type }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const orderContext = extractPolarOrderContext(payload.data)
    if (!orderContext.orderId || !orderContext.userId) {
      console.error('[polar-webhook] Missing orderId or userId:', payload.data)
      return new Response('Missing order data', { status: 400 })
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    const { data: existingTransaction, error: duplicateCheckError } = await supabaseAdmin
      .from('gem_transactions')
      .select('id')
      .eq('gateway_provider', 'polar')
      .eq('gateway_transaction_id', orderContext.orderId)
      .eq('type', 'purchase')
      .maybeSingle()

    if (duplicateCheckError) {
      console.warn('[polar-webhook] Duplicate check warning:', duplicateCheckError.message)
    }

    if (existingTransaction) {
      return new Response(JSON.stringify({ received: true, duplicate: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const gemPackage = await findGemPackageForOrder(supabaseAdmin, orderContext)
    if (!gemPackage?.gems) {
      console.error('[polar-webhook] Could not resolve gem package:', orderContext)
      return new Response('Package not found', { status: 400 })
    }

    const description = `Polar purchase: ${gemPackage.name || orderContext.packageName || 'Gem package'}`
    const { error: rpcError } = await supabaseAdmin.rpc('add_gems', {
      p_user_id: orderContext.userId,
      p_amount: gemPackage.gems,
      p_description: description,
      p_transaction_type: 'purchase',
      p_gateway_transaction_id: orderContext.orderId,
      p_gateway_provider: 'polar',
    })

    if (rpcError) {
      if (rpcError.code === '23505') {
        return new Response(JSON.stringify({ received: true, duplicate: true }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      console.error('[polar-webhook] Error adding gems:', rpcError)
      return new Response('Database error', { status: 500 })
    }

    return new Response(JSON.stringify({
      received: true,
      order_id: orderContext.orderId,
      package_id: gemPackage.id || orderContext.packageId || null,
      gems_added: gemPackage.gems,
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error: unknown) {
    const err = error as Error
    console.error('[polar-webhook] Unhandled error:', err.message)
    return new Response('Webhook handling failed', { status: 500 })
  }
})
