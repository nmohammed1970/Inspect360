-- Contabo: run as creativecloud against inspect360_dev / inspect360
-- Transactional outbox columns for ivy_events (Wave A G01)

ALTER TABLE ivy_events ADD COLUMN IF NOT EXISTS outbox_status varchar(32) NOT NULL DEFAULT 'pending';
ALTER TABLE ivy_events ADD COLUMN IF NOT EXISTS outbox_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE ivy_events ADD COLUMN IF NOT EXISTS outbox_next_attempt_at timestamp;
ALTER TABLE ivy_events ADD COLUMN IF NOT EXISTS outbox_processed_at timestamp;
ALTER TABLE ivy_events ADD COLUMN IF NOT EXISTS outbox_last_error text;

CREATE INDEX IF NOT EXISTS idx_ivy_events_outbox ON ivy_events(outbox_status, outbox_next_attempt_at);
