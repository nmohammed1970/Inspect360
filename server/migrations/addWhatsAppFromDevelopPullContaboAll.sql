-- =============================================================================
-- WhatsApp (from develop pull c6ce71e) — single Contabo apply
-- =============================================================================
-- Connect as creativecloud (NOT inspect360):
--   Dev:  docker exec -it postgres psql -U creativecloud -d inspect360_dev
--   Prod: docker exec -it postgres psql -U creativecloud -d inspect360
-- Then paste this file or: -f addWhatsAppFromDevelopPullContaboAll.sql
-- Safe to re-run (IF NOT EXISTS / DROP INDEX IF EXISTS).
-- Combines: addWhatsAppIntegration.sql + addWhatsAppWebhooks.sql
--           + allowMultipleWhatsAppConnections.sql
-- =============================================================================

-- >>> BEGIN addWhatsAppIntegration.sql
-- WhatsApp Business Embedded Signup connection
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

-- <<< END addWhatsAppIntegration.sql

-- >>> BEGIN addWhatsAppWebhooks.sql
-- WhatsApp Cloud API webhook storage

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

-- <<< END addWhatsAppWebhooks.sql

-- >>> BEGIN allowMultipleWhatsAppConnections.sql
-- Allow multiple WhatsApp numbers per organization

DROP INDEX IF EXISTS whatsapp_connections_org_uidx;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_connections_org_phone_uidx
  ON whatsapp_connections (organization_id, phone_number_id);

-- <<< END allowMultipleWhatsAppConnections.sql

-- =============================================================================
-- GRANTs for app user inspect360
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_connections TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_messages TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_message_statuses TO inspect360;
