-- WhatsApp Cloud API webhook storage (Contabo: run as creativecloud, then GRANT inspect360)

-- Global lookup: Meta phone_number_id → connection (one org per number)
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_connections_phone_uidx
  ON whatsapp_connections (phone_number_id)
  WHERE phone_number_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id VARCHAR NOT NULL,
  connection_id VARCHAR,
  wamid VARCHAR NOT NULL,
  direction VARCHAR NOT NULL,
  from_wa_id VARCHAR,
  phone_number_id VARCHAR,
  message_type VARCHAR,
  body TEXT,
  payload_json JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_messages_wamid_uidx
  ON whatsapp_messages (wamid);

CREATE INDEX IF NOT EXISTS whatsapp_messages_org_idx
  ON whatsapp_messages (organization_id);

CREATE INDEX IF NOT EXISTS whatsapp_messages_connection_idx
  ON whatsapp_messages (connection_id);

CREATE TABLE IF NOT EXISTS whatsapp_message_statuses (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id VARCHAR,
  wamid VARCHAR NOT NULL,
  status VARCHAR NOT NULL,
  status_at TIMESTAMP,
  recipient_id VARCHAR,
  error_code VARCHAR,
  error_title TEXT,
  payload_json JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_message_statuses_wamid_status_uidx
  ON whatsapp_message_statuses (wamid, status);

CREATE INDEX IF NOT EXISTS whatsapp_message_statuses_org_idx
  ON whatsapp_message_statuses (organization_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_messages TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_message_statuses TO inspect360;
