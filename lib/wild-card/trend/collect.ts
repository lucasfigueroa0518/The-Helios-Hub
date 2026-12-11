/**
 * Collect, the first stage of the Trend & Strategy node, and the map of the free half.
 *
 * Stage flow (the free half; judge → rank → interpret follow in their own modules):
 *   1. collect(cfg)                    Meta Business Discovery for the 54 watchlist pages (free) +
 *                                      ScrapeCreators trending reels, 30 hashtags (10 broad + 20
 *                                      niche) and 4 AI keywords (credits, capped). Normalises to
 *                                      Post, fills search owners' followers from Business Discovery
 *                                      (free, cached 7 days), merges duplicates across sources, drops
 *                                      posts scored on an earlier night, carries last night's
 *                                      under-24 h posts, updates the rolling 30-day lane pools and
 *                                      returns each lane's baseline. Saves the store.
 *   2. applyRules(candidates, now)     rules.ts: free rules → passed / waiting / rejected.
 *   3. scoreAll(passed, baselines, …)  score.ts: lane-relative 0–100 score; rankForCut() keeps
 *                                      above-median posts, best first.
 *   4. walkDurations(ranked, durationProbe(mediaOpts), { need: 50 })
 *                                      rules.ts + media.ts: reads unknown video lengths lazily
 *                                      (download + ffprobe) in score order until 50 have passed.
 *   5. completeCarousel(post, deps)    fills a search carousel's slides (search gives the cover
 *                                      only): Business Discovery (free), else /v1/instagram/post
 *                                      (1 credit) when allowed.
 *   6. savePostImages(post, mediaOpts) media.ts: saves files, makes the judge's JPEGs → PostImages.
 *   7. buildFactSheet(post, scored, now) facts.ts.
 *   8. markSeen(store, scoredIds, night) + rememberWaiting(store, waiting, now) +
 *      saveStore(cfg.storePath, store)  store.ts: so tonight's scored posts never return and the
 *                                      waiters come back tomorrow.
 * Comments for the judge: `sc.comments(post.permalink)` (scrapecreators.ts; ~2 credits a post).
 * Spend: `result.stats.scCredits` (+ any later sc calls: `sc.spent()`) → RunCost.scrapeCreatorsCredits.
 */
import type { BaselineEntry } from './score';
import { MetaError, fetchWatchlist, type MetaClient } from './sources/meta';
import { CreditCapError, type DatePosted, type ScClient } from './sources/scrapecreators';
import { addToPool, loadStore, nightOf, pruneStore, saveStore, seenBefore, type TrendStore } from './store';
import type { Post, PostMedia, Source, WatchPage } from './types';
import { AI_KEYWORDS, BROAD_HASHTAGS, NICHE_HASHTAGS, WATCHLIST, hashtagLane } from './watchlist';

export interface CollectConfig {
  /** The JSON store (pools, seen, follower cache, waiters), e.g. `.wild-card/pools.json`. */
  storePath: string;
  now?: Date;
  /** The night this run belongs to (default: UTC date of `now`). */
  night?: string;
  /** Null skips the watchlist and follower lookups. */
  meta: MetaClient | null;
  /** Null skips every ScrapeCreators lane. Its credit cap bounds the night's search spend. */
  sc: ScClient | null;
  watchlist?: readonly WatchPage[];
  broadHashtags?: readonly string[];
  nicheHashtags?: readonly string[];
  keywords?: readonly string[];
  trending?: boolean;
  hashtagDatePosted?: DatePosted;
  keywordDatePosted?: 'last-week' | 'last-month' | 'last-year';
  /** Business Discovery follower lookups for search owners per night. Default 150. */
  maxFollowerLookups?: number;
  /** Stop follower lookups once Meta usage reaches this %. Default 80. */
  followerLookupStopPct?: number;
  log?: (msg: string) => void;
}

export interface SourceFailure {
  source: Source | 'followers';
  lane: string;
  reason: string;
  detail: string;
}

export interface CollectResult {
  night: string;
  /** Deduped posts not scored on an earlier night, including last night's carried waiters. */
  candidates: Post[];
  /** Lane → baseline: a page's fetched posts, or a search lane's 30-day pool (tonight included). */
  baselines: Record<string, BaselineEntry[]>;
  /** The loaded store, already saved with tonight's pools; mark seen/waiting on it and save again. */
  store: TrendStore;
  failures: SourceFailure[];
  stats: {
    fetched: number;
    unique: number;
    skippedSeen: number;
    carriedWaiting: number;
    metaCalls: number;
    scCredits: number;
    followerLookups: number;
    byLane: Record<string, number>;
  };
}

const SOURCE_RANK: Record<Source, number> = { watchlist: 0, 'sc-hashtag': 1, 'sc-keyword': 2, 'sc-trending': 3 };

function mergeMedia(a: PostMedia[], b: PostMedia[]): PostMedia[] {
  if (a.length !== b.length) return a;
  return a.map((m, i) => {
    const o = b[i];
    if (o.kind !== m.kind) return m;
    return {
      ...m,
      url: m.url ?? o.url,
      ...(m.kind === 'video' ? { durationS: m.durationS ?? o.durationS ?? null } : {}),
    };
  });
}

/**
 * Two copies of one post → one. The higher-priority source wins (watchlist > hashtag > keyword >
 * trending) and keeps its lane; fields it lacks are filled from the other (e.g. a watchlist reel
 * gets ScrapeCreators' duration, paid flag, audio type, or the video URL Meta withholds).
 */
export function mergePosts(a: Post, b: Post): Post {
  const [win, other] = SOURCE_RANK[a.source] <= SOURCE_RANK[b.source] ? [a, b] : [b, a];
  const media = mergeMedia(win.media, other.media);
  const durationS = win.durationS ?? other.durationS ?? (win.format === 'reel' ? (media[0]?.durationS ?? null) : null);
  return {
    ...win,
    shortcode: win.shortcode ?? other.shortcode,
    likes: win.likes ?? other.likes,
    comments: win.comments ?? other.comments,
    views: win.views ?? other.views,
    followers: win.followers ?? other.followers,
    durationS,
    isPaid: win.isPaid ?? other.isPaid,
    isCollab: win.isCollab ?? other.isCollab,
    audio: win.audio ?? other.audio,
    accountKind: win.accountKind ?? other.accountKind,
    media,
    thumbnailUrl: win.thumbnailUrl ?? other.thumbnailUrl,
  };
}

/** Dedupe by id across sources, keeping first-seen order. */
export function dedupePosts(posts: readonly Post[]): Post[] {
  const byId = new Map<string, Post>();
  for (const p of posts) {
    const prev = byId.get(p.id);
    byId.set(p.id, prev ? mergePosts(prev, p) : p);
  }
  return [...byId.values()];
}

function dedupeLane(posts: readonly Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
}

export async function collect(cfg: CollectConfig): Promise<CollectResult> {
  const now = cfg.now ?? new Date();
  const night = cfg.night ?? nightOf(now);
  const log = cfg.log ?? (() => {});
  const store = await loadStore(cfg.storePath);
  pruneStore(store, now);

  const failures: SourceFailure[] = [];
  const baselines: Record<string, BaselineEntry[]> = {};
  const all: Post[] = [];
  const byLane: Record<string, number> = {};
  const pageFollowers = new Map<string, number | null>();

  // 1. Watchlist (free).
  if (cfg.meta) {
    const { pages, failures: mf } = await fetchWatchlist(cfg.watchlist ?? WATCHLIST, cfg.meta, { log });
    for (const f of mf) failures.push({ source: 'watchlist', lane: f.username, reason: f.reason, detail: f.detail });
    for (const page of pages) {
      pageFollowers.set(page.username, page.followers);
      baselines[page.username] = page.posts;
      byLane[page.username] = page.posts.length;
      all.push(...page.posts);
    }
  }

  // 2. ScrapeCreators lanes (credits, capped).
  const scLanes = new Map<string, Post[]>();
  if (cfg.sc) {
    const sc = cfg.sc;
    const jobs: Array<{ source: Source; lane: string; run: () => Promise<Post[]> }> = [];
    if (cfg.trending ?? true) jobs.push({ source: 'sc-trending', lane: 'trending', run: () => sc.trendingReels() });
    for (const tag of [...(cfg.broadHashtags ?? BROAD_HASHTAGS), ...(cfg.nicheHashtags ?? NICHE_HASHTAGS)]) {
      const lane = hashtagLane(tag);
      jobs.push({ source: 'sc-hashtag', lane, run: async () => (await sc.hashtag(tag, lane, { datePosted: cfg.hashtagDatePosted ?? 'last-week' })).posts });
    }
    for (const kw of cfg.keywords ?? AI_KEYWORDS) {
      jobs.push({ source: 'sc-keyword', lane: kw, run: async () => (await sc.keywordReels(kw, kw, { datePosted: cfg.keywordDatePosted ?? 'last-week' })).posts });
    }
    let capped: CreditCapError | null = null;
    for (const job of jobs) {
      if (capped) {
        failures.push({ source: job.source, lane: job.lane, reason: 'credit-cap', detail: `skipped: ${capped.message}` });
        continue;
      }
      try {
        const posts = dedupeLane(await job.run());
        scLanes.set(job.lane, [...(scLanes.get(job.lane) ?? []), ...posts]);
        byLane[job.lane] = posts.length;
      } catch (e) {
        if (e instanceof CreditCapError) capped = e;
        failures.push({ source: job.source, lane: job.lane, reason: e instanceof CreditCapError ? 'credit-cap' : 'error', detail: (e as Error).message });
        log(`sc: ${job.lane} failed: ${(e as Error).message}`);
      }
    }
  }

  // 3. Followers for search owners: watchlist page → cache → Business Discovery (free, paced).
  let lookups = 0;
  const maxLookups = cfg.maxFollowerLookups ?? 150;
  const stopPct = cfg.followerLookupStopPct ?? 80;
  const owners = new Set<string>();
  for (const posts of scLanes.values()) for (const p of posts) if (p.followers === null && p.username) owners.add(p.username);
  const known = new Map<string, { followers: number | null; kind: 'professional' | 'personal' }>();
  let lookupsStopped = false;
  for (const u of owners) {
    if (pageFollowers.has(u)) {
      known.set(u, { followers: pageFollowers.get(u) ?? null, kind: 'professional' });
      continue;
    }
    const cached = store.followers[u];
    if (cached) {
      known.set(u, cached);
      continue;
    }
    if (!cfg.meta || lookupsStopped) continue;
    if (lookups >= maxLookups || cfg.meta.usagePct() >= stopPct) {
      lookupsStopped = true;
      failures.push({ source: 'followers', lane: '*', reason: 'lookup-cap', detail: `stopped after ${lookups} lookups (usage ${cfg.meta.usagePct()}%)` });
      continue;
    }
    try {
      lookups += 1;
      const r = await cfg.meta.lookupFollowers(u);
      known.set(u, r);
      store.followers[u] = { ...r, at: now.toISOString() };
    } catch (e) {
      const reason = e instanceof MetaError ? e.reason : 'error';
      failures.push({ source: 'followers', lane: u, reason, detail: (e as Error).message });
      if (reason === 'throttled' || reason === 'call-cap') lookupsStopped = true;
    }
  }
  for (const [lane, posts] of scLanes) {
    const filled = posts.map((p) => {
      const k = p.followers === null ? known.get(p.username) : undefined;
      if (!k) return p;
      return { ...p, followers: k.followers, accountKind: k.kind === 'personal' ? ('personal' as const) : p.accountKind };
    });
    scLanes.set(lane, filled);
    addToPool(store, lane, filled, now);
    all.push(...filled);
  }
  pruneStore(store, now);
  for (const lane of scLanes.keys()) baselines[lane] = store.pools[lane] ?? [];

  // 4. Merge across sources; drop posts scored on an earlier night; carry last night's waiters.
  const fetched = all.length;
  const unique = dedupePosts(all);
  const ids = new Set(unique.map((p) => p.id));
  let carriedWaiting = 0;
  for (const [id, w] of Object.entries(store.waiting)) {
    if (ids.has(id) || seenBefore(store, id, night)) continue;
    unique.push(w.post);
    ids.add(id);
    carriedWaiting += 1;
  }
  const candidates = unique.filter((p) => !seenBefore(store, p.id, night));

  await saveStore(cfg.storePath, store);
  return {
    night,
    candidates,
    baselines,
    store,
    failures,
    stats: {
      fetched,
      unique: unique.length,
      skippedSeen: unique.length - candidates.length,
      carriedWaiting,
      metaCalls: cfg.meta?.calls() ?? 0,
      scCredits: cfg.sc?.spent() ?? 0,
      followerLookups: lookups,
      byLane,
    },
  };
}

/**
 * A search carousel arrives with its cover only. Fills its slides from the owner's Business
 * Discovery posts (free), else from ScrapeCreators' single-post endpoint (1 credit) when allowed.
 * Returns the post unchanged when neither finds it.
 */
export async function completeCarousel(
  post: Post,
  deps: { meta?: MetaClient | null; sc?: ScClient | null; allowScPostInfo?: boolean; log?: (msg: string) => void },
): Promise<Post> {
  if (post.format !== 'carousel' || post.media.length > 1) return post;
  if (deps.meta && post.username && post.accountKind !== 'personal') {
    try {
      const page = await deps.meta.fetchPage(post.username, { limit: 25, lane: post.lane, source: post.source });
      const hit = page.posts.find((p) => p.id === post.id);
      if (hit && hit.media.length > 1) return { ...post, media: hit.media, followers: post.followers ?? page.followers };
    } catch (e) {
      deps.log?.(`carousel: @${post.username} via Meta failed: ${(e as Error).message}`);
    }
  }
  if (deps.sc && deps.allowScPostInfo && post.permalink) {
    try {
      const full = await deps.sc.postInfo(post.permalink, post.source, post.lane);
      if (full && full.media.length > 1) return { ...post, media: full.media };
    } catch (e) {
      deps.log?.(`carousel: ${post.id} via ScrapeCreators failed: ${(e as Error).message}`);
    }
  }
  return post;
}
