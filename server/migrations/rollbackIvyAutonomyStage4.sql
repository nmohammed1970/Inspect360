BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ivy_case_affected_assignments LIMIT 1)
     OR EXISTS (SELECT 1 FROM ivy_rent_reminder_suppressions LIMIT 1) THEN
    RAISE EXCEPTION 'Stage 4 rollback refused: shared-case or rent suppression records exist';
  END IF;
END $$;

DROP TABLE IF EXISTS ivy_rent_reminder_suppressions;
DROP TABLE IF EXISTS ivy_case_affected_assignments;

COMMIT;
