-- Partner Programme: simple mark-as-paid proof + comment on ledger rows
-- Contabo: run as creativecloud, then GRANT (columns inherit table grants).

ALTER TABLE commission_ledger
  ADD COLUMN IF NOT EXISTS payout_proof_url TEXT,
  ADD COLUMN IF NOT EXISTS payout_comment TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS paid_by_admin_id VARCHAR REFERENCES admin_users(id);
