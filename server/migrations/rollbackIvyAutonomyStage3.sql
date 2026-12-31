BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ivy_compliance_evidence LIMIT 1)
     OR EXISTS (SELECT 1 FROM ivy_compliance_obligations LIMIT 1) THEN
    RAISE EXCEPTION 'Stage 3 rollback refused: compliance coordination evidence exists';
  END IF;
END $$;

DROP TABLE IF EXISTS ivy_compliance_evidence;
DROP TABLE IF EXISTS ivy_compliance_obligations;
DROP TABLE IF EXISTS ivy_compliance_rules;
DROP INDEX IF EXISTS uq_operational_case_compliance;

COMMIT;
