-- Screen 05 (Assets & Plant): unique ref, risk/service regime, lifecycle, QR rotate
-- Contabo: creativecloud on inspect360_dev / inspect360, then GRANT to inspect360

ALTER TABLE asset_inventory
  ADD COLUMN IF NOT EXISTS qr_rotated_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS asset_ref VARCHAR,
  ADD COLUMN IF NOT EXISTS asset_status VARCHAR NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS retirement_reason TEXT,
  ADD COLUMN IF NOT EXISTS retired_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS risk_level VARCHAR,
  ADD COLUMN IF NOT EXISTS service_regime VARCHAR,
  ADD COLUMN IF NOT EXISTS asset_owner VARCHAR,
  ADD COLUMN IF NOT EXISTS manufacturer VARCHAR,
  ADD COLUMN IF NOT EXISTS installation_date TIMESTAMP,
  ADD COLUMN IF NOT EXISTS replacement_year INTEGER,
  ADD COLUMN IF NOT EXISTS replacement_estimate NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS replacement_currency VARCHAR DEFAULT 'GBP',
  ADD COLUMN IF NOT EXISTS replacement_estimate_date TIMESTAMP,
  ADD COLUMN IF NOT EXISTS replacement_estimate_source TEXT,
  ADD COLUMN IF NOT EXISTS replacement_confidence VARCHAR,
  ADD COLUMN IF NOT EXISTS replacement_condition_basis TEXT,
  ADD COLUMN IF NOT EXISTS funding_proposal_status VARCHAR DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS funding_proposal_notes TEXT,
  ADD COLUMN IF NOT EXISTS funding_proposal_reviewer_user_id VARCHAR,
  ADD COLUMN IF NOT EXISTS funding_proposal_reviewed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS capex_project_id VARCHAR;

CREATE UNIQUE INDEX IF NOT EXISTS uq_asset_inventory_org_ref
  ON asset_inventory (organization_id, asset_ref)
  WHERE asset_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_asset_inventory_org_status
  ON asset_inventory (organization_id, asset_status);

CREATE INDEX IF NOT EXISTS idx_asset_inventory_location
  ON asset_inventory (location_id);

-- Contabo grants (run after column/index create if needed):
-- GRANT SELECT, INSERT, UPDATE, DELETE ON asset_inventory TO inspect360;
