-- IVY Stage 2: exact quote versioning and delegated-budget reservation.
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
