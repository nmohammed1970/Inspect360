-- The type of repair the tenant or manager chose, used to send the job to the right team.
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS category varchar;
