-- IVY AI Property Operations — Contabo (run as creativecloud)
-- Databases: inspect360_dev and/or inspect360
-- After create, GRANT to inspect360 app user.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS ivy_enabled boolean NOT NULL DEFAULT true;

-- Existing installs that already have the column defaulted false:
ALTER TABLE organizations ALTER COLUMN ivy_enabled SET DEFAULT true;
UPDATE organizations SET ivy_enabled = true WHERE ivy_enabled = false;

CREATE TABLE IF NOT EXISTS ivy_policies (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  portfolio_id varchar,
  workflow_type varchar(64),
  version integer NOT NULL DEFAULT 1,
  autonomy_level varchar(32) NOT NULL DEFAULT 'employee',
  pause_automation boolean NOT NULL DEFAULT false,
  briefing_hour integer NOT NULL DEFAULT 8,
  briefing_minute integer NOT NULL DEFAULT 30,
  briefing_timezone varchar(64) NOT NULL DEFAULT 'Europe/London',
  max_spend_minor integer NOT NULL DEFAULT 0,
  hourly_cost_minor integer,
  permitted_actions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  rules_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  effective_at timestamp NOT NULL DEFAULT now(),
  created_by_user_id varchar REFERENCES users(id),
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_policies_org ON ivy_policies(organization_id);

CREATE TABLE IF NOT EXISTS operational_cases (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  portfolio_id varchar,
  property_id varchar,
  block_id varchar,
  unit_id varchar,
  tenant_assignment_id varchar,
  case_type varchar(64) NOT NULL,
  severity varchar(32) NOT NULL DEFAULT 'medium',
  state varchar(32) NOT NULL DEFAULT 'open',
  title varchar(512) NOT NULL,
  summary text,
  owner_user_id varchar REFERENCES users(id),
  workflow_version integer NOT NULL DEFAULT 1,
  source_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  linked_maintenance_id varchar,
  linked_work_order_id varchar,
  linked_inspection_id varchar,
  linked_compliance_id varchar,
  linked_communication_case_id varchar,
  due_at timestamp,
  opened_at timestamp NOT NULL DEFAULT now(),
  last_event_at timestamp DEFAULT now(),
  closed_at timestamp,
  closure_reason text,
  record_version integer NOT NULL DEFAULT 1,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_operational_cases_org ON operational_cases(organization_id);
CREATE INDEX IF NOT EXISTS idx_operational_cases_org_state ON operational_cases(organization_id, state);

CREATE TABLE IF NOT EXISTS ivy_workflow_definitions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar REFERENCES organizations(id),
  workflow_type varchar(64) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  label varchar(255) NOT NULL,
  stages_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ivy_stage_instances (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  case_id varchar NOT NULL REFERENCES operational_cases(id),
  workflow_definition_id varchar REFERENCES ivy_workflow_definitions(id),
  stage_key varchar(64) NOT NULL,
  stage_label varchar(255) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'pending',
  owner_user_id varchar REFERENCES users(id),
  owner_label varchar(128),
  waiting_on varchar(255),
  linked_record_type varchar(64),
  linked_record_id varchar,
  linked_href varchar(512),
  dependency_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  attempt_count integer NOT NULL DEFAULT 0,
  started_at timestamp,
  due_at timestamp,
  completed_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_stages_case ON ivy_stage_instances(case_id);

CREATE TABLE IF NOT EXISTS ivy_events (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  event_type varchar(128) NOT NULL,
  source varchar(64) NOT NULL,
  source_record_id varchar,
  case_id varchar REFERENCES operational_cases(id),
  actor_type varchar(32),
  actor_id varchar,
  correlation_id varchar(128),
  causation_id varchar(128),
  idempotency_key varchar(255) NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamp NOT NULL DEFAULT now(),
  received_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_events_idempotency ON ivy_events(organization_id, idempotency_key);

CREATE TABLE IF NOT EXISTS ivy_action_proposals (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  case_id varchar REFERENCES operational_cases(id),
  action_type varchar(128) NOT NULL,
  title varchar(512) NOT NULL,
  rationale text,
  params_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  affected_records_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  policy_version_id varchar REFERENCES ivy_policies(id),
  risk_flags_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  requires_approval boolean NOT NULL DEFAULT true,
  estimated_cost_minor integer,
  status varchar(32) NOT NULL DEFAULT 'pending',
  record_version integer NOT NULL DEFAULT 1,
  idempotency_key varchar(255) NOT NULL,
  expires_at timestamp,
  created_by_user_id varchar REFERENCES users(id),
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_proposals_idempotency ON ivy_action_proposals(organization_id, idempotency_key);

CREATE TABLE IF NOT EXISTS ivy_executions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  proposal_id varchar NOT NULL REFERENCES ivy_action_proposals(id),
  idempotency_key varchar(255) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'queued',
  attempt integer NOT NULL DEFAULT 0,
  provider_ref varchar(255),
  result_json jsonb,
  error_message text,
  started_at timestamp,
  completed_at timestamp,
  created_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_executions_idempotency ON ivy_executions(organization_id, idempotency_key);

CREATE TABLE IF NOT EXISTS ivy_decisions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  case_id varchar REFERENCES operational_cases(id),
  proposal_id varchar REFERENCES ivy_action_proposals(id),
  title varchar(512) NOT NULL,
  decision_type varchar(64) NOT NULL DEFAULT 'manual_review',
  status varchar(32) NOT NULL DEFAULT 'pending',
  severity varchar(32) NOT NULL DEFAULT 'medium',
  rationale text,
  evidence_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  amount_minor integer,
  policy_version_id varchar REFERENCES ivy_policies(id),
  record_version integer NOT NULL DEFAULT 1,
  due_at timestamp,
  approver_user_id varchar REFERENCES users(id),
  decided_by_user_id varchar REFERENCES users(id),
  decision_reason text,
  decided_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_decisions_org_status ON ivy_decisions(organization_id, status);

CREATE TABLE IF NOT EXISTS ivy_conversations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  user_id varchar NOT NULL REFERENCES users(id),
  mode varchar(32) NOT NULL DEFAULT 'ask',
  title varchar(255),
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ivy_messages (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id varchar NOT NULL REFERENCES ivy_conversations(id),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  role varchar(32) NOT NULL,
  content text NOT NULL,
  sources_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata_json jsonb DEFAULT '{}'::jsonb,
  created_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ivy_briefings (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  scope_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  generated_at timestamp NOT NULL DEFAULT now(),
  timezone varchar(64) NOT NULL DEFAULT 'Europe/London',
  summary_text text,
  metrics_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  priorities_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  deterministic_only boolean NOT NULL DEFAULT false,
  created_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ivy_metric_snapshots (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  period_start timestamp NOT NULL,
  period_end timestamp NOT NULL,
  timezone varchar(64) NOT NULL DEFAULT 'Europe/London',
  metric_key varchar(128) NOT NULL,
  metric_def_version integer NOT NULL DEFAULT 1,
  numerator integer NOT NULL DEFAULT 0,
  denominator integer NOT NULL DEFAULT 0,
  value_numeric integer,
  exclusions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  definition text,
  generated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ivy_jobs (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  job_type varchar(64) NOT NULL,
  title varchar(512) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'queued',
  case_id varchar REFERENCES operational_cases(id),
  proposal_id varchar REFERENCES ivy_action_proposals(id),
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_json jsonb,
  error_message text,
  attempt_count integer NOT NULL DEFAULT 0,
  next_run_at timestamp,
  started_at timestamp,
  completed_at timestamp,
  created_by_user_id varchar REFERENCES users(id),
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_jobs_org_status ON ivy_jobs(organization_id, status);

CREATE TABLE IF NOT EXISTS ivy_audit_events (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  actor_type varchar(32) NOT NULL,
  actor_id varchar,
  action varchar(128) NOT NULL,
  entity_type varchar(64),
  entity_id varchar,
  case_id varchar,
  policy_version_id varchar,
  correlation_id varchar(128),
  before_json jsonb,
  after_json jsonb,
  rationale text,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_audit_org ON ivy_audit_events(organization_id, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_policies TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON operational_cases TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_workflow_definitions TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_stage_instances TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_events TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_action_proposals TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_executions TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_decisions TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_conversations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_messages TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_briefings TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_metric_snapshots TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_jobs TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_audit_events TO inspect360;
