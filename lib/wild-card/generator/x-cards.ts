/**
 * X post cards (a Wild Card asset maker): one post on X drawn as an X post card PNG from X's own
 * public embed services. Free; no AI model calls.
 *
 * The row's `how` holds the post's link (the first x.com or twitter.com status link in it) and,
 * optionally, the word "dark" for a dark card (light by default). Only the words around the link
 * count, so a handle like @darkroom doesn't make a dark card.
 *
 * Where each part comes from (XCardDeps, the one seam every live call goes through):
 * - X's oEmbed service (publish.twitter.com/oembed, answered from publish.x.com): the post's words
 *   exactly (the blockquote's paragraph: <br> a line break, entities decoded, emoji kept), the
 *   author's name and handle, and the date link's text.
 * - X's official embed page (platform.twitter.com/embed/Tweet.html), loaded in headless Chromium:
 *   the post data that page fetches for itself gives the profile picture and its shape, the
 *   verified check, the first photo, the time posted and the short form X shows for each link.
 * Nothing else is read: no x.com pages, no cookies, no other client, no retry after a refusal.
 * Shown as on X: links, hashtags and mentions in X's blue, a link in the short form X shows, and
 * the photo link X never shows dropped. The words themselves are never changed or retyped.
 *
 * The card is HTML drawn by code (pictures and fonts inline, nothing loaded from the network),
 * rendered at 2× to `<outDir>/assets/<element>.png` with rounded corners on a transparent ground.
 * After rendering, the card's words are read back and must equal X's, or the row takes its fallback.
 * X gives no post (deleted, protected, unreachable) or the how has no status link: fallbackAsset,
 * so the composer draws the row's written fallback.
 */
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import type { Browser } from 'playwright';

import { fallbackAsset, imageSize, safeName, stubPng } from './images';
import type { MadeAsset } from './post-types';
import type { AssetRow } from './types';

// ---------- what X gives ----------

/** One post on X, as the card draws it. */
export interface XPost {
  /** The post's link (https://x.com/<handle>/status/<id>); the requested link when absent. */
  url?: string;
  /** The post's words exactly as X gives them: entities decoded, line breaks as \n, emoji kept; '' when the post is only a photo. */
  text: string;
  /** Runs of `text` X shows as links (links, hashtags, mentions), as [start, end) offsets into `text`. */
  links?: [number, number][];
  /** The author's display name. */
  name: string;
  /** The author's handle, without the @. */
  handle: string;
  /** The date line as drawn (X's form: 6:26 AM · Nov 22, 2026); '' when X gives none. */
  date: string;
  /** The check X's embed shows beside the name (gold for organisations, grey for governments); null when it shows none. */
  verified: 'blue' | 'gold' | 'grey' | null;
  /** The author's profile picture; null when X's embed gave none. */
  avatarUrl: string | null;
  /** X draws an organisation's picture as a rounded square; circle by default. */
  avatarShape?: 'circle' | 'square';
  /** The post's first photo; null when it has none the card may show. */
  photoUrl: string | null;
  /** Short lines on what the card leaves out (a video, the post it quotes, details the embed page did not give). */
  notes?: string[];
}

export type XPostAnswer = XPost | { problem: string };

/** Every live call an X card makes. liveXCardDeps reads X's public embed services; stubXCardDeps for tests and stub runs. */
export interface XCardDeps {
  /** 'live' or 'stub'. */
  label: string;
  /** The post at an X status link; `problem` when X gives none (deleted, protected, unreachable). */
  fetchPost(url: string, o: { browser: () => Promise<Browser> }): Promise<XPostAnswer>;
  /** The bytes at an image URL; null when they can't be read. */
  fetchImage(url: string): Promise<Buffer | null>;
}

// ---------- the how ----------

export interface XStatusLink {
  /** https://x.com/<handle>/status/<id>, or https://x.com/i/status/<id> when the link names no handle. */
  url: string;
  id: string;
  handle: string | null;
  /** The whole link as written in how (query and all). */
  raw: string;
}

// x.com or twitter.com (www., mobile., m.), a handle or i/ or i/web/, then status/<id>; never inside
// another host such as fixupx.com.
const X_STATUS = /(?:https?:\/\/)?(?<![\w.@-])(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com\/(?:#!\/)?(?:(i)(?:\/web)?|([A-Za-z0-9_]{1,15}))\/status(?:es)?\/(\d{1,25})/i;

/** The first x.com or twitter.com status link in `how`; null when there is none. */
export function xStatusLink(how: string): XStatusLink | null {
  const m = X_STATUS.exec(how);
  if (!m) return null;
  const handle = m[1] ? null : m[2]!;
  const id = m[3]!;
  const rest = how.slice(m.index);
  const end = rest.search(/\s/);
  return { url: handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/status/${id}`, id, handle, raw: end < 0 ? rest : rest.slice(0, end) };
}

/** 'dark' when the words around the link say dark; light otherwise. */
export function xCardTheme(how: string, link: XStatusLink | null = xStatusLink(how)): 'light' | 'dark' {
  return /\bdark\b/i.test(link ? how.replace(link.raw, ' ') : how) ? 'dark' : 'light';
}

// ---------- reading X's answers ----------

const NAMED = new Map<string, string>(
  Object.entries({
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…',
    lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«',
    raquo: '»', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', deg: '°',
    times: '×', divide: '÷', plusmn: '±', minus: '−', frac12: '½', frac14: '¼', frac34: '¾',
    euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', iexcl: '¡',
    iquest: '¿', shy: '­', zwj: '‍', zwnj: '‌', lrm: '‎', rlm: '‏', thinsp: ' ',
    ensp: ' ', emsp: ' ', larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥',
  }),
);

/** HTML entities decoded: named, decimal and hex; an emoji written as two surrogate entities becomes one character. Unknown ones stay as written. */
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED.get(name) ?? all;
    const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex!, 16);
    if (!code || code > 0x10ffff) return all;
    return code >= 0xd800 && code <= 0xdfff ? String.fromCharCode(code) : String.fromCodePoint(code);
  });
}

/** A run of the post's words; `href` is set inside a link. */
interface Run {
  text: string;
  href: string | null;
}

/** The oEmbed blockquote's paragraph as runs: <br> a line break, tags dropped, entities decoded. */
function runsOf(inner: string): Run[] {
  const runs: Run[] = [];
  let href: string | null = null;
  const push = (text: string) => {
    const last = runs[runs.length - 1];
    if (last && last.href === href) last.text += text;
    else runs.push({ text, href });
  };
  // The blockquote is HTML: <br> is the line break; a raw line end is only markup spacing.
  const src = inner.replace(/(<br\s*\/?>)[ \t]*\r?\n/gi, '$1').replace(/\r?\n/g, ' ');
  for (const m of src.matchAll(/<[^>]*>|[^<]+|</g)) {
    const tok = m[0];
    if (tok.length > 1 && tok.startsWith('<')) {
      if (/^<br\b/i.test(tok)) push('\n');
      else if (/^<a\b/i.test(tok)) href = decodeEntities(/\bhref\s*=\s*"([^"]*)"/i.exec(tok)?.[1] ?? '') || '#';
      else if (/^<\/a\s*>/i.test(tok)) href = null;
      continue;
    }
    push(decodeEntities(tok));
  }
  return runs;
}

/** What the oEmbed answer holds. */
export interface OembedPost {
  url: string | null;
  name: string;
  handle: string | null;
  runs: Run[];
  /** The date link's text, as X wrote it. */
  date: string;
}

const handleIn = (url: string) => /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?(?:[?#]|$)/i.exec(url.trim())?.[1] ?? null;

/** X's oEmbed JSON read; null when it holds no post paragraph. */
export function parseOembed(json: unknown): OembedPost | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as { url?: unknown; author_name?: unknown; author_url?: unknown; html?: unknown };
  const html = typeof j.html === 'string' ? j.html : '';
  const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  if (!p) return null;
  const after = html.slice(p.index + p[0].length);
  const authorLine = decodeEntities(after.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');
  const name = typeof j.author_name === 'string' && j.author_name.trim() ? j.author_name.trim() : (/^\s*—\s*(.*?)\s*\(@/.exec(authorLine)?.[1] ?? '').trim();
  return {
    url: typeof j.url === 'string' ? j.url : null,
    name,
    handle: (typeof j.author_url === 'string' ? handleIn(j.author_url) : null) ?? /\(@([A-Za-z0-9_]{1,15})\)/.exec(authorLine)?.[1] ?? null,
    runs: runsOf(p[1]!),
    date: decodeEntities(/<a\b[^>]*>([^<]*)<\/a>\s*<\/blockquote>/i.exec(after)?.[1] ?? '').trim(),
  };
}

/** The fields of the embed page's own post data the card uses. */
export interface EmbedTweet {
  __typename?: string;
  id_str?: string;
  created_at?: string;
  possibly_sensitive?: boolean;
  in_reply_to_screen_name?: string;
  user?: { name?: string; screen_name?: string; profile_image_url_https?: string; profile_image_shape?: string; is_blue_verified?: boolean; verified?: boolean; verified_type?: string };
  entities?: { urls?: { url?: string; display_url?: string; expanded_url?: string }[]; media?: { url?: string }[] };
  mediaDetails?: { type?: string; media_url_https?: string }[];
  quoted_tweet?: { id_str?: string };
}

const bare = (u: string) => u.trim().replace(/^https?:\/\//i, '');

/**
 * The words as X shows them: the photo link X never shows is dropped, and so is the link to a
 * quoted post; a t.co link shows in its short form (from the embed page's data). Leading and
 * trailing spacing is trimmed (a dropped link leaves its space behind).
 */
function shownText(runs: Run[], tweet: EmbedTweet | null): { text: string; links: [number, number][]; droppedMedia: boolean; droppedQuote: boolean } {
  type UrlEntity = NonNullable<NonNullable<EmbedTweet['entities']>['urls']>[number];
  const urls = new Map<string, UrlEntity>((tweet?.entities?.urls ?? []).filter((u) => u.url).map((u): [string, UrlEntity] => [bare(u.url!), u]));
  const media = new Set((tweet?.entities?.media ?? []).map((m) => bare(m.url ?? '')).filter(Boolean));
  const quoteId = /^\d+$/.test(tweet?.quoted_tweet?.id_str ?? '') ? tweet!.quoted_tweet!.id_str! : null;
  let text = '';
  let droppedMedia = false;
  let droppedQuote = false;
  const links: [number, number][] = [];
  for (const r of runs) {
    let t = r.text;
    if (r.href !== null) {
      const shown = t.trim();
      if (/^(?:https?:\/\/)?pic\.(?:twitter|x)\.com\//i.test(shown) || media.has(bare(r.href)) || media.has(bare(shown))) {
        droppedMedia = true;
        continue;
      }
      const ent = urls.get(bare(r.href)) ?? urls.get(bare(shown));
      if (quoteId && ent?.expanded_url && new RegExp(`/status(?:es)?/${quoteId}(?:[/?#]|$)`).test(ent.expanded_url)) {
        droppedQuote = true;
        continue;
      }
      if (ent?.display_url && /^(?:https?:\/\/)?t\.co\//i.test(shown)) t = t.replace(shown, ent.display_url);
      if (t) links.push([text.length, text.length + t.length]);
    }
    text += t;
  }
  const lead = text.length - text.trimStart().length;
  const out = text.trim();
  return {
    text: out,
    links: links.map(([a, b]) => [Math.max(0, a - lead), Math.min(out.length, b - lead)] as [number, number]).filter(([a, b]) => b > a),
    droppedMedia,
    droppedQuote,
  };
}

/** The time zone of the date line. */
export const X_CARD_TIME_ZONE = 'America/New_York';

/** X's date line for a moment: 6:26 AM · Nov 22, 2026 (in X_CARD_TIME_ZONE); '' when it isn't a date. */
export function xDateLine(iso: string, timeZone: string = X_CARD_TIME_ZONE): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  const day = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(d);
  return `${time} · ${day}`.replace(/[  ]/g, ' ');
}

const badgeOf = (u: EmbedTweet['user']): XPost['verified'] =>
  !u ? null : u.verified_type === 'Business' ? 'gold' : u.verified_type === 'Government' ? 'grey' : u.is_blue_verified || u.verified ? 'blue' : null;

/** X's large size of a post photo (pbs.twimg.com/media/<id>.<ext> → ?format=<ext>&name=large). */
function largePhoto(url: string): string {
  const m = /^(https:\/\/pbs\.twimg\.com\/media\/[\w-]+)\.(jpe?g|png|webp)$/i.exec(url);
  if (!m) return url;
  const ext = m[2]!.toLowerCase();
  return `${m[1]}?format=${ext === 'jpeg' ? 'jpg' : ext}&name=large`;
}

/** A profile picture's sizes to try, largest first (pbs.twimg.com's _normal → _400x400). */
export function avatarSizes(url: string): string[] {
  const m = /^(https:\/\/pbs\.twimg\.com\/(?:profile_images|default_profile_images)\/.+?)_(?:normal|bigger|mini|x96|200x200|400x400)(\.[A-Za-z]+)$/.exec(url);
  return m ? [...new Set([`${m[1]}_400x400${m[2]}`, url])] : [url];
}

/** One post from X's two answers: the oEmbed JSON (words, name, handle, date) and the embed page's data (null when it gave none). */
export function xPostFrom(o: { link: XStatusLink; oembed: unknown; tweet: EmbedTweet | null }): XPostAnswer {
  const post = parseOembed(o.oembed);
  if (!post) return { problem: "X's embed answer held no post" };
  const tweet = o.tweet && o.tweet.id_str === o.link.id && o.tweet.user ? o.tweet : null;
  const user = tweet?.user;
  const handle = post.handle ?? user?.screen_name ?? o.link.handle;
  if (!handle) return { problem: "X's embed answer named no author" };
  const shown = shownText(post.runs, tweet);
  const notes: string[] = [];
  const media = tweet?.mediaDetails ?? [];
  const photos = media.filter((m) => m.type === 'photo' && m.media_url_https);
  let photoUrl: string | null = null;
  if (photos.length && tweet?.possibly_sensitive) notes.push('X marks its media sensitive, so the photo is left out');
  else if (photos.length) {
    photoUrl = largePhoto(photos[0]!.media_url_https!);
    if (photos.length > 1) notes.push(`only the first of its ${photos.length} photos is drawn`);
  }
  const moving = media.find((m) => m.type === 'video' || m.type === 'animated_gif');
  if (moving) notes.push(`its ${moving.type === 'video' ? 'video' : 'GIF'} is not drawn`);
  if (!tweet) notes.push(`X's embed page gave no details (no profile picture, verified check${shown.droppedMedia ? ' or media' : ''})`);
  if (shown.droppedQuote || tweet?.quoted_tweet) notes.push('the post it quotes is not drawn');
  if (tweet?.in_reply_to_screen_name) notes.push(`it replies to @${tweet.in_reply_to_screen_name}, whose post is not drawn`);
  return {
    url: `https://x.com/${handle}/status/${o.link.id}`,
    text: shown.text,
    links: shown.links,
    name: post.name || user?.name?.trim() || handle,
    handle,
    date: (tweet?.created_at ? xDateLine(tweet.created_at) : '') || post.date,
    verified: badgeOf(user),
    avatarUrl: user?.profile_image_url_https ?? null,
    avatarShape: user?.profile_image_shape === 'Square' ? 'square' : 'circle',
    photoUrl,
    notes,
  };
}

// ---------- live deps ----------

const OEMBED_URL = 'https://publish.twitter.com/oembed';
const EMBED_PAGE = 'https://platform.twitter.com/embed/Tweet.html';
/** The post data X's embed page fetches for itself. */
const EMBED_DATA = 'https://cdn.syndication.twimg.com/tweet-result';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const errLine = (err: unknown) => (err instanceof Error ? err.message.split('\n')[0]! : String(err)).slice(0, 200);

/**
 * X's official embed page for one post, in a fresh context (no cookies), loading only its own page,
 * scripts and data (no pictures, fonts or tracking pings): the post data it fetches for itself.
 * Null when that data does not come.
 */
async function embedTweet(browser: Browser, id: string, timeoutMs: number): Promise<EmbedTweet | null> {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => {
      const req = route.request();
      return ['image', 'media', 'font'].includes(req.resourceType()) || /\/i\/jot\b/.test(req.url()) ? route.abort() : route.continue();
    });
    const answer = page.waitForResponse((r) => r.url().startsWith(EMBED_DATA) && r.request().method() === 'GET', { timeout: timeoutMs }).catch(() => null);
    await page.goto(`${EMBED_PAGE}?id=${id}&dnt=true`, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    const res = await answer;
    if (!res?.ok()) return null;
    const json = (await res.json().catch(() => null)) as EmbedTweet | null;
    return json && json.id_str === id ? json : null;
  } finally {
    await context.close().catch(() => undefined);
  }
}

/**
 * The live deps: X's oEmbed service by plain HTTP GET, X's official embed page in the run's headless
 * Chromium, and the pictures from X's image host. One try each; a refusal is the answer.
 */
export function liveXCardDeps(o: { http?: typeof fetch; timeoutMs?: number } = {}): XCardDeps {
  const http = o.http ?? fetch;
  const timeoutMs = o.timeoutMs ?? 20_000;
  return {
    label: 'live',
    async fetchPost(url, { browser }) {
      const link = xStatusLink(url);
      if (!link) return { problem: 'not an x.com or twitter.com status link' };
      let oembed: unknown;
      try {
        const res = await http(`${OEMBED_URL}?url=${encodeURIComponent(link.url)}&omit_script=1&dnt=true`, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
        if (res.status === 404) return { problem: "X's embed service has no public post at this link (deleted, protected or never posted)" };
        if (!res.ok) return { problem: `X's embed service answered HTTP ${res.status}` };
        oembed = await res.json();
      } catch (err) {
        return { problem: `X's embed service could not be read (${errLine(err)})` };
      }
      let tweet: EmbedTweet | null = null;
      try {
        tweet = await embedTweet(await browser(), link.id, timeoutMs);
      } catch {
        tweet = null; // the card still draws from the oEmbed answer; xPostFrom notes what is missing
      }
      return xPostFrom({ link, oembed, tweet });
    },
    async fetchImage(url) {
      try {
        const res = await http(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
        if (!res.ok || !(res.headers.get('content-type') ?? 'image/').startsWith('image/')) return null;
        const bytes = Buffer.from(await res.arrayBuffer());
        return bytes.length && bytes.length <= MAX_IMAGE_BYTES ? bytes : null;
      } catch {
        return null;
      }
    },
  };
}

// ---------- stub deps ----------

const STUB_TEXT = 'A stub post on X & its "words".\n\nA second paragraph, with #hashtag.';

/** The stub's post: every field a live post has, a link run on its hashtag, a stub avatar and no photo. */
export const STUB_X_POST: XPost = {
  text: STUB_TEXT,
  links: [[STUB_TEXT.indexOf('#hashtag'), STUB_TEXT.indexOf('#hashtag') + '#hashtag'.length]],
  name: 'Stub Author',
  handle: 'stubauthor',
  date: '9:41 AM · Dec 7, 2026',
  verified: 'blue',
  avatarUrl: 'stub://avatar',
  avatarShape: 'circle',
  photoUrl: null,
  notes: [],
};

export interface StubXCardOptions {
  /** Fields that replace the stub post's (photoUrl 'stub://photo' gives a photo). */
  post?: Partial<XPost>;
  /** Set: X gives no post, with this problem (deleted, protected, unreachable). */
  problem?: string;
  /** False: every image download fails (no avatar, no photo). */
  images?: boolean;
}

/** Offline X card deps: a canned post, plain PNGs for its pictures. Nothing leaves the process. */
export function stubXCardDeps(opt: StubXCardOptions = {}): XCardDeps {
  return {
    label: 'stub',
    fetchPost: async (url) => (opt.problem ? { problem: opt.problem } : { ...STUB_X_POST, url: xStatusLink(url)?.url ?? url, ...opt.post }),
    fetchImage: async (url) => {
      if (opt.images === false || !url.startsWith('stub://')) return null;
      return url.includes('photo') ? stubPng(1200, 800, [40, 70, 110]) : stubPng(400, 400, [255, 94, 26]);
    },
  };
}

// ---------- the card ----------

/** The card's CSS width; rendered at X_CARD_SCALE, so the PNG is 1100 px wide. */
export const X_CARD_CSS_W = 550;
export const X_CARD_SCALE = 2;
const VIEW_W = X_CARD_CSS_W + 50;
/** A photo shows at its own shape, between 2:1 wide and 4:5 tall (cropped from the middle past that). */
const PHOTO_MIN_RATIO = 0.5;
const PHOTO_MAX_RATIO = 1.25;

const THEMES = {
  light: { bg: '#FFFFFF', ink: '#0F1419', meta: '#536471', line: '#CFD9DE', blank: '#E1E8ED', blankInk: '#536471' },
  dark: { bg: '#000000', ink: '#E7E9EA', meta: '#71767B', line: '#2F3336', blank: '#333639', blankInk: '#E7E9EA' },
} as const;
const LINK_BLUE = '#1D9BF0';

// X's verified badge (its embed's icon-verified path, viewBox 0 0 22 22); the check is cut out, so the card shows through.
const BADGE_PATH =
  'M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z';

function badgeSvg(kind: NonNullable<XPost['verified']>): string {
  const gold = '<defs><linearGradient id="xg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F4E72A"/><stop offset=".55" stop-color="#E2B719"/><stop offset="1" stop-color="#CD8105"/></linearGradient></defs>';
  const fill = kind === 'gold' ? 'url(#xg)' : kind === 'grey' ? '#829AAB' : LINK_BLUE;
  return `<svg class="badge" viewBox="0 0 22 22" aria-label="Verified account" role="img">${kind === 'gold' ? gold : ''}<path fill="${fill}" d="${BADGE_PATH}"/></svg>`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The first letter or digit of the name (else the handle), upper-cased; '?' when neither has one. */
export function initialOf(name: string, handle: string): string {
  for (const s of [name, handle]) {
    const m = /[\p{L}\p{N}]/u.exec(s);
    if (m) return m[0].toLocaleUpperCase();
  }
  return '?';
}

/** The words as HTML: link runs in X's blue, everything else as it is (line breaks kept by white-space). */
function wordsHtml(text: string, links: [number, number][]): string {
  const runs = links.filter(([a, b]) => a >= 0 && b <= text.length && b > a).sort((x, y) => x[0] - y[0]);
  let html = '';
  let at = 0;
  for (const [a, b] of runs) {
    if (a < at) continue;
    html += esc(text.slice(at, a)) + `<span class="l">${esc(text.slice(a, b))}</span>`;
    at = b;
  }
  return html + esc(text.slice(at));
}

/** A picture inlined in the card. */
export interface XCardPicture {
  src: string;
  width: number;
  height: number;
}

/** The card's page: one #card holding the avatar, name, check, handle, words, photo and date line. */
export function xCardHtml(o: { post: XPost; theme: 'light' | 'dark'; avatar: string | null; photo: XCardPicture | null; fontCss?: string }): string {
  const { post } = o;
  const t = THEMES[o.theme];
  const shape = post.avatarShape === 'square' ? ' square' : '';
  const avatar = o.avatar
    ? `<div class="avatar${shape}"><img src="${o.avatar}" alt=""></div>`
    : `<div class="avatar${shape}" data-initial><span class="initial">${esc(initialOf(post.name, post.handle))}</span></div>`;
  const words = post.text ? `<div class="text" dir="auto" data-x-text>${wordsHtml(post.text, post.links ?? [])}</div>` : '';
  const ratio = o.photo ? Math.min(PHOTO_MAX_RATIO, Math.max(PHOTO_MIN_RATIO, o.photo.height / o.photo.width)) : 1;
  const photo = o.photo ? `<div class="photo" style="aspect-ratio: 1 / ${ratio.toFixed(4)}"><img src="${o.photo.src}" alt=""></div>` : '';
  const date = post.date ? `<div class="date">${esc(post.date)}</div>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${o.fontCss ?? ''}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: transparent; }
body { width: ${VIEW_W}px; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
#card { width: ${X_CARD_CSS_W}px; padding: 22px 24px 20px; border-radius: 22px; border: 1px solid ${t.line}; background: ${t.bg}; color: ${t.ink};
  font-family: -apple-system, BlinkMacSystemFont, 'X Card Roboto', Roboto, 'Segoe UI', Helvetica, Arial, sans-serif; }
.head { display: flex; align-items: center; gap: 14px; }
.avatar { flex: none; width: 56px; height: 56px; border-radius: 50%; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.avatar[data-initial] { background: ${t.blank}; }
.avatar.square { border-radius: 9px; }
.avatar img { display: block; width: 100%; height: 100%; object-fit: cover; }
.initial { font-size: 26px; line-height: 1; font-weight: 700; color: ${t.blankInk}; }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.name { display: flex; align-items: center; gap: 4px; min-width: 0; font-size: 21px; line-height: 26px; font-weight: 700; }
.name .n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.badge { flex: none; width: 23px; height: 23px; }
.handle { font-size: 20px; line-height: 25px; color: ${t.meta}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.text { margin-top: 16px; font-size: 24px; line-height: 33px; white-space: pre-wrap; overflow-wrap: anywhere; }
.text .l { color: ${LINK_BLUE}; }
.photo { margin-top: 16px; border-radius: 20px; overflow: hidden; border: 1px solid ${t.line}; }
.photo img { display: block; width: 100%; height: 100%; object-fit: cover; }
.date { margin-top: 18px; font-size: 20px; line-height: 25px; color: ${t.meta}; }
</style></head><body><div id="card"><div class="head">${avatar}<div class="who"><div class="name"><span class="n" dir="auto">${esc(post.name)}</span>${post.verified ? badgeSvg(post.verified) : ''}</div><div class="handle">@${esc(post.handle)}</div></div></div>${words}${photo}${date}</div></body></html>`;
}

// Roboto from the local design fonts, inlined: the face the card falls to where the system font
// isn't Apple's (the Linux worker). Read once per process.
const ROBOTO_DIR = 'explainers/design/fonts';
let fontCss: Promise<string> | null = null;
function cardFonts(): Promise<string> {
  fontCss ??= (async () => {
    const faces: string[] = [];
    for (const w of [400, 700]) {
      const bytes = await readFile(path.join(process.cwd(), ROBOTO_DIR, `Roboto-${w}.woff2`)).catch(() => null);
      if (bytes) faces.push(`@font-face { font-family: 'X Card Roboto'; font-weight: ${w}; font-style: normal; font-display: block; src: url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2'); }`);
    }
    return faces.join('\n');
  })();
  return fontCss;
}

/** A profile picture as a square PNG data URI; null when the bytes are not a picture. */
async function avatarUri(bytes: Buffer): Promise<string | null> {
  try {
    const sharp = (await import('sharp')).default;
    const png = await sharp(bytes).rotate().resize(240, 240, { fit: 'cover' }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    return null;
  }
}

/** A post photo as a JPEG data URI at most 1200 px wide, on the card's ground; null when the bytes are not a picture. */
async function photoPicture(bytes: Buffer, ground: string): Promise<XCardPicture | null> {
  try {
    const sharp = (await import('sharp')).default;
    const { data, info } = await sharp(bytes).rotate().flatten({ background: ground }).resize({ width: 1200, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
    return info.width && info.height ? { src: `data:image/jpeg;base64,${data.toString('base64')}`, width: info.width, height: info.height } : null;
  } catch {
    return null;
  }
}

/** The card's page rendered at 2× to `out`, cropped to the card; returns its size and the words read back from the page. */
async function renderCard(browser: Browser, html: string, out: string): Promise<{ width: number; height: number; words: string | null }> {
  const page = await browser.newPage({ viewport: { width: VIEW_W, height: 900 }, deviceScaleFactor: X_CARD_SCALE });
  try {
    // Pictures and fonts are inline: the card loads nothing from the network.
    await page.route(/^https?:\/\//i, (route) => route.abort());
    await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
    const state = (await page.evaluate(
      `document.fonts.ready
        .then(() => Promise.all(Array.from(document.images).map((i) => i.decode().catch(() => undefined))))
        .then(() => ({ height: document.getElementById('card').getBoundingClientRect().height, broken: Array.from(document.images).filter((i) => !i.naturalWidth).length }))`,
    )) as { height: number; broken: number };
    if (state.broken) throw new Error(`${state.broken} picture(s) on the card did not load`);
    await page.setViewportSize({ width: VIEW_W, height: Math.ceil(state.height) + 40 });
    const words = (await page.evaluate(`(() => { const t = document.querySelector('[data-x-text]'); return t ? t.textContent : null; })()`)) as string | null;
    await mkdir(path.dirname(out), { recursive: true });
    const png = await page.locator('#card').screenshot({ path: out, omitBackground: true, animations: 'disabled' });
    const size = imageSize(png);
    if (!size) throw new Error('the rendered card is not a PNG');
    return { ...size, words };
  } finally {
    await page.close().catch(() => undefined);
  }
}

// ---------- the maker ----------

/**
 * One X post card for an asset row: the post at the status link in `how`, drawn light (or dark when
 * `how` says dark) to `<outDir>/assets/<element>.png`. Free. Any miss gives fallbackAsset with the
 * reason, so the composer draws the row's written fallback.
 */
export async function xPostCard(o: { row: AssetRow; outDir: string; browser: () => Promise<Browser>; deps?: XCardDeps }): Promise<MadeAsset> {
  const { row } = o;
  const link = xStatusLink(row.how);
  if (!link) return fallbackAsset(row, "an X post card row needs the post's x.com or twitter.com status link in how");
  const theme = xCardTheme(row.how, link);
  const deps = o.deps ?? liveXCardDeps();

  let answer: XPostAnswer;
  try {
    answer = await deps.fetchPost(link.url, { browser: o.browser });
  } catch (err) {
    return fallbackAsset(row, `X's embed could not be read for ${link.url} (${errLine(err)})`);
  }
  if ('problem' in answer) return fallbackAsset(row, `X gave no post for ${link.url}: ${answer.problem}`);
  const text = answer.text.replace(/\r\n?/g, '\n');
  // Line ends as the page keeps them; link runs hold only while the offsets still fit the words.
  const post: XPost = { ...answer, text: text.trim() ? text : '', links: text === answer.text ? answer.links : [] };
  const notes = [...(post.notes ?? [])];

  let avatar: string | null = null;
  for (const url of post.avatarUrl ? avatarSizes(post.avatarUrl) : []) {
    const bytes = await deps.fetchImage(url);
    avatar = bytes ? await avatarUri(bytes) : null;
    if (avatar) break;
  }
  let photo: XCardPicture | null = null;
  if (post.photoUrl) {
    const bytes = await deps.fetchImage(post.photoUrl);
    photo = bytes ? await photoPicture(bytes, THEMES[theme].bg) : null;
    if (!photo) notes.push('its photo could not be downloaded, so it is left out');
  }
  if (!post.text && !photo) return fallbackAsset(row, `the post at ${link.url} has no words or photo a card can show${notes.length ? ` (${notes.join('; ')})` : ''}`);

  const out = path.join(path.resolve(o.outDir), 'assets', `${safeName(row.element)}.png`);
  let shot: Awaited<ReturnType<typeof renderCard>>;
  try {
    shot = await renderCard(await o.browser(), xCardHtml({ post, theme, avatar, photo, fontCss: await cardFonts() }), out);
  } catch (err) {
    await rm(out, { force: true }).catch(() => undefined);
    return fallbackAsset(row, `the X post card did not render (${errLine(err)})`);
  }
  // Code holds the card to X's words: what the page shows must be exactly what X gave.
  if ((shot.words ?? '') !== post.text) {
    await rm(out, { force: true }).catch(() => undefined);
    return fallbackAsset(row, "the card's words did not match X's after rendering");
  }
  const who = avatar ? 'avatar from X' : `avatar is the name's initial (${post.avatarUrl ? "X's picture would not load" : 'X gave no picture'})`;
  const note = [`X post card from X's embed: @${post.handle}`, post.date || 'no date', theme, who, ...(photo ? ['with its photo'] : [])].join(', ') + (notes.length ? `; ${notes.join('; ')}` : '');
  return { element: row.element, tool: row.tool, status: 'ready', file: out, width: shot.width, height: shot.height, note, frame: null, source: post.url ?? link.url, costUsd: 0 };
}
