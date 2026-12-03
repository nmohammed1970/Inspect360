-- WhatsApp Business Embedded Signup connection (Contabo: run as creativecloud, then GRANT inspect360)
-- Supports multiple numbers per organization (unique on org + phone_number_id).

CREATE TABLE IF NOT EXISTS whatsapp_connections (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id VARCHAR NOT NULL,
  status VARCHAR NOT NULL DEFAULT 'disconnected',
  waba_id VARCHAR,
  phone_number_id VARCHAR,
  display_phone_number VARCHAR,
  verified_name VARCHAR,
  encrypted_access_token TEXT,
  last_error TEXT,
  connected_at TIMESTAMP,
  disconnected_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

DROP INDEX IF EXISTS whatsapp_connections_org_uidx;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_connections_org_phone_uidx
  ON whatsapp_connections (organization_id, phone_number_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_connections TO inspect360;
