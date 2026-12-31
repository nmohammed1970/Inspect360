-- Records which admin approved a partner commission for payment. A different admin marks it as paid.
-- Additive only. Applied automatically by scripts/migrate.mjs on deploy.

ALTER TABLE commission_ledger ADD COLUMN IF NOT EXISTS payout_approved_by_admin_id varchar;
ALTER TABLE commission_ledger ADD COLUMN IF NOT EXISTS payout_approved_at timestamp;
