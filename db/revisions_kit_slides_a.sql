-- Revisions that do anything: Slides A (Carousels + Last Few Days kits). Additive and idempotent.
-- G2: a person's Instagram caption edit on a Last Few Days post locks the caption, so code rebuilds keep it.
-- Apply only with Tommy's OK.
ALTER TABLE lfd.posts ADD COLUMN IF NOT EXISTS caption_locked boolean NOT NULL DEFAULT false;
