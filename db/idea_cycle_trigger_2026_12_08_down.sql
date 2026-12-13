-- Undo db/idea_cycle_trigger_2026_12_08.sql. Deploy worker code that no longer writes trigger first.
BEGIN;
ALTER TABLE explainers.idea_cycles DROP CONSTRAINT IF EXISTS idea_cycles_trigger_check;
ALTER TABLE explainers.idea_cycles DROP COLUMN IF EXISTS trigger;
COMMIT;
