-- Request limit counts, kept here so a restart does not reset them.
CREATE TABLE IF NOT EXISTS rate_limits (
  key varchar(300) PRIMARY KEY,
  count integer NOT NULL DEFAULT 0,
  resets_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_resets_at_idx ON rate_limits (resets_at);
