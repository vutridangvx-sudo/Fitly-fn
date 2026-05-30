ALTER TABLE tryon_history
  ADD COLUMN IF NOT EXISTS metadata_debug JSONB;
