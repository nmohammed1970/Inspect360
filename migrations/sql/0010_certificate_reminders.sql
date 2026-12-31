-- Who looks after a certificate, and which expiry reminders each person has had.
-- Additive only. Applied automatically by scripts/migrate.mjs on deploy.

ALTER TABLE compliance_documents ADD COLUMN IF NOT EXISTS responsible_user_id varchar;

CREATE TABLE IF NOT EXISTS compliance_reminders (
  document_id varchar NOT NULL,
  user_id varchar NOT NULL,
  -- Days before expiry: 60, 30 or 7. 0 means expired.
  stage integer NOT NULL,
  -- A new expiry date starts the reminders again.
  expiry_date varchar(10) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  emailed_at timestamptz,
  PRIMARY KEY (document_id, user_id, stage, expiry_date)
);
CREATE INDEX IF NOT EXISTS compliance_reminders_user_id_idx ON compliance_reminders (user_id);
