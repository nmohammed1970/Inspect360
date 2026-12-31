-- IVY autonomous operations Stage 0 (additive)
-- Run as table owner (creativecloud on Contabo). Tests use a throwaway local DB.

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
