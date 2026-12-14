-- db/revisions_schema.sql — Targeted Revisions: the queue and the log are one table (idempotent).
-- Schema `revisions` inside the existing Helios Supabase Postgres. Additive:
-- depends on social_hub.content_items (db/social_hub_schema.sql), alters nothing.
-- Tests run this file on PGlite.
--
-- Apply (a human decision: DIRECT_DATABASE_URL, the direct connection to the shared production DB):
--   node scripts/apply_revisions_schema.js
\set ON_ERROR_STOP on

CREATE SCHEMA IF NOT EXISTS revisions;

CREATE TABLE IF NOT EXISTS revisions.requests (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vertical        text NOT NULL
                      CHECK (vertical IN ('carousels', 'explainers', 'reels', 'stories', 'last_few_days', 'ai_events', 'field_notes', 'ai_trivia', 'real_or_ai')),
    item_id         uuid NOT NULL REFERENCES social_hub.content_items (id),
    -- Which parts of the item the instruction points at: [{ kind, key }].
    refs            jsonb NOT NULL DEFAULT '{}'::jsonb,
    requested_by    text,
    instruction     text NOT NULL,
    -- An ask-back reply points at the request that asked.
    parent_id       uuid REFERENCES revisions.requests (id),
    status          text NOT NULL DEFAULT 'requested'
                      CHECK (status IN ('requested', 'asking', 'running', 'applied', 'blocked',
                                        'failed', 'paused_at_cap', 'paused_at_ceiling', 'undone')),
    question        text,
    interpretation  jsonb,
    stage_tag       text,
    fix_kind        text,
    part            jsonb,
    cap_usd         numeric(12, 6),
    ceiling_usd     numeric(12, 6),
    override_usd    numeric(12, 6),
    spend_usd       numeric(12, 6) NOT NULL DEFAULT 0,
    before          jsonb,
    after           jsonb,
    note            text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    started_at      timestamptz,
    finished_at     timestamptz,
    undone_at       timestamptz,
    undone_by       text
);

CREATE INDEX IF NOT EXISTS idx_revisions_requests_item
    ON revisions.requests (item_id, created_at);
CREATE INDEX IF NOT EXISTS idx_revisions_requests_queue
    ON revisions.requests (created_at) WHERE status = 'requested';

-- AI Drama Reels (reel_ai_drama), planning/AI Mini Docs/HUB-WIRING-CONTRACT.md
ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_vertical_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_vertical_check
    CHECK (vertical IN ('carousels', 'explainers', 'reels', 'stories', 'last_few_days', 'ai_events', 'reel_ai_drama', 'ai_trivia', 'real_or_ai'));

-- One-box revisions (2026-12-05): one box message can make many changes, and every change is logged
-- with what kind of error it fixed, so recurring errors can be counted over time. Rows are never deleted.
--   kind 'message': exactly what a person typed into the box (a reply to a question too, via parent_id).
--   kind 'change':  one change the editor planned from a message (message_id), run by the engine as before.
--   kind 'gap':     something the agent could not do (details in plan), so recurring gaps can be counted.
--   kind NULL:      a request from before one-box revisions (one row was both the message and the change).
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS message_id uuid REFERENCES revisions.requests (id);
-- The editor's full output for a message (changes, skipped items, labels), kept raw.
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS plan jsonb;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS error_category text;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS error_detail text;

ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_kind_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_kind_check
    CHECK (kind IS NULL OR kind IN ('message', 'change', 'gap'));
ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_error_category_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_error_category_check
    CHECK (error_category IS NULL OR error_category IN ('photo_wrong', 'photo_missing', 'factual_error', 'typo',
                                                         'wording_style', 'too_long', 'layout', 'color', 'motion', 'other'));
ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_status_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_status_check
    CHECK (status IN ('requested', 'asking', 'running', 'planned', 'applied', 'blocked',
                      'failed', 'paused_at_cap', 'paused_at_ceiling', 'undone', 'waiting_ok'));

CREATE INDEX IF NOT EXISTS idx_revisions_requests_message
    ON revisions.requests (message_id) WHERE message_id IS NOT NULL;

-- Which errors keep coming back: changes per week, content type, pipeline stage and error category.
-- An undone change still counts (the error was real); `undone` says how many were taken back.
CREATE OR REPLACE VIEW revisions.error_trends AS
SELECT date_trunc('week', created_at) AS week,
       vertical,
       stage_tag,
       COALESCE(error_category, 'unlabeled') AS error_category,
       count(*)                                     AS changes,
       count(*) FILTER (WHERE status = 'applied')   AS applied,
       count(*) FILTER (WHERE status = 'undone')    AS undone,
       count(*) FILTER (WHERE status IN ('failed', 'blocked')) AS not_made
  FROM revisions.requests
 WHERE kind = 'change' OR (kind IS NULL AND part IS NOT NULL)
 GROUP BY 1, 2, 3, 4;

-- Revisions that do anything (2026-12-10, planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md §7).
-- A box message on a type with a kit is one tool-using agent run. The message row carries the snapshot taken
-- before its first change (Undo restores it), the files after its last render, the cost OK, the person's
-- attachments and the house rules it set aside. Additive; rows are never deleted.
ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_vertical_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_vertical_check
    CHECK (vertical IN ('carousels', 'explainers', 'reels', 'stories', 'last_few_days', 'ai_events',
                        'field_notes', 'reel_ai_drama', 'ai_trivia', 'real_or_ai', 'wild_card'));
ALTER TABLE revisions.requests DROP CONSTRAINT IF EXISTS requests_status_check;
ALTER TABLE revisions.requests ADD CONSTRAINT requests_status_check
    CHECK (status IN ('requested', 'asking', 'running', 'planned', 'applied', 'blocked',
                      'failed', 'paused_at_cap', 'paused_at_ceiling', 'waiting_ok', 'undone'));
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS snapshot jsonb;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS after_files jsonb;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS estimate_usd numeric(12, 6);
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS ok_usd numeric(12, 6);
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS ok_by text;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE revisions.requests ADD COLUMN IF NOT EXISTS set_aside jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Every tool call an agent run made, in order: the review screen's "what it did" list and debugging.
CREATE TABLE IF NOT EXISTS revisions.tool_calls (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id  uuid NOT NULL REFERENCES revisions.requests (id),
    seq         int NOT NULL,
    tool        text NOT NULL,
    args        jsonb NOT NULL DEFAULT '{}'::jsonb,
    ok          boolean NOT NULL,
    summary     text,
    spend_usd   numeric(12, 6) NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (message_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_revisions_tool_calls_message
    ON revisions.tool_calls (message_id, seq);
