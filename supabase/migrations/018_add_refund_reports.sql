/**
 * File: 018_add_refund_reports.sql
 * Purpose: Tạo bảng refund_reports để lưu trữ ảnh bằng chứng khi user báo hoàn gem
 * Layer: Database
 *
 * Data Contract:
 * - Tạo bảng refund_reports: lưu composite image + metadata refund
 * - Tạo Storage bucket refund-reports (private)
 * - RLS policies: user chỉ INSERT cho mình, service role full access
 *
 * Flow:
 * 1. User nhấn "Không hài lòng" → refund gems
 * 2. Frontend ghép 3 ảnh (toàn thân + quần áo + kết quả) thành 1 composite
 * 3. Upload composite lên Storage, INSERT row vào refund_reports
 * 4. Admin review trên Dashboard
 */

-- ============================================================================
-- REFUND_REPORTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS refund_reports (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tryon_history_id    UUID REFERENCES tryon_history(id) ON DELETE SET NULL,

  -- Composite image: gộp ảnh toàn thân + quần áo + kết quả thành 1 ảnh
  composite_image_url TEXT,

  -- Individual URLs (backup reference để tra cứu riêng nếu cần)
  model_image_url     TEXT,           -- Ảnh toàn thân user
  clothing_image_url  TEXT,           -- Ảnh quần áo để thử
  result_image_url    TEXT,           -- Ảnh kết quả try-on

  -- Metadata
  reason              TEXT,           -- Lý do refund
  refund_amount       INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'reviewed', 'resolved')),
  admin_notes         TEXT,           -- Ghi chú admin khi review

  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_refund_reports_user
  ON refund_reports(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refund_reports_status
  ON refund_reports(status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_refund_reports_tryon
  ON refund_reports(tryon_history_id) WHERE tryon_history_id IS NOT NULL;

-- Comments
COMMENT ON TABLE refund_reports IS 'Lưu trữ ảnh bằng chứng khi user báo hoàn gem để phân tích nguyên nhân';
COMMENT ON COLUMN refund_reports.composite_image_url IS 'Ảnh ghép 3-in-1: toàn thân | quần áo | kết quả';
COMMENT ON COLUMN refund_reports.status IS 'Trạng thái review: pending/reviewed/resolved';

-- ============================================================================
-- RLS POLICIES
-- ============================================================================
ALTER TABLE refund_reports ENABLE ROW LEVEL SECURITY;

-- User chỉ INSERT được cho mình
CREATE POLICY "Users can insert own refund reports"
  ON refund_reports
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- User có thể xem reports của mình
CREATE POLICY "Users can read own refund reports"
  ON refund_reports
  FOR SELECT
  USING (auth.uid() = user_id);

-- Service role (admin) có full access qua default behavior (bypasses RLS)

-- ============================================================================
-- STORAGE BUCKET: refund-reports
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'refund-reports',
  'refund-reports',
  false,              -- Private bucket
  5242880,            -- 5MB limit (composite image)
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS: Users can upload to own folder
CREATE POLICY "Users can upload refund report images"
  ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'refund-reports'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Storage RLS: Users can read own refund report images
CREATE POLICY "Users can read own refund report images"
  ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'refund-reports'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================================
-- VERIFICATION
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'refund_reports') THEN
    RAISE EXCEPTION 'Table refund_reports was not created';
  END IF;
  RAISE NOTICE '✅ refund_reports table created successfully';
END $$;
