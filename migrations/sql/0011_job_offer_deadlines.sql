-- Job offers: when a reply is due, who was asked, and whether managers have been told nobody answered.
-- Additive only. Applied automatically by scripts/migrate.mjs on deploy.

ALTER TABLE work_order_assignment_attempts
  ADD COLUMN IF NOT EXISTS respond_by timestamptz,
  -- 'one': one person at a time. 'team': everyone at once.
  ADD COLUMN IF NOT EXISTS mode varchar(8) NOT NULL DEFAULT 'one',
  -- "Ask again" starts a new round.
  ADD COLUMN IF NOT EXISTS round integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS member_name varchar;

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS offer_alert_sent_at timestamptz;
