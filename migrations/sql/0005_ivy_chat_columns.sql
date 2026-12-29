-- Two columns the app uses that were only ever added by hand on some databases.
-- Applied automatically by scripts/migrate.mjs on deploy.
-- Checked first so the step is a no-op (and needs no table ownership) where they exist.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'ivy_conversations' AND column_name = 'maintenance_intake_json'
  ) THEN
    ALTER TABLE ivy_conversations ADD COLUMN maintenance_intake_json jsonb;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'chat_messages' AND column_name = 'image_url'
  ) THEN
    ALTER TABLE chat_messages ADD COLUMN image_url varchar;
  END IF;
END $$;
