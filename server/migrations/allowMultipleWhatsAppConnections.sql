-- Allow multiple WhatsApp numbers per organization (Contabo: run as creativecloud)

DROP INDEX IF EXISTS whatsapp_connections_org_uidx;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_connections_org_phone_uidx
  ON whatsapp_connections (organization_id, phone_number_id);
