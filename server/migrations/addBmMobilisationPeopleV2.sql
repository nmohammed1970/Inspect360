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
