BEGIN;

DROP INDEX IF EXISTS uq_ivy_jobs_active_case_type;
DROP INDEX IF EXISTS uq_operational_case_maintenance;

UPDATE ivy_policies
SET rules_json = rules_json
  - 'stage1_tenant_coordination'
  - 'stage1_auto_contractor_offers'
  - 'stage1_evidence_closure_enforced'
  - 'stage1_contractor_acceptance_timeout_minutes'
  - 'stage1_routine_follow_up_hours';

COMMIT;
