-- Partner Programme applications (org self-apply → admin accept/reject)
-- Contabo: run as creativecloud on inspect360_dev / inspect360, then GRANT.

CREATE TABLE IF NOT EXISTS partner_applications (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
  organization_id VARCHAR NOT NULL REFERENCES organizations(id),
  applicant_user_id VARCHAR NOT NULL REFERENCES users(id),
  legal_name VARCHAR(255) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  message TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  reviewed_by_admin_id VARCHAR REFERENCES admin_users(id),
  reviewed_at TIMESTAMP,
  review_note TEXT,
  partner_id VARCHAR REFERENCES partners(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_applications_status
  ON partner_applications (status);

CREATE INDEX IF NOT EXISTS idx_partner_applications_org
  ON partner_applications (organization_id);

DROP INDEX IF EXISTS uq_partner_applications_org_pending;
CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_applications_org_pending
  ON partner_applications (organization_id)
  WHERE status = 'pending';

GRANT SELECT, INSERT, UPDATE, DELETE ON partner_applications TO inspect360;
