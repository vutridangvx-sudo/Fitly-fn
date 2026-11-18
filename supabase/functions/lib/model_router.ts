/**
 * File: model_router.ts
 * Purpose: Task-based model router — chọn model rẻ nhất đủ năng lực cho từng tác vụ, theo "model profile"
 * Layer: Infrastructure / Routing
 * Domain: AI Processing → [virtual try-on, image edit]
 * Deps: none (model ids mirror openrouter_executor.ts / call_openrouter_images_api.ts)
 *
 * Model profiles (chọn qua ai_config.image_model_profile, xem resolveModelProfile):
 *   - 'seedream'    (mặc định) → ByteDance Seedream trước, dự phòng Gemini Flash Preview / Pro
 *   - 'gemini_lite' → Gemini 3.1 Flash-Lite Image trước, dự phòng Gemini Flash Preview / Pro
 *   - 'gemini'      → hành vi cũ (Gemini Flash Preview cho try-on, Flash stable cho sửa nhẹ)
 *
 * HD luôn ưu tiên Gemini Pro ở mọi profile (user trả giá HD).
 * Fallback chỉ xảy ra khi model lỗi (4xx/5xx/hết retry), không phải khi ảnh trượt guard.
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
export const DEFAULT_SEEDREAM_MODEL = 'bytedance-seed/seedream-5-0-lite'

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
 * // → seedream profile: ['bytedance-seed/seedream-5-0-lite', 'google/gemini-3.1-flash-image-preview', 'google/gemini-3-pro-image-preview']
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

function make(profile: ModelProfile, candidates: string[], reason: string): ModelRouteResult {
  const unique = [...new Set(candidates)]
  return { candidates: unique, preferred: unique[0], reason, profile }
}
