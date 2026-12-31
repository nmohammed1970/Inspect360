-- Stage 0 rollback. Run only after pausing IVY and preserving audit evidence.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ivy_emergency_escalations LIMIT 1)
     OR EXISTS (SELECT 1 FROM ivy_provider_effects LIMIT 1) THEN
    RAISE EXCEPTION
      'Stage 0 rollback refused: provider effects or emergency escalations exist; archive evidence first';
  END IF;
END $$;

DROP TABLE IF EXISTS ivy_emergency_escalations;
DROP TABLE IF EXISTS ivy_provider_effects;

-- Intentionally do not clear permitted_actions_json. Restoring an empty
-- allowlist would change the new default-deny semantics and disable all actions.
