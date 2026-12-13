/**
 * Off-hub Instagram posts + Meta ad spend (planning/Social Hub/off-hub-ig-plan.md). Offline: Graph is a stubbed
 * transport or fetch, the database a recording fake. No live Meta, Claude or web_search call.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { adSpendConfig, matchAd, runAdSpendSync, spendMicros } from '@/lib/instagram/ad-spend';
import type { GraphCall } from '@/lib/instagram/graph';
import { classifyMedia, formatOf, parseInsights, runOffHubSync, type IgListed } from '@/lib/instagram/off-hub-sync';
import { readOffHub } from '@/lib/social-hub/queries/off-hub';
import { adSplit, offHubSplitPosts, type SplitPost } from '@/lib/social-hub/views/ad-split';
import { createStoriesMetaClient } from '@/lib/stories/publish/meta';

const NOW = new Date('2026-12-13T18:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const media = (id: string, h: number, extra: Partial<IgListed> = {}): IgListed => ({
  id, permalink: `https://www.instagram.com/p/${id}X/`, timestamp: ago(h), caption: null, mediaType: 'IMAGE', productType: 'FEED',
  thumbnailUrl: null, mediaUrl: null, surface: 'feed', ...extra,
});

type Call = { text: string; params?: unknown[] };
function fakeDb(answer: (text: string, params?: unknown[]) => any[] = () => []) {
  const calls: Call[] = [];
  const query = async (text: string, params?: unknown[]) => {
    calls.push({ text, params });
    return { rows: answer(text, params) };
  };
  return { query, calls };
}

test('off-hub detection: unknown + past the grace window only; known ids give their permalink to the hub post', () => {
  const list = [media('hub1', 10), media('off1', 10), media('fresh', 0.5), media('off1', 10)];
  const { offHub, hubPermalinks } = classifyMedia(list, new Set(['hub1']), NOW);
  assert.deepEqual(offHub.map((m) => m.id), ['off1']);
  assert.deepEqual(hubPermalinks, [{ mediaId: 'hub1', permalink: 'https://www.instagram.com/p/hub1X/' }]);
  assert.equal(formatOf({ surface: 'story', productType: null, mediaType: 'IMAGE' }), 'story');
  assert.equal(formatOf({ surface: 'feed', productType: 'REELS', mediaType: 'VIDEO' }), 'reel');
  assert.equal(formatOf({ surface: 'feed', productType: 'FEED', mediaType: 'CAROUSEL_ALBUM' }), 'feed');
  assert.deepEqual(parseInsights({ data: [{ name: 'reach', values: [{ value: 40 }] }, { name: 'views', total_value: { value: 90 } }] }), { reach: 40, views: 90 });
});

test('off-hub sync: inserts the off-hub post, fills a story permalink, retires, reads insights', async () => {
  const story = media('story9', 5, { surface: 'story', productType: 'STORY', permalink: 'https://www.instagram.com/stories/helios/story9/' });
  const call: GraphCall = (async (_m: string, path: string) => {
    if (path.endsWith('/media')) return { data: [{ id: 'off1', timestamp: ago(10), media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/off1X/' }, { id: 'old', timestamp: ago(24 * 5) }] };
    if (path.endsWith('/stories')) return { data: [{ id: story.id, permalink: story.permalink, timestamp: story.timestamp, media_product_type: 'STORY' }] };
    if (path === '/off1/insights') return { data: [{ name: 'reach', values: [{ value: 120 }] }] };
    throw new Error(`unexpected ${path}`);
  }) as GraphCall;
  const db = fakeDb((text) => {
    if (text.includes('UNION SELECT ig_media_id')) return [{ id: 'story9' }];
    if (text.startsWith('INSERT INTO social_hub.content_items')) return [{ id: 'ci-1' }];
    if (text.startsWith('INSERT INTO social_hub.publish_attempts')) return [{ fresh: true }];
    if (text.startsWith('UPDATE social_hub.publish_attempts SET permalink')) return [{ id: 'att-story' }];
    if (text.startsWith('SELECT a.id, a.media_id')) return [{ id: 'att-off1', media_id: 'off1', format: 'reel' }];
    return [];
  });
  const stats = await runOffHubSync({ query: db.query, call, igUserId: 'IG', now: NOW });
  assert.equal(stats.listed, 2, 'the 5-day-old post is past the 3-day lookback');
  assert.equal(stats.added, 1);
  assert.equal(stats.permalinks, 1);
  assert.equal(stats.insights, 1);
  const item = db.calls.find((c) => c.text.startsWith('INSERT INTO social_hub.content_items'))!;
  assert.deepEqual(item.params, ['reel', 'off1']);
  const attempt = db.calls.find((c) => c.text.startsWith('INSERT INTO social_hub.publish_attempts'))!;
  assert.match(attempt.text, /'off_hub', 'off_hub_sync', 'published'/);
  assert.equal(attempt.params![4], 'off1');
  const perma = db.calls.find((c) => c.text.startsWith('UPDATE social_hub.publish_attempts SET permalink'))!;
  assert.deepEqual(perma.params, ['story9', story.permalink]);
  assert.ok(db.calls.some((c) => c.text.startsWith('DELETE FROM social_hub.publish_attempts o')), 'retires synthetic rows a hub post claimed');
  const ins = db.calls.find((c) => c.text.includes('INSERT INTO social_hub.media_insights'))!;
  assert.match(ins.text, /'off_hub'/);
  assert.equal(ins.params![4], 120);
});

test('permalink capture: the Stories client exposes permalink through the shared transport', async () => {
  const urls: string[] = [];
  const fetchImpl = (async (url: URL | string) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ permalink: 'https://www.instagram.com/stories/helios/123/' }), { status: 200 });
  }) as typeof fetch;
  const client = createStoriesMetaClient({ token: 'T', igUserId: 'IG', fetchImpl });
  assert.equal(await client.permalink!('123'), 'https://www.instagram.com/stories/helios/123/');
  assert.match(urls[0]!, /\/123\?fields=permalink/);
});

test('ad matching: media id first, then permalink shortcode, else unmatched', () => {
  const posts = [{ mediaId: 'm1', permalink: 'https://www.instagram.com/p/AAA/' }, { mediaId: 'm2', permalink: 'https://www.instagram.com/reel/BBB/' }];
  assert.equal(matchAd({ mediaId: 'm1', permalink: null }, posts), 'm1');
  assert.equal(matchAd({ mediaId: 'unknown', permalink: 'https://www.instagram.com/helios/reel/BBB/?x=1' }, posts), 'm2');
  assert.equal(matchAd({ mediaId: null, permalink: null }, posts), null);
  assert.equal(spendMicros('12.34'), 12_340_000);
});

test('ad sync: no-op without META_AD_ACCOUNT_ID (no call, no write)', async () => {
  const db = fakeDb();
  let fetched = 0;
  const fetchImpl = (async () => { fetched += 1; return new Response('{}'); }) as unknown as typeof fetch;
  const stats = await runAdSpendSync({ query: db.query, env: { META_USER_ACCESS_TOKEN: 'T' }, fetchImpl, now: NOW });
  assert.deepEqual(stats, { skipped: 'not_configured' });
  assert.equal(fetched, 0);
  assert.equal(db.calls.length, 0);
  assert.equal(adSpendConfig({ META_AD_ACCOUNT_ID: '42', META_USER_ACCESS_TOKEN: 'U', META_ADS_ACCESS_TOKEN: 'A' })?.accountId, 'act_42');
  assert.equal(adSpendConfig({ META_AD_ACCOUNT_ID: 'act_42', META_USER_ACCESS_TOKEN: 'U', META_ADS_ACCESS_TOKEN: 'A' })?.token, 'A');
});

test('ad sync: configured run matches and writes spend, unmatched kept with a null media id', async () => {
  const call: GraphCall = (async (_m: string, path: string) => {
    if (path === '/act_42/insights') return { data: [
      { ad_id: 'ad1', campaign_id: 'c', spend: '15.00', reach: '9100', impressions: '12000', clicks: '40', account_currency: 'USD', date_start: '2026-12-10' },
      { ad_id: 'ad2', campaign_id: 'c', spend: '5.00', reach: '100', impressions: '200', clicks: '1', account_currency: 'USD', date_start: '2026-12-10' },
    ] };
    if (path === '/ad1') return { creative: { effective_instagram_media_id: 'm1' } };
    if (path === '/ad2') return { creative: {} };
    throw new Error(`unexpected ${path}`);
  }) as GraphCall;
  const db = fakeDb((text) => (text.includes('SELECT media_id, permalink FROM social_hub.publish_attempts') ? [{ media_id: 'm1', permalink: null }] : []));
  const stats = await runAdSpendSync({ query: db.query, env: { META_AD_ACCOUNT_ID: '42', META_USER_ACCESS_TOKEN: 'T' }, call, now: NOW });
  assert.deepEqual(stats, { skipped: null, rows: 2, matched: 1, unmatched: 1, creativesFetched: 2, errors: [] });
  const writes = db.calls.filter((c) => c.text.startsWith('INSERT INTO social_hub.ad_spend_daily'));
  assert.deepEqual(writes.map((w) => [w.params![1], w.params![2], w.params![5]]), [['ad1', 'm1', 15_000_000], ['ad2', null, 5_000_000]]);
});

test('cost/perf aggregation: organic vs paid, off-hub counted at $0, unmatched spend apart', () => {
  const posts: SplitPost[] = [
    { key: 'h1', label: 'Explainers', offHub: false, mediaId: null, permalink: 'https://www.instagram.com/reel/H1/', nyDate: '2026-12-08', reach: 21_500, interactions: 1_000 },
    ...offHubSplitPosts([{ id: 'o1', mediaId: 'mo', format: 'reel', postedAt: '2026-12-09T18:00:00Z', nyDate: '2026-12-09', permalink: null, caption: null, thumb: null, reach: 12_450, views: null, interactions: 500 }]),
    { key: 'h2', label: 'Carousels', offHub: false, mediaId: null, permalink: null, nyDate: '2026-12-06', reach: 3_900, interactions: 100 },
  ];
  const ads = [
    { nyDate: '2026-12-08', adId: 'a', mediaId: 'mh', permalink: 'https://www.instagram.com/reel/H1/', spendMicros: 15_000_000, reach: 9_100, impressions: 0, engagements: 200 },
    { nyDate: '2026-12-09', adId: 'b', mediaId: 'mo', permalink: null, spendMicros: 10_000_000, reach: 4_400, impressions: 0, engagements: 146 },
    { nyDate: '2026-12-09', adId: 'c', mediaId: null, permalink: null, spendMicros: 2_000_000, reach: 0, impressions: 0, engagements: 0 },
    { nyDate: '2026-11-01', adId: 'd', mediaId: 'mo', permalink: null, spendMicros: 99_000_000, reach: 1, impressions: 0, engagements: 0 },
  ];
  const s = adSplit({ posts, ads, connected: true, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(s.spendMicros, 27_000_000);
  assert.equal(s.unmatchedMicros, 2_000_000);
  assert.equal(s.matchedMicros, 25_000_000);
  assert.equal(s.boostedPosts, 2);
  assert.deepEqual(s.reach, { total: 37_850, organic: 24_350, paid: 13_500 });
  assert.deepEqual(s.interactions, { total: 1_600, organic: 1_254, paid: 346 });
  assert.equal(s.per1kPaidReachMicros, 2_000_000);
  assert.deepEqual(s.offHub, { posts: 1, reach: 12_450, interactions: 500 });
  assert.deepEqual(s.rows.map((r) => [r.key, r.organicReach, r.paidReach, r.spendMicros, r.offHub]), [['h1', 12_400, 9_100, 15_000_000, false], ['o1', 8_050, 4_400, 10_000_000, true]]);
  const off = adSplit({ posts, ads: [], connected: false, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(off.connected, false);
  assert.equal(off.spendMicros, 0);
});

test('read path tolerates the migration not being applied', async () => {
  const q = (async (text: string) => {
    if (text.includes('to_regclass')) return { rows: [{ ok: false }] };
    throw new Error('relation "social_hub.ad_spend_daily" does not exist');
  }) as never;
  assert.deepEqual(await readOffHub(q, {}), { posts: [], ads: [], adConnected: false });
});
