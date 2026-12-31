-- Rollback IVY email digest settings.
BEGIN;

DROP TABLE IF EXISTS ivy_email_settings;

COMMIT;
