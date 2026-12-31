-- Screen 02 (Blocks & Estates): location hierarchy fields, BM audit, block height
-- Contabo: creativecloud on inspect360_dev / inspect360, then GRANT to inspect360

ALTER TABLE blocks
  ADD COLUMN IF NOT EXISTS height_metres NUMERIC(8, 2);

ALTER TABLE block_locations
  ADD COLUMN IF NOT EXISTS property_id VARCHAR,
  ADD COLUMN IF NOT EXISTS access_notes TEXT,
  ADD COLUMN IF NOT EXISTS responsibility TEXT,
  ADD COLUMN IF NOT EXISTS inspection_template_id VARCHAR,
  ADD COLUMN IF NOT EXISTS cost_schedule_code VARCHAR;

CREATE INDEX IF NOT EXISTS idx_block_locations_parent ON block_locations(parent_id);

CREATE TABLE IF NOT EXISTS bm_audit_events (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR,
  actor_user_id VARCHAR,
  entity_type VARCHAR NOT NULL,
  entity_id VARCHAR NOT NULL,
  action VARCHAR NOT NULL,
  summary TEXT,
  metadata JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_audit_org ON bm_audit_events(organization_id);
CREATE INDEX IF NOT EXISTS idx_bm_audit_block ON bm_audit_events(block_id);
CREATE INDEX IF NOT EXISTS idx_bm_audit_entity ON bm_audit_events(entity_type, entity_id);

-- Contabo grants (run after table create):
-- GRANT SELECT, INSERT, UPDATE, DELETE ON block_locations TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_audit_events TO inspect360;
