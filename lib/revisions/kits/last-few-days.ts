/**
 * Revisions that do anything: the Last Few Days kit (CONTRACT.md §4), as an adapter on the shared toolbox (D24, D25).
 *
 * Recipe = what `lfd.posts` stores for the post: `stories` (each story's words, photo, outlet, link, meme, video),
 * `render` (cover, story slides, follow slide, canvas), `caption`, `slide_objects`, and `caption_locked` (G2: a
 * person's caption edit; db/revisions_kit_slides_a.sql adds the column).
 *
 * Everything built from a story follows it at change time (the adapter's afterChange): its slide's words and photo
 * (the run's buildPost), its tile in the cover mosaic, the hook's story count, and the caption (rebuilt by the run's
 * own composeCaption rules unless locked; a locked caption keeps its words and only its credits tail follows the
 * photos). The type's own engines stay (news writer, caption writer, photo rung, AI cover, slide design, story swap),
 * each returning a patch the shared `set` checks. `render` redraws the touched slides, and the cover when its tiles
 * moved (G3), each to a NEW key (`lfd/<slug>/slide-NN.rev<id>.jpg`). A golden video slide whose words or photo change
 * falls back to its JPEG at publish (lib/lfd/video.ts videoCheck).
 *
 * Elements: `cover` (slide 1), `story-N` (slide N + 1), `follow` (last slide), `caption`, `post`.
 */
import { randomUUID } from 'node:crypto';

import type { StoryCopy, Pick as LfdPick } from '@/lib/lfd/types';
import type { SavedStory } from '@/lib/memes/lfd-sim/post';
import type { UsedLedger } from '@/lib/photos/used';
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Post as RenderPost, SlideCopy } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';
import type { Photo } from '@/lib/stories/render/types';

import type { CheckResult, KitCtx, RevisionKit, SetAside, Target, Touched } from '../kit';
import { followPhotos, slideDesigner, slideHtmlStore } from '../toolbox/slide-html-store';
import { canvasesOf, SLIDE_CANVAS_RESTYLES, withThemeFollows } from '../toolbox/theme-follows';
import { bad, clone, createKit, staleNote, type LazyKit, errText, failed, lazyKit, metered, normPath, notFor, notFound, same, suppliedPhoto, withHtml, type Change, type ElementDef, type FieldDef, type TypeAdapter } from '../toolbox';
import { pickItem } from '../toolbox/pools';
import type { PostSnapshot } from '../types';

import {
  CUSTOM_DESIGN_KEY,
  designOf,
  designValue,
  hashtagsOf,
  htmlText,
  isBrokenProblem,
  parseHashtags,
  parseJson,
  personRequestLine,
  segments,
  houseElements,
  houseField,
  slideOfTarget,
  withHashtags,
  type Metered,
  type RenderedSlide,
} from './carousels/common';
import type { DesignInput } from './carousels/design-live';
import { livePhotoRoute, type PhotoRoute } from '../toolbox/engines/bank-then-search';

/** The record's list of story frames, as a path segment (stories.2.photo); a field name, not the Stories content type. */
const STORY_LIST = 'stories';

// ── Constants ────────────────────────────────────────────────────────

export const LFD_KIT_STAGE_TAGS = ['pick', 'write', 'ground', 'photo', 'meme', 'cover', 'caption', 'design', 'render'] as const;
/**
 * A story rewrite: one news-writer call and its Haiku checks (descriptions/last-few-days.ts LFD_WORDING_ESTIMATE_USD,
 * which already holds the fact checks before and after, so nothing more is added for them).
 */
export const WRITE_USD = 0.2;
/** One photo rung run (LFD_PHOTO_SWAP_ESTIMATE_USD); a builder story also harvests, up to BUILDER_HARVEST_CAP_USD. */
export const PHOTO_USD = 0.1;
export const BUILDER_HARVEST_USD = 0.15;
/** The AI cover: the prompt writer, Jev's direction and one fal image (lib/lfd/cover LFD_COVER_WRITER_ESTIMATE_USD + FAL_COVER_IMAGE_USD), plus Jev. */
export const COVER_USD = 0.06 + 0.1 + 0.01;
/** One custom design call (carousels/design-live.ts DESIGN_ESTIMATE_USD) and the fact check it triggers. */
export const DESIGN_USD = 0.2 + 0.05;
/** A Haiku fact check per story (about a cent), held generously. */
export const FACT_USD = 0.02;
export const CAPTION_MAX = 2200;
const MAX_SLIDES = 10;
const CANVASES = ['black', 'green', 'orange', 'white'] as const;
const CROP_KINDS = ['person', 'scene', 'logo'] as const;

// ── Recipe ───────────────────────────────────────────────────────────

/** A story as lfd.posts saves it, plus what a revision may add (`pending`: an empty slot `arrange add` made). */
export type LfdStory = SavedStory & { photoAsk?: unknown; photoTrace?: string[]; video?: unknown; pending?: boolean; photoSupplied?: { by: string; licence: string } };
export type LfdRecipe = { stories: LfdStory[]; render: RenderPost; caption: string; slide_objects: string[]; captionLocked: boolean | null };
type Row = LfdRecipe & { id: string; slug: string; status: string };

export type LfdKitDeps = {
  renderSlides: (input: { slug: string; post: RenderPost; slides: Array<{ slide: number; key: string }> }) => Promise<RenderedSlide[]>;
  renderHtml: (html: string, key: string) => Promise<{ file: string; png: Buffer | null; problems: string[] }>;
  imageUrl: (key: string) => Promise<string>;
  /** The story's article text (the run's fullText rule), or null. Free. */
  sourceText: (story: { url: string; body: string }) => Promise<string | null>;
  /** The news writer's fact check of the words against the article. Charges the meter. */
  factCheck: (copy: StoryCopy, source: string, m: Metered) => Promise<{ ok: boolean; why: string }>;
  /** The news writer for one story, with the person's request as its instruction. Charges the meter. */
  rewrite: (input: { pick: LfdPick; source: string; instruction?: string }, m: Metered) => Promise<StoryCopy | { dropped: string }>;
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: PhotoRoute;
  /** The run's photo rung for one story (swap_item still uses it). Charges the meter. */
  findPhoto: (input: { pick: LfdPick; exclude: ReadonlySet<string>; ledger: UsedLedger; hint?: string }, m: Metered) => Promise<{ photo: Photo | null; trace: string[]; source?: 'lead' | 'harvest' | 'finder' }>;
  /** The caption writer's recap lines, with the person's request riding along. Charges the meter. */
  captionLines: (input: { stories: LfdStory[]; instruction: string }, m: Metered) => Promise<{ lines: { recaps: Array<{ emoji: string; recap: string }> } } | { error: string }>;
  /** The AI cover, stored under `objectPath`. Charges the meter. */
  aiCover: (input: { stories: Array<{ headline: string; body: string }>; photos: Array<{ url: string; headline: string; kind?: string }>; objectPath: string; brief: string }, m: Metered) => Promise<{ object: string } | { error: string }>;
  design: (input: DesignInput, m: Metered) => Promise<{ html: string; note?: string }>;
  /** Stories the run passed over, with their articles (free). */
  pool: (q: Query) => Promise<Array<{ key: string; headline: string; url: string; outlet: string; body: string }>>;
  /** Reads a link the person gave (free); null when the page can't be read. */
  readLink: (url: string) => Promise<{ key: string; headline: string; outlet: string; body: string } | null>;
  ledger: (q: Query, now: Date) => Promise<UsedLedger>;
  unschedule: (q: Query, postId: string) => Promise<{ ok: boolean; note: string }>;
  newId?: () => string;
};

const postIdOf = (refs: ActionTarget) => refs.lfdPostId ?? '';

async function readRow(q: Query, postId: string): Promise<Row | null> {
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return null;
  // caption_locked is read through to_jsonb so the kit works before db/revisions_kit_slides_a.sql is applied (null = no column).
  const { rows } = await q(
    `SELECT id::text AS id, slug, status, stories, render, caption, slide_objects, to_jsonb(p) -> 'caption_locked' AS caption_locked FROM lfd.posts p WHERE id = $1::uuid`,
    [postId],
  );
  const r = rows[0] as (Omit<Row, 'slide_objects' | 'captionLocked'> & { slide_objects: string[] | null; caption_locked: unknown }) | undefined;
  if (!r) return null;
  const { caption_locked, ...rest } = r;
  return { ...rest, slide_objects: r.slide_objects ?? [], captionLocked: typeof caption_locked === 'boolean' ? caption_locked : null };
}

const recipeOf = (r: Row): LfdRecipe => ({ stories: r.stories, render: r.render, caption: r.caption, slide_objects: r.slide_objects, captionLocked: r.captionLocked });

async function save(q: Query, id: string, rec: LfdRecipe): Promise<boolean> {
  const base = [id, JSON.stringify(rec.stories), JSON.stringify(rec.render), rec.caption, JSON.stringify(rec.slide_objects)];
  const { rows } = rec.captionLocked === null
    ? await q(`UPDATE lfd.posts SET stories = $2::jsonb, render = $3::jsonb, caption = $4, slide_objects = $5::jsonb WHERE id = $1::uuid AND status IN ('preview', 'review') RETURNING id`, base)
    : await q(`UPDATE lfd.posts SET stories = $2::jsonb, render = $3::jsonb, caption = $4, slide_objects = $5::jsonb, caption_locked = $6 WHERE id = $1::uuid AND status IN ('preview', 'review') RETURNING id`, [...base, rec.captionLocked]);
  return rows.length === 1;
}

async function statusOf(q: Query, post: Row): Promise<PostSnapshot['status']> {
  if (post.status === 'rejected' || post.status === 'published' || post.status === 'preview') return post.status;
  const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'last_few_days' AND native_ref = $1`, [post.id])).rows[0]?.id as string | undefined;
  if (!item) return 'review';
  const slot = await q(`SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`, [item]);
  if (slot.rows.length) return 'scheduled';
  const ok = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1 AND decision = 'approved'`, [item]);
  return ok.rows.length ? 'approved' : 'review';
}

// ── Derived parts (slide, cover tiles, hook count, caption) ─────────

/** The run's helpers `set` and the derivations need. Loaded when the kit is first used, so importing it loads none. */
type Mods = {
  normalize: typeof import('@/lib/lfd/write').normalize;
  namesFor: typeof import('@/lib/news-writer').namesFor;
  buildPost: typeof import('@/lib/lfd/post').buildPost;
  composeCaption: typeof import('@/lib/lfd/post').composeCaption;
  creditsFor: typeof import('@/lib/lfd/post').creditsFor;
  nextLfdCoverHook: typeof import('@/lib/lfd/post').nextLfdCoverHook;
  LFD_COVER_HOOKS: typeof import('@/lib/lfd/post').LFD_COVER_HOOKS;
  CAPTION_MAX_CHARS: number;
  readyFromSaved: typeof import('@/lib/memes/lfd-sim/post').readyFromSaved;
};

async function loadMods(): Promise<Mods> {
  const [{ normalize }, { namesFor }, post, { readyFromSaved }] = await Promise.all([import('@/lib/lfd/write'), import('@/lib/news-writer'), import('@/lib/lfd/post'), import('@/lib/memes/lfd-sim/post')]);
  const { buildPost, composeCaption, creditsFor, nextLfdCoverHook, LFD_COVER_HOOKS, CAPTION_MAX_CHARS } = post;
  return { normalize, namesFor, buildPost, composeCaption, creditsFor, nextLfdCoverHook, LFD_COVER_HOOKS, CAPTION_MAX_CHARS, readyFromSaved };
}

const coverOf = (render: RenderPost) => (render.slides[0]?.layoutVariant === 'lfd_cover' ? render.slides[0] : undefined);
const isMeme = (s: LfdStory) => s.photoSource === 'meme';
const liveOf = (mods: Mods, xs: LfdStory[]) => xs.filter((s) => !s.pending).map(mods.readyFromSaved);

/** Story i's slide from the story, by the run's buildPost; keeps the slide's own extras (canvas, custom design). */
function rebuildStorySlide(mods: Mods, rec: LfdRecipe, i: number): void {
  const s = rec.stories[i]!;
  const slide = rec.render.slides[i + 1] as unknown as Record<string, unknown> | undefined;
  if (!slide) return;
  const built = mods.buildPost([mods.readyFromSaved(s)], new Date(0)).slides[1]! as unknown as Record<string, unknown>;
  slide.lfdStory = built.lfdStory;
  slide.altText = built.altText;
  const meme = isMeme(s) || slide.photoKind === 'meme';
  for (const k of ['photoUrl', 'photoCredit', 'photoFocus']) delete slide[k];
  if (!meme && slide.photoKind !== 'meme') delete slide.photoKind;
  for (const k of ['photoUrl', 'photoCredit', 'photoKind', 'photoFocus']) if (built[k] !== undefined && !(k === 'photoKind' && meme)) slide[k] = built[k];
  if (meme) slide.photoKind = 'meme';
}

/** The mosaic: every non-meme story's photo in story order (story 1 takes the large tile). True when it changed. */
function rebuildTiles(rec: LfdRecipe): boolean {
  const c = coverOf(rec.render);
  if (!c?.lfdCover) return false;
  const old = c.lfdCover.photos ?? [];
  const tiles = rec.stories.filter((s) => !isMeme(s) && !s.pending && s.photo?.src).map((s) => {
    const was = old.find((t) => t.url === s.photo.src);
    return { url: s.photo.src, kind: s.photo.kind, ...(s.photo.focus ? { focus: s.photo.focus } : was?.focus ? { focus: was.focus } : {}) };
  });
  if (same(tiles, old)) return false;
  c.lfdCover.photos = tiles;
  return true;
}

/** A hook with the story count in it ("5 things…") follows the count. */
function refillHookCount(mods: Mods, rec: LfdRecipe): boolean {
  const c = coverOf(rec.render);
  const hook = c?.lfdCover?.hook;
  if (!hook) return false;
  const n = String(rec.stories.length);
  for (const h of mods.LFD_COVER_HOOKS) {
    if (!h.text.includes('{N}')) continue;
    const [head, tail] = h.text.split('{N}') as [string, string];
    const m = hook.text.startsWith(head) && hook.text.endsWith(tail) ? hook.text.slice(head.length, hook.text.length - tail.length) : null;
    if (m && /^\d+$/.test(m) && m !== n) {
      hook.text = h.text.replaceAll('{N}', n);
      if (hook.accent) hook.accent = h.accent.replaceAll('{N}', n);
      c!.altText = c!.altText.replace(`${head}${m}${tail}`, hook.text);
      return true;
    }
  }
  return false;
}

/**
 * The caption after the stories went from `from` to `rec.stories`, by the run's composeCaption rules: a template
 * caption is rebuilt whole; a model caption whose stories' words changed becomes the template; otherwise only the
 * credits tail follows. Locked (G2): the words stay; only the credits tail follows when the caption ends with it.
 */
function recaption(mods: Mods, rec: LfdRecipe, from: LfdStory[]): void {
  const { composeCaption, creditsFor, CAPTION_MAX_CHARS } = mods;
  const a = liveOf(mods, from);
  const b = liveOf(mods, rec.stories);
  const oldCredits = creditsFor(a);
  const newCredits = creditsFor(b);
  const retail = (caption: string): string | null => {
    if (oldCredits === newCredits) return caption;
    let head: string;
    if (!oldCredits) head = caption;
    else if (caption.endsWith(`\n\n${oldCredits}`)) head = caption.slice(0, -(oldCredits.length + 2));
    else if (caption === oldCredits) head = '';
    else return null;
    const next = [head, newCredits].filter(Boolean).join('\n\n');
    return next.length > CAPTION_MAX_CHARS ? null : next;
  };
  let next: string;
  if (rec.captionLocked) next = retail(rec.caption) ?? rec.caption;
  else if (rec.caption === composeCaption(a, null).caption) next = composeCaption(b, null).caption;
  else if (from.length !== rec.stories.length || from.some((s, i) => (['setup', 'headline', 'body', 'key'] as const).some((k) => !same(s[k], rec.stories[i]?.[k])))) next = composeCaption(b, null).caption;
  else next = retail(rec.caption) ?? composeCaption(b, null).caption;
  rec.caption = next;
  rec.render.caption = next;
}

/** A story as the downstream parts read it (its video flag drives none of them). */
const storyParts = (s: LfdStory | undefined) => {
  if (!s) return null;
  const { video: _video, ...rest } = s;
  return rest;
};

/**
 * After any change (the toolbox's afterChange): when stories moved, came or went, the positions, mosaic, hook count
 * and caption follow; when one story changed in place, its slide, the mosaic and the caption follow it.
 */
function followStories(mods: Mods, next: LfdRecipe, prev: LfdRecipe): Touched[] {
  const a = prev.stories.map((s) => s.key);
  const b = next.stories.map((s) => s.key);
  const join = (x: string[]) => x.join('\u0000');
  if (a.length !== b.length || (join(a) !== join(b) && join([...a].sort()) === join([...b].sort()))) {
    next.render.slides.forEach((s, k) => (s.position = k));
    rebuildTiles(next);
    refillHookCount(mods, next);
    recaption(mods, next, prev.stories);
    return [];
  }
  const changed = next.stories.map((_, i) => i).filter((i) => !same(storyParts(prev.stories[i]), storyParts(next.stories[i])));
  if (!changed.length) return [];
  for (const i of changed) rebuildStorySlide(mods, next, i);
  const touched: Touched[] = [];
  if (rebuildTiles(next)) touched.push({ element: 'cover', what: 'media' });
  recaption(mods, next, prev.stories);
  touched.push({ element: 'caption', what: 'words' });
  return touched;
}

/** New words for story i, normalized as the run does (normalize; names by code unless names were set). */
function applyWords(mods: Mods, rec: LfdRecipe, i: number, words: Partial<Pick<StoryCopy, 'setup' | 'headline' | 'highlight' | 'body' | 'names'>>): void {
  const s = rec.stories[i]!;
  let setup = words.setup ?? s.setup;
  if (words.setup !== undefined && setup.trim() && !setup.trim().endsWith(':')) setup = `${setup.trim().replace(/[.\s]+$/, '')}:`;
  const base: StoryCopy = { key: s.key, setup, headline: words.headline ?? s.headline, highlight: words.highlight ?? s.highlight, names: s.names, body: words.body ?? s.body, photo: { kind: '', query: '', subjects: [], alts: [] } };
  const n = mods.normalize([base], [s.key])[0]!;
  s.setup = n.setup;
  s.headline = n.headline;
  s.highlight = n.highlight;
  s.body = n.body;
  s.names = words.names ?? (words.headline !== undefined || words.body !== undefined ? mods.namesFor(n.headline, n.body) : s.names);
}

const blankSlide = (canvas?: SlideCopy['canvas']): SlideCopy => ({ position: 0, layoutVariant: 'lfd_story', altText: '', lfdStory: { setup: '', headline: '', highlight: '', names: [], body: '' }, ...(canvas ? { canvas } : {}) });

// ── Fields (the recipe as `set` reaches it; read_post's view is built from these) ──

type Def = FieldDef<LfdRecipe>;
type Rec = Record<string, unknown>;
const WORDS = ['setup', 'headline', 'highlight', 'body'] as const;
type WordKey = (typeof WORDS)[number];

function coverMode(c: SlideCopy | undefined): 'ai_image' | 'meme' | 'mosaic' {
  return c?.lfdCover?.image ? 'ai_image' : c?.lfdCover?.meme ? 'meme' : 'mosaic';
}

/** The element a slide (1-based) belongs to: the cover, a story, or the follow slide. */
const elementOfSlide = (rec: LfdRecipe, k: number) => (k === 1 ? 'cover' : k === rec.render.slides.length ? 'follow' : `story-${k - 1}`);

/** A unit-interval crop value. */
const unit = (v: unknown, path: string): number | string => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : `${path}: expected 0–1`;
};

/** The cover's mode: the mosaic, a meme, or the AI image. An error note, or null. */
function setCoverMode(rec: LfdRecipe, value: unknown): string | null {
  const lc = coverOf(rec.render)?.lfdCover;
  if (!lc) return 'This post has no cover slide.';
  if (value === 'mosaic') {
    delete lc.meme;
    delete lc.image;
  } else if (value === 'meme') {
    if (!lc.meme) {
      const m = rec.stories.find(isMeme);
      if (!m) return 'No meme in this post to put on the cover; set cover/meme/url.';
      lc.meme = { url: m.photo.src };
    }
    delete lc.image;
  } else if (value === 'ai_image') {
    if (!lc.image) return 'There is no AI cover image yet; make one with generate on the cover.';
  } else return 'cover/mode: one of mosaic, meme, ai_image.';
  return null;
}

/** slides/K/canvas and (when designed) slides/K/customDesign: what every slide carries besides its own fields. */
function slideFields(rec: LfdRecipe, k: number, all = false): Def[] {
  const element = `slide-${k}`;
  const out: Def[] = [
    {
      path: `slides/${k}/canvas`,
      kind: 'enum',
      options: [...CANVASES],
      what: 'look',
      element,
      get: (r) => r.render.slides[k - 1]?.canvas ?? 'black',
      apply(r, v) {
        const sl = r.render.slides[k - 1];
        if (!sl) return `There is no slide ${k}.`;
        sl.canvas = v as SlideCopy['canvas'];
        return null;
      },
    },
  ];
  if (all || designOf(rec.render.slides[k - 1])) {
    out.push({
      path: `slides/${k}/${CUSTOM_DESIGN_KEY}`,
      kind: 'text',
      limit: 'null removes the custom design',
      what: 'look',
      element: elementOfSlide(rec, k),
      design: true,
      facts: true,
      get(r) {
        const d = designOf(r.render.slides[k - 1]);
        return d ? { brief: d.brief, text: htmlText(d.html).slice(0, 400) } : null;
      },
      apply(r, v) {
        const sl = r.render.slides[k - 1] as unknown as Rec | undefined;
        if (!sl) return `There is no slide ${k}.`;
        if (v === '' || v === null) delete sl[CUSTOM_DESIGN_KEY];
        else {
          const d = designValue(v);
          if (!d) return 'customDesign can only be removed (null); use design to make one.';
          sl[CUSTOM_DESIGN_KEY] = d;
        }
        return null;
      },
    });
  }
  return out;
}

/** One story's fields at `stories/N/...`. */
function storyFields(mods: Mods, n: number): Def[] {
  const i = n - 1;
  const p = `stories/${n}`;
  const element = `story-${n}`;
  const story = (r: LfdRecipe) => r.stories[i]!;
  const words = (f: WordKey, limit?: string): Def => ({
    path: `${p}/${f}`,
    kind: 'text',
    ...(limit ? { limit } : {}),
    what: 'words',
    element,
    ...(f !== 'highlight' ? { facts: true } : {}),
    get: (r) => story(r)[f] ?? null,
    apply: (r, v) => (applyWords(mods, r, i, { [f]: String(v) }), null),
  });
  const photo = (r: LfdRecipe) => (story(r).photo = story(r).photo ?? ({ src: '', credit: '', kind: 'scene' } as Photo));
  const focus = (axis: 'x' | 'y'): Def => ({
    path: `${p}/photo/focus/${axis}`,
    kind: 'number',
    limit: 'crop centre 0–1',
    what: 'look',
    element,
    get: (r) => story(r).photo?.focus?.[axis] ?? 0.5,
    apply(r, v) {
      const x = unit(v, `${p}/photo/focus/${axis}`);
      if (typeof x === 'string') return x;
      const ph = photo(r);
      ph.focus = { x: ph.focus?.x ?? 0.5, y: ph.focus?.y ?? 0.5, [axis]: x } as { x: number; y: number };
      return null;
    },
  });
  return [
    words('setup', 'small line above the headline, ends with a colon, ≤ 90 chars; at most 2 stories have one'),
    words('headline', 'the slide adds "– "; no final period'),
    words('highlight', 'words of the headline drawn orange'),
    {
      path: `${p}/names`,
      kind: 'text',
      limit: 'names drawn green; set by code from the words unless set here',
      what: 'look',
      element,
      get: (r) => story(r).names.join(', '),
      apply: (r, v) => (applyWords(mods, r, i, { names: String(v).split(',').map((x) => x.trim()).filter(Boolean) }), null),
    },
    words('body'),
    ...(['outlet', 'url'] as const).map((f): Def => ({
      path: `${p}/${f}`,
      kind: 'text',
      limit: f === 'outlet' ? 'the source credit in Sources' : 'the article the facts are checked against',
      what: 'words',
      element,
      ...(f === 'url' ? { facts: true } : {}),
      get: (r) => story(r)[f] ?? null,
      apply(r, v) {
        const t = String(v).trim();
        if (!t) return 'expected text';
        if (f === 'url' && !/^https?:\/\//.test(t)) return 'url must start with http(s)://';
        story(r)[f] = t;
        return null;
      },
    })),
    {
      path: `${p}/photo/src`,
      kind: 'media',
      what: 'media',
      element,
      get: (r) => story(r).photo?.src ?? null,
      apply(r, v) {
        if (typeof v !== 'string' || !/^(https?:|storage:)/.test(v)) return 'expected an http(s) or storage: URL';
        const s = story(r);
        photo(r).src = v;
        delete s.photo.focus;
        if (isMeme(s)) {
          s.photoSource = 'finder';
          delete s.meme;
        }
        return null;
      },
    },
    { path: `${p}/photo/credit`, kind: 'text', what: 'media', element, get: (r) => story(r).photo?.credit ?? null, apply: (r, v) => ((photo(r).credit = String(v)), null) },
    { path: `${p}/photo/kind`, kind: 'enum', options: [...CROP_KINDS], limit: 'logo is shown whole on a plate', what: 'look', element, get: (r) => story(r).photo?.kind ?? null, apply: (r, v) => ((photo(r).kind = v as Photo['kind']), null) },
    focus('x'),
    focus('y'),
    {
      path: `${p}/video`,
      kind: 'bool',
      limit: 'false drops the video slide (posts as the still)',
      what: 'media',
      element,
      get: (r) => Boolean(story(r).video),
      apply(r, v) {
        if (v !== false) return 'video can only be turned off here (false).';
        delete story(r).video;
        return null;
      },
    },
  ];
}

/** A photo for story n, placed as the run places one: the photo rung's, or the person's (G1). */
type Placed = Photo & { photoSource?: SavedStory['photoSource']; photoTrace?: string[]; photoSupplied?: { by: string; licence: string } };
function photoField(n: number): Def {
  return {
    path: `stories/${n}/photo`,
    kind: 'media',
    what: 'media',
    element: `story-${n}`,
    get: (r) => r.stories[n - 1]?.photo ?? null,
    apply(r, value) {
      const v = (typeof value === 'string' ? parseJson(value) : value) as Placed | null | undefined;
      const s = r.stories[n - 1];
      if (!s) return `There is no story ${n}.`;
      if (!v || typeof v !== 'object' || typeof v.src !== 'string' || !/^(https?:|storage:)/.test(v.src)) return 'expected a photo: {src, credit}';
      if (!String(v.credit ?? '').trim()) return 'a photo needs its credit';
      const { photoSource, photoTrace, photoSupplied, ...ph } = v;
      s.photo = ph as Photo;
      s.photoSource = photoSource ?? 'finder';
      if (photoTrace) s.photoTrace = photoTrace;
      if (photoSupplied) s.photoSupplied = photoSupplied;
      else delete s.photoSupplied;
      delete s.meme;
      return null;
    },
  };
}

function captionFields(mods: Mods): Def[] {
  const lock = (r: LfdRecipe, text: string) => {
    r.caption = text;
    r.render.caption = text;
    r.captionLocked = true;
  };
  return [
    {
      path: 'caption',
      kind: 'text',
      limit: `≤ ${CAPTION_MAX} chars; ends with Sources and Photos credits; setting it locks it`,
      what: 'words',
      element: 'caption',
      facts: true,
      get: (r) => r.caption,
      apply(r, v) {
        if (!String(v).trim()) return 'expected text';
        lock(r, String(v));
        return null;
      },
    },
    {
      path: 'caption/hashtags',
      kind: 'text',
      limit: 'space-separated; none by house rule (D16: an edit may add them); locks the caption',
      what: 'words',
      element: 'caption',
      get: (r) => hashtagsOf(r.caption).join(' '),
      apply(r, v) {
        const tags = parseHashtags(v ?? '');
        if (!tags) return 'expected hashtags like "#ai #news"';
        lock(r, withHashtags(r.caption, tags, mods.creditsFor(liveOf(mods, r.stories))));
        return null;
      },
    },
    {
      path: 'caption/locked',
      kind: 'bool',
      limit: 'false lets code rebuild it from the stories again',
      what: 'words',
      element: 'caption',
      get: (r) => Boolean(r.captionLocked),
      apply(r, v) {
        r.captionLocked = v === true;
        if (!r.captionLocked) {
          r.caption = mods.composeCaption(liveOf(mods, r.stories), null).caption;
          r.render.caption = r.caption;
        }
        return null;
      },
    },
  ];
}

function elementsOf(mods: Mods, rec: LfdRecipe): ElementDef<LfdRecipe>[] {
  const c = coverOf(rec.render);
  const total = rec.render.slides.length;
  const lc = (r: LfdRecipe) => coverOf(r.render)?.lfdCover;
  const noCover = 'This post has no cover slide.';
  const coverMedia = (key: 'image' | 'meme'): Def => ({
    path: `cover/${key}/url`,
    kind: 'media',
    what: 'media',
    element: 'cover',
    get: (r) => lc(r)?.[key]?.url ?? null,
    apply(r, v) {
      const x = lc(r);
      if (!x) return noCover;
      if (v === null) delete x[key];
      else if (typeof v === 'string' && /^(https?:|storage:)/.test(v)) x[key] = { ...(x[key] ?? {}), url: v };
      else return 'expected an http(s) or storage: URL, or null';
      return null;
    },
  });
  const hook = (f: 'text' | 'accent', limit: string): Def => ({
    path: `cover/hook/${f}`,
    kind: 'text',
    limit,
    what: 'words',
    element: 'cover',
    ...(f === 'text' ? { facts: true } : {}),
    get: (r) => lc(r)?.hook?.[f] ?? null,
    apply(r, v) {
      const x = lc(r);
      if (!x) return noCover;
      x.hook = { text: x.hook?.text ?? '', ...(x.hook?.accent ? { accent: x.hook.accent } : {}), [f]: String(v) };
      if (f === 'text') coverOf(r.render)!.altText = `${String(v)} Trending in AI.`;
      return null;
    },
  });
  const tile = (k: number, axis: 'x' | 'y'): Def => ({
    path: `cover/photos/${k + 1}/focus/${axis}`,
    kind: 'number',
    ...(axis === 'x' ? { limit: `tile ${k + 1} crop 0–1` } : {}),
    what: 'look',
    element: 'cover',
    get: (r) => lc(r)?.photos?.[k]?.focus?.[axis] ?? 0.5,
    apply(r, v) {
      const t = lc(r)?.photos?.[k];
      if (!t) return `There is no tile ${k + 1}.`;
      const x = unit(v, `cover/photos/${k + 1}/focus/${axis}`);
      if (typeof x === 'string') return x;
      t.focus = { x: t.focus?.x ?? 0.5, y: t.focus?.y ?? 0.5, [axis]: x } as { x: number; y: number };
      return null;
    },
  });
  return [
    {
      id: 'cover',
      kind: 'cover',
      label: `Cover (slide 1 of ${total}; ${coverMode(c)})`,
      fields: [
        { path: 'cover/mode', kind: 'enum', options: ['mosaic', 'meme', 'ai_image'], limit: 'mosaic = the stories\' photos; meme = one meme; ai_image = the AI-made image (make one with generate)', what: 'look', element: 'cover', get: (r) => coverMode(coverOf(r.render)), apply: setCoverMode },
        hook('text', 'the rotating hook (drawn with the AI image); must stay true in any week'),
        hook('accent', 'a phrase of the hook drawn in the accent colour'),
        coverMedia('image'),
        coverMedia('meme'),
        ...(c?.lfdCover?.photos ?? []).flatMap((_, k) => [tile(k, 'x'), tile(k, 'y')]),
        ...slideFields(rec, 1),
      ],
    },
    ...rec.stories.map((s, i) => {
      const n = i + 1;
      return {
        id: `story-${n}`,
        kind: s.pending ? 'empty story' : isMeme(s) ? 'meme story' : 'story',
        label: `Story ${n} (slide ${n + 1} of ${total})${s.pending ? ', empty: fill it with swap_item' : ''}${s.video ? ', posts as a video while its words and photo are unchanged' : ''}`,
        fields: [...storyFields(mods, n), ...slideFields(rec, n + 1)],
      };
    }),
    {
      id: 'follow',
      kind: 'follow',
      label: `Follow slide (slide ${total})`,
      fields: [
        {
          path: 'follow/line',
          kind: 'text',
          what: 'words',
          element: 'follow',
          get: (r) => r.render.slides[r.render.slides.length - 1]?.storySpecificLine ?? null,
          apply(r, v) {
            const last = r.render.slides[r.render.slides.length - 1]!;
            last.storySpecificLine = String(v);
            last.altText = String(v);
            return null;
          },
        },
        ...slideFields(rec, total),
      ],
    },
    { id: 'caption', kind: 'caption', label: `Instagram caption${rec.captionLocked ? ' (locked: a person set it; rebuilds keep it)' : ' (built by code from the stories)'}`, fields: captionFields(mods) },
    {
      id: 'post',
      kind: 'post',
      label: 'Whole post',
      fields: [{ path: 'post/canvas', kind: 'enum', options: [...CANVASES], limit: 'one canvas for every slide', what: 'look', element: 'post', get: (r) => r.render.slides[0]?.canvas ?? 'black', apply: (r, v) => (r.render.slides.forEach((sl) => (sl.canvas = v as SlideCopy['canvas'])), null) }],
    },
  ];
}

/** Paths not listed in the view: a story's whole photo (the finder's), and any slide's canvas or custom design. */
function rawField(rec: LfdRecipe, path: string): Def | null {
  const segs = segments(path);
  if (segs[0] === STORY_LIST && segs[2] === 'photo' && segs.length === 3 && rec.stories[Number(segs[1]) - 1]) return photoField(Number(segs[1]));
  if (segs[0] === 'slides' && segs.length === 3 && /^\d+$/.test(segs[1] ?? '') && rec.render.slides[Number(segs[1]) - 1]) return slideFields(rec, Number(segs[1]), true).find((f) => f.path === path) ?? null;
  return null;
}

/** The story index a target names (story-N, a path stories/N/..., or slide N + 1), or -1. */
const storyOf = (rec: LfdRecipe, t: Target | undefined): number => {
  const k = slideOfTarget(t, 1);
  return k && k >= 2 && k - 2 < rec.stories.length ? k - 2 : -1;
};

/** The element a target names: cover, story-N, follow, caption, post (slide-K maps onto those); or a path's. */
function targetOf(rec: LfdRecipe, t: Target): { element: string; path?: string } | null {
  const path = t.path ? normPath(t.path) : '';
  const total = rec.render.slides.length;
  const bySlide = (k: number | null) => (k && k >= 1 && k <= total ? elementOfSlide(rec, k) : null);
  let element: string | null = null;
  const named = t.element ?? '';
  if (named) {
    if (['cover', 'follow', 'caption', 'post'].includes(named)) element = named;
    else if (/^story-\d+$/.test(named)) element = storyOf(rec, { element: named }) >= 0 ? named : null;
    else if (/^slide-\d+$/.test(named)) element = bySlide(Number(named.slice(6)));
  } else if (path) {
    const segs = segments(path);
    if (segs[0] === STORY_LIST) element = storyOf(rec, { path }) >= 0 ? `story-${segs[1]}` : null;
    else if (segs[0] === 'slides') element = bySlide(Number(segs[1]));
    else if (['cover', 'follow', 'caption', 'post'].includes(segs[0] ?? '')) element = segs[0]!;
  }
  return element ? { element, ...(path ? { path } : {}) } : null;
}

/** The house rules a value puts aside, read on the changed recipe (FieldDef.asides through houseField). */
function setAsides(path: string, value: unknown, after: LfdRecipe): SetAside[] {
  const segs = segments(path);
  if (segs[0] === STORY_LIST) {
    const n = Number(segs[1]);
    const s = after.stories[n - 1];
    const f = segs.slice(2).join('/');
    if (f === 'highlight' && String(value ?? '').trim() && !s?.highlight) return [{ rule: 'The highlight is words of the headline', where: `story ${n}` }];
    if (f === 'names') return [{ rule: 'Names are coloured by code', where: `story ${n}` }];
    if (f.startsWith('photo/focus') && s && isMeme(s)) return [{ rule: 'Memes are shown whole', where: `story ${n}` }];
    return [];
  }
  if (segs[0] === 'slides' && segs[2] === 'canvas') return [{ rule: 'One canvas for the whole post', where: `slide ${segs[1]}` }];
  if (path === 'follow/line') return [{ rule: 'The follow line is written by code', where: 'follow slide' }];
  if (path === 'caption' || path === 'caption/hashtags') return hashtagsOf(after.caption).length ? [{ rule: 'Last Few Days carries no hashtags', where: 'caption' }] : [];
  return [];
}

// ── Guide ───────────────────────────────────────────────────────────

export const LFD_GUIDE = {
  steps: [
    'Last Few Days is one carousel that catches the reader up on the 5–6 biggest AI stories of the past few days: a cover, one slide per story, and a follow slide.',
    'Pipeline: candidates from the intake lanes (major news, builder stories, rundown) and the person\'s seeds → shortlist and rerank → walk the order, one story per company → the news writer writes each story from its article (setup, headline, highlight, body) and a fact check grounds every claim in the article, with one rewrite → photo ladder (golden video, meme, the article\'s lead image, the photo finder) → caption recap lines → the AI cover image → meme placement → render, fit check, vision check.',
    'Names in a story are coloured green by code from its words. The cover mosaic is made of the stories\' own photos; a meme cover replaces it; the AI cover image replaces both. The caption is built by code: a hook, one emoji recap line per story, the Helios line, then Sources and Photos credits.',
    'write runs the news writer (a story) or the caption writer (the caption) with the request added; find runs the photo route (the photo bank, then a targeted search of the open archives by the story\'s words or the search words given), or takes a photo the person supplied; generate makes the AI cover; design makes one custom HTML slide; swap_item puts a different story in a slot, from the run\'s passed-over stories or a link.',
  ].join('\n'),
  design: [
    'One canvas for the whole post (black, green, orange or white), rotating post to post.',
    'Story slide: the setup line small above; the headline large with "– " before it; the highlight phrase in Helios orange; names in green; the body below; the photo in its box with its credit. A meme is always shown whole; a logo whole on a plate; other photos crop to their focus point.',
    'Cover: a mosaic of the story photos (story 1 largest) under the fixed hook lines, or one meme with the hook banner, or the AI image above a big hook block with its accent phrase coloured.',
    'Type: Pragmatica Extended Bold for display, Roboto for body, Roboto Mono for credits. Helios orange marks the single most important phrase; green marks names. No gradients or new accents.',
  ].join('\n'),
  rules: [
    'Never bends: every claim in a story must be supported by its article (the fact check); numbers and quotes only as the article states them; a caption recap states only what its story says.',
    'House rules an edit may set aside (noted on review): setup ≤ 90 characters and ends with a colon; at most 2 setups per post; the highlight is words of the headline; headline and body within the writer\'s caps; names by code; no hashtags; 5–6 stories; no photo repeated in the post or from the last two posts or published in the last 20 days; memes shown whole.',
    'Instagram limits that never bend: at most 10 slides; caption ≤ 2,200 characters; every photo credited.',
    'A caption a person edited is locked: rebuilds keep its words and update only its credits.',
  ].join('\n'),
  fields: [
    'stories/N/...: N is the story number (story N is slide N + 1). setup, headline, highlight, names (comma list), body, outlet, url, photo/src, photo/credit, photo/kind, photo/focus/x|y, video (false drops it).',
    'cover/mode, cover/hook/text, cover/hook/accent, cover/image/url, cover/meme/url, cover/photos/K/focus/x|y; slides/K/canvas for one slide, post/canvas for all; follow/line.',
    'caption (locks it), caption/hashtags (locks it), caption/locked.',
    'arrange ops: remove, move (to = new story number), add (an empty story slot at to, then swap_item fills it), cover (kind = mosaic, meme, ai_image, or a story number whose meme becomes the cover).',
  ].join('\n'),
};

// ── Kit (an adapter on the shared toolbox, D24) ─────────────────────

type PoolStory = { id: string; headline: string; outlet: string; url: string };

/** The Last Few Days adapter: the toolbox runs set, write, find, generate, design, swap_item, browse and arrange on it. */
function lfdAdapter(deps: LfdKitDeps, mods: Mods): TypeAdapter<LfdRecipe> {
  const newId = deps.newId ?? (() => randomUUID().replace(/-/g, '').slice(0, 10));
  const problems = new Map<string, string[]>();
  const rowOf = (ctx: KitCtx) => readRow(ctx.q, postIdOf(ctx.refs));
  const pickOf = (s: LfdStory, body?: string): LfdPick => {
    const p = mods.readyFromSaved(s).pick;
    return body ? { ...p, body } : p;
  };

  /** Photos the photo rung must not reuse: this post's, the last two posts', and the 20-day ledger. */
  async function exclusions(ctx: KitCtx, rec: LfdRecipe, base: Iterable<string> = []): Promise<{ exclude: Set<string>; ledger: UsedLedger }> {
    const exclude = new Set<string>(base);
    for (const s of rec.stories) if (s.photo?.src) exclude.add(s.photo.src);
    for (const sl of rec.render.slides) {
      if (sl.photoUrl) exclude.add(sl.photoUrl);
      for (const t of sl.lfdCover?.photos ?? []) exclude.add(t.url);
    }
    const ledger = await deps.ledger(ctx.q, ctx.now());
    for (const u of ledger.urls) exclude.add(u);
    const prev = await ctx.q(`SELECT p.stories FROM lfd.posts p WHERE p.status <> 'rejected' AND p.id <> $1::uuid ORDER BY p.ny_date DESC, p.created_at DESC LIMIT 2`, [postIdOf(ctx.refs)]);
    for (const r of prev.rows) for (const s of (r.stories as Array<{ photo?: { src?: string } }>) ?? []) if (s?.photo?.src) exclude.add(s.photo.src);
    return { exclude, ledger };
  }

  const isCaption = (t: Target | undefined) => t?.element === 'caption' || !!t?.path?.startsWith('caption');

  const adapter: TypeAdapter<LfdRecipe> = {
    vertical: 'last_few_days',
    label: 'Last Few Days',
    stageTags: LFD_KIT_STAGE_TAGS,
    guide: LFD_GUIDE,
    notFor: LFD_NOT_FOR,

    async load(q, refs) {
      const row = await readRow(q, postIdOf(refs));
      if (!row) return null;
      return { status: await statusOf(q, row), recipe: recipeOf(row), files: [...row.slide_objects] };
    },

    /** One guarded write: only in preview or review, and a caption lock only once its column exists (G2). */
    async write(ctx, next, prev) {
      const row = await rowOf(ctx);
      if (!row) return 'This Last Few Days post could not be found';
      // Before the caption_locked column exists the row reads null; the recipe may say false (no lock either way).
      const stale = staleNote({ ...recipeOf(row), captionLocked: !!row.captionLocked }, { ...prev, captionLocked: !!prev.captionLocked });
      if (stale) return stale;
      if (next.captionLocked && row.captionLocked === null) return 'Locking a hand-set caption needs the caption_locked column (db/revisions_kit_slides_a.sql), which is not applied yet; nothing was written';
      return (await save(ctx.q, row.id, next)) ? null : 'The post is not in review (or is locked), so nothing was written';
    },

    elements: (r) => houseElements(elementsOf(mods, r), setAsides),
    field: (r, path) => {
      const def = rawField(r, path);
      return def && houseField(def, setAsides);
    },
    resolveTarget: targetOf,
    afterChange(_ctx, next, prev) {
      const touched = followStories(mods, next, prev);
      // A new photo on a hand-edited slide goes into its HTML (a custom slide keeps its photos inline).
      if (next.render.slides.length === prev.render.slides.length) followPhotos(next.render.slides as unknown as Rec[], prev.render.slides as unknown as Rec[], CUSTOM_DESIGN_KEY);
      return touched;
    },

    async snapshot(q, refs) {
      const row = await readRow(q, postIdOf(refs));
      if (!row) throw new Error('This Last Few Days post could not be found.');
      return { recipe: clone(recipeOf(row)), files: [...row.slide_objects] };
    },

    async restore(q, refs, snap) {
      const row = await readRow(q, postIdOf(refs));
      if (!row) throw new Error('This Last Few Days post is gone.');
      const rec = clone(snap.recipe as LfdRecipe);
      // A snapshot from before the column existed restores to unlocked once it does.
      if (rec.captionLocked === null && row.captionLocked !== null) rec.captionLocked = false;
      if (same(recipeOf(row), rec)) return;
      if (!(await save(q, row.id, rec))) throw new Error('The post is not in review, so it could not be restored.');
    },

    /** remove, move, add (an empty slot swap_item fills) and cover; the stories' slides, mosaic and caption follow (afterChange). */
    async arrange(_ctx, r, a) {
      const i = storyOf(r, a.target);
      const structure: Touched[] = [{ element: 'post', what: 'structure' }];
      const slides = r.render.slides;
      const change = (summary: string, touched = structure): Change<LfdRecipe> => ({ next: r, summary, touched });
      if (a.op === 'remove') {
        if (i < 0) return bad('remove needs a story (element story-N).');
        const gone = r.stories.splice(i, 1)[0]!;
        slides.splice(i + 1, 1);
        const c = coverOf(r.render);
        if (c?.lfdCover?.meme && isMeme(gone) && c.lfdCover.meme.url === gone.photo.src) delete c.lfdCover.meme;
        return change(`Removed story ${i + 1}`);
      }
      if (a.op === 'move') {
        if (i < 0 || !a.to) return bad('move needs a story and to (its new story number).');
        const to = Math.max(1, Math.min(a.to, r.stories.length)) - 1;
        const [s] = r.stories.splice(i, 1);
        const [sl] = slides.splice(i + 1, 1);
        r.stories.splice(to, 0, s!);
        slides.splice(to + 1, 0, sl!);
        return change(`Moved story ${i + 1} to story ${to + 1}`);
      }
      if (a.op === 'add') {
        const to = Math.max(1, Math.min(a.to ?? r.stories.length + 1, r.stories.length + 1)) - 1;
        r.stories.splice(to, 0, { key: `slot-${newId()}`, lane: 'rundown', origin: 'seed', url: '', outlet: '', major: null, net: null, lead: null, setup: '', headline: '', highlight: '', names: [], body: '', photo: { src: '', credit: '', kind: 'scene' }, pending: true });
        slides.splice(to + 1, 0, blankSlide(slides[0]?.canvas));
        return change(`Added an empty story slot as story ${to + 1}; fill it with swap_item`);
      }
      if (a.op === 'cover') {
        const c = coverOf(r.render);
        if (!c?.lfdCover) return bad('This post has no cover slide.');
        const kind = a.kind?.trim() ?? '';
        // A story number, or a story target with no kind (or kind meme), puts that story's meme on the cover; a named
        // mode (mosaic, ai_image) always means that mode, whatever story was targeted.
        if (/^\d+$/.test(kind) || (i >= 0 && (!kind || kind === 'meme'))) {
          const s = r.stories[/^\d+$/.test(kind) ? Number(kind) - 1 : i];
          if (!s || !isMeme(s)) return bad('Only a meme story\'s picture can become the cover; use generate for an AI cover.');
          c.lfdCover.meme = { url: s.photo.src };
          delete c.lfdCover.image;
          return change('The story\'s meme is now the cover', [{ element: 'cover', what: 'media' }]);
        }
        const why = setCoverMode(r, kind);
        return why ? bad(why) : change(`Cover is now ${kind}`, [{ element: 'cover', what: 'look' }]);
      }
      return bad(`arrange ${a.op} is not something Last Few Days does (remove, move, add, cover).`);
    },
    // browse lists 20 by default (50 at most). A swap topic takes the waiting story whose headline holds the most of
    // its words, at least half of them (pools.pickItem below): a natural topic ("OpenAI funding news") finds its story.
    rules: { minElements: 5, maxElements: 6, count: (r) => r.stories.length, unit: 'stories', browseLimit: 20, browseMax: 50, itemUnit: 'story' },

    pools: {
      /** The swap's pick: a link exactly (one not waiting goes to the remake as is), a topic by most words, else the best. */
      async pickItem(ctx, _r, _target, a) {
        const list = await this.items!(ctx, undefined, 50);
        const pick = pickItem(list, { topic: a.topic, url: a.url }, { unit: 'story', match: 'most', text: (x) => (x as PoolStory).headline });
        if ('item' in pick) return { item: pick.item };
        return a.url?.trim() ? {} : notFound(pick.none);
      },
      async items(ctx, query, limit) {
        const rec = ctx.post.recipe as LfdRecipe;
        const keys = new Set(rec.stories.map((s) => s.key));
        const urls = new Set(rec.stories.map((s) => s.url));
        const list = (await deps.pool(ctx.q)).filter((x) => !keys.has(x.key) && !urls.has(x.url) && (!query || x.headline.toLowerCase().includes(query)));
        return list.slice(0, limit).map((x): PoolStory => ({ id: x.key, headline: x.headline, outlet: x.outlet, url: x.url }));
      },
      async photos(ctx, _query, limit) {
        const rec = ctx.post.recipe as LfdRecipe;
        return rec.stories.slice(0, limit).map((s, i) => ({ id: `story-${i + 1}`, photo: s.photo?.src ?? null, credit: s.photo?.credit ?? null, source: s.photoSource ?? null, trace: s.photoTrace ?? [] }));
      },
    },

    engines: {
      /** The news writer (a story, from its article) or the caption writer (the caption), with the request riding along. */
      async writer(_ctx, i, m) {
        const rec = i.recipe;
        if (isCaption(i.target)) {
          const live = rec.stories.filter((s) => !s.pending);
          const r = await deps.captionLines({ stories: live, instruction: personRequestLine('the Instagram caption', i.brief) }, m);
          m.check();
          if ('error' in r) return failed(`The caption writer could not write it (${r.error}).`, m.spent);
          return { patch: [{ path: 'caption', value: mods.composeCaption(live.map(mods.readyFromSaved), r.lines).caption }], note: 'The caption is locked against rebuilds.' };
        }
        const k = storyOf(rec, i.target);
        if (k < 0) return bad('write needs a story (element story-N or a path stories/N/...) or the caption.');
        const s = rec.stories[k]!;
        if (s.pending) return bad(`Story ${k + 1} is an empty slot; fill it with swap_item.`);
        const field = segments(i.target.path ?? '')[2] as WordKey | undefined;
        if (field && !WORDS.includes(field)) return bad(`The writer writes setup, headline, highlight and body; set stories/${k + 1}/${field} instead.`);
        const source = await deps.sourceText({ url: s.url, body: s.body });
        if (!source) return failed(`Story ${k + 1}'s article could not be read, so the writer cannot run.`);
        const r = await deps.rewrite({ pick: pickOf(s, source), source, instruction: personRequestLine(`story ${k + 1}${field ? `'s ${field}` : ''}`, i.brief) }, m);
        m.check();
        if ('dropped' in r) return failed(`The writer could not write story ${k + 1} from its article (${r.dropped}).`, m.spent);
        // In the run's order, so each step's normalize sees the words before it (setup, headline, then its highlight).
        return { patch: (field ? [field] : WORDS).map((f) => ({ path: `stories/${k + 1}/${f}`, value: r[f] ?? '' })) };
      },

      /** The run's photo rung for one story, or the photo the person supplied (G1). */
      async photo(ctx, i, m) {
        const rec = i.recipe;
        const k = storyOf(rec, i.target);
        if (k < 0) return bad('find needs a story (element story-N); the cover mosaic shows the stories\' photos.');
        const s = rec.stories[k]!;
        const setAside: SetAside[] = isMeme(s) ? [{ rule: 'The meme stage places memes', where: `story ${k + 1}` }] : [];
        const path = `stories/${k + 1}/photo`;
        const given = suppliedPhoto({ url: i.url, attachment: i.attachment, query: i.query });
        if (given && 'error' in given) return bad(given.error);
        if (given) {
          const by = i.attachment ? 'attachment' : 'link';
          const value: Placed = { src: given.src, credit: given.credit, kind: 'scene', photoSource: 'finder', photoSupplied: { by, licence: given.licence ?? 'supplied by the reviewer' }, photoTrace: [...(s.photoTrace ?? []), `revision: the reviewer supplied this photo (${by})`] };
          return { patch: [{ path, value }], setAside };
        }
        if (s.pending) return bad(`Story ${k + 1} is an empty slot; fill it with swap_item.`);
        // One photo route: the photo bank, then a targeted search of the open archives.
        const { exclude } = await exclusions(ctx, rec, i.exclude);
        const query = i.query?.trim();
        const what = [s.headline, s.body].filter(Boolean).join('. ');
        const hit = await (deps.photoRoute ?? livePhotoRoute)({ what, ...(query ? { query } : {}), size: { width: 1080, height: 1350 }, exclude });
        m.check();
        if (!hit || exclude.has(hit.url)) return failed(`No photo found for "${query || what.slice(0, 120)}" in the photo bank or the open archives (not in this post, the last two posts, or published in the last 20 days); try other words.`, m.spent);
        const value: Placed = { src: hit.url, credit: hit.credit, kind: 'scene', photoSource: 'finder', photoTrace: [`revision: ${hit.source} photo for "${query || what.slice(0, 60)}"`] };
        return { patch: [{ path, value }], setAside };
      },

      /** The AI cover (Jev's direction, the cover prompt writer, one image), stored under a new key. */
      async media(ctx, i, m) {
        if (i.kind !== 'image') return notFor('Last Few Days makes still images only.');
        if (slideOfTarget(i.target, 1) !== 1) return bad('Last Few Days makes an AI image only for the cover (target cover).');
        const rec = i.recipe;
        const c = coverOf(rec.render);
        if (!c?.lfdCover) return bad('This post has no cover slide.');
        const row = await rowOf(ctx);
        if (!row) return notFound('This Last Few Days post could not be found.');
        const live = rec.stories.filter((s) => !s.pending);
        const r = await deps.aiCover({
          stories: live.map((s) => ({ headline: s.headline, body: s.body })),
          photos: live.filter((s) => !isMeme(s) && s.photo?.src).map((s) => ({ url: s.photo.src, headline: s.headline, kind: s.photo.kind })),
          objectPath: `lfd/${row.slug}/cover-ai.rev${newId()}.jpg`,
          brief: i.brief,
        }, m);
        m.check();
        if ('error' in r) return failed(`The AI cover could not be made (${r.error}).`, m.spent);
        const patch = [{ path: 'cover/image/url', value: `storage:${r.object}` }];
        if (!c.lfdCover.hook) {
          const h = mods.nextLfdCoverHook(null, live.length);
          patch.push({ path: 'cover/hook/text', value: h.text }, ...(h.accent ? [{ path: 'cover/hook/accent', value: h.accent }] : []));
        }
        return { patch };
      },

      /** One custom HTML slide (D5, D6) from the slide design call. */
      async designer(ctx, i, m) {
        const slides = i.recipe.render.slides;
        const k = i.target.element === 'follow' ? slides.length : slideOfTarget(i.target, 1) ?? 0;
        const sl = slides[k - 1];
        if (!sl) return bad('design needs a slide (cover, story-N or follow).');
        const { [CUSTOM_DESIGN_KEY]: _old, ...plain } = sl as unknown as Rec;
        const neighbours = [slides[k - 2], slides[k]].filter(Boolean).map((x) => ({ layoutVariant: x!.layoutVariant, canvas: x!.canvas ?? 'black' }));
        const r = await deps.design({ typeDesign: LFD_GUIDE.design, typeLabel: 'Last Few Days', brief: i.brief, slide: plain, neighbours }, m);
        m.check();
        if (!r.html?.trim()) return failed('The designer returned nothing, so the slide was not changed.', m.spent);
        return { patch: [{ path: `slides/${k}/${CUSTOM_DESIGN_KEY}`, value: JSON.stringify({ html: r.html, brief: i.brief, at: ctx.now().toISOString() }) }] };
      },

      /** A different story in a slot: a passed-over story (the pool) or a link, written by the news writer, with a new photo. */
      async remake(ctx, i, m) {
        const rec = i.recipe;
        const k = storyOf(rec, i.target);
        if (k < 0) return bad('swap_item needs a story slot (element story-N).');
        const picked = i.item as PoolStory | undefined;
        let item: { key: string; headline: string; url: string; outlet: string; body: string } | null = null;
        if (picked) item = (await deps.pool(ctx.q)).find((x) => x.key === picked.id) ?? null;
        else if (i.url) {
          const got = await deps.readLink(i.url);
          if (!got) return failed('That page could not be read (a paywall, or too little text), so no story was swapped in.');
          if (rec.stories.some((s) => s.key === got.key || s.url === i.url)) return bad('That story is already in this post.');
          item = { ...got, url: i.url };
        }
        if (!item) return notFound('There is no passed-over story left to use.');
        const old = rec.stories[k]!;
        const fresh: LfdStory = { key: item.key, lane: old.pending ? 'rundown' : old.lane, origin: i.url ? 'seed' : old.origin, url: item.url, outlet: item.outlet, major: null, net: null, lead: null, setup: '', headline: item.headline, highlight: '', names: [], body: item.body.slice(0, 400), photo: { src: '', credit: '', kind: 'scene' } };
        const source = (await deps.sourceText({ url: item.url, body: item.body })) ?? (item.body.length >= 500 ? item.body : null);
        if (!source) return failed('The new story\'s article is too thin to write from, so nothing was swapped.');
        const words = await deps.rewrite({ pick: pickOf(fresh, source), source, ...(i.topic && !i.url ? { instruction: personRequestLine(`story ${k + 1}`, `make it about ${i.topic}`) } : {}) }, m);
        m.check();
        if ('dropped' in words) return failed(`The writer could not write the new story from its article (${words.dropped}).`, m.spent);
        rec.stories[k] = fresh;
        applyWords(mods, rec, k, { setup: words.setup, headline: words.headline, highlight: words.highlight, body: words.body });
        const { exclude, ledger } = await exclusions(ctx, rec);
        const found = await deps.findPhoto({ pick: pickOf(rec.stories[k]!, source), exclude, ledger }, m);
        m.check();
        if (!found.photo?.src || exclude.has(found.photo.src) || !found.photo.credit?.trim()) return failed('The new story was written, but no usable photo was found for it, so nothing was swapped.', m.spent);
        Object.assign(rec.stories[k]!, { photo: found.photo, photoSource: found.source ?? 'finder', photoTrace: [...found.trace, `revision: swapped in for "${old.headline || 'an empty slot'}"`] });
        const slide = rec.render.slides[k + 1] as unknown as Rec;
        if (slide.photoKind === 'meme') delete slide.photoKind;
        const c = coverOf(rec.render);
        if (c?.lfdCover?.meme && isMeme(old) && c.lfdCover.meme.url === old.photo.src) delete c.lfdCover.meme;
        return { change: { next: rec, summary: `Swapped story ${k + 1} for "${rec.stories[k]!.headline}" (${item.outlet})`, touched: [{ element: `story-${k + 1}`, what: 'structure' }], factsChanged: true } };
      },
    },

    estimates: {
      // WRITE_USD holds the fact checks; the agent adds the type's own check price once (factCheckUsd) for a step
      // that can change a fact, so it is not added here too.
      write: () => WRITE_USD,
      // The photo route is free (the bank and the open archives).
      find: () => 0,
      generate: () => COVER_USD,
      design: () => DESIGN_USD,
      swap_item: () => WRITE_USD + PHOTO_USD,
    },
    // The kit's own check after a step: one Haiku call per story, about a cent (FACT_USD is the generous hold).
    factCheckUsd: 0.01,
    async factCheck(ctx, targets) {
      const row = await readRow(ctx.q, postIdOf(ctx.refs));
      if (!row) return { hard: ['This Last Few Days post could not be found.'], soft: [] };
      const want = targets?.length ? targets : null;
      const storyIdx = new Set<number>();
      let caption = !want;
      let cover = !want;
      for (const t of want ?? []) {
        if (t.element === 'caption' || t.path?.startsWith('caption')) caption = true;
        else if (t.element === 'post') row.stories.forEach((_, k) => storyIdx.add(k));
        else {
          const k = slideOfTarget(t, 1);
          if (k === 1) cover = true;
          else if (k && k - 2 < row.stories.length) storyIdx.add(k - 2);
        }
      }
      if (!want) row.stories.forEach((_, k) => storyIdx.add(k));
      const m = metered(ctx.meter);
      const hard: string[] = [];
      const sources: string[] = [];
      try {
        for (const [k, s] of row.stories.entries()) {
          if (s.pending) continue;
          const needed = storyIdx.has(k) || caption || cover;
          if (!needed) continue;
          const source = await deps.sourceText({ url: s.url, body: s.body });
          if (!source) {
            if (storyIdx.has(k)) hard.push(`Story ${k + 1}: its article could not be read, so its words could not be checked.`);
            continue;
          }
          sources.push(source);
          if (!storyIdx.has(k)) continue;
          const extra = designOf(row.render.slides[k + 1]);
          const copy: StoryCopy = { key: s.key, setup: s.setup, headline: s.headline, highlight: s.highlight, names: s.names, body: [s.body, extra ? htmlText(extra.html) : ''].filter(Boolean).join(' '), photo: { kind: '', query: '', subjects: [], alts: [] } };
          const r = await deps.factCheck(copy, source, m);
          if (!r.ok) hard.push(`Story ${k + 1}: ${r.why || 'a claim is not supported by its article'}`);
        }
        const all = sources.join('\n\n');
        if (caption && all) {
          const { creditsFor } = await import('@/lib/lfd/post');
          const { readyFromSaved } = await import('@/lib/memes/lfd-sim/post');
          const credits = creditsFor(row.stories.filter((s) => !s.pending).map(readyFromSaved));
          const words = row.caption.endsWith(credits) ? row.caption.slice(0, -credits.length) : row.caption;
          const r = await deps.factCheck({ key: 'caption', setup: '', headline: '', highlight: '', names: [], body: words.trim(), photo: { kind: '', query: '', subjects: [], alts: [] } }, all, m);
          if (!r.ok) hard.push(`Caption: ${r.why || 'a claim is not supported by the stories\' articles'}`);
        }
        const hook = coverOf(row.render)?.lfdCover?.hook?.text;
        if (cover && hook && all) {
          const { LFD_COVER_HOOKS } = await import('@/lib/lfd/post');
          const library = LFD_COVER_HOOKS.some((h) => new RegExp(`^${h.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{N\\}', '\\d+')}$`).test(hook));
          if (!library) {
            const r = await deps.factCheck({ key: 'cover', setup: '', headline: hook, highlight: '', names: [], body: '', photo: { kind: '', query: '', subjects: [], alts: [] } }, all, m);
            if (!r.ok) hard.push(`Cover hook: ${r.why || 'it is not supported by the stories'}`);
          }
        }
      } catch (e) {
        hard.push(`The fact check stopped: ${errText(e)}`);
      }
      return { hard, soft: [] };
    },

    async typeChecks(ctx): Promise<CheckResult> {
      const row = await readRow(ctx.q, postIdOf(ctx.refs));
      if (!row) return { hard: ['This Last Few Days post could not be found.'], soft: [] };
      const [{ LIMITS, MAX_SETUPS }, { namesFor }, { creditsFor }, { readyFromSaved }] = await Promise.all([import('@/lib/lfd/write'), import('@/lib/news-writer'), import('@/lib/lfd/post'), import('@/lib/memes/lfd-sim/post')]);
      const hard: string[] = [];
      const soft: SetAside[] = [];
      const slides = row.render.slides;
      if (slides.length > MAX_SLIDES) hard.push(`The post has ${slides.length} slides; Instagram takes ${MAX_SLIDES}.`);
      if (row.caption.length > CAPTION_MAX) hard.push(`The caption is ${row.caption.length} characters; Instagram takes ${CAPTION_MAX}.`);
      const srcs: string[] = [];
      row.stories.forEach((s, i) => {
        const n = i + 1;
        const where = `story ${n}`;
        if (s.pending) {
          hard.push(`Story ${n} is an empty slot; fill it with swap_item or remove it.`);
          return;
        }
        if (!s.photo?.src) hard.push(`Story ${n} has no photo.`);
        else if (!s.photo.credit?.trim()) hard.push(`Story ${n}'s photo has no credit.`);
        if (s.setup.length > LIMITS.setup) soft.push({ rule: `Setup ≤ ${LIMITS.setup} characters`, where });
        if (s.setup.trim() && !s.setup.trim().endsWith(':')) soft.push({ rule: 'A setup ends with a colon', where });
        if (s.headline.length > LIMITS.headline) soft.push({ rule: `Headline ≤ ${LIMITS.headline} characters`, where });
        if (s.body.length > LIMITS.body) soft.push({ rule: `Body ≤ ${LIMITS.body} characters`, where });
        if (s.highlight && !s.headline.includes(s.highlight)) soft.push({ rule: 'The highlight is words of the headline', where });
        if (!same([...s.names].sort(), [...namesFor(s.headline, s.body)].sort())) soft.push({ rule: 'Names are coloured by code', where });
        if (s.photoSupplied) soft.push({ rule: 'Photo licences are checked by the photo finder', where });
        if (isMeme(s) && s.photo?.focus) soft.push({ rule: 'Memes are shown whole', where });
        if (s.photo?.src) srcs.push(s.photo.src);
      });
      if (row.stories.filter((s) => s.setup?.trim()).length > MAX_SETUPS) soft.push({ rule: `At most ${MAX_SETUPS} setups per post`, where: 'post' });
      const live = row.stories.filter((s) => !s.pending);
      if (live.length < 5 || live.length > 6) soft.push({ rule: 'A post walks 5–6 stories', where: 'post' });
      if (new Set(srcs).size < srcs.length) soft.push({ rule: 'No photo repeats within a post', where: 'post' });
      if (hashtagsOf(row.caption).length) soft.push({ rule: 'Last Few Days carries no hashtags', where: 'caption' });
      const credits = creditsFor(live.map(readyFromSaved));
      if (row.captionLocked && credits && !row.caption.endsWith(credits)) soft.push({ rule: 'The caption ends with the stories\' Sources and Photos credits (locked caption kept as set)', where: 'caption' });
      const hook = coverOf(row.render)?.lfdCover?.hook;
      if (hook?.accent && !hook.text.includes(hook.accent)) soft.push({ rule: 'The hook\'s accent is a phrase of the hook', where: 'cover' });
      if (new Set(slides.map((sl) => sl.canvas ?? 'black')).size > 1) soft.push({ rule: 'One canvas for the whole post', where: 'post' });
      slides.forEach((sl, k) => designOf(sl) && soft.push({ rule: 'Slides are drawn from the template', where: `slide ${k + 1}` }));
      for (const p of problems.get(row.id) ?? []) {
        if (isBrokenProblem(p)) hard.push(`Render: ${p}`);
        else soft.push({ rule: 'Words fit their slide', where: p });
      }
      return { hard, soft };
    },

    async render(ctx, touched) {
      const row = await readRow(ctx.q, postIdOf(ctx.refs));
      if (!row) throw new Error('This Last Few Days post could not be found.');
      const rec = clone(recipeOf(row));
      const slides = rec.render.slides;
      slides.forEach((s, k) => (s.position = k));
      const all = touched.some((t) => t.element === 'post' || t.what === 'structure') || rec.slide_objects.length !== slides.length;
      const want = new Set<number>();
      if (all) slides.forEach((_, k) => want.add(k + 1));
      for (const t of touched) {
        if (t.element === 'follow') want.add(slides.length);
        else if (t.element === 'caption') continue;
        else {
          const k = slideOfTarget({ element: t.element }, 1);
          if (k && k <= slides.length) want.add(k);
        }
      }
      // G3: a story photo the mosaic shows redraws the cover too.
      const c = coverOf(rec.render);
      if (touched.some((t) => t.what === 'media' && t.element.startsWith('story-')) && c && !c.lfdCover?.meme && !c.lfdCover?.image) want.add(1);
      const id = newId();
      const keyOf = (n: number) => `lfd/${row.slug}/slide-${String(n).padStart(2, '0')}.rev${id}.jpg`;
      const objects = slides.map((_, k) => rec.slide_objects[k] ?? '');
      const found: string[] = [];
      const templ = [...want].filter((n) => !designOf(slides[n - 1]));
      if (templ.length) {
        const out = await deps.renderSlides({ slug: row.slug, post: rec.render, slides: templ.map((n) => ({ slide: n, key: keyOf(n) })) });
        for (const r of out) {
          found.push(...[...r.fitProblems, ...r.renderProblems].map((p) => `slide ${r.slide}: ${p}`));
          if (r.file) objects[r.slide - 1] = r.file;
          else found.push(`slide ${r.slide}: not stored`);
        }
      }
      for (const n of [...want].filter((k) => designOf(slides[k - 1]))) {
        try {
          const r = await deps.renderHtml(designOf(slides[n - 1])!.html, keyOf(n));
          found.push(...r.problems.map((p) => `slide ${n}: ${p}`));
          if (r.file) objects[n - 1] = r.file;
          else found.push(`slide ${n}: not stored`);
        } catch (e) {
          found.push(`slide ${n}: could not be drawn (${errText(e)})`);
        }
      }
      rec.slide_objects = objects;
      problems.set(row.id, found);
      if (!(await save(ctx.q, row.id, rec))) throw new Error('The post is not in review, so the render was not saved.');
      const images = await Promise.all([...want].sort((a, b) => a - b).map((n) => objects[n - 1]).filter(Boolean).map((k) => deps.imageUrl(k!)));
      return { files: objects, images };
    },

    async view(ctx, target) {
      const row = await readRow(ctx.q, postIdOf(ctx.refs));
      if (!row) return [];
      const k = target?.element === 'follow' ? row.slide_objects.length : slideOfTarget(target, 1);
      const keys = k ? [row.slide_objects[k - 1]].filter((x): x is string => !!x) : row.slide_objects;
      return Promise.all(keys.map((x) => deps.imageUrl(x)));
    },

    unschedule: (q, refs) => deps.unschedule(q, postIdOf(refs)),
  };
  return adapter;
}

/** The type's own reasons for the tools it doesn't have (said by the kit; coverage doesn't count them). */
export const LFD_NOT_FOR = {
  time: 'Last Few Days slides are stills; a golden video slide is set by the video finder.',
  voice: 'Last Few Days has no voiceover.',
  score: 'Last Few Days has no music or sound.',
  browse: 'Last Few Days has no music, sound effects or voices.',
} as const;
/** The tools a Last Few Days kit has, declared before it is built (tests/revisions-coverage.test.ts checks the built kit). */
export const LFD_TOOLS = ['browse', 'set', 'arrange', 'write', 'find', 'generate', 'design', 'edit_html', 'swap_item'] as const;

/** The kit for `deps`; it builds on first use (loading the run's helpers `set` needs), so creating it opens nothing. */
export function createLastFewDaysKit(deps: LfdKitDeps): LazyKit {
  return lazyKit('last_few_days', 'Last Few Days', LFD_KIT_STAGE_TAGS, LFD_GUIDE, { tools: LFD_TOOLS, notFor: LFD_NOT_FOR }, async () => {
    const adapter = lfdAdapter(deps, await loadMods());
    // Photos stay inline in a slide's HTML, so there are no placeholders. A story's photo still changes on a hand-edited slide.
    const store = slideHtmlStore<LfdRecipe>({
      adapter,
      slides: (r) => r.render.slides as unknown as Rec[],
      renderPost: (r) => r.render,
      slideHtml: async (post, i) => (await import('@/lib/social/render/fit-check')).oneSlideHtml(post, i),
      key: CUSTOM_DESIGN_KEY,
      elementOfSlide,
      open: (p) => /^stories\/\d+\/photo(\/|$)/.test(p),
    });
    return withHtml(withThemeFollows(createKit(adapter), canvasesOf((k, n) => (k === 1 ? 'cover' : k === n ? 'follow' : `story-${k - 1}`)), 'canvas', SLIDE_CANVAS_RESTYLES), store, slideDesigner(deps.design, 'Last Few Days', store), LFD_GUIDE.design, DESIGN_USD);
  });
}

/** Live deps load lazily on first use. */
const lazyLive = new Proxy({} as LfdKitDeps, {
  get(_t, key: keyof LfdKitDeps) {
    if (key === 'newId') return undefined;
    return async (...a: unknown[]) => {
      const { liveLfdKitDeps } = await import('./last-few-days/live');
      return (liveLfdKitDeps[key] as (...x: unknown[]) => unknown)(...a);
    };
  },
});

export const lastFewDaysKit: RevisionKit = createLastFewDaysKit(lazyLive);