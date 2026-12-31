-- Contabo: run as creativecloud against inspect360_dev / inspect360
-- Durable IVY monitor alerts + scan runs (Ops Intelligence Phase 2)

CREATE TABLE IF NOT EXISTS ivy_monitor_alerts (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  record_type varchar(64) NOT NULL,
  record_id varchar NOT NULL,
  alert_kind varchar(64) NOT NULL,
  window_key varchar(32) NOT NULL,
  category varchar(64) NOT NULL,
  severity varchar(32) NOT NULL DEFAULT 'medium',
  title varchar(512) NOT NULL,
  detail text,
  href varchar(512),
  due_at timestamp,
  property_id varchar,
  block_id varchar,
  assignee_user_id varchar,
  status varchar(32) NOT NULL DEFAULT 'open',
  snoozed_until timestamp,
  acknowledged_at timestamp,
  acknowledged_by_user_id varchar REFERENCES users(id),
  dismissed_at timestamp,
  dismissed_by_user_id varchar REFERENCES users(id),
  dismiss_reason text,
  resolved_at timestamp,
  first_seen_at timestamp NOT NULL DEFAULT now(),
  last_seen_at timestamp NOT NULL DEFAULT now(),
  source_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ivy_monitor_alerts_key
  ON ivy_monitor_alerts (organization_id, record_type, record_id, alert_kind, window_key);

CREATE INDEX IF NOT EXISTS idx_ivy_monitor_alerts_org_status
  ON ivy_monitor_alerts (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_ivy_monitor_alerts_org_severity
  ON ivy_monitor_alerts (organization_id, severity);

CREATE INDEX IF NOT EXISTS idx_ivy_monitor_alerts_due
  ON ivy_monitor_alerts (due_at);

CREATE TABLE IF NOT EXISTS ivy_monitor_runs (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id varchar NOT NULL REFERENCES organizations(id),
  started_at timestamp NOT NULL DEFAULT now(),
  completed_at timestamp,
  alert_count integer NOT NULL DEFAULT 0,
  opened_count integer NOT NULL DEFAULT 0,
  resolved_count integer NOT NULL DEFAULT 0,
  triggered_by varchar(64) NOT NULL DEFAULT 'system',
  triggered_by_user_id varchar REFERENCES users(id),
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ivy_monitor_runs_org
  ON ivy_monitor_runs (organization_id, started_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_monitor_alerts TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_monitor_runs TO inspect360;
