-- Off-hub Instagram posts + Meta ad spend (planning/Social Hub/off-hub-ig-plan.md).
-- NOT applied by the build. Apply once, by hand, after review:
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/social_hub_off_hub_ad_spend.sql
-- Idempotent. Code shipped before this file runs reads empty (lib/social-hub/queries/off-hub.ts).
--
-- 1. content_items may hold 'off_hub' items (native_ref = IG media id). Every CHECK
--    carries the FULL final list (D45): the live list as of 2026-12-13 plus off_hub.
-- 2. publish_attempts: one synthetic row per off-hub post (trigger 'off_hub_sync',
--    status 'published'). Every hub reader filters by its own vertical, so these never
--    enter per-type rankings, pools or scoring.
-- 3. ad_spend_daily + ad_creatives: Meta Marketing API spend per ad per NY day, matched
--    to a post by the creative's IG media id, then permalink; media_id null = unmatched.

BEGIN;

ALTER TABLE social_hub.content_items DROP CONSTRAINT IF EXISTS content_items_vertical_check;
ALTER TABLE social_hub.content_items ADD CONSTRAINT content_items_vertical_check CHECK (vertical IN (
  'carousels', 'explainers', 'reels', 'stories', 'last_few_days', 'ai_events', 'field_notes', 'reel_ai_drama',
  'ai_trivia', 'real_or_ai', 'wild_card', 'off_hub'
)) NOT VALID;

ALTER TABLE social_hub.publish_attempts DROP CONSTRAINT IF EXISTS publish_attempts_trigger_check;
ALTER TABLE social_hub.publish_attempts ADD CONSTRAINT publish_attempts_trigger_check CHECK (
    (vertical IN ('carousels', 'explainers', 'last_few_days', 'ai_events', 'reel_ai_drama', 'field_notes', 'wild_card') AND trigger IN ('approve', 'auto', 'force'))
    OR (vertical = 'reels' AND trigger IN ('approve', 'auto', 'mix_test', 'force'))
    OR (vertical IN ('stories', 'ai_trivia', 'real_or_ai') AND trigger IN ('approve', 'auto'))
    OR (vertical = 'off_hub' AND trigger = 'off_hub_sync')
) NOT VALID;

-- One synthetic row per IG media (guards a double insert). Scoped to off-hub rows so a hub
-- publisher writing the same media id can never fail on it; the sync retires its own row
-- when a hub attempt or story frame later claims the id.
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_hub_publish_off_hub_media
    ON social_hub.publish_attempts (media_id) WHERE trigger = 'off_hub_sync';
CREATE INDEX IF NOT EXISTS idx_social_hub_publish_media
    ON social_hub.publish_attempts (media_id) WHERE media_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS social_hub.ad_creatives (
    ad_id                text PRIMARY KEY,
    media_id             text,
    permalink            text,
    object_story_id      text,
    captured_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS social_hub.ad_spend_daily (
    ny_date        date NOT NULL,
    ad_id          text NOT NULL,
    -- The post the ad promotes (IG media id); null = unmatched (a dark ad, or a post we can't see).
    media_id       text,
    campaign_id    text,
    currency       text NOT NULL DEFAULT 'USD',
    spend_micros   bigint NOT NULL DEFAULT 0,
    impressions    integer,
    reach          integer,
    clicks         integer,
    raw            jsonb NOT NULL DEFAULT '{}'::jsonb,
    captured_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (ny_date, ad_id)
);
CREATE INDEX IF NOT EXISTS idx_social_hub_ad_spend_media ON social_hub.ad_spend_daily (media_id) WHERE media_id IS NOT NULL;

COMMIT;
