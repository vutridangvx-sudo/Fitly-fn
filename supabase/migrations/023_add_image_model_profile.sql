/**
 * File: 023_add_image_model_profile.sql
 * Purpose: Chọn bộ model sinh ảnh cho try-on/edit mà không cần deploy lại Edge Function
 * Layer: Database
 * Domain: AI Processing → [model routing]
 * Deps: 006_ai_config.sql, 022_gem_ledger_and_chargebacks.sql (column grants)
 *
 * Giá trị:
 *   'seedream'    — ByteDance Seedream 5.0 Flash qua OpenRouter Images API (mặc định, rẻ nhất)
 *   'gemini_lite' — Gemini 3.1 Flash-Lite Image (Nano Banana 2 Lite)
 *   'gemini'      — hành vi cũ: Gemini 3.1 Flash Image Preview
 * Cost guard: khi model chính lỗi KHÔNG tự chuyển sang model đắt hơn — try-on thất bại và gem
 * được hoàn. HD (user trả giá HD) dùng Gemini Pro.
 *
 * Đổi profile:
 *   UPDATE ai_config SET image_model_profile = 'gemini_lite' WHERE id = 'default';
 *
 * Client không đọc được cột này (022 chỉ GRANT SELECT id, cost_standard, cost_hd).
 */

ALTER TABLE public.ai_config
  ADD COLUMN IF NOT EXISTS image_model_profile TEXT NOT NULL DEFAULT 'seedream';

ALTER TABLE public.ai_config
  DROP CONSTRAINT IF EXISTS ai_config_image_model_profile_check;

ALTER TABLE public.ai_config
  ADD CONSTRAINT ai_config_image_model_profile_check
  CHECK (image_model_profile IN ('seedream', 'gemini_lite', 'gemini'));

COMMENT ON COLUMN public.ai_config.image_model_profile IS
  'Bộ model sinh ảnh: seedream | gemini_lite | gemini (legacy). Đọc bởi process-tryon (service role).';
