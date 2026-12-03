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
