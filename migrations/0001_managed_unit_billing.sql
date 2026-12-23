-- Additive managed-unit billing schema. No destructive changes.

ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS pricing_model varchar(32) NOT NULL DEFAULT 'legacy';
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS customer_segment varchar(32) NOT NULL DEFAULT 'operator';
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS subscribed_capacity integer;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS pending_capacity integer;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS pending_capacity_amount_minor integer;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS credit_grant_anchor timestamp;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS subscription_year_start timestamp;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS grace_until timestamp;

ALTER TABLE billing_webhook_events ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0;
ALTER TABLE billing_webhook_events ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE billing_webhook_events ADD COLUMN IF NOT EXISTS organization_id varchar;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS billing_management_level varchar(32) NOT NULL DEFAULT 'whole_home';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS billing_let_mode varchar(32) NOT NULL DEFAULT 'joint';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS billing_inspection_only boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS billing_offboarded_at timestamp;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS billing_offline_retained boolean NOT NULL DEFAULT false;

ALTER TABLE blocks ADD COLUMN IF NOT EXISTS billing_offboarded_at timestamp;

CREATE TABLE IF NOT EXISTS billing_managed_units (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  parent_id varchar,
  source_type varchar(32) NOT NULL,
  source_id varchar NOT NULL,
  property_id varchar,
  block_id varchar,
  management_level varchar(32) NOT NULL DEFAULT 'whole_home',
  status varchar(32) NOT NULL DEFAULT 'active',
  billable boolean NOT NULL DEFAULT true,
  exclusion_reason varchar(64),
  label varchar(255),
  effective_from timestamp DEFAULT now(),
  effective_to timestamp,
  actor_id varchar,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_billing_managed_units_source
  ON billing_managed_units (organization_id, source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_billing_managed_units_org_status
  ON billing_managed_units (organization_id, status);

CREATE TABLE IF NOT EXISTS billing_credit_reservations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  report_scope_id varchar(128) NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  status varchar(32) NOT NULL DEFAULT 'reserved',
  batch_id varchar,
  expires_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_billing_credit_reservations_scope
  ON billing_credit_reservations (organization_id, report_scope_id);
CREATE INDEX IF NOT EXISTS idx_billing_credit_reservations_status
  ON billing_credit_reservations (organization_id, status);

CREATE TABLE IF NOT EXISTS billing_quotes (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar,
  kind varchar(32) NOT NULL,
  cycle varchar(16),
  before_capacity integer,
  after_capacity integer,
  before_amount_minor integer,
  after_amount_minor integer,
  proration_minor integer,
  tax_minor integer,
  total_minor integer,
  additional_credits integer,
  currency varchar(3) NOT NULL DEFAULT 'GBP',
  provider_preview_id varchar,
  status varchar(32) NOT NULL DEFAULT 'draft',
  payload_json jsonb,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_billing_quotes_org_status
  ON billing_quotes (organization_id, status);

CREATE TABLE IF NOT EXISTS ivy_cost_ledger (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  workflow_id varchar,
  workflow_type varchar(64),
  model varchar(128),
  input_tokens integer,
  output_tokens integer,
  image_count integer,
  external_tool_cost_minor integer,
  retries integer NOT NULL DEFAULT 0,
  outcome varchar(32),
  human_review boolean NOT NULL DEFAULT false,
  estimated_cost_minor integer,
  actual_cost_minor integer,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ivy_cost_ledger_org_created
  ON ivy_cost_ledger (organization_id, created_at);

CREATE TABLE IF NOT EXISTS billing_reconciliation_runs (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  status varchar(32) NOT NULL DEFAULT 'completed',
  mismatch_count integer NOT NULL DEFAULT 0,
  findings_json jsonb,
  created_at timestamp DEFAULT now()
);

INSERT INTO billing_platform_config (key, value, updated_at) VALUES
  ('managed_unit_billing_enabled', 'false', now()),
  ('managed_unit_pilot_org_ids', '', now()),
  ('managed_unit_monthly_unit_minor', '300', now()),
  ('managed_unit_monthly_minimum_minor', '7900', now()),
  ('managed_unit_annual_unit_minor', '3600', now()),
  ('managed_unit_annual_minimum_minor', '0', now()),
  ('managed_unit_extra_inspection_minor', '300', now()),
  ('managed_unit_annual_enabled', 'true', now()),
  ('managed_unit_inspections_per_unit_year', '4', now())
ON CONFLICT (key) DO NOTHING;
