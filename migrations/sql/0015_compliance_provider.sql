-- Who provided a certificate, so they can be asked to renew it before it expires.
ALTER TABLE compliance_documents ADD COLUMN IF NOT EXISTS provider_name varchar;
ALTER TABLE compliance_documents ADD COLUMN IF NOT EXISTS provider_email varchar;
