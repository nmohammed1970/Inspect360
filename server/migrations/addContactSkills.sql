-- Maintenance contractor skills for IVY work-order assignment.
-- GitHub Actions applies this automatically on Dev and Production deploy
-- through scripts/migrate.mjs. Canonical copy: migrations/sql/0002_contact_skills.sql

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS skills TEXT[];
