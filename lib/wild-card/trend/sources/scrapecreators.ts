/**
 * ScrapeCreators (https://docs.scrapecreators.com): the paid discovery source. Header `x-api-key`.
 *
 * Endpoints used (each 1 credit when it succeeds; shapes checked live 2026-12-04, fixtures in
 * tests/fixtures/wild-card/sc-*.json):
 * - GET /v1/instagram/reels/trending: up to 12 recent popular reels. No follower counts, no
 *   duration, no paid flag. Too few reels → uncharged 503 (we return []).
 * - GET /v1/instagram/search/hashtag?hashtag=&date_posted=&media_type=all|reels&cursor=: ~10
 *   Google-indexed posts. Gives video_duration, is_paid_partnership, is_ad, uses_original_audio.
 *   Live results carry NO owner.follower_count (the docs example does). Carousels come back as
 *   XDTGraphSidecar with the cover image only (slides need /v1/instagram/post or Meta).
 * - GET /v2/instagram/reels/search?query=&date_posted=&page=: same item shape as hashtag search.
 * - GET /v2/instagram/post/comments?url=&cursor=: ~12 comments a page. NEVER include_replies
 *   (15 credits a page).
 * - GET /v1/instagram/post?url=&trim=true: one post, with carousel children.
 * - GET /v1/credit-balance: free.
 *
 * Every call goes through a credit cap: a call that could push spend past the configured cap throws
 * CreditCapError before it is sent. Spend is counted from `credits_charged` in each response.
 */
import { postId } from './meta';
import type { Format, Post, PostMedia, Source } from '../types';

export const SC_BASE = 'https://api.scrapecreators.com';

export class CreditCapError extends Error {
  constructor(readonly spent: number, readonly cap: number, readonly wanted: number) {
    super(`ScrapeCreators credit cap: spent ${spent} of ${cap}, next call needs ${wanted}`);
    this.name = 'CreditCapError';
  }
}

export class ScError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ScError';
  }
}

// ---------- raw shapes (only the fields we read) ----------

interface ScClipsMusic {
  uses_original_audio?: boolean;
  song_name?: string;
  artist_name?: string;
}

export interface ScSearchItem {
  id: string;
  __typename?: string;
  shortcode?: string;
  url?: string;
  caption?: string | null;
  thumbnail_src?: string;
  display_url?: string;
  video_url?: string | null;
  video_view_count?: number | null;
  product_type?: string | null;
  video_duration?: number | null;
  clips_music_attribution_info?: ScClipsMusic | null;
  is_video?: boolean;
  owner?: { id?: string; username?: string; follower_count?: number; full_name?: string };
  taken_at?: string;
  is_ad?: boolean | null;
  is_paid_partnership?: boolean | null;
  like_count?: number | null;
  comment_count?: number | null;
}

export interface ScTrendingItem {
  id: string;
  shortcode?: string;
  url?: string;
  caption?: string | null;
  taken_at?: string;
  /** 1 image, 2 video, 8 carousel. */
  media_type?: number;
  product_type?: string;
  video_url?: string | null;
  image_url?: string | null;
  video_duration?: number | null;
  like_count?: number | null;
  comment_count?: number | null;
  play_count?: number | null;
  is_paid_partnership?: boolean | null;
  clips_metadata?: { music_info?: unknown; original_sound_info?: unknown } | null;
  carousel_media?: Array<{ media_type?: number; video_url?: string | null; image_url?: string | null }>;
  user?: { id?: string; username?: string; follower_count?: number };
}

export interface ScPostInfo {
  id: string;
  shortcode?: string;
  __typename?: string;
  thumbnail_src?: string;
  display_url?: string;
  video_url?: string | null;
  product_type?: string | null;
  video_duration?: number | null;
  clips_music_attribution_info?: ScClipsMusic | null;
  is_video?: boolean;
  owner?: { id?: string; username?: string; follower_count?: number; edge_followed_by?: { count?: number } };
  edge_media_to_caption?: { edges?: Array<{ node?: { text?: string } }> };
  edge_media_to_parent_comment?: { count?: number };
  edge_media_to_comment?: { count?: number };
  edge_media_preview_like?: { count?: number };
  edge_sidecar_to_children?: {
    edges?: Array<{ node?: { display_url?: string; video_url?: string | null; is_video?: boolean; video_duration?: number | null } }>;
  };
  taken_at_timestamp?: number;
  is_ad?: boolean | null;
  is_paid_partnership?: boolean | null;
}

export interface ScComment {
  id: string;
  text: string;
  likes: number;
  createdAt: string | null;
  username: string | null;
}

// ---------- normalisers (pure) ----------

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

function paidOf(isPaid: boolean | null | undefined, isAd: boolean | null | undefined): boolean | null {
  if (isPaid === true || isAd === true) return true;
  if (isPaid === false || isAd === false) return false;
  return null;
}

function audioOf(info: ScClipsMusic | null | undefined): Post['audio'] {
  if (!info || typeof info.uses_original_audio !== 'boolean') return null;
  return info.uses_original_audio ? 'original' : 'licensed';
}

function permalinkOf(url: string | undefined, shortcode: string | null, format: Format): string {
  if (url) return url;
  if (!shortcode) return '';
  return `https://www.instagram.com/${format === 'reel' ? 'reel' : 'p'}/${shortcode}/`;
}

/** Hashtag search and reels keyword search items (same shape). */
export function normaliseScSearchItem(item: ScSearchItem, source: Source, lane: string): Post {
  const t = item.__typename ?? '';
  const format: Format = /Sidecar/.test(t) ? 'carousel' : /Video/.test(t) || item.is_video ? 'reel' : 'photo';
  const shortcode = item.shortcode ?? null;
  const duration = count(item.video_duration);
  let media: PostMedia[];
  if (format === 'reel') media = [{ kind: 'video', url: item.video_url ?? null, durationS: duration }];
  // Search results give a carousel's cover only; the media stage fills the slides.
  else media = [{ kind: 'image', url: item.display_url ?? item.thumbnail_src ?? null }];
  return {
    id: postId(shortcode, item.id),
    shortcode,
    permalink: permalinkOf(item.url, shortcode, format),
    username: item.owner?.username ?? '',
    source,
    lane,
    format,
    takenAt: item.taken_at ? new Date(item.taken_at).toISOString() : new Date(0).toISOString(),
    caption: item.caption ?? '',
    likes: count(item.like_count),
    comments: count(item.comment_count),
    views: format === 'reel' ? count(item.video_view_count) : null,
    followers: count(item.owner?.follower_count),
    durationS: format === 'reel' ? duration : null,
    isPaid: paidOf(item.is_paid_partnership, item.is_ad),
    isCollab: null,
    audio: format === 'reel' ? audioOf(item.clips_music_attribution_info) : null,
    accountKind: null,
    media,
    thumbnailUrl: item.thumbnail_src ?? item.display_url ?? null,
  };
}

export function normaliseScTrendingItem(item: ScTrendingItem, lane = 'trending'): Post {
  const format: Format = item.media_type === 8 ? 'carousel' : item.media_type === 1 ? 'photo' : 'reel';
  const shortcode = item.shortcode ?? null;
  const duration = count(item.video_duration);
  let media: PostMedia[];
  if (format === 'carousel') {
    media = (item.carousel_media ?? []).map((c) =>
      c.media_type === 2
        ? { kind: 'video' as const, url: c.video_url ?? null, durationS: null }
        : { kind: 'image' as const, url: c.image_url ?? null },
    );
    if (!media.length) media = [{ kind: 'image', url: item.image_url ?? null }];
  } else if (format === 'reel') media = [{ kind: 'video', url: item.video_url ?? null, durationS: duration }];
  else media = [{ kind: 'image', url: item.image_url ?? null }];
  const cm = item.clips_metadata;
  const audio: Post['audio'] = !cm ? null : cm.music_info ? 'licensed' : cm.original_sound_info ? 'original' : null;
  return {
    id: postId(shortcode, item.id),
    shortcode,
    permalink: permalinkOf(item.url, shortcode, format),
    username: item.user?.username ?? '',
    source: 'sc-trending',
    lane,
    format,
    takenAt: item.taken_at ? new Date(item.taken_at).toISOString() : new Date(0).toISOString(),
    caption: item.caption ?? '',
    likes: count(item.like_count),
    comments: count(item.comment_count),
    views: format === 'reel' ? count(item.play_count) : null,
    followers: count(item.user?.follower_count),
    durationS: format === 'reel' ? duration : null,
    isPaid: paidOf(item.is_paid_partnership, undefined),
    isCollab: null,
    audio: format === 'reel' ? audio : null,
    accountKind: null,
    media,
    thumbnailUrl: item.image_url ?? null,
  };
}

/** `/v1/instagram/post` (xdt_shortcode_media) → Post, with carousel slides. */
export function normaliseScPostInfo(d: ScPostInfo, source: Source, lane: string): Post {
  const kids = d.edge_sidecar_to_children?.edges ?? [];
  const format: Format = kids.length ? 'carousel' : d.is_video ? 'reel' : 'photo';
  const shortcode = d.shortcode ?? null;
  const duration = count(d.video_duration);
  let media: PostMedia[];
  if (format === 'carousel') {
    media = kids.map(({ node }) =>
      node?.is_video
        ? { kind: 'video' as const, url: node.video_url ?? null, durationS: count(node.video_duration) }
        : { kind: 'image' as const, url: node?.display_url ?? null },
    );
  } else if (format === 'reel') media = [{ kind: 'video', url: d.video_url ?? null, durationS: duration }];
  else media = [{ kind: 'image', url: d.display_url ?? null }];
  return {
    id: postId(shortcode, d.id),
    shortcode,
    permalink: permalinkOf(undefined, shortcode, format),
    username: d.owner?.username ?? '',
    source,
    lane,
    format,
    takenAt: d.taken_at_timestamp ? new Date(d.taken_at_timestamp * 1000).toISOString() : new Date(0).toISOString(),
    caption: d.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
    likes: count(d.edge_media_preview_like?.count),
    comments: count(d.edge_media_to_parent_comment?.count ?? d.edge_media_to_comment?.count),
    views: null,
    followers: count(d.owner?.follower_count ?? d.owner?.edge_followed_by?.count),
    durationS: format === 'reel' ? duration : null,
    isPaid: paidOf(d.is_paid_partnership, d.is_ad),
    isCollab: null,
    audio: format === 'reel' ? audioOf(d.clips_music_attribution_info) : null,
    accountKind: null,
    media,
    thumbnailUrl: d.thumbnail_src ?? d.display_url ?? null,
  };
}

export function normaliseScComments(raw: unknown): ScComment[] {
  const list = (raw as { comments?: unknown[] })?.comments ?? [];
  return list.map((c) => {
    const o = c as { id?: string; text?: string; comment_like_count?: number; created_at?: string; user?: { username?: string } };
    return {
      id: String(o.id ?? ''),
      text: o.text ?? '',
      likes: count(o.comment_like_count) ?? 0,
      createdAt: o.created_at ?? null,
      username: o.user?.username ?? null,
    };
  });
}

// ---------- client ----------

export interface ScOptions {
  apiKey?: string;
  base?: string;
  /** Hard cap on credits this client may spend. Required. */
  creditCap: number;
  /** Minimum gap between calls. Default 250 ms. */
  minGapMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export type DatePosted = 'last-hour' | 'last-day' | 'last-week' | 'last-month' | 'last-year';

export interface ScClient {
  trendingReels(): Promise<Post[]>;
  hashtag(tag: string, lane: string, opts?: { datePosted?: DatePosted; mediaType?: 'all' | 'reels'; cursor?: string }): Promise<{ posts: Post[]; cursor: string | null }>;
  keywordReels(query: string, lane: string, opts?: { datePosted?: 'last-week' | 'last-month' | 'last-year'; page?: number }): Promise<{ posts: Post[]; nextPage: number | null }>;
  /** Top comments by likes, up to `max` (default 20), reading at most `maxPages` pages (default 2). */
  comments(postUrl: string, opts?: { max?: number; maxPages?: number }): Promise<ScComment[]>;
  postInfo(postUrl: string, source: Source, lane: string): Promise<Post | null>;
  creditBalance(): Promise<number>;
  /** Credits charged so far by this client. */
  spent(): number;
  /** Calls by endpoint path. */
  callCounts(): Record<string, number>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Remaining credits on the account (GET /v1/credit-balance, free). */
export async function creditBalance(opts: { apiKey?: string; base?: string; fetchImpl?: typeof fetch } = {}): Promise<number> {
  const apiKey = opts.apiKey ?? process.env.SCRAPECREATORS_API_KEY;
  if (!apiKey) throw new ScError('SCRAPECREATORS_API_KEY not set', 0);
  const res = await (opts.fetchImpl ?? fetch)(`${opts.base ?? SC_BASE}/v1/credit-balance`, {
    headers: { 'x-api-key': apiKey },
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json()) as { creditCount?: number };
  if (!res.ok || typeof body.creditCount !== 'number') throw new ScError(`credit-balance HTTP ${res.status}`, res.status);
  return body.creditCount;
}

export function createScClient(opts: ScOptions): ScClient {
  const apiKey = opts.apiKey ?? process.env.SCRAPECREATORS_API_KEY;
  const base = opts.base ?? SC_BASE;
  const cap = opts.creditCap;
  const minGap = opts.minGapMs ?? 250;
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const log = opts.log ?? (() => {});
  let spent = 0;
  let lastAt = 0;
  const counts: Record<string, number> = {};

  /** GET one endpoint; `estimate` is the most it can charge. Returns null on an uncharged 503. */
  async function get(path: string, params: Record<string, string | undefined>, estimate = 1, allow503 = false): Promise<Record<string, unknown> | null> {
    if (!apiKey) throw new ScError('SCRAPECREATORS_API_KEY not set', 0);
    if (spent + estimate > cap) throw new CreditCapError(spent, cap, estimate);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, v);
    const q = qs.toString();
    const url = `${base}${path}${q ? `?${q}` : ''}`;
    for (let attempt = 0; ; attempt++) {
      const wait = lastAt + minGap - Date.now();
      if (wait > 0) await sleep(wait);
      lastAt = Date.now();
      counts[path] = (counts[path] ?? 0) + 1;
      let res: Response;
      try {
        res = await doFetch(url, { headers: { 'x-api-key': apiKey }, signal: AbortSignal.timeout(90_000) });
      } catch (e) {
        if (attempt === 0) {
          log(`sc: ${path} network error, retrying once`);
          await sleep(3000);
          continue;
        }
        throw new ScError(`${path}: network: ${(e as Error).message}`, 0);
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await res.json()) as Record<string, unknown>;
      } catch {
        /* non-JSON */
      }
      const charged = typeof body.credits_charged === 'number' ? body.credits_charged : res.ok ? estimate : 0;
      spent += charged;
      if (res.ok) return body;
      if (res.status === 503 && allow503) return null;
      if (res.status >= 500 && attempt === 0) {
        log(`sc: ${path} HTTP ${res.status}, retrying once`);
        await sleep(3000);
        if (spent + estimate > cap) throw new CreditCapError(spent, cap, estimate);
        continue;
      }
      const msg = typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : '';
      throw new ScError(`${path}: HTTP ${res.status} ${msg}`.trim(), res.status);
    }
  }

  return {
    async trendingReels() {
      const body = await get('/v1/instagram/reels/trending', {}, 1, true);
      const reels = (body?.reels as ScTrendingItem[] | undefined) ?? [];
      return reels.map((r) => normaliseScTrendingItem(r));
    },
    async hashtag(tag, lane, o = {}) {
      const body = await get('/v1/instagram/search/hashtag', {
        hashtag: tag.replace(/^#/, ''),
        date_posted: o.datePosted ?? 'last-week',
        media_type: o.mediaType ?? 'all',
        cursor: o.cursor,
      });
      const posts = ((body?.posts as ScSearchItem[] | undefined) ?? []).map((p) => normaliseScSearchItem(p, 'sc-hashtag', lane));
      const cursor = body?.cursor;
      return { posts, cursor: cursor === undefined || cursor === null ? null : String(cursor) };
    },
    async keywordReels(query, lane, o = {}) {
      const body = await get('/v2/instagram/reels/search', {
        query,
        date_posted: o.datePosted ?? 'last-week',
        page: o.page ? String(o.page) : undefined,
      });
      const posts = ((body?.reels as ScSearchItem[] | undefined) ?? []).map((p) => normaliseScSearchItem(p, 'sc-keyword', lane));
      const next = body?.next_page;
      return { posts, nextPage: typeof next === 'number' ? next : null };
    },
    async comments(postUrl, o = {}) {
      const max = o.max ?? 20;
      const maxPages = o.maxPages ?? 2;
      const all: ScComment[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        // include_replies is never sent: it costs 15 credits a page.
        const body = await get('/v2/instagram/post/comments', { url: postUrl, cursor });
        all.push(...normaliseScComments(body));
        cursor = typeof body?.cursor === 'string' ? body.cursor : undefined;
        if (!cursor || all.length >= max) break;
      }
      return all.sort((a, b) => b.likes - a.likes).slice(0, max);
    },
    async postInfo(postUrl, source, lane) {
      const body = await get('/v1/instagram/post', { url: postUrl, trim: 'true' });
      const d = body?.xdt_shortcode_media as ScPostInfo | undefined;
      return d ? normaliseScPostInfo(d, source, lane) : null;
    },
    creditBalance: () => creditBalance({ apiKey, base, fetchImpl: doFetch }),
    spent: () => spent,
    callCounts: () => ({ ...counts }),
  };
}
