-- Wave C Screens 08 / 10 / 11 — additive only
-- Contabo: creativecloud on inspect360_dev / inspect360, then GRANT to inspect360

-- Org-configurable S20 applicability rules (not legal advice)
ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS bm_s20_policy_json JSONB;

-- Screen 08 — project contract fields
ALTER TABLE bm_projects
  ADD COLUMN IF NOT EXISTS planned_start_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS planned_end_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS risk_notes TEXT,
  ADD COLUMN IF NOT EXISTS cost_schedules_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS affected_units_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS capex_asset_id VARCHAR,
  ADD COLUMN IF NOT EXISTS contract_ref VARCHAR,
  ADD COLUMN IF NOT EXISTS awarded_supplier_name VARCHAR,
  ADD COLUMN IF NOT EXISTS awarded_amount NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS completion_evidence_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS warranties_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS final_report_url TEXT,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS closed_by_user_id VARCHAR;

ALTER TABLE bm_consultation_records
  ADD COLUMN IF NOT EXISTS recipient_snapshot_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS delivery_evidence_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notices_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS deadline_flagged_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS exception_basis TEXT;

CREATE TABLE IF NOT EXISTS bm_project_variations (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  project_id VARCHAR NOT NULL,
  title VARCHAR NOT NULL,
  description TEXT,
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  currency VARCHAR NOT NULL DEFAULT 'GBP',
  status VARCHAR NOT NULL DEFAULT 'draft',
  consultation_reassessment_required BOOLEAN NOT NULL DEFAULT false,
  legal_approved_at TIMESTAMP,
  legal_approval_user_id VARCHAR,
  finance_approved_at TIMESTAMP,
  finance_approval_user_id VARCHAR,
  commitment_id VARCHAR,
  approved_at TIMESTAMP,
  approved_by_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_project_variations_project ON bm_project_variations(project_id);

ALTER TABLE bm_project_milestones
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

-- Screen 10 — lease / legal depth
ALTER TABLE lease_registers
  ADD COLUMN IF NOT EXISTS schedules_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS responsibilities_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS restrictions_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS amendment_refs_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS extraction_draft_json JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS unit_label VARCHAR;

ALTER TABLE legal_cases
  ADD COLUMN IF NOT EXISTS checklist_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS conditions_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS timeline_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS authority TEXT,
  ADD COLUMN IF NOT EXISTS requested_decision TEXT,
  ADD COLUMN IF NOT EXISTS evidence_refs_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS professional_advice TEXT,
  ADD COLUMN IF NOT EXISTS decided_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS decided_by_user_id VARCHAR,
  ADD COLUMN IF NOT EXISTS communicated_at TIMESTAMP;

CREATE TABLE IF NOT EXISTS bm_sales_packs (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  lease_register_id VARCHAR,
  legal_case_id VARCHAR,
  title VARCHAR NOT NULL,
  status VARCHAR NOT NULL DEFAULT 'draft',
  include_restricted BOOLEAN NOT NULL DEFAULT false,
  authorised_by_user_id VARCHAR,
  snapshot_json JSONB,
  redactions_json JSONB DEFAULT '[]'::jsonb,
  exported_at TIMESTAMP,
  exported_by_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_sales_packs_block ON bm_sales_packs(block_id);

CREATE TABLE IF NOT EXISTS bm_company_secretarial_items (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  title VARCHAR NOT NULL,
  filing_type VARCHAR NOT NULL DEFAULT 'board_action',
  due_at TIMESTAMP,
  status VARCHAR NOT NULL DEFAULT 'open',
  owner_user_id VARCHAR,
  notes TEXT,
  supporting_docs_json JSONB DEFAULT '[]'::jsonb,
  completed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_co_sec_block ON bm_company_secretarial_items(block_id);

CREATE TABLE IF NOT EXISTS bm_ownership_kyc_reviews (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  contact_id VARCHAR,
  stakeholder_role_id VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'pending',
  identity_verified BOOLEAN NOT NULL DEFAULT false,
  authority_verified BOOLEAN NOT NULL DEFAULT false,
  restricted_docs_json JSONB DEFAULT '[]'::jsonb,
  reviewer_user_id VARCHAR,
  notes TEXT,
  reviewed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_kyc_block ON bm_ownership_kyc_reviews(block_id);

-- Screen 11 — insurance / risk depth
ALTER TABLE insurance_policies
  ADD COLUMN IF NOT EXISTS valuation_amount NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS valuation_date TIMESTAMP,
  ADD COLUMN IF NOT EXISTS valuation_source TEXT,
  ADD COLUMN IF NOT EXISTS renewal_reminded_at TIMESTAMP;

ALTER TABLE insurance_incidents
  ADD COLUMN IF NOT EXISTS location_id VARCHAR,
  ADD COLUMN IF NOT EXISTS third_parties_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS immediate_actions TEXT,
  ADD COLUMN IF NOT EXISTS evidence_refs_json JSONB DEFAULT '[]'::jsonb;

ALTER TABLE insurance_claims
  ADD COLUMN IF NOT EXISTS decisions_json JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS closed_reason TEXT;

ALTER TABLE risk_register_items
  ADD COLUMN IF NOT EXISTS methodology VARCHAR DEFAULT '5x5_matrix',
  ADD COLUMN IF NOT EXISTS reviewer_user_id VARCHAR,
  ADD COLUMN IF NOT EXISTS residual_likelihood INTEGER,
  ADD COLUMN IF NOT EXISTS residual_impact INTEGER;

CREATE TABLE IF NOT EXISTS bm_restricted_attachments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  entity_type VARCHAR NOT NULL,
  entity_id VARCHAR NOT NULL,
  file_url TEXT NOT NULL,
  file_name VARCHAR,
  classification VARCHAR NOT NULL DEFAULT 'claim_restricted',
  uploaded_by_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_restricted_attachments_entity
  ON bm_restricted_attachments(entity_type, entity_id);

-- Contabo grants (run after create if needed):
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_project_variations TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_sales_packs TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_company_secretarial_items TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_ownership_kyc_reviews TO inspect360;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON bm_restricted_attachments TO inspect360;
