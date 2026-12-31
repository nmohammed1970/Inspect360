-- A comparison report is only visible to the tenants staff share it with.
-- Additive only. Applied automatically by scripts/migrate.mjs on deploy.

ALTER TABLE comparison_reports ADD COLUMN IF NOT EXISTS shared_tenant_ids text[];
ALTER TABLE comparison_reports ADD COLUMN IF NOT EXISTS shared_with_tenant_at timestamp;
ALTER TABLE comparison_reports ADD COLUMN IF NOT EXISTS shared_by_user_id varchar;

-- Reports a tenant already signed stay visible to the tenant named on them.
UPDATE comparison_reports
SET shared_tenant_ids = ARRAY[tenant_id::text], shared_with_tenant_at = COALESCE(tenant_signed_at, now())
WHERE tenant_signature IS NOT NULL AND tenant_id IS NOT NULL AND shared_with_tenant_at IS NULL;
