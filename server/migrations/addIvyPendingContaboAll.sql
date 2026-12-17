-- =============================================================================
-- IVY pending Contabo migrations (single file)
-- Run as creativecloud (never as inspect360). App user gets GRANTs below.
--
-- Covers everything still unapplied / uncommitted as of Dec 2026:
--   1. Autonomy Stage 0 — provider sink, emergency escalations, allowlist backfill
--   2. Autonomy Stage 1 — case/job uniqueness + stage1 rules defaults
--   3. Autonomy Stage 2 — budget reservations + quote authorise allowlist
--   4. Autonomy Stage 3 — compliance rules / obligations / evidence
--   5. Autonomy Stage 4 — shared-asset cases + rent reminder suppressions
--   6. Autonomy Stage 5 — designated cover + dry_run (+ backfill)
--   7. Charlie parity — ivy_email_settings
--
-- Idempotent where possible (IF NOT EXISTS). Safe to re-run; Stage 3 FK may
-- already exist (caught). Apply to inspect360_dev and/or inspect360.
--
-- Example (from host with the file copied up):
--   docker exec -i postgres psql -U creativecloud -d inspect360 < addIvyPendingContaboAll.sql
--   docker exec -i postgres psql -U creativecloud -d inspect360_dev < addIvyPendingContaboAll.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) Autonomy Stage 0
-- ---------------------------------------------------------------------------
BEGIN;

UPDATE ivy_policies
SET permitted_actions_json = (
  SELECT jsonb_agg(DISTINCT action_name ORDER BY action_name)
  FROM jsonb_array_elements_text(
    COALESCE(ivy_policies.permitted_actions_json, '[]'::jsonb) ||
    '[
      "assign_maintenance","update_maintenance_status","create_operational_case_from_entity",
      "generate_briefing","run_monitor_scan","summarise_open_maintenance",
      "summarise_overdue_inspections","list_expiring_compliance","prepare_reminder_preview",
      "fetch_property_pulse","export_property_handover","generate_ivy_report",
      "create_work_order_from_maintenance","update_work_order_schedule","update_work_order_status",
      "assign_inspection","update_inspection_status","schedule_inspection",
      "flag_compliance_expiry","update_compliance_metadata","assign_communication_case",
      "apply_communication_triage","escalate_communication_case","pause_communication_sla",
      "fetch_rent_arrears","propose_rent_reminder","update_property_safe_fields",
      "create_property","update_property","delete_property","create_block","update_block",
      "delete_block","create_maintenance","create_inspection","create_case_from_comm",
      "chase_overdue_quotations","run_maintenance_pilot"
    ]'::jsonb
  ) AS action_name
);

CREATE TABLE IF NOT EXISTS ivy_provider_effects (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  case_id varchar REFERENCES operational_cases(id),
  effect_type varchar(64) NOT NULL,
  channel varchar(32) NOT NULL,
  recipient_ref varchar(255) NOT NULL,
  template_key varchar(128),
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key varchar(255) NOT NULL,
  delivery_mode varchar(16) NOT NULL DEFAULT 'fake',
  status varchar(32) NOT NULL DEFAULT 'recorded',
  provider_ref varchar(255),
  delivered_at timestamp,
  acknowledged_at timestamp,
  last_error text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_provider_effect_key
  ON ivy_provider_effects(organization_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_ivy_provider_effect_case ON ivy_provider_effects(case_id);
CREATE INDEX IF NOT EXISTS idx_ivy_provider_effect_status
  ON ivy_provider_effects(organization_id, status);

CREATE TABLE IF NOT EXISTS ivy_emergency_escalations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  case_id varchar REFERENCES operational_cases(id),
  source_type varchar(64) NOT NULL,
  source_record_id varchar NOT NULL,
  idempotency_key varchar(255) NOT NULL,
  playbook_key varchar(128) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'pending',
  cover_user_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_cover_index integer NOT NULL DEFAULT 0,
  current_cover_user_id varchar REFERENCES users(id),
  provider_effect_id varchar REFERENCES ivy_provider_effects(id),
  acknowledgement_timeout_minutes integer NOT NULL DEFAULT 10,
  acknowledgement_due_at timestamp NOT NULL,
  acknowledged_at timestamp,
  acknowledged_by_user_id varchar REFERENCES users(id),
  resolved_at timestamp,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_emergency_escalation_key
  ON ivy_emergency_escalations(organization_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_ivy_emergency_due
  ON ivy_emergency_escalations(status, acknowledgement_due_at);
CREATE INDEX IF NOT EXISTS idx_ivy_emergency_case ON ivy_emergency_escalations(case_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_provider_effects TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_emergency_escalations TO inspect360;

COMMIT;

-- ---------------------------------------------------------------------------
-- 2) Autonomy Stage 1
-- ---------------------------------------------------------------------------
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_operational_case_maintenance
  ON operational_cases(organization_id, linked_maintenance_id)
  WHERE linked_maintenance_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_jobs_active_case_type
  ON ivy_jobs(organization_id, case_id, job_type)
  WHERE case_id IS NOT NULL
    AND status NOT IN ('completed', 'cancelled', 'dead_letter');

UPDATE ivy_policies
SET rules_json = COALESCE(rules_json, '{}'::jsonb) ||
  '{
    "stage1_tenant_coordination": false,
    "stage1_auto_contractor_offers": false,
    "stage1_evidence_closure_enforced": true,
    "stage1_contractor_acceptance_timeout_minutes": 60,
    "stage1_routine_follow_up_hours": 24
  }'::jsonb;

COMMIT;

-- ---------------------------------------------------------------------------
-- 3) Autonomy Stage 2
-- ---------------------------------------------------------------------------
BEGIN;

ALTER TABLE ivy_action_proposals
  ADD COLUMN IF NOT EXISTS payload_hash varchar(64);
ALTER TABLE ivy_action_proposals
  ADD COLUMN IF NOT EXISTS source_version varchar(128);

CREATE TABLE IF NOT EXISTS ivy_budget_reservations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  proposal_id varchar NOT NULL REFERENCES ivy_action_proposals(id),
  case_id varchar REFERENCES operational_cases(id),
  budget_scope varchar(128) NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  status varchar(32) NOT NULL DEFAULT 'reserved',
  expires_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  released_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_budget_proposal
  ON ivy_budget_reservations(organization_id, proposal_id);
CREATE INDEX IF NOT EXISTS idx_ivy_budget_scope
  ON ivy_budget_reservations(organization_id, budget_scope, status);

UPDATE ivy_policies
SET permitted_actions_json = (
  SELECT jsonb_agg(DISTINCT action_name ORDER BY action_name)
  FROM jsonb_array_elements_text(
    COALESCE(permitted_actions_json, '[]'::jsonb) ||
    '["authorise_quote_for_work_order"]'::jsonb
  ) AS action_name
),
rules_json = COALESCE(rules_json, '{}'::jsonb) ||
  '{
    "stage2_quote_auto_approval": false,
    "stage2_quote_aggregate_cap_minor": 0
  }'::jsonb;

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_budget_reservations TO inspect360;

COMMIT;

-- ---------------------------------------------------------------------------
-- 4) Autonomy Stage 3
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS ivy_compliance_rules (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar REFERENCES organizations(id),
  jurisdiction varchar(64) NOT NULL,
  obligation_type varchar(128) NOT NULL,
  property_type varchar(64),
  tenure_type varchar(64),
  version integer NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  renewal_lead_days integer NOT NULL CHECK (renewal_lead_days >= 0),
  validity_days integer,
  rules_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_by_user_id varchar REFERENCES users(id),
  approved_at timestamp,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_compliance_rule_version
  ON ivy_compliance_rules(
    COALESCE(organization_id, ''),
    jurisdiction,
    obligation_type,
    version
  );
CREATE INDEX IF NOT EXISTS idx_ivy_compliance_rule_effective
  ON ivy_compliance_rules(organization_id, obligation_type, effective_from);

CREATE TABLE IF NOT EXISTS ivy_compliance_obligations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  property_id varchar,
  block_id varchar,
  compliance_document_id varchar,
  rule_id varchar REFERENCES ivy_compliance_rules(id),
  obligation_type varchar(128) NOT NULL,
  state varchar(32) NOT NULL DEFAULT 'unknown',
  due_at timestamp,
  next_action_at timestamp,
  owner_user_id varchar REFERENCES users(id),
  verified_evidence_id varchar,
  record_version integer NOT NULL DEFAULT 1,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_compliance_obligation_due
  ON ivy_compliance_obligations(organization_id, state, due_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_compliance_obligation_scope
  ON ivy_compliance_obligations(
    organization_id,
    COALESCE(property_id, ''),
    COALESCE(block_id, ''),
    obligation_type
  );

CREATE TABLE IF NOT EXISTS ivy_compliance_evidence (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  obligation_id varchar NOT NULL REFERENCES ivy_compliance_obligations(id),
  compliance_document_id varchar,
  evidence_type varchar(64) NOT NULL,
  evidence_ref varchar(512) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'received',
  valid_from timestamp,
  valid_until timestamp,
  rejection_reason text,
  verified_by_user_id varchar REFERENCES users(id),
  verified_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_compliance_evidence_obligation
  ON ivy_compliance_evidence(obligation_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_compliance_evidence_ref
  ON ivy_compliance_evidence(organization_id, evidence_ref);

DO $$
BEGIN
  ALTER TABLE ivy_compliance_obligations
    ADD CONSTRAINT fk_ivy_compliance_verified_evidence
    FOREIGN KEY (verified_evidence_id) REFERENCES ivy_compliance_evidence(id)
    DEFERRABLE INITIALLY DEFERRED;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_operational_case_compliance
  ON operational_cases(organization_id, linked_compliance_id)
  WHERE linked_compliance_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_compliance_rules TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_compliance_obligations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_compliance_evidence TO inspect360;

COMMIT;

-- ---------------------------------------------------------------------------
-- 5) Autonomy Stage 4
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS ivy_case_affected_assignments (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  case_id varchar NOT NULL REFERENCES operational_cases(id) ON DELETE CASCADE,
  tenant_assignment_id varchar NOT NULL REFERENCES tenant_assignments(id),
  property_id varchar NOT NULL REFERENCES properties(id),
  scope varchar(32) NOT NULL CHECK (scope IN ('property', 'block')),
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT uq_ivy_case_affected_assignment UNIQUE (case_id, tenant_assignment_id)
);
CREATE INDEX IF NOT EXISTS idx_ivy_case_affected_tenant
  ON ivy_case_affected_assignments(organization_id, tenant_assignment_id);

CREATE TABLE IF NOT EXISTS ivy_rent_reminder_suppressions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  rent_period_id varchar NOT NULL REFERENCES rent_periods(id) ON DELETE CASCADE,
  tenant_assignment_id varchar NOT NULL REFERENCES tenant_assignments(id),
  kind varchar(32) NOT NULL CHECK (kind IN ('dispute', 'payment_arrangement')),
  reason text NOT NULL,
  source_ref varchar(255),
  active_from timestamp NOT NULL DEFAULT now(),
  active_until timestamp,
  created_by_user_id varchar NOT NULL REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_rent_suppression_period
  ON ivy_rent_reminder_suppressions(organization_id, rent_period_id, active_until);

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_case_affected_assignments TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_rent_reminder_suppressions TO inspect360;

COMMIT;

-- ---------------------------------------------------------------------------
-- 6) Autonomy Stage 5
-- ---------------------------------------------------------------------------
BEGIN;

ALTER TABLE ivy_policies
  ADD COLUMN IF NOT EXISTS designated_cover_user_id varchar REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS dry_run boolean NOT NULL DEFAULT true;

-- Existing policies that predate Stage 5: keep live execution (not silent dry-run).
UPDATE ivy_policies SET dry_run = false WHERE dry_run IS NOT DISTINCT FROM true;

CREATE INDEX IF NOT EXISTS idx_ivy_policies_cover
  ON ivy_policies(organization_id, designated_cover_user_id)
  WHERE designated_cover_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_policy_scope_version
  ON ivy_policies(
    organization_id,
    COALESCE(portfolio_id, ''),
    COALESCE(workflow_type, ''),
    version
  );

COMMIT;

-- ---------------------------------------------------------------------------
-- 7) Charlie parity — email digests
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS ivy_email_settings (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  morning_enabled boolean NOT NULL DEFAULT false,
  morning_hour integer NOT NULL DEFAULT 8,
  morning_minute integer NOT NULL DEFAULT 0,
  days_mask integer NOT NULL DEFAULT 62,
  urgent_enabled boolean NOT NULL DEFAULT false,
  offered_at timestamp,
  last_morning_sent_on date,
  last_urgent_sent_at timestamp,
  checked_at timestamp,
  timezone varchar(64) NOT NULL DEFAULT 'Europe/London',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_email_settings_user
  ON ivy_email_settings(organization_id, user_id);
CREATE INDEX IF NOT EXISTS idx_ivy_email_settings_org
  ON ivy_email_settings(organization_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_email_settings TO inspect360;

COMMIT;
