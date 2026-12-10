-- Reopen a date whose made post was archived (lib/social-hub/reopen.ts, Lucas 2026-11-30).
-- Additive: a nullable column on each night-run table, and the one-live-run-per-date index now ignores superseded
-- rows. Apply before deploying the worker code that writes superseded_at (the code reopens nothing until it exists).
-- Down: db/reopen_archived_dates_2026_11_30_down.sql.
BEGIN;
ALTER TABLE explainers.idea_cycles ADD COLUMN IF NOT EXISTS superseded_at timestamptz;
DROP INDEX IF EXISTS explainers.idx_explainers_idea_cycles_day;
CREATE UNIQUE INDEX idx_explainers_idea_cycles_day
    ON explainers.idea_cycles (ny_date) WHERE status IN ('running', 'ok') AND superseded_at IS NULL;

ALTER TABLE reel_ai_drama.nights ADD COLUMN IF NOT EXISTS superseded_at timestamptz;
DROP INDEX IF EXISTS reel_ai_drama.ux_rad_nights_day;
CREATE UNIQUE INDEX ux_rad_nights_day
    ON reel_ai_drama.nights (ny_date) WHERE status IN ('running', 'ok') AND superseded_at IS NULL;
COMMIT;
