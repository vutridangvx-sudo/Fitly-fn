/**
 * File: 022_gem_ledger_and_chargebacks.sql
 * Purpose: Thu hồi gem khi đơn Polar bị hoàn tiền + ẩn system_prompt của ai_config khỏi client
 * Layer: Database
 * Domain: Gems / Billing
 * Deps: 001, 006, 019, 021
 *
 * Thay đổi:
 * 1. profiles.gems_balance được phép âm — chỉ xảy ra khi user đã tiêu gem rồi hoàn tiền đơn mua
 *    (nợ gem). Mọi hàm trừ gem cho try-on vẫn yêu cầu balance >= cost nên user nợ không dùng được.
 *    Client vẫn không sửa được cột này (trigger ở 021).
 * 2. gem_transactions.type thêm 'purchase_refund'.
 * 3. reverse_gem_purchase(): thu hồi gem theo tỷ lệ hoàn tiền, idempotent (chỉ trừ phần chênh lệch).
 * 4. ai_config: client chỉ đọc được id, cost_standard, cost_hd (không đọc system_prompt / model).
 */

BEGIN;

-- ============================================================================
-- 1. Cho phép số dư âm (nợ gem do chargeback/refund)
-- ============================================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public'
      AND rel.relname = 'profiles'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%gems_balance%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

COMMENT ON COLUMN public.profiles.gems_balance IS
  'Số dư gems. Có thể âm khi đơn mua bị hoàn tiền sau khi đã tiêu gem (nợ).';

-- ============================================================================
-- 2. Loại giao dịch 'purchase_refund'
-- ============================================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public'
      AND rel.relname = 'gem_transactions'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.gem_transactions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.gem_transactions
  ADD CONSTRAINT gem_transactions_type_check
  CHECK (type IN ('purchase', 'used', 'refund', 'bonus', 'tryon', 'purchase_refund'));

-- ============================================================================
-- 3. reverse_gem_purchase — thu hồi gem khi đơn mua bị hoàn tiền
-- ============================================================================
-- p_refund_ratio: 0..1, phần đơn đã hoàn (lũy kế). Gọi lặp lại với cùng/lớn hơn ratio là an toàn:
-- chỉ trừ thêm phần chênh lệch so với tổng đã thu hồi trước đó.
CREATE OR REPLACE FUNCTION public.reverse_gem_purchase(
    p_gateway_provider TEXT,
    p_gateway_transaction_id TEXT,
    p_refund_ratio NUMERIC
)
RETURNS TABLE(user_id UUID, gems_reversed INTEGER, new_balance INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id   UUID;
    v_purchased INTEGER;
    v_already   INTEGER;
    v_target    INTEGER;
    v_delta     INTEGER;
    v_balance   INTEGER;
BEGIN
    IF p_gateway_provider IS NULL OR p_gateway_transaction_id IS NULL
       OR p_refund_ratio IS NULL OR p_refund_ratio <= 0 THEN
        RAISE EXCEPTION 'REVERSAL_INVALID_INPUT';
    END IF;

    SELECT t.user_id, t.amount INTO v_user_id, v_purchased
    FROM gem_transactions t
    WHERE t.gateway_provider = p_gateway_provider
      AND t.gateway_transaction_id = p_gateway_transaction_id
      AND t.type = 'purchase'
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PURCHASE_NOT_FOUND';
    END IF;

    -- Serialize theo user để tính chênh lệch chính xác khi webhook đến song song
    PERFORM 1 FROM profiles WHERE id = v_user_id FOR UPDATE;

    SELECT COALESCE(-SUM(t.amount), 0)::INTEGER INTO v_already
    FROM gem_transactions t
    WHERE t.gateway_provider = p_gateway_provider
      AND t.gateway_transaction_id = p_gateway_transaction_id
      AND t.type = 'purchase_refund';

    v_target := FLOOR(v_purchased * LEAST(p_refund_ratio, 1))::INTEGER;
    v_delta := v_target - v_already;

    IF v_delta <= 0 THEN
        SELECT gems_balance INTO v_balance FROM profiles WHERE id = v_user_id;
        RETURN QUERY SELECT v_user_id, 0, v_balance;
        RETURN;
    END IF;

    UPDATE profiles
    SET gems_balance = gems_balance - v_delta,
        updated_at = NOW()
    WHERE id = v_user_id
    RETURNING gems_balance INTO v_balance;

    INSERT INTO gem_transactions (
        user_id, amount, type, description, gateway_transaction_id, gateway_provider
    ) VALUES (
        v_user_id, -v_delta, 'purchase_refund',
        'Purchase refunded (' || ROUND(LEAST(p_refund_ratio, 1) * 100) || '%)',
        p_gateway_transaction_id, p_gateway_provider
    );

    RETURN QUERY SELECT v_user_id, v_delta, v_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_gem_purchase(TEXT, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_gem_purchase(TEXT, TEXT, NUMERIC) TO service_role;

COMMENT ON FUNCTION public.reverse_gem_purchase IS
  'Thu hồi gem khi đơn mua bị hoàn tiền (idempotent theo tỷ lệ lũy kế). Chỉ service_role.';

-- ============================================================================
-- 4. ai_config — client chỉ đọc giá gem, không đọc prompt/model
-- ============================================================================
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.ai_config FROM anon, authenticated;
GRANT SELECT (id, cost_standard, cost_hd) ON public.ai_config TO anon, authenticated;

COMMIT;
