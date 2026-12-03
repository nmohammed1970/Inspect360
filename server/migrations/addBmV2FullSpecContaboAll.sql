-- =============================================================================
-- Inspect360 Block Management V2 — FULL SPEC (Stages 1B–3) single Contabo apply
-- =============================================================================
-- Connect as creativecloud (NOT inspect360):
--   Dev:  docker exec -it postgres psql -U creativecloud -d inspect360_dev
--   Prod: docker exec -it postgres psql -U creativecloud -d inspect360
-- Then:  \i /path/to/addBmV2FullSpecContaboAll.sql
-- Or paste this entire file into psql.
-- Safe to re-run: IF NOT EXISTS / ADD COLUMN IF NOT EXISTS throughout.
-- Stage 4 native finance is NOT included.
-- =============================================================================


-- >>> BEGIN addBlockManagementV2Phase1A.sql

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


-- <<< END addBlockManagementV2Phase1A.sql


-- >>> BEGIN addBlockManagementV2Remaining.sql

-- Block Management V2 remaining (1B–3) — additive only
-- Contabo: creativecloud on inspect360_dev / inspect360

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS bm_ppm_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bm_s20_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bm_finance_import_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bm_portals_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE asset_inventory
  ADD COLUMN IF NOT EXISTS location_id VARCHAR,
  ADD COLUMN IF NOT EXISTS qr_token VARCHAR;

CREATE UNIQUE INDEX IF NOT EXISTS uq_asset_inventory_qr_token
  ON asset_inventory (qr_token) WHERE qr_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS block_locations (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  parent_id VARCHAR,
  name VARCHAR NOT NULL,
  location_type VARCHAR NOT NULL DEFAULT 'common',
  sort_order INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_block_locations_block ON block_locations(block_id);
CREATE INDEX IF NOT EXISTS idx_block_locations_org ON block_locations(organization_id);

CREATE TABLE IF NOT EXISTS block_stakeholder_roles (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  contact_id VARCHAR,
  user_id VARCHAR,
  role VARCHAR NOT NULL,
  effective_from TIMESTAMP NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMP,
  verification_status VARCHAR NOT NULL DEFAULT 'unverified',
  portal_scope VARCHAR DEFAULT 'none',
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_stakeholder_block ON block_stakeholder_roles(block_id);

CREATE TABLE IF NOT EXISTS mobilisation_templates (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR,
  name VARCHAR NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  workstreams_json JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mobilisation_plans (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  template_id VARCHAR,
  template_version INTEGER,
  manager_user_id VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'draft',
  target_date TIMESTAMP,
  instruction_date TIMESTAMP,
  occupancy_stage VARCHAR,
  contract_scope TEXT,
  exception_json JSONB,
  approved_at TIMESTAMP,
  approved_by_user_id VARCHAR,
  operational_activated_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mobilisation_plans_block ON mobilisation_plans(block_id);

CREATE TABLE IF NOT EXISTS mobilisation_items (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  plan_id VARCHAR NOT NULL,
  workstream_key VARCHAR NOT NULL,
  title VARCHAR NOT NULL,
  responsible_user_id VARCHAR,
  due_at TIMESTAMP,
  severity VARCHAR NOT NULL DEFAULT 'normal',
  required BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR NOT NULL DEFAULT 'missing',
  dependency_item_id VARCHAR,
  compliance_document_id VARCHAR,
  inspection_id VARCHAR,
  maintenance_request_id VARCHAR,
  hub_case_id VARCHAR,
  building_document_id VARCHAR,
  comments TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mobilisation_items_plan ON mobilisation_items(plan_id);

CREATE TABLE IF NOT EXISTS building_documents (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  asset_id VARCHAR,
  location_id VARCHAR,
  title VARCHAR NOT NULL,
  category VARCHAR NOT NULL DEFAULT 'general',
  classification VARCHAR NOT NULL DEFAULT 'internal',
  status VARCHAR NOT NULL DEFAULT 'draft',
  owner_user_id VARCHAR,
  current_version_id VARCHAR,
  compliance_document_id VARCHAR,
  golden_thread_applicable BOOLEAN NOT NULL DEFAULT false,
  review_due_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_building_documents_block ON building_documents(block_id);

CREATE TABLE IF NOT EXISTS building_document_versions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  document_id VARCHAR NOT NULL,
  version_number INTEGER NOT NULL,
  file_url TEXT NOT NULL,
  checksum VARCHAR,
  change_reason TEXT,
  uploaded_by_user_id VARCHAR,
  approved_by_user_id VARCHAR,
  approved_at TIMESTAMP,
  effective_at TIMESTAMP,
  previous_version_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_building_doc_version ON building_document_versions(document_id, version_number);

CREATE TABLE IF NOT EXISTS ppm_plans (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  asset_id VARCHAR,
  location_id VARCHAR,
  title VARCHAR NOT NULL,
  task_template TEXT,
  recurrence_cron VARCHAR,
  recurrence VARCHAR NOT NULL DEFAULT 'monthly',
  start_at TIMESTAMP NOT NULL,
  owner_user_id VARCHAR,
  lead_time_days INTEGER NOT NULL DEFAULT 7,
  due_tolerance_days INTEGER NOT NULL DEFAULT 3,
  contractor_contact_id VARCHAR,
  evidence_checklist_json JSONB DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ppm_plans_block ON ppm_plans(block_id);

CREATE TABLE IF NOT EXISTS ppm_occurrences (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  plan_id VARCHAR NOT NULL,
  scheduled_window_start TIMESTAMP NOT NULL,
  scheduled_window_end TIMESTAMP,
  status VARCHAR NOT NULL DEFAULT 'pending',
  maintenance_request_id VARCHAR,
  emitted_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ppm_occurrence ON ppm_occurrences(plan_id, scheduled_window_start);

CREATE TABLE IF NOT EXISTS bm_projects (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  title VARCHAR NOT NULL,
  scope TEXT,
  sponsor_user_id VARCHAR,
  estimated_cost NUMERIC(14,2),
  currency VARCHAR NOT NULL DEFAULT 'GBP',
  stage VARCHAR NOT NULL DEFAULT 'draft',
  procurement_strategy VARCHAR,
  funding_basis TEXT,
  consultation_required BOOLEAN NOT NULL DEFAULT true,
  legal_approval_user_id VARCHAR,
  legal_approved_at TIMESTAMP,
  finance_approval_user_id VARCHAR,
  finance_approved_at TIMESTAMP,
  award_blocked_reason TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bm_projects_block ON bm_projects(block_id);

CREATE TABLE IF NOT EXISTS bm_consultation_records (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  project_id VARCHAR NOT NULL,
  applicability_decision VARCHAR NOT NULL DEFAULT 'pending',
  reviewer_user_id VARCHAR,
  route VARCHAR,
  legal_basis TEXT,
  notice_version INTEGER DEFAULT 1,
  hub_case_id VARCHAR,
  deadline_at TIMESTAMP,
  observations_json JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bm_tenders (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  project_id VARCHAR NOT NULL,
  supplier_contact_id VARCHAR,
  supplier_name VARCHAR,
  bid_amount NUMERIC(14,2),
  exclusions TEXT,
  recommendation BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bm_project_milestones (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  project_id VARCHAR NOT NULL,
  title VARCHAR NOT NULL,
  due_at TIMESTAMP,
  status VARCHAR NOT NULL DEFAULT 'open',
  maintenance_request_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lease_registers (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  building_document_id VARCHAR,
  parties_json JSONB DEFAULT '[]'::jsonb,
  start_at TIMESTAMP,
  term_months INTEGER,
  demise_summary TEXT,
  verified_clauses_json JSONB DEFAULT '[]'::jsonb,
  status VARCHAR NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lease_registers_block ON lease_registers(block_id);

CREATE TABLE IF NOT EXISTS legal_cases (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  lease_register_id VARCHAR,
  case_type VARCHAR NOT NULL,
  status VARCHAR NOT NULL DEFAULT 'new',
  requester_contact_id VARCHAR,
  owner_user_id VARCHAR,
  due_at TIMESTAMP,
  decision TEXT,
  hub_case_id VARCHAR,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_legal_cases_block ON legal_cases(block_id);

CREATE TABLE IF NOT EXISTS insurance_policies (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  policy_ref VARCHAR NOT NULL,
  insurer VARCHAR,
  broker_contact_id VARCHAR,
  cover_scope TEXT,
  start_at TIMESTAMP,
  end_at TIMESTAMP,
  excess NUMERIC(12,2),
  exclusions TEXT,
  building_document_id VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'active',
  renewal_owner_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_block ON insurance_policies(block_id);

CREATE TABLE IF NOT EXISTS insurance_incidents (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  property_id VARCHAR,
  policy_id VARCHAR,
  occurred_at TIMESTAMP NOT NULL,
  incident_type VARCHAR NOT NULL,
  severity VARCHAR NOT NULL DEFAULT 'medium',
  reporter_user_id VARCHAR,
  restricted BOOLEAN NOT NULL DEFAULT true,
  summary TEXT,
  maintenance_request_id VARCHAR,
  hub_case_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS insurance_claims (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  incident_id VARCHAR,
  policy_id VARCHAR,
  claim_reference VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'open',
  settlement_ref VARCHAR,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS risk_register_items (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  hazard VARCHAR NOT NULL,
  scope TEXT,
  likelihood INTEGER NOT NULL DEFAULT 1,
  impact INTEGER NOT NULL DEFAULT 1,
  owner_user_id VARCHAR,
  review_due_at TIMESTAMP,
  mitigation TEXT,
  residual_risk VARCHAR,
  compliance_document_id VARCHAR,
  maintenance_request_id VARCHAR,
  assessment_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_risk_register_block ON risk_register_items(block_id);

CREATE TABLE IF NOT EXISTS client_packs (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR,
  title VARCHAR NOT NULL,
  audience VARCHAR NOT NULL DEFAULT 'directors',
  period_start TIMESTAMP,
  period_end TIMESTAMP,
  status VARCHAR NOT NULL DEFAULT 'draft',
  template_key VARCHAR NOT NULL DEFAULT 'monthly_board',
  owner_user_id VARCHAR,
  snapshot_json JSONB,
  pdf_url TEXT,
  approved_by_user_id VARCHAR,
  approved_at TIMESTAMP,
  published_at TIMESTAMP,
  published_to_portal BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_client_packs_org ON client_packs(organization_id);

CREATE TABLE IF NOT EXISTS sc_import_batches (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR,
  source_system VARCHAR NOT NULL DEFAULT 'manual_csv',
  source_batch_id VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'staged',
  as_of TIMESTAMP,
  totals_json JSONB,
  error_json JSONB,
  committed_at TIMESTAMP,
  committed_by_user_id VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sc_budget_lines (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  batch_id VARCHAR,
  period_label VARCHAR NOT NULL,
  category VARCHAR NOT NULL,
  schedule_code VARCHAR,
  budget_amount NUMERIC(14,2) NOT NULL,
  actual_amount NUMERIC(14,2),
  committed_amount NUMERIC(14,2),
  currency VARCHAR NOT NULL DEFAULT 'GBP',
  approval_status VARCHAR NOT NULL DEFAULT 'draft',
  source_id VARCHAR,
  source_version VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sc_budget_source ON sc_budget_lines(organization_id, source_id, source_version);
CREATE INDEX IF NOT EXISTS idx_sc_budget_block ON sc_budget_lines(block_id);

CREATE TABLE IF NOT EXISTS sc_balances (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  batch_id VARCHAR,
  account_ref VARCHAR NOT NULL,
  balance_type VARCHAR NOT NULL DEFAULT 'arrears',
  amount NUMERIC(14,2) NOT NULL,
  as_of TIMESTAMP NOT NULL,
  reconciled BOOLEAN NOT NULL DEFAULT false,
  source_id VARCHAR,
  source_version VARCHAR,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sc_balance_source ON sc_balances(organization_id, source_id, source_version);
CREATE INDEX IF NOT EXISTS idx_sc_balances_block ON sc_balances(block_id);

CREATE TABLE IF NOT EXISTS sc_commitments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL,
  block_id VARCHAR NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  category VARCHAR,
  project_id VARCHAR,
  maintenance_request_id VARCHAR,
  work_order_id VARCHAR,
  status VARCHAR NOT NULL DEFAULT 'open',
  created_at TIMESTAMP DEFAULT NOW()
);

-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO inspect360;


-- <<< END addBlockManagementV2Remaining.sql


-- >>> BEGIN addBlockLocationsScreen02.sql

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


-- <<< END addBlockLocationsScreen02.sql


-- >>> BEGIN addAssetPlantScreen05.sql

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


-- <<< END addAssetPlantScreen05.sql


-- >>> BEGIN addBmMobilisationPeopleV2.sql

-- Block Management Screens 03–04 (Mobilisation + People) — additive only
-- Contabo: creativecloud on inspect360_dev / inspect360

ALTER TABLE block_stakeholder_roles
  ADD COLUMN IF NOT EXISTS allows_co_ownership BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS service_address TEXT,
  ADD COLUMN IF NOT EXISTS contact_preferences TEXT,
  ADD COLUMN IF NOT EXISTS verification_evidence_url TEXT,
  ADD COLUMN IF NOT EXISTS portal_invite_status VARCHAR DEFAULT 'none';

ALTER TABLE mobilisation_items
  ADD COLUMN IF NOT EXISTS review_reason TEXT,
  ADD COLUMN IF NOT EXISTS evidence_requested_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_bm_stakeholder_org ON block_stakeholder_roles(organization_id);
CREATE INDEX IF NOT EXISTS idx_bm_stakeholder_property ON block_stakeholder_roles(property_id);
CREATE INDEX IF NOT EXISTS idx_bm_stakeholder_contact ON block_stakeholder_roles(contact_id);


-- <<< END addBmMobilisationPeopleV2.sql


-- >>> BEGIN addBmComplianceSafety.sql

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


-- <<< END addBmComplianceSafety.sql


-- >>> BEGIN addBmPpmScreen07.sql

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



-- <<< END addBmPpmScreen07.sql


-- >>> BEGIN addBmWaveCScreens081011.sql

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


-- <<< END addBmWaveCScreens081011.sql


-- >>> BEGIN addBmDocumentsPacksScreens1213.sql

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


-- <<< END addBmDocumentsPacksScreens1213.sql


-- >>> BEGIN addBmFinanceScreen09Stage3.sql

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


-- <<< END addBmFinanceScreen09Stage3.sql


-- =============================================================================
-- GRANTs for app user inspect360 (required after tables created as creativecloud)
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON block_locations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_audit_events TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON block_stakeholder_roles TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON mobilisation_templates TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON mobilisation_plans TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON mobilisation_items TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON building_documents TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON building_document_versions TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ppm_plans TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ppm_occurrences TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_projects TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_consultation_records TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_tenders TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_project_milestones TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_project_variations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON lease_registers TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON legal_cases TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_sales_packs TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_company_secretarial_items TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_ownership_kyc_reviews TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON insurance_policies TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON insurance_incidents TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON insurance_claims TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON risk_register_items TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_restricted_attachments TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON client_packs TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON bm_evidence_packs TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_import_batches TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_budget_lines TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_balances TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_commitments TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_apportionment_previews TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_demand_previews TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_reserves TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_reserve_drawdown_approvals TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON sc_year_end_statements TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON asset_inventory TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON contacts TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON maintenance_requests TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON blocks TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON organizations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON compliance_documents TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON compliance_type_applicability TO inspect360;

