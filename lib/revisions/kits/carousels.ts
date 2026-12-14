/**
 * Revisions that do anything: the Carousels kit (CONTRACT.md §4), as an adapter on the shared toolbox (D24, D25).
 *
 * Recipe = what `social.posts` stores for the post: `render` (every slide's fields, the caption and its credits),
 * `draft` (the cover options, the chosen cover, the follow topic and each slide's words the fact-checker reads),
 * `slide_objects` (the stored JPEGs) and `caption`. Every field of it is reachable by `set` (D1): the adapter lists
 * them as FieldDefs and the toolbox runs the tools on them.
 *
 * The type's own engines stay: the Editor and captioner (write), the photo chain (find), the slide design call
 * (design) and a pinned run (swap_item, a NEW post), each returning a patch the shared `set` checks. `render` redraws
 * what a change touched, each slide to a NEW storage key (`posts/<slug>/slide-NN.rev<id>.jpg`), never overwriting or
 * deleting a file, then rebuilds the caption's photo credits (G3). Writes are guarded: only while the post is in
 * preview or review (the engine sends approved or scheduled posts back to review first, via `unschedule`).
 *
 * Slide numbers are 1-based and positional (slide 1 is the cover); a structure change renumbers them.
 */
import { randomUUID } from 'node:crypto';

import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Post as RenderPost, SlideCopy, SpanRun } from '@/lib/social/render/types';
import type { Query } from '@/lib/social/store/pg';

import type { CheckResult, FieldKind, KitCtx, RevisionKit, SetAside, Target, ToolResult, Touched, TouchedWhat } from '../kit';
import { followPhotos, slideDesigner, slideHtmlStore } from '../toolbox/slide-html-store';
import { canvasesOf, SLIDE_CANVAS_RESTYLES, withThemeFollows } from '../toolbox/theme-follows';
import { bad, clone, createKit, isResult, notFor, staleNote, type LazyKit, errText, failed, lazyKit, metered, normPath, notFound, same, suppliedPhoto, withHtml, type Change, type ElementDef, type FieldDef, type TypeAdapter } from '../toolbox';
import type { PostSnapshot } from '../types';

import {
  CUSTOM_DESIGN_KEY,
  designOf,
  designValue,
  getAt,
  hashtagsOf,
  htmlText,
  isBrokenProblem,
  isSpanRun,
  parseHashtags,
  parseJson,
  patternOf,
  personRequestLine,
  respan,
  runText,
  segments,
  setAt,
  houseElements,
  houseField,
  slideOfTarget,
  spanValue,
  withHashtags,
  type Metered,
  type RenderedSlide,
} from './carousels/common';
import type { DesignInput } from './carousels/design-live';
import { livePhotoRoute, type PhotoRoute } from '../toolbox/engines/bank-then-search';
import { liveImageMaker, makeImageFor, MADE_IMAGE_USD, type ImageMaker } from '../toolbox/engines/made-image';

// ── Constants ────────────────────────────────────────────────────────

export const CAROUSELS_KIT_STAGE_TAGS = ['writer', 'editor', 'captioner', 'fact-check', 'photo', 'layout', 'canvas', 'design', 'render', 'selection'] as const;
/** One Claude call held at the pipeline's per-call reserve (lib/social/pipeline/live-stages.ts CALL_RESERVE_USD): a ceiling, not a price. */
export const CALL_USD = 0.2;
/** One photo-chain search for one slide (descriptions/carousels.ts CAROUSEL_PHOTO_SWAP_ESTIMATE_USD). */
export const PHOTO_USD = 0.05;
/** A swap's run is held to the run cap (lib/social/overnight/config.ts DEFAULT_RUN_CAP_USD); it is priced at what runs really cost. */
export const SWAP_USD = 2;

/**
 * What the paid steps really cost, from recorded runs (Tommy, 2026-12-13: "Always the real cost"): the median of
 * finished manual runs (a swap is one), and the median per stage in `social.runs.cost_by_stage` (editor = a slide
 * rewrite, captioner = a caption rewrite, design, fact-checker). Read with the post (`recordedCosts`, hourly); these
 * are the medians measured 2026-12-13, used when the runs can't be read.
 */
export type RecordedCosts = { swap: number; write: number; caption: number; design: number; factCheck: number };
export const RECORDED_FALLBACK: RecordedCosts = { swap: 0.79, write: 0.21, caption: 0.06, design: 0.07, factCheck: 0.04 };
const RECORDED_TTL_MS = 60 * 60 * 1000;
export const LIMITS = { cover: 90, headline: 45, headlineMin: 15, body: 140, slide: 168, quote: 140, caption: 2200 } as const;
const MAX_SLIDES = 10;

const CANVASES = ['black', 'green', 'orange', 'white'] as const;
const LAYOUTS = ['cover', 'text', 'landing', 'stat', 'split_stat', 'quote', 'image', 'follow'] as const;
const TEMPLATES = [
  'cover-bleed', 'cover-split', 'cover-logo', 'cover-icon',
  'story-photo-below', 'story-photo-top', 'story-full-bleed', 'story-landing', 'story-text-top', 'story-text-low',
  'stat-backdrop', 'stat-plain', 'quote-speaker', 'quote-backdrop', 'quote-type-led', 'spread-text-bottom', 'spread-text-top',
] as const;
const STORY_TYPES = ['ai_funding', 'model_launch', 'agents', 'safety', 'policy', 'infrastructure', 'benchmark', 'leadership', 'deal', 'research', 'tech'] as const;

// ── Recipe ───────────────────────────────────────────────────────────

type DraftLine = { text: string; facts: string[] };
type DraftSlide = { type?: string; headline: DraftLine; body: DraftLine | null; quote_id?: string | null; quote_excerpt?: string | null; number_ids?: string[]; visual?: { kind: string; query: string }; fallback_visual?: { kind: string; query: string }; [k: string]: unknown };
export type CarouselDraft = { cover_options: Array<{ text: string; facts?: string[]; [k: string]: unknown }>; chosen_cover: number; slides: DraftSlide[]; follow_topic?: string; caption?: DraftLine; [k: string]: unknown };
export type CarouselRecipe = { render: RenderPost; draft: CarouselDraft | null; slide_objects: string[]; caption: string };
type Row = CarouselRecipe & { id: string; slug: string; status: string; story_id: string | null; brief: BriefLike | null };
type BriefLike = { quotes?: Array<{ text: string }>; numbers?: Array<{ value: string }>; facts?: Array<{ text: string }>; background?: Array<{ text: string }>; the_news?: { text: string }; article_photos?: Array<{ caption: string | null; credit: string | null; url: string | null }> };

/** A found photo (lib/social/photos/find.ts Photo, plus the stock scene it was searched for). */
export type FoundPhoto = { url: string; credit: string; source?: string; /** What the slide's layout treats the photo as; unset, it is read from `source`. */ kind?: 'subject' | 'scene' | 'logo'; width?: number | null; height?: number | null; plate?: 'light' | 'dark'; qid?: string | null; subject?: string | null; scene?: string };
export type FactFlag = { part: 'cover' | 'slide' | 'caption' | 'caption_read'; number: number | null; quoted: string; why: string };

export type CarouselsKitDeps = {
  /** Draw the post and store ONLY the listed slides, each under its (new) key. No model, no cost. */
  renderSlides: (input: { slug: string; post: RenderPost; slides: Array<{ slide: number; key: string }> }) => Promise<RenderedSlide[]>;
  /** Draw a custom-designed slide's HTML and store it under `key`. */
  renderHtml: (html: string, key: string) => Promise<{ file: string; png: Buffer | null; problems: string[] }>;
  /** A viewable link to a stored slide image. */
  imageUrl: (key: string) => Promise<string>;
  /** The carousel Fact-checker on a draft built from the slides as they are. Charges the meter. */
  factCheck: (input: { brief: unknown; draft: unknown }, m: Metered) => Promise<{ ok: true; flags: FactFlag[]; mainClaimFalse: boolean } | { ok: false; reason: string }>;
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: PhotoRoute;
  /** An AI-made image, only when the person asks (generate). Default: the live maker; tests stub it. */
  makeImage?: ImageMaker;
  /** The old photo chain for one slide. Revisions no longer call it: find takes the photo route. */
  findPhoto: (input: { brief: unknown; draft: unknown; slide: number; exclude: ReadonlySet<string>; hint?: string }, m: Metered) => Promise<FoundPhoto | null>;
  /** The Editor with the person's request riding along: new words for slide `slide` (1 = the chosen cover). */
  rewrite: (input: { brief: unknown; draft: unknown; slide: number; instruction: string }, m: Metered) => Promise<{ headline?: string; body?: string } | { error: string }>;
  /** The captioner with the person's request riding along: the caption as the pipeline finishes it. */
  rewriteCaption: (input: { brief: unknown; draft: unknown; instruction: string; seed: string }, m: Metered) => Promise<{ caption: string } | { error: string }>;
  /** One custom slide design (HTML). Charges the meter. */
  design: (input: DesignInput, m: Metered) => Promise<{ html: string; note?: string }>;
  /** The idea pool: the newest run's shortlist and the person's seeds (free). */
  ideas: (q: Query) => Promise<Array<{ storyId: string; title: string; url: string | null; score: number; posted: boolean }>>;
  /** The add-an-idea path for a link (Carousels seeding). */
  addSeed: (q: Query, url: string) => Promise<{ storyId: string; title: string }>;
  /** A pinned run that makes the story into a new carousel; null when a run is already queued. */
  startRun: (q: Query, storyId: string) => Promise<string | null>;
  /** Photos published in the last 20 days (CI-32). */
  ledger: (q: Query, now: Date) => Promise<Iterable<string>>;
  unschedule: (q: Query, postId: string) => Promise<{ ok: boolean; note: string }>;
  /** Recorded medians (RecordedCosts); a figure it can't read is left out and RECORDED_FALLBACK's is used. */
  recordedCosts?: (q: Query) => Promise<Partial<RecordedCosts>>;
  newId?: () => string;
};

const postIdOf = (refs: ActionTarget) => refs.postId ?? '';

async function readRow(q: Query, postId: string): Promise<Row | null> {
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return null;
  const { rows } = await q(`SELECT id::text AS id, slug, story_id, status, brief, draft, render, caption, slide_objects FROM social.posts WHERE id = $1::uuid`, [postId]);
  const r = rows[0] as (Omit<Row, 'slide_objects' | 'caption'> & { slide_objects: string[] | null; caption: string | null }) | undefined;
  if (!r) return null;
  return { ...r, slide_objects: r.slide_objects ?? [], caption: r.caption ?? r.render?.caption ?? '' };
}

const recipeOf = (r: Row): CarouselRecipe => ({ render: r.render, draft: r.draft, slide_objects: r.slide_objects, caption: r.caption });

/** One write of the whole recipe, only while the post is in preview or review. */
async function save(q: Query, id: string, rec: CarouselRecipe): Promise<boolean> {
  const { rows } = await q(
    `UPDATE social.posts SET render = $2::jsonb, draft = $3::jsonb, slide_objects = $4::jsonb, caption = $5
      WHERE id = $1::uuid AND status IN ('preview', 'review') RETURNING id`,
    [id, JSON.stringify(rec.render), rec.draft === null ? null : JSON.stringify(rec.draft), JSON.stringify(rec.slide_objects), rec.caption],
  );
  return rows.length === 1;
}

async function statusOf(q: Query, post: Row): Promise<PostSnapshot['status']> {
  if (post.status === 'rejected' || post.status === 'published' || post.status === 'preview') return post.status;
  const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'carousels' AND native_ref = $1`, [post.id])).rows[0]?.id as string | undefined;
  if (!item) return 'review';
  const slot = await q(`SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`, [item]);
  if (slot.rows.length) return 'scheduled';
  const ok = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1 AND decision = 'approved'`, [item]);
  return ok.rows.length ? 'approved' : 'review';
}

// ── Field specs (every SlideCopy field the renderer reads) ──────────

type Spec = { kind: FieldKind; options?: readonly string[]; span?: true; words?: true; what: TouchedWhat; limit?: string; json?: true; range?: [number, number] };
const T = (what: TouchedWhat, o: Partial<Spec> = {}): Spec => ({ kind: 'text', what, ...o });
const E = (options: readonly string[], what: TouchedWhat = 'look'): Spec => ({ kind: 'enum', options, what });
const B = (what: TouchedWhat = 'look'): Spec => ({ kind: 'bool', what });

const SLIDE_SPECS: Record<string, Spec> = {
  headline: T('words', { span: true, words: true, limit: 'cover ≤ 90 chars; other slides 15–45 (house rule). A string keeps the coloured phrases; a list of {text, role: narrative|hook|pivot} sets them' }),
  body: T('words', { span: true, words: true, limit: '≤ 140 chars; headline + body ≤ 168 (house rule). String or span list' }),
  bodyBottom: T('words', { span: true, words: true, limit: 'second body paragraph under the photo. String or span list' }),
  title: T('words', { span: true, words: true, limit: 'the big number on a stat slide (numbers only from the brief). String or span list' }),
  quoteText: T('words', { span: true, words: true, limit: 'quote slides: only words a brief quote says. String or span list' }),
  quoteBy: T('words', { words: true }),
  quoteRole: T('words', { words: true }),
  note: T('words', { words: true, limit: 'landing slide muted line' }),
  numberNote: T('words', { words: true, limit: 'what the big number counts' }),
  secondNumber: T('words', { words: true, limit: 'split stat: the second (orange) number, from the brief' }),
  secondNote: T('words', { words: true }),
  photoCaption: T('words', { words: true, limit: 'name + role baked on the photo' }),
  storySpecificLine: T('words', { words: true, limit: 'closing follow slide line' }),
  altText: T('words', { limit: 'screen-reader text' }),
  layoutVariant: E(LAYOUTS, 'structure'),
  template: E(TEMPLATES),
  canvas: E(CANVASES),
  coverMode: E(['bleed', 'split', 'logo', 'icon']),
  photoTreatment: E(['card', 'bottom-fade']),
  photoPlacement: E(['below', 'top']),
  textAnchor: E(['top', 'bottom']),
  fade: E(['normal', 'strong']),
  bleedText: E(['bottom', 'top']),
  photoKind: E(['subject', 'scene', 'logo', 'meme'], 'media'),
  logoPlate: E(['light', 'dark'], 'media'),
  iconSide: E(['right', 'left']),
  panoramaSide: E(['left', 'right'], 'structure'),
  icon: T('look', { limit: 'a Lucide icon name the renderer knows; drawn when the slide has no photo' }),
  photoBleed: B(),
  logoWide: B('media'),
  photoIsSpeaker: B('media'),
  lightCanvas: B(),
  photoUrl: { kind: 'media', what: 'media', limit: 'http(s) or storage: URL; set photoCredit with it' },
  photoCredit: T('media', { limit: 'short credit + licence, e.g. SOURCE · LICENCE' }),
  'photoFocus/x': { kind: 'number', what: 'look', range: [0, 1], limit: 'crop centre 0–1 (0 = left)' },
  'photoFocus/y': { kind: 'number', what: 'look', range: [0, 1], limit: 'crop centre 0–1 (0 = top)' },
  photoFocus: T('look', { json: true, limit: '{x, y} 0–1, or null for centre' }),
  sides: T('words', { json: true, words: true, limit: 'list of {label, text}' }),
  'sides/#/label': T('words', { words: true }),
  'sides/#/text': T('words', { words: true }),
  artifact: T('words', { json: true, words: true, limit: '{kind, text?, imageUrl?, attribution?, sourceLine?} or null' }),
  'artifact/kind': E(['headline', 'tweet', 'paper_figure', 'filing_excerpt'], 'look'),
  'artifact/text': T('words', { words: true }),
  'artifact/imageUrl': { kind: 'media', what: 'media' },
  'artifact/attribution': T('words', { words: true }),
  'artifact/sourceLine': T('words', { words: true }),
  chartData: T('words', { json: true, words: true, limit: '{kind, title?, points: [{label, value, role?}], sourceLine?} or null; values only from the brief' }),
  'chartData/kind': E(['bar_comparison', 'trend_curve', 'flywheel', 'before_after'], 'look'),
  'chartData/title': T('words', { words: true }),
  'chartData/sourceLine': T('words', { words: true }),
  'chartData/points': T('words', { json: true, words: true }),
  'chartData/points/#/label': T('words', { words: true }),
  'chartData/points/#/value': { kind: 'number', what: 'words', words: true },
  'chartData/points/#/role': E(['subject', 'comparison'], 'look'),
};

/** The slide fields shown on every slide (set or not), so the agent sees what it can reach. */
const ALWAYS = Object.keys(SLIDE_SPECS).filter((k) => !k.includes('#') && !k.startsWith('artifact/') && !k.startsWith('chartData/') && !k.startsWith('sides') && k !== 'photoFocus');

// ── Draft lines (kept in step with the slides so the fact-checker reads what shows) ──

const draftIndex = (draft: CarouselDraft | null, n: number) => (draft && n >= 2 && n - 2 < draft.slides.length ? n - 2 : -1);

/** The words a slide's photo search starts from: the draft's own visual request for it, else its headline's first words. */
function photoWords(draft: CarouselDraft | null, n: number, s: SlideCopy): string {
  const v = (n === 1 ? draft?.cover_options[(draft.chosen_cover ?? 1) - 1] : draft?.slides[draftIndex(draft, n)])?.visual as { query?: unknown } | undefined;
  const asked = typeof v?.query === 'string' ? v.query.trim() : '';
  if (asked) return asked;
  const h = s.headline == null ? '' : typeof s.headline === 'string' ? s.headline : runText(s.headline as SpanRun);
  return h.replace(/\s+/g, ' ').trim().split(' ').slice(0, 8).join(' ');
}

function mirrorToDraft(draft: CarouselDraft | null, n: number, field: string, text: string): void {
  if (!draft) return;
  if (n === 1 && field === 'headline') {
    const c = draft.cover_options[(draft.chosen_cover ?? 1) - 1];
    if (c) c.text = text;
    return;
  }
  const i = draftIndex(draft, n);
  if (i < 0) return;
  const d = draft.slides[i]!;
  if (field === 'headline') d.headline = { text, facts: d.headline?.facts ?? [] };
  else if (field === 'body') d.body = text ? { text, facts: d.body?.facts ?? [] } : null;
}

const blankDraftSlide = (): DraftSlide => ({
  type: 'story', headline: { text: '', facts: [] }, body: null, quote_id: null, quote_excerpt: null, number_ids: [],
  visual: { kind: 'thematic', query: '' }, fallback_visual: { kind: 'thematic', query: '' }, alt_visuals: [],
});

// ── Fields (the recipe as `set` reaches it; read_post's view is built from these) ──

/** The renderer's helpers `apply` needs. Loaded when the kit is first used, so importing the kit loads no renderer. */
type Mods = {
  isIcon: (name: string) => boolean;
  templateById: typeof import('@/lib/social/render/buckets').templateById;
  followLine: typeof import('@/lib/social/writer/draft').followLine;
  validFollowTopic: (topic: unknown) => boolean;
  canBleedPerson: typeof import('@/lib/social/render/from-draft').canBleedPerson;
  photoKindOf: typeof import('@/lib/social/render/from-draft').photoKindOf;
  LOGO_WIDE_ASPECT: number;
};

async function loadMods(): Promise<Mods> {
  const [{ isIcon }, { templateById }, { followLine, validFollowTopic }, { canBleedPerson, photoKindOf, LOGO_WIDE_ASPECT }] = await Promise.all([
    import('@/lib/social/render/icons'),
    import('@/lib/social/render/buckets'),
    import('@/lib/social/writer/draft'),
    import('@/lib/social/render/from-draft'),
  ]);
  return { isIcon, templateById, followLine, validFollowTopic, canBleedPerson, photoKindOf, LOGO_WIDE_ASPECT };
}

type Def = FieldDef<CarouselRecipe>;
type Rec = Record<string, unknown>;

/** A slide field the renderer reads (SLIDE_SPECS), at `slides/N/<rest>`. */
function slideField(mods: Mods, n: number, rest: string[]): Def | null {
  const key = patternOf(rest);
  if (key === CUSTOM_DESIGN_KEY) return designField(n);
  if (key === 'photo') return photoField(mods, n);
  const spec = SLIDE_SPECS[key];
  if (!spec) return null;
  return {
    path: `slides/${n}/${rest.join('/')}`,
    kind: spec.kind,
    ...(spec.options ? { options: [...spec.options] } : {}),
    ...(spec.limit ? { limit: spec.limit } : {}),
    what: spec.what,
    element: `slide-${n}`,
    ...(spec.words ? { facts: true } : {}),
    get(r) {
      const v = getAt(r.render.slides[n - 1], rest);
      return spec.span && isSpanRun(v) ? { text: runText(v), spans: v } : v ?? null;
    },
    apply: (r, value) => applySlide(mods, r, n, rest, spec, value),
  };
}

function applySlide(mods: Mods, r: CarouselRecipe, n: number, rest: string[], spec: Spec, value: unknown): string | null {
  const s = r.render.slides[n - 1];
  if (!s) return `there is no slide ${n} (the post has ${r.render.slides.length})`;
  const o = s as unknown as Rec;
  let v: unknown = value;
  if (spec.json) {
    if (v === '' || v === null) v = null;
    else if ((v = parseJson(v)) === undefined) return 'expected JSON: an object or a list';
  } else if (spec.span) {
    if (v === '' || v === null) v = null;
    else if ((v = spanValue(o[rest[0]!] as SpanRun | undefined, v)) === null) return 'expected text or a list of {text, role}';
  } else if (spec.kind === 'media' && v !== null && !/^(https?:|storage:|data:image\/)/.test(String(v))) return 'expected an http(s) or storage: URL';
  else if (spec.kind === 'number' && spec.range && (Number(v) < spec.range[0] || Number(v) > spec.range[1])) return `expected ${spec.range[0]}–${spec.range[1]}`;
  const key = patternOf(rest);
  if (key === 'icon' && v && !mods.isIcon(String(v))) return `"${String(v)}" is not an icon the renderer knows`;
  if (key === 'template' && v !== null) {
    const t = mods.templateById(v as never);
    if (t) Object.assign(o, t.apply(s));
  }
  setAt(o, rest, v);
  if (rest.length === 1 && (rest[0] === 'headline' || rest[0] === 'body')) {
    const now = o[rest[0]];
    mirrorToDraft(r.draft, n, rest[0], isSpanRun(now) ? runText(now) : typeof now === 'string' ? now : '');
  }
  return null;
}

/** A custom design on slide n: `design` writes it; set can only remove it (null). */
function designField(n: number): Def {
  return {
    path: `slides/${n}/${CUSTOM_DESIGN_KEY}`,
    kind: 'text',
    limit: 'null removes the custom design (the template draws the slide again)',
    what: 'look',
    element: `slide-${n}`,
    design: true,
    facts: true,
    get(r) {
      const d = designOf(r.render.slides[n - 1]);
      return d ? { brief: d.brief, text: htmlText(d.html).slice(0, 400) } : null;
    },
    apply(r, value) {
      const o = r.render.slides[n - 1] as unknown as Rec | undefined;
      if (!o) return `there is no slide ${n}`;
      if (value === '' || value === null) {
        delete o[CUSTOM_DESIGN_KEY];
        return null;
      }
      const d = designValue(value);
      if (!d) return 'customDesign can only be removed here (null); use design to make one.';
      o[CUSTOM_DESIGN_KEY] = d;
      return null;
    },
  };
}

/** A photo for slide n (and its spread partner), placed as the photo fix places it: the finder's and the person's. */
type Placed = FoundPhoto & { supplied?: { by: string; licence: string }; blankDraft?: boolean };
function photoField(mods: Mods, n: number): Def {
  return {
    path: `slides/${n}/photo`,
    kind: 'media',
    what: 'media',
    element: `slide-${n}`,
    get: (r) => (r.render.slides[n - 1]?.photoUrl ? { url: r.render.slides[n - 1]!.photoUrl, credit: r.render.slides[n - 1]!.photoCredit ?? '' } : null),
    apply(r, value) {
      const p = (typeof value === 'string' ? parseJson(value) : value) as Placed | null | undefined;
      if (!p || typeof p !== 'object' || typeof p.url !== 'string' || !/^(https?:|storage:|data:image\/)/.test(p.url)) return 'expected a photo: {url, credit}';
      if (!String(p.credit ?? '').trim()) return 'a photo needs its credit';
      if (!r.render.slides[n - 1]) return `there is no slide ${n}`;
      if (p.blankDraft && r.draft) r.draft.slides.splice(n - 2, 0, blankDraftSlide());
      placePhoto(mods, r, n - 1, p, p.supplied);
      return null;
    },
  };
}

/** Puts a photo on slide index i (and its spread partner), as the photo fix does today. */
function placePhoto(mods: Mods, rec: CarouselRecipe, i: number, found: FoundPhoto, supplied?: { by: string; licence: string }): number[] {
  const idx = [i];
  const pair = spreadPartner(rec.render.slides, i);
  if (pair !== null) idx.push(pair);
  for (const k of idx) {
    const next = rec.render.slides[k]!;
    for (const f of ['photoUrl', 'photoCredit', 'photoKind', 'photoFocus', 'photoSize', 'logoPlate', 'logoWide', 'photoIsSpeaker', 'photoBleed', 'fade', 'bleedText', 'photoSource']) delete (next as unknown as Rec)[f];
    const kind = supplied ? 'subject' : found.kind ?? mods.photoKindOf(found as never);
    next.photoUrl = found.url;
    next.photoCredit = found.credit;
    next.photoKind = kind;
    if (found.width && found.height) next.photoSize = { w: found.width, h: found.height };
    if (found.plate) next.logoPlate = found.plate;
    if (kind === 'logo' && found.width && found.height && found.width / found.height > mods.LOGO_WIDE_ASPECT) next.logoWide = true;
    if (!supplied && mods.canBleedPerson(found as never)) next.photoBleed = true;
    if (next.layoutVariant === 'image' && kind !== 'scene' && !next.photoBleed) {
      next.layoutVariant = 'text';
      next.photoPlacement = 'top';
    }
    if (supplied) (next as unknown as Rec).photoSource = supplied;
  }
  return idx.map((k) => k + 1);
}

function slideLabel(s: SlideCopy, n: number, total: number): string {
  const kind = n === 1 ? 'cover' : s.layoutVariant;
  const spread = s.panoramaSide ? `, ${s.panoramaSide} half of a spread` : '';
  const custom = designOf(s) ? ', custom design' : '';
  return `Slide ${n} of ${total} (${kind}${spread}${custom})`;
}

const commonCanvas = (slides: SlideCopy[]) => {
  const all = new Set(slides.map((s) => s.canvas ?? 'black'));
  return all.size === 1 ? [...all][0]! : 'mixed';
};

const caption = (r: CarouselRecipe) => r.render.caption ?? r.caption;
const putCaption = (r: CarouselRecipe, text: string) => {
  r.render.caption = text;
  r.caption = text;
};

/** Every element of the post with every field, as read_post shows them. */
function elementsOf(mods: Mods, rec: CarouselRecipe): ElementDef<CarouselRecipe>[] {
  const slides = rec.render.slides;
  const elements: ElementDef<CarouselRecipe>[] = slides.map((s, i) => {
    const n = i + 1;
    // ALWAYS already holds photoFocus/x|y, artifact and chartData: each path is listed once, so `set` on it is never ambiguous.
    const keys = [...new Set([...ALWAYS, ...(s.photoFocus ? ['photoFocus/x', 'photoFocus/y'] : []), 'sides', 'artifact', 'chartData', ...(designOf(s) ? [CUSTOM_DESIGN_KEY] : [])])];
    return { id: `slide-${n}`, kind: n === 1 ? 'cover' : s.layoutVariant, label: slideLabel(s, n, slides.length), fields: keys.map((k) => slideField(mods, n, segments(k))!) };
  });
  const draft = rec.draft;
  if (draft) {
    const chosen = draft.chosen_cover;
    elements.push({
      id: 'cover-options',
      kind: 'cover',
      label: 'Cover options (the writer wrote several; the chosen one is the cover headline)',
      fields: [
        ...draft.cover_options.map((_, k): Def => ({
          path: `draft/cover_options/${k + 1}/text`,
          kind: 'text',
          limit: `≤ ${LIMITS.cover} chars`,
          what: 'words',
          element: k + 1 === chosen ? 'slide-1' : 'cover-options',
          facts: true,
          get: (r) => r.draft?.cover_options[k]?.text ?? null,
          apply(r, v) {
            const opt = r.draft?.cover_options[k];
            if (!opt) return `there is no cover option ${k + 1}`;
            opt.text = String(v);
            if (k + 1 === r.draft!.chosen_cover && r.render.slides[0]) r.render.slides[0].headline = respan(r.render.slides[0].headline, String(v));
            return null;
          },
        })),
        {
          path: 'draft/chosen_cover',
          kind: 'enum',
          options: draft.cover_options.map((_, k) => String(k + 1)),
          what: 'words',
          element: 'slide-1',
          facts: true,
          get: (r) => String(r.draft?.chosen_cover ?? ''),
          apply(r, v) {
            const k = Number(v);
            const opt = r.draft?.cover_options[k - 1];
            if (!r.draft || !opt) return `there is no cover option ${String(v)}`;
            r.draft.chosen_cover = k;
            if (r.render.slides[0]) r.render.slides[0].headline = respan(r.render.slides[0].headline, opt.text);
            return null;
          },
        },
      ],
    });
  }
  elements.push({
    id: 'caption',
    kind: 'caption',
    label: 'Instagram caption (published with its photo credits after it)',
    fields: [
      { path: 'caption', kind: 'text', limit: `caption + credits ≤ ${LIMITS.caption} chars (Instagram)`, what: 'words', element: 'caption', facts: true, get: caption, apply: (r, v) => (putCaption(r, String(v)), null) },
      {
        path: 'caption/hashtags',
        kind: 'text',
        limit: 'space-separated; carousels carry none by house rule (D16: an edit may add them)',
        what: 'words',
        element: 'caption',
        get: (r) => hashtagsOf(caption(r)).join(' '),
        apply(r, v) {
          const tags = parseHashtags(v ?? '');
          if (!tags) return 'expected hashtags like "#ai #chips"';
          putCaption(r, withHashtags(caption(r), tags));
          return null;
        },
      },
      {
        path: 'attributionBlock',
        kind: 'text',
        limit: 'the Photos credits; rebuilt from the slides on render',
        what: 'words',
        element: 'caption',
        get: (r) => r.render.attributionBlock ?? null,
        apply(r, v) {
          if (v) r.render.attributionBlock = String(v);
          else delete r.render.attributionBlock;
          return null;
        },
      },
    ],
  });
  const followAt = slides.findIndex((s) => s.layoutVariant === 'follow');
  elements.push({
    id: 'post',
    kind: 'post',
    label: 'Whole post',
    fields: [
      { path: 'post/canvas', kind: 'enum', options: [...CANVASES], limit: 'sets every slide', what: 'look', element: 'post', get: (r) => commonCanvas(r.render.slides), apply: (r, v) => (r.render.slides.forEach((s) => (s.canvas = v as SlideCopy['canvas'])), null) },
      { path: 'post/storyType', kind: 'enum', options: [...STORY_TYPES], limit: 'the category chip', what: 'words', element: 'slide-1', get: (r) => r.render.storyType ?? null, apply: (r, v) => ((r.render.storyType = v as RenderPost['storyType']), null) },
      { path: 'post/source', kind: 'text', what: 'words', element: 'post', get: (r) => r.render.source ?? null, apply: (r, v) => ((r.render.source = String(v)), null) },
      { path: 'post/sourceUrl', kind: 'text', what: 'words', element: 'post', get: (r) => r.render.sourceUrl ?? null, apply: (r, v) => ((r.render.sourceUrl = String(v)), null) },
      ...(draft
        ? [
            {
              path: 'draft/follow_topic',
              kind: 'text',
              limit: '2–5 plain words; code writes the follow line from it',
              what: 'words',
              element: `slide-${followAt + 1}`,
              get: (r) => r.draft?.follow_topic ?? null,
              apply(r, v) {
                if (!r.draft) return 'this carousel has no saved draft';
                const topic = String(v);
                r.draft.follow_topic = topic;
                const at = r.render.slides.findIndex((s) => s.layoutVariant === 'follow');
                if (at >= 0) r.render.slides[at]!.storySpecificLine = mods.validFollowTopic(topic) ? mods.followLine(topic) : `Follow Helios for more ${topic.trim()} like this.`;
                return null;
              },
            } satisfies Def,
          ]
        : []),
    ],
  });
  return elements;
}

/** The element a target names: slide-N (cover = slide-1), cover-options, caption, post; or the element of a path. */
function targetOf(rec: CarouselRecipe, t: Target): { element: string; path?: string } | null {
  const path = t.path ? normPath(t.path) : '';
  const slides = rec.render.slides.length;
  const slideEl = (n: number | null) => (n && n >= 1 && n <= slides ? `slide-${n}` : null);
  let element: string | null = null;
  if (t.element) {
    if (t.element === 'cover-options') element = rec.draft ? t.element : null;
    else if (t.element === 'caption' || t.element === 'post') element = t.element;
    else element = slideEl(slideOfTarget({ element: t.element }));
  } else if (path) {
    const segs = segments(path);
    if (segs[0] === 'slides') element = slideEl(slideOfTarget({ path }));
    else if (segs[0] === 'caption' || segs[0] === 'attributionBlock') element = 'caption';
    else if (segs[0] === 'post' || path === 'draft/follow_topic') element = 'post';
    else if (segs[0] === 'draft' && rec.draft) element = 'cover-options';
  }
  return element ? { element, ...(path ? { path } : {}) } : null;
}

/** The house rules a value puts aside, read on the changed recipe (FieldDef.asides through houseField). */
function setAsides(mods: Mods, path: string, value: unknown, after: CarouselRecipe): SetAside[] {
  const segs = segments(path);
  if (path === 'caption' || path === 'caption/hashtags') return hashtagsOf(caption(after)).length ? [{ rule: 'Carousels carry no hashtags', where: 'caption' }] : [];
  if (path === 'draft/follow_topic') return mods.validFollowTopic(value) ? [] : [{ rule: 'The follow topic is 2–5 plain words naming no company or person', where: 'follow slide' }];
  if (segs[0] === 'slides') {
    const n = Number(segs[1]);
    const key = patternOf(segs.slice(2));
    const spec = SLIDE_SPECS[key];
    const spreadKey = key === 'photo' || spec?.what === 'media' || key === 'layoutVariant' || key === 'template' || key === 'panoramaSide';
    if (spreadKey && spreadPartner(after.render.slides, n - 1) !== null) return [{ rule: 'A spread\'s two halves change together', where: `slide ${n}` }];
  }
  return [];
}

// ── Guide (static; cached in the agent's system prompt) ─────────────

export const CAROUSELS_GUIDE = {
  steps: [
    'A carousel is one AI news story told across 4–10 slides of 1080x1350, built overnight from one article.',
    'Pipeline: selection (Jev scores the day\'s stories) → Reporter (a brief of facts, numbers, quotes and subjects, each with an id) → Writer (three cover options, the slides\' headlines and bodies, each line tagged with the brief ids it rests on) → Editor (tightens the draft) → captioner (the caption\'s news line and the builder\'s read) → Fact-checker (every line against the brief) → mechanical checks → design (photo chain per slide, a template per slide, canvas, render, render review).',
    'Words live twice: in the render (what is drawn, as span runs with colour roles) and in the draft (what the fact-checker reads). The kit keeps the two in step for headlines, bodies and the chosen cover.',
    'The closing follow slide\'s line is written by code from the follow topic. The caption\'s Source line is built by code; its Photos credits are rebuilt from the slides\' photo credits on every render.',
    'write runs the Editor (slides) or the captioner (caption) with the request added; find runs the photo route (the photo bank, then a targeted search of the open archives by the slide\'s words or the search words given), or takes a photo the person supplied; generate makes an AI image for a slide only when the person asks for one; design makes one custom HTML slide; swap_item starts a new carousel on another story (a one-idea post), leaving this post as it is.',
  ].join('\n'),
  design: [
    'Canvas: black (default), green, orange or white; one per slide, usually one for the whole post.',
    'Colour roles in words: narrative (white on dark, near-black on light), hook (Helios orange, the single most important phrase), pivot (green, the turn). One hook phrase per slide at most; colour paints whole phrases, never single letters.',
    'Type: Pragmatica Extended Bold for display lines, Roboto for body, Roboto Mono for credits and source lines. Display type is large (80–220px on the 1080px canvas); body never shrinks below the template\'s floor.',
    'Layouts: cover (bleed, split, logo or icon composition), text (headline + body with a photo card below or on top, or a bottom fade), landing (one big line, optional note), stat and split_stat (big number, what it counts, headline), quote (the quote with an orange opening mark, speaker by line), image (photo fills the slide under the words), follow (closing line and handle). template picks a bucket variant that fixes the render settings.',
    'Spreads: one wide photo across two adjacent slides (panoramaSide left then right); the pair moves and changes together.',
    'Photos: a person or organization photo (subject) sits in its own region, never under text, unless framed for full bleed (one face, whole, upper half); a scene may sit under text; a logo is shown whole on a light or dark plate, never cropped. Every photo shows its credit in small green mono at the edge. A slide without a photo shows a faint orange outline icon.',
    'One point per slide; one emphasis per slide; generous negative space on an 8px scale; no gradients, glows or decorative chrome beyond the template\'s.',
  ].join('\n'),
  rules: [
    'Never bends: every claim, number, name and date must match the brief; quotation marks only around words a brief quote says word for word; numbers on stat slides and charts only from the brief\'s numbers.',
    'House rules an edit may set aside (each is noted on the review screen): cover ≤ 90 characters; headlines 15–45; body ≤ 140; headline + body ≤ 168; no hashtags in the caption; at most 2 background slides; a spread\'s halves stay a pair; the follow slide stays last and is written by code; no repeated phrase or number within a slide; voice list (no banned words, no "!", no emoji on slides).',
    'Instagram limits that never bend: 2–10 slides; caption with its credits ≤ 2,200 characters; every photo has a credit.',
    'Photos already in this post, or published by any post in the last 20 days, are not used again.',
  ].join('\n'),
  fields: [
    'slides/N/<field>: N is 1-based (slide 1 is the cover). Text fields with coloured phrases (headline, body, bodyBottom, title, quoteText) take a string (keeps existing colour roles where the phrase survives) or a list of {text, role}.',
    'slides/N/template applies that variant\'s render settings; slides/N/layoutVariant changes the slide family; photoFocus/x|y set the crop centre; customDesign null removes a custom design.',
    'draft/chosen_cover picks which cover option is the cover headline; draft/cover_options/K/text rewords one option; draft/follow_topic rewrites the follow line.',
    'caption, caption/hashtags, attributionBlock (credits), post/canvas (every slide), post/storyType, post/source, post/sourceUrl.',
    'arrange ops: add (kind = layout family, to = position), remove, move (to = new position), duplicate, split (body becomes its own slide), merge (with the next slide), cover (kind = an option number or a cover mode, or target another slide to put its photo on the cover).',
  ].join('\n'),
};

// ── Kit (an adapter on the shared toolbox, D24) ─────────────────────

type PoolIdea = { id: string; title: string; url: string | null; score: number; posted: boolean };

/** The Carousels adapter: the toolbox runs set, write, find, design, swap_item, browse and arrange on it. */
function carouselsAdapter(deps: CarouselsKitDeps, mods: Mods): TypeAdapter<CarouselRecipe> {
  const newId = deps.newId ?? (() => randomUUID().replace(/-/g, '').slice(0, 10));
  /** Render problems from the last render of each post, read by typeChecks. */
  const problems = new Map<string, string[]>();
  const rowOf = (ctx: KitCtx) => readRow(ctx.q, postIdOf(ctx.refs));

  const asides = (path: string, value: unknown, after: CarouselRecipe) => setAsides(mods, path, value, after);
  let costs: RecordedCosts = { ...RECORDED_FALLBACK };
  let costsAt = 0;
  async function readCosts(q: Query) {
    if (!deps.recordedCosts || Date.now() - costsAt < RECORDED_TTL_MS) return;
    costsAt = Date.now();
    const got = await deps.recordedCosts(q).catch(() => ({}) as Partial<RecordedCosts>);
    const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
    costs = { ...RECORDED_FALLBACK, ...Object.fromEntries(Object.entries(got).filter(([, v]) => ok(v))) };
  }
  const isCaptionTarget = (t: { element?: string; path?: string } | undefined) => t?.element === 'caption' || (t?.path ?? '').startsWith('caption');
  const adapter: TypeAdapter<CarouselRecipe> = {
    vertical: 'carousels',
    label: 'Carousels',
    stageTags: CAROUSELS_KIT_STAGE_TAGS,
    guide: CAROUSELS_GUIDE,
    notFor: CAROUSELS_NOT_FOR,

    async load(q, refs) {
      const row = await readRow(q, postIdOf(refs));
      if (!row) return null;
      await readCosts(q);
      return { status: await statusOf(q, row), recipe: recipeOf(row), files: [...row.slide_objects] };
    },

    /** One guarded write: only while the post is in preview or review. */
    async write(ctx, next, prev) {
      const row = await rowOf(ctx);
      if (!row) return 'This carousel could not be found';
      const stale = staleNote(recipeOf(row), prev);
      if (stale) return stale;
      return (await save(ctx.q, row.id, next)) ? null : 'The carousel is not in review (or is locked), so nothing was written';
    },

    elements: (r) => houseElements(elementsOf(mods, r), asides),
    field(r, path) {
      const segs = segments(path);
      if (segs[0] !== 'slides' || !/^\d+$/.test(segs[1] ?? '') || !r.render.slides[Number(segs[1]) - 1] || segs.length < 3) return null;
      const def = slideField(mods, Number(segs[1]), segs.slice(2));
      return def && houseField(def, asides);
    },
    resolveTarget: targetOf,

    /** A photo on one half of a spread lands on both: the other half is redrawn too. */
    afterChange(_ctx, next, prev, touched) {
      if (next.render.slides.length !== prev.render.slides.length) return;
      // A new photo on a hand-edited slide goes into its HTML (a custom slide keeps its photos inline).
      followPhotos(next.render.slides as unknown as Rec[], prev.render.slides as unknown as Rec[], CUSTOM_DESIGN_KEY);
      const extra: Touched[] = [];
      for (const t of touched) {
        const n = t.what === 'media' ? slideOfTarget({ element: t.element }) : null;
        const p = n ? spreadPartner(next.render.slides, n - 1) : null;
        if (p !== null && !same(next.render.slides[p], prev.render.slides[p])) extra.push({ element: `slide-${p + 1}`, what: 'media' });
      }
      return extra;
    },

    async snapshot(q, refs) {
      const row = await readRow(q, postIdOf(refs));
      if (!row) throw new Error('This carousel could not be found.');
      return { recipe: clone(recipeOf(row)), files: [...row.slide_objects] };
    },

    async restore(q, refs, snap) {
      const row = await readRow(q, postIdOf(refs));
      if (!row) throw new Error('This carousel is gone.');
      const rec = snap.recipe as CarouselRecipe;
      if (same(recipeOf(row), rec)) return;
      if (!(await save(q, row.id, rec))) throw new Error('The carousel is not in review, so it could not be restored.');
    },

    arrange: async (_ctx, r, a) => arrange(r, a),
    // browse lists 20 by default (50 at most); a swap topic must match every word of a story's title (as before the toolbox).
    rules: { minElements: 2, maxElements: MAX_SLIDES, count: (r) => r.render.slides.length, unit: 'slides', browseLimit: 20, browseMax: 50, itemUnit: 'story', itemMatch: 'all' },

    pools: {
      async items(ctx, query, limit) {
        const row = await rowOf(ctx);
        if (!row) return [];
        const list = (await deps.ideas(ctx.q)).filter((x) => x.storyId !== row.story_id && (!query || x.title.toLowerCase().includes(query)));
        // Unposted stories first, best first: swap_item with no topic takes the first.
        list.sort((a, b) => Number(a.posted) - Number(b.posted) || b.score - a.score);
        return list.slice(0, limit).map((x): PoolIdea => ({ id: x.storyId, title: x.title, url: x.url, score: x.score, posted: x.posted }));
      },
      async photos(ctx, query, limit) {
        const row = await rowOf(ctx);
        if (!row) return [];
        const used = new Set<string>([...row.render.slides.map((s) => s.photoUrl).filter((u): u is string => !!u), ...(await deps.ledger(ctx.q, ctx.now()))]);
        const fromBrief = (row.brief?.article_photos ?? []).filter((p) => p.url && !used.has(p.url)).map((p) => ({ id: p.url!, url: p.url!, credit: p.credit, caption: p.caption, from: 'the article' }));
        return fromBrief.filter((p) => !query || `${p.caption ?? ''} ${p.credit ?? ''}`.toLowerCase().includes(query)).slice(0, limit);
      },
    },
    heldPhotos: async (ctx) => new Set(await deps.ledger(ctx.q, ctx.now())),

    engines: {
      /** The Editor (a slide) or the captioner (the caption), with the person's request riding along. */
      async writer(ctx, i, m) {
        const row = await rowOf(ctx);
        const rec = i.recipe;
        const t = i.target;
        if (!row?.brief || !rec.draft) return failed('This carousel has no saved brief and draft, so its writer cannot run.');
        if (t.element === 'caption') {
          if (t.path && t.path !== 'caption') return bad(`The captioner writes the caption; set ${t.path} with the exact words instead.`);
          const r = await deps.rewriteCaption({ brief: row.brief, draft: rec.draft, instruction: personRequestLine('the Instagram caption', i.brief), seed: row.story_id ?? row.id }, m);
          m.check();
          if ('error' in r) return failed(`The captioner could not write it (${r.error}).`, m.spent);
          return { patch: [{ path: 'caption', value: r.caption }] };
        }
        const n = slideOfTarget(t) ?? 0;
        const s = rec.render.slides[n - 1];
        if (!s) return bad('write needs a slide (element slide-N or a path slides/N/...) or the caption.');
        if (s.layoutVariant === 'follow') return bad('The follow slide\'s line is written by code from the follow topic; set draft/follow_topic or slides/N/storySpecificLine.');
        const field = segments(t.path ?? '')[2];
        if (field && field !== 'headline' && field !== 'body') return bad(`The writer writes headlines and bodies; set slides/${n}/${field} with the exact words instead.`);
        if (n > 1 && draftIndex(rec.draft, n) < 0) return failed(`Slide ${n} has no line in the draft, so the writer cannot place it.`);
        const r = await deps.rewrite({ brief: row.brief, draft: rec.draft, slide: n, instruction: personRequestLine(`slide ${n}${field ? `'s ${field}` : ''}`, i.brief) }, m);
        m.check();
        if ('error' in r) return failed(`The writer could not rewrite slide ${n} (${r.error}).`, m.spent);
        const patch = ((field ? [field] : ['headline', 'body']) as Array<'headline' | 'body'>)
          .filter((f) => typeof r[f] === 'string' && r[f]!.trim() && !(n === 1 && f === 'body'))
          .map((f) => ({ path: `slides/${n}/${f}`, value: r[f]! }));
        if (!patch.length) return failed(`The writer returned no new words for slide ${n}.`, m.spent);
        return { patch };
      },

      /** The photo chain for one slide, or the photo the person supplied (G1), placed on both halves of a spread. */
      async photo(ctx, i, m) {
        const rec = i.recipe;
        const n = slideOfTarget(i.target) ?? 0;
        const s = rec.render.slides[n - 1];
        if (!s) return bad('find needs a slide (element slide-N).');
        if (s.layoutVariant === 'follow') return bad('The follow slide has no photo.');
        const given = suppliedPhoto({ url: i.url, attachment: i.attachment, query: i.query });
        if (given && 'error' in given) return bad(given.error);
        if (given) return { patch: [{ path: `slides/${n}/photo`, value: { url: given.src, credit: given.credit, supplied: { by: i.attachment ? 'attachment' : 'link', licence: given.licence ?? 'supplied by the reviewer' } } }] };
        // One photo route: the photo bank, then a targeted search of the open archives (never the old chain).
        const blankDraft = !!rec.draft && n > 1 && draftIndex(rec.draft, n) < 0;
        if (blankDraft && !i.query) return bad(`Slide ${n} has no photo request in the draft; give find a query.`);
        const what = [s.headline, s.body].map((v) => (v == null ? '' : typeof v === 'string' ? v : runText(v as SpanRun))).filter(Boolean).join('. ');
        // Without the person's words the search takes the words the draft asked this slide's photo for (2-4 words naming
        // its subject), else the headline's first words: never the whole headline and body cut at 200 characters.
        const query = i.query?.trim() || photoWords(rec.draft, n, s);
        const hit = await (deps.photoRoute ?? livePhotoRoute)({ what, ...(query ? { query } : {}), size: { width: 1080, height: 1350 }, exclude: i.exclude });
        m.check();
        if (!hit) return failed(`No photo found for "${query || what.slice(0, 120)}" in the photo bank or the open archives; try other words (a place, a thing, a year).`, m.spent);
        // The archives hold scenes (the old chain's Commons search was one); the slide also keeps the photo's size.
        const kind = hit.source === 'bank' ? undefined : 'scene';
        return { patch: [{ path: `slides/${n}/photo`, value: { url: hit.url, credit: hit.credit, source: hit.source, ...(kind ? { kind } : {}), ...(hit.width && hit.height ? { width: hit.width, height: hit.height } : {}), ...(blankDraft ? { blankDraft: true } : {}) } }] };
      },

      /** An AI-made image for one slide, only because the person asked for one. */
      async media(ctx, i, m) {
        if (i.kind !== 'image') return notFor('Carousels are still slides; generate makes an image, not a clip.');
        const n = slideOfTarget(i.target) ?? 0;
        const s = i.recipe.render.slides[n - 1];
        if (!s) return bad('generate needs a slide (element slide-N).');
        if (s.layoutVariant === 'follow') return bad('The follow slide has no photo.');
        const made = await makeImageFor(deps.makeImage ?? liveImageMaker, i.brief, `slide ${n}`, m);
        if (isResult(made)) return made;
        return { patch: [{ path: `slides/${n}/photo`, value: { url: made.image.url, credit: made.image.credit, source: 'generated' } }], setAside: made.setAside };
      },

      /** One custom HTML slide (D5, D6) from the slide design call. */
      async designer(ctx, i, m) {
        const slides = i.recipe.render.slides;
        const n = slideOfTarget(i.target) ?? 0;
        const s = slides[n - 1];
        if (!s) return bad('design needs a slide (element slide-N).');
        const neighbours = [slides[n - 2], slides[n]].filter(Boolean).map((x) => ({ layoutVariant: x!.layoutVariant, canvas: x!.canvas ?? 'black' }));
        const { [CUSTOM_DESIGN_KEY]: _old, ...plain } = s as unknown as Rec;
        const r = await deps.design({ typeDesign: CAROUSELS_GUIDE.design, typeLabel: 'Helios carousel', brief: i.brief, slide: plain, neighbours }, m);
        m.check();
        if (!r.html?.trim()) return failed('The designer returned nothing, so the slide was not changed.', m.spent);
        return { patch: [{ path: `slides/${n}/${CUSTOM_DESIGN_KEY}`, value: JSON.stringify({ html: r.html, brief: i.brief, at: ctx.now().toISOString() }) }] };
      },

      /** A one-idea post: a pinned run makes another story into a NEW carousel; this post stays as it is. */
      async remake(ctx, i) {
        const it = i.item as PoolIdea | undefined;
        let pick: { storyId: string; title: string };
        if (it) {
          if (it.posted) return notFound(`"${it.title}" was already posted; name another story or give a link.`);
          pick = { storyId: it.id, title: it.title };
        } else if (i.url) pick = await deps.addSeed(ctx.q, i.url);
        else return notFound('The carousel pool has no other story to use.');
        const runId = await deps.startRun(ctx.q, pick.storyId);
        if (!runId) return failed('A carousel run is already queued, so the swap could not start; try again when it finishes.');
        return {
          newPost: {
            summary: `Started a new carousel on "${pick.title}" (run ${runId}). It goes to review as a new post; this post is unchanged and keeps its slot until the new one takes it.`,
            data: { runId, storyId: pick.storyId, title: pick.title },
          },
        };
      },
    },

    // Recorded costs. The fact check a write or a fact field causes is priced by the agent (factCheckUsd), once.
    estimates: {
      write: (a) => (isCaptionTarget(a.target) ? costs.caption : costs.write),
      find: () => 0,
      generate: () => MADE_IMAGE_USD,
      design: () => costs.design,
      swap_item: () => costs.swap,
    },
    get factCheckUsd() {
      return costs.factCheck;
    },
    // A swap starts a new post (the run checks its own facts); this one is not fact-checked.
    swapChecksFacts: false,

    async factCheck(ctx, targets) {
      const row = await rowOf(ctx);
      if (!row) return { hard: ['This carousel could not be found.'], soft: [] };
      const hard: string[] = [];
      const want = targetSlides(targets, row.render.slides.length);
      hard.push(...sourceRules(row).filter((h) => !want || want.has(h.slide)).map((h) => h.text));
      if (!row.brief) return { hard: [...hard, 'This carousel has no saved brief, so its words cannot be checked.'], soft: [] };
      const m = metered(ctx.meter);
      try {
        const r = await deps.factCheck({ brief: row.brief, draft: factDraft(row) }, m);
        if (!r.ok) return { hard: [...hard, `The fact check could not run (${r.reason}).`], soft: [] };
        if (r.mainClaimFalse) hard.push('The fact-checker says the story\'s main claim is false.');
        for (const f of r.flags) {
          const slide = f.part === 'cover' ? 1 : f.part === 'slide' ? f.number ?? 0 : 0;
          const captionPart = f.part === 'caption' || f.part === 'caption_read';
          if (want && !(captionPart ? want.has(0) : want.has(slide))) continue;
          if (f.part === 'cover' && f.number !== (row.draft?.chosen_cover ?? 1) && !want) continue;
          hard.push(`${captionPart ? 'Caption' : `Slide ${slide}`}: ${f.why}`);
        }
      } catch (e) {
        hard.push(`The fact check stopped: ${errText(e)}`);
      }
      return { hard, soft: [] };
    },

    async typeChecks(ctx): Promise<CheckResult> {
      const row = await rowOf(ctx);
      if (!row) return { hard: ['This carousel could not be found.'], soft: [] };
      return checks(row, problems.get(row.id) ?? []);
    },

    async render(ctx, touched) {
      const row = await rowOf(ctx);
      if (!row) throw new Error('This carousel could not be found.');
      const rec = clone(recipeOf(row));
      const slides = rec.render.slides;
      slides.forEach((s, i) => (s.position = i));
      const all = touched.some((t) => t.element === 'post' || t.what === 'structure') || rec.slide_objects.length !== slides.length;
      const want = new Set<number>();
      if (all) slides.forEach((_, i) => want.add(i + 1));
      for (const t of touched) {
        const n = slideOfTarget({ element: t.element });
        if (n && n <= slides.length) want.add(n);
      }
      // G3: the caption's Photos credits follow the slides' photos.
      if (all || touched.some((t) => t.what === 'media')) {
        const { attributionBlock } = await import('@/lib/social/render/from-draft');
        const block = attributionBlock(slides.map((sl) => (sl.photoCredit ? ({ credit: sl.photoCredit } as never) : null)));
        if (block) rec.render.attributionBlock = block;
        else delete rec.render.attributionBlock;
      }
      const id = newId();
      const keyOf = (n: number) => `posts/${row.slug}/slide-${String(n).padStart(2, '0')}.rev${id}.jpg`;
      const objects = all ? slides.map((_, i) => rec.slide_objects[i] ?? '') : [...rec.slide_objects];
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
      if (!(await save(ctx.q, row.id, rec))) throw new Error('The carousel is not in review, so the render was not saved.');
      const images = await Promise.all([...want].sort((a, b) => a - b).map((n) => objects[n - 1]).filter(Boolean).map((k) => deps.imageUrl(k!)));
      return { files: objects, images };
    },

    async view(ctx, target) {
      const row = await rowOf(ctx);
      if (!row) return [];
      const n = slideOfTarget(target);
      const keys = n ? [row.slide_objects[n - 1]].filter((k): k is string => !!k) : row.slide_objects;
      return Promise.all(keys.map((k) => deps.imageUrl(k)));
    },

    unschedule: (q, refs) => deps.unschedule(q, postIdOf(refs)),
  };
  return adapter;
}

/** The type's own reasons for the tools it doesn't have (said by the kit; coverage doesn't count them). */
export const CAROUSELS_NOT_FOR = {
  time: 'Carousels are still slides; nothing is placed in time.',
  voice: 'Carousels have no voiceover.',
  score: 'Carousels have no music or sound.',
  browse: 'Carousels have no music, sound effects or voices.',
} as const;
/** The tools a Carousels kit has, declared before it is built (tests/revisions-coverage.test.ts checks the built kit). */
export const CAROUSELS_TOOLS = ['browse', 'set', 'arrange', 'write', 'find', 'generate', 'design', 'edit_html', 'swap_item'] as const;

/** The kit for `deps`; it builds on first use (loading the renderer helpers `set` needs), so creating it opens nothing. */
export function createCarouselsKit(deps: CarouselsKitDeps): LazyKit {
  return lazyKit('carousels', 'Carousels', CAROUSELS_KIT_STAGE_TAGS, CAROUSELS_GUIDE, { tools: CAROUSELS_TOOLS, notFor: CAROUSELS_NOT_FOR }, async () => {
    const adapter = carouselsAdapter(deps, await loadMods());
    // Photos stay inline in a slide's HTML, so there are no placeholders.
    const store = slideHtmlStore<CarouselRecipe>({
      adapter,
      slides: (r) => r.render.slides as unknown as Rec[],
      renderPost: (r) => r.render,
      slideHtml: async (post, i) => (await import('@/lib/social/render/fit-check')).oneSlideHtml(post, i),
      key: CUSTOM_DESIGN_KEY,
    });
    return withHtml(withThemeFollows(createKit(adapter), canvasesOf(), 'canvas', SLIDE_CANVAS_RESTYLES), store, slideDesigner(deps.design, 'Helios carousel', store), CAROUSELS_GUIDE.design, CALL_USD);
  });
}

// ── arrange ─────────────────────────────────────────────────────────

function spreadPartner(slides: SlideCopy[], i: number): number | null {
  const s = slides[i];
  if (s?.panoramaSide === 'left' && slides[i + 1]?.panoramaSide === 'right') return i + 1;
  if (s?.panoramaSide === 'right' && slides[i - 1]?.panoramaSide === 'left') return i - 1;
  return null;
}

/** The carousel's own structure ops on a working clone (the toolbox checks the op and the 2–10 slide rule). */
function arrange(rec: CarouselRecipe, args: { op: string; target: Target; to?: number; kind?: string }): Change<CarouselRecipe> | ToolResult {
  const slides = rec.render.slides;
  const draft = rec.draft;
  const n = slideOfTarget(args.target);
  const structure: Touched[] = [{ element: 'post', what: 'structure' }];
  const done = (summary: string, touched: Touched[], o: { setAside?: SetAside[]; factsChanged?: boolean } = {}): Change<CarouselRecipe> => ({ next: rec, summary, touched, ...o });
  const renumber = () => slides.forEach((s, i) => (s.position = i));
  const followAt = () => slides.findIndex((s) => s.layoutVariant === 'follow');
  /** The 0-based run a slide moves with: itself, or both halves of its spread. */
  const block = (i: number): [number, number] => {
    const p = spreadPartner(slides, i);
    return p === null ? [i, 1] : [Math.min(i, p), 2];
  };
  const moveDraft = (from: number, count: number, to: number) => {
    if (!draft) return;
    const a = from - 1;
    if (a < 0 || a + count > draft.slides.length) return;
    const taken = draft.slides.splice(a, count);
    draft.slides.splice(Math.max(0, Math.min(to - 1, draft.slides.length)), 0, ...taken);
  };
  switch (args.op) {
    case 'add': {
      const fa = followAt();
      const at = Math.max(2, Math.min(args.to ?? (fa >= 0 ? fa + 1 : slides.length + 1), slides.length + 1)) - 1;
      const kind = (args.kind ?? 'text') as SlideCopy['layoutVariant'];
      if (!(LAYOUTS as readonly string[]).includes(kind) || kind === 'cover' || kind === 'follow') return bad(`kind must be one of ${LAYOUTS.filter((l) => l !== 'cover' && l !== 'follow').join(', ')}.`);
      const neighbour = slides[at - 1] ?? slides[0]!;
      slides.splice(at, 0, { position: at, layoutVariant: kind, altText: '', headline: [], ...(neighbour.canvas ? { canvas: neighbour.canvas } : {}) } as SlideCopy);
      if (draft && at - 1 <= draft.slides.length) draft.slides.splice(at - 1, 0, blankDraftSlide());
      renumber();
      return done(`Added an empty ${kind} slide as slide ${at + 1}; fill it with write, set or find`, structure);
    }
    case 'remove': {
      if (!n || !slides[n - 1]) return bad('remove needs a slide.');
      if (n === 1) return bad('The cover can\'t be removed; change it with arrange cover or set.');
      const [from, count] = block(n - 1);
      slides.splice(from, count);
      if (draft && from - 1 < draft.slides.length) draft.slides.splice(from - 1, count);
      renumber();
      return done(`Removed slide ${n}${count === 2 ? ' with its spread partner' : ''}`, structure);
    }
    case 'move': {
      if (!n || !slides[n - 1] || !args.to) return bad('move needs a slide and to (its new position).');
      if (n === 1 || args.to === 1) return bad('The cover stays slide 1; use arrange cover to change it.');
      const [from, count] = block(n - 1);
      const taken = slides.splice(from, count);
      const at = Math.max(1, Math.min(args.to - 1, slides.length));
      slides.splice(at, 0, ...taken);
      moveDraft(from, count, at);
      renumber();
      const fa = followAt();
      return done(`Moved slide ${n}${count === 2 ? ' and its spread partner' : ''} to position ${at + 1}`, structure, {
        setAside: fa >= 0 && fa !== slides.length - 1 ? [{ rule: 'The follow slide is last', where: `slide ${fa + 1}` }] : [],
      });
    }
    case 'duplicate': {
      if (!n || !slides[n - 1]) return bad('duplicate needs a slide.');
      const [from, count] = block(n - 1);
      const copies = clone(slides.slice(from, from + count));
      slides.splice(from + count, 0, ...copies);
      if (draft && from - 1 >= 0 && from - 1 + count <= draft.slides.length) draft.slides.splice(from - 1 + count, 0, ...clone(draft.slides.slice(from - 1, from - 1 + count)));
      renumber();
      return done(`Duplicated slide ${n}`, structure, { setAside: [{ rule: 'No slide repeats another', where: `slide ${from + count + 1}` }] });
    }
    case 'split': {
      if (!n || n === 1 || !slides[n - 1]) return bad('split needs a story slide.');
      const s = slides[n - 1]!;
      if (!runText(s.body).trim()) return bad(`Slide ${n} has no body to split off.`);
      const second: SlideCopy = { ...clone(s), headline: s.body!, altText: runText(s.body) };
      delete second.body;
      delete second.bodyBottom;
      delete (second as unknown as Rec)[CUSTOM_DESIGN_KEY];
      delete s.body;
      slides.splice(n, 0, second);
      const di = draftIndex(draft, n);
      if (draft && di >= 0) {
        const d = draft.slides[di]!;
        draft.slides.splice(di + 1, 0, { ...clone(d), headline: d.body ?? { text: runText(second.headline), facts: [] }, body: null });
        d.body = null;
      }
      renumber();
      return done(`Split slide ${n}: its body is now slide ${n + 1}'s headline`, structure, { factsChanged: true });
    }
    case 'merge': {
      if (!n || n === 1 || !slides[n - 1] || !slides[n]) return bad('merge needs a story slide that has a next slide.');
      const a = slides[n - 1]!;
      const b = slides[n]!;
      if (b.layoutVariant === 'follow') return bad('The follow slide can\'t be merged.');
      const body = [runText(a.body), runText(b.headline), runText(b.body)].filter((x) => x.trim()).join(' ');
      a.body = respan([...(a.body ?? []), ...(b.headline ?? []), ...(b.body ?? [])], body);
      slides.splice(n, 1);
      const di = draftIndex(draft, n);
      if (draft && di >= 0) {
        const d = draft.slides[di]!;
        const e = draft.slides[di + 1];
        d.body = { text: body, facts: [...new Set([...(d.body?.facts ?? []), ...(e?.headline.facts ?? []), ...(e?.body?.facts ?? [])])] };
        if (e) draft.slides.splice(di + 1, 1);
      }
      renumber();
      return done(`Merged slide ${n + 1} into slide ${n}`, structure, {
        factsChanged: true,
        setAside: body.length > LIMITS.body ? [{ rule: `Body ≤ ${LIMITS.body} characters`, where: `slide ${n}` }] : [],
      });
    }
    case 'cover': {
      const cover = slides[0]!;
      const kind = args.kind?.trim();
      if (kind && /^\d+$/.test(kind)) {
        const opt = draft?.cover_options[Number(kind) - 1];
        if (!draft || !opt) return bad(`There is no cover option ${kind}.`);
        draft.chosen_cover = Number(kind);
        cover.headline = respan(cover.headline, opt.text);
        return done(`Made cover option ${kind} the cover`, [{ element: 'slide-1', what: 'words' }], { factsChanged: true });
      }
      if (kind && ['bleed', 'split', 'logo', 'icon'].includes(kind)) {
        cover.coverMode = kind as SlideCopy['coverMode'];
        return done(`Set the cover composition to ${kind}`, [{ element: 'slide-1', what: 'look' }]);
      }
      if (n && n > 1 && slides[n - 1]?.photoUrl) {
        const src = slides[n - 1]!;
        for (const f of ['photoUrl', 'photoCredit', 'photoKind', 'photoFocus', 'photoSize', 'logoPlate', 'logoWide'] as const) {
          const v = (src as unknown as Rec)[f];
          if (v === undefined) delete (cover as unknown as Rec)[f];
          else (cover as unknown as Rec)[f] = clone(v);
        }
        return done(`Put slide ${n}'s photo on the cover`, [{ element: 'slide-1', what: 'media' }], { setAside: [{ rule: 'No photo repeats within a post', where: `slides 1 and ${n}` }] });
      }
      return bad('arrange cover needs kind = a cover option number or a mode (bleed, split, logo, icon), or a target slide with a photo.');
    }
    default:
      return bad(`arrange ${args.op} is not something a carousel does (add, remove, move, duplicate, split, merge, cover).`);
  }
}


// ── Checks ──────────────────────────────────────────────────────────

/** Slide numbers a target list names (0 = the caption); null = everything. */
function targetSlides(targets: Target[] | undefined, total: number): Set<number> | null {
  if (!targets?.length) return null;
  const out = new Set<number>();
  for (const t of targets) {
    if (t.element === 'caption' || t.path?.startsWith('caption')) out.add(0);
    else if (t.element === 'post') for (let i = 1; i <= total; i++) out.add(i);
    else if (t.element === 'cover-options' || t.path?.startsWith('draft/')) out.add(1);
    else {
      const n = slideOfTarget(t);
      if (n) out.add(n);
    }
  }
  return out;
}

/** Every word a slide shows (for the fact-checker and the code rules). */
function slideWords(s: SlideCopy): string[] {
  const d = designOf(s);
  return [
    runText(s.title), s.numberNote, s.secondNumber, s.secondNote, runText(s.bodyBottom), s.note, s.photoCaption,
    s.quoteText ? runText(s.quoteText) : '', s.quoteBy, s.quoteRole,
    ...(s.sides ?? []).flatMap((x) => [x.label, x.text]),
    s.artifact?.text, s.artifact?.attribution, s.artifact?.sourceLine,
    s.chartData?.title, ...(s.chartData?.points ?? []).map((p) => `${p.label} ${p.value}`), s.chartData?.sourceLine,
    d ? htmlText(d.html) : '',
  ].filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
}

/** The draft the fact-checker reads, built from the slides as they are: slide n of the post is slide n there. */
function factDraft(row: Row): CarouselDraft {
  const slides = row.render.slides;
  const base = row.draft ? clone(row.draft) : ({ cover_options: [{ text: '', facts: [] }], chosen_cover: 1, slides: [] } as unknown as CarouselDraft);
  const chosen = base.cover_options[(base.chosen_cover ?? 1) - 1] ?? base.cover_options[0]!;
  chosen.text = runText(slides[0]?.headline);
  base.slides = slides.slice(1).map((s, k) => {
    const d = (row.draft?.slides[k] ? clone(row.draft.slides[k]!) : blankDraftSlide()) as DraftSlide;
    const extra = slideWords(s);
    const body = [runText(s.body), ...extra].filter(Boolean).join(' ');
    return {
      ...d,
      headline: { text: runText(s.headline) || s.storySpecificLine || '', facts: d.headline?.facts ?? [] },
      body: body ? { text: body, facts: d.body?.facts ?? [] } : null,
      quote_id: null,
      quote_excerpt: null,
      number_ids: [],
    };
  });
  base.caption = { text: row.render.caption ?? row.caption, facts: base.caption?.facts ?? [] };
  return base;
}

/** Never-bend code rules: quotation marks and quote slides only around brief quotes; stat and chart numbers only from the brief. */
function sourceRules(row: Row): Array<{ slide: number; text: string }> {
  const brief = row.brief;
  if (!brief) return [];
  const norm = (s: string) => s.toLowerCase().replace(/[“”"‘’'…]/g, '').replace(/\s+/g, ' ').trim();
  const quotes = (brief.quotes ?? []).map((q) => norm(q.text));
  const fromQuote = (span: string) => quotes.some((q) => q.includes(norm(span.replace(/[.,;:]$/, ''))));
  const sourceText = [brief.the_news?.text, ...(brief.facts ?? []).map((f) => f.text), ...(brief.background ?? []).map((f) => f.text), ...(brief.numbers ?? []).map((n) => n.value), ...(brief.quotes ?? []).map((q) => q.text)].filter(Boolean).join(' ');
  const known = new Set([...sourceText.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, '')));
  const out: Array<{ slide: number; text: string }> = [];
  row.render.slides.forEach((s, i) => {
    const n = i + 1;
    const texts = [runText(s.headline), runText(s.body), runText(s.bodyBottom), s.note ?? '', s.photoCaption ?? ''];
    for (const t of texts) for (const m of t.matchAll(/[“"]([^“”"]+)[”"]/g)) if (!fromQuote(m[1]!)) out.push({ slide: n, text: `Slide ${n}: quotation marks around "${m[1]}", which no brief quote says word for word.` });
    if (s.quoteText && runText(s.quoteText).trim() && !fromQuote(runText(s.quoteText))) out.push({ slide: n, text: `Slide ${n}: the quote is not words from a brief quote.` });
    const nums = [runText(s.title), s.secondNumber ?? '', ...(s.chartData?.points ?? []).map((p) => String(p.value))];
    for (const t of nums) for (const m of t.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
      const v = m[0].replace(/,/g, '');
      if (!known.has(v)) out.push({ slide: n, text: `Slide ${n}: the number ${m[0]} is not in the brief.` });
    }
  });
  return out;
}

function checks(row: Row, renderProblems: string[]): CheckResult {
  const hard: string[] = sourceRules(row).map((h) => h.text);
  const soft: SetAside[] = [];
  const slides = row.render.slides;
  const caption = row.render.caption ?? row.caption;
  const published = [caption?.trim(), row.render.attributionBlock?.trim()].filter(Boolean).join('\n\n');
  if (slides.length < 2 || slides.length > MAX_SLIDES) hard.push(`A carousel has 2–${MAX_SLIDES} slides; this one has ${slides.length}.`);
  if (published.length > LIMITS.caption) hard.push(`The caption with its credits is ${published.length} characters; Instagram takes ${LIMITS.caption}.`);
  slides.forEach((s, i) => {
    const n = i + 1;
    const where = `slide ${n}`;
    if (s.photoUrl && !s.photoCredit?.trim()) hard.push(`Slide ${n}'s photo has no credit.`);
    if (s.layoutVariant !== 'follow' && !designOf(s) && !runText(s.headline).trim() && !runText(s.title).trim() && !runText(s.quoteText).trim()) hard.push(`Slide ${n} has no words; fill it or remove it.`);
    const h = runText(s.headline);
    const b = runText(s.body);
    if (n === 1 && h.length > LIMITS.cover) soft.push({ rule: `Cover ≤ ${LIMITS.cover} characters`, where });
    if (n > 1 && s.layoutVariant !== 'follow' && h && (h.length > LIMITS.headline || h.length < LIMITS.headlineMin)) soft.push({ rule: `Headline ${LIMITS.headlineMin}–${LIMITS.headline} characters`, where });
    if (b.length > LIMITS.body) soft.push({ rule: `Body ≤ ${LIMITS.body} characters`, where });
    if (n > 1 && h.length + b.length > LIMITS.slide) soft.push({ rule: `Headline + body ≤ ${LIMITS.slide} characters`, where });
    if (s.quoteText && runText(s.quoteText).length > LIMITS.quote) soft.push({ rule: `Quote ≤ ${LIMITS.quote} characters`, where });
    if (s.panoramaSide && spreadPartner(slides, i) === null) soft.push({ rule: 'A spread\'s two halves sit side by side', where });
    if (s.layoutVariant === 'follow' && i !== slides.length - 1) soft.push({ rule: 'The follow slide is last', where });
    if (s.photoKind === 'subject' && (s.layoutVariant === 'image' || (s.photoBleed && !s.photoFocus))) soft.push({ rule: 'A person photo sits in its own region, not under text', where });
    if ((s as unknown as Record<string, unknown>).photoSource) soft.push({ rule: 'Photo licences are checked by the photo chain', where });
    if (designOf(s)) soft.push({ rule: 'Slides are drawn from the template', where });
  });
  if (slides[0] && slides[0].layoutVariant !== 'cover') soft.push({ rule: 'The cover is the first slide', where: 'slide 1' });
  const photos = slides.map((s) => s.photoUrl).filter((u): u is string => !!u);
  const pairs = slides.filter((s) => s.panoramaSide === 'left').length;
  if (new Set(photos).size + pairs < photos.length) soft.push({ rule: 'No photo repeats within a post', where: 'post' });
  if (hashtagsOf(caption ?? '').length) soft.push({ rule: 'Carousels carry no hashtags', where: 'caption' });
  if (slides.filter((s) => s.lightCanvas).length > 1) soft.push({ rule: 'At most one light-canvas break', where: 'post' });
  for (const p of renderProblems) {
    if (isBrokenProblem(p)) hard.push(`Render: ${p}`);
    else soft.push({ rule: 'Text fits its template; no face under text', where: p });
  }
  return { hard, soft };
}

// ── Live kit ────────────────────────────────────────────────────────

/** Live deps load lazily on first use, so importing this kit loads no renderer, storage or model client. */
const lazyLive = new Proxy({} as CarouselsKitDeps, {
  get(_t, key: keyof CarouselsKitDeps) {
    if (key === 'newId') return undefined;
    return async (...a: unknown[]) => {
      const { liveCarouselsKitDeps } = await import('./carousels/live');
      return (liveCarouselsKitDeps[key] as (...x: unknown[]) => unknown)(...a);
    };
  },
});

export const carouselsKit: RevisionKit = createCarouselsKit(lazyLive);
