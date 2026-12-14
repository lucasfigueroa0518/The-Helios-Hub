-- Agentic revision loop: a message can end with a 'gap' row (what the agent could not do, details in plan).
-- Idempotent; apply only with Tommy's OK.
ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_kind_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_kind_check
    CHECK (kind IS NULL OR kind IN ('message', 'change', 'gap'));
