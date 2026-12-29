-- AI-written notes are marked until the inspector has edited or confirmed them.
ALTER TABLE inspection_entries ADD COLUMN IF NOT EXISTS ai_note_status varchar(16);
-- AI text handed to the app for one point, until it is saved into that point's note.
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS ai_pending_notes text[];
