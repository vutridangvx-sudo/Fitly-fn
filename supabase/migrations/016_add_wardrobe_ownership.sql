/**
 * File: 016_add_wardrobe_ownership.sql
 * Purpose: Thêm cột is_owned để phân biệt quần áo đã sở hữu vs chưa sở hữu
 * Layer: Database
 *
 * Data Contract:
 * - is_owned = TRUE: quần áo user thực sự có trong tủ (uploaded, đánh dấu đã mua)
 * - is_owned = FALSE: quần áo từ web stores user muốn thử nhưng chưa mua (wishlist)
 *
 * Logic mặc định:
 * - Items uploaded từ device (storage_type = 'supabase') → is_owned = TRUE
 * - Items lưu từ web (storage_type = 'external') → is_owned = FALSE
 */

-- Thêm cột is_owned
ALTER TABLE wardrobe_items
ADD COLUMN IF NOT EXISTS is_owned BOOLEAN NOT NULL DEFAULT FALSE;

-- Index cho filter nhanh theo ownership
CREATE INDEX IF NOT EXISTS idx_wardrobe_ownership
  ON wardrobe_items(user_id, is_owned);

-- Cập nhật items hiện tại: uploaded items (supabase storage) → đánh dấu is_owned
UPDATE wardrobe_items
SET is_owned = TRUE
WHERE storage_type = 'supabase';

-- Comment
COMMENT ON COLUMN wardrobe_items.is_owned IS
  'TRUE = user sở hữu thực tế, FALSE = wishlist (chưa mua)';
