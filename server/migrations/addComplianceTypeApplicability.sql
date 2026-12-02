-- Per-property / per-block not-applicable compliance document types.
-- Contabo (as creativecloud):
--   docker exec -it postgres psql -U creativecloud -d inspect360_dev
--   or production: ... -d inspect360
-- After create, grant app role:
--   GRANT SELECT, INSERT, UPDATE, DELETE ON compliance_type_applicability TO inspect360;

CREATE TABLE IF NOT EXISTS compliance_type_applicability (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  entity_type VARCHAR NOT NULL,
  entity_id VARCHAR NOT NULL,
  document_type VARCHAR NOT NULL,
  applicable BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS compliance_type_applicability_org_entity_idx
  ON compliance_type_applicability (organization_id, entity_type, entity_id);

CREATE UNIQUE INDEX IF NOT EXISTS compliance_type_applicability_unique_idx
  ON compliance_type_applicability (organization_id, entity_type, entity_id, document_type);
