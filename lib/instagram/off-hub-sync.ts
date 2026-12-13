import { calendarDateKey } from './clock';
import type { GraphCall } from './graph';
import type { HubQueryFn } from './account-sweep';

/**
 * Off-hub Instagram posts (planning/Social Hub/off-hub-ig-plan.md, decisions A, B, E).
 *
 * Every few hours the social worker lists our account's recent feed media and live stories. A media id no hub
 * publish attempt or story frame knows is a post made outside the hub: it gets an `off_hub` content item and one
 * synthetic published attempt (trigger `off_hub_sync`), so the calendar and performance see it. It costs $0 (no
 * cost rows) and stays out of every per-type ranking and pool (readers filter by their own vertical).
 *
 * The same pass fills permalinks the hub's own attempts are missing (stories never stored one), retires a synthetic
 * row once a hub attempt or story frame claims its media id, and reads off-hub insights into media_insights.
 * Graph reads only; no model calls. Stories live 24 h, so the worker runs this every OFF_HUB_SYNC_EVERY_MS.
 */

export const OFF_HUB_VERTICAL = 'off_hub';
export const OFF_HUB_TRIGGER = 'off_hub_sync';
/** Run cadence on the worker: often enough that a 24 h story is always seen. */
export const OFF_HUB_SYNC_EVERY_MS = 4 * 60 * 60 * 1000;
/** Feed media re-read back this far each run (the plan's 3-day overlap). */
export const OFF_HUB_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
/** A media younger than this is left for the next run, so a hub publish still writing its id is never mistaken for off-hub. */
export const OFF_HUB_GRACE_MS = 2 * 60 * 60 * 1000;
/** Off-hub insights are re-read while the post is this young. */
export const OFF_HUB_INSIGHTS_DAYS = 14;

export const OFF_HUB_MEDIA_FIELDS = 'id,permalink,timestamp,caption,media_type,media_product_type,thumbnail_url,media_url';

export type IgListed = {
  id: string;
  permalink: string | null;
  timestamp: string;
  caption: string | null;
  mediaType: string | null;
  productType: string | null;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  surface: 'feed' | 'story';
};

export type OffHubFormat = 'feed' | 'reel' | 'story';

export function formatOf(m: Pick<IgListed, 'productType' | 'mediaType' | 'surface'>): OffHubFormat {
  if (m.surface === 'story' || m.productType === 'STORY') return 'story';
  if (m.productType === 'REELS' || m.mediaType === 'VIDEO') return 'reel';
  return 'feed';
}

/**
 * Pure: which listed media are off-hub (unknown, and older than the grace window), and which hub posts we can
 * give a permalink to. `known`: media ids any hub attempt or story frame holds.
 */
export function classifyMedia(
  media: readonly IgListed[],
  known: ReadonlySet<string>,
  now: Date,
  graceMs = OFF_HUB_GRACE_MS,
): { offHub: IgListed[]; hubPermalinks: Array<{ mediaId: string; permalink: string }> } {
  const offHub: IgListed[] = [];
  const hubPermalinks: Array<{ mediaId: string; permalink: string }> = [];
  const seen = new Set<string>();
  for (const m of media) {
    if (!m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    if (known.has(m.id)) {
      if (m.permalink) hubPermalinks.push({ mediaId: m.id, permalink: m.permalink });
      continue;
    }
    const at = Date.parse(m.timestamp);
    if (!Number.isFinite(at) || now.getTime() - at < graceMs) continue;
    offHub.push(m);
  }
  return { offHub, hubPermalinks };
}

type RawMedia = {
  id: string; permalink?: string; timestamp?: string; caption?: string; media_type?: string;
  media_product_type?: string; thumbnail_url?: string; media_url?: string;
};

const toListed = (m: RawMedia, surface: IgListed['surface']): IgListed => ({
  id: m.id,
  permalink: m.permalink ?? null,
  timestamp: m.timestamp ?? '',
  caption: m.caption ?? null,
  mediaType: m.media_type ?? null,
  productType: m.media_product_type ?? null,
  thumbnailUrl: m.thumbnail_url ?? null,
  mediaUrl: m.media_url ?? null,
  surface,
});

/** Feed media back to `since` (newest first, at most `maxPages` pages of 50) plus the live stories. */
export async function listRecentMedia(call: GraphCall, igUserId: string, since: Date, maxPages = 5): Promise<IgListed[]> {
  const out: IgListed[] = [];
  let next: string | null = `/${igUserId}/media`;
  for (let page = 0; next && page < maxPages; page += 1) {
    const body: { data?: RawMedia[]; paging?: { next?: string } } = await call('GET', next, next.startsWith('http') ? {} : { fields: OFF_HUB_MEDIA_FIELDS, limit: '50' });
    let past = false;
    for (const m of body.data ?? []) {
      const at = Date.parse(m.timestamp ?? '');
      if (Number.isFinite(at) && at < since.getTime()) { past = true; continue; }
      out.push(toListed(m, 'feed'));
    }
    next = past ? null : body.paging?.next ?? null;
  }
  const stories: { data?: RawMedia[] } = await call('GET', `/${igUserId}/stories`, { fields: OFF_HUB_MEDIA_FIELDS, limit: '50' });
  for (const m of stories.data ?? []) out.push(toListed(m, 'story'));
  return out;
}

/** The ids among `ids` that a hub attempt (not a synthetic one) or a story frame already holds. */
async function knownIds(query: HubQueryFn, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { rows } = await query(
    `SELECT media_id AS id FROM social_hub.publish_attempts WHERE media_id = ANY($1::text[]) AND trigger <> '${OFF_HUB_TRIGGER}'
     UNION SELECT ig_media_id AS id FROM stories.frames WHERE ig_media_id = ANY($1::text[])`,
    [ids],
  );
  return new Set(rows.map((r) => String(r.id)));
}

const INSIGHT_METRICS = {
  story: 'reach,views,replies,shares,total_interactions',
  other: 'reach,views,likes,comments,saved,shares,total_interactions',
} as const;

type InsightBody = { data?: Array<{ name: string; values?: Array<{ value?: number }>; total_value?: { value?: number } }> };

/** Pure: one media's insights body as metric → number. */
export function parseInsights(body: InsightBody): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of body.data ?? []) {
    const v = d.total_value?.value ?? d.values?.[0]?.value;
    if (typeof v === 'number' && Number.isFinite(v)) out[d.name] = v;
  }
  return out;
}

export type OffHubSyncStats = { listed: number; added: number; permalinks: number; retired: number; insights: number; errors: string[] };

export async function runOffHubSync(deps: { query: HubQueryFn; call: GraphCall; igUserId: string; now?: Date }): Promise<OffHubSyncStats> {
  const { query, call, igUserId } = deps;
  const now = deps.now ?? new Date();
  const errors: string[] = [];
  const media = await listRecentMedia(call, igUserId, new Date(now.getTime() - OFF_HUB_LOOKBACK_MS));
  const known = await knownIds(query, media.map((m) => m.id));
  const { offHub, hubPermalinks } = classifyMedia(media, known, now);

  let added = 0;
  for (const m of offHub) {
    const format = formatOf(m);
    const { rows: item } = await query(
      `INSERT INTO social_hub.content_items (vertical, format, native_ref, idea_ref)
       VALUES ('${OFF_HUB_VERTICAL}', $1, $2, NULL)
       ON CONFLICT (vertical, native_ref) DO UPDATE SET format = EXCLUDED.format
       RETURNING id`,
      [format, m.id],
    );
    const payload = { media_type: m.mediaType, media_product_type: m.productType, thumbnail_url: m.thumbnailUrl, media_url: m.mediaUrl };
    const { rows: inserted } = await query(
      `INSERT INTO social_hub.publish_attempts (content_item_id, vertical, trigger, status, requested_at, started_at, finished_at,
              caption, payload, media_id, permalink)
       VALUES ($1, '${OFF_HUB_VERTICAL}', '${OFF_HUB_TRIGGER}', 'published', $2::timestamptz, $2::timestamptz, $2::timestamptz,
              $3, $4::jsonb, $5, $6)
       ON CONFLICT (media_id) WHERE trigger = '${OFF_HUB_TRIGGER}' DO UPDATE SET
              permalink = COALESCE(EXCLUDED.permalink, social_hub.publish_attempts.permalink),
              payload = EXCLUDED.payload
       RETURNING (xmax = 0) AS fresh`,
      [item[0]!.id, m.timestamp, m.caption ?? '', JSON.stringify(payload), m.id, m.permalink],
    );
    if (inserted[0]?.fresh) added += 1;
  }

  // Hub posts that never stored a permalink (stories) get the one Instagram lists.
  let permalinks = 0;
  for (const p of hubPermalinks) {
    const { rows } = await query(
      `UPDATE social_hub.publish_attempts SET permalink = $2
        WHERE media_id = $1 AND permalink IS NULL AND trigger <> '${OFF_HUB_TRIGGER}' RETURNING id`,
      [p.mediaId, p.permalink],
    );
    permalinks += rows.length;
  }

  // A synthetic row whose media id a hub attempt or story frame now holds was a hub post after all.
  const claimed = `o.trigger = '${OFF_HUB_TRIGGER}' AND (
      EXISTS (SELECT 1 FROM social_hub.publish_attempts h WHERE h.media_id = o.media_id AND h.trigger <> '${OFF_HUB_TRIGGER}')
      OR EXISTS (SELECT 1 FROM stories.frames f WHERE f.ig_media_id = o.media_id))`;
  await query(
    `UPDATE social_hub.content_items ci SET deleted_at = now(), deleted_by = '${OFF_HUB_TRIGGER}'
      WHERE ci.deleted_at IS NULL AND ci.id IN (SELECT o.content_item_id FROM social_hub.publish_attempts o WHERE ${claimed})`,
  );
  const { rows: retired } = await query(`DELETE FROM social_hub.publish_attempts o WHERE ${claimed} RETURNING o.id`);

  // Off-hub insights: same table and columns as hub posts, vertical 'off_hub'.
  let insights = 0;
  const { rows: open } = await query(
    `SELECT a.id, a.media_id, ci.format FROM social_hub.publish_attempts a
       JOIN social_hub.content_items ci ON ci.id = a.content_item_id
      WHERE a.trigger = '${OFF_HUB_TRIGGER}' AND a.finished_at > $1::timestamptz`,
    [new Date(now.getTime() - OFF_HUB_INSIGHTS_DAYS * 86_400_000).toISOString()],
  );
  const nyDate = calendarDateKey(now);
  for (const row of open) {
    try {
      const body = await call<InsightBody>('GET', `/${row.media_id}/insights`, { metric: row.format === 'story' ? INSIGHT_METRICS.story : INSIGHT_METRICS.other });
      const m = parseInsights(body);
      if (Object.keys(m).length === 0) continue;
      await query(
        `INSERT INTO social_hub.media_insights (media_id, ny_date, vertical, publish_attempt_id, captured_at,
                views, reach, likes, comments, saved, shares, total_interactions, raw)
         VALUES ($1, $2::date, '${OFF_HUB_VERTICAL}', $3, now(), $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
         ON CONFLICT (media_id, ny_date) DO UPDATE SET captured_at = now(),
                views = COALESCE(EXCLUDED.views, social_hub.media_insights.views),
                reach = COALESCE(EXCLUDED.reach, social_hub.media_insights.reach),
                likes = COALESCE(EXCLUDED.likes, social_hub.media_insights.likes),
                comments = COALESCE(EXCLUDED.comments, social_hub.media_insights.comments),
                saved = COALESCE(EXCLUDED.saved, social_hub.media_insights.saved),
                shares = COALESCE(EXCLUDED.shares, social_hub.media_insights.shares),
                total_interactions = COALESCE(EXCLUDED.total_interactions, social_hub.media_insights.total_interactions),
                raw = EXCLUDED.raw`,
        [row.media_id, nyDate, row.id, m.views ?? null, m.reach ?? null, m.likes ?? null, m.comments ?? null, m.saved ?? null,
          m.shares ?? null, m.total_interactions ?? null, JSON.stringify(m)],
      );
      insights += 1;
    } catch (error) {
      if (errors.length < 5) errors.push(`insights ${row.media_id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { listed: media.length, added, permalinks, retired: retired.length, insights, errors };
}
