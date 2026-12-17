-- IVY Stage 3: approved compliance rule, obligation and evidence contracts.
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

ALTER TABLE ivy_compliance_obligations
  ADD CONSTRAINT fk_ivy_compliance_verified_evidence
  FOREIGN KEY (verified_evidence_id) REFERENCES ivy_compliance_evidence(id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX IF NOT EXISTS uq_operational_case_compliance
  ON operational_cases(organization_id, linked_compliance_id)
  WHERE linked_compliance_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_compliance_rules TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_compliance_obligations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_compliance_evidence TO inspect360;

COMMIT;
