-- Contabo: run as creativecloud against inspect360_dev / inspect360
-- App still connects as inspect360. Existing tables keep current grants.

ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS ivy_maintenance_status varchar(32);
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS ivy_maintenance_issue text;
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS ivy_suggested_fixes text;
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS ivy_intake_draft jsonb;
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS ivy_maintenance_chat_id varchar;
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS ivy_maintenance_request_id varchar;

ALTER TABLE tenant_maintenance_chats ADD COLUMN IF NOT EXISTS draft_json jsonb;
ALTER TABLE tenant_maintenance_chats ADD COLUMN IF NOT EXISTS confirmed_at timestamp;
ALTER TABLE tenant_maintenance_chats ADD COLUMN IF NOT EXISTS client_submit_id varchar;
