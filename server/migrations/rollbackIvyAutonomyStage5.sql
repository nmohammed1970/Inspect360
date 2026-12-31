BEGIN;

-- Safe rollback: dry-run and cover controls do not own business records.
DROP INDEX IF EXISTS idx_ivy_policies_cover;
DROP INDEX IF EXISTS uq_ivy_policy_scope_version;
ALTER TABLE ivy_policies
  DROP COLUMN IF EXISTS dry_run,
  DROP COLUMN IF EXISTS designated_cover_user_id;

COMMIT;
