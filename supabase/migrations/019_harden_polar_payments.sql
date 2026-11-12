-- ============================================================================
-- Migration: 019_harden_polar_payments
-- Purpose: Align payment schema with current Polar checkout + webhook flow
-- Date: 2026-04-04
-- ============================================================================

-- Gem package configuration: prefer product IDs for new Polar checkout sessions,
-- keep legacy price IDs for older setups.
ALTER TABLE gem_packages
  ADD COLUMN IF NOT EXISTS gateway_product_id TEXT;

COMMENT ON COLUMN gem_packages.gateway_product_id IS
  'Polar product ID used by the current Checkout Session API';
COMMENT ON COLUMN gem_packages.gateway_price_id IS
  'Legacy payment gateway price identifier kept for backward compatibility';

CREATE INDEX IF NOT EXISTS idx_gem_packages_gateway_product_id
  ON gem_packages(gateway_product_id)
  WHERE gateway_product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_gem_packages_gateway_price_id
  ON gem_packages(gateway_price_id)
  WHERE gateway_price_id IS NOT NULL;

-- Bring gem_transactions in sync with the RPC helpers used by the app.
ALTER TABLE gem_transactions
  ADD COLUMN IF NOT EXISTS description TEXT;

ALTER TABLE gem_transactions
  ADD COLUMN IF NOT EXISTS gateway_transaction_id TEXT;

ALTER TABLE gem_transactions
  ADD COLUMN IF NOT EXISTS gateway_provider TEXT DEFAULT 'manual';

COMMENT ON COLUMN gem_transactions.description IS
  'Human-readable explanation for the gem balance change';
COMMENT ON COLUMN gem_transactions.gateway_transaction_id IS
  'External gateway transaction/order identifier used for reconciliation';
COMMENT ON COLUMN gem_transactions.gateway_provider IS
  'Gateway/provider that created the transaction, e.g. polar, stripe, manual';

DO $$
DECLARE
  existing_constraint TEXT;
BEGIN
  SELECT con.conname
  INTO existing_constraint
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'gem_transactions'
    AND con.contype = 'c'
    AND (con.conname = 'gem_transactions_type_check'
         OR pg_get_constraintdef(con.oid) ILIKE '%type IN (%'
         OR pg_get_constraintdef(con.oid) ILIKE '%type = ANY%');

  IF existing_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE gem_transactions DROP CONSTRAINT %I', existing_constraint);
  END IF;
END $$;

ALTER TABLE gem_transactions
  ADD CONSTRAINT gem_transactions_type_check
  CHECK (type IN ('purchase', 'used', 'refund', 'bonus', 'tryon'));

CREATE INDEX IF NOT EXISTS idx_gem_transactions_gateway_lookup
  ON gem_transactions(gateway_provider, gateway_transaction_id)
  WHERE gateway_transaction_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_gem_transactions_gateway_purchase_unique
  ON gem_transactions(gateway_provider, gateway_transaction_id)
  WHERE gateway_transaction_id IS NOT NULL
    AND type = 'purchase';
