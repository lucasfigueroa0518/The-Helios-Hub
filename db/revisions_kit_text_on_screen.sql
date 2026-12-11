-- Revisions that do anything: the text on screen kit's columns (lib/revisions/kits/text-on-screen).
-- Additive and idempotent. Applied with Tommy's OK; until then the kit loads reels but cannot save.
-- Contract: planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md §8 (G7) and §4.

-- G7: the cover Instagram shows. A frame of the clip (thumb_offset, ms) and/or an image link (cover_url).
-- The publisher sends them (Core's one-line change); null = Instagram picks.
ALTER TABLE reels.video_jobs ADD COLUMN IF NOT EXISTS cover_at_ms integer;
ALTER TABLE reels.video_jobs ADD COLUMN IF NOT EXISTS cover_url text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'video_jobs_cover_at_ms_range') THEN
    ALTER TABLE reels.video_jobs ADD CONSTRAINT video_jobs_cover_at_ms_range CHECK (cover_at_ms IS NULL OR cover_at_ms BETWEEN 0 AND 60000);
  END IF;
END $$;

-- This reel's Instagram volumes {audioVolume, videoVolume} (0–100). Null = the house mix setting
-- (reels.settings 'mix'). The publisher reads it before the house mix (Core's change).
ALTER TABLE reels.video_jobs ADD COLUMN IF NOT EXISTS mix jsonb;

-- The kit's own state: the opening sound choice, a custom text plate (G6), and the draft (changes made
-- in a revision message that the next render commits, with the media already made for them).
ALTER TABLE reels.video_jobs ADD COLUMN IF NOT EXISTS revision_state jsonb;
