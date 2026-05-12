/**
 * File: model_router.ts
 * Purpose: Task-based smart model router — pick cheapest model capable for the job
 * Layer: Infrastructure / Routing
 * Domain: AI Processing → [virtual try-on, image edit]
 * Deps: openrouter_executor.ts (model name constants)
 *
 * Strategy:
 *   - HD quality         → Pro (maximum fidelity)
 *   - Light edits        → Flash stable (cheap, fast — edits don't need full body render)
 *   - General/heavy edit → Flash Preview
 *   - All try-on tasks   → Flash Preview first (same as original default)
 *
 * IMPORTANT — Why Flash stable is NOT used for try-on:
 *   gemini-2.5-flash-image produces lower-entropy images that fail Guard 1
 *   (entropy < 2.5 bits, edge density < 4.0) → 422 error, gem refund.
 *   Flash stable is only safe for edit mode where body rendering isn't required.
 *
 * Returns ordered candidate list: [preferred, ...fallbacks]
 * Caller passes this to callOpenRouterWithRetry — fallback chain is preserved.
 */

// ── Model name constants (mirror openrouter_executor.ts) ────────────────────
const MODEL_FLASH       = 'google/gemini-2.5-flash-image'          // Cheapest — edit only
const MODEL_FLASH_PRV   = 'google/gemini-3.1-flash-image-preview'  // Default try-on
const MODEL_PRO         = 'google/gemini-3-pro-image-preview'      // Highest quality

// ── Edit scopes that don't require body rendering — Flash is safe ────────────
const LIGHT_EDIT_SCOPES = new Set(['color', 'accessory', 'hairstyle', 'style', 'scene'])

// ── Pre-built ordered candidate lists ────────────────────────────────────────
// FLASH_EDIT_FIRST: for edit tasks only (no full body render needed)
const CANDIDATES_FLASH_EDIT   = [MODEL_FLASH,     MODEL_FLASH_PRV, MODEL_PRO]
// PRV_FIRST: default for all try-on tasks (preserves original behavior)
const CANDIDATES_PRV_FIRST    = [MODEL_FLASH_PRV,  MODEL_PRO,       MODEL_FLASH]
// PRO_FIRST: HD quality
const CANDIDATES_PRO_FIRST    = [MODEL_PRO,        MODEL_FLASH_PRV, MODEL_FLASH]

// ── Public types ─────────────────────────────────────────────────────────────

export interface TryOnTaskContext {
  editMode:    boolean
  editScope?:  string           // 'color' | 'accessory' | 'hairstyle' | 'style' | 'scene' | 'general'
  tryOnMode?:  'copy_outfit' | 'style_items'
  quality:     'standard' | 'hd'
  itemCount:   number           // number of clothing items (0 for edit mode)
}

export interface ModelRouteResult {
  candidates: string[]          // ordered list: [preferred, ...fallbacks]
  preferred:  string            // shortcut to candidates[0]
  reason:     string            // human-readable routing rationale (for logs)
}

// ── Main router ──────────────────────────────────────────────────────────────

/**
 * Select ordered model candidates based on task context.
 *
 * @example
 * // Edit mode: Flash first (safe — no body render)
 * routeModel({ editMode: true, editScope: 'color', quality: 'standard', itemCount: 0 })
 * // → { preferred: 'google/gemini-2.5-flash-image', reason: 'edit:light-scope(color) → Flash' }
 *
 * // Try-on: Flash Preview first (same as original, avoids Guard 1 failures)
 * routeModel({ editMode: false, tryOnMode: 'style_items', quality: 'standard', itemCount: 2 })
 * // → { preferred: 'google/gemini-3.1-flash-image-preview', reason: 'tryon:standard → Flash Preview' }
 */
export function routeModel(ctx: TryOnTaskContext): ModelRouteResult {
  // [STEP 1] HD quality always warrants Pro — fidelity over cost
  if (ctx.quality === 'hd') {
    return make(CANDIDATES_PRO_FIRST, `hd-quality → Pro`)
  }

  // [STEP 2] Edit mode routing
  // Edit tasks don't render a full body → Flash stable is safe and cheap
  if (ctx.editMode) {
    const scope = ctx.editScope || 'general'

    // Light scopes: color swap, accessory, hairstyle, style, scene → Flash
    if (LIGHT_EDIT_SCOPES.has(scope)) {
      return make(CANDIDATES_FLASH_EDIT, `edit:light-scope(${scope}) → Flash`)
    }

    // General/auto edit — Flash Preview (ambiguous prompts need more capability)
    return make(CANDIDATES_PRV_FIRST, `edit:general-scope(${scope}) → Flash Preview`)
  }

  // [STEP 3] Try-on routing
  // ALL try-on tasks use Flash Preview first — same as original behavior.
  // Flash stable causes Guard 1 failures (low-entropy images) for full body renders.
  return make(CANDIDATES_PRV_FIRST, `tryon:standard(mode=${ctx.tryOnMode ?? 'auto'}, n=${ctx.itemCount}) → Flash Preview`)
}

function make(candidates: string[], reason: string): ModelRouteResult {
  return { candidates, preferred: candidates[0], reason }
}
