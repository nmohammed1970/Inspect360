-- IVY Stage 4: shared-asset privacy scope and rent reminder suppression.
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
