-- db/wild_card_schema.sql — Wild Card (idempotent).
-- Schema `wild_card` on the main connection (planning/Wild Card/hub-contract.md §Tables, §Settings).
-- Replaces the laptop store (.wild-card/pools.json + card-archive.jsonl, ideator.md decision 17).
-- Production applies it only through `npm run db:wild-card` (Lucas runs it); web requests and the
-- worker never run DDL. No dollar-quoted bodies: the loader ends a statement at a line ending in a semicolon.
\set ON_ERROR_STOP on

CREATE SCHEMA IF NOT EXISTS wild_card;

-- ── Settings (one row per key; seeded off like every type) ────────────────────
CREATE TABLE IF NOT EXISTS wild_card.settings (
    key         text PRIMARY KEY,
    value       jsonb NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ── The Trend node's store (lib/wild-card/db/store.ts) ───────────────────────
-- The TrendStore fields other than cardPool and briefLog. One row, id = 1.
CREATE TABLE IF NOT EXISTS wild_card.trend_state (
    id          integer PRIMARY KEY CHECK (id = 1),
    pools       jsonb NOT NULL DEFAULT '{}'::jsonb,
    seen        jsonb NOT NULL DEFAULT '{}'::jsonb,
    followers   jsonb NOT NULL DEFAULT '{}'::jsonb,
    waiting     jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- The ideator's cards: in the pool (in_pool, pool_pos = place in cardPool) or left (the newest
-- ArchivedCard for the post: left_at, leave_reason). Replaces cardPool + card-archive.jsonl.
CREATE TABLE IF NOT EXISTS wild_card.cards (
    post_id       text PRIMARY KEY,
    card          jsonb NOT NULL,
    in_pool       boolean NOT NULL DEFAULT true,
    pool_pos      integer,
    left_at       timestamptz,
    leave_reason  text CHECK (leave_reason IS NULL OR leave_reason IN ('beaten', 'moment-passed', 'gated', 'used', 'thumbs-down')),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_cards_pool ON wild_card.cards (pool_pos) WHERE in_pool;
CREATE INDEX IF NOT EXISTS ix_wc_cards_left ON wild_card.cards (left_at) WHERE NOT in_pool;

-- Wild Card's own recent briefs (BriefLogEntry), for the critic's overlap list. pos = place in the list.
CREATE TABLE IF NOT EXISTS wild_card.brief_log (
    id            text PRIMARY KEY,
    night         date NOT NULL,
    title         text NOT NULL DEFAULT '',
    card_post_id  text,
    pos           integer NOT NULL DEFAULT 0
);

-- ── Ideas: the ranked idea pool (decisions 2, 15) ────────────────────────────
CREATE TABLE IF NOT EXISTS wild_card.ideas (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    idea          jsonb NOT NULL,
    night         date NOT NULL,
    seed_id       uuid,
    rank          integer,
    rank_why      text NOT NULL DEFAULT '',
    state         text NOT NULL DEFAULT 'pooled'
                    CHECK (state IN ('pooled', 'make_requested', 'making', 'made', 'cut', 'expired', 'failed')),
    moment_until  date,
    post_id       uuid,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_ideas_state_rank ON wild_card.ideas (state, rank);
CREATE INDEX IF NOT EXISTS ix_wc_ideas_seed ON wild_card.ideas (seed_id) WHERE seed_id IS NOT NULL;

-- ── Seeds from the one box (decisions 9, 11, 12) ─────────────────────────────
CREATE TABLE IF NOT EXISTS wild_card.seeds (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    topic        text NOT NULL,
    link         text,
    format       text CHECK (format IS NULL OR format IN ('photo', 'carousel')),
    notes        text,
    image_paths  text[] NOT NULL DEFAULT '{}',
    state        text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'failed')),
    idea_id      uuid,
    post_id      uuid,
    cost_usd     numeric NOT NULL DEFAULT 0,
    error        text,
    created_by   text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_seeds_queue ON wild_card.seeds (created_at) WHERE state = 'queued';

-- ── Made posts: the stock (decisions 1, 3, 5, 19) ────────────────────────────
-- post = the engine's Post JSON, unchanged; frames = [{path, width, height}] bucket paths (JPEG).
CREATE TABLE IF NOT EXISTS wild_card.posts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    idea_id          uuid,
    seed_id          uuid,
    source           text NOT NULL CHECK (source IN ('night', 'seed', 'make_now', 'backlog')),
    format           text NOT NULL CHECK (format IN ('photo', 'carousel')),
    brief            jsonb,
    post             jsonb,
    caption          text NOT NULL DEFAULT '',
    frames           jsonb NOT NULL DEFAULT '[]'::jsonb,
    good_until       date,
    review_state     text NOT NULL DEFAULT 'waiting' CHECK (review_state IN ('waiting', 'approved', 'archived')),
    archive_reason   text,
    approved_at      timestamptz,
    archived_at      timestamptz,
    posted_at        timestamptz,
    content_item_id  uuid,
    cost_usd         numeric NOT NULL DEFAULT 0,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_posts_stock ON wild_card.posts (review_state, created_at DESC) WHERE posted_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_wc_posts_idea ON wild_card.posts (idea_id) WHERE idea_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_wc_posts_item ON wild_card.posts (content_item_id) WHERE content_item_id IS NOT NULL;

-- Every approve, archive, unarchive and revise (decision 8). Rows are never deleted.
CREATE TABLE IF NOT EXISTS wild_card.review_log (
    id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id  uuid NOT NULL REFERENCES wild_card.posts (id) ON DELETE CASCADE,
    action   text NOT NULL CHECK (action IN ('approve', 'archive', 'unarchive', 'revise')),
    reason   text,
    "by"     text,
    at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_review_log_post ON wild_card.review_log (post_id, at);

-- ── Runs and spend ───────────────────────────────────────────────────────────
-- ref = the seed, idea or post the run is about; null for a night.
CREATE TABLE IF NOT EXISTS wild_card.runs (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind         text NOT NULL CHECK (kind IN ('night', 'seed', 'make_now', 'revise')),
    ref          uuid,
    state        text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'failed', 'skipped')),
    stop_reason  text,
    made         integer NOT NULL DEFAULT 0,
    cost_usd     numeric NOT NULL DEFAULT 0,
    payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
    started_at   timestamptz,
    finished_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_runs_queue ON wild_card.runs (created_at) WHERE state = 'queued';
CREATE INDEX IF NOT EXISTS ix_wc_runs_kind ON wild_card.runs (kind, created_at DESC);
-- One night per New York date, even across restarts or two workers (the worker's insert also checks).
CREATE UNIQUE INDEX IF NOT EXISTS ux_wc_runs_night_date ON wild_card.runs ((payload->>'nyDate')) WHERE kind = 'night';

CREATE TABLE IF NOT EXISTS wild_card.cost_events (
    id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id  uuid REFERENCES wild_card.runs (id) ON DELETE SET NULL,
    vendor  text NOT NULL CHECK (vendor IN ('anthropic', 'scrapecreators', 'meta', 'jev', 'other')),
    stage   text NOT NULL,
    usd     numeric NOT NULL DEFAULT 0,
    at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wc_cost_run ON wild_card.cost_events (run_id);
CREATE INDEX IF NOT EXISTS ix_wc_cost_at ON wild_card.cost_events (at DESC);

-- ── Launch defaults, written once (lib/wild-card/db/types.ts SETTING_DEFAULTS says the same) ──
-- Off: no night runs (auto_run) and nothing publishes (publishing_live) until Lucas turns them on.
INSERT INTO wild_card.settings (key, value) VALUES
    ('auto_run',          'false'::jsonb),
    ('require_approval',  'true'::jsonb),
    ('publishing_live',   'false'::jsonb),
    ('night_hour_ny',     '1'::jsonb),
    ('stock_target',      '10'::jsonb),
    ('max_per_night',     '3'::jsonb),
    ('night_cap_usd',     '7'::jsonb),
    ('seed_cap_usd',      '5'::jsonb),
    ('idea_pool_size',    '20'::jsonb),
    ('cover_days',        '7'::jsonb)
ON CONFLICT (key) DO NOTHING;
