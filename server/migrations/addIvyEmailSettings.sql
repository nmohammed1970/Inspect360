-- IVY Charlie Parity Stage 4: opt-in morning/urgent email digests.
BEGIN;

CREATE TABLE IF NOT EXISTS ivy_email_settings (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  morning_enabled boolean NOT NULL DEFAULT false,
  morning_hour integer NOT NULL DEFAULT 8,
  morning_minute integer NOT NULL DEFAULT 0,
  days_mask integer NOT NULL DEFAULT 62,
  urgent_enabled boolean NOT NULL DEFAULT false,
  offered_at timestamp,
  last_morning_sent_on date,
  last_urgent_sent_at timestamp,
  checked_at timestamp,
  timezone varchar(64) NOT NULL DEFAULT 'Europe/London',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_email_settings_user
  ON ivy_email_settings(organization_id, user_id);
CREATE INDEX IF NOT EXISTS idx_ivy_email_settings_org
  ON ivy_email_settings(organization_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_email_settings TO inspect360;

COMMIT;
