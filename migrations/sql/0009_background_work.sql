-- Work running in the background, with a sign of life. Work without one was cut off, for example by a release.
-- Additive only. Applied automatically by scripts/migrate.mjs on deploy.

CREATE TABLE IF NOT EXISTS background_work (
  kind varchar(32) NOT NULL,
  work_id varchar NOT NULL,
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, work_id)
);

-- Points already analysed, so an interrupted analysis can carry on from there.
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS ai_analysis_done_points text[];
