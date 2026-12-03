-- Block Management V2 Phase 1A
-- 1) Org opt-in module flag (default OFF)
-- 2) Additive block metadata for Screen 02 create/edit

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS block_management_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE blocks
  ADD COLUMN IF NOT EXISTS manager_user_id VARCHAR,
  ADD COLUMN IF NOT EXISTS use_type VARCHAR,
  ADD COLUMN IF NOT EXISTS status VARCHAR,
  ADD COLUMN IF NOT EXISTS storeys INTEGER,
  ADD COLUMN IF NOT EXISTS uprn VARCHAR,
  ADD COLUMN IF NOT EXISTS reference VARCHAR,
  ADD COLUMN IF NOT EXISTS management_start TIMESTAMP,
  ADD COLUMN IF NOT EXISTS management_end TIMESTAMP,
  ADD COLUMN IF NOT EXISTS dutyholder_notes TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contacts JSONB;

-- Contabo: run as creativecloud on inspect360_dev / inspect360, then:
-- GRANT SELECT, INSERT, UPDATE, DELETE ON blocks TO inspect360;
