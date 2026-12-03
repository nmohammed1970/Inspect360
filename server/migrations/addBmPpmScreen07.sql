-- Screen 07 Maintenance & PPM — additive columns for BM jobs board, contractor vetting, PPM competence soft-block.
-- Contabo: creativecloud on inspect360_dev / inspect360
-- Dev:  docker exec -it postgres psql -U creativecloud -d inspect360_dev
-- Prod: docker exec -it postgres psql -U creativecloud -d inspect360

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS vetting_status VARCHAR NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS insurance_expiry_date TIMESTAMP,
  ADD COLUMN IF NOT EXISTS competencies TEXT[] DEFAULT '{}';

ALTER TABLE ppm_plans
  ADD COLUMN IF NOT EXISTS required_competencies JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS contractor_override_reason TEXT;

ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS asset_id VARCHAR,
  ADD COLUMN IF NOT EXISTS location_id VARCHAR;

CREATE INDEX IF NOT EXISTS idx_maintenance_requests_asset ON maintenance_requests(asset_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_requests_location ON maintenance_requests(location_id);
CREATE INDEX IF NOT EXISTS idx_contacts_vetting ON contacts(organization_id, vetting_status);

GRANT SELECT, INSERT, UPDATE, DELETE ON contacts TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ppm_plans TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON maintenance_requests TO inspect360;
