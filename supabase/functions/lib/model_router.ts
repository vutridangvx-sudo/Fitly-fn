/**
 * File: model_router.ts
 * Purpose: Task-based model router — chọn model rẻ nhất đủ năng lực cho từng tác vụ, theo "model profile"
 * Layer: Infrastructure / Routing
 * Domain: AI Processing → [virtual try-on, image edit]
 * Deps: none (model ids mirror openrouter_executor.ts / call_openrouter_images_api.ts)
 *
 * Model profiles (chọn qua ai_config.image_model_profile, xem resolveModelProfile):
 *   - 'seedream'    (mặc định) → ByteDance Seedream 5.0 Flash, không fallback
 *   - 'gemini_lite' → Gemini 3.1 Flash-Lite Image, không fallback
 *   - 'gemini'      → Gemini Flash Preview cho try-on (fallback Flash stable), Flash stable cho sửa nhẹ
 *
 * HD luôn ưu tiên Gemini Pro ở mọi profile (user trả giá HD).
 * Fallback chỉ xảy ra khi model lỗi (4xx/5xx/hết retry), không phải khi ảnh trượt guard.
 *
 * COST GUARD — không bao giờ tự chuyển sang model ĐẮT HƠN model chính:
 *   fallback chỉ giữ model có giá đã biết <= giá model chính (MODEL_PRICE_USD).
 *   Model chính không rõ giá (vd SEEDREAM_MODEL tùy chỉnh) → không có fallback.
 *   Seedream 5.0 Flash là model rẻ nhất nên profile 'seedream' KHÔNG có fallback:
 *   lỗi → try-on thất bại và gem được hoàn (không tốn tiền model đắt).
 *
 * IMPORTANT — Why Flash stable is NOT used for try-on:
 *   gemini-2.5-flash-image produces lower-entropy images that fail Guard 1
 *   (entropy < 2.5 bits, edge density < 4.0) → 422 error, gem refund.
 *   Flash stable is only safe for edit mode where body rendering isn't required.
 */

// ── Model ids ────────────────────────────────────────────────────────────────
export const MODEL_FLASH      = 'google/gemini-2.5-flash-image'          // Cheapest Gemini — edit only
export const MODEL_FLASH_PRV  = 'google/gemini-3.1-flash-image-preview'  // Legacy default try-on
export const MODEL_FLASH_LITE = 'google/gemini-3.1-flash-lite-image'     // Nano Banana 2 Lite
export const MODEL_PRO        = 'google/gemini-3-pro-image-preview'      // Highest quality
// Seedream chạy qua OpenRouter Images API. Có thể đổi bản (flash / lite / pro) bằng env SEEDREAM_MODEL.
export const DEFAULT_SEEDREAM_MODEL = 'bytedance-seed/seedream-5-0-flash'

/**
 * Giá ước tính USD / ảnh (1K) — chỉ dùng để so sánh rẻ/đắt khi chọn fallback.
 * Cập nhật khi nhà cung cấp đổi giá. Model không có trong bảng = "không rõ giá".
 */
export const MODEL_PRICE_USD: Readonly<Record<string, number>> = Object.freeze({
  'bytedance-seed/seedream-5-0-flash': 0.018,
  'bytedance-seed/seedream-5-0-lite':  0.035,
  'bytedance-seed/seedream-5-0-pro':   0.045,
  [MODEL_FLASH_LITE]:                  0.034,
  [MODEL_FLASH]:                       0.039,
  [MODEL_FLASH_PRV]:                   0.067,
  [MODEL_PRO]:                         0.134,
})

export const MODEL_PROFILES = ['seedream', 'gemini_lite', 'gemini'] as const
export type ModelProfile = typeof MODEL_PROFILES[number]
export const DEFAULT_MODEL_PROFILE: ModelProfile = 'seedream'

// ── Edit scopes that don't require body rendering ────────────────────────────
const LIGHT_EDIT_SCOPES = new Set(['color', 'accessory', 'style', 'scene'])

// ── Public types ─────────────────────────────────────────────────────────────

export interface TryOnTaskContext {
  editMode:      boolean
  editScope?:    string           // 'color' | 'accessory' | 'style' | 'scene' | 'general'
  tryOnMode?:    'copy_outfit' | 'style_items'
  quality:       'standard' | 'hd'
  itemCount:     number           // number of clothing items (0 for edit mode)
  modelProfile?: ModelProfile     // default: DEFAULT_MODEL_PROFILE
  seedreamModel?: string          // override Seedream model id (env SEEDREAM_MODEL)
}

export interface ModelRouteResult {
  candidates: string[]          // ordered list: [preferred, ...fallbacks]
  preferred:  string            // shortcut to candidates[0]
  reason:     string            // human-readable routing rationale (for logs)
  profile:    ModelProfile
}

// ── Profile resolution ───────────────────────────────────────────────────────

export function isModelProfile(value: unknown): value is ModelProfile {
  return typeof value === 'string' && (MODEL_PROFILES as readonly string[]).includes(value)
}

/**
 * Chọn profile theo thứ tự ưu tiên: override hợp lệ (staging/test) → ai_config → env → mặc định.
 */
export function resolveModelProfile(...sources: unknown[]): ModelProfile {
  for (const source of sources) {
    const normalized = typeof source === 'string' ? source.trim().toLowerCase() : source
    if (isModelProfile(normalized)) return normalized
  }
  return DEFAULT_MODEL_PROFILE
}

// ── Main router ──────────────────────────────────────────────────────────────

/**
 * Select ordered model candidates based on task context + model profile.
 *
 * @example
 * routeModel({ editMode: false, quality: 'standard', itemCount: 2 })
 * // → seedream profile: ['bytedance-seed/seedream-5-0-flash'] (không fallback — không có model nào rẻ hơn)
 */
export function routeModel(ctx: TryOnTaskContext): ModelRouteResult {
  const profile = resolveModelProfile(ctx.modelProfile)
  const seedream = (ctx.seedreamModel || '').trim() || DEFAULT_SEEDREAM_MODEL

  // [STEP 1] HD quality always warrants Pro — fidelity over cost
  if (ctx.quality === 'hd') {
    return make(profile, [MODEL_PRO, MODEL_FLASH_PRV, MODEL_FLASH], 'hd-quality → Pro')
  }

  // Model "chính" của profile cho try-on / sửa ảnh
  const primary = profile === 'seedream'
    ? seedream
    : profile === 'gemini_lite'
      ? MODEL_FLASH_LITE
      : null

  // [STEP 2] Edit mode routing
  if (ctx.editMode) {
    const scope = ctx.editScope || 'general'
    const isLight = LIGHT_EDIT_SCOPES.has(scope)

    if (primary) {
      const fallbacks = isLight ? [MODEL_FLASH, MODEL_FLASH_PRV] : [MODEL_FLASH_PRV, MODEL_PRO]
      return make(profile, [primary, ...fallbacks], `edit:${scope} → ${profile}`)
    }
    return isLight
      ? make(profile, [MODEL_FLASH, MODEL_FLASH_PRV, MODEL_PRO], `edit:light-scope(${scope}) → Flash`)
      : make(profile, [MODEL_FLASH_PRV, MODEL_PRO, MODEL_FLASH], `edit:general-scope(${scope}) → Flash Preview`)
  }

  // [STEP 3] Try-on routing
  const reason = `tryon:standard(mode=${ctx.tryOnMode ?? 'auto'}, n=${ctx.itemCount}) → ${profile}`
  if (primary) {
    return make(profile, [primary, MODEL_FLASH_PRV, MODEL_PRO], reason)
  }
  return make(profile, [MODEL_FLASH_PRV, MODEL_PRO, MODEL_FLASH], reason)
}

/**
 * Giữ model chính + các fallback có giá đã biết <= giá model chính.
 * Model chính không rõ giá → chỉ giữ model chính.
 */
export function capFallbacksToPrimaryPrice(candidates: string[]): string[] {
  const unique = [...new Set(candidates)]
  const [primary, ...fallbacks] = unique
  const primaryPrice = MODEL_PRICE_USD[primary]
  if (primaryPrice === undefined) return [primary]
  return [primary, ...fallbacks.filter(model => {
    const price = MODEL_PRICE_USD[model]
    return price !== undefined && price <= primaryPrice
  })]
}

/** Model rẻ nhất của profile cho tác vụ phụ (tách quần áo khỏi ảnh mẫu...). */
export function selectAuxiliaryImageModel(profile: ModelProfile, seedreamModel?: string): string {
  if (profile === 'seedream') return (seedreamModel || '').trim() || DEFAULT_SEEDREAM_MODEL
  if (profile === 'gemini_lite') return MODEL_FLASH_LITE
  return MODEL_FLASH
}

/**
 * Model cho lượt sửa lại ảnh sau khi guard phát hiện lệch.
 * Standard: dùng đúng chuỗi của route (đã cap giá). HD: không leo lên Pro lần nữa — dùng
 * Gemini Flash Preview như hành vi cũ (rẻ hơn Pro).
 */
export function selectRefinementCandidates(route: ModelRouteResult, quality: 'standard' | 'hd'): string[] {
  if (quality === 'hd') return capFallbacksToPrimaryPrice([MODEL_FLASH_PRV, MODEL_FLASH])
  return route.candidates
}

function make(profile: ModelProfile, candidates: string[], reason: string): ModelRouteResult {
  const capped = capFallbacksToPrimaryPrice(candidates)
  return { candidates: capped, preferred: capped[0], reason, profile }
}
