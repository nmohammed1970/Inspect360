-- Tiered managed-unit pricing, enterprise sales, and once-only credit grants.
-- Additive only. The volume tiers are ACTIVE at once for new quotes. The flat rate is kept as a
-- retired version, which existing customers stay on until they next confirm a change.
-- Rollback: docs/BILLING_TIERED_PRICING.md

CREATE TABLE IF NOT EXISTS managed_unit_pricing_versions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  label varchar(128) NOT NULL UNIQUE,
  status varchar(16) NOT NULL DEFAULT 'draft',
  config_json jsonb NOT NULL,
  notes text,
  effective_from timestamp,
  effective_to timestamp,
  created_by varchar,
  activated_by varchar,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_managed_unit_pricing_active
  ON managed_unit_pricing_versions (status) WHERE status = 'active';

-- Carries over whatever flat rates an administrator has already published.
INSERT INTO managed_unit_pricing_versions (label, status, config_json, notes, effective_to, created_by)
SELECT 'flat-2026', 'retired',
  jsonb_build_object(
    'currency', 'GBP',
    'bands', jsonb_build_array(jsonb_build_object('upTo', NULL, 'unitMinor', c.unit_minor)),
    'monthlyMinimumMinor', c.monthly_minimum,
    'annualEnabled', c.annual_enabled,
    'annualMode', 'per_unit',
    'annualUnitMinor', c.annual_unit,
    'annualMinimumMinor', c.annual_minimum,
    'selfServeMaxUnits', NULL,
    'inspectionsPerUnitPerYear', c.inspections,
    'smsPerUnitPerMonth', 0,
    'extraInspectionMinor', c.extra_inspection,
    'inspectionPacks', '[]'::jsonb,
    'smsUnitMinor', 8,
    'smsPackSizes', '[]'::jsonb
  ),
  'Flat per-unit pricing in force before volume tiers.', now(), 'migration'
FROM (
  SELECT
    COALESCE((SELECT value::int FROM billing_platform_config WHERE key = 'managed_unit_monthly_unit_minor' AND value ~ '^[0-9]+$'), 300) AS unit_minor,
    COALESCE((SELECT value::int FROM billing_platform_config WHERE key = 'managed_unit_monthly_minimum_minor' AND value ~ '^[0-9]+$'), 7900) AS monthly_minimum,
    COALESCE((SELECT value::int FROM billing_platform_config WHERE key = 'managed_unit_annual_unit_minor' AND value ~ '^[0-9]+$'), 3600) AS annual_unit,
    COALESCE((SELECT value::int FROM billing_platform_config WHERE key = 'managed_unit_annual_minimum_minor' AND value ~ '^[0-9]+$'), 0) AS annual_minimum,
    COALESCE((SELECT value::int FROM billing_platform_config WHERE key = 'managed_unit_extra_inspection_minor' AND value ~ '^[0-9]+$'), 300) AS extra_inspection,
    COALESCE((SELECT value::int FROM billing_platform_config WHERE key = 'managed_unit_inspections_per_unit_year' AND value ~ '^[0-9]+$'), 4) AS inspections,
    COALESCE((SELECT value = 'true' FROM billing_platform_config WHERE key = 'managed_unit_annual_enabled'), true) AS annual_enabled
) c
ON CONFLICT (label) DO NOTHING;

INSERT INTO managed_unit_pricing_versions (label, status, config_json, notes, effective_from, created_by)
VALUES ('tiered-2026-12', 'active', '{
  "currency": "GBP",
  "bands": [
    {"upTo": 100, "unitMinor": 300},
    {"upTo": 300, "unitMinor": 250},
    {"upTo": 500, "unitMinor": 200}
  ],
  "monthlyMinimumMinor": 7900,
  "annualEnabled": true,
  "annualMode": "twelve_times_monthly",
  "annualUnitMinor": 0,
  "annualMinimumMinor": 0,
  "selfServeMaxUnits": 500,
  "inspectionsPerUnitPerYear": 4,
  "smsPerUnitPerMonth": 2,
  "extraInspectionMinor": 300,
  "inspectionPacks": [
    {"quantity": 1, "amountMinor": 300},
    {"quantity": 10, "amountMinor": 2750},
    {"quantity": 50, "amountMinor": 12500},
    {"quantity": 100, "amountMinor": 22500},
    {"quantity": 500, "amountMinor": 100000},
    {"quantity": 1000, "amountMinor": 175000}
  ],
  "smsUnitMinor": 8,
  "smsPackSizes": [250, 1000, 5000]
}'::jsonb, 'Volume tiers.', now(), 'migration')
ON CONFLICT (label) DO NOTHING;

ALTER TABLE billing_subscriptions
  ADD COLUMN IF NOT EXISTS managed_pricing_version_id varchar,
  ADD COLUMN IF NOT EXISTS enterprise_contract_id varchar,
  ADD COLUMN IF NOT EXISTS paid_through timestamp,
  ADD COLUMN IF NOT EXISTS last_paid_invoice_id varchar,
  ADD COLUMN IF NOT EXISTS pending_quote_id varchar;

UPDATE billing_subscriptions
SET managed_pricing_version_id = (SELECT id FROM managed_unit_pricing_versions WHERE label = 'flat-2026')
WHERE pricing_model = 'managed_unit' AND managed_pricing_version_id IS NULL
  AND status NOT IN ('incomplete', 'incomplete_expired', 'canceled');

ALTER TABLE billing_quotes
  ADD COLUMN IF NOT EXISTS pricing_version_id varchar,
  ADD COLUMN IF NOT EXISTS enterprise_contract_id varchar,
  ADD COLUMN IF NOT EXISTS expires_at timestamp,
  ADD COLUMN IF NOT EXISTS provider_price_id varchar,
  ADD COLUMN IF NOT EXISTS provider_session_id varchar,
  ADD COLUMN IF NOT EXISTS provider_invoice_id varchar,
  ADD COLUMN IF NOT EXISTS created_by varchar,
  ADD COLUMN IF NOT EXISTS accepted_by varchar,
  ADD COLUMN IF NOT EXISTS accepted_at timestamp;
CREATE INDEX IF NOT EXISTS idx_billing_quotes_provider_invoice ON billing_quotes (provider_invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_billing_quotes_open_auto_topup
  ON billing_quotes (organization_id) WHERE kind = 'auto_topup' AND status = 'pending_payment';

ALTER TABLE billing_org_settings
  ADD COLUMN IF NOT EXISTS auto_topup_threshold integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS auto_topup_monthly_cap_minor integer,
  ADD COLUMN IF NOT EXISTS auto_topup_consent_at timestamp,
  ADD COLUMN IF NOT EXISTS auto_topup_consent_by varchar,
  ADD COLUMN IF NOT EXISTS auto_topup_paused_reason text;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS billing_lettable_units integer;

-- Once-only grants. If history already contains duplicates, only the earliest row takes the key.
ALTER TABLE credit_batches ADD COLUMN IF NOT EXISTS grant_key varchar(255);
UPDATE credit_batches b
SET grant_key = k.grant_key
FROM (
  SELECT id, metadata_json->>'grantKey' AS grant_key,
    row_number() OVER (
      PARTITION BY organization_id, credit_kind, metadata_json->>'grantKey'
      ORDER BY granted_at, id
    ) AS rn
  FROM credit_batches
  WHERE length(metadata_json->>'grantKey') BETWEEN 1 AND 255
) k
WHERE b.id = k.id AND k.rn = 1 AND b.grant_key IS NULL
  AND NOT EXISTS (SELECT 1 FROM credit_batches x WHERE x.organization_id = b.organization_id
    AND x.credit_kind = b.credit_kind AND x.grant_key = k.grant_key);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_credit_batches_grant_key
  ON credit_batches (organization_id, credit_kind, grant_key);

CREATE TABLE IF NOT EXISTS billing_entitlement_windows (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  credit_kind varchar(32) NOT NULL,
  window_start timestamp NOT NULL,
  window_end timestamp NOT NULL,
  credits_expire_at timestamp NOT NULL,
  allowance integer NOT NULL,
  accrued numeric(14,6) NOT NULL,
  issued integer NOT NULL DEFAULT 0,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_billing_entitlement_window
  ON billing_entitlement_windows (organization_id, credit_kind, window_start);

CREATE TABLE IF NOT EXISTS billing_exceptions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar,
  type varchar(64) NOT NULL,
  dedupe_key varchar(255) NOT NULL UNIQUE,
  message text NOT NULL,
  details_json jsonb,
  status varchar(16) NOT NULL DEFAULT 'open',
  resolved_by varchar,
  resolved_at timestamp,
  resolution_note text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_billing_exceptions_status ON billing_exceptions (status, created_at);

CREATE TABLE IF NOT EXISTS enterprise_enquiries (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  reference varchar(32) NOT NULL UNIQUE,
  submission_key varchar(64) NOT NULL UNIQUE,
  kind varchar(32) NOT NULL DEFAULT 'units',
  organization_id varchar,
  user_id varchar,
  name varchar(160) NOT NULL,
  company varchar(200) NOT NULL,
  email varchar(254) NOT NULL,
  phone varchar(40),
  job_title varchar(120),
  units integer NOT NULL,
  sector varchar(32) NOT NULL,
  challenges text,
  marketing_consent boolean NOT NULL DEFAULT false,
  marketing_consent_at timestamp,
  status varchar(24) NOT NULL DEFAULT 'new',
  owner_admin_id varchar,
  notified_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_enterprise_enquiries_status ON enterprise_enquiries (status, created_at);
CREATE INDEX IF NOT EXISTS idx_enterprise_enquiries_email ON enterprise_enquiries (email);

CREATE TABLE IF NOT EXISTS enterprise_enquiry_events (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id varchar NOT NULL REFERENCES enterprise_enquiries(id),
  event_type varchar(32) NOT NULL,
  from_status varchar(24),
  to_status varchar(24),
  note text,
  actor_id varchar,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_enterprise_enquiry_events ON enterprise_enquiry_events (enquiry_id, created_at);

CREATE TABLE IF NOT EXISTS enterprise_contracts (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  reference varchar(32) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  organization_id varchar NOT NULL,
  enquiry_id varchar,
  status varchar(16) NOT NULL DEFAULT 'draft',
  capacity integer NOT NULL,
  cycle varchar(16) NOT NULL,
  amount_minor integer NOT NULL,
  inspections_per_unit_per_year integer NOT NULL,
  sms_per_unit_per_month integer NOT NULL,
  payment_terms varchar(16) NOT NULL DEFAULT 'card',
  invoice_due_days integer,
  term_months integer NOT NULL DEFAULT 12,
  customer_notes text,
  internal_notes text,
  valid_until timestamp,
  created_by varchar NOT NULL,
  approved_by varchar,
  approved_at timestamp,
  sent_at timestamp,
  accepted_by varchar,
  accepted_at timestamp,
  activated_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_enterprise_contract_version ON enterprise_contracts (reference, version);
CREATE INDEX IF NOT EXISTS idx_enterprise_contracts_org ON enterprise_contracts (organization_id, status);

ALTER TABLE ivy_cost_ledger
  ADD COLUMN IF NOT EXISTS cost_micros bigint,
  ADD COLUMN IF NOT EXISTS sms_segments integer,
  ADD COLUMN IF NOT EXISTS source_ref varchar(255);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_ivy_cost_ledger_source ON ivy_cost_ledger (source_ref);

-- Every administrator who exists today keeps access; administrators added later start without it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema() AND table_name = 'admin_users'
                   AND column_name = 'can_manage_pricing') THEN
    ALTER TABLE admin_users
      ADD COLUMN can_manage_pricing boolean NOT NULL DEFAULT false,
      ADD COLUMN can_manage_sales boolean NOT NULL DEFAULT false;
    UPDATE admin_users SET can_manage_pricing = true, can_manage_sales = true;
  END IF;
END $$;
