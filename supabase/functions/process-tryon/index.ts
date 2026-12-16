/**
 * File: process-tryon/index.ts
 * Purpose: Virtual try-on orchestrator — auth, rate limit, prompt, AI call, persist
 * Layer: Application (Orchestrator)
 * Runtime: Deno (Supabase Edge Functions) — IDE may show errors for Deno-specific APIs
 *
 * Refactored: Replicate API logic → lib/replicate_executor.ts
 *             OpenRouter API logic → lib/openrouter_executor.ts
 *             Input processing → lib/input_processor.ts
 */

// @ts-ignore: Deno runtime import — not resolvable by IDE TypeScript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
// @ts-ignore: Deno runtime import — not resolvable by IDE TypeScript
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
// Pipeline 4 tầng removed — using direct prompt approach (reference: remix-of-style-try-on)
import { buildIsolatedEditPrompt, buildIsolatedEditPromptWithReference, type EditHeadwearMode, type EditScope } from '../lib/edit_prompt_builder.ts'
import type { OcclusionInfo, OcclusionLevel } from '../lib/prompt_engine/PersonDescriber.ts'
import type { OcclusionLevelParam } from '../lib/identity_lock_guard.ts'
// extractOutfitDescription no longer used — switched to direct 2-image approach
// import { extractOutfitDescription } from '../lib/outfit_description_extractor.ts'

import { createCorsHeaders } from '../lib/security_headers.ts'
import { getDecryptedKey } from '../lib/crypto_vault.ts'

// Extracted shared modules
import {
  createReplicatePrediction,
  pollReplicatePrediction,
  extractResultUrl,
  REPLICATE_MODEL,
  type ReplicateInput,
  type ReplicatePrediction,
} from '../lib/replicate_executor.ts'
import {
  callOpenRouterWithRetry,
  OPENROUTER_MODEL,
  type OpenRouterContentPart,
} from '../lib/openrouter_executor.ts'
import {
  refineIdentityLock,
  verifyIdentityLock,
} from '../lib/identity_lock_guard.ts'
import { maybeExtractGarment } from '../lib/garment_extractor.ts'
import {
  checkGarmentFidelity,
  type GarmentFidelityGuardResult,
} from '../lib/garment_fidelity_guard.ts'
import { detectErrorImage } from '../lib/error_image_detector.ts'
import { checkContentSafety } from '../lib/content_safety_guard.ts'
import {
  sanitizeInput,
  generateCacheKey,
  uploadBase64ToStorage,
  uploadUrlToStorage,
} from '../lib/input_processor.ts'
import {
  inferClothingMetadata,
  mergeClothingMetadata,
  normalizeFitIntent,
  normalizeMetadataText,
  shouldInferClothingMetadata,
} from '../lib/clothing_metadata_inference.ts'

// Prompt builders — direct approach (no Pipeline intermediary)
import type { ClothingItem } from '../lib/legacy_prompt_builder.ts'
import {
  buildCopyOutfitContentParts,
  buildDirectOutfitTransferPrompt,
  buildStyleItemsContentParts,
  buildTryOnPrompt,
  pickPrimaryReferenceItem,
  resolveTryOnMode,
  sortClothingItemsForStyling,
  type TryOnMode,
} from '../lib/legacy_prompt_builder.ts'
import { IdentityVerifier } from '../lib/prompt_engine/IdentityVerifier.ts'
import { IdentityRefiner } from '../lib/prompt_engine/IdentityRefiner.ts'
import { generateSeedreamPrimary } from '../lib/generate_seedream_primary.ts'
import {
  DEFAULT_SEEDREAM_MODEL,
  resolveModelProfile,
  routeModel,
  selectAuxiliaryImageModel,
  selectRefinementCandidates,
} from '../lib/model_router.ts'

// Note: OutputGuard removed from main flow — Pipeline handled its own guard logic

// =============================================
// MAIN HANDLER
// =============================================

function buildEditContentParts(
  prompt: string,
  modelImageUrl: string,
  referenceImageUrl: string | null
): OpenRouterContentPart[] {
  const parts: OpenRouterContentPart[] = [
    { type: 'text', text: prompt },
    { type: 'text', text: '=== ORIGINAL IMAGE TO EDIT ===' },
    { type: 'image_url', image_url: { url: modelImageUrl } },
  ]

  if (referenceImageUrl) {
    parts.push(
      { type: 'text', text: '=== IDENTITY REFERENCE IMAGE ===' },
      { type: 'image_url', image_url: { url: referenceImageUrl } },
    )
  }

  return parts
}

function appendWarning(existing: string | null, extra: string): string {
  return existing ? `${existing} ${extra}` : extra
}

function detectDataUrlMime(imageUrl: string): string {
  const match = imageUrl.match(/^data:(image\/[-+\w.]+);base64,/)
  return match?.[1] || 'image/png'
}

async function ensureGuardUsableImageUrl(
  imageUrl: string,
  serviceClient: ReturnType<typeof createClient>,
  userId: string
): Promise<string> {
  if (!imageUrl.startsWith('data:')) {
    return imageUrl
  }

  return uploadBase64ToStorage(
    serviceClient,
    userId,
    imageUrl,
    'temp-inputs',
    detectDataUrlMime(imageUrl),
  )
}

type GuardResultStatus = 'pass' | 'refined' | 'failed'

type TryOnGuardResults = {
  content_safety: GuardResultStatus  // Guard 0 — NSFW/minor/violence/celebrity pre-screen
  error_image: GuardResultStatus   // Guard 1 — catches placeholder/error images
  body_lock: GuardResultStatus     // Guard 3 — identity verification
  garment_fidelity: GuardResultStatus // Guard 4 — garment color fidelity
}

type ExtendedClothingItem = ClothingItem & {
  pattern?: string
  fit_intent?: 'fitted' | 'regular' | 'relaxed' | 'oversized'
  silhouette_notes?: string
}

function normalizeHeadwearMode(value: unknown): ClothingItem['headwear_mode'] | undefined {
  return value === 'preserve_original' ? 'preserve_original' : undefined
}

function isUnsupportedHeadRegionTryOnItem(item: ExtendedClothingItem): boolean {
  const category = normalizeMetadataText(item.category)?.toLowerCase()
  const subCategory = normalizeMetadataText(item.sub_category)?.toLowerCase()
  const fingerprint = [
    category,
    subCategory,
    item.name,
  ].filter(Boolean).join(' ').toLowerCase()

  if (category === 'hairstyle' || category === 'headwear' || category === 'hair') return true
  if (subCategory && /^(hairstyle|hair|headwear|hat|cap|beanie|helmet|hood|headscarf|turban)$/.test(subCategory)) return true
  return /\b(hairstyle|haircut|hair style|headwear|hat|cap|beanie|helmet|hood|headscarf|turban|bucket hat)\b/.test(fingerprint)
}

function sanitizeClothingItem(item: ExtendedClothingItem): ExtendedClothingItem {
  return {
    ...item,
    name: normalizeMetadataText(item.name),
    sub_category: normalizeMetadataText(item.sub_category),
    color: normalizeMetadataText(item.color),
    material: normalizeMetadataText(item.material),
    pattern: normalizeMetadataText(item.pattern),
    fit_intent: normalizeFitIntent(item.fit_intent),
    silhouette_notes: normalizeMetadataText(item.silhouette_notes),
    headwear_mode: normalizeHeadwearMode(item.headwear_mode),
  }
}

function describeClothingForLogs(item: ExtendedClothingItem, idx: number): string {
  return `[process-tryon] Item[${idx}]: name="${item.name || 'N/A'}" category="${item.category}" sub="${item.sub_category || 'N/A'}" color="${item.color || 'N/A'}" material="${item.material || 'N/A'}" pattern="${item.pattern || 'N/A'}" fit="${item.fit_intent || 'N/A'}" transfer_mode="${item.transfer_mode || 'N/A'}" headwear_mode="${item.headwear_mode || 'preserve_original'}"`
}

async function maybeInferMetadataForItem(
  item: ExtendedClothingItem,
  imageUrl: string,
  openrouterApiKey: string | null,
): Promise<ExtendedClothingItem> {
  const normalizedItem = sanitizeClothingItem(item)

  if (!openrouterApiKey || !shouldInferClothingMetadata(normalizedItem)) {
    return mergeClothingMetadata(normalizedItem, {})
  }

  try {
    const inferred = await inferClothingMetadata(
      openrouterApiKey,
      imageUrl,
      normalizedItem.category || 'unknown',
    )
    console.log('[process-tryon] Inferred clothing metadata:', JSON.stringify({
      category: normalizedItem.category,
      name: normalizedItem.name || normalizedItem.sub_category || 'Item',
      color: inferred.color || null,
      material: inferred.material || null,
      pattern: inferred.pattern || null,
      fit_intent: inferred.fit_intent || null,
      confidence: inferred.confidence,
    }))
    return mergeClothingMetadata(normalizedItem, inferred)
  } catch (error) {
    console.warn('[process-tryon] Metadata inference skipped:', error instanceof Error ? error.message : error)
    return mergeClothingMetadata(normalizedItem, {})
  }
}

function getGarmentFidelityTargets(
  items: ExtendedClothingItem[],
  clothingImageUrls: string[],
  resolvedTryOnMode: TryOnMode,
): Array<{
  category: string
  label: string
  referenceImageUrl: string
  expectedColor?: string
  expectedMaterial?: string
  expectedPattern?: string
}> {
  if (resolvedTryOnMode === 'copy_outfit' && items[0] && clothingImageUrls[0]) {
    const source = items[0]
    return [{
      category: 'full_outfit',
      label: source.name || source.sub_category || 'Outfit reference',
      referenceImageUrl: clothingImageUrls[0],
      expectedColor: source.color,
      expectedMaterial: source.material,
      expectedPattern: source.pattern,
    }]
  }

  return items
    .map((item, index) => ({ item, index }))
    .filter(({ item, index }) => {
      if (!clothingImageUrls[index]) return false
      const category = String(item.category || '').toLowerCase()
      return category === 'bottom' || category === 'dress' || category === 'top'
    })
    .map(({ item, index }) => ({
      category: item.category,
      label: item.name || item.sub_category || `REFERENCE ITEM ${index + 1}`,
      referenceImageUrl: clothingImageUrls[index],
      expectedColor: item.color,
      expectedMaterial: item.material,
      expectedPattern: item.pattern,
    }))
}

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

async function markTryOnFailedIfProcessing(
  serviceClient: any,
  userId: string,
  tryonId: string,
  errorMessage: string,
): Promise<boolean> {
  const completedAt = new Date().toISOString()
  const { data, error } = await serviceClient
    .from('tryon_history')
    .update({
      status: 'failed',
      error_message: errorMessage,
      completed_at: completedAt,
    })
    .eq('id', tryonId)
    .eq('user_id', userId)
    .eq('status', 'processing')
    .select('id')
    .maybeSingle()

  if (error && error.code !== 'PGRST116') {
    console.error('[process-tryon] Failed to mark try-on as failed:', error)
  }

  return !!data?.id
}

async function refundTryOnIfProcessing(
  serviceClient: any,
  userId: string,
  tryonId: string,
  gemsRequired: number,
  errorMessage: string,
): Promise<{ refunded: boolean; newBalance?: number }> {
  const transitioned = await markTryOnFailedIfProcessing(serviceClient, userId, tryonId, errorMessage)
  if (!transitioned) {
    return { refunded: false }
  }

  const { data: newBalance, error } = await serviceClient.rpc('refund_gems_atomic', {
    p_user_id: userId,
    p_amount: gemsRequired,
    p_tryon_id: tryonId,
  })

  if (error) {
    console.error('[process-tryon] Failed to refund cancelled/failed try-on:', error)
    return { refunded: false }
  }

  return {
    refunded: true,
    newBalance: typeof newBalance === 'number' ? newBalance : undefined,
  }
}

async function getTryOnStatusSnapshot(
  serviceClient: any,
  tryonId: string,
): Promise<{ status?: string; error_message?: string | null }> {
  const { data, error } = await serviceClient
    .from('tryon_history')
    .select('status, error_message')
    .eq('id', tryonId)
    .maybeSingle()

  if (error && error.code !== 'PGRST116') {
    console.error('[process-tryon] Failed to read try-on status snapshot:', error)
  }

  return data || {}
}

serve(async (req: Request) => {
  const origin = req.headers.get('Origin');
  const corsHeaders = createCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const startTime = Date.now()
  let userId = ''
  let tryonId = ''
  let gemsRequired = 0
  let gemsDeducted = false
  let userClient: any = null
  let serviceClient: any = null

  try {
    // 1. Validate JWT
    // FIX: Supabase Auth migrated to ES256 signing, but the API Gateway verifies HS256.
    // Client now sends anon key (HS256) in Authorization (Gateway accepts) and
    // user JWT (ES256) in X-User-Token header. We read from X-User-Token first.
    const xUserToken = req.headers.get('X-User-Token')
    const authHeader = req.headers.get('Authorization')

    // Priority: X-User-Token (new) > Authorization Bearer (legacy/fallback)
    const tokenPart = xUserToken || authHeader?.replace('Bearer ', '') || ''
    const tokenSource = xUserToken ? 'X-User-Token' : 'Authorization'

    if (!tokenPart) {
      return new Response(JSON.stringify({ error: 'Missing authorization - no X-User-Token or Authorization header' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    console.log('[process-tryon] Token source:', tokenSource, '| length:', tokenPart.length)

    // Validate JWT expiry
    try {
      const parts = tokenPart.split('.')
      if (parts.length === 3) {
        const payload = JSON.parse(atob(parts[1]))
        const diffSec = Math.floor(((payload.exp || 0) * 1000 - Date.now()) / 1000)
        console.log('[process-tryon] JWT TTL:', diffSec > 0 ? `${diffSec}s` : `EXPIRED ${Math.abs(diffSec)}s ago`)
      }
    } catch (_) { /* non-critical */ }

    // @ts-ignore: Deno runtime API
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    // @ts-ignore: Deno runtime API
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    // @ts-ignore: Deno runtime API
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Get Replicate API key: DB encrypted (AES-256-GCM) → env fallback
    let replicateApiKey: string | null = null
    try {
      replicateApiKey = await getDecryptedKey('replicate')
    } catch (err) {
      console.warn('[process-tryon] Replicate DB key read failed, trying env fallback:', err)
    }
    if (!replicateApiKey) {
      // @ts-ignore: Deno runtime API
      replicateApiKey = Deno.env.get('REPLICATE_API_KEY') || null
    }

    // Get OpenRouter API key: DB encrypted (AES-256-GCM) → env fallback
    // Same pattern as Replicate — allows key management via manage-provider-keys endpoint
    let openrouterApiKey: string | null = null
    try {
      openrouterApiKey = await getDecryptedKey('openrouter')
    } catch (err) {
      console.warn('[process-tryon] OpenRouter DB key read failed, trying env fallback:', err)
    }
    if (!openrouterApiKey) {
      // @ts-ignore: Deno runtime API
      openrouterApiKey = Deno.env.get('OPENROUTER_API_KEY') || null
    }

    if (!replicateApiKey && !openrouterApiKey) {
      return new Response(JSON.stringify({ error: 'AI service not configured — no OpenRouter or Replicate key' }), {
        status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Use user token for auth, regardless of which header it came from
    const userAuthHeader = `Bearer ${tokenPart}`
    userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: userAuthHeader } },
    })
    serviceClient = createClient(supabaseUrl, serviceRoleKey)

    const { data: { user }, error: authError } = await userClient.auth.getUser(tokenPart)
    if (authError || !user) {
      console.error('[process-tryon] ❌ Auth failed:', authError?.message)
      return new Response(JSON.stringify({ error: 'Unauthorized', detail: authError?.message || 'No user found' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }
    userId = user.id
    console.log('[process-tryon] ✅ Auth success, userId:', userId)

    // 2. Rate limit
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString()
    const { count: requestCount, error: countError } = await userClient
      .from('tryon_history')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gt('created_at', oneMinuteAgo)

    if (!countError && requestCount !== null && requestCount >= 5) {
      return new Response(JSON.stringify({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Bạn đã đạt giới hạn 5 lần thử/phút.',
        reset_in: '60s'
      }), { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // 3. Parse request
    const body = await req.json()
    let {
      model_image,
      clothing_images,
      quality = 'standard',
      bypass_cache = false,
      provider_preference = 'auto',
      disable_provider_fallback = false,
      edit_mode = false,
      edit_prompt,
      edit_request_raw,
      edit_scope = 'auto',
      edit_headwear_mode = 'preserve_original',
      reference_image,
      tryon_mode,
      tryon_id,
    } = body
    // Optional: user's own Replicate API key (overrides system key when valid)
    const clientReplicateApiKey: string | null =
      typeof body.replicate_api_key === 'string'
      && body.replicate_api_key.startsWith('r8_')
      && body.replicate_api_key.length > 20
        ? body.replicate_api_key
        : null
    // Apply user's key override: their key takes precedence over system key
    if (clientReplicateApiKey) {
      console.log('[process-tryon] Using user-provided Replicate API key override')
      replicateApiKey = clientReplicateApiKey
    }
    const client_hints = body.client_hints || {} // Optional: metadata từ extension client
    // Parse occlusion info from client_hints (detected by extension before sending)
    const occlusionLevel: OcclusionLevelParam | undefined =
      ['none', 'light', 'medium', 'heavy'].includes(client_hints.occlusion_level)
        ? client_hints.occlusion_level as OcclusionLevelParam
        : undefined
    const occlusionInfo: OcclusionInfo | undefined = occlusionLevel && occlusionLevel !== 'none'
      ? {
        level: occlusionLevel as OcclusionLevel,
        faceVisibilityPercent: typeof client_hints.face_visibility_percent === 'number'
          ? client_hints.face_visibility_percent : 100,
        occludedRegions: Array.isArray(client_hints.occluded_regions)
          ? client_hints.occluded_regions : [],
        headwearType: typeof client_hints.headwear_type === 'string'
          ? client_hints.headwear_type : 'unknown',
        hasChinStrap: client_hints.has_chin_strap === true,
        faceBBox: client_hints.face_bbox || null,
      }
      : undefined
    if (occlusionLevel && occlusionLevel !== 'none') {
      console.log(`[process-tryon] 🪖 Occlusion detected: level=${occlusionLevel}, visibility=${occlusionInfo?.faceVisibilityPercent}%`)
    }
    const shouldBypassCache = bypass_cache === true || bypass_cache === 'true'
    const disableProviderFallback = disable_provider_fallback === true || disable_provider_fallback === 'true'
    const providerPreference = typeof provider_preference === 'string'
      ? provider_preference.toLowerCase()
      : 'auto'
    tryonId = typeof tryon_id === 'string' && tryon_id.trim().length > 0
      ? tryon_id.trim()
      : crypto.randomUUID()

    if (!['replicate', 'openrouter', 'auto'].includes(providerPreference)) {
      return new Response(JSON.stringify({
        error: 'INVALID_INPUT',
        message: 'provider_preference không hợp lệ',
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (!edit_mode && tryon_mode && tryon_mode !== 'copy_outfit' && tryon_mode !== 'style_items') {
      return new Response(JSON.stringify({
        error: 'INVALID_INPUT',
        message: 'tryon_mode không hợp lệ',
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (!model_image) {
      return new Response(JSON.stringify({ error: 'model_image là bắt buộc' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    if (edit_mode) {
      if (!edit_prompt?.trim()) {
        return new Response(JSON.stringify({ error: 'edit_prompt là bắt buộc khi edit_mode=true' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      if (typeof edit_scope !== 'string' || !['auto', 'general', 'color', 'accessory', 'style', 'scene'].includes(edit_scope)) {
        return new Response(JSON.stringify({
          error: 'INVALID_INPUT',
          message: 'edit_scope không hợp lệ'
        }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      if (typeof edit_headwear_mode !== 'string' || !['preserve_original'].includes(edit_headwear_mode)) {
        return new Response(JSON.stringify({
          error: 'INVALID_INPUT',
          message: 'edit_headwear_mode không hợp lệ'
        }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      // Preset-only: no heavy sanitization needed (presets are hardcoded)
      // Basic length guard as defense-in-depth
      if (edit_prompt.length > 500) {
        return new Response(JSON.stringify({
          error: 'INVALID_INPUT',
          message: 'edit_prompt quá dài'
        }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      edit_prompt = edit_prompt.trim()
      if (typeof edit_request_raw === 'string') {
        edit_request_raw = edit_request_raw.trim()
      }

    } else {
      if (!clothing_images?.length) {
        return new Response(JSON.stringify({ error: 'clothing_images array là bắt buộc' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }
      const referenceImageItemCount = clothing_images.length
      if (referenceImageItemCount > 4) {
        return new Response(JSON.stringify({ error: 'Tối đa 4 món đồ mỗi lần thử' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      // Basic metadata sanitization (length limit + trim)
      for (let i = 0; i < clothing_images.length; i++) {
        const item = clothing_images[i];
        for (const key of ['name', 'sub_category', 'color', 'material', 'pattern', 'fit_intent', 'silhouette_notes']) {
          if (item[key]) {
            if (typeof item[key] === 'string' && item[key].length > 100) {
              return new Response(JSON.stringify({
                error: 'INVALID_INPUT',
                message: `Thuộc tính ${key} của đồ số ${i + 1} quá dài (max 100 ký tự)`
              }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
            }
            item[key] = String(item[key]).replace(/["'\\]/g, '').trim();
          }
        }

        clothing_images[i] = sanitizeClothingItem(item as ExtendedClothingItem)
      }

      const supportedClothingImages = (clothing_images as ExtendedClothingItem[])
        .filter(item => !isUnsupportedHeadRegionTryOnItem(item))
      const skippedHeadRegionCount = clothing_images.length - supportedClothingImages.length
      if (supportedClothingImages.length === 0) {
        return new Response(JSON.stringify({
          error: 'UNSUPPORTED_HEAD_REGION_ITEM',
          message: 'Thử mũ/kiểu tóc đang tạm tắt để giữ khuôn mặt, mắt và tóc gốc ổn định.',
        }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      if (skippedHeadRegionCount > 0) {
        console.log(`[process-tryon] Skipped ${skippedHeadRegionCount} head-region item(s); headwear/hairstyle try-on is disabled`)
      }
      clothing_images = supportedClothingImages
    }

    const resolvedTryOnMode: TryOnMode = edit_mode
      ? 'style_items'
      : resolveTryOnMode(tryon_mode, clothing_images as ClothingItem[])

    if (!edit_mode) {
      console.log('[process-tryon] Mode resolved:', resolvedTryOnMode, '| requested:', tryon_mode || 'auto')
    }

    // 4. Load ai_config
    // service role: client không còn quyền đọc system_prompt (migration 022)
    // Independent reads. Keep model selection separate for databases without migration 023.
    const [
      { data: aiConfig },
      { data: profileConfig },
      { data: profile, error: profileError },
    ] = await Promise.all([
      serviceClient
        .from('ai_config')
        .select('system_prompt, cost_standard, cost_hd')
        .eq('id', 'default')
        .single(),
      serviceClient
        .from('ai_config')
        .select('image_model_profile')
        .eq('id', 'default')
        .maybeSingle(),
      userClient
        .from('profiles')
        .select('gems_balance')
        .eq('id', userId)
        .single(),
    ])
    const systemPrompt = aiConfig?.system_prompt || ''

    // Override từ request chỉ dùng cho staging/test harness (ALLOW_CLIENT_MODEL_PROFILE=true)
    // @ts-ignore: Deno runtime API
    const allowClientModelProfile = (Deno.env.get('ALLOW_CLIENT_MODEL_PROFILE') || '').toLowerCase() === 'true'
    const modelProfile = resolveModelProfile(
      allowClientModelProfile ? body.model_profile : undefined,
      profileConfig?.image_model_profile,
      // @ts-ignore: Deno runtime API
      Deno.env.get('TRYON_MODEL_PROFILE'),
    )
    // @ts-ignore: Deno runtime API
    const seedreamModelOverride: string | undefined = Deno.env.get('SEEDREAM_MODEL') || undefined
    // Model rẻ nhất của profile cho bước phụ (tách quần áo khỏi ảnh có người mẫu)
    const auxiliaryImageModel = selectAuxiliaryImageModel(modelProfile, seedreamModelOverride)
    gemsRequired = edit_mode
      ? (aiConfig?.cost_standard || 1)
      : (quality === 'hd' ? (aiConfig?.cost_hd || 2) : (aiConfig?.cost_standard || 1))

    // 5. Check gems balance
    if (profileError || !profile) {
      return new Response(JSON.stringify({ error: 'Không tìm thấy profile' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    if (profile.gems_balance < gemsRequired) {
      return new Response(JSON.stringify({
        error: 'INSUFFICIENT_GEMS',
        message: `Không đủ gems. Cần ${gemsRequired}, hiện có ${profile.gems_balance}.`,
        gems_balance: profile.gems_balance,
        gems_required: gemsRequired
      }), { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    gemsDeducted = false

    // 6. Check cache
    let cacheKey = ''
    if (!edit_mode && !shouldBypassCache) {
      const clothingDataList = clothing_images.map((item: ExtendedClothingItem) =>
        item.image
      )
      cacheKey = await generateCacheKey(
        model_image,
        clothingDataList,
        JSON.stringify({
          version: 2, quality, resolvedTryOnMode, modelProfile, providerPreference,
          seedreamModelOverride: modelProfile === 'seedream' ? seedreamModelOverride : undefined,
          systemPrompt,
          garments: clothing_images.map((item: ExtendedClothingItem) => [
            item.category, item.sub_category, item.name, item.color, item.material,
            item.pattern, item.fit_intent, item.silhouette_notes, item.transfer_mode, item.headwear_mode,
          ]),
        }),
      )
      const { data: cachedResult } = await userClient
        .from('tryon_history')
        .select('id, result_image_url')
        .eq('user_id', userId)
        .eq('cache_key', cacheKey)
        .eq('status', 'completed')
        .not('result_image_url', 'is', null)
        // SECURITY: kết quả đã hoàn gem "Không hài lòng" không được phục vụ miễn phí lại qua cache
        .is('refunded_at', null)
        .limit(1)
        .maybeSingle()
      if (cachedResult?.result_image_url) {
        console.log('[process-tryon] Cache hit:', cacheKey)

        // FIX: Update created_at and completed_at so the cached item floats to the top of history
        // This prevents the bug where old cached items vanish on reload because they aren't in the top 50.
        // user role chỉ được sửa result_image_url (migration 021) → dùng service role + lọc user_id
        serviceClient.from('tryon_history').update({
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString()
        }).eq('id', cachedResult.id).eq('user_id', userId).then(({ error }: { error: { message: string; code?: string } | null }) => {
          if (error) console.error('[process-tryon] Failed to bump cached tryon timestamp:', error)
        })

        return new Response(JSON.stringify({
          tryon_id: cachedResult.id,
          result_image_url: cachedResult.result_image_url,
          gems_remaining: profile.gems_balance,
          gems_used: 0,
          cached: true,
          processing_time_ms: Date.now() - startTime,
          mode_used: resolvedTryOnMode,
        }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
    } else if (!edit_mode) {
      console.log('[process-tryon] Cache bypass requested, forcing fresh AI processing')
    }

    // 6.5 Rate limiting — only block genuine abuse, not normal usage
    // Generous limits: normal user does ~2-5 try-ons per session
    const { data: minuteLimitRows } = await serviceClient.rpc('check_rate_limit', {
      p_user_id: userId, p_action: 'tryon', p_limit: 10, p_window_seconds: 60
    })
    const minuteLimit = Array.isArray(minuteLimitRows) ? minuteLimitRows[0] : minuteLimitRows
    if (minuteLimit && minuteLimit.allowed === false) {
      const retryAfter = minuteLimit.retry_after_seconds || 10
      console.warn(`[process-tryon] ⚠️ Rate limited (per-minute): user=${userId}, retry_after=${retryAfter}s`)
      return new Response(JSON.stringify({
        error: 'RATE_LIMITED',
        message: `Bạn đang thử quá nhiều lần. Chờ ${retryAfter} giây rồi thử lại nhé~ ⏳`,
        retry_after: retryAfter,
      }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) }
      })
    }
    // Hourly limit — generous enough for power users
    const { data: hourLimitRows } = await serviceClient.rpc('check_rate_limit', {
      p_user_id: userId, p_action: 'tryon_hourly', p_limit: 50, p_window_seconds: 3600
    })
    const hourLimit = Array.isArray(hourLimitRows) ? hourLimitRows[0] : hourLimitRows
    if (hourLimit && hourLimit.allowed === false) {
      const retryAfter = hourLimit.retry_after_seconds || 60
      const retryMinutes = Math.ceil(retryAfter / 60)
      console.warn(`[process-tryon] ⚠️ Rate limited (per-hour): user=${userId}, retry_after=${retryAfter}s`)
      return new Response(JSON.stringify({
        error: 'RATE_LIMITED',
        message: `Bạn đã dùng khá nhiều lượt rồi. Chờ ${retryMinutes} phút nhé~ ⏳`,
        retry_after: retryAfter,
      }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) }
      })
    }

    // 6.8 Content safety pre-screen (runs BEFORE gem deduction)
    if (openrouterApiKey && model_image) {
      const safetyImageUrl = model_image.startsWith('http')
        ? model_image
        : model_image.startsWith('data:')
          ? model_image
          : `data:image/jpeg;base64,${model_image}`

      const safetyResult = await checkContentSafety(openrouterApiKey, safetyImageUrl)
      console.log(`[process-tryon] Content safety: safe=${safetyResult.safe}${safetyResult.signal ? `, signal=${safetyResult.signal}` : ''}`)

      if (!safetyResult.safe) {
        return new Response(JSON.stringify({
          error: 'CONTENT_BLOCKED',
          message: safetyResult.reason || 'Content blocked by safety policy',
          signal: safetyResult.signal,
        }), {
          status: 451,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
    }

    // 7. Deduct gems
    const { data: newBalance, error: deductError } = await serviceClient.rpc('deduct_gems_atomic', {
      p_user_id: userId, p_amount: gemsRequired, p_tryon_id: tryonId,
    })
    if (deductError) {
      return new Response(JSON.stringify({ error: 'GEM_DEDUCTION_FAILED', message: 'Lỗi trừ gems.' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }
    gemsDeducted = true

    const { error: initTryonError } = await serviceClient
      .from('tryon_history')
      .insert({
        id: tryonId,
        user_id: userId,
        model_image_url: typeof model_image === 'string' ? model_image : 'pending://model-image',
        clothing_image_urls: edit_mode
          ? []
          : (Array.isArray(clothing_images)
            ? clothing_images.map((item: { image?: string }) => item?.image).filter(Boolean)
            : []),
        gems_used: gemsRequired,
        quality: edit_mode ? 'edit' : quality,
        status: 'processing',
        cache_key: cacheKey || null,
      })

    if (initTryonError) {
      await serviceClient.rpc('refund_gems_atomic', {
        p_user_id: userId,
        p_amount: gemsRequired,
        p_tryon_id: tryonId,
      })

      console.error('[process-tryon] Failed to initialize try-on record:', initTryonError)
      return new Response(JSON.stringify({
        error: 'TRYON_INIT_FAILED',
        message: 'Không thể khởi tạo phiên thử đồ. Gems đã được hoàn lại.',
      }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 8. Prepare images + prompt
    let modelImageUrl: string
    let clothingImageUrls: string[] = []
    let sortedClothing: ExtendedClothingItem[] = []
    let finalPrompt: string
    let warning: string | null = null
    const warningCodes: string[] = []
    const guardResults: TryOnGuardResults = {
      content_safety: 'pass',
      error_image: 'pass',
      body_lock: 'pass',
      garment_fidelity: 'pass',
    }

    try {
      modelImageUrl = model_image.startsWith('http')
        ? model_image
        : await uploadBase64ToStorage(userClient, userId, model_image, 'temp-inputs', 'image/jpeg')

      if (edit_mode) {
        const editRequestText = typeof edit_request_raw === 'string' && edit_request_raw.length > 0
          ? edit_request_raw
          : edit_prompt.trim()
        const resolvedEditScope = edit_scope as EditScope
        const resolvedEditHeadwearMode = edit_headwear_mode as EditHeadwearMode
        // Choose prompt based on whether reference image is available
        if (reference_image) {
          // Reference image available → use face-locked prompt with 2 images
          finalPrompt = buildIsolatedEditPromptWithReference(editRequestText, resolvedEditScope, resolvedEditHeadwearMode, occlusionInfo)
          console.log('[process-tryon] EDIT MODE + FACE REFERENCE - prompt (identity-locked):', editRequestText.substring(0, 100), '| scope:', resolvedEditScope, '| occlusion:', occlusionLevel || 'none')
        } else {
          // No reference → fallback to standard edit prompt (1 image only)
          finalPrompt = buildIsolatedEditPrompt(editRequestText, resolvedEditScope, resolvedEditHeadwearMode, occlusionInfo)
          console.log('[process-tryon] EDIT MODE - prompt (isolated, no reference):', editRequestText.substring(0, 100), '| scope:', resolvedEditScope, '| occlusion:', occlusionLevel || 'none')
        }
      } else {
        if (resolvedTryOnMode === 'copy_outfit') {
          console.log('[process-tryon] COPY OUTFIT MODE (reference repo sandwich flow)')
          const outfitSource = sanitizeClothingItem(
            pickPrimaryReferenceItem(clothing_images as ExtendedClothingItem[]) as ExtendedClothingItem,
          )
          sortedClothing = [outfitSource]

          if (clothing_images.length > 1) {
            warning = 'copy_outfit mode chỉ dùng item chính làm ảnh tham chiếu outfit.'
            warningCodes.push('COPY_OUTFIT_IGNORED_EXTRA_ITEMS')
            console.warn('[process-tryon] Copy outfit mode ignoring extra items:', clothing_images.length - 1)
          }

          const outfitImageSource = outfitSource.image || ''
          if (!outfitImageSource) {
            throw new Error('COPY_OUTFIT reference image is missing')
          }

          const outfitImageUrl = outfitImageSource.startsWith('http')
            ? outfitImageSource
            : await uploadBase64ToStorage(userClient, userId, outfitImageSource, 'temp-inputs', 'image/jpeg')

          clothingImageUrls = [outfitImageUrl]
          sortedClothing = [
            await maybeInferMetadataForItem(outfitSource, outfitImageUrl, openrouterApiKey),
          ]

          if (openrouterApiKey) {
            const extractResult = await maybeExtractGarment(openrouterApiKey, outfitImageUrl, String(outfitSource.category || 'dress'), auxiliaryImageModel)
            if (extractResult.extracted) {
              clothingImageUrls = [extractResult.imageUrl]
              warningCodes.push('GARMENT_EXTRACTED')
              console.log('[process-tryon] Garment extracted for copy_outfit reference')
            }
          }

          console.log(describeClothingForLogs(sortedClothing[0], 0))
          finalPrompt = buildDirectOutfitTransferPrompt(quality, systemPrompt, sortedClothing[0])
          console.log('[process-tryon] Prompt length (copy_outfit):', finalPrompt.length)
        } else {
          console.log('[process-tryon] STYLE ITEMS MODE (reference repo item flow)')
          sortedClothing = sortClothingItemsForStyling(
            clothing_images.map((item: ExtendedClothingItem, idx: number) => ({
              ...item,
              is_primary: item.is_primary ?? (idx === 0),
            }))
          ) as ExtendedClothingItem[]
          clothingImageUrls = await Promise.all(
            sortedClothing.map(async (item) => {
              const itemImage = item.image || ''

              if (!itemImage) {
                throw new Error(`Missing clothing image for category ${item.category || 'unknown'}`)
              }

              if (itemImage.startsWith('http')) {
                // [Domain:ImageValidation] Pre-check HTTP URLs for accessibility.
                // Non-200 is logged as warning but does NOT block — AI model may still access the URL.
                try {
                  const probeResp = await fetch(itemImage, {
                    method: 'HEAD',
                    headers: {
                      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
                      'Accept': 'image/*',
                    },
                  })
                  if (!probeResp.ok) {
                    console.warn(`[process-tryon] ⚠️ Clothing image URL returned ${probeResp.status} for ${item.category}: ${itemImage.substring(0, 80)} — proceeding anyway`)
                  }
                } catch (probeErr: any) {
                  console.warn(`[process-tryon] ⚠️ HEAD probe failed for ${item.category}:`, probeErr?.message)
                }
                return itemImage
              }

              return await uploadBase64ToStorage(userClient, userId, itemImage, 'temp-inputs', 'image/jpeg')
            })
          )
          sortedClothing = await Promise.all(
            sortedClothing.map((item, idx) => {
              if (!clothingImageUrls[idx]) {
                return sanitizeClothingItem(item)
              }
              return maybeInferMetadataForItem(item, clothingImageUrls[idx], openrouterApiKey)
            })
          )

          if (openrouterApiKey) {
            const extractionResults = await Promise.all(
              sortedClothing.map((item, idx) => {
                if (!clothingImageUrls[idx]) {
                  return { extracted: false, imageUrl: '' }
                }
                return maybeExtractGarment(openrouterApiKey!, clothingImageUrls[idx], String(item.category || ''), auxiliaryImageModel)
              })
            )
            extractionResults.forEach((result, idx) => {
              if (result.extracted) {
                clothingImageUrls[idx] = result.imageUrl
                warningCodes.push('GARMENT_EXTRACTED')
                console.log(`[process-tryon] Garment extracted for item ${idx} (${sortedClothing[idx].category})`)
              }
            })
          }

          finalPrompt = buildTryOnPrompt({
            systemPrompt,
            quality,
            clothingItems: sortedClothing as ExtendedClothingItem[],
          })
          console.log('[process-tryon] Prompt length (style_items):', finalPrompt.length)
          sortedClothing.forEach((item, idx) => {
            console.log(describeClothingForLogs(item, idx))
          })
        }
      }
    } catch (uploadError) {
      const refundResult = await refundTryOnIfProcessing(
        serviceClient,
        userId,
        tryonId,
        gemsRequired,
        'UPLOAD_FAILED: Failed to prepare input images',
      )
      console.error('[process-tryon] Upload error:', uploadError)
      return new Response(JSON.stringify({
        error: 'UPLOAD_FAILED',
        message: 'Lỗi upload ảnh. Gems đã hoàn lại.',
        tryon_id: tryonId,
        gems_remaining: refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId),
      }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // 10. Call AI provider based on preference
    const modeLabel = edit_mode ? 'EDIT' : 'TRY-ON'
    // Prepare image URLs for AI call
    let referenceImageUrl: string | null = null
    if (edit_mode && reference_image) {
      referenceImageUrl = reference_image.startsWith('http')
        ? reference_image
        : await uploadBase64ToStorage(userClient, userId, reference_image, 'temp-inputs', 'image/jpeg')
      console.log('[process-tryon] EDIT MODE: reference image URL:', referenceImageUrl!.substring(0, 80))
    }
    const allImageUrls = edit_mode
      ? (referenceImageUrl ? [modelImageUrl, referenceImageUrl] : [modelImageUrl])
      : [modelImageUrl, ...clothingImageUrls.filter(Boolean), modelImageUrl]

    const openRouterContentParts = edit_mode
      ? buildEditContentParts(finalPrompt, modelImageUrl, referenceImageUrl)
      : resolvedTryOnMode === 'copy_outfit'
        ? buildCopyOutfitContentParts({
          bodyImageUrl: modelImageUrl,
          referenceImageUrl: clothingImageUrls[0],
          prompt: finalPrompt,
        })
        : buildStyleItemsContentParts({
          bodyImageUrl: modelImageUrl,
          clothingItems: sortedClothing as ClothingItem[],
          clothingImageUrls,
          prompt: finalPrompt,
        })
    allImageUrls.forEach((url, i) => console.log(`[process-tryon] Image[${i}]: ${url.substring(0, 80)}...`))

    await serviceClient
      .from('tryon_history')
      .update({
        model_image_url: modelImageUrl,
        clothing_image_urls: edit_mode ? [] : clothingImageUrls.filter(Boolean),
      })
      .eq('id', tryonId)
      .eq('status', 'processing')

    const snapshotAfterPreparation = await getTryOnStatusSnapshot(serviceClient, tryonId)
    if (snapshotAfterPreparation.status !== 'processing' && isUserCancelledMessage(snapshotAfterPreparation.error_message)) {
      return new Response(JSON.stringify({
        error: 'USER_CANCELLED',
        message: 'Đã dừng thử đồ.',
        tryon_id: tryonId,
        gems_remaining: await fetchCurrentBalance(userClient, userId),
      }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Result will be either a base64 data URL (OpenRouter) or HTTP URL (Replicate)
    let aiResultImageUrl: string | undefined
    let prediction: ReplicatePrediction | undefined
    let usedProvider: 'cheapergen' | 'openrouter' | 'replicate' = 'replicate'
    let usedModel: string = REPLICATE_MODEL
    const providerDebug: Array<{ provider: string; error: string }> = []

    // ── Smart model routing — pick cheapest model capable for this task ──────
    const modelRoute = routeModel({
      editMode: edit_mode,
      editScope: edit_mode ? edit_scope : undefined,
      tryOnMode: edit_mode ? undefined : resolvedTryOnMode,
      quality: quality as 'standard' | 'hd',
      itemCount: edit_mode ? 0 : (clothing_images?.length ?? 0),
      modelProfile,
      seedreamModel: seedreamModelOverride,
    })
    console.log(`[process-tryon] 🧭 Model route: ${modelRoute.reason} | preferred=${modelRoute.preferred}`)

    // Auto only switches between providers for the same Seedream Flash model.
    // - 'replicate' chỉ dùng khi user tự cung cấp Replicate key (user tự trả tiền).
    // - Server không có OpenRouter key nhưng có Replicate key → dùng Replicate (cấu hình, không phải fallback).
    const effectiveProvider = (providerPreference === 'replicate' && clientReplicateApiKey) || !openrouterApiKey
      ? 'replicate'
      : 'openrouter'
    const cheaperKey = Deno.env.get('CHEAPERGEN_API_KEY')?.trim()
    const autoSeedream = providerPreference === 'auto' && !disableProviderFallback &&
      !edit_mode && openrouterApiKey && modelRoute.preferred === DEFAULT_SEEDREAM_MODEL && cheaperKey
    const providerOrder = autoSeedream ? ['cheapergen', 'openrouter'] : [effectiveProvider]

    console.log(`[process-tryon] Provider preference=${providerPreference}, order=${providerOrder.join(' -> ')}`)

    for (const provider of providerOrder) {
      if (aiResultImageUrl) break

      if (provider === 'cheapergen' && cheaperKey) {
        const isActive = async () => (await getTryOnStatusSnapshot(serviceClient, tryonId)).status === 'processing'
        try {
          const parts = await Promise.all(openRouterContentParts.map(async part => {
            const url = part.image_url?.url
            if (!url?.startsWith('data:')) return part
            return { ...part, image_url: { url: await ensureGuardUsableImageUrl(url, serviceClient, userId) } }
          }))
          const result = await generateSeedreamPrimary(cheaperKey, parts, isActive, model_image)
          if (result) {
            aiResultImageUrl = result
            usedProvider = 'cheapergen'
            usedModel = modelRoute.preferred
            console.log('[process-tryon] CheaperGen succeeded')
          } else if (!await isActive()) {
            break
          }
        } catch {
          // Never replay an ambiguous charge, canceled request or safety rejection.
          providerDebug.push({ provider, error: 'Generation stopped without confirmed fallback eligibility' })
          break
        }
        continue
      }

      if (provider === 'replicate') {
        if (!replicateApiKey) {
          console.log('[process-tryon] ⚠️ No REPLICATE_API_KEY, skipping Replicate')
          continue
        }

        console.log(`[process-tryon] [${modeLabel}] PROVIDER: Replicate (${REPLICATE_MODEL}) for user ${userId}...`)
        const MAX_RETRIES = 3
        let lastReplicateError: unknown = null

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
          try {
            if (attempt > 0) {
              const isRateLimit = String(lastReplicateError).includes('429')
              const baseDelay = isRateLimit ? 10000 : 2000 * Math.pow(2, attempt - 1)
              const jitter = Math.random() * 1000
              const delay = baseDelay + jitter
              console.log(`[process-tryon] ♻️ Retry attempt ${attempt}/${MAX_RETRIES} after ${Math.round(delay)}ms`)
              await new Promise(resolve => setTimeout(resolve, delay))
            }
            prediction = await createReplicatePrediction(replicateApiKey, {
              prompt: finalPrompt,
              image_input: allImageUrls,
            })
            if (prediction?.id) {
              await serviceClient
                .from('tryon_history')
                .update({ replicate_prediction_id: prediction.id })
                .eq('id', tryonId)
                .eq('status', 'processing')
            }
            if (prediction.status !== 'succeeded') {
              prediction = await pollReplicatePrediction(replicateApiKey, prediction.id, 180000, 3000)
            }
            aiResultImageUrl = extractResultUrl(prediction.output)
            usedProvider = 'replicate'
            usedModel = REPLICATE_MODEL
            console.log(`[process-tryon] ✅ Replicate succeeded: id=${prediction.id}`)
            lastReplicateError = null
            break
          } catch (replicateError) {
            lastReplicateError = replicateError
            const errorText = replicateError instanceof Error ? replicateError.message : String(replicateError)
            providerDebug.push({ provider: `replicate:${REPLICATE_MODEL}`, error: errorText.substring(0, 500) })
            console.error(`[process-tryon] ❌ Replicate error (attempt ${attempt + 1}/${MAX_RETRIES + 1}):`, replicateError)
            if (String(replicateError).includes('422')) break
          }
        }

        if (lastReplicateError && !aiResultImageUrl) {
          console.error('[process-tryon] Replicate failed, trying next provider if available:', String(lastReplicateError))
        }
        continue
      }

      if (!openrouterApiKey) {
        console.log('[process-tryon] ⚠️ No OPENROUTER_API_KEY, skipping OpenRouter')
        continue
      }

      console.log(`[process-tryon] [${modeLabel}] PROVIDER: OpenRouter | routed=${modelRoute.preferred} for user ${userId}...`)
      try {
        // Inject explicit output resolution instruction as final text part
        const sizeEnforcedParts = [
          ...openRouterContentParts,
          {
            type: 'text' as const,
            text: 'MANDATORY OUTPUT RESOLUTION: Generate the output image at HIGH RESOLUTION (at least 1536px on the longest side). The output MUST match the input photo dimensions and aspect ratio exactly. Do NOT output a small, thumbnail, or low-resolution image. Do NOT default to 1024x1024 square.',
          },
        ]
        const openRouterResult = await callOpenRouterWithRetry(
          openrouterApiKey,
          sizeEnforcedParts,
          2,
          modelRoute.candidates,
        )
        aiResultImageUrl = openRouterResult.imageUrl
        usedProvider = 'openrouter'
        usedModel = openRouterResult.model || modelRoute.preferred
        console.log('[process-tryon] ✅ OpenRouter succeeded')
      } catch (openrouterError) {
        const errorText = openrouterError instanceof Error ? openrouterError.message : String(openrouterError)
        providerDebug.push({ provider: `openrouter:${modelRoute.candidates.join('|')}`, error: errorText.substring(0, 500) })
        console.error('[process-tryon] OpenRouter failed, trying next provider if available:', openrouterError)
      }
    }

    // ── GUARD 1 — Error Image Detection (runs immediately after AI result) ──
    // Catches silent API failures: placeholder images, solid colors, error pages returned as 200 OK
    if (aiResultImageUrl) {
      const errorDetection = await detectErrorImage(aiResultImageUrl, openrouterApiKey)
      if (errorDetection.isError) {
        console.error(`[process-tryon] 🛑 GUARD 1 — Error image detected (signal=${errorDetection.signal}): ${errorDetection.reason}`)
        guardResults.error_image = 'failed'

        // Persist failed result image + input context for post-mortem analysis
        let failedResultUrl: string | null = null
        try {
          if (aiResultImageUrl.startsWith('data:')) {
            const mimeMatch = aiResultImageUrl.match(/^data:(image\/\w+);base64,/)
            const mime = mimeMatch ? mimeMatch[1] : 'image/png'
            const cleanBase64 = aiResultImageUrl.replace(/^data:image\/\w+;base64,/, '')
            const bytes = Uint8Array.from(atob(cleanBase64), c => c.charCodeAt(0))
            const ext = mime.includes('png') ? 'png' : 'jpg'
            const storagePath = `${userId}/guard1-failures/${tryonId}.${ext}`
            await serviceClient.storage
              .from('tryon-results')
              .upload(storagePath, bytes, { contentType: mime, upsert: true })
            const { data: { publicUrl } } = serviceClient.storage.from('tryon-results').getPublicUrl(storagePath)
            failedResultUrl = publicUrl
          } else {
            failedResultUrl = aiResultImageUrl
          }
        } catch (saveErr) {
          console.warn('[process-tryon] Failed to persist guard1 failure image:', saveErr)
        }

        // Update tryon_history with debug context before refunding
        await serviceClient
          .from('tryon_history')
          .update({
            result_image_url: failedResultUrl,
            processing_time_ms: Date.now() - startTime,
            completed_at: new Date().toISOString(),
            metadata_debug: {
              guard: 'error_image',
              signal: errorDetection.signal,
              model_used: usedModel,
              model_route: modelRoute.reason,
              mode: edit_mode ? 'edit' : resolvedTryOnMode,
              prompt_length: finalPrompt?.length || 0,
              item_count: edit_mode ? 0 : sortedClothing.length,
              items: edit_mode ? [] : sortedClothing.map((item, i) => ({
                category: item.category,
                color: item.color,
                material: item.material,
                pattern: item.pattern,
              })),
              guard_debug: errorDetection.debug,
            },
          })
          .eq('id', tryonId)
          .eq('status', 'processing')

        const refundResult = await refundTryOnIfProcessing(
          serviceClient,
          userId,
          tryonId,
          gemsRequired,
          `ERROR_IMAGE: ${errorDetection.reason}`,
        )
        return new Response(JSON.stringify({
          error: 'ERROR_IMAGE',
          message: 'Kết quả trả về không hợp lệ (ảnh lỗi). Gems đã được hoàn lại.',
          tryon_id: tryonId,
          gems_remaining: refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId),
          refunded: refundResult.refunded,
          detail: errorDetection.reason,
          guard_debug: errorDetection.debug,
        }), {
          status: 422,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }
      console.log(`[process-tryon] ✅ Guard 1 passed (error image detection)`)
    }

    // ── ALL PROVIDERS FAILED ──
    if (!aiResultImageUrl) {
      const failedSnapshot = await getTryOnStatusSnapshot(serviceClient, tryonId)
      if (failedSnapshot.status !== 'processing' && isUserCancelledMessage(failedSnapshot.error_message)) {
        return new Response(JSON.stringify({
          error: 'USER_CANCELLED',
          message: 'Đã dừng thử đồ.',
          tryon_id: tryonId,
          gems_remaining: await fetchCurrentBalance(userClient, userId),
        }), {
          status: 409,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const providerFailureDetail = providerDebug.length > 0
        ? providerDebug.map(entry => `${entry.provider}: ${entry.error}`).join(' | ')
        : 'No provider produced a result image URL. Check provider API keys and model availability.'
      const refundResult = await refundTryOnIfProcessing(
        serviceClient,
        userId,
        tryonId,
        gemsRequired,
        `AI_PROCESSING_FAILED: ${providerFailureDetail}`,
      )
      console.error('[process-tryon] 🔴 All AI providers failed.', providerFailureDetail)
      return new Response(JSON.stringify({
        error: 'AI_PROCESSING_FAILED',
        message: 'AI gặp sự cố tạm thời. Gems đã được hoàn lại, thử lại sau nha~ ✨',
        tryon_id: tryonId,
        gems_remaining: refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId),
        refunded: refundResult.refunded,
        detail: providerFailureDetail,
        provider_debug: providerDebug,
      }), {
        status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    if (!edit_mode) {
      const clothingReferenceLabels = sortedClothing.map((item, index) =>
        item.name || item.sub_category || `REFERENCE ITEM ${index + 1}`
      )
      const fidelityTargets = getGarmentFidelityTargets(sortedClothing, clothingImageUrls, resolvedTryOnMode)
      const allowHeadwearReplacement = false
      const identityGuardCategories = resolvedTryOnMode === 'copy_outfit'
        ? ['full_outfit']
        : sortedClothing
          .map(item => String(item.category || '').trim().toLowerCase())
          .filter(Boolean)
      const headwearVerifyContext = undefined
      let refinementAttempted = false
      const replicateVerifier = replicateApiKey ? new IdentityVerifier(replicateApiKey) : null
      const replicateRefiner = replicateApiKey ? new IdentityRefiner(replicateApiKey, REPLICATE_MODEL) : null

      const verifyBodyLock = async (phase: 'initial' | 'refined') => {
        const candidateUrl = await ensureGuardUsableImageUrl(aiResultImageUrl!, serviceClient, userId)

        if (openrouterApiKey) {
          const verifyResult = await verifyIdentityLock(openrouterApiKey, {
            originalPersonImageUrl: modelImageUrl,
            candidateResultImageUrl: candidateUrl,
            allowHeadwearReplacement,
            requestedCategories: identityGuardCategories,
            headwearContext: headwearVerifyContext,
            occlusionLevel,
          })
          console.log('[process-tryon] Identity lock verification (openrouter):', verifyResult.verdict)
          return verifyResult
        }

        if (replicateVerifier) {
          const verifyResult = await replicateVerifier.verify(
            modelImageUrl,
            candidateUrl,
            phase,
            allowHeadwearReplacement,
            identityGuardCategories,
          )
          console.log('[process-tryon] Identity lock verification (replicate):', verifyResult.verdict)
          return verifyResult
        }

        return { match: true, verdict: 'NO_VERIFIER_AVAILABLE' }
      }

      const applySingleRefinement = async (reasonCode: 'BODY_LOCK_REFINED' | 'GARMENT_FIDELITY_REFINED') => {
        if (refinementAttempted) {
          return false
        }

        refinementAttempted = true
        console.log('[process-tryon] Starting single refinement pass. reason=', reasonCode)
        const draftResultUrl = await ensureGuardUsableImageUrl(aiResultImageUrl!, serviceClient, userId)

        if (openrouterApiKey) {
          const refineResult = await refineIdentityLock(openrouterApiKey, {
            draftResultImageUrl: draftResultUrl,
            originalPersonImageUrl: modelImageUrl,
            clothingReferenceImageUrls: clothingImageUrls,
            clothingReferenceLabels,
            allowHeadwearReplacement,
            requestedCategories: identityGuardCategories,
            modelCandidates: selectRefinementCandidates(modelRoute, quality === 'hd' ? 'hd' : 'standard'),
          })

          if (refineResult.success && refineResult.imageUrl) {
            aiResultImageUrl = refineResult.imageUrl
            usedProvider = 'openrouter'
            usedModel = refineResult.model || usedModel
            warningCodes.push(reasonCode)
            return true
          }
        } else if (replicateRefiner) {
          const refineResult = await replicateRefiner.refine(
            draftResultUrl,
            modelImageUrl,
            clothingImageUrls,
            resolvedTryOnMode === 'copy_outfit',
            allowHeadwearReplacement,
            identityGuardCategories,
          )

          if (refineResult.success && refineResult.refinedImageUrl) {
            aiResultImageUrl = refineResult.refinedImageUrl
            usedProvider = 'replicate'
            usedModel = REPLICATE_MODEL
            warningCodes.push(reasonCode)
            return true
          }
        }

        return false
      }

      let bodyCheck: { match: boolean; verdict?: string; confidence?: number; reason?: string; source?: string; phase?: string } = { match: true }
      bodyCheck = await verifyBodyLock('initial')
      if (!bodyCheck.match) {
        const refined = await applySingleRefinement('BODY_LOCK_REFINED')
        if (refined) {
          guardResults.body_lock = 'refined'
          warning = appendWarning(
            warning,
            'Identity-lock refinement applied to restore original torso and body proportions.'
          )
          bodyCheck = await verifyBodyLock('refined')
        }
      }

      if (!bodyCheck.match && openrouterApiKey) {
        console.log('[process-tryon] Body lock failed after refinement — attempting retry generation with enhanced body-lock prompt')
        try {
          const bodyLockRetryParts = [
            ...openRouterContentParts,
            {
              type: 'text' as const,
              text: `⚠️ CRITICAL BODY PRESERVATION RETRY: A previous generation FAILED because it changed the person's body proportions. This time you MUST be EXTRA CAREFUL: (1) The head-to-body ratio must be IDENTICAL to Image 1. (2) Shoulder width, arm length, leg length, torso length must NOT change. (3) Do NOT borrow the clothing model's body shape. (4) The person's build (slim, average, heavy) must remain EXACTLY the same. (5) Camera framing, crop, and distance must match Image 1 precisely. MANDATORY OUTPUT RESOLUTION: Generate at HIGH RESOLUTION (at least 1536px on longest side). Match input dimensions and aspect ratio exactly.`,
            },
          ]
          const retryResult = await callOpenRouterWithRetry(
            openrouterApiKey,
            bodyLockRetryParts,
            2,
            modelRoute.candidates,
          )
          if (retryResult.imageUrl) {
            aiResultImageUrl = retryResult.imageUrl
            usedProvider = 'openrouter'
            usedModel = retryResult.model || modelRoute.preferred
            warningCodes.push('BODY_LOCK_RETRY_GENERATION')
            refinementAttempted = false
            bodyCheck = await verifyBodyLock('initial')
            if (!bodyCheck.match) {
              const retryRefined = await applySingleRefinement('BODY_LOCK_REFINED')
              if (retryRefined) {
                bodyCheck = await verifyBodyLock('refined')
              }
            }
            if (bodyCheck.match) {
              console.log('[process-tryon] ✅ Retry generation passed body lock guard')
              guardResults.body_lock = 'pass'
            }
          }
        } catch (retryErr) {
          console.warn('[process-tryon] Retry generation failed:', retryErr)
        }
      }

      if (!bodyCheck.match) {
        guardResults.body_lock = 'failed'
        const refundResult = await refundTryOnIfProcessing(
          serviceClient,
          userId,
          tryonId,
          gemsRequired,
          'BODY_SILHOUETTE_DRIFT: Identity/body lock guard failed',
        )
        return new Response(JSON.stringify({
          error: 'BODY_SILHOUETTE_DRIFT',
          message: refundResult.refunded
            ? 'Kết quả đã làm thay đổi form thân trên/torso so với ảnh gốc. Gems đã được hoàn lại.'
            : 'Kết quả đã làm thay đổi form thân trên/torso so với ảnh gốc. Không thể hoàn gems (trạng thái đã thay đổi).',
          tryon_id: tryonId,
          gems_remaining: refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId),
          refunded: refundResult.refunded,
          detail: (bodyCheck as Record<string, unknown>).reason || `verdict=${bodyCheck.verdict} confidence=${'confidence' in bodyCheck ? bodyCheck.confidence : 'N/A'} source=${'source' in bodyCheck ? bodyCheck.source : 'phase' in bodyCheck ? bodyCheck.phase : 'unknown'}`,
          guard_debug: { body_lock: bodyCheck },
          warning_codes: warningCodes,
          guard_results: guardResults,
        }), {
          status: 422,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      if (openrouterApiKey && fidelityTargets.length > 0) {
        const runGarmentFidelityChecks = async (): Promise<GarmentFidelityGuardResult[]> => {
          const candidateUrl = await ensureGuardUsableImageUrl(aiResultImageUrl!, serviceClient, userId)
          return Promise.all(
            fidelityTargets.map(target =>
              checkGarmentFidelity(openrouterApiKey, {
                candidateResultImageUrl: candidateUrl,
                referenceImageUrl: target.referenceImageUrl,
                category: target.category,
                label: target.label,
                originalPersonImageUrl: modelImageUrl,
                expectedColor: target.expectedColor,
                expectedMaterial: target.expectedMaterial,
                expectedPattern: target.expectedPattern,
              })
            )
          )
        }

        let fidelityResults = await runGarmentFidelityChecks()
        let hardMismatch = fidelityResults.find(result => !result.match && result.severity === 'hard') || null

        fidelityResults
          .filter(result => !result.match && result.severity === 'soft')
          .forEach(result => {
            warningCodes.push('GARMENT_FIDELITY_SOFT_MISMATCH')
            warning = appendWarning(warning, `Minor garment fidelity warning: ${result.reason}`)
          })

        if (hardMismatch) {
          const refined = await applySingleRefinement('GARMENT_FIDELITY_REFINED')
          if (refined) {
            guardResults.garment_fidelity = 'refined'
            warning = appendWarning(
              warning,
              'Garment-fidelity refinement applied to restore garment color/material accuracy.'
            )

            bodyCheck = await verifyBodyLock('refined')
            if (!bodyCheck.match) {
              guardResults.body_lock = 'failed'
              const refundResult = await refundTryOnIfProcessing(
                serviceClient,
                userId,
                tryonId,
                gemsRequired,
                'BODY_SILHOUETTE_DRIFT: Identity/body lock guard failed after refinement',
              )
              return new Response(JSON.stringify({
                error: 'BODY_SILHOUETTE_DRIFT',
                message: refundResult.refunded
                  ? 'Kết quả đã làm thay đổi form thân trên/torso so với ảnh gốc. Gems đã được hoàn lại.'
                  : 'Kết quả đã làm thay đổi form thân trên/torso so với ảnh gốc. Không thể hoàn gems (trạng thái đã thay đổi).',
                tryon_id: tryonId,
                gems_remaining: refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId),
                refunded: refundResult.refunded,
                detail: (bodyCheck as Record<string, unknown>).reason || `verdict=${bodyCheck.verdict} confidence=${'confidence' in bodyCheck ? bodyCheck.confidence : 'N/A'} source=${'source' in bodyCheck ? bodyCheck.source : 'phase' in bodyCheck ? bodyCheck.phase : 'unknown'}`,
                guard_debug: { body_lock: bodyCheck },
                warning_codes: warningCodes,
                guard_results: guardResults,
              }), {
                status: 422,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
              })
            }

            fidelityResults = await runGarmentFidelityChecks()
            hardMismatch = fidelityResults.find(result => !result.match && result.severity === 'hard') || null
          }
        }

        if (hardMismatch) {
          guardResults.garment_fidelity = 'failed'
          const refundResult = await refundTryOnIfProcessing(
            serviceClient,
            userId,
            tryonId,
            gemsRequired,
            'GARMENT_COLOR_MISMATCH: Garment fidelity guard failed',
          )
          return new Response(JSON.stringify({
            error: 'GARMENT_COLOR_MISMATCH',
            message: refundResult.refunded
              ? 'Kết quả không giữ đúng màu quần/váy tham chiếu. Gems đã được hoàn lại.'
              : 'Kết quả không giữ đúng màu quần/váy tham chiếu. Không thể hoàn gems (trạng thái đã thay đổi).',
            tryon_id: tryonId,
            gems_remaining: refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId),
            refunded: refundResult.refunded,
            detail: hardMismatch.reason,
            warning_codes: warningCodes,
            guard_results: guardResults,
          }), {
            status: 422,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          })
        }
      }
    }

    // 11. Upload result to Storage
    // OpenRouter returns base64 data URL → upload via uploadBase64ToStorage
    // Replicate returns HTTP URL → upload via uploadUrlToStorage
    let resultImageUrl: string
    try {
      if (aiResultImageUrl.startsWith('data:')) {
        // Base64 data URL (OpenRouter) → upload directly to tryon-results bucket
        const mimeMatch = aiResultImageUrl.match(/^data:(image\/\w+);base64,/)
        const mime = mimeMatch ? mimeMatch[1] : 'image/png'
        const cleanBase64 = aiResultImageUrl.replace(/^data:image\/\w+;base64,/, '')
        const bytes = Uint8Array.from(atob(cleanBase64), c => c.charCodeAt(0))
        const ext = mime.includes('png') ? 'png' : 'jpg'
        const filename = `${crypto.randomUUID()}.${ext}`
        const storagePath = `${userId}/${filename}`
        const { error: uploadErr } = await serviceClient.storage
          .from('tryon-results')
          .upload(storagePath, bytes, { contentType: mime, upsert: false })
        if (uploadErr) throw new Error(`Storage upload failed: ${uploadErr.message}`)
        const { data: { publicUrl } } = serviceClient.storage.from('tryon-results').getPublicUrl(storagePath)
        resultImageUrl = publicUrl
      } else {
        // HTTP URL (Replicate) → download and upload
        resultImageUrl = await uploadUrlToStorage(serviceClient, userId, aiResultImageUrl, 'results')
      }
    } catch (storageError) {
      console.error('[process-tryon] Storage save error:', storageError)
      resultImageUrl = aiResultImageUrl
    }

    // 12. Save history
    const processingTime = Date.now() - startTime
    const completedAt = new Date().toISOString()
    const { data: tryonRecord, error: completeError } = await serviceClient
      .from('tryon_history')
      .update({
        model_image_url: modelImageUrl,
        clothing_image_urls: edit_mode ? [] : clothingImageUrls,
        quality: edit_mode ? 'edit' : quality,
        status: 'completed',
        result_image_url: resultImageUrl,
        replicate_prediction_id: prediction?.id || null,
        cache_key: cacheKey || null,
        processing_time_ms: processingTime,
        completed_at: completedAt,
        error_message: null,
      })
      .eq('id', tryonId)
      .eq('user_id', userId)
      .eq('status', 'processing')
      .select('id')
      .maybeSingle()

    if (completeError && completeError.code !== 'PGRST116') {
      console.error('[process-tryon] Failed to complete try-on record:', completeError)
    }

    if (!tryonRecord?.id) {
      const latestSnapshot = await getTryOnStatusSnapshot(serviceClient, tryonId)
      if (latestSnapshot.status !== 'processing' && isUserCancelledMessage(latestSnapshot.error_message)) {
        return new Response(JSON.stringify({
          error: 'USER_CANCELLED',
          message: 'Đã dừng thử đồ.',
          tryon_id: tryonId,
          gems_remaining: await fetchCurrentBalance(userClient, userId),
        }), {
          status: 409,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
    }

    console.log(`[process-tryon] Done in ${processingTime}ms, tryon_id: ${tryonRecord?.id || tryonId}`)
    return new Response(JSON.stringify({
      tryon_id: tryonRecord?.id || tryonId,
      result_image_url: resultImageUrl,
      gems_remaining: typeof newBalance === 'number' ? newBalance : profile.gems_balance - gemsRequired,
      gems_used: gemsRequired,
      cached: false,
      processing_time_ms: processingTime,
      provider: usedProvider,
      model: usedModel,
      prompt_used: finalPrompt || null,
      mode_used: edit_mode ? 'edit' : resolvedTryOnMode,
      model_profile: modelRoute.profile,
      warning,
      warning_codes: warningCodes,
      guard_results: guardResults,
    }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (error) {
    console.error('[process-tryon] Unexpected error:', error)
    let balanceAfterFailure: number | undefined
    if (gemsDeducted && serviceClient && userClient && userId && tryonId) {
      const snapshot = await getTryOnStatusSnapshot(serviceClient, tryonId)
      if (snapshot.status !== 'processing' && isUserCancelledMessage(snapshot.error_message)) {
        balanceAfterFailure = await fetchCurrentBalance(userClient, userId)
        return new Response(JSON.stringify({
          error: 'USER_CANCELLED',
          message: 'Đã dừng thử đồ.',
          tryon_id: tryonId,
          gems_remaining: balanceAfterFailure,
        }), {
          status: 409,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const refundResult = await refundTryOnIfProcessing(
        serviceClient,
        userId,
        tryonId,
        gemsRequired,
        `INTERNAL_ERROR: ${error instanceof Error ? error.message : String(error)}`,
      )
      balanceAfterFailure = refundResult.newBalance ?? await fetchCurrentBalance(userClient, userId)
    }

    const errorMessage = error instanceof Error ? error.message : String(error)
    const isImageFetchFailed = errorMessage.startsWith('IMAGE_FETCH_FAILED')
    const userMessage = isImageFetchFailed
      ? errorMessage.replace('IMAGE_FETCH_FAILED: ', '')
      : 'Lỗi hệ thống.'

    return new Response(JSON.stringify({
      error: isImageFetchFailed ? 'IMAGE_FETCH_FAILED' : 'INTERNAL_ERROR',
      message: userMessage,
      tryon_id: tryonId,
      gems_remaining: balanceAfterFailure,
    }), {
      status: isImageFetchFailed ? 422 : 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
