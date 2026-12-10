/**
 * Instagram Graph API Business Discovery: the free watchlist source, plus a free follower lookup
 * for ScrapeCreators owners (search results carry no follower counts).
 *
 * One call per page returns its followers and its last ~25 posts. Checked live 2026-12-04 on v26.0:
 * `shortcode` and `media_audio_type` are refused inside business_discovery (#100), so the shortcode
 * comes from the permalink and audio stays null; `view_count` works. Accounts that are personal or
 * don't exist both answer code 110 / subcode 2207013 ("cannot be found").
 *
 * Calls are paced (≥ 1 s apart by default), the X-App-Usage / X-Business-Use-Case-Usage headers are
 * read after every call, and the client slows down or stops when usage runs high. One failing page
 * never fails the run: `fetchWatchlist` records it and moves on.
 */
import { META_GRAPH_VERSION } from '@/lib/instagram/graph-version';

import type { Format, Post, PostMedia, Source, WatchPage } from '../types';

export const MEDIA_FIELDS =
  'id,permalink,timestamp,caption,media_type,media_product_type,like_count,comments_count,view_count,' +
  'media_url,thumbnail_url,children{media_type,media_url}';

/** One media object as Business Discovery returns it. */
export interface BdMedia {
  id: string;
  permalink?: string;
  timestamp?: string;
  caption?: string;
  media_type?: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM' | string;
  media_product_type?: 'FEED' | 'REELS' | 'STORY' | 'AD' | string;
  like_count?: number;
  comments_count?: number;
  view_count?: number;
  media_url?: string;
  thumbnail_url?: string;
  children?: { data?: Array<{ id?: string; media_type?: string; media_url?: string }> };
}

export interface BdAccount {
  id?: string;
  username?: string;
  name?: string;
  followers_count?: number;
  media_count?: number;
  media?: { data?: BdMedia[]; paging?: unknown };
}

export interface MetaPage {
  username: string;
  followers: number | null;
  mediaCount: number | null;
  posts: Post[];
}

export interface MetaFailure {
  username: string;
  /** 'not-found-or-personal' (code 110), 'throttled', 'call-cap', or 'error'. */
  reason: 'not-found-or-personal' | 'throttled' | 'call-cap' | 'error';
  detail: string;
}

export class MetaError extends Error {
  constructor(
    message: string,
    readonly reason: MetaFailure['reason'],
    readonly code?: number,
    readonly subcode?: number,
  ) {
    super(message);
    this.name = 'MetaError';
  }
}

export interface MetaOptions {
  token?: string;
  igUserId?: string;
  version?: string;
  /** Minimum gap between calls. Default 1000 ms. */
  minGapMs?: number;
  /** Hard cap on calls this client makes. Default 400. */
  maxCalls?: number;
  /** Usage % (max of the usage headers) above which calls slow down. Default 75. */
  slowAtPct?: number;
  /** Usage % at which the client stops calling. Default 95. */
  stopAtPct?: number;
  /** Extra wait per call while usage is high. Default 30 s. */
  slowGapMs?: number;
  /** Wait before the one retry after a rate-limit error. Default 60 s. */
  rateLimitBackoffMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface MetaClient {
  /** A page's followers and last `limit` posts (default 25). Throws MetaError. */
  fetchPage(username: string, opts?: { limit?: number; lane?: string; source?: Source }): Promise<MetaPage>;
  /** Followers only. `null` + kind 'personal' when Business Discovery can't see the account. */
  lookupFollowers(username: string): Promise<{ followers: number | null; kind: 'professional' | 'personal' }>;
  calls(): number;
  /** Highest usage % seen in the last response's headers. */
  usagePct(): number;
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80002]);
const NOT_FOUND = { code: 110, subcode: 2207013 };

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Max percentage across X-App-Usage and X-Business-Use-Case-Usage; 0 when absent. */
export function parseUsage(headers: { get(name: string): string | null }): number {
  let max = 0;
  const bump = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    for (const k of ['call_count', 'total_cputime', 'total_time', 'acc_id_util_pct']) {
      const v = (o as Record<string, unknown>)[k];
      if (typeof v === 'number' && v > max) max = v;
    }
  };
  for (const name of ['x-app-usage', 'x-business-use-case-usage']) {
    const raw = headers.get(name);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (name === 'x-app-usage') bump(parsed);
      else if (parsed && typeof parsed === 'object') {
        for (const arr of Object.values(parsed as Record<string, unknown>)) {
          if (Array.isArray(arr)) arr.forEach(bump);
        }
      }
    } catch {
      /* malformed header: ignore */
    }
  }
  return max;
}

/** `https://www.instagram.com/reel/DgibMIkBkX8/` → `DgibMIkBkX8`. */
export function shortcodeFromPermalink(permalink: string | undefined | null): string | null {
  if (!permalink) return null;
  const m = permalink.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

export function postId(shortcode: string | null, mediaId: string): string {
  return shortcode ? `ig:${shortcode}` : `ig:${mediaId}`;
}

function formatOf(m: BdMedia): Format {
  if (m.media_type === 'CAROUSEL_ALBUM') return 'carousel';
  if (m.media_type === 'VIDEO') return 'reel';
  return 'photo';
}

/** One Business Discovery media object → Post. Hidden likes/comments → null. */
export function normaliseMetaMedia(
  m: BdMedia,
  page: { username: string; followers: number | null },
  lane: string = page.username,
  source: Source = 'watchlist',
): Post {
  const format = formatOf(m);
  const shortcode = shortcodeFromPermalink(m.permalink);
  let media: PostMedia[];
  if (format === 'carousel') {
    media = (m.children?.data ?? []).map((c) => ({
      kind: c.media_type === 'VIDEO' ? 'video' : 'image',
      url: c.media_url ?? null,
      ...(c.media_type === 'VIDEO' ? { durationS: null } : {}),
    }));
  } else if (format === 'reel') {
    media = [{ kind: 'video', url: m.media_url ?? null, durationS: null }];
  } else {
    media = [{ kind: 'image', url: m.media_url ?? null }];
  }
  const firstImage = media.find((x) => x.kind === 'image' && x.url)?.url ?? null;
  return {
    id: postId(shortcode, m.id),
    shortcode,
    permalink: m.permalink ?? (shortcode ? `https://www.instagram.com/p/${shortcode}/` : ''),
    username: page.username,
    source,
    lane,
    format,
    takenAt: m.timestamp ? new Date(m.timestamp).toISOString() : new Date(0).toISOString(),
    caption: m.caption ?? '',
    likes: typeof m.like_count === 'number' ? m.like_count : null,
    comments: typeof m.comments_count === 'number' ? m.comments_count : null,
    views: format === 'reel' && typeof m.view_count === 'number' ? m.view_count : null,
    followers: page.followers,
    durationS: null,
    // Business Discovery doesn't expose paid-partnership, collab or audio type.
    isPaid: null,
    isCollab: null,
    audio: null,
    // Business Discovery only sees professional accounts and can't tell business from creator.
    accountKind: null,
    media,
    thumbnailUrl: m.thumbnail_url ?? firstImage,
  };
}

export function normaliseMetaAccount(acct: BdAccount, username: string, lane?: string, source?: Source): MetaPage {
  const followers = typeof acct.followers_count === 'number' ? acct.followers_count : null;
  const uname = acct.username ?? username;
  return {
    username: uname,
    followers,
    mediaCount: typeof acct.media_count === 'number' ? acct.media_count : null,
    posts: (acct.media?.data ?? []).map((m) => normaliseMetaMedia(m, { username: uname, followers }, lane ?? uname, source)),
  };
}

export function createMetaClient(opts: MetaOptions = {}): MetaClient {
  const token = opts.token ?? process.env.META_USER_ACCESS_TOKEN;
  const igUserId = opts.igUserId ?? process.env.META_IG_BUSINESS_ACCOUNT_ID;
  const version = opts.version ?? META_GRAPH_VERSION;
  const minGap = opts.minGapMs ?? 1000;
  const maxCalls = opts.maxCalls ?? 400;
  const slowAt = opts.slowAtPct ?? 75;
  const stopAt = opts.stopAtPct ?? 95;
  const slowGap = opts.slowGapMs ?? 30_000;
  const rlBackoff = opts.rateLimitBackoffMs ?? 60_000;
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const log = opts.log ?? (() => {});

  let calls = 0;
  let lastAt = 0;
  let usage = 0;

  async function call(fields: string, retried = false): Promise<BdAccount> {
    if (!token || !igUserId) throw new MetaError('META_USER_ACCESS_TOKEN / META_IG_BUSINESS_ACCOUNT_ID not set', 'error');
    if (calls >= maxCalls) throw new MetaError(`Meta call cap ${maxCalls} reached`, 'call-cap');
    if (usage >= stopAt) throw new MetaError(`Meta usage at ${usage}%`, 'throttled');
    const gap = usage >= slowAt ? Math.max(minGap, slowGap) : minGap;
    const wait = lastAt + gap - Date.now();
    if (wait > 0) await sleep(wait);
    calls += 1;
    lastAt = Date.now();
    const url =
      `https://graph.facebook.com/${version}/${encodeURIComponent(igUserId)}` +
      `?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`;
    let res: Response;
    try {
      res = await doFetch(url, { signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      throw new MetaError(`network: ${(e as Error).message.split(token).join('***')}`, 'error');
    }
    usage = parseUsage(res.headers);
    if (usage >= slowAt) log(`meta: usage ${usage}%, slowing down`);
    let body: { business_discovery?: BdAccount; error?: { message?: string; code?: number; error_subcode?: number } };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      throw new MetaError(`HTTP ${res.status}: non-JSON body`, 'error');
    }
    if (body.error) {
      const { code, error_subcode: sub, message } = body.error;
      if (code === NOT_FOUND.code) {
        throw new MetaError(message ?? 'not found', 'not-found-or-personal', code, sub);
      }
      if (code !== undefined && RATE_LIMIT_CODES.has(code)) {
        if (!retried) {
          log(`meta: rate limited (code ${code}); backing off ${rlBackoff} ms`);
          await sleep(rlBackoff);
          return call(fields, true);
        }
        usage = Math.max(usage, stopAt);
        throw new MetaError(`rate limited (code ${code})`, 'throttled', code, sub);
      }
      throw new MetaError(`(#${code}) ${message ?? 'error'}`, 'error', code, sub);
    }
    if (!body.business_discovery) throw new MetaError(`HTTP ${res.status}: no business_discovery`, 'error');
    return body.business_discovery;
  }

  return {
    async fetchPage(username, o = {}) {
      const limit = o.limit ?? 25;
      const fields = `business_discovery.username(${username}){username,followers_count,media_count,media.limit(${limit}){${MEDIA_FIELDS}}}`;
      const acct = await call(fields);
      return normaliseMetaAccount(acct, username, o.lane, o.source);
    },
    async lookupFollowers(username) {
      try {
        const acct = await call(`business_discovery.username(${username}){username,followers_count}`);
        return { followers: typeof acct.followers_count === 'number' ? acct.followers_count : null, kind: 'professional' };
      } catch (e) {
        if (e instanceof MetaError && e.reason === 'not-found-or-personal') return { followers: null, kind: 'personal' };
        throw e;
      }
    },
    calls: () => calls,
    usagePct: () => usage,
  };
}

/**
 * Fetches every watchlist page. A failing page is recorded and skipped; once the client is throttled
 * or capped, the remaining pages are recorded with that reason without calling.
 */
export async function fetchWatchlist(
  pages: readonly WatchPage[],
  client: MetaClient,
  opts: { limit?: number; log?: (msg: string) => void } = {},
): Promise<{ pages: MetaPage[]; failures: MetaFailure[] }> {
  const out: MetaPage[] = [];
  const failures: MetaFailure[] = [];
  let stopped: MetaError | null = null;
  for (const p of pages) {
    if (stopped) {
      failures.push({ username: p.username, reason: stopped.reason, detail: `skipped: ${stopped.message}` });
      continue;
    }
    try {
      out.push(await client.fetchPage(p.username, { limit: opts.limit, lane: p.username, source: 'watchlist' }));
    } catch (e) {
      const err = e instanceof MetaError ? e : new MetaError((e as Error).message, 'error');
      failures.push({ username: p.username, reason: err.reason, detail: err.message });
      opts.log?.(`meta: @${p.username} failed (${err.reason}): ${err.message}`);
      if (err.reason === 'throttled' || err.reason === 'call-cap') stopped = err;
    }
  }
  return { pages: out, failures };
}
