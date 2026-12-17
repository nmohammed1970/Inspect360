-- IVY Stage 1: one coordination case per maintenance source.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_operational_case_maintenance
  ON operational_cases(organization_id, linked_maintenance_id)
  WHERE linked_maintenance_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_jobs_active_case_type
  ON ivy_jobs(organization_id, case_id, job_type)
  WHERE case_id IS NOT NULL
    AND status NOT IN ('completed', 'cancelled', 'dead_letter');

-- Stage 1 is opt-in. Evidence closure remains enforced unless explicitly false.
UPDATE ivy_policies
SET rules_json = COALESCE(rules_json, '{}'::jsonb) ||
  '{
    "stage1_tenant_coordination": false,
    "stage1_auto_contractor_offers": false,
    "stage1_evidence_closure_enforced": true,
    "stage1_contractor_acceptance_timeout_minutes": 60,
    "stage1_routine_follow_up_hours": 24
  }'::jsonb;

COMMIT;
