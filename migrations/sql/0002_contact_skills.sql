-- Maintenance contractor skills for IVY work-order assignment.
-- Applied automatically by scripts/migrate.mjs on Contabo deploy.

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS skills TEXT[];
