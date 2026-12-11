/**
 * Wild Card Trend node, collect half: source normalisation (from live-probe fixtures), the Meta and
 * ScrapeCreators clients (stubbed fetch), dedupe/merge, the store and collect(). Offline only.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { collect, completeCarousel, dedupePosts, mergePosts } from '@/lib/wild-card/trend/collect';
import {
  MetaError,
  createMetaClient,
  fetchWatchlist,
  normaliseMetaAccount,
  parseUsage,
  shortcodeFromPermalink,
  type BdAccount,
  type MetaClient,
} from '@/lib/wild-card/trend/sources/meta';
import {
  CreditCapError,
  createScClient,
  normaliseScComments,
  normaliseScPostInfo,
  normaliseScSearchItem,
  normaliseScTrendingItem,
  type ScPostInfo,
  type ScSearchItem,
  type ScTrendingItem,
} from '@/lib/wild-card/trend/sources/scrapecreators';
import { addToPool, emptyStore, loadStore, markSeen, pruneStore, rememberWaiting, saveStore, seenBefore } from '@/lib/wild-card/trend/store';
import type { Post } from '@/lib/wild-card/trend/types';
import { WATCHLIST } from '@/lib/wild-card/trend/watchlist';

const FIX = path.join(process.cwd(), 'tests/fixtures/wild-card');
const fx = async <T = Record<string, unknown>>(name: string): Promise<T> => JSON.parse(await readFile(path.join(FIX, name), 'utf8')) as T;
const NOW = new Date('2026-12-05T06:00:00Z');
const noSleep = async () => {};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// ---------- watchlist ----------

test('watchlist: 54 pages, 5 love, no @nasa, no duplicates', () => {
  assert.equal(WATCHLIST.length, 54);
  assert.deepEqual(WATCHLIST.filter((p) => p.love).map((p) => p.username).sort(), ['9gag', 'dudewithsign', 'duolingo', 'kurzgesagt', 'mytherapistsays']);
  assert.equal(new Set(WATCHLIST.map((p) => p.username)).size, 54);
  assert.ok(!WATCHLIST.some((p) => p.username === 'nasa' || p.username.startsWith('@')));
});

// ---------- Meta normalisation ----------

test('meta: Business Discovery fixture normalises to Posts', async () => {
  const raw = await fx<{ business_discovery: BdAccount }>('meta-bd-duolingo.json');
  const page = normaliseMetaAccount(raw.business_discovery, 'duolingo');
  assert.equal(page.followers, 5484498);
  assert.equal(page.posts.length, 4);
  const [reel, noUrlReel, carousel, photo] = page.posts;

  assert.equal(reel.id, 'ig:DgibMIkBkX8');
  assert.equal(reel.shortcode, 'DgibMIkBkX8');
  assert.equal(reel.format, 'reel');
  assert.equal(reel.source, 'watchlist');
  assert.equal(reel.lane, 'duolingo');
  assert.equal(reel.followers, 5484498);
  assert.equal(reel.likes, 1088);
  assert.equal(reel.comments, 28);
  assert.equal(reel.views, 42604);
  assert.equal(reel.durationS, null, 'Business Discovery gives no duration');
  assert.equal(reel.takenAt, '2026-12-04T19:12:08.000Z');
  assert.ok(reel.media[0].url?.startsWith('https://'));
  assert.equal(reel.isPaid, null);
  assert.equal(reel.accountKind, null);

  assert.equal(noUrlReel.media[0].url, null, 'licensed-audio reel: media_url withheld');
  assert.ok(noUrlReel.thumbnailUrl);

  assert.equal(carousel.format, 'carousel');
  assert.equal(carousel.media.length, 3);
  assert.ok(carousel.media.every((m) => m.kind === 'image' && m.url));
  assert.equal(carousel.views, null);

  assert.equal(photo.format, 'photo');
  assert.equal(photo.media.length, 1);
  assert.equal(photo.thumbnailUrl, photo.media[0].url);
});

test('meta: hidden likes become null', async () => {
  const raw = await fx<{ business_discovery: BdAccount }>('meta-bd-duolingo.json');
  const m = { ...raw.business_discovery.media!.data![3] };
  delete m.like_count;
  const page = normaliseMetaAccount({ ...raw.business_discovery, media: { data: [m] } }, 'duolingo');
  assert.equal(page.posts[0].likes, null);
  assert.equal(page.posts[0].comments, 3247);
});

test('meta: shortcode from permalink, usage headers', () => {
  assert.equal(shortcodeFromPermalink('https://www.instagram.com/reel/DgibMIkBkX8/'), 'DgibMIkBkX8');
  assert.equal(shortcodeFromPermalink('https://www.instagram.com/p/Df-rXtflGn_/'), 'Df-rXtflGn_');
  assert.equal(shortcodeFromPermalink('https://www.instagram.com/duolingo/reel/DgibMIkBkX8/'), 'DgibMIkBkX8');
  assert.equal(shortcodeFromPermalink(''), null);
  const h = new Headers({
    'x-app-usage': '{"call_count":12,"total_cputime":3,"total_time":40}',
    'x-business-use-case-usage': '{"123":[{"type":"instagram","call_count":81,"total_cputime":1,"total_time":2,"estimated_time_to_regain_access":0}]}',
  });
  assert.equal(parseUsage(h), 81);
  assert.equal(parseUsage(new Headers()), 0);
});

test('meta client: paces calls, records not-found, stops when throttled', async () => {
  const bd = await fx<Record<string, unknown>>('meta-bd-duolingo.json');
  const notFound = await fx('meta-bd-not-found.json');
  const urls: string[] = [];
  const sleeps: number[] = [];
  let usage = 10;
  const client = createMetaClient({
    token: 'test-token',
    igUserId: '1',
    minGapMs: 1000,
    sleep: async (ms) => void sleeps.push(ms),
    fetchImpl: (async (url: string) => {
      urls.push(String(url));
      const h = { 'x-app-usage': JSON.stringify({ call_count: usage, total_cputime: 0, total_time: 0 }) };
      if (String(url).includes('ghost')) return json(notFound, 400, h);
      return json(bd, 200, h);
    }) as typeof fetch,
  });
  const res = await fetchWatchlist([{ username: 'duolingo', love: true }, { username: 'ghost', love: false }, { username: 'duolingo', love: true }], client);
  assert.equal(res.pages.length, 2);
  assert.deepEqual(res.failures.map((f) => [f.username, f.reason]), [['ghost', 'not-found-or-personal']]);
  assert.equal(client.calls(), 3);
  assert.ok(sleeps.length >= 1, 'second call waited for the gap');
  assert.ok(!urls.some((u) => u.includes('shortcode')), 'shortcode is refused inside business_discovery');
  assert.deepEqual(await client.lookupFollowers('ghost'), { followers: null, kind: 'personal' });

  usage = 96;
  await client.fetchPage('duolingo');
  const after = await fetchWatchlist([{ username: 'a', love: false }, { username: 'b', love: false }], client);
  assert.deepEqual(after.failures.map((f) => f.reason), ['throttled', 'throttled']);
  assert.equal(client.calls(), 5, 'no call once usage is past the stop line');
});

test('meta client: rate-limit error retries once, then throttles', async () => {
  let n = 0;
  const client = createMetaClient({
    token: 't',
    igUserId: '1',
    sleep: noSleep,
    fetchImpl: (async () => {
      n += 1;
      return json({ error: { message: 'Application request limit reached', code: 4 } }, 400);
    }) as typeof fetch,
  });
  await assert.rejects(client.fetchPage('x'), (e: unknown) => e instanceof MetaError && e.reason === 'throttled');
  assert.equal(n, 2);
});

// ---------- ScrapeCreators normalisation ----------

test('sc: trending reels normalise (no followers, no duration, audio from clips_metadata)', async () => {
  const raw = await fx<{ reels: ScTrendingItem[] }>('sc-trending-reels.json');
  const posts = raw.reels.map((r) => normaliseScTrendingItem(r));
  const [a, , music] = posts;
  assert.equal(a.id, 'ig:Dgf7192yybq');
  assert.equal(a.source, 'sc-trending');
  assert.equal(a.lane, 'trending');
  assert.equal(a.format, 'reel');
  assert.equal(a.username, 'yahoofinance');
  assert.equal(a.likes, 279170);
  assert.equal(a.comments, 9106);
  assert.equal(a.views, 8990272);
  assert.equal(a.followers, null);
  assert.equal(a.durationS, null);
  assert.equal(a.audio, 'original');
  assert.ok(a.media[0].url);
  assert.equal(music.audio, 'licensed');
});

test('sc: hashtag search normalises reels, photos and cover-only carousels', async () => {
  const raw = await fx<{ posts: ScSearchItem[] }>('sc-hashtag-search.json');
  const [licensed, original, photo] = raw.posts.map((p) => normaliseScSearchItem(p, 'sc-hashtag', '#techhumor'));
  assert.equal(licensed.id, 'ig:Dfs-KbdAZiZ');
  assert.equal(licensed.lane, '#techhumor');
  assert.equal(licensed.format, 'reel');
  assert.equal(licensed.durationS, 13.566);
  assert.equal(licensed.media[0].durationS, 13.566);
  assert.equal(licensed.audio, 'licensed');
  assert.equal(licensed.isPaid, false);
  assert.equal(licensed.followers, null, 'live search results carry no follower count');
  assert.equal(licensed.views, 64950);
  assert.equal(original.audio, 'original');
  assert.equal(original.durationS, 6.315);
  assert.equal(photo.format, 'photo');
  assert.equal(photo.likes, 0);
  assert.equal(photo.durationS, null);

  const car = await fx<{ posts: ScSearchItem[] }>('sc-hashtag-search-carousel.json');
  const sidecar = normaliseScSearchItem(car.posts[0], 'sc-hashtag', '#infographic');
  assert.equal(sidecar.format, 'carousel');
  assert.equal(sidecar.media.length, 1, 'search gives the cover only');
  assert.equal(sidecar.likes, 128);
});

test('sc: reels keyword search, post info and comments', async () => {
  const kw = await fx<{ reels: ScSearchItem[] }>('sc-reels-search.json');
  const r = normaliseScSearchItem(kw.reels[0], 'sc-keyword', 'AI meme');
  assert.equal(r.source, 'sc-keyword');
  assert.equal(r.lane, 'AI meme');
  assert.equal(r.durationS, 62.033);

  const info = await fx<{ xdt_shortcode_media: ScPostInfo }>('sc-post-info-carousel.json');
  const full = normaliseScPostInfo(info.xdt_shortcode_media, 'sc-hashtag', '#infographic');
  assert.equal(full.id, 'ig:DgfPYQ1DAmS');
  assert.equal(full.format, 'carousel');
  assert.equal(full.media.length, 3);
  assert.equal(full.likes, 128);
  assert.equal(full.comments, 2);
  assert.equal(full.username, 'jarpmedia');
  assert.equal(full.takenAt, new Date(1796304609 * 1000).toISOString());

  const comments = normaliseScComments(await fx('sc-post-comments.json'));
  assert.equal(comments.length, 5);
  assert.ok(comments[0].text.length > 0);
  assert.equal(typeof comments[0].likes, 'number');
});

// ---------- ScrapeCreators client ----------

function scFetch(routes: Record<string, () => Response>, calls: string[]) {
  return (async (url: string, init?: RequestInit) => {
    const u = new URL(String(url));
    calls.push(u.pathname + u.search);
    assert.ok((init?.headers as Record<string, string>)['x-api-key'], 'api key header sent');
    const route = routes[u.pathname];
    if (!route) return json({ success: false, message: 'no route' }, 404);
    return route();
  }) as typeof fetch;
}

test('sc client: counts credits, throws at the cap before calling, 503 trending is free', async () => {
  const hashtag = await fx('sc-hashtag-search.json');
  const calls: string[] = [];
  let trendingStatus = 503;
  const sc = createScClient({
    apiKey: 'test-key',
    creditCap: 2,
    sleep: noSleep,
    fetchImpl: scFetch(
      {
        '/v1/instagram/search/hashtag': () => json(hashtag),
        '/v1/instagram/reels/trending': () => (trendingStatus === 503 ? json({ success: false }, 503) : json({ reels: [], credits_charged: 1 })),
        '/v1/credit-balance': () => json({ success: true, creditCount: 11 }),
      },
      calls,
    ),
  });
  assert.deepEqual(await sc.trendingReels(), []);
  assert.equal(sc.spent(), 0);
  const { posts, cursor } = await sc.hashtag('#techhumor', '#techhumor');
  assert.equal(posts.length, 3);
  assert.equal(cursor, '2');
  assert.ok(calls[1].includes('hashtag=techhumor') && calls[1].includes('media_type=all') && calls[1].includes('date_posted=last-week'));
  assert.equal(sc.spent(), 1);
  await sc.hashtag('ai', '#ai');
  assert.equal(sc.spent(), 2);
  const before = calls.length;
  await assert.rejects(sc.hashtag('memes', '#memes'), CreditCapError);
  assert.equal(calls.length, before, 'capped call never sent');
  assert.equal(await sc.creditBalance(), 11);
});

test('sc client: comments read up to 2 pages, never ask for replies, sort by likes', async () => {
  const page = await fx<{ comments: Array<Record<string, unknown>> }>('sc-post-comments.json');
  const calls: string[] = [];
  let n = 0;
  const sc = createScClient({
    apiKey: 'k',
    creditCap: 10,
    sleep: noSleep,
    fetchImpl: scFetch(
      {
        '/v2/instagram/post/comments': () => {
          n += 1;
          const comments = page.comments.map((c, i) => ({ ...c, id: `${n}-${i}`, comment_like_count: n * 10 + i }));
          return json({ credits_charged: 1, comments, cursor: n < 5 ? `c${n}` : null });
        },
      },
      calls,
    ),
  });
  const top = await sc.comments('https://www.instagram.com/reel/DfqV0rPyIJm/', { max: 20 });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => !c.includes('include_replies')));
  assert.ok(calls[1].includes('cursor=c1'));
  assert.equal(top.length, 10);
  assert.equal(top[0].likes, 24);
  assert.equal(sc.spent(), 2);
});

// ---------- dedupe / merge ----------

function post(over: Partial<Post>): Post {
  return {
    id: 'ig:X',
    shortcode: 'X',
    permalink: 'https://www.instagram.com/reel/X/',
    username: 'page',
    source: 'watchlist',
    lane: 'page',
    format: 'reel',
    takenAt: '2026-12-02T00:00:00.000Z',
    caption: '',
    likes: 100,
    comments: 10,
    views: null,
    followers: 1000,
    durationS: null,
    isPaid: null,
    isCollab: null,
    audio: null,
    accountKind: null,
    media: [{ kind: 'video', url: null, durationS: null }],
    thumbnailUrl: null,
    ...over,
  };
}

test('dedupe: one post from two sources merges; watchlist wins and gains the search fields', () => {
  const wl = post({});
  const sc = post({
    source: 'sc-hashtag',
    lane: '#ai',
    likes: 90,
    followers: null,
    durationS: 8.2,
    isPaid: false,
    audio: 'original',
    media: [{ kind: 'video', url: 'https://cdn/x.mp4', durationS: 8.2 }],
  });
  const other = post({ id: 'ig:Y', shortcode: 'Y' });
  const out = dedupePosts([sc, other, wl]);
  assert.equal(out.length, 2);
  const m = out.find((p) => p.id === 'ig:X')!;
  assert.equal(m.source, 'watchlist');
  assert.equal(m.lane, 'page');
  assert.equal(m.likes, 100, 'winner keeps its own counts');
  assert.equal(m.followers, 1000);
  assert.equal(m.durationS, 8.2);
  assert.equal(m.isPaid, false);
  assert.equal(m.audio, 'original');
  assert.equal(m.media[0].url, 'https://cdn/x.mp4', 'the URL Meta withheld comes from the search copy');
  assert.equal(mergePosts(sc, wl).source, 'watchlist');
});

// ---------- store ----------

test('store: load missing → empty; pools refresh by id and prune at 30 days; seen is per night', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-store-'));
  const file = path.join(dir, 'pools.json');
  const s = await loadStore(file);
  assert.deepEqual(s, emptyStore());
  addToPool(s, '#ai', [post({ id: 'a', takenAt: '2026-12-01T00:00:00Z' }), post({ id: 'old', takenAt: '2026-10-01T00:00:00Z' })], NOW);
  addToPool(s, '#ai', [post({ id: 'a', likes: 500, takenAt: '2026-12-01T00:00:00Z' })], NOW);
  assert.equal(s.pools['#ai'].length, 2);
  assert.equal(s.pools['#ai'].find((e) => e.id === 'a')!.likes, 500);
  pruneStore(s, NOW);
  assert.deepEqual(s.pools['#ai'].map((e) => e.id), ['a']);
  markSeen(s, ['a'], '2026-12-05');
  assert.equal(seenBefore(s, 'a', '2026-12-05'), false, 'same-night re-run still scores it');
  assert.equal(seenBefore(s, 'a', '2026-12-06'), true);
  rememberWaiting(s, [post({ id: 'w' })], NOW);
  await saveStore(file, s);
  const back = await loadStore(file);
  assert.equal(back.pools['#ai'].length, 1);
  assert.ok(back.waiting.w);
});

// ---------- collect ----------

async function stubs() {
  const bd = await fx<{ business_discovery: BdAccount }>('meta-bd-duolingo.json');
  const lookups: string[] = [];
  const meta: MetaClient = {
    async fetchPage(username, o = {}) {
      if (username !== 'duolingo') throw new MetaError('cannot be found', 'not-found-or-personal', 110, 2207013);
      return normaliseMetaAccount(bd.business_discovery, username, o.lane, o.source);
    },
    async lookupFollowers(u) {
      lookups.push(u);
      return u === 'digitalbrain01' ? { followers: null, kind: 'personal' } : { followers: 10_000, kind: 'professional' };
    },
    calls: () => lookups.length,
    usagePct: () => 5,
  };
  const routes = {
    '/v1/instagram/reels/trending': async () => json(await fx('sc-trending-reels.json')),
    '/v1/instagram/search/hashtag': async () => json(await fx('sc-hashtag-search.json')),
    '/v2/instagram/reels/search': async () => json(await fx('sc-reels-search.json')),
  } as Record<string, () => Promise<Response>>;
  const fetchImpl = (async (url: string) => {
    const r = routes[new URL(String(url)).pathname];
    return r ? r() : json({}, 404);
  }) as typeof fetch;
  return { meta, lookups, fetchImpl };
}

test('collect: watchlist + search lanes → candidates, baselines, followers, pools; seen skipped next night', async () => {
  const { meta, lookups, fetchImpl } = await stubs();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-collect-'));
  const storePath = path.join(dir, 'pools.json');
  const cfg = {
    storePath,
    now: NOW,
    meta,
    watchlist: [{ username: 'duolingo', love: true }, { username: 'ghost', love: false }],
    broadHashtags: ['techhumor'],
    nicheHashtags: [],
    keywords: ['AI meme'],
  };
  const r = await collect({ ...cfg, sc: createScClient({ apiKey: 'k', creditCap: 10, sleep: noSleep, fetchImpl }) });

  assert.deepEqual(r.failures.map((f) => [f.lane, f.reason]), [['ghost', 'not-found-or-personal']]);
  assert.equal(r.stats.scCredits, 3, 'trending + 1 hashtag + 1 keyword');
  assert.equal(r.stats.fetched, 4 + 3 + 3 + 3);
  assert.equal(r.candidates.length, 13);
  assert.equal(r.baselines.duolingo.length, 4);
  assert.equal(r.baselines['#techhumor'].length, 3);
  assert.equal(r.baselines.trending.length, 3);
  assert.equal(r.baselines['AI meme'].length, 3);

  const personal = r.candidates.find((p) => p.username === 'digitalbrain01')!;
  assert.equal(personal.accountKind, 'personal');
  assert.equal(personal.followers, null);
  const gamer = r.candidates.find((p) => p.username === 'the.it.gamer')!;
  assert.equal(gamer.followers, 10_000);
  assert.equal(new Set(lookups).size, lookups.length, 'one lookup per owner');

  const saved = await loadStore(storePath);
  assert.equal(saved.pools['#techhumor'].length, 3);
  assert.equal(saved.followers['the.it.gamer'].followers, 10_000);

  // Night 2: the runner marked night 1's scored posts seen.
  markSeen(r.store, r.candidates.slice(0, 5).map((p) => p.id), r.night);
  await saveStore(storePath, r.store);
  const lookupsBefore = lookups.length;
  const next = new Date(NOW.getTime() + 86_400_000);
  const r2 = await collect({ ...cfg, now: next, sc: createScClient({ apiKey: 'k', creditCap: 10, sleep: noSleep, fetchImpl }) });
  assert.equal(r2.candidates.length, 8);
  assert.equal(r2.stats.skippedSeen, 5);
  assert.equal(lookups.length, lookupsBefore, 'follower cache reused');
  assert.equal(r2.baselines['#techhumor'].length, 3, 'pool refreshed, not doubled');
});

test('collect: credit cap stops the remaining search lanes; waiters carry over', async () => {
  const { meta, fetchImpl } = await stubs();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-cap-'));
  const storePath = path.join(dir, 'pools.json');
  const s = emptyStore();
  rememberWaiting(s, [post({ id: 'ig:WAIT', shortcode: 'WAIT', source: 'sc-hashtag', lane: '#ai' })], NOW);
  await saveStore(storePath, s);
  const r = await collect({
    storePath,
    now: NOW,
    meta,
    watchlist: [],
    broadHashtags: ['techhumor', 'memes', 'funny'],
    nicheHashtags: [],
    keywords: [],
    sc: createScClient({ apiKey: 'k', creditCap: 2, sleep: noSleep, fetchImpl }),
  });
  assert.equal(r.stats.scCredits, 2);
  assert.deepEqual(r.failures.map((f) => [f.lane, f.reason]), [['#memes', 'credit-cap'], ['#funny', 'credit-cap']]);
  assert.equal(r.stats.carriedWaiting, 1);
  assert.ok(r.candidates.some((p) => p.id === 'ig:WAIT'));
});

test('completeCarousel: fills a cover-only search carousel from Business Discovery or post info', async () => {
  const bd = await fx<{ business_discovery: BdAccount }>('meta-bd-duolingo.json');
  const cover = post({ id: 'ig:DgYUiTOFOt5', shortcode: 'DgYUiTOFOt5', username: 'duolingo', source: 'sc-hashtag', lane: '#x', format: 'carousel', media: [{ kind: 'image', url: 'c' }] });
  const meta = {
    fetchPage: async (u: string, o: { lane?: string; source?: Post['source'] } = {}) => normaliseMetaAccount(bd.business_discovery, u, o.lane, o.source),
  } as unknown as MetaClient;
  const filled = await completeCarousel(cover, { meta });
  assert.equal(filled.media.length, 3);
  assert.equal(filled.lane, '#x');

  const info = await fx('sc-post-info-carousel.json');
  const sc = createScClient({ apiKey: 'k', creditCap: 1, sleep: noSleep, fetchImpl: (async () => json(info)) as typeof fetch });
  const other = { ...cover, id: 'ig:DgfPYQ1DAmS', username: 'jarpmedia', accountKind: 'personal' as const };
  assert.equal((await completeCarousel(other, { meta, sc })).media.length, 1, 'post info only when allowed');
  assert.equal((await completeCarousel(other, { meta, sc, allowScPostInfo: true })).media.length, 3);
});
