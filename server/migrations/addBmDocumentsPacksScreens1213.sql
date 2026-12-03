-- Screens 12 (Documents / Golden Thread) + 13 (Client Reporting) — additive only
-- Contabo: creativecloud on inspect360_dev / inspect360, then GRANT to inspect360

-- Building classification drives golden-thread applicability
ALTER TABLE blocks
  ADD COLUMN IF NOT EXISTS assessed_building_classification VARCHAR;

-- Screen 12 — document register depth
ALTER TABLE building_documents
  ADD COLUMN IF NOT EXISTS project_id VARCHAR,
  ADD COLUMN IF NOT EXISTS is_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS author_source VARCHAR,
  ADD COLUMN IF NOT EXISTS hub_case_id VARCHAR,
  ADD COLUMN IF NOT EXISTS permissions_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS effective_at TIMESTAMP;

ALTER TABLE building_document_versions
  ADD COLUMN IF NOT EXISTS reviewer_user_id VARCHAR,
  ADD COLUMN IF NOT EXISTS permissions_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS rejected_reason TEXT;

CREATE TABLE IF NOT EXISTS bm_evidence_packs (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR,
  title VARCHAR NOT NULL,
  scope_json JSONB DEFAULT '{}'::jsonb,
  approved_only BOOLEAN NOT NULL DEFAULT true,
  missing_index_json JSONB DEFAULT '[]'::jsonb,
  redactions_json JSONB DEFAULT '[]'::jsonb,
  document_index_json JSONB DEFAULT '[]'::jsonb,
  recipient VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'draft',
  export_url TEXT,
  exported_at TIMESTAMP,
  exported_by_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_evidence_packs_org ON bm_evidence_packs(organization_id);
CREATE INDEX IF NOT EXISTS idx_bm_evidence_packs_block ON bm_evidence_packs(block_id);

-- Screen 13 — client pack / report depth
ALTER TABLE client_packs
  ADD COLUMN IF NOT EXISTS client_label VARCHAR,
  ADD COLUMN IF NOT EXISTS scope VARCHAR DEFAULT 'block',
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS finance_as_of TIMESTAMP,
  ADD COLUMN IF NOT EXISTS template_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS supersedes_pack_id VARCHAR,
  ADD COLUMN IF NOT EXISTS commentary TEXT,
  ADD COLUMN IF NOT EXISTS redactions_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sections_json JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS completeness_json JSONB,
  ADD COLUMN IF NOT EXISTS freshness_json JSONB,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS delivery_log_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS evidence_index_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS scheduled_draft BOOLEAN NOT NULL DEFAULT false;

-- Contabo grants (run after create if needed):
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_evidence_packs TO inspect360;
