-- BM Screen 06 — Compliance & Safety additive columns
-- Contabo (as creativecloud):
--   docker exec -it postgres psql -U creativecloud -d inspect360_dev
--   or production: ... -d inspect360

ALTER TABLE compliance_type_applicability
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS recheck_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS set_by VARCHAR;

ALTER TABLE compliance_documents
  ADD COLUMN IF NOT EXISTS issuer VARCHAR,
  ADD COLUMN IF NOT EXISTS evidence_scope TEXT,
  ADD COLUMN IF NOT EXISTS evidence_outcome VARCHAR,
  ADD COLUMN IF NOT EXISTS evidence_review_status VARCHAR NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR,
  ADD COLUMN IF NOT EXISTS review_notes TEXT,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS compliance_documents_evidence_review_idx
  ON compliance_documents (organization_id, evidence_review_status);

CREATE INDEX IF NOT EXISTS compliance_type_applicability_recheck_idx
  ON compliance_type_applicability (organization_id, recheck_at)
  WHERE recheck_at IS NOT NULL;
