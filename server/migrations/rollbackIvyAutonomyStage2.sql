BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ivy_budget_reservations LIMIT 1) THEN
    RAISE EXCEPTION 'Stage 2 rollback refused: budget reservation evidence exists';
  END IF;
END $$;

DROP TABLE IF EXISTS ivy_budget_reservations;
ALTER TABLE ivy_action_proposals DROP COLUMN IF EXISTS source_version;
ALTER TABLE ivy_action_proposals DROP COLUMN IF EXISTS payload_hash;
UPDATE ivy_policies
SET permitted_actions_json = permitted_actions_json - 'authorise_quote_for_work_order',
    rules_json = rules_json
      - 'stage2_quote_auto_approval'
      - 'stage2_quote_aggregate_cap_minor';

COMMIT;
