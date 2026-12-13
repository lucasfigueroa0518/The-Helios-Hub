-- Revisions that do anything: Slides B kits (AI Events, Field Notes).
-- G2: a hand-edited caption is locked, and a caption rebuild keeps it. Additive and idempotent; apply only with Tommy's OK.
ALTER TABLE ai_events.posts   ADD COLUMN IF NOT EXISTS caption_locked boolean NOT NULL DEFAULT false;
ALTER TABLE field_notes.posts ADD COLUMN IF NOT EXISTS caption_locked boolean NOT NULL DEFAULT false;
