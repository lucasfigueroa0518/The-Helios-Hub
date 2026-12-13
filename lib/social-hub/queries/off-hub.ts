import type { HubQuery } from '@/lib/social-hub/db';

/**
 * Off-hub Instagram posts and Meta ad spend, for the calendar, cost and performance (SELECT only;
 * planning/Social Hub/off-hub-ig-plan.md). Written by the social worker (lib/instagram/off-hub-sync.ts,
 * lib/instagram/ad-spend.ts). Safe before db/social_hub_off_hub_ad_spend.sql is applied: no off-hub rows
 * exist yet and the ad tables are checked first, so every read is empty, never an error.
 */

export type OffHubPost = {
  /** The synthetic publish attempt's id. */
  id: string;
  mediaId: string;
  format: 'feed' | 'reel' | 'story';
  postedAt: string;
  nyDate: string;
  permalink: string | null;
  caption: string | null;
  thumb: string | null;
  reach: number | null;
  views: number | null;
  interactions: number | null;
};

export type AdDayRow = {
  nyDate: string;
  adId: string;
  /** The post it promotes; null = unmatched. */
  mediaId: string | null;
  /** That post's permalink (hub or off-hub), when we have one. */
  permalink: string | null;
  spendMicros: number;
  reach: number;
  impressions: number;
  engagements: number;
};

export type OffHubRead = {
  posts: OffHubPost[];
  ads: AdDayRow[];
  /** Ad spend is set up: the table exists and has rows, or the account id is configured here. */
  adConnected: boolean;
};

export const EMPTY_OFF_HUB: OffHubRead = { posts: [], ads: [], adConnected: false };

/** How far back the hub keeps these in memory (the dataset is cached; ranges past this read empty). */
const DAYS = 180;

export const OFF_HUB_SQL = {
  posts: `
SELECT a.id::text AS id, a.media_id, ci.format, a.finished_at AS posted_at,
       (a.finished_at AT TIME ZONE 'America/New_York')::date::text AS ny_date,
       a.permalink, a.caption, COALESCE(a.payload->>'thumbnail_url', a.payload->>'media_url') AS thumb,
       mi.reach, mi.views, mi.total_interactions
  FROM social_hub.publish_attempts a
  JOIN social_hub.content_items ci ON ci.id = a.content_item_id
  LEFT JOIN LATERAL (
    SELECT reach, views, total_interactions FROM social_hub.media_insights m
     WHERE m.media_id = a.media_id ORDER BY m.ny_date DESC LIMIT 1
  ) mi ON true
 WHERE a.trigger = 'off_hub_sync' AND a.status = 'published' AND ci.deleted_at IS NULL
   AND a.finished_at > now() - interval '${DAYS} days'
 ORDER BY a.finished_at DESC`,
  adsExist: `SELECT to_regclass('social_hub.ad_spend_daily') IS NOT NULL AS ok`,
  ads: `
SELECT d.ny_date::text AS ny_date, d.ad_id, d.media_id, p.permalink, d.spend_micros::float8 AS spend_micros,
       COALESCE(d.reach, 0) AS reach, COALESCE(d.impressions, 0) AS impressions,
       COALESCE(NULLIF(d.raw->>'inline_post_engagement', '')::int, 0) AS engagements
  FROM social_hub.ad_spend_daily d
  LEFT JOIN LATERAL (
    SELECT permalink FROM social_hub.publish_attempts x WHERE x.media_id = d.media_id AND x.permalink IS NOT NULL LIMIT 1
  ) p ON d.media_id IS NOT NULL
 WHERE d.ny_date > (now() AT TIME ZONE 'America/New_York')::date - ${DAYS}
 ORDER BY d.ny_date`,
};

const num = (v: unknown): number | null => (v == null ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export async function readOffHub(q: HubQuery, env: Record<string, string | undefined> = process.env): Promise<OffHubRead> {
  const [posts, adsOk] = await Promise.all([
    q<Record<string, unknown>>(OFF_HUB_SQL.posts).then((r) => r.rows).catch(() => []),
    q<{ ok: boolean }>(OFF_HUB_SQL.adsExist).then((r) => Boolean(r.rows[0]?.ok)).catch(() => false),
  ]);
  const ads = adsOk ? await q<Record<string, unknown>>(OFF_HUB_SQL.ads).then((r) => r.rows).catch(() => []) : [];
  return {
    posts: posts.map((r) => ({
      id: String(r.id),
      mediaId: String(r.media_id),
      format: (r.format === 'story' || r.format === 'reel' ? r.format : 'feed') as OffHubPost['format'],
      postedAt: new Date(r.posted_at as string).toISOString(),
      nyDate: String(r.ny_date),
      permalink: (r.permalink as string | null) ?? null,
      caption: (r.caption as string | null) || null,
      thumb: (r.thumb as string | null) ?? null,
      reach: num(r.reach),
      views: num(r.views),
      interactions: num(r.total_interactions),
    })),
    ads: ads.map((r) => ({
      nyDate: String(r.ny_date),
      adId: String(r.ad_id),
      mediaId: (r.media_id as string | null) ?? null,
      permalink: (r.permalink as string | null) ?? null,
      spendMicros: num(r.spend_micros) ?? 0,
      reach: num(r.reach) ?? 0,
      impressions: num(r.impressions) ?? 0,
      engagements: num(r.engagements) ?? 0,
    })),
    adConnected: adsOk && (ads.length > 0 || Boolean(env.META_AD_ACCOUNT_ID)),
  };
}
