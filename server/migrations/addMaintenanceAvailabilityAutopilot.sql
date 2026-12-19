-- Contabo: run as creativecloud against inspect360_dev / inspect360
-- Then GRANT DML to inspect360. App still connects as inspect360.

ALTER TYPE maintenance_source ADD VALUE IF NOT EXISTS 'ivy';

ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS category varchar;

ALTER TABLE tenant_maintenance_chats ADD COLUMN IF NOT EXISTS draft_json jsonb;
ALTER TABLE tenant_maintenance_chats ADD COLUMN IF NOT EXISTS confirmed_at timestamp;
ALTER TABLE tenant_maintenance_chats ADD COLUMN IF NOT EXISTS client_submit_id varchar;

CREATE TABLE IF NOT EXISTS team_member_availability (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  team_member_id varchar NOT NULL,
  weekday integer NOT NULL,
  start_time varchar(8) NOT NULL,
  end_time varchar(8) NOT NULL,
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_member_availability_member_idx ON team_member_availability (team_member_id);
CREATE INDEX IF NOT EXISTS team_member_availability_org_idx ON team_member_availability (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS team_member_availability_member_weekday_uidx
  ON team_member_availability (team_member_id, weekday);

CREATE TABLE IF NOT EXISTS team_member_unavailability (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  team_member_id varchar NOT NULL,
  starts_at timestamp NOT NULL,
  ends_at timestamp NOT NULL,
  full_day boolean NOT NULL DEFAULT false,
  reason text,
  kind varchar(32) NOT NULL DEFAULT 'temporary',
  weekday integer,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_member_unavailability_member_idx ON team_member_unavailability (team_member_id);
CREATE INDEX IF NOT EXISTS team_member_unavailability_org_idx ON team_member_unavailability (organization_id);

CREATE TABLE IF NOT EXISTS tenant_maintenance_confirmations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  chat_id varchar NOT NULL,
  submit_id varchar NOT NULL,
  maintenance_request_id varchar NOT NULL,
  created_at timestamp DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_maintenance_confirmations_chat_uidx
  ON tenant_maintenance_confirmations (chat_id);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_maintenance_confirmations_submit_uidx
  ON tenant_maintenance_confirmations (organization_id, submit_id);

CREATE TABLE IF NOT EXISTS work_order_assignment_attempts (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL,
  work_order_id varchar NOT NULL,
  team_member_id varchar NOT NULL,
  assigned_to_id varchar,
  status varchar(32) NOT NULL DEFAULT 'offered',
  reject_reason text,
  created_at timestamp DEFAULT now(),
  resolved_at timestamp
);
CREATE INDEX IF NOT EXISTS work_order_assignment_attempts_wo_idx ON work_order_assignment_attempts (work_order_id);
CREATE INDEX IF NOT EXISTS work_order_assignment_attempts_member_idx ON work_order_assignment_attempts (team_member_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON team_member_availability TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON team_member_unavailability TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_maintenance_confirmations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON work_order_assignment_attempts TO inspect360;
