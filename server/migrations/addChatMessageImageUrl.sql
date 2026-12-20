-- Contabo: run as creativecloud against inspect360_dev / inspect360
-- App still connects as inspect360. Existing table grants stay in place.

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS image_url varchar;
