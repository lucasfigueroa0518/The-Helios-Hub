-- Who started an Explainers idea cycle (Health tab audit 2026-12-08, root cause D): 'auto' the nightly run,
-- 'click' a person's "Run the idea cycle now". Additive: existing rows read 'auto'. Apply before deploying the
-- worker code that writes it. Down: db/idea_cycle_trigger_2026_12_08_down.sql.
BEGIN;
ALTER TABLE explainers.idea_cycles ADD COLUMN IF NOT EXISTS trigger text NOT NULL DEFAULT 'auto';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'idea_cycles_trigger_check') THEN
    ALTER TABLE explainers.idea_cycles ADD CONSTRAINT idea_cycles_trigger_check CHECK (trigger IN ('auto', 'click'));
  END IF;
END $$;
COMMIT;
