-- Add valid_from to compliance_documents (coverage start date).
-- Contabo (as creativecloud):
--   docker exec -it postgres psql -U creativecloud -d inspect360_dev
--   or production: ... -d inspect360
-- Then GRANT is not needed for ALTER on owned tables.

ALTER TABLE compliance_documents
  ADD COLUMN IF NOT EXISTS valid_from TIMESTAMP;

-- Existing rows: treat original upload date as the start of coverage
-- (not updated_at, which changes on every edit).
UPDATE compliance_documents
SET valid_from = COALESCE(created_at, NOW())
WHERE valid_from IS NULL;
