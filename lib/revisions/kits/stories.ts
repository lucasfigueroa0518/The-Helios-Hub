/**
 * The Morning Download kit (vertical `stories`): the revision agent's tools on a Morning Download set.
 * Contract: planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md §4.
 *
 * The recipe is the set and its frames (kits/stories/recipe.ts). Change tools write it at once, guarded; `render`
 * runs the downstream steps (the opener's story count and photo peek follow the story frames, the set payload's
 * headlines and photo log follow the frames) and redraws what changed, a band-clip frame as its MP4.
 *
 * Reused, not rewritten: the news writer and its fact check, the news photo finder and band fit, the video finder
 * and band clip store, the Stories renderer and the frame MP4 composer, the set's un-approve (all behind deps).
 * Stories have no Instagram caption or hashtags (an outside limit, COVERAGE.md), no voice and no music.
 */
import { randomUUID } from 'node:crypto';

import type { Query } from '@/lib/social/store/pg';
import { BACKDROPS, framePhoto, type Backdrop, type FrameData, type OpenerData, type Photo, type SourceTag, type StoryData, type StoryVideo } from '@/lib/stories/render/types';
import type { PhotoStory } from '@/lib/news-photos/candidates';

import type { CheckResult, KitCtx, RevisionKit, SetAside, Target, ToolResult, Touched } from '../kit';
import { htmlText } from '../toolbox/engines/designer';
import { adapterElementOf, bad, createKit, errText, failed, isResult, metered, notFor, notFound, withHtml, type Change, type Metered, type TypeAdapter } from '../toolbox';
import { withThemeFollows } from '../toolbox/theme-follows';

import { ANY, DESIGN_ESTIMATE_USD, handEditedOver, idsToRedraw, redrawStills, saveRender, signAll, storiesBase, storiesDesigner, storiesField, storiesTarget } from './stories/common';
import type { MdIdea, MdSource, StoriesKitDeps } from './stories/deps';
import { designedFrameField, STORIES_HTML_DESIGN_SYSTEM, storiesHtmlStore } from './stories/html-store';
import { liveStoriesKitDeps } from './stories/live';
import { livePhotoRoute } from '../toolbox/engines/bank-then-search';
import { liveImageMaker, makeImageFor, MADE_IMAGE_USD } from '../toolbox/engines/made-image';
import {
  asBool,
  asFocus,
  asNumber,
  asText,
  clone,
  elementOf,
  field,
  frameOf,
  handEditedHtml,
  lockSent,
  readRecipe,
  renumber,
  sentReason,
  setIdOf,
  splitPath,
  syncPhoto,
  type ElementDef,
  type FieldDef,
  type FrameRec,
  type SetRecipe,
} from './stories/recipe';

export const STORIES_KIT_STAGE_TAGS = ['pick', 'write', 'ground', 'photo', 'backdrop', 'render'] as const;

/** The build's headline rule: one or two sentences, at most 260 characters. */
export const HEADLINE_MAX = 260;
export const MD_MIN_STORIES = 2;
export const MD_MAX_STORIES = 5;
const BODY_CHARS = 9000;
export const SOURCE_VERBS: SourceTag['verb'][] = ['via', 'reported by', 'from'];
export const LAYOUTS = ['photo', 'type'] as const;

/** Estimates (today's description, measured): one writer rewrite with its checks; one photo finder run; one clip find. */
export const MD_WRITE_USD = 0.12;
export const MD_FIND_PHOTO_USD = 0.1;
export const MD_FIND_CLIP_USD = 0.15;
export const MD_SWAP_USD = MD_WRITE_USD + MD_FIND_PHOTO_USD;

/** The build's sentence rule (lib/stories/build/common.ts sentenceCount). */
export function sentenceCount(text: string): number {
  return text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“$])/).filter((s) => !/\b(Gov|Sen|Rep|Dr|Mr|Mrs|Ms|St|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|U\.S|Inc|Corp|No)\.$/.test(s.trim())).length;
}

type MdStory = { key: string; headline: string; url: string; source: string; angle?: string };
type LogEntry = { frame: string; picked?: string; steps?: string[] };

const storiesOf = (r: SetRecipe): MdStory[] => (Array.isArray(r.set.payload.stories) ? (r.set.payload.stories as MdStory[]) : []);
const storyFrames = (r: SetRecipe) => r.frames.filter((f) => f.role === 'story');
const storyIndex = (r: SetRecipe, f: FrameRec) => storyFrames(r).findIndex((x) => x.id === f.id);
const photoUrls = (p: Photo | null | undefined): string[] => [p?.src, p?.sourceUrl].filter((u): u is string => Boolean(u));
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

function labelOf(r: SetRecipe, f: FrameRec): string {
  if (f.role === 'story') {
    const n = storyIndex(r, f) + 1;
    return `Frame ${f.seq} of ${r.frames.length}: story ${n} (shows ${String(n).padStart(2, '0')} / ${String(storyFrames(r).length).padStart(2, '0')})`;
  }
  return `Frame ${f.seq} of ${r.frames.length}: ${f.role}`;
}

/** A frame's name in the build's photo log: 'opener', 'story 1', … */
function logLabel(r: SetRecipe, f: FrameRec): string {
  if (f.role === 'opener') return 'opener';
  if (f.role === 'story') return `story ${storyIndex(r, f) + 1}`;
  return `${f.role} ${f.seq}`;
}

function wordsOf(f: FrameRec): string {
  const d = f.copy;
  if (d.role === 'story') return `${d.headline} (${d.source.verb} ${d.source.name})`;
  if (d.role === 'opener') return `${d.date}; ${(d.promise ?? []).join(' / ')}`;
  return f.role;
}

// ── Fields (every stored thing a person can change; D1) ────────────────────────────────────────────────────────────

function put(r: SetRecipe, f: FrameRec, edit: (copy: Record<string, unknown>) => string | null): string | null {
  const copy = clone(f.copy) as unknown as Record<string, unknown>;
  const why = edit(copy);
  if (why) return why;
  const i = r.frames.findIndex((x) => x.id === f.id);
  r.frames[i] = syncPhoto({ ...r.frames[i]!, copy: copy as unknown as FrameData });
  return null;
}

function frameFields(r: SetRecipe, f: FrameRec): FieldDef[] {
  const p = `frames/${f.seq}`;
  const el = elementOf(f);
  const out: FieldDef[] = [
    field(`${p}/backdrop`, 'color', f.backdrop, el, 'look', (rr, v) => {
      const b = asText(v)?.toLowerCase();
      if (!b || !(BACKDROPS as readonly string[]).includes(b)) return `the backdrop is one of ${BACKDROPS.join(', ')}; a color outside them needs design`;
      const i = rr.frames.findIndex((x) => x.id === f.id);
      rr.frames[i] = { ...rr.frames[i]!, backdrop: b as FrameRec['backdrop'] };
      return null;
    }, { options: [...BACKDROPS] }),
  ];
  const d = f.copy;
  if (d.role === 'opener') {
    out.push(field(`${p}/date`, 'text', d.date, el, 'words', (rr, v) => put(rr, f, (c) => { const s = asText(v); if (!s) return 'a date line is text'; c.date = s; return null; }), { facts: true }));
    const lines = d.promise ?? [];
    for (let k = 0; k < 3; k++) {
      out.push(field(`${p}/promise/${k}`, 'text', lines[k] ?? '', el, 'words', (rr, v) => put(rr, f, (c) => {
        const s = asText(v);
        if (s === null) return 'a cover line is text';
        const now = [...((c.promise as string[] | undefined) ?? lines)];
        while (now.length < 3) now.push('');
        now[k] = s;
        c.promise = now;
        return null;
      }), { limit: 'one short line each; three lines' }));
    }
  }
  if (d.role === 'story') {
    out.push(
      field(`${p}/headline`, 'text', d.headline, el, 'words', (rr, v) => put(rr, f, (c) => { const s = asText(v); if (!s) return 'the headline is text'; c.headline = s; return null; }), { facts: true, limit: `one or two sentences, at most ${HEADLINE_MAX} characters` }),
      field(`${p}/source/verb`, 'enum', d.source.verb, el, 'words', (rr, v) => put(rr, f, (c) => {
        const s = asText(v)?.toLowerCase() as SourceTag['verb'] | undefined;
        if (!s || !SOURCE_VERBS.includes(s)) return `one of ${SOURCE_VERBS.join(', ')}`;
        c.source = { ...(c.source as SourceTag), verb: s };
        return null;
      }), { options: [...SOURCE_VERBS] }),
      field(`${p}/source/name`, 'text', d.source.name, el, 'words', (rr, v) => put(rr, f, (c) => { const s = asText(v); if (!s) return 'the outlet name is text'; c.source = { ...(c.source as SourceTag), name: s }; return null; }), { facts: true }),
      field(`${p}/layout`, 'enum', d.photo ? 'photo' : 'type', el, 'look', (rr, v) => put(rr, f, (c) => {
        const s = asText(v)?.toLowerCase();
        if (s === 'type') {
          if (!c.photo) return 'it is already a type frame';
          c.stashed_media = { photo: c.photo, ...(c.video ? { video: c.video } : {}) };
          delete c.photo;
          delete c.video;
          return null;
        }
        if (s === 'photo') {
          if (c.photo) return 'it already shows a photo';
          const st = c.stashed_media as { photo?: Photo; video?: StoryVideo } | undefined;
          if (!st?.photo) return 'it has no photo to show; use find for one';
          c.photo = st.photo;
          if (st.video) c.video = st.video;
          delete c.stashed_media;
          return null;
        }
        return 'photo or type';
      }), { options: [...LAYOUTS] }),
    );
    if (d.photo) {
      out.push(
        field(`${p}/photo/focus`, 'text', d.photo.focus ?? 'center', el, 'look', (rr, v) => put(rr, f, (c) => {
          const ph = c.photo as Photo;
          if (ph.kind === 'logo') return 'a logo is always shown whole';
          const fo = asFocus(v);
          if (!fo) return 'top, center, bottom, left, right, or {"x":0–1,"y":0–1}';
          c.photo = { ...ph, focus: fo };
          return null;
        }), { limit: 'top | center | bottom | left | right | {x,y} fractions' }),
        field(`${p}/photo/contained`, 'bool', Boolean(d.photo.contained), el, 'look', (rr, v) => put(rr, f, (c) => {
          const b = asBool(v);
          if (b === null) return 'true or false';
          c.photo = { ...(c.photo as Photo), contained: b };
          return null;
        })),
        field(`${p}/photo/credit`, 'text', d.photo.credit, el, 'words', (rr, v) => put(rr, f, (c) => { const s = asText(v); if (!s) return 'a credit is text'; c.photo = { ...(c.photo as Photo), credit: s }; return null; })),
      );
    }
    if (d.video) {
      out.push(
        field(`${p}/video/seconds`, 'number', d.video.seconds, el, 'timing', (rr, v) => put(rr, f, (c) => {
          const n = asNumber(v);
          const vid = c.video as StoryVideo & { full_seconds?: number };
          const most = vid.full_seconds ?? vid.seconds;
          if (n === null || n < 1 || n > most) return `between 1 and ${most} seconds (the stored clip's length)`;
          c.video = { ...vid, full_seconds: most, seconds: Math.round(n * 10) / 10 };
          return null;
        }), { limit: 'seconds, up to the stored clip' }),
        field(`${p}/video/volume_db`, 'number', (d.video as { volume_db?: number }).volume_db ?? 0, el, 'sound', (rr, v) => put(rr, f, (c) => {
          const n = asNumber(v);
          if (n === null || n < -60 || n > 12) return 'decibels from -60 to 12';
          c.video = { ...(c.video as StoryVideo), volume_db: n };
          return null;
        })),
      );
    }
  }
  return lockSent(out, f);
}

function elementsOf(r: SetRecipe): ElementDef[] {
  return r.frames.map((f) => ({ id: elementOf(f), kind: f.role, label: labelOf(r, f), fields: frameFields(r, f) }));
}

/**
 * A story frame's picture as the finders hand it over (not listed in read_post; find writes them): `photo` (a found or
 * given photo: the clip and any stashed media go), `video` (a band clip, after its poster as the photo) and
 * `photo_log` (one step appended to the build's photo log for this frame).
 */
function mediaField(r: SetRecipe, path: string): FieldDef | null {
  const keys = splitPath(path);
  if (keys[0] !== 'frames' || keys.length !== 3 || !['photo', 'video', 'photo_log'].includes(keys[2]!)) return null;
  const f = frameOf(r, `frames/${keys[1] ?? ''}`);
  if (!f || f.copy.role !== 'story') return null;
  const d = f.copy as StoryData;
  const p = `frames/${f.seq}/${keys[2]}`;
  const sent = sentReason(f);
  const base = { path: p, element: elementOf(f), what: 'media' as const, ...(sent ? { locked: sent } : {}) };
  if (keys[2] === 'photo') {
    return { ...base, kind: 'media', get: () => d.photo ?? null, apply: (rr, v) => put(rr, f, (c) => {
      const ph = v as Photo | null;
      if (!ph || typeof ph !== 'object' || !ph.src || !ph.credit?.trim()) return 'a photo with its src and credit; find fetches and fits one';
      c.photo = ph;
      delete c.video;
      delete c.stashed_media;
      return null;
    }) };
  }
  if (keys[2] === 'video') {
    return { ...base, ...ANY, get: () => d.video ?? null, apply: (rr, v) => put(rr, f, (c) => {
      const vid = v as StoryVideo | null;
      if (!vid || typeof vid !== 'object' || Array.isArray(vid)) return 'a stored band clip; find on a video path finds one';
      c.video = vid;
      return null;
    }) };
  }
  return { ...base, kind: 'text', get: () => undefined, apply: (rr, v) => {
    const step = String(v ?? '').trim();
    if (!step) return 'a photo log step is text';
    logStep(rr, rr.frames.find((x) => x.id === f.id)!, step);
    return null;
  } };
}

function logStep(r: SetRecipe, f: FrameRec, step: string): void {
  if (!Array.isArray(r.set.payload.photo_log)) r.set.payload.photo_log = [];
  const log = r.set.payload.photo_log as LogEntry[];
  const label = logLabel(r, f);
  const e = log.find((x) => x.frame === label);
  if (e) e.steps = [...(e.steps ?? []), step];
  else log.push({ frame: label, steps: [step] });
}

function relabelLog(r: SetRecipe, map: (label: string) => string) {
  if (!Array.isArray(r.set.payload.photo_log)) return;
  for (const e of r.set.payload.photo_log as LogEntry[]) e.frame = map(e.frame);
}

const replaceFrame = (r: SetRecipe, f: FrameRec, copy: FrameData) => {
  const i = r.frames.findIndex((x) => x.id === f.id);
  r.frames[i] = syncPhoto({ ...r.frames[i]!, copy });
};

/** The story frame a target names, or why a tool can't work on it. */
function storyFrame(r: SetRecipe, target: Target | undefined, tool: string): FrameRec | ToolResult {
  const f = frameOf(r, target);
  if (!f) return notFound(`${tool} needs a story frame as its target (a frame number, "story <n>" or an element id).`);
  if (f.copy.role !== 'story') return bad(`Frame ${f.seq} is the ${f.role}; ${tool} works on story frames.`);
  if (f.ig_container_id || f.ig_media_id) return failed(`Frame ${f.seq} has already gone to Instagram.`);
  return f;
}

// ── Downstream (G3): what follows from the story frames ────────────────────────────────────────────────────────────

/**
 * The opener (story count, the peek at each story's photo, the person's cover choice first) and the payload (each
 * story's headline, each photo-log entry's pick) as they follow from the frames now. Returns the frames it changed.
 */
export function deriveDownstream(r: SetRecipe): { next: SetRecipe; changed: Set<string> } {
  const next = clone(r);
  const changed = new Set<string>();
  const stories = storyFrames(next);
  for (const [i, f] of next.frames.entries()) {
    if (f.copy.role !== 'opener') continue;
    const o = f.copy as OpenerData & { cover_story?: string };
    let order = stories;
    if (o.cover_story) {
      const first = stories.find((s) => s.id === o.cover_story);
      if (first) order = [first, ...stories.filter((s) => s.id !== first.id)];
    }
    const peek = order.map((s) => (s.copy.role === 'story' ? (s.copy.photo ?? null) : null));
    const copy: OpenerData = { ...o, storyCount: stories.length, ...(o.peek !== undefined || peek.some(Boolean) ? { peek } : {}) };
    if (JSON.stringify(copy) !== JSON.stringify(o)) {
      next.frames[i] = syncPhoto({ ...f, copy });
      changed.add(f.id);
    }
  }
  const p = next.set.payload;
  if (Array.isArray(p.stories)) {
    const list = p.stories as MdStory[];
    stories.forEach((s, k) => {
      if (list[k] && s.copy.role === 'story') list[k] = { ...list[k]!, headline: s.copy.headline };
    });
  }
  if (Array.isArray(p.photo_log)) {
    for (const e of p.photo_log as LogEntry[]) {
      const f = next.frames.find((x) => logLabel(next, x) === e.frame);
      if (!f) continue;
      const ph = framePhoto(f.copy);
      const src = ph?.sourceUrl ?? ph?.src;
      if (src) e.picked = src;
      else delete e.picked;
    }
  }
  return { next, changed };
}

// ── The kit ────────────────────────────────────────────────────────────────────────────────────────────────────────

const GUIDE = {
  steps: [
    'A Morning Download set is an Instagram Story set about the day\'s AI news: an opener, two to five story frames, and a closer, each a 1080×1920 frame.',
    'The build picks the day\'s strongest stories from the pool, writes each frame\'s line with the news writer (a bold headline sentence, then a body sentence), checks every claim against the article (the fact check), and finds each story a photo with the news photo finder (the used-photo ledger keeps photos fresh) or a short band clip with the video finder. A photo is fitted to the frame\'s photo band; a clip is fitted to the band and plays in it, with its own sound.',
    'The opener shows the date, a three-line cover line and a blurred peek at each story\'s photo with the story count; it follows from the story frames. The closer is a fixed sign-off. Frames rotate backdrops.',
    'Render draws each changed frame with the Stories renderer (its code checks: fonts, images, text fit, safe zones, contrast), redraws the opener when the stories change, and makes a band-clip frame\'s MP4.',
    'Stories carry no Instagram caption, hashtags, voiceover or music.',
  ].join('\n'),
  design: [
    'The Helios design system: dark or brand backdrops (black, white, orange, green), Pragmatica Extended for the headline sentence, Roboto for the body and source line, orange and green as the only accents.',
    'Instagram\'s own controls cover the top 250 px and the bottom 340 px: nothing that must be read goes there.',
    'A story frame is a photo band over the top of the frame with the line under it, or the line alone (a type frame). The source line reads "via", "reported by" or "from" and the outlet. Photo credits sit small on the band.',
    'A custom design redraws the frame\'s whole HTML in place of its template (what it changes is replaced, never drawn twice): it keeps to these colors and fonts, the safe zones, and the frame\'s own grid, and never covers the line or the credit.',
  ].join('\n'),
  rules: [
    'Never bends: every claim in a story line must be supported by its article (the fact check); the outlet named is the story\'s source.',
    'House rules a person\'s edit may set aside (noted on the review screen): one or two sentences and at most 260 characters per line; two to five stories; no photo shown twice in a set or published in the last 20 days; logos are never cropped; the closer is last.',
    'A news frame shows a real photo or clip: no AI images on story frames, unless the person asks for one (generate sets the no-AI rule aside).',
  ].join('\n'),
  fields: [
    'Frames are addressed by number (frames/<n>/…), by "story <n>" (the n-th story frame, as it shows on screen), or by element id.',
    'Story frames: headline (the whole line), source/verb, source/name, layout (photo or type), photo/focus (crop), photo/contained (the photo sits whole in the band over its blur), photo/credit, and for a clip video/seconds and video/volume_db. A clip\'s fit in the band (crop, blur or vertical) is chosen when it is stored; find on its link stores it again. Every frame: backdrop.',
    'The opener: date and promise/0–2 (the three cover lines); its count and peek follow from the story frames, and arrange cover puts one story\'s photo first in the peek.',
    'Anything else stored on a frame: frames/<n>/copy/<key>. find takes search words (query: the photo bank, then the open archives), a link (url) or an attachment for a photo; a target path ending in video finds a clip. swap_item replaces one story frame\'s story.',
  ].join('\n'),
};

/** What the designer reads for a frame's HTML (edit_html, and design, which redraws the whole frame). */
const HTML_DESIGN_SYSTEM = `${STORIES_HTML_DESIGN_SYSTEM}\n${GUIDE.design}`;

/** What the Morning Download template restyles on a frame with its backdrop (StoryFrame's st-bd-<color>), for a color it has no line for. */
export const STORIES_BACKDROP_RESTYLES = 'its accent colors, logo treatment, and headline and arrow colors on that frame';
/**
 * Each backdrop's own styling, read off lib/stories/render/stories.css (.st-bd-<color>): the eyebrow (date line and small
 * labels), dots, arrows and link underline, accent words, the logo's ring and glow, the ground, the lead card's ring. Named
 * plainly so the checker expects them with the asked backdrop (revisions 22779ea3 and 8b2c76e6 called white's green date
 * line and ringless logo "unasked").
 */
export const STORIES_BACKDROP_STYLES: Record<Backdrop, string> = {
  white: 'dark text; the date line, small labels and icons in green; dots, arrows and the link underline in orange; accent words in the orange gradient; the logo with no white ring and a soft red glow; a light grid with a warm corner glow on the ground; the lead story card ringed orange',
  black: 'white text; the date line, small labels, icons, dots, arrows and the link underline in orange; accent words in the orange gradient; the logo with no ring and an orange glow; a charcoal ground under warm light; the lead story card ringed orange',
  orange: 'off-black text, date line, small labels and icons; dots, arrows and the link underline in white; accent words in white; the logo with a white ring; an orange ground; the lead story card ringed white',
  green: 'white text, date line, small labels, icons, dots, arrows, link underline and accent words; the logo with a white ring; a green ground; the lead story card ringed white',
};
export const storiesBackdropRestyles = (color: string): string => (STORIES_BACKDROP_STYLES as Record<string, string | undefined>)[color] ?? STORIES_BACKDROP_RESTYLES;
/** Each frame's backdrop, by element. */
const backdropsOf = (r: unknown) => new Map((r as SetRecipe).frames.map((f) => [elementOf(f), String(f.backdrop)] as const));
/** Each frame's name as the check sees it ("frame 1 (opener)"): element ids are not the frame labels on the pictures. */
const frameNamesOf = (r: unknown) => new Map((r as SetRecipe).frames.map((f) => [elementOf(f), `frame ${f.seq} (${f.role})`] as const));

/**
 * The opener follows the story frames (deriveDownstream, drawn by render): a tool result that leaves the opener due to
 * change names it as a follow-on, so the checker expects the opener's count, peek or cover to differ.
 */
function withOpenerFollows(kit: RevisionKit): RevisionKit {
  for (const [name, impl] of Object.entries(kit.tools)) {
    const run = impl.run.bind(impl) as (ctx: KitCtx, a: unknown) => Promise<ToolResult>;
    (impl as { run: typeof run }).run = async (ctx, a) => {
      const openerOf = (r: SetRecipe) => {
        const f = deriveDownstream(r).next.frames.find((x) => x.copy.role === 'opener');
        return f ? { id: f.id, copy: f.copy as OpenerData } : null;
      };
      const was = openerOf(ctx.post.recipe as SetRecipe);
      const res = await run(ctx, a);
      if (!res.ok || name === 'edit_html' || !was) return res;
      const now = openerOf(ctx.post.recipe as SetRecipe);
      if (!now || JSON.stringify(now.copy) === JSON.stringify(was.copy)) return res;
      const parts = [now.copy.storyCount !== was.copy.storyCount && 'the story count', JSON.stringify(now.copy.peek) !== JSON.stringify(was.copy.peek) && 'the photo peek'].filter(Boolean);
      const follow = { element: now.id, what: parts.length === 1 && parts[0] === 'the story count' ? 'words' as const : 'media' as const, why: `the opener follows the story frames (${parts.join(' and ') || 'its cover'} changes)` };
      return { ...res, follows: [...(res.follows ?? []), follow] };
    };
  }
  return kit;
}

export function createStoriesKit(deps: StoriesKitDeps): RevisionKit {
  async function sourceFor(q: Query, story: MdStory | undefined): Promise<MdSource | null> {
    if (!story?.url) return null;
    const article = await deps.sourceText(q, { key: story.key, url: story.url });
    if (!article) return null;
    return { key: story.key, headline: article.headline ?? story.headline, text: article.text.slice(0, BODY_CHARS), angle: story.angle ?? '' };
  }

  /** Photos a new pick must not be: held this month, on this set, or turned down on this frame before. */
  async function excluded(q: Query, r: SetRecipe, f: FrameRec, also: ReadonlySet<string>): Promise<Set<string>> {
    const out = new Set<string>([...(await deps.heldPhotos(q)), ...also]);
    for (const x of r.frames) for (const p of [framePhoto(x.copy), x.photo]) for (const u of photoUrls(p)) out.add(u);
    const entry = (Array.isArray(r.set.payload.photo_log) ? (r.set.payload.photo_log as LogEntry[]) : []).find((e) => e.frame === logLabel(r, f));
    for (const step of entry?.steps ?? []) {
      const m = /^revision: replaced (\S+) with /.exec(step);
      if (m && m[1] !== 'no') out.add(m[1]!);
    }
    return out;
  }

  /** One story frame's line from the news writer, with its fact check passed (or a refusal). */
  async function writeLine(r: SetRecipe, src: MdSource, instruction: string, m: Metered): Promise<string | ToolResult> {
    const res = await deps.rewrite({ setId: r.set.id, story: src, instruction }, m);
    if ('dropped' in res) return failed(`The writer's own fact check dropped the line (${res.dropped}); nothing was changed.`);
    const line = res.headline.trim();
    if (!line) return failed('The writer returned no line; nothing was changed.');
    return line;
  }

  const isClipTarget = (t: Target | undefined) => /(^|\/)video(\/|$)|clip/i.test(t?.path ?? '') || /clip|video/i.test(t?.element ?? '');

  /** The stories the build passed over for this set and not on it now, best first. */
  async function passedOver(ctx: KitCtx): Promise<MdIdea[]> {
    const r = ctx.post.recipe as SetRecipe;
    const inSet = new Set(storiesOf(r).map((s) => s.url).filter(Boolean));
    return (await deps.passedOver(ctx.q, r.set.id)).filter((c) => c.url && !inSet.has(c.url));
  }

  const adapter: TypeAdapter<SetRecipe> = {
    vertical: 'stories',
    label: 'Morning Download',
    stageTags: STORIES_KIT_STAGE_TAGS,
    guide: GUIDE,
    notFor: {
      voice: 'Stories have no voiceover.',
      browse: 'Morning Download frames have no music, sound effects or voices.',
    },
    rules: { browseLimit: 10, browseMax: 30, itemUnit: 'story' },
    ...storiesBase(deps),
    elements: elementsOf,
    field: (r, path) => mediaField(r, path) ?? designedFrameField(r, path, '{{photo}}') ?? storiesField(r, path),
    resolveTarget: (r, t) => storiesTarget(adapter, r, t),

    estimates: {
      write: () => MD_WRITE_USD,
      find: (a) => (a.url || a.attachment_id ? 0.02 : isClipTarget(a.target) ? MD_FIND_CLIP_USD : 0.02),
      generate: () => MADE_IMAGE_USD + 0.02,
      design: () => DESIGN_ESTIMATE_USD,
      swap_item: () => MD_SWAP_USD,
    },

    pools: {
      async items(ctx, query) {
        return (await passedOver(ctx)).filter((c) => !query || `${c.headline} ${c.source}`.toLowerCase().includes(query));
      },
      async photos(ctx, _query, limit) {
        const r = ctx.post.recipe as SetRecipe;
        return (Array.isArray(r.set.payload.photo_log) ? (r.set.payload.photo_log as LogEntry[]) : []).map((e) => ({ frame: e.frame, picked: e.picked ?? null, steps: (e.steps ?? []).slice(-limit) }));
      },
    },

    engines: {
      async writer(ctx, i, m) {
        const r = i.recipe;
        if (frameOf(r, i.target)?.copy.role === 'opener') return bad('The opener\'s lines are set by hand (set frames/<n>/promise/<k> or date); the writer writes story lines.');
        const sf = storyFrame(r, i.target, 'write');
        if (isResult(sf)) return sf;
        const src = await sourceFor(ctx.q, storiesOf(r)[storyIndex(r, sf)]);
        if (!src) return failed(`Frame ${sf.seq}'s article could not be read, so its line could not be rewritten.`);
        const instruction = `A person reviewing this Morning Download frame asked: "${i.brief}". Keep that change as far as the source supports it.`;
        const line = await writeLine(r, src, instruction, m);
        if (isResult(line)) return line;
        const over = line.length > HEADLINE_MAX || sentenceCount(line) > 2;
        return { patch: [{ path: `frames/${sf.seq}/headline`, value: line }], ...(over ? { setAside: [{ rule: `one or two sentences, at most ${HEADLINE_MAX} characters`, where: `frame ${sf.seq}` }] } : {}) };
      },

      async photo(ctx, i, m) {
        const r = i.recipe;
        const f = storyFrame(r, i.target, 'find');
        if (isResult(f)) return f;
        const d = f.copy as StoryData;
        const story = storiesOf(r)[storyIndex(r, f)];
        const url = i.attachment?.url ?? i.url;
        const exclude = await excluded(ctx.q, r, f, i.exclude);
        const p = `frames/${f.seq}`;
        if (isClipTarget(i.target)) {
          const src = story?.url ? await sourceFor(ctx.q, story) : null;
          const got = await deps.findClip({ setId: r.set.id, story: { key: story?.key ?? f.id, headline: src?.headline ?? d.headline, url: story?.url ?? '', text: (src?.text ?? d.headline).slice(0, 3000) }, ...(url ? { url } : {}), exclude }, m);
          m.check();
          if (!got) return failed(`No usable clip was found for frame ${f.seq}${url ? ' at that link' : ''}; the frame was not changed.`);
          return { patch: [
            { path: `${p}/photo`, value: got.poster },
            { path: `${p}/video`, value: got.video },
            { path: `${p}/photo_log`, value: `revision: clip ${got.video.sourceUrl} (${got.video.fit} fit, ${got.video.seconds}s)` },
          ] };
        }
        let photo: Photo | null = null;
        let note = '';
        if (url) {
          const credit = i.attachment?.name?.trim() ? `Photo: ${i.attachment.name.trim()}` : `Photo: ${hostOf(url) || 'supplied'}`;
          const got = await deps.photoFromUrl({ setId: r.set.id, storyKey: story?.key ?? f.id, url, credit }, m);
          photo = got.photo;
          note = got.why ?? '';
        } else {
          // One photo route: the photo bank, then a targeted search of the open archives. The hit is fetched and
          // fitted to the band the same way a link the person gives is.
          const src = story?.url ? await sourceFor(ctx.q, story) : null;
          const query = i.query?.trim();
          const what = (src?.headline ?? d.headline).slice(0, 200);
          const hit = await (deps.photoRoute ?? livePhotoRoute)({ what, ...(query ? { query } : {}), size: { width: 1080, height: 1920 }, exclude });
          if (!hit) return failed(`No photo found for "${query || what.slice(0, 120)}" in the photo bank or the open archives; try other words. The original was kept.`);
          const got = await deps.photoFromUrl({ setId: r.set.id, storyKey: story?.key ?? f.id, url: hit.url, credit: hit.credit }, m);
          photo = got.photo;
          note = got.why ?? '';
        }
        m.check();
        if (!photo?.src || !photo.credit?.trim()) return failed(`No usable photo came back for frame ${f.seq}${note ? ` (${note})` : ''}; the original was kept.`);
        const setAside: SetAside[] = photoUrls(photo).some((u) => exclude.has(u)) ? [{ rule: 'no photo shown twice in a set or published in the last 20 days', where: `frame ${f.seq}` }] : [];
        const was = d.photo?.sourceUrl ?? d.photo?.src;
        return {
          patch: [
            { path: `${p}/photo`, value: photo },
            { path: `${p}/photo_log`, value: `revision: replaced ${was ?? 'no photo'} with ${photo.sourceUrl ?? photo.src} (${url ? 'a photo the person gave' : 'a person asked for a different photo, from the photo bank or the open archives'})` },
          ],
          setAside,
        };
      },

      /** An AI-made picture for one frame's band, only because the person asked for one. */
      async media(ctx, i, m) {
        if (i.kind !== 'image') return notFor('Morning Download frames are stills or news clips; generate makes an image, not a clip.');
        const f = storyFrame(i.recipe, i.target, 'generate');
        if (isResult(f)) return f;
        const story = storiesOf(i.recipe)[storyIndex(i.recipe, f)];
        const made = await makeImageFor(deps.makeImage ?? liveImageMaker, i.brief, `frame ${f.seq}`, m);
        if (isResult(made)) return made;
        const got = await deps.photoFromUrl({ setId: i.recipe.set.id, storyKey: story?.key ?? f.id, url: made.image.url, credit: made.image.credit }, m);
        m.check();
        if (!got.photo?.src) return failed(`The made picture could not be fitted to frame ${f.seq}${got.why ? ` (${got.why})` : ''}; the frame was not changed.`, m.spent);
        const p = `frames/${f.seq}`;
        return { patch: [{ path: `${p}/photo`, value: got.photo }, { path: `${p}/photo_log`, value: `revision: an AI-made picture, because a person asked for one` }], setAside: made.setAside };
      },

      designer: storiesDesigner(deps, GUIDE.design, wordsOf, { main: '{{photo}}', designSystem: HTML_DESIGN_SYSTEM }),

      /** One story frame gets another story: the best one the build passed over, one matching the topic, or the link given. */
      async remake(ctx, i, m) {
        const r = i.recipe;
        const f = storyFrame(r, i.target, 'swap_item');
        if (isResult(f)) return f;
        const k = storyIndex(r, f);
        const idea: MdIdea | undefined = (i.item as MdIdea | undefined) ?? (i.url ? { key: i.url, headline: '', url: i.url, source: hostOf(i.url) } : undefined);
        if (!idea) return notFound('The build passed over no other stories for this set. Ask the person for a link to the article and swap with url.');
        const article = await deps.sourceText(ctx.q, { key: idea.key, url: idea.url });
        if (!article) return failed(`The article at ${idea.url} could not be read, so the story was not swapped.`);
        const src: MdSource = { key: idea.key, headline: article.headline ?? idea.headline, text: article.text.slice(0, BODY_CHARS), angle: '' };
        const line = await writeLine(r, src, 'Write this story\'s Morning Download frame line.', m);
        if (isResult(line)) return line;
        const exclude = await excluded(ctx.q, r, f, new Set());
        const got = await deps.findPhoto({ setId: r.set.id, story: { id: idea.key, headline: src.headline, text: src.text, url: idea.url, duplicateUrls: [] }, exclude }, m);
        m.check();
        const source: SourceTag = { verb: 'via', name: idea.source || hostOf(idea.url) };
        replaceFrame(r, f, { role: 'story', headline: line, source, ...(got.photo ? { photo: got.photo } : {}) } satisfies StoryData);
        const stories = storiesOf(r);
        const old = stories[k];
        stories[k] = { key: idea.key, headline: line, url: idea.url, source: source.name };
        r.set.payload.stories = stories;
        const swaps = Array.isArray(r.set.payload.revision_swaps) ? (r.set.payload.revision_swaps as unknown[]) : [];
        r.set.payload.revision_swaps = [...swaps, { frame: f.id, from: old?.url ?? null, to: idea.url }];
        logStep(r, f, `revision: story swapped to ${idea.url}${got.photo ? `; photo ${got.photo.sourceUrl ?? got.photo.src}` : '; no photo found'}`);
        const setAside: SetAside[] = got.photo ? [] : [{ rule: 'every story frame shows a photo or clip', where: `frame ${f.seq}` }];
        return { change: { next: r, summary: `Frame ${f.seq} now carries "${src.headline}" (${source.name}).`, touched: [{ element: f.id, what: 'words' }, { element: f.id, what: 'media' }], factsChanged: true, setAside } };
      },
    },

    async arrange(_ctx, r, args): Promise<Change<SetRecipe> | ToolResult> {
      const f = frameOf(r, args.target);
      const stories = storiesOf(r);
      const setAside: SetAside[] = [];
      const touched: Touched[] = r.frames.map((x) => ({ element: x.id, what: 'structure' as const }));
      const storyAt = (frame: FrameRec) => storyIndex(r, frame);
      if (args.op === 'cover') {
        if (!f || f.copy.role !== 'story') return bad('cover needs a story frame: its photo goes first in the opener\'s peek.');
        const opener = r.frames.find((x) => x.copy.role === 'opener');
        if (!opener) return notFound('This set has no opener.');
        if (sentReason(opener)) return failed(`Frame ${opener.seq} has already gone to Instagram.`);
        replaceFrame(r, opener, { ...(opener.copy as OpenerData), cover_story: f.id } as FrameData);
        return { next: r, summary: `The opener now leads with frame ${f.seq}'s photo.`, touched: [{ element: opener.id, what: 'look' }] };
      }
      if (args.op === 'split' || args.op === 'merge') return bad('Story frames hold one story each; to change a frame\'s story use swap_item, to change its words use set or write.');
      if (args.op === 'add') {
        const at = Math.min(Math.max(1, Math.round(args.to ?? (r.frames.findIndex((x) => x.copy.role === 'closer') + 1 || r.frames.length + 1))), r.frames.length + 1);
        const blank: FrameRec = {
          id: randomUUID(), seq: at, role: 'story', template: null, backdrop: r.frames[at - 2]?.backdrop ?? 'black',
          copy: { role: 'story', headline: '', source: { verb: 'via', name: '' } }, photo: null, storage_path: null, jpeg_bytes: null,
          media: 'image', poster_path: null, media_bytes: null, ig_container_id: null, ig_media_id: null,
        };
        const frames = [...r.frames];
        frames.splice(at - 1, 0, blank);
        r.frames = renumber(frames);
        const k = storyFrames(r).findIndex((x) => x.id === blank.id);
        stories.splice(k, 0, { key: '', headline: '', url: '', source: '' });
        r.set.payload.stories = stories;
        relabelLog(r, (label) => {
          const m = /^story (\d+)$/.exec(label);
          return m && Number(m[1]) > k ? `story ${Number(m[1]) + 1}` : label;
        });
        if (storyFrames(r).length > MD_MAX_STORIES) setAside.push({ rule: `at most ${MD_MAX_STORIES} stories`, where: 'the set' });
        return { next: r, summary: `Added an empty story frame at ${at}; fill it with swap_item (a new story) before render.`, touched: [...touched, { element: blank.id, what: 'structure' }], setAside, data: { element: blank.id, frame: at } };
      }
      if (!f) return notFound(`${args.op} needs a frame as its target.`);
      if (f.ig_container_id || f.ig_media_id) return failed(`Frame ${f.seq} has already gone to Instagram.`);
      if (args.op === 'remove') {
        const k = storyAt(f);
        r.frames = renumber(r.frames.filter((x) => x.id !== f.id));
        if (k >= 0) {
          stories.splice(k, 1);
          r.set.payload.stories = stories;
          relabelLog(r, (label) => {
            const m = /^story (\d+)$/.exec(label);
            if (!m) return label;
            const n = Number(m[1]);
            return n === k + 1 ? `removed ${label}` : n > k + 1 ? `story ${n - 1}` : label;
          });
          if (storyFrames(r).length < MD_MIN_STORIES) setAside.push({ rule: `at least ${MD_MIN_STORIES} stories`, where: 'the set' });
        } else setAside.push({ rule: `the ${f.role} frame is part of every set`, where: `frame ${f.seq}` });
        return { next: r, summary: `Removed frame ${f.seq} (${f.role}).`, touched, setAside };
      }
      if (args.op === 'move') {
        const to = Math.round(args.to ?? 0);
        if (!(to >= 1 && to <= r.frames.length)) return bad(`move needs "to": a frame number from 1 to ${r.frames.length}.`);
        if (to === f.seq) return bad(`Frame ${f.seq} is already there.`);
        const order = r.frames.filter((x) => x.id !== f.id);
        order.splice(to - 1, 0, f);
        const oldStories = storyFrames(r).map((x) => x.id);
        r.frames = renumber(order);
        const newStories = storyFrames(r).map((x) => x.id);
        r.set.payload.stories = newStories.map((id) => stories[oldStories.indexOf(id)]).filter(Boolean);
        relabelLog(r, (label) => {
          const m = /^story (\d+)$/.exec(label);
          if (!m) return label;
          const id = oldStories[Number(m[1]) - 1];
          return id ? `story ${newStories.indexOf(id) + 1}` : label;
        });
        if (f.role !== 'story' || r.frames[0]?.role !== 'opener' || r.frames.at(-1)?.role !== 'closer') setAside.push({ rule: 'the opener is first and the closer last', where: 'the set' });
        return { next: r, summary: `Moved frame ${f.seq} to ${to}.`, touched, setAside };
      }
      if (args.op === 'duplicate') {
        const copy: FrameRec = { ...clone(f), id: randomUUID(), storage_path: null, poster_path: null, jpeg_bytes: null, media_bytes: null, media: 'image', ig_container_id: null, ig_media_id: null };
        const frames = [...r.frames];
        frames.splice(f.seq, 0, copy);
        r.frames = renumber(frames);
        if (f.copy.role === 'story') {
          const k = storyAt(f);
          stories.splice(k + 1, 0, clone(stories[k] ?? { key: '', headline: '', url: '', source: '' }));
          r.set.payload.stories = stories;
          setAside.push({ rule: 'each story once per set', where: `frames ${f.seq} and ${f.seq + 1}` });
        }
        return { next: r, summary: `Duplicated frame ${f.seq}.`, touched, setAside };
      }
      return bad(`arrange ${String(args.op)} is not an arrange op.`);
    },

    /** Band clips: `place` sets how much of the clip plays (end_ms − at_ms), `remove` drops the clip (the poster stays as the photo). */
    async time(_ctx, r, args): Promise<Change<SetRecipe> | ToolResult> {
      const f = storyFrame(r, { path: args.what }, 'time');
      if (isResult(f)) return f;
      const d = f.copy as StoryData;
      if (!d.video) return bad(`Frame ${f.seq} shows a still; time works on a band clip (find one first).`);
      if (args.op === 'remove') {
        const { video: _v, ...still } = d;
        void _v;
        replaceFrame(r, f, still);
        return { next: r, summary: `Frame ${f.seq} shows the clip's still instead of the clip.`, touched: [{ element: f.id, what: 'media' }] };
      }
      if (args.op === 'move') return bad('A band clip always plays from its start; set its length with place (at_ms to end_ms), or find another clip.');
      const vid = d.video as StoryVideo & { full_seconds?: number };
      const most = vid.full_seconds ?? vid.seconds;
      const secs = Math.round(((args.end_ms ?? 0) - (args.at_ms ?? 0)) / 100) / 10;
      if (!(secs >= 1 && secs <= most)) return bad(`place needs at_ms and end_ms spanning 1 to ${most} seconds (the stored clip).`);
      replaceFrame(r, f, { ...d, video: { ...vid, full_seconds: most, seconds: secs } } as StoryData);
      return { next: r, summary: `Frame ${f.seq}'s clip now plays ${secs} s.`, touched: [{ element: f.id, what: 'timing' }] };
    },

    /** Only the band clip's level: Stories have no music or sound effects of their own. */
    async score(_ctx, r, args): Promise<Change<SetRecipe> | ToolResult> {
      if (args.op !== 'mix') return notFor('Morning Download frames have no music or sound effects; a band clip plays its own sound, and score mix sets its level.');
      const f = storyFrame(r, args.target, 'score');
      if (isResult(f)) return f;
      const d = f.copy as StoryData;
      if (!d.video) return bad(`Frame ${f.seq} has no clip, so it has no sound to mix.`);
      const db = args.level_db;
      if (typeof db !== 'number' || db < -60 || db > 12) return bad('mix needs level_db from -60 to 12.');
      replaceFrame(r, f, { ...d, video: { ...d.video, volume_db: db } as StoryVideo });
      return { next: r, summary: `Frame ${f.seq}'s clip plays at ${db} dB.`, touched: [{ element: f.id, what: 'sound' }] };
    },

    async factCheck(ctx, targets) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      const out: CheckResult = { hard: [], soft: [] };
      if (!r) return out;
      const pick = targets?.length ? targets.map((t) => frameOf(r, t)).filter((f): f is FrameRec => Boolean(f)) : storyFrames(r);
      const m = metered(ctx.meter);
      for (const f of new Set(pick)) {
        if (f.copy.role !== 'story' || !f.copy.headline.trim()) continue;
        const story = storiesOf(r)[storyIndex(r, f)];
        const src = await sourceFor(ctx.q, story);
        if (!src) {
          out.hard.push(`Frame ${f.seq}: its article could not be read, so its line could not be checked.`);
          continue;
        }
        try {
          // A hand-edited frame says what its HTML says: that is what the article must support.
          const own = handEditedHtml(f.copy);
          const res = await deps.factCheck({ setId: r.set.id, story: src, words: own ? htmlText(own) : f.copy.headline }, m);
          if (!res.ok) out.hard.push(`Frame ${f.seq}: the article does not support ${res.why || 'the line'}.`);
        } catch (e) {
          if (m.stopped()) throw e;
          out.hard.push(`Frame ${f.seq}: the fact check could not run (${errText(e)}).`);
        }
        const name = f.copy.source.name.trim().toLowerCase();
        const own = [story?.source, hostOf(story?.url ?? '')].filter(Boolean).map((s) => s!.toLowerCase());
        if (own.length && !own.some((o) => o.includes(name) || name.includes(o.replace(/\.(com|org|net|co\.uk|io)$/, '')))) out.hard.push(`Frame ${f.seq}: the source line names "${f.copy.source.name}", but the story is from ${story?.source || hostOf(story?.url ?? '')}.`);
      }
      return out;
    },

    async typeChecks(ctx) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      const out: CheckResult = { hard: [], soft: [] };
      if (!r) return out;
      const stories = storyFrames(r);
      for (const f of stories) {
        const d = f.copy as StoryData;
        if (!d.headline.trim()) out.hard.push(`Frame ${f.seq} is an empty story frame: give it a story (swap_item) or remove it.`);
        else if (d.headline.length > HEADLINE_MAX || sentenceCount(d.headline) > 2) out.soft.push({ rule: `one or two sentences, at most ${HEADLINE_MAX} characters`, where: `frame ${f.seq}` });
        if (!d.source.name.trim()) out.hard.push(`Frame ${f.seq} names no source outlet.`);
      }
      if (stories.length < MD_MIN_STORIES || stories.length > MD_MAX_STORIES) out.soft.push({ rule: `${MD_MIN_STORIES} to ${MD_MAX_STORIES} stories`, where: 'the set' });
      const seen = new Map<string, number>();
      for (const f of r.frames) {
        if (f.role === 'opener') continue;
        const u = framePhoto(f.copy)?.sourceUrl ?? framePhoto(f.copy)?.src;
        if (!u) continue;
        if (seen.has(u)) out.soft.push({ rule: 'no photo shown twice in a set', where: `frames ${seen.get(u)} and ${f.seq}` });
        else seen.set(u, f.seq);
      }
      if (r.frames.at(-1)?.role !== 'closer') out.soft.push({ rule: 'the closer is last', where: 'the set' });
      const opener = r.frames.find((f) => f.copy.role === 'opener');
      if (opener && (opener.copy as OpenerData).storyCount !== stories.length) out.hard.push('The opener\'s story count does not match the story frames yet: render the set.');
      return out;
    },

    async render(ctx, touched) {
      const r = await readRecipe(ctx.q, setIdOf(ctx.refs));
      if (!r) throw new Error('This Story set could not be found.');
      let work = clone(r);
      const { next: derived, changed } = deriveDownstream(work);
      work = derived;
      const ids = idsToRedraw(work, touched);
      for (const id of changed) ids.add(id);
      // A story's photo or the story list changed: the opener's peek redraws.
      const opener = work.frames.find((f) => f.copy.role === 'opener');
      if (opener && [...ids].some((id) => work.frames.find((f) => f.id === id)?.role === 'story')) ids.add(opener.id);
      const { next, images } = await redrawStills(deps, work, ids, {
        video: async (f) => {
          if (f.copy.role !== 'story' || !f.copy.video) return null;
          const over = await handEditedOver(deps, f);
          const mp4 = await deps.composeStoryVideo({ series: work.set.series, style: work.set.style, backdrop: f.backdrop, index: f.seq, total: work.frames.length, data: f.copy }, over ?? undefined);
          const db = (f.copy.video as { volume_db?: number }).volume_db;
          if (typeof db !== 'number' || db === 0) return mp4;
          return deps.ffmpeg((x) => ['-y', '-v', 'error', '-i', x.in!, '-c:v', 'copy', '-af', `volume=${db}dB`, '-c:a', 'aac', '-b:a', '192k', x['out.mp4']!], { in: mp4 }, 'out.mp4');
        },
      });
      await saveRender(ctx.q, r, next);
      return { files: next.frames.flatMap((f) => [f.storage_path, f.poster_path]).filter((p): p is string => Boolean(p)), images: await signAll(deps, images) };
    },
  };
  // A frame's HTML is editable (edit_html); a hand-edited band-clip frame's HTML is the layer over its clip (render).
  return withHtml(withThemeFollows(withOpenerFollows(createKit(adapter)), backdropsOf, 'backdrop', storiesBackdropRestyles, frameNamesOf), storiesHtmlStore({ main: '{{photo}}', elementOf: adapterElementOf(adapter) }), (i, m) => deps.designHtml(i, m), HTML_DESIGN_SYSTEM, DESIGN_ESTIMATE_USD);
}

export const storiesKit: RevisionKit = createStoriesKit(liveStoriesKitDeps);

export type { KitCtx };
