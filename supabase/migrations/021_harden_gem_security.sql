/**
 * File: 021_harden_gem_security.sql
 * Purpose: Chặn mọi đường gian lận gem từ client (anon/authenticated)
 * Layer: Database Security
 * Domain: Gems / Billing
 * Deps: 001, 002, 003, 014, 015, 016, 019
 *
 * Lỗ hổng được đóng:
 * 1. profiles UPDATE policy không giới hạn cột → user tự set gems_balance / wardrobe_items_count.
 * 2. add_gems / deduct_gems (SECURITY DEFINER) + refund_gems_atomic ... gọi được qua PostgREST RPC
 *    bởi anon/authenticated với p_user_id/p_amount tùy ý (deduct_gems với amount âm = cộng gem).
 * 3. tryon_history INSERT/UPDATE bởi user → giả gems_used/status rồi gọi cancel-tryon để được hoàn gem.
 * 4. gem_transactions có thể bị user ghi (tùy cấu hình live DB) → làm bẩn sổ cái.
 * 5. View wardrobe_quota_status chạy với quyền owner → lộ email toàn bộ user.
 * 6. Hoàn gem "Không hài lòng" chỉ được kiểm tra ở client → thay bằng refund_unsatisfied_tryon (server).
 *
 * Nguyên tắc: chỉ service_role (Edge Functions) và SECURITY DEFINER functions được thay đổi gem.
 * Guard dựa trên current_user: PostgREST chạy request của user với role anon/authenticated;
 * bên trong SECURITY DEFINER function current_user = owner (postgres) nên vẫn được phép.
 *
 * DEPLOY ORDER: chạy migration này TRƯỚC, sau đó deploy Edge Functions + extension mới.
 * Chạy thử trên staging trước khi áp dụng production.
 */

BEGIN;

-- ============================================================================
-- 1. PROFILES — khóa các cột liên quan tới gem / quota
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_profiles_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- User tự insert profile (policy cho phép) không được tự cấp gem
    NEW.gems_balance := 0;
    NEW.wardrobe_items_count := 0;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.gems_balance IS DISTINCT FROM OLD.gems_balance
     OR NEW.wardrobe_items_count IS DISTINCT FROM OLD.wardrobe_items_count THEN
    RAISE EXCEPTION 'PROTECTED_COLUMN: gems_balance, wardrobe_items_count chỉ được thay đổi bởi server'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_guard_protected_columns ON public.profiles;
CREATE TRIGGER profiles_guard_protected_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_protected_columns();

-- ============================================================================
-- 2. TRYON_HISTORY — user chỉ được đọc, xóa, và cập nhật result_image_url
-- ============================================================================
ALTER TABLE public.tryon_history
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refund_reason TEXT;

COMMENT ON COLUMN public.tryon_history.refunded_at IS
  'Thời điểm hoàn gem "Không hài lòng" (NULL = chưa hoàn). Chỉ server ghi.';

-- Insert chỉ qua Edge Functions (service_role)
DROP POLICY IF EXISTS "Service role can insert history" ON public.tryon_history;
REVOKE INSERT ON public.tryon_history FROM anon, authenticated;

-- Extension cập nhật result_image_url sau khi upload ảnh vĩnh viễn → giữ UPDATE theo hàng,
-- nhưng trigger bên dưới chặn mọi cột khác (status, gems_used, refunded_at, ...)
DROP POLICY IF EXISTS "Service role can update history" ON public.tryon_history;
DROP POLICY IF EXISTS "Users can update own history result url" ON public.tryon_history;
CREATE POLICY "Users can update own history result url"
  ON public.tryon_history FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.guard_tryon_history_user_updates()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - 'result_image_url' - 'updated_at')
     IS DISTINCT FROM (to_jsonb(OLD) - 'result_image_url' - 'updated_at') THEN
    RAISE EXCEPTION 'PROTECTED_COLUMN: user chỉ được cập nhật result_image_url của tryon_history'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tryon_history_guard_user_updates ON public.tryon_history;
CREATE TRIGGER tryon_history_guard_user_updates
  BEFORE UPDATE ON public.tryon_history
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_tryon_history_user_updates();

-- ============================================================================
-- 3. GEM_TRANSACTIONS / RATE_LIMITS — sổ cái chỉ server ghi
-- ============================================================================
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.gem_transactions FROM anon, authenticated;
REVOKE ALL ON public.rate_limits FROM anon, authenticated;

-- Mỗi try-on chỉ được hoàn "Không hài lòng" đúng 1 lần (defense in depth)
CREATE UNIQUE INDEX IF NOT EXISTS idx_gem_tx_unsatisfied_refund_once
  ON public.gem_transactions(tryon_id)
  WHERE type = 'refund' AND description = 'UNSATISFIED_REFUND' AND tryon_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_gem_tx_unsatisfied_refund_recent
  ON public.gem_transactions(user_id, created_at DESC)
  WHERE type = 'refund' AND description = 'UNSATISFIED_REFUND';

-- ============================================================================
-- 4. Sửa add_gems / deduct_gems: chặn amount <= 0, cố định search_path
-- ============================================================================
CREATE OR REPLACE FUNCTION public.deduct_gems(
    p_user_id UUID,
    p_amount INTEGER,
    p_description TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_current_balance INTEGER;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Amount must be > 0';
    END IF;

    SELECT gems_balance INTO v_current_balance
    FROM profiles
    WHERE id = p_user_id
    FOR UPDATE;

    IF v_current_balance IS NULL THEN
        RAISE EXCEPTION 'User % not found', p_user_id;
    END IF;

    IF v_current_balance < p_amount THEN
        RAISE EXCEPTION 'Insufficient gems. Current: %, Required: %', v_current_balance, p_amount;
    END IF;

    UPDATE profiles
    SET gems_balance = gems_balance - p_amount,
        updated_at = NOW()
    WHERE id = p_user_id;

    INSERT INTO gem_transactions (user_id, amount, type, description)
    VALUES (p_user_id, -p_amount, 'used', p_description);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_gems(
    p_user_id UUID,
    p_amount INTEGER,
    p_description TEXT DEFAULT NULL,
    p_transaction_type TEXT DEFAULT 'bonus',
    p_gateway_transaction_id TEXT DEFAULT NULL,
    p_gateway_provider TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Amount must be > 0';
    END IF;

    IF p_transaction_type NOT IN ('purchase', 'bonus', 'refund') THEN
        RAISE EXCEPTION 'Invalid transaction type: %', p_transaction_type;
    END IF;

    UPDATE profiles
    SET gems_balance = gems_balance + p_amount,
        updated_at = NOW()
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User % not found', p_user_id;
    END IF;

    INSERT INTO gem_transactions (
        user_id, amount, type, description, gateway_transaction_id, gateway_provider
    )
    VALUES (
        p_user_id, p_amount, p_transaction_type, p_description,
        p_gateway_transaction_id, p_gateway_provider
    );
END;
$$;

-- ============================================================================
-- 5. refund_unsatisfied_tryon — hoàn gem "Không hài lòng", toàn bộ rule ở server
-- ============================================================================
-- Rule:
--   - try-on thuộc user, status = 'completed', chưa từng hoàn (refunded_at IS NULL)
--   - trong vòng 24h kể từ khi hoàn tất
--   - hoàn đúng gems_used đã trừ (không nhận amount từ client)
--   - tối đa 3 lần hoàn "Không hài lòng" / 24h / user (đếm trên sổ cái, user không xóa được)
CREATE OR REPLACE FUNCTION public.refund_unsatisfied_tryon(
    p_user_id UUID,
    p_tryon_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS TABLE(refunded_amount INTEGER, new_balance INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    c_refund_window CONSTANT INTERVAL := INTERVAL '24 hours';
    c_daily_limit   CONSTANT INTEGER  := 3;
    v_tryon   tryon_history%ROWTYPE;
    v_recent  INTEGER;
    v_balance INTEGER;
BEGIN
    IF p_user_id IS NULL OR p_tryon_id IS NULL THEN
        RAISE EXCEPTION 'REFUND_INVALID_INPUT';
    END IF;

    -- Serialize mọi refund của cùng user (chống race khi đếm daily limit)
    PERFORM 1 FROM profiles WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'REFUND_USER_NOT_FOUND';
    END IF;

    SELECT * INTO v_tryon
    FROM tryon_history
    WHERE id = p_tryon_id AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'REFUND_TRYON_NOT_FOUND';
    END IF;

    IF v_tryon.refunded_at IS NOT NULL THEN
        RAISE EXCEPTION 'REFUND_ALREADY_REFUNDED';
    END IF;

    IF v_tryon.status IS DISTINCT FROM 'completed' THEN
        RAISE EXCEPTION 'REFUND_NOT_ELIGIBLE';
    END IF;

    IF COALESCE(v_tryon.gems_used, 0) <= 0 THEN
        RAISE EXCEPTION 'REFUND_NOTHING_TO_REFUND';
    END IF;

    IF COALESCE(v_tryon.completed_at, v_tryon.created_at) < NOW() - c_refund_window THEN
        RAISE EXCEPTION 'REFUND_WINDOW_EXPIRED';
    END IF;

    SELECT COUNT(*) INTO v_recent
    FROM gem_transactions
    WHERE user_id = p_user_id
      AND type = 'refund'
      AND description = 'UNSATISFIED_REFUND'
      AND created_at > NOW() - INTERVAL '24 hours';

    IF v_recent >= c_daily_limit THEN
        RAISE EXCEPTION 'REFUND_DAILY_LIMIT';
    END IF;

    UPDATE tryon_history
    SET refunded_at = NOW(),
        refund_reason = LEFT(p_reason, 500)
    WHERE id = p_tryon_id;

    UPDATE profiles
    SET gems_balance = gems_balance + v_tryon.gems_used,
        updated_at = NOW()
    WHERE id = p_user_id
    RETURNING gems_balance INTO v_balance;

    INSERT INTO gem_transactions (user_id, amount, type, description, tryon_id)
    VALUES (p_user_id, v_tryon.gems_used, 'refund', 'UNSATISFIED_REFUND', p_tryon_id);

    RETURN QUERY SELECT v_tryon.gems_used, v_balance;
END;
$$;

COMMENT ON FUNCTION public.refund_unsatisfied_tryon IS
  'Hoàn gem "Không hài lòng": 1 lần/try-on, trong 24h, tối đa 3 lần/24h/user. Chỉ service_role.';

-- ============================================================================
-- 6. Thu hồi quyền EXECUTE của mọi hàm gem/quota/rate-limit khỏi client
--    (lặp theo tên để bao cả các overload có thể tồn tại trên live DB)
-- ============================================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'add_gems', 'add_gems_purchase', 'deduct_gems', 'deduct_gems_atomic',
        'refund_gems_atomic', 'refund_unsatisfied_tryon',
        'get_gems_balance', 'has_enough_gems',
        'get_free_wardrobe_slots', 'requires_gems_for_wardrobe',
        'check_rate_limit', 'cleanup_old_rate_limits'
      ])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.signature);
  END LOOP;
END $$;

-- ============================================================================
-- 7. View wardrobe_quota_status — không cho client đọc (lộ email toàn bộ user)
-- ============================================================================
ALTER VIEW IF EXISTS public.wardrobe_quota_status SET (security_invoker = true);
REVOKE ALL ON public.wardrobe_quota_status FROM anon, authenticated;

COMMIT;

-- ============================================================================
-- VERIFY (chạy thủ công sau khi apply, với JWT của 1 user thường):
--   PATCH /rest/v1/profiles?id=eq.<uid>  {"gems_balance": 999}       → 403/42501
--   POST  /rest/v1/rpc/add_gems                                       → 401/403 permission denied
--   POST  /rest/v1/rpc/refund_gems_atomic                             → permission denied
--   POST  /rest/v1/tryon_history {...}                                → permission denied
--   PATCH /rest/v1/tryon_history?id=eq.<id> {"gems_used": 999}        → 42501
--   PATCH /rest/v1/tryon_history?id=eq.<id> {"result_image_url": ".."} → OK
--   GET   /rest/v1/wardrobe_quota_status                              → permission denied
-- ============================================================================
