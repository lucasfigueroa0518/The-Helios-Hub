import { calendarDateKey } from './clock';
import { createGraph, type GraphCall } from './graph';
import type { HubQueryFn } from './account-sweep';

/**
 * Meta ad / boost spend (planning/Social Hub/off-hub-ig-plan.md, decisions C, D).
 *
 * Behind config: META_AD_ACCOUNT_ID (with or without `act_`), and META_ADS_ACCESS_TOKEN when the ads token differs
 * from META_USER_ACCESS_TOKEN (it needs `ads_read` and a role on the ad account). Unset → the sync does nothing and
 * makes no call. Spend per ad per day, the last 7 days re-read every run (Meta restates spend), each ad matched to a
 * post by its creative's IG media id, then permalink shortcode; a dark ad stays unmatched (media_id null).
 * Graph reads only; no model calls.
 */

export const AD_SPEND_LOOKBACK_DAYS = 7;

export type AdSpendConfig = { accountId: string; token: string };

export function adSpendConfig(env: Record<string, string | undefined> = process.env): AdSpendConfig | null {
  const raw = env.META_AD_ACCOUNT_ID?.trim();
  const token = (env.META_ADS_ACCESS_TOKEN || env.META_USER_ACCESS_TOKEN)?.trim();
  if (!raw || !token) return null;
  return { accountId: raw.startsWith('act_') ? raw : `act_${raw}`, token };
}

export function shortcodeOf(permalink: string | null | undefined): string | null {
  if (!permalink) return null;
  const m = permalink.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv|stories\/[^/]+)\/([A-Za-z0-9_-]+)/);
  return m ? m[1]! : null;
}

export type AdCreative = { adId: string; mediaId: string | null; permalink: string | null; objectStoryId: string | null };
export type KnownPost = { mediaId: string; permalink: string | null };

/** Pure: the post an ad promotes, by the creative's IG media id, then by permalink shortcode; null = unmatched. */
export function matchAd(creative: Pick<AdCreative, 'mediaId' | 'permalink'>, posts: readonly KnownPost[]): string | null {
  if (creative.mediaId && posts.some((p) => p.mediaId === creative.mediaId)) return creative.mediaId;
  const code = shortcodeOf(creative.permalink);
  if (code) {
    const hit = posts.find((p) => shortcodeOf(p.permalink) === code);
    if (hit) return hit.mediaId;
  }
  return null;
}

/** "12.34" → 12_340_000 micro-units. */
export function spendMicros(spend: string | number | undefined): number {
  const n = typeof spend === 'number' ? spend : Number.parseFloat(spend ?? '0');
  return Number.isFinite(n) ? Math.round(n * 1e6) : 0;
}

type InsightRow = { ad_id?: string; campaign_id?: string; spend?: string; impressions?: string; reach?: string; clicks?: string; account_currency?: string; date_start?: string };
type CreativeBody = { creative?: { effective_instagram_media_id?: string; instagram_permalink_url?: string; effective_object_story_id?: string } };

const int = (s: string | undefined) => {
  const n = Number.parseInt(s ?? '', 10);
  return Number.isFinite(n) ? n : null;
};

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

export type AdSpendStats =
  | { skipped: 'not_configured' }
  | { skipped: null; rows: number; matched: number; unmatched: number; creativesFetched: number; errors: string[] };

export async function runAdSpendSync(deps: {
  query: HubQueryFn;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Tests pass a transport directly. */
  call?: GraphCall;
  now?: Date;
}): Promise<AdSpendStats> {
  const config = adSpendConfig(deps.env);
  if (!config) return { skipped: 'not_configured' };
  const { query } = deps;
  const call = deps.call ?? createGraph(deps.fetchImpl ?? fetch, { token: config.token, igUserId: config.accountId }).call;
  const until = calendarDateKey(deps.now ?? new Date());
  const since = addDays(until, -(AD_SPEND_LOOKBACK_DAYS - 1));
  const errors: string[] = [];

  const rows: InsightRow[] = [];
  let next: string | null = `/${config.accountId}/insights`;
  for (let page = 0; next && page < 20; page += 1) {
    const body: { data?: InsightRow[]; paging?: { next?: string } } = await call('GET', next, next.startsWith('http') ? {} : {
      level: 'ad',
      time_increment: '1',
      fields: 'ad_id,campaign_id,spend,impressions,reach,clicks,inline_post_engagement,account_currency,date_start',
      time_range: JSON.stringify({ since, until }),
      limit: '200',
    });
    rows.push(...(body.data ?? []));
    next = body.paging?.next ?? null;
  }

  const adIds = [...new Set(rows.map((r) => r.ad_id).filter((x): x is string => Boolean(x)))];
  const cached = adIds.length
    ? (await query(`SELECT ad_id, media_id, permalink, object_story_id FROM social_hub.ad_creatives WHERE ad_id = ANY($1::text[])`, [adIds])).rows
    : [];
  const creatives = new Map<string, AdCreative>(cached.map((r) => [String(r.ad_id), { adId: String(r.ad_id), mediaId: r.media_id ?? null, permalink: r.permalink ?? null, objectStoryId: r.object_story_id ?? null }]));
  let creativesFetched = 0;
  for (const adId of adIds) {
    if (creatives.has(adId)) continue;
    try {
      const body = await call<CreativeBody>('GET', `/${adId}`, { fields: 'creative{effective_instagram_media_id,instagram_permalink_url,effective_object_story_id}' });
      const c: AdCreative = { adId, mediaId: body.creative?.effective_instagram_media_id ?? null, permalink: body.creative?.instagram_permalink_url ?? null, objectStoryId: body.creative?.effective_object_story_id ?? null };
      await query(
        `INSERT INTO social_hub.ad_creatives (ad_id, media_id, permalink, object_story_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (ad_id) DO UPDATE SET media_id = EXCLUDED.media_id, permalink = EXCLUDED.permalink, object_story_id = EXCLUDED.object_story_id, captured_at = now()`,
        [c.adId, c.mediaId, c.permalink, c.objectStoryId],
      );
      creatives.set(adId, c);
      creativesFetched += 1;
    } catch (error) {
      if (errors.length < 5) errors.push(`creative ${adId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const { rows: knownRows } = await query(
    `SELECT media_id, permalink FROM social_hub.publish_attempts WHERE status IN ('published', 'partial') AND media_id IS NOT NULL
     UNION SELECT ig_media_id AS media_id, NULL AS permalink FROM stories.frames WHERE ig_media_id IS NOT NULL`,
  );
  const known: KnownPost[] = knownRows.map((r) => ({ mediaId: String(r.media_id), permalink: r.permalink ?? null }));

  let written = 0;
  let matched = 0;
  let unmatched = 0;
  for (const r of rows) {
    if (!r.ad_id || !r.date_start) continue;
    const currency = r.account_currency ?? 'USD';
    if (currency !== 'USD') {
      if (errors.length < 5) errors.push(`ad ${r.ad_id}: spend in ${currency}, not USD; skipped`);
      continue;
    }
    const creative = creatives.get(r.ad_id);
    const mediaId = creative ? matchAd(creative, known) : null;
    if (mediaId) matched += 1; else unmatched += 1;
    await query(
      `INSERT INTO social_hub.ad_spend_daily (ny_date, ad_id, media_id, campaign_id, currency, spend_micros, impressions, reach, clicks, raw)
       VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       ON CONFLICT (ny_date, ad_id) DO UPDATE SET media_id = EXCLUDED.media_id, campaign_id = EXCLUDED.campaign_id,
              currency = EXCLUDED.currency, spend_micros = EXCLUDED.spend_micros, impressions = EXCLUDED.impressions,
              reach = EXCLUDED.reach, clicks = EXCLUDED.clicks, raw = EXCLUDED.raw, captured_at = now()`,
      [r.date_start, r.ad_id, mediaId, r.campaign_id ?? null, currency, spendMicros(r.spend), int(r.impressions), int(r.reach), int(r.clicks), JSON.stringify(r)],
    );
    written += 1;
  }
  return { skipped: null, rows: written, matched, unmatched, creativesFetched, errors };
}
