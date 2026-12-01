-- Undo db/reopen_archived_dates_2026_11_30.sql. Fails if a date has two live rows (a reopened date): clear
-- superseded_at on nothing first; mark the newer row instead, or leave the up migration in place.
BEGIN;
DROP INDEX IF EXISTS explainers.idx_explainers_idea_cycles_day;
CREATE UNIQUE INDEX idx_explainers_idea_cycles_day ON explainers.idea_cycles (ny_date) WHERE status IN ('running', 'ok');
ALTER TABLE explainers.idea_cycles DROP COLUMN IF EXISTS superseded_at;
DROP INDEX IF EXISTS reel_ai_drama.ux_rad_nights_day;
CREATE UNIQUE INDEX ux_rad_nights_day ON reel_ai_drama.nights (ny_date) WHERE status IN ('running', 'ok');
ALTER TABLE reel_ai_drama.nights DROP COLUMN IF EXISTS superseded_at;
COMMIT;
