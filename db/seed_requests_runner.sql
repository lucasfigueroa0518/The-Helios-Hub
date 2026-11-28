-- One-box seeding: the request table (if missing) and the v2 runner columns. Idempotent and additive; same DDL as db/social_hub_schema.sql.
CREATE TABLE IF NOT EXISTS social_hub.seed_requests (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical     text NOT NULL,
    series       text,
    blurb        text NOT NULL,
    link         text,
    status       text NOT NULL DEFAULT 'working' CHECK (status IN ('working','failed','done')),
    stage        text NOT NULL DEFAULT 'queued',
    message      text,
    idea_id      text,
    cost_usd     numeric(8,4) NOT NULL DEFAULT 0,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    dismissed_at timestamptz
);
CREATE INDEX IF NOT EXISTS seed_requests_vertical_status ON social_hub.seed_requests (vertical, status);
ALTER TABLE social_hub.seed_requests ADD COLUMN IF NOT EXISTS runner text NOT NULL DEFAULT 'vercel';
ALTER TABLE social_hub.seed_requests ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
