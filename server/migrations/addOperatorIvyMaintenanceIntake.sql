-- Local/dev: run as the postgres owner of ivy_conversations.
-- Contabo: run as creativecloud, then keep inspect360 grants on the table.

ALTER TABLE ivy_conversations
  ADD COLUMN IF NOT EXISTS maintenance_intake_json jsonb;
