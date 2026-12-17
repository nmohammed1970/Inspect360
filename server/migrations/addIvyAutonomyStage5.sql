-- IVY Stage 5: rollout controls. Defaults preserve the safest current posture.
BEGIN;

ALTER TABLE ivy_policies
  ADD COLUMN IF NOT EXISTS designated_cover_user_id varchar REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS dry_run boolean NOT NULL DEFAULT true;

-- Preserve prior behaviour for policies that already existed before Stage 5:
-- new rows default to the safe dry_run=true, but existing orgs that were already
-- running authorise_quote_for_work_order for real must not be silently converted
-- into dry runs on upgrade.
UPDATE ivy_policies SET dry_run = false WHERE dry_run IS NOT DISTINCT FROM true;

CREATE INDEX IF NOT EXISTS idx_ivy_policies_cover
  ON ivy_policies(organization_id, designated_cover_user_id)
  WHERE designated_cover_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_policy_scope_version
  ON ivy_policies(
    organization_id,
    COALESCE(portfolio_id, ''),
    COALESCE(workflow_type, ''),
    version
  );

COMMIT;
