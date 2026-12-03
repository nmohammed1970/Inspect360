-- Screen 09 Finance Stage 3 complete (NO Stage 4)
-- Additive only — never touches rent_* tables
-- Contabo: creativecloud on inspect360_dev / inspect360, then GRANT to inspect360

-- Reconciliation batch oversight
ALTER TABLE sc_import_batches
  ADD COLUMN IF NOT EXISTS external_status VARCHAR,
  ADD COLUMN IF NOT EXISTS period_label VARCHAR,
  ADD COLUMN IF NOT EXISTS period_locked BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expected_total NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS imported_total NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS correction_reason TEXT,
  ADD COLUMN IF NOT EXISTS correction_authorised_by_user_id VARCHAR,
  ADD COLUMN IF NOT EXISTS correction_authorised_at TIMESTAMP;

-- Receipts / arrears / supplier invoice refs
ALTER TABLE sc_balances
  ADD COLUMN IF NOT EXISTS outstanding_amount NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS dispute_flag BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hub_case_id VARCHAR,
  ADD COLUMN IF NOT EXISTS supplier_invoice_ref VARCHAR,
  ADD COLUMN IF NOT EXISTS cost_schedule_code VARCHAR,
  ADD COLUMN IF NOT EXISTS project_id VARCHAR,
  ADD COLUMN IF NOT EXISTS maintenance_request_id VARCHAR,
  ADD COLUMN IF NOT EXISTS work_order_id VARCHAR;

-- Apportionment preview (validated share; no demand issuance)
CREATE TABLE IF NOT EXISTS sc_apportionment_previews (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  lease_register_id VARCHAR,
  schedule_code VARCHAR NOT NULL,
  unit_label VARCHAR,
  share_basis VARCHAR NOT NULL DEFAULT 'percentage',
  share_percent NUMERIC(9, 4),
  share_amount NUMERIC(14, 2),
  validated_percent NUMERIC(9, 4),
  source_clause TEXT,
  effective_from TIMESTAMP,
  effective_to TIMESTAMP,
  reviewer_user_id VARCHAR,
  reviewed_at TIMESTAMP,
  status VARCHAR NOT NULL DEFAULT 'draft',
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sc_apportionment_block ON sc_apportionment_previews(block_id);

-- Demand preview references only (Stage 4 issues/posts)
CREATE TABLE IF NOT EXISTS sc_demand_previews (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  apportionment_preview_id VARCHAR,
  period_label VARCHAR NOT NULL,
  account_ref VARCHAR,
  schedule_code VARCHAR,
  preview_amount NUMERIC(14, 2) NOT NULL,
  currency VARCHAR NOT NULL DEFAULT 'GBP',
  external_demand_ref VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'preview',
  notes TEXT,
  created_by_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sc_demand_preview_block ON sc_demand_previews(block_id);

-- Reserves (restricted purpose + forecast)
CREATE TABLE IF NOT EXISTS sc_reserves (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  fund_name VARCHAR NOT NULL,
  restricted_purpose TEXT NOT NULL,
  balance_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  forecast_amount NUMERIC(14, 2),
  currency VARCHAR NOT NULL DEFAULT 'GBP',
  as_of TIMESTAMP,
  status VARCHAR NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sc_reserves_block ON sc_reserves(block_id);

-- Drawdown APPROVAL RECORD only — not a payment
CREATE TABLE IF NOT EXISTS sc_reserve_drawdown_approvals (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  reserve_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  requested_amount NUMERIC(14, 2) NOT NULL,
  purpose TEXT NOT NULL,
  status VARCHAR NOT NULL DEFAULT 'pending',
  requested_by_user_id VARCHAR,
  approved_by_user_id VARCHAR,
  approved_at TIMESTAMP,
  decision_notes TEXT,
  project_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sc_reserve_drawdowns_reserve ON sc_reserve_drawdown_approvals(reserve_id);

-- Year-end approved statement + publish (immutable once published)
CREATE TABLE IF NOT EXISTS sc_year_end_statements (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  period_label VARCHAR NOT NULL,
  title VARCHAR NOT NULL,
  status VARCHAR NOT NULL DEFAULT 'draft',
  statement_json JSONB,
  approved_by_user_id VARCHAR,
  approved_at TIMESTAMP,
  published_at TIMESTAMP,
  client_pack_id VARCHAR,
  published_by_user_id VARCHAR,
  immutable BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sc_year_end_period
  ON sc_year_end_statements(organization_id, block_id, period_label);
CREATE INDEX IF NOT EXISTS idx_sc_year_end_block ON sc_year_end_statements(block_id);

-- Contabo (run as creativecloud after creating tables):
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_apportionment_previews TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_demand_previews TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_reserves TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_reserve_drawdown_approvals TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_year_end_statements TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_import_batches TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_balances TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_budget_lines TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON sc_commitments TO inspect360;
