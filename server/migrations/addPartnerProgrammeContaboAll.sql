-- =============================================================================
-- Partner Programme — single Contabo apply
-- =============================================================================
-- Connect as creativecloud (NOT inspect360):
--   Dev:  docker exec -it postgres psql -U creativecloud -d inspect360_dev
--   Prod: docker exec -it postgres psql -U creativecloud -d inspect360
-- Then paste this file or: -f addPartnerProgrammeContaboAll.sql
-- Safe to re-run: IF NOT EXISTS / ON CONFLICT / WHERE NOT EXISTS throughout.
-- Matches shared/partnerProgrammeSchema.ts (varchar UUID ids).
-- =============================================================================

CREATE TABLE IF NOT EXISTS partner_programme_config (
  key VARCHAR(128) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partner_policy_versions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  version_label VARCHAR(64) NOT NULL,
  effective_from TIMESTAMP NOT NULL DEFAULT NOW(),
  own_discount_bps INTEGER NOT NULL DEFAULT 2000,
  influencer_commission_bps INTEGER NOT NULL DEFAULT 2000,
  min_payout_minor INTEGER NOT NULL DEFAULT 2500,
  attribution_days INTEGER NOT NULL DEFAULT 90,
  annual_allocation_mode VARCHAR(32) NOT NULL DEFAULT 'monthly_over_term',
  payout_currency VARCHAR(3) NOT NULL DEFAULT 'GBP',
  eligible_plan_codes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  allow_discount_stacking BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partners (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id VARCHAR NOT NULL UNIQUE REFERENCES organizations(id),
  public_code VARCHAR(64) NOT NULL UNIQUE,
  legal_name VARCHAR(255) NOT NULL,
  display_name VARCHAR(255),
  email VARCHAR(255) NOT NULL,
  partner_type VARCHAR(32) NOT NULL DEFAULT 'influencer',
  status VARCHAR(32) NOT NULL DEFAULT 'invited',
  country_code VARCHAR(2) DEFAULT 'GB',
  currency VARCHAR(3) NOT NULL DEFAULT 'GBP',
  website TEXT,
  social_channels_json JSONB,
  vat_number VARCHAR(64),
  vat_registered BOOLEAN NOT NULL DEFAULT false,
  sponsor_partner_id VARCHAR,
  policy_version_id VARCHAR REFERENCES partner_policy_versions(id),
  terms_version VARCHAR(64),
  terms_accepted_at TIMESTAMP,
  payout_verified BOOLEAN NOT NULL DEFAULT false,
  payout_hold BOOLEAN NOT NULL DEFAULT false,
  bank_details_json JSONB,
  stripe_coupon_id VARCHAR(128),
  approved_by_admin_id VARCHAR REFERENCES admin_users(id),
  approved_at TIMESTAMP,
  invited_at TIMESTAMP DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_partners_status ON partners (status);
CREATE INDEX IF NOT EXISTS idx_partners_sponsor ON partners (sponsor_partner_id);

CREATE TABLE IF NOT EXISTS partner_users (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL REFERENCES partners(id),
  user_id VARCHAR NOT NULL REFERENCES users(id),
  role VARCHAR(32) NOT NULL DEFAULT 'owner',
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_users ON partner_users (partner_id, user_id);

CREATE TABLE IF NOT EXISTS partner_invites (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL REFERENCES partners(id),
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  consumed_at TIMESTAMP,
  created_by_admin_id VARCHAR REFERENCES admin_users(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS channel_deals (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_organization_id VARCHAR NOT NULL REFERENCES organizations(id),
  channel_partner_id VARCHAR NOT NULL REFERENCES partners(id),
  agreed_rate_bps INTEGER NOT NULL,
  payout_schedule VARCHAR(32) NOT NULL DEFAULT 'monthly_arrears',
  agreement_reference VARCHAR(128),
  approval_status VARCHAR(32) NOT NULL DEFAULT 'draft',
  effective_from TIMESTAMP NOT NULL,
  effective_to TIMESTAMP,
  approved_by_admin_id VARCHAR REFERENCES admin_users(id),
  approved_at TIMESTAMP,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_channel_deals_customer ON channel_deals (customer_organization_id);
CREATE INDEX IF NOT EXISTS idx_channel_deals_partner ON channel_deals (channel_partner_id);

CREATE TABLE IF NOT EXISTS referral_clicks (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL REFERENCES partners(id),
  opaque_token VARCHAR(64) NOT NULL UNIQUE,
  partner_code VARCHAR(64) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  campaign_meta_json JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_referral_clicks_partner ON referral_clicks (partner_id);

CREATE TABLE IF NOT EXISTS referral_attributions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_organization_id VARCHAR NOT NULL UNIQUE REFERENCES organizations(id),
  partner_id VARCHAR NOT NULL REFERENCES partners(id),
  source_click_id VARCHAR REFERENCES referral_clicks(id),
  source_code VARCHAR(64),
  eligibility_status VARCHAR(32) NOT NULL DEFAULT 'eligible',
  suppressed_reason TEXT,
  registered_at TIMESTAMP NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_referral_attr_partner ON referral_attributions (partner_id);

CREATE TABLE IF NOT EXISTS commission_ledger (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id VARCHAR NOT NULL REFERENCES partners(id),
  customer_organization_id VARCHAR NOT NULL REFERENCES organizations(id),
  source_type VARCHAR(32) NOT NULL,
  channel_deal_id VARCHAR REFERENCES channel_deals(id),
  policy_version_id VARCHAR REFERENCES partner_policy_versions(id),
  provider_invoice_id VARCHAR(128),
  payment_ref VARCHAR(128),
  line_ref VARCHAR(128),
  earning_period_ym VARCHAR(7) NOT NULL,
  service_period_ym VARCHAR(7),
  currency VARCHAR(3) NOT NULL DEFAULT 'GBP',
  eligible_amount_minor INTEGER NOT NULL DEFAULT 0,
  rate_bps INTEGER NOT NULL,
  commission_minor INTEGER NOT NULL,
  entry_type VARCHAR(32) NOT NULL DEFAULT 'accrual',
  source_economic_event_key VARCHAR(255) NOT NULL,
  original_entry_id VARCHAR,
  allocation_status VARCHAR(32) NOT NULL DEFAULT 'open',
  payout_due_ym VARCHAR(7),
  metadata_json JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_source_key ON commission_ledger (source_economic_event_key);
CREATE INDEX IF NOT EXISTS idx_commission_partner_period ON commission_ledger (partner_id, earning_period_ym);
CREATE INDEX IF NOT EXISTS idx_commission_customer ON commission_ledger (customer_organization_id);

CREATE TABLE IF NOT EXISTS payout_batches (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  period_ym VARCHAR(7) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'GBP',
  state VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  total_net_minor INTEGER NOT NULL DEFAULT 0,
  created_by_admin_id VARCHAR REFERENCES admin_users(id),
  reviewed_by_admin_id VARCHAR REFERENCES admin_users(id),
  approved_by_admin_id VARCHAR REFERENCES admin_users(id),
  export_checksum VARCHAR(128),
  created_at TIMESTAMP DEFAULT NOW(),
  approved_at TIMESTAMP,
  released_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payout_items (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id VARCHAR NOT NULL REFERENCES payout_batches(id),
  partner_id VARCHAR NOT NULL REFERENCES partners(id),
  net_commission_minor INTEGER NOT NULL DEFAULT 0,
  vat_minor INTEGER NOT NULL DEFAULT 0,
  gross_minor INTEGER NOT NULL DEFAULT 0,
  payment_status VARCHAR(32) NOT NULL DEFAULT 'ELIGIBLE',
  bank_transaction_ref VARCHAR(128),
  statement_ref VARCHAR(128),
  created_at TIMESTAMP DEFAULT NOW(),
  paid_at TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payout_item_bank_ref ON payout_items (bank_transaction_ref);
CREATE INDEX IF NOT EXISTS idx_payout_items_batch ON payout_items (batch_id);

CREATE TABLE IF NOT EXISTS payout_allocations (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_entry_id VARCHAR NOT NULL REFERENCES commission_ledger(id),
  payout_item_id VARCHAR NOT NULL REFERENCES payout_items(id),
  allocated_minor INTEGER NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payout_alloc_ledger ON payout_allocations (ledger_entry_id);

CREATE TABLE IF NOT EXISTS partner_audit_events (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type VARCHAR(32) NOT NULL,
  actor_id VARCHAR(128),
  partner_id VARCHAR,
  action VARCHAR(128) NOT NULL,
  entity_type VARCHAR(64),
  entity_id VARCHAR(128),
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_partner_audit_partner ON partner_audit_events (partner_id);

CREATE TABLE IF NOT EXISTS partner_admin_grants (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id VARCHAR NOT NULL REFERENCES admin_users(id),
  grant_key VARCHAR(64) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_admin_grant ON partner_admin_grants (admin_user_id, grant_key);

-- =============================================================================
-- Seed (idempotent)
-- =============================================================================
INSERT INTO partner_programme_config (key, value)
VALUES ('partner_programme_enabled', 'false')
ON CONFLICT (key) DO NOTHING;

INSERT INTO partner_policy_versions (
  version_label,
  effective_from,
  own_discount_bps,
  influencer_commission_bps,
  min_payout_minor,
  attribution_days,
  annual_allocation_mode,
  payout_currency,
  eligible_plan_codes_json,
  allow_discount_stacking
)
SELECT
  'v1',
  NOW(),
  2000,
  2000,
  2500,
  90,
  'monthly_over_term',
  'GBP',
  '["pm_essentials","pm_professional","pm_business","ai_inspector","ai_team"]'::jsonb,
  false
WHERE NOT EXISTS (
  SELECT 1 FROM partner_policy_versions WHERE version_label = 'v1'
);

-- =============================================================================
-- GRANTs for app user inspect360
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_programme_config TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_policy_versions TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON partners TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_users TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_invites TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON channel_deals TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON referral_clicks TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON referral_attributions TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON commission_ledger TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON payout_batches TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON payout_items TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON payout_allocations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_audit_events TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_admin_grants TO inspect360;
