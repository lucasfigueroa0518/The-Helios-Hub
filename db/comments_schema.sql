-- Comment bot (2026-12-10): replies to comments on our own posts. Additive and idempotent.
-- Apply before deploying the social worker. Ships with `enabled` off: Lucas turns it on from Health.
-- One row per comment, keyed by (platform, external_id) so nothing is drafted or sent twice.
-- `platform` is 'instagram' only today; other accounts add rows with their own platform value.

CREATE SCHEMA IF NOT EXISTS comments;

CREATE TABLE IF NOT EXISTS comments.comments (
    id                 bigserial PRIMARY KEY,
    platform           text NOT NULL DEFAULT 'instagram',
    external_id        text NOT NULL,                 -- the platform's comment id
    media_id           text NOT NULL,                 -- the platform's post id
    permalink          text,                          -- links the comment to the hub post
    post_caption       text,
    post_at            timestamptz,
    author             text,
    body               text NOT NULL,
    commented_at       timestamptz,
    -- The lab's router decision.
    route              text,
    energy             text,
    depth              text,
    reason             text,
    draft              text,
    flags              text[] NOT NULL DEFAULT '{}',
    -- new: fetched, not drafted yet (also where comments wait while the day's cap is spent)
    -- waiting: a draft needs a tap; silent: the router suggests no reply (needs no tap)
    -- queued: approved or auto, sends at send_after; sent; skipped; failed
    state              text NOT NULL DEFAULT 'new'
                       CHECK (state IN ('new', 'waiting', 'silent', 'queued', 'sent', 'skipped', 'failed')),
    auto               boolean NOT NULL DEFAULT false,
    send_after         timestamptz,
    approved_by        text,
    approved_at        timestamptz,
    reply_text         text,
    reply_external_id  text,
    sent_at            timestamptz,
    error              text,
    attempts           integer NOT NULL DEFAULT 0,
    usd                numeric(12, 6) NOT NULL DEFAULT 0,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (platform, external_id)
);

CREATE INDEX IF NOT EXISTS comments_state_idx ON comments.comments (state, created_at);
CREATE INDEX IF NOT EXISTS comments_permalink_idx ON comments.comments (permalink);
CREATE INDEX IF NOT EXISTS comments_sent_idx ON comments.comments (platform, sent_at DESC) WHERE sent_at IS NOT NULL;

-- Every model call the bot pays for. The daily cap reads this (America/New_York day).
CREATE TABLE IF NOT EXISTS comments.cost_events (
    id          bigserial PRIMARY KEY,
    comment_id  bigint REFERENCES comments.comments (id) ON DELETE SET NULL,
    component   text NOT NULL,
    usd         numeric(12, 6) NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comments_cost_events_created_idx ON comments.cost_events (created_at);

-- One row per platform: the switches on the Health page.
CREATE TABLE IF NOT EXISTS comments.settings (
    platform        text PRIMARY KEY,
    enabled         boolean NOT NULL DEFAULT false,
    auto_send       boolean NOT NULL DEFAULT true,     -- laughs and thank-yous send on their own
    daily_cap_usd   numeric(8, 2) NOT NULL DEFAULT 2.00,
    last_poll_at    timestamptz,
    last_error      text,
    updated_at      timestamptz NOT NULL DEFAULT now()
);

INSERT INTO comments.settings (platform) VALUES ('instagram') ON CONFLICT (platform) DO NOTHING;
