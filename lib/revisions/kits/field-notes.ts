/**
 * The Field Notes kit (CONTRACT.md §4): the shared toolbox (D24, TOOLBOX.md) on a Field Notes post. This file is the
 * type's adapter and its own engines; the tools themselves are the toolbox's. Field Notes had no revisions before
 * this kit and no single-post rebuild; `render` is that rebuild (G4): it redraws only the touched slides through the
 * type's own planner and renderer (lib/field-notes/render: planSlide with the reframe, the darkening and contrast
 * rules, renderSlide), stores them under a new versioned folder (old JPEGs are never overwritten) and rebuilds the
 * caption from the slides unless a hand edit locked it (G2, G3).
 *
 * The photo finder is the type's photo pick (photos/pool pickReplacement: the cover takes a people photo, tips spread
 * kinds, the rest rule) with the unused reframe code wired in (render/photo Reframe: a photo whose text will not read
 * at the centre crop is tried at the reframes before it is given up), or a photo the person supplies (G1). The writer
 * and the remake run the type's Writer for one tip (paid); the designer draws a custom slide (paid). Facts on tip
 * slides are checked against the tip's source (hard); the cover photo showing a face is a house rule (soft, D16).
 */
import type { Reframe } from '@/lib/field-notes/render/photo';
import type { SlideInput } from '@/lib/field-notes/render/layout';
import type { FitProblem } from '@/lib/field-notes/render/problems';
import { fitProblemStrings } from '@/lib/field-notes/render/problems';
import { modelFactCheck } from '@/lib/field-notes/write/factcheck';
import { numeralFactCheck, tipsSourceText } from '@/lib/field-notes/write/gates';
import { pickReplacement } from '@/lib/field-notes/photos/pool';
import { pickCoverHeadline } from '@/lib/field-notes/write/caps';
import { LEAF_SLIDE_LABEL, TIP_SLIDES_MAX, TIP_SLIDES_MIN, type Block, type BlockRole, type PoolPhoto, type Tip } from '@/lib/field-notes/types';
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';

import type { CheckResult, KitCtx, RenderOut, RevisionKit, SetAside, Snapshot, Target, ToolResult, Touched } from '../kit';
import { notForThisType } from '../kit';
import { slideHtmlStore } from '../toolbox/slide-html-store';
import { bad, clone, commit, createKit, errText, failed, guardOf, isResult, normPath, notFor, notFound, ok, same, staleNote, withHtml, working, htmlText, type Change, type Engines, type HtmlDesigner, type Metered, type TypeAdapter } from '../toolbox';
import { setTool } from '../toolbox/tools/set';
import { livePhotoRoute, type PhotoRoute } from '../toolbox/engines/bank-then-search';
import { liveImageMaker, makeImageFor, MADE_IMAGE_USD, type ImageMaker } from '../toolbox/engines/made-image';
import {
  captionDef,
  DESIGN_ESTIMATE_USD,
  designDocument,
  designProblems,
  designSlide,
  freshId,
  givenUrl,
  meteredClient,
  numbersIn,
  rebuiltCaptionPatch,
  splitHashtags,
  targetElement,
  type ClaudeCreate,
  type PriceFn,
} from './ai-events/common';
import {
  blockText,
  codeCaption,
  elementsOf,
  FIXED_HASHTAGS,
  postIdOf,
  rawField,
  readFnPost,
  recipeOf,
  setBlock,
  statusOf,
  tipIdsOf,
  type FnRecipe,
  type FnRow,
  type FnSlideRow,
  type TextColor,
} from './field-notes/recipe';
import { writeOneTip } from './field-notes/write-one';

export const FIELD_NOTES_KIT_STAGE_TAGS = ['tips', 'writer', 'photos', 'layout', 'render', 'caption'] as const;

/** One Writer call for one tip (Sonnet, high effort, long cached system). */
export const WRITE_ESTIMATE_USD = 0.12;

export type DrawOptions = { frame?: Reframe; darkenCap: number; darken?: number; textColor?: TextColor; texts?: Partial<Record<BlockRole, string>> };
export type DrawnSlide = { jpeg: Buffer; blocks: Block[]; placementFailed: boolean; failReason?: string; problems: FitProblem[] };

export type FieldNotesKitDeps = {
  /** The photo route (bank, then a targeted archive search). Default: the live route; tests stub it. */
  photoRoute?: PhotoRoute;
  /** An AI-made image, only when the person asks (generate). Default: the live maker; tests stub it. */
  makeImage?: ImageMaker;
  /** Plan and draw one slide with the type's planner and renderer (live: planSlide + renderSlide, faces detected). */
  drawSlide: (input: SlideInput, o: DrawOptions) => Promise<DrawnSlide>;
  /** Plan only, to test a photo at a frame (live: planSlide with face detection, no screenshot). */
  planSlide: (input: SlideInput, o: { frame?: Reframe; darkenCap: number }) => Promise<{ placementFailed: boolean; failReason?: string }>;
  /**
   * One slide as the template draws it, as a full HTML page, with the data URIs it holds (the photo and the logo), so
   * edit_html can start from it (live: the planner's layout through buildSlideHtml, no screenshot).
   */
  slideHtml: (input: SlideInput, o: DrawOptions) => Promise<{ html: string; photo: string; logo: string | null }>;
  /** The Helios logo as a data URI: what `{{logo}}` in a custom slide stands for. */
  logoSrc: () => Promise<string>;
  /** Draw a custom slide's full HTML page to a JPEG. */
  drawHtml: (html: string) => Promise<Buffer>;
  /** A bank photo's bytes by its id. */
  photoBytes: (q: Query, photoId: string) => Promise<Buffer>;
  /** A person-supplied photo's bytes (G1). */
  fetchImage: (url: string) => Promise<Buffer>;
  upload: (objectPath: string, body: Buffer) => Promise<void>;
  sign: (path: string) => Promise<string>;
  settings: (q: Query) => Promise<{ darkenCap: number; photoRestPosts: number }>;
  /** The photo pool (photos/store listPool). */
  pool: (q: Query) => Promise<PoolPhoto[]>;
  nextSeq: (q: Query) => Promise<number>;
  /** Waiting tips (unused seeds, then selectable found tips), never a tip on a post; a lookup only (Rule 2). */
  tipPool: (q: Query) => Promise<Tip[]>;
  /** Tips by id (their source text for the Writer and the fact check). */
  tips: (q: Query, ids: string[]) => Promise<Tip[]>;
  /** A stored tip by its source link (any status), for swap_item with `url`. */
  tipByUrl: (q: Query, url: string) => Promise<Tip | null>;
  /** Cover headlines of the latest posts, newest first, this post left out. */
  recentCovers: (q: Query, postId: string) => Promise<string[]>;
  claude: () => Promise<ClaudeCreate>;
  price: PriceFn;
  unschedule: (q: Query, postId: string) => Promise<{ ok: boolean; note: string }>;
  prefix?: string;
};

const GUIDE = {
  steps: `A Field Notes post is a carousel of our own real photos with plain text on them: a cover, three to six tip slides (one tip each) and a follow slide. Tips come from a scored pool (a person's seeded links first, then found sources) and each is about one AI tool, skill, repo or technique. One Writer call writes each tip slide's headline (the value the reader gets), body (what it is in plain words, naming it once), name (its real name) and tryIt (the exact usage as the source states it). An Editor only cuts, and a fact gate checks every number and command against the tip's source. The cover headline and the cover and follow hand lines are written by code. Photos come from the team's photo pool: the cover takes a people photo with a detected face, tip slides spread the photo kinds, and a used photo rests for several posts. The planner sets one left-aligned block centred on the photo (the cover's moves off the faces), darkens the photo gently behind it until white text reads (up to a cap), and may reframe the photo (zoom up to 1.15 and shift) when the centre is too busy. The caption is built by code: a numbered how-to-try line per tip from its name and tryIt (or its source link), the Helios line and four fixed hashtags; a hand-edited caption is locked and kept when slides change. Slides are drawn at 1080x1350 in a headless browser and stored as JPEGs.`,
  design: `Field Notes design system (Helios): the photo is the background and the text does the work. White text with a faint shadow over a gently darkened real photo; headlines in Pragmatica Extended bold with tight tracking, body in Roboto; the hand lines (the category over a tip headline, "field notes" on the cover, the follow line) are thin pen strokes. One text block per slide, left-aligned, centred, generous margins (80px), never over a face. No marks, arrows, underlines, boxes, emoji or exclamation marks; no filters; real photos (an AI-made picture only when a person asks for one). Off-black is #171717, never pure black; orange #FF5E1A and green #138510 are the only accents and are used sparingly.`,
  rules: `House rules (an edit may set them aside on this post; the review screen notes it): the cover photo shows our faces (a people photo), white text only, the darkening stays under the cap, three to six tip slides, one tip per slide, a photo appears once per post and rests after use, the four fixed hashtags, no emoji or exclamation marks. Never bends: every number, command, key or flag on a tip slide or in its how-to-try line comes from that tip's source; a tip slide's claims come only from its tip.`,
  fields: `Paths: slides/<id>/<field>, where <id> is the slide's stable id (s1, s2, …; it stays with the slide when slides move). Cover: hand, headline. Tip: label (the hand-drawn category), headline, body, name and try_it (these two make the slide's how-to-try line in the caption). Follow: hand, handle. Every slide: photo (a pool photo id from browse photos), frame_zoom, frame_x, frame_y (the reframe), darken (0 to 1, empty for the planner's choice), text_color (white, off_black), custom_html (a custom design that replaces the template for that slide; the photo is the placeholder {{photo}}; empty removes it). caption/text (editing it locks it), caption/hashtags, caption/locked (false rebuilds it from the slides). find on a slide runs the photo route (the photo bank, then a targeted search of the open archives, by the slide's words or the query) or takes a link or attachment; generate makes an AI picture for a slide only when the person asks for one; swap_item on a tip slide brings in another tip from the pool and writes its slide.`,
};

const DESIGN_SYSTEM = `Field Notes design system.\n${GUIDE.design}`;
const PHOTO_KINDS = ['people', 'working', 'scenery', 'event'] as const;
const REFRAMES: Reframe[] = [
  { zoom: 1, fx: 0.5, fy: 0.5 },
  { zoom: 1.15, fx: 0.5, fy: 0.2 },
  { zoom: 1.15, fx: 0.5, fy: 0.8 },
  { zoom: 1.15, fx: 0.2, fy: 0.5 },
  { zoom: 1.15, fx: 0.8, fy: 0.5 },
];

// ── the adapter ────────────────────────────────────────────────────────────

export function createFieldNotesKit(deps: FieldNotesKitDeps): RevisionKit {
  /** A photo link the slide can be drawn from: fetched the way the render fetches it, or refused with the reason. */
  async function photoLinkCheck(_ctx: KitCtx, _r: FnRecipe, v: unknown): Promise<string | null> {
    if (typeof v !== 'string' || !/^https:\/\//i.test(v)) return 'a photo link must be an https link (the slide is drawn from https links only).';
    try {
      await deps.fetchImage(v);
      return null;
    } catch (e) {
      return `the photo link can't be used (${errText(e)}); give a direct https image link that does not redirect, or attach the photo.`;
    }
  }
  const prefix = deps.prefix ?? 'field-notes';
  const read = (q: Query, refs: ActionTarget) => readFnPost(q, postIdOf(refs));

  /** The row behind the post, read once per message; only its fixed facts (id, slug) are used by the tools. */
  const rows = new WeakMap<KitCtx, Promise<FnRow | null>>();
  async function rowOf(ctx: KitCtx): Promise<FnRow> {
    let p = rows.get(ctx);
    if (!p) rows.set(ctx, (p = read(ctx.q, ctx.refs)));
    const row = await p;
    if (!row) throw new Error('This Field Notes post could not be found.');
    return row;
  }

  async function rebuiltCaption(q: Query, slides: readonly FnSlideRow[], slug: string): Promise<string> {
    const ids = tipIdsOf(slides);
    const tips = ids.length ? await deps.tips(q, ids) : [];
    return codeCaption(slides, tips.map((t) => ({ id: t.id, sourceUrl: t.sourceUrl })), slug);
  }
  /** What the code-built caption is made of: each tip slide's tip, name and tryIt, in order. */
  const captionKey = (r: FnRecipe) => JSON.stringify(r.slides.filter((s) => s.kind === 'tip').map((s) => [s.tipId ?? '', s.name ?? '', s.tryIt ?? '']).concat(r.slides.map((s) => [s.photoCredit ?? ''])));

  /** One guarded write of the recipe (review posts, unchanged render_version). Returns an error note or null. */
  async function save(q: Query, row: FnRow, next: FnRecipe, problems?: { fit: string[]; render: string[] }, restoring = false): Promise<string | null> {
    // The caption lock goes in the same guarded update as the slides (S3): a refused save leaves it as it was. The
    // column is named only when the lock changes, so a database without it (db/revisions_kit_slides_b.sql) still saves.
    const lockChanged = next.captionLocked !== row.captionLocked;
    const tipIds = tipIdsOf(next.slides);
    const photoIds = [...new Set(next.slides.map((s) => s.photoId).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
    let saved: unknown[];
    try {
      ({ rows: saved } = await q(
        `UPDATE field_notes.posts SET slides = $2::jsonb, photo_ids = $3::uuid[], tip_ids = $4::uuid[], tip_id = $5::uuid, caption = $6,
                slide_objects = $7::jsonb, fit_problems = $8::jsonb, render_problems = $9::jsonb, render_version = render_version + 1${lockChanged ? ', caption_locked = $11' : ''}, updated_at = now()
          WHERE id = $1::uuid AND status = 'review' AND render_version = $10 RETURNING id`,
        [
          row.id,
          JSON.stringify(next.slides),
          photoIds,
          tipIds,
          tipIds[0] ?? null,
          next.caption,
          JSON.stringify(next.slideObjects),
          JSON.stringify(problems?.fit ?? row.fitProblems),
          JSON.stringify(problems?.render ?? row.renderProblems),
          row.renderVersion,
          ...(lockChanged ? [next.captionLocked] : []),
        ],
      ));
    } catch (e) {
      if (lockChanged && /caption_locked/.test(errText(e))) return `The caption lock could not be saved (${errText(e)}); db/revisions_kit_slides_b.sql adds its column.`;
      throw e;
    }
    if (!saved.length) return 'The post changed or left review meanwhile, so it was not changed.';
    // Tips follow the post: a tip that came on is drafted, one that went off waits in the pool again; Undo gives back each tip's own status.
    const want: Record<string, string> = {};
    for (const id of row.tipIds) if (!tipIds.includes(id)) want[id] = 'candidate';
    for (const id of tipIds) if (!row.tipIds.includes(id)) want[id] = 'drafted';
    if (restoring) for (const [id, st] of Object.entries(next.tipStatuses)) want[id] = st;
    for (const [id, st] of Object.entries(want)) {
      if (row.tipStatuses[id] === st) continue;
      await q(`UPDATE field_notes.tips SET status = $2, updated_at = now() WHERE id::text = $1 AND status IN ('candidate', 'selected', 'drafted', 'approved')`, [id, st]);
    }
    return null;
  }

  const slideAt = (r: FnRecipe, id: string | null) => {
    const i = id ? r.slides.findIndex((s) => s.revId === id) : -1;
    return { i, slide: i >= 0 ? r.slides[i]! : null };
  };
  const t = (s: FnSlideRow, what: Touched['what']): Touched => ({ element: s.revId!, what });
  /** A slide field's patch entry. */
  const at = (id: string, field: string, value: unknown) => ({ path: `slides/${id}/${field}`, value });
  const withPool = async (q: Query) => {
    const [pool, nextSeq, settings] = await Promise.all([deps.pool(q), deps.nextSeq(q), deps.settings(q)]);
    return { pool, nextSeq, settings };
  };

  /** The slide's input for the planner: its kind, photo and words (the cover and follow hand lines are the planner's own). */
  async function inputOf(q: Query, s: FnSlideRow, photo?: { id: string; bytes: Buffer }): Promise<SlideInput> {
    const bytes = photo?.bytes ?? (s.photoUrl ? await deps.fetchImage(s.photoUrl) : await deps.photoBytes(q, s.photoId));
    const base: SlideInput = { kind: s.kind, photoId: photo?.id ?? s.photoId, photo: bytes, seed: `${photo?.id ?? s.photoId}:${s.revId}` };
    if (s.kind === 'cover') return { ...base, headline: blockText(s, 'headline') };
    if (s.kind === 'tip') {
      const label = blockText(s, 'hand');
      return { ...base, headline: blockText(s, 'headline'), body: blockText(s, 'body'), ...(label ? { label } : {}) };
    }
    return base;
  }

  /** The type's Writer for one tip, charged to the tool's meter. */
  async function writeTip(m: Metered, tip: Tip, o: Parameters<typeof writeOneTip>[2]) {
    return writeOneTip(meteredClient(await deps.claude(), m, deps.price), tip, o);
  }

  // ── the type's own engines (each returns a patch, or a whole change, through the toolbox) ──

  const engines: Engines<FnRecipe> = {
    /** Tip slides: the type's Writer for the slide's tip (paid). The cover headline and the caption: the type's code ($0). */
    async writer(ctx, { recipe: r, target, brief }, m) {
      const row = await rowOf(ctx);
      const id = targetElement(target);
      if (id === 'caption') {
        const patch = rebuiltCaptionPatch(r, await rebuiltCaption(ctx.q, r.slides, row.slug));
        if (!patch) return ok('The caption already is the one the type\'s code builds from the slides.', []);
        return { patch, note: 'The caption was rebuilt by the type\'s code from the slides (for exact words, set caption/text).' };
      }
      const { slide } = slideAt(r, id);
      if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
      if (slide.kind === 'cover') {
        const n = r.slides.filter((s) => s.kind === 'tip').length;
        return { patch: [at(id!, 'headline', pickCoverHeadline(n, await deps.recentCovers(ctx.q, row.id)))], note: `The cover headline was rebuilt by the type's code for ${n} tips (for exact words, use set).` };
      }
      if (slide.kind === 'follow') return failed('The follow slide has fixed words; use set for exact words.');
      if (!slide.tipId) return failed(`Slide ${id} has no tip behind it yet; bring one in with swap_item first.`);
      const [tip] = await deps.tips(ctx.q, [slide.tipId]);
      if (!tip) return notFound(`Slide ${id}'s tip could not be read.`);
      const w = await writeTip(m, tip, { brief, current: { headline: blockText(slide, 'headline'), body: blockText(slide, 'body'), name: slide.name ?? '', tryIt: slide.tryIt ?? '' } });
      if (!w.ok) return failed(`The Writer could not rewrite slide ${id}: ${w.reason}.`, m.spent);
      return { patch: [at(id!, 'headline', w.slide.headline), at(id!, 'body', w.slide.body), at(id!, 'name', w.slide.name), at(id!, 'try_it', w.slide.tryIt)], note: 'The Writer rewrote the slide.' };
    },

    /**
     * The type's photo pick (photos/pool pickReplacement) with the reframe: a photo whose text will not read at the
     * centre crop is tried at the reframes before the next photo. Or the photo the person gave (G1).
     */
    async photo(ctx, i) {
      const id = targetElement(i.target);
      const { i: index, slide } = slideAt(i.recipe, id);
      if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
      const given = givenUrl(i);
      if (given && 'error' in given) return bad(given.error);
      if (given && !/^https:\/\//i.test(given.url)) return bad('A photo link must be https: the slide is drawn from https links only.');
      const setAside: SetAside[] = [];
      if (given) {
        setAside.push({ rule: 'Photos come from the team\'s own photo pool', where: `slide ${id}` });
        if (slide.kind === 'cover') setAside.push({ rule: 'The cover photo shows our faces (a people photo)', where: `slide ${id}` });
        return { patch: [at(id!, 'photo_url', given.url)], setAside };
      }
      // One photo route: the photo bank, then a targeted search of the open archives. The slide is drawn from the
      // link like a photo the person gave (the planner and the face check run on it then).
      const query = i.query?.trim();
      const what = [blockText(slide, 'headline'), blockText(slide, 'body')].filter(Boolean).join('. ');
      const hit = await (deps.photoRoute ?? livePhotoRoute)({ what, ...(query ? { query } : {}), size: { width: 1080, height: 1350 }, exclude: new Set(i.exclude) });
      if (!hit) return notFound(`No photo found for "${query || what.slice(0, 120)}" in the photo bank or the open archives; try other words.`);
      if (!/^https:\/\//i.test(hit.url)) return notFound(`The photo found for "${query || what.slice(0, 120)}" is not an https link; try other words.`);
      setAside.push({ rule: 'Photos come from the team\'s own photo pool', where: `slide ${id}` });
      if (slide.kind === 'cover') setAside.push({ rule: 'The cover photo shows our faces (a people photo)', where: `slide ${id}` });
      return { patch: [at(id!, 'photo_url', hit.url), at(id!, 'photo_credit', hit.credit)], setAside, data: { source: hit.source, credit: hit.credit } };
    },

    /** An AI-made picture for one slide, only because the person asked for one. */
    async media(ctx, i, m) {
      if (i.kind !== 'image') return notFor('Field Notes slides are stills; generate makes an image, not a clip.');
      const id = targetElement(i.target);
      const { slide } = slideAt(i.recipe, id);
      if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
      const made = await makeImageFor(deps.makeImage ?? liveImageMaker, i.brief, `slide ${id}`, m);
      if (isResult(made)) return made;
      const setAside = [...made.setAside, { rule: 'Photos come from the team\'s own photo pool', where: `slide ${id}` }];
      if (slide.kind === 'cover') setAside.push({ rule: 'The cover photo shows our faces (a people photo)', where: `slide ${id}` });
      return { patch: [at(id!, 'photo_url', made.image.url), at(id!, 'photo_credit', made.image.credit)], setAside };
    },

    /** One Claude call for a custom slide in the Field Notes design system (D5, D6); the photo is {{photo}}. */
    async designer(_ctx, { recipe: r, target, brief }, m) {
      const id = targetElement(target);
      const { slide } = slideAt(r, id);
      if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
      const context = JSON.stringify(
        { kind: slide.kind, words: Object.fromEntries(slide.blocks.map((b) => [b.role, b.text])), images: { '{{photo}}': 'the slide\'s real photo (use it full bleed or as the design needs)' } },
        null,
        2,
      );
      const client = meteredClient(await deps.claude(), m, deps.price);
      const made = await designSlide(client, { designSystem: DESIGN_SYSTEM, slideContext: context, brief, ...(slide.customHtml ? { current: slide.customHtml } : {}) }, ['{{photo}}']);
      if (!made.ok) return failed(`The custom design could not be made: ${made.reason}.`, m.spent);
      return { patch: [at(id!, 'custom_html', made.html)] };
    },

    /** Another tip on a tip slide (from the pool, or a stored tip by its link), written by the type's Writer (paid). */
    async remake(ctx, { recipe: next, target, url, item }, m) {
      const id = targetElement(target);
      const { slide } = slideAt(next, id);
      if (!slide || slide.kind !== 'tip') return notFound(`Slide ${id ?? '(none named)'} is not a tip slide; only tip slides hold a tip.`);
      const onPost = new Set(tipIdsOf(next.slides));
      let tip: Tip | null | undefined;
      if (url) {
        tip = await deps.tipByUrl(ctx.q, url);
        if (!tip) return notFound('That link is not a Field Notes tip yet; seed it from Field Notes first, then swap it in.');
        if (onPost.has(tip.id)) return failed('That tip is already on this post.');
      } else {
        const want = (item as { id?: string } | undefined)?.id;
        tip = want ? (await deps.tips(ctx.q, [want]))[0] : undefined;
        if (!tip) return notFound('No tip is waiting in the pool.');
      }
      const w = await writeTip(m, tip, {});
      if (!w.ok) return failed(`The Writer could not write a slide for "${tip.subject}": ${w.reason}.`, m.spent);
      slide.tipId = tip.id;
      setBlock(slide, 'hand', tip.leaf ? LEAF_SLIDE_LABEL[tip.leaf] : '');
      setBlock(slide, 'headline', w.slide.headline);
      setBlock(slide, 'body', w.slide.body);
      slide.name = w.slide.name;
      slide.tryIt = w.slide.tryIt;
      delete slide.customHtml;
      delete slide.handEdited;
      const change: Change<FnRecipe> = { next, summary: `Slide ${id} now carries the tip "${tip.subject}".`, touched: [t(slide, 'words')], factsChanged: true };
      return { change };
    },
  };

  /** arrange: add (tip, custom), remove, move, cover, duplicate; split and merge are not for this type. */
  async function arrange(ctx: KitCtx, next: FnRecipe, args: Parameters<NonNullable<TypeAdapter<FnRecipe>['arrange']>>[2]): Promise<Change<FnRecipe> | ToolResult> {
    const slides = next.slides;
    const objects = next.slideObjects;
    const id = targetElement(args.target);
    const { i, slide } = slideAt(next, id);
    const structure = () => slides.map((s) => t(s, 'structure'));
    const done = (summary: string, touched: Touched[], setAside: SetAside[] = []): Change<FnRecipe> => ({ next, summary, touched, setAside });
    const tipCountAside = (): SetAside[] => [{ rule: `A post has ${TIP_SLIDES_MIN} to ${TIP_SLIDES_MAX} tip slides`, where: 'whole post' }];
    if (args.op === 'split' || args.op === 'merge') return notForThisType('A Field Notes slide holds one tip; add, remove or move slides, or rewrite one with write.');
    if (args.op === 'add') {
      const kind = (args.kind ?? 'tip').toLowerCase();
      if (kind !== 'tip' && kind !== 'custom') return bad('kind must be tip (a tip slide, then fill it with swap_item or write) or custom (a blank slide for design).');
      const pos = args.to ? Math.max(0, Math.min(slides.length, args.to - 1)) : i >= 0 ? i + 1 : Math.max(0, slides.length - 1);
      const { pool, nextSeq, settings } = await withPool(ctx.q);
      const chosen = [...slides.map((s) => s.photoId)];
      chosen.splice(pos, 0, '');
      const pick = pickReplacement({ pool, nextSeq, restPosts: settings.photoRestPosts, chosen, index: pos });
      if (!pick) return notFound('No rested photo is free in the pool for a new slide.');
      const added: FnSlideRow = { kind: 'tip', photoId: pick.photoId, blocks: [], revId: freshId(slides.map((s) => s.revId!)), ...(kind === 'custom' ? { customHtml: '<div></div>' } : {}) };
      slides.splice(pos, 0, added);
      objects.splice(pos, 0, '');
      const over = slides.filter((s) => s.kind === 'tip').length > TIP_SLIDES_MAX;
      return done(`Added an empty ${kind} slide ${added.revId} at position ${pos + 1}; fill it with ${kind === 'custom' ? 'design' : 'swap_item or write'}.`, [...structure(), t(added, 'structure')], over ? tipCountAside() : []);
    }
    if (!slide) return notFound(`There is no slide ${id ?? '(none named)'} on this post.`);
    if (args.op === 'remove') {
      if (slides.length <= 2) return failed('A carousel needs at least 2 slides.');
      slides.splice(i, 1);
      objects.splice(i, 1);
      const under = slides.filter((s) => s.kind === 'tip').length < TIP_SLIDES_MIN;
      return done(`Removed slide ${id}.`, structure(), under ? tipCountAside() : []);
    }
    const moveTo = (to: number) => {
      const [s] = slides.splice(i, 1);
      const [o] = objects.splice(i, 1);
      slides.splice(to, 0, s!);
      objects.splice(to, 0, o ?? '');
    };
    if (args.op === 'move') {
      if (!args.to) return bad('move needs `to` (the 1-based position).');
      moveTo(Math.max(0, Math.min(slides.length - 1, args.to - 1)));
      return done(`Moved slide ${id} to position ${args.to}.`, structure());
    }
    if (args.op === 'cover') {
      moveTo(0);
      return done(`Slide ${id} is now the first slide.`, structure(), slide.kind !== 'cover' ? [{ rule: 'The first slide is the cover (code-written hook over our faces)', where: `slide ${id}` }] : []);
    }
    // duplicate (the toolbox has already refused any other op)
    const copy = clone(slide);
    copy.revId = freshId(slides.map((s) => s.revId!));
    slides.splice(i + 1, 0, copy);
    objects.splice(i + 1, 0, '');
    return done(`Duplicated slide ${id} as ${copy.revId}.`, [...structure(), t(copy, 'structure')], [{ rule: 'One tip per slide; a photo appears once per post', where: `slide ${copy.revId}` }]);
  }

  async function snapshot(q: Query, refs: ActionTarget): Promise<Snapshot> {
    const row = await read(q, refs);
    if (!row) throw new Error('The Field Notes post is gone.');
    return { recipe: clone(recipeOf(row)), files: [...row.slideObjects] };
  }

  const targetIds = (targets?: Target[]) => (targets?.length ? new Set(targets.map((x) => targetElement(x)).filter((x): x is string => !!x)) : null);

  const inPool = async (ctx: KitCtx, _r: FnRecipe, v: unknown) =>
    typeof v === 'string' && !(await deps.pool(ctx.q)).some((x) => x.photoId === v) ? notFound(`Photo ${v} is not in the Field Notes photo pool (browse photos).`) : null;
  const adapter: TypeAdapter<FnRecipe> = {
    vertical: 'field_notes',
    label: 'Field Notes',
    stageTags: FIELD_NOTES_KIT_STAGE_TAGS,
    guide: GUIDE,
    notFor: {
      time: 'Field Notes slides are stills; there is no timeline.',
      voice: 'Field Notes has no voice.',
      score: 'Field Notes has no music or sound.',
      browse: 'Field Notes slides are stills with no music, sound effects or voice.',
    },
    rules: { browseLimit: 12, browseMax: 40, itemUnit: 'tip' },

    async load(q, refs) {
      const row = await read(q, refs);
      if (!row) return null;
      return { status: await statusOf(q, row), recipe: recipeOf(row), files: [...row.slideObjects] };
    },

    async write(ctx, next, prev) {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return 'This Field Notes post could not be found.';
      if (row.status !== 'review') return `This post is ${row.status}, so it cannot be changed here.`;
      // Tip statuses live on the tips, not the post (save moves them itself): only the post is compared.
      const stale = staleNote({ ...recipeOf(row), tipStatuses: null }, { ...prev, tipStatuses: null });
      if (stale) return stale;
      return save(ctx.q, row, next);
    },

    // A photo set by id must be one of the Field Notes pool's (the pool is a database read, so it is a field check).
    elements: (r) => elementsOf(r).map((e) => ({ ...e, fields: e.fields.map((f) => (/\/photo$/.test(f.path) ? { ...f, check: inPool } : f)) })),
    // A photo link is fetched here exactly as the render will (deps.fetchImage: https only, public address, no
    // redirects, size cap), so a link the draw would refuse is refused up front with its reason, not placed.
    field: (r, p) => {
      const f = rawField(r, p);
      return f && (/\/photo_url$/.test(p) ? { ...f, check: photoLinkCheck } : f);
    },

    resolveTarget(r, x) {
      const id = targetElement(x);
      if (!id) return null;
      if (id !== 'caption' && !slideAt(r, id).slide) return null;
      return { element: id, ...(x.path ? { path: x.path } : {}) };
    },

    guard(ctx) {
      const st = ctx.post.status;
      return st === 'published' || st === 'rejected' || st === 'preview' ? `This post is ${st}, so it cannot be changed here.` : null;
    },

    /** The tip ids follow the slides; an unlocked caption follows the tip slides' tips, names and tryIts (G2). */
    async afterChange(ctx, next, prev) {
      next.tipIds = tipIdsOf(next.slides);
      if (next.captionLocked || captionKey(next) === captionKey(prev)) return;
      const built = await rebuiltCaption(ctx.q, next.slides, (await rowOf(ctx)).slug);
      if (built === next.caption) return;
      next.caption = built;
      return [{ element: 'caption', what: 'words' }];
    },

    caption: captionDef<FnRecipe>(async (ctx, r) => rebuiltCaption(ctx.q, r.slides, (await rowOf(ctx)).slug)),

    engines,
    arrange,

    pools: {
      async photos(ctx, query, limit) {
        const r = ctx.post.recipe as FnRecipe;
        const { pool, nextSeq, settings } = await withPool(ctx.q);
        const onPost = new Set(r.slides.map((s) => s.photoId));
        const kind = PHOTO_KINDS.find((k) => (query ?? '').includes(k));
        return pool
          .filter((p) => p.status === 'live' && !onPost.has(p.photoId) && (!kind || p.kind === kind))
          .map((p) => ({ id: p.photoId, kind: p.kind, opener: p.opener, rested: p.lastUsedPostSeq === null || nextSeq - p.lastUsedPostSeq > settings.photoRestPosts }))
          .slice(0, limit);
      },
      /** Waiting tips, best first (the swap's pick reads `title` and `summary`). */
      async items(ctx, query, limit) {
        const onPost = new Set(tipIdsOf((ctx.post.recipe as FnRecipe).slides));
        return (await deps.tipPool(ctx.q))
          .filter((x) => !onPost.has(x.id) && (!query || `${x.subject} ${x.useWithResult}`.toLowerCase().includes(query)))
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
          .slice(0, limit)
          .map((x) => ({ id: x.id, title: x.subject, summary: x.useWithResult, leaf: x.leaf, score: x.score, source: x.sourceUrl }));
      },
    },

    // Cost first (CONTRACT.md): the Writer on a tip slide and the designer are paid; the code builders and the photo pick are $0.
    estimates: {
      write: (args, post) => {
        const id = targetElement(args.target);
        const kind = (post.recipe as FnRecipe | undefined)?.slides?.find((s) => s.revId === id)?.kind;
        return kind === 'tip' ? WRITE_ESTIMATE_USD : 0;
      },
      swap_item: () => WRITE_ESTIMATE_USD,
      find: () => 0,
      generate: () => MADE_IMAGE_USD,
      design: () => DESIGN_ESTIMATE_USD,
    },

    snapshot,

    async restore(q, refs, snap) {
      const row = await read(q, refs);
      if (!row) throw new Error('The Field Notes post is gone.');
      const want = clone(snap.recipe as FnRecipe);
      if (same(want, recipeOf(row))) return;
      const err = await save(q, row, want, undefined, true);
      if (err) throw new Error(err);
    },

    async factCheck(ctx, targets): Promise<CheckResult> {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return { hard: ['The post could not be read, so its facts could not be checked.'], soft: [] };
      const ids = targetIds(targets);
      const hard: string[] = [];
      const tipSlides = row.slides.filter((s) => s.kind === 'tip' && (!ids || ids.has(s.revId!)));
      const tips = await deps.tips(ctx.q, tipIdsOf(row.slides));
      const byId = new Map(tips.map((x) => [x.id, x]));
      const draftSlides = [];
      for (const s of tipSlides) {
        const where = `slide ${row.slides.indexOf(s) + 1}`;
        const words = [blockText(s, 'headline'), blockText(s, 'body'), s.name ?? '', s.tryIt ?? ''].join(' ').trim();
        if (!s.tipId || !byId.has(s.tipId)) {
          if (words) hard.push(`${where}: its words have no tip (no source) behind them; bring one in with swap_item`);
          continue;
        }
        // A custom design shows its own words, not the blocks': those are what is checked.
        const shown = s.customHtml ? htmlText(s.customHtml) : '';
        draftSlides.push({ kind: 'tip' as const, headline: shown || blockText(s, 'headline'), body: shown ? '' : blockText(s, 'body'), name: s.name ?? '', tryIt: s.tryIt ?? '', tipId: s.tipId });
      }
      if (draftSlides.length) {
        const draft = { slides: draftSlides };
        const sourceText = tipsSourceText(draftSlides.map((d) => byId.get(d.tipId)!));
        // The type's own fact gate: the free numeral and command check, then the model-backed claim check (hard).
        const free = await numeralFactCheck({ draft, sourceText });
        if (!free.ok) hard.push(...free.problems);
        else {
          const client = meteredClient(await deps.claude(), ctx.meter, deps.price);
          const checked = await modelFactCheck(client)({ draft, sourceText });
          if (checked.unavailable) hard.push(`the fact check could not run (${checked.unavailable}), so the changed facts are not verified`);
          else if (!checked.ok) hard.push(...checked.problems);
        }
      }
      if (!ids || ids.has('caption')) {
        const allowed = new Set(numbersIn(tipsSourceText(tips)));
        const bad = numbersIn(splitHashtags(row.caption).body).filter((n) => !allowed.has(n) && !/^\d$/.test(n));
        if (bad.length) hard.push(`caption: numbers not in any tip's source (${[...new Set(bad)].join(', ')})`);
      }
      return { hard, soft: [] };
    },

    async typeChecks(ctx) {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return { hard: ['The post could not be read.'], soft: [] };
      const [pool, settings] = await Promise.all([deps.pool(ctx.q).catch(() => []), deps.settings(ctx.q).catch(() => ({ darkenCap: 0.45, photoRestPosts: 8 }))]);
      return fieldNotesTypeProblems(row, pool, settings.darkenCap);
    },

    async render(ctx, touched): Promise<RenderOut> {
      const row = await read(ctx.q, ctx.refs);
      if (!row) throw new Error('This Field Notes post could not be found.');
      const all = touched.some((x) => x.what === 'structure');
      const ids = new Set(touched.map((x) => x.element));
      const next = clone(recipeOf(row));
      const { darkenCap } = await deps.settings(ctx.q);
      // A new folder for every render: a redrawn slide never reuses an older file's URL (old files stay).
      const folder = `${prefix}/${row.slug}/r${row.renderVersion + 1}`;
      const redrawn: number[] = [];
      const problems: FitProblem[] = [];
      for (const [i, s] of next.slides.entries()) {
        if (!(all || ids.has(s.revId!) || !next.slideObjects[i])) continue;
        const path = `${folder}/slide-${String(i + 1).padStart(2, '0')}.jpg`;
        try {
          const input = await inputOf(ctx.q, s);
          let jpeg: Buffer;
          if (s.customHtml) {
            const images: Record<string, string> = { '{{photo}}': `data:image/jpeg;base64,${input.photo.toString('base64')}` };
            if (s.customHtml.includes('{{logo}}')) images['{{logo}}'] = await deps.logoSrc();
            jpeg = await deps.drawHtml(await designDocument(s.customHtml, images));
          } else {
            const drawn = await deps.drawSlide(input, drawOptionsOf(s, darkenCap));
            jpeg = drawn.jpeg;
            s.blocks = drawn.blocks;
            problems.push(...drawn.problems.map((p) => ({ ...p, slide: i + 1 })));
          }
          await deps.upload(path, jpeg);
        } catch (e) {
          throw new Error(`Slide ${i + 1} could not be drawn, so the post keeps its earlier images (${errText(e)}).`);
        }
        next.slideObjects[i] = path;
        redrawn.push(i);
      }
      if (problems.some((p) => p.kind === 'font_missing')) throw new Error('A brand font did not load, so the redrawn slides prove nothing; nothing was stored on the post.');
      // G3: the caption follows the slides unless a hand edit locked it (G2).
      if (!next.captionLocked) next.caption = await rebuiltCaption(ctx.q, next.slides, row.slug);
      const redrawnNos = new Set(all ? next.slides.map((_, i) => i + 1) : redrawn.map((i) => i + 1));
      const keep = (list: string[]) => list.filter((p) => !redrawnNos.has(Number(/^slide (\d+) /.exec(p)?.[1] ?? 0)));
      const kept = problems.filter((p) => p.kind !== 'cap_exceeded');
      const isRender = (p: FitProblem) => p.kind === 'logo_missing' || p.kind === 'logo_overlap';
      const fit = [...keep(row.fitProblems), ...fitProblemStrings(kept.filter((p) => !isRender(p)))];
      const rend = [...keep(row.renderProblems), ...fitProblemStrings(kept.filter(isRender))];
      if (!same(next, recipeOf(row)) || redrawn.length) {
        const err = await save(ctx.q, row, next, { fit, render: rend });
        if (err) throw new Error(err);
      }
      const images = await Promise.all(redrawn.map((i) => deps.sign(next.slideObjects[i]!)));
      return { files: [...next.slideObjects], images };
    },

    async view(ctx, target) {
      const row = await read(ctx.q, ctx.refs);
      if (!row) return [];
      const id = targetElement(target);
      const picked = row.slides.map((s, i) => ({ s, i })).filter(({ s }) => !id || s.revId === id);
      return Promise.all(picked.filter(({ i }) => row.slideObjects[i]).map(({ i }) => deps.sign(row.slideObjects[i]!)));
    },

    unschedule: (q, refs) => deps.unschedule(q, postIdOf(refs)),
  };

  // A slide's HTML keeps its photo as {{photo}} and the logo as {{logo}}; the render swaps them back (designDocument).
  const store = slideHtmlStore<FnRecipe>({
    adapter,
    slides: (r) => r.slides as unknown as Array<Record<string, unknown>>,
    renderPost: (r) => r,
    elementOfSlide: (r, n) => r.slides[n - 1]!.revId!,
    // The template's drawing is planned from the slide's own photo, so its HTML is made here with the placeholders already in.
    slideHtml: async (post, i, ctx) => {
      const s = (post as FnRecipe).slides[i]!;
      const { darkenCap } = await deps.settings(ctx.q);
      const made = await deps.slideHtml(await inputOf(ctx.q, s), drawOptionsOf(s, darkenCap));
      return fragmentOf(made.html, made.photo, made.logo);
    },
    key: 'customHtml',
    placeholders: { photo: () => null, logo: () => null },
    // The photo and its reframe and the darkening stay open; custom_html only to clear it (null hands the slide back to the template); new HTML goes through edit_html.
    open: (p, v) => /^slides\/[^/]+\/(photo|photo_url|frame_zoom|frame_x|frame_y|darken)$/.test(p) || (/^slides\/[^/]+\/custom_html$/.test(p) && (v === null || v === '')),
  });
  const designer: HtmlDesigner = async (input, m) => {
    const client = meteredClient(await deps.claude(), m, deps.price);
    const images = Object.fromEntries(input.placeholders.map((p) => [p, p === '{{logo}}' ? 'the Helios logo (keep it where it is)' : "the slide's real photo (use it full bleed or as the design needs)"]));
    const brief = input.current ? `Change the slide's current HTML as asked, keeping everything else: ${input.brief}` : input.brief;
    const slide = store.slideContext(input.ctx.post, input.element)?.slide as { kind?: string; blocks?: Array<{ role: string; text: string }> } | undefined;
    const words = Object.fromEntries((slide?.blocks ?? []).map((b) => [b.role, b.text]));
    const made = await designSlide(client, { designSystem: input.designSystem, slideContext: JSON.stringify({ kind: slide?.kind, words, images }, null, 2), brief, ...(input.current ? { current: input.current } : {}) }, input.placeholders);
    if (!made.ok) throw new Error(made.reason);
    return { html: made.html };
  };
  return withHtml(createKit(adapter), store, designer, DESIGN_SYSTEM, DESIGN_ESTIMATE_USD);
}

/** What a slide is drawn with: its reframe, darkening and text colour, and the hand lines the planner writes itself. */
function drawOptionsOf(s: FnSlideRow, darkenCap: number): DrawOptions {
  const texts: Partial<Record<BlockRole, string>> = {};
  if (s.kind !== 'tip') for (const b of s.blocks) if (b.role === 'hand' || (s.kind === 'follow' && b.role === 'headline')) texts[b.role] = b.text;
  return { ...(s.frame ? { frame: s.frame } : {}), darkenCap, ...(s.darken !== undefined ? { darken: s.darken } : {}), ...(s.textColor ? { textColor: s.textColor } : {}), texts };
}

/**
 * The template's page as the fragment a custom slide stores: its style (without the font data, which every custom
 * page already gets) and body, with the photo and logo data URIs as {{photo}} and {{logo}}.
 */
function fragmentOf(page: string, photo: string, logo: string | null): string {
  const css = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]!.replace(/@font-face\s*\{[^}]*\}/g, '').trim()).filter(Boolean).join('\n');
  let body = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)?.[1] ?? page;
  body = body.split(photo).join('{{photo}}');
  if (logo) body = body.split(logo).join('{{logo}}');
  return `<style>${css}</style>\n${body}`;
}

const EMOJI = /\p{Extended_Pictographic}/u;

/** House rules (soft, D16) and limits that are not facts (hard: slide count, caption length, safe custom design). */
export function fieldNotesTypeProblems(row: FnRow, pool: readonly PoolPhoto[], darkenCap: number): CheckResult {
  const hard: string[] = [];
  const soft: SetAside[] = [];
  const slides = row.slides;
  if (slides.length > 10) hard.push(`The post has ${slides.length} slides; Instagram takes at most 10.`);
  if (slides.length < 2) hard.push('A carousel needs at least 2 slides.');
  if (row.caption.length > 2200) hard.push(`The caption is ${row.caption.length} characters; Instagram takes at most 2200.`);
  const kindOf = new Map(pool.map((p) => [p.photoId, p.kind]));
  const tipCount = slides.filter((s) => s.kind === 'tip').length;
  if (tipCount < TIP_SLIDES_MIN || tipCount > TIP_SLIDES_MAX) soft.push({ rule: `A post has ${TIP_SLIDES_MIN} to ${TIP_SLIDES_MAX} tip slides`, where: 'whole post' });
  if (slides[0] && slides[0].kind !== 'cover') soft.push({ rule: 'The first slide is the cover', where: 'slide 1' });
  const seen = new Set<string>();
  slides.forEach((s, i) => {
    const where = `slide ${i + 1}`;
    if (s.kind === 'cover') {
      const faceless = row.fitProblems.some((p) => p.startsWith(`slide ${i + 1} cover_no_face`));
      if (s.photoUrl || (s.photoId && kindOf.get(s.photoId) !== 'people') || faceless) soft.push({ rule: 'The cover photo shows our faces (a people photo)', where });
    }
    const photo = s.photoUrl ?? s.photoId;
    if (photo && seen.has(photo)) soft.push({ rule: 'A photo appears once per post', where });
    if (photo) seen.add(photo);
    if (s.textColor && s.textColor !== 'white') soft.push({ rule: 'Field Notes text is white', where });
    if (s.darken !== undefined && s.darken > darkenCap) soft.push({ rule: `The darkening stays under the cap (${darkenCap})`, where });
    if (s.frame && s.frame.zoom > 1.15) soft.push({ rule: 'A reframe zooms at most 1.15', where });
    if (s.blocks.some((b) => EMOJI.test(b.text) || b.text.includes('!'))) soft.push({ rule: 'No emoji or exclamation marks', where });
    if (s.kind === 'tip' && !s.customHtml && !blockText(s, 'headline')) soft.push({ rule: 'Every tip slide has a headline', where });
    if (s.customHtml) {
      const p = designProblems(s.customHtml, ['{{photo}}', '{{logo}}']);
      if (p.length) hard.push(`${where}: the custom design ${p.join('; ')}`);
    }
  });
  const { tags } = splitHashtags(row.caption);
  if (tags.length && tags.join(' ') !== FIXED_HASHTAGS.join(' ')) soft.push({ rule: 'The caption uses the four fixed Field Notes hashtags', where: 'caption' });
  if (EMOJI.test(row.caption) || row.caption.includes('!')) soft.push({ rule: 'No emoji or exclamation marks', where: 'caption' });
  return { hard, soft };
}

/** Live deps: every import is lazy, so importing the kit loads no renderer, storage, model or browser. */
export const fieldNotesKit: RevisionKit = createFieldNotesKit({
  drawSlide: async (input, o) => (await import('./field-notes/live')).liveDrawSlide(input, o),
  planSlide: async (input, o) => (await import('./field-notes/live')).livePlanSlide(input, o),
  slideHtml: async (input, o) => (await import('./field-notes/live')).liveSlideHtml(input, o),
  logoSrc: async () => (await import('./field-notes/live')).liveLogoSrc(),
  drawHtml: async (html) => (await import('./ai-events/common')).renderHtmlJpeg(html),
  photoBytes: async (q, photoId) => (await import('./field-notes/live')).livePhotoBytes(q, photoId),
  fetchImage: async (url) => (await import('./field-notes/live')).liveFetchImage(url),
  upload: async (p, b) => (await import('./field-notes/live')).liveUpload(p, b),
  sign: async (p) => (await import('./field-notes/live')).liveSign(p),
  async settings(q) {
    const { readFieldNotesSettings } = await import('@/lib/field-notes/settings');
    const s = await readFieldNotesSettings(q);
    return { darkenCap: s.darkenCap, photoRestPosts: s.photoRestPosts };
  },
  pool: async (q) => (await import('@/lib/field-notes/photos/read')).listPool(q as never),
  nextSeq: async (q) => (await import('@/lib/field-notes/store')).nextPostSeq(q as never),
  async tipPool(q) {
    const store = await import('@/lib/field-notes/store');
    const [seeds, found] = await Promise.all([store.listUnusedSeedTips(q as never, 20), store.listSelectableTips(q as never)]);
    return [...seeds, ...found.filter((x) => x.score !== null && x.score > 0)];
  },
  async tips(q, ids) {
    const { getTip } = await import('@/lib/field-notes/store');
    const out = await Promise.all(ids.map((id) => getTip(q as never, id)));
    return out.filter((x): x is NonNullable<typeof x> => !!x);
  },
  async tipByUrl(q, url) {
    const [{ canonicalSourceUrl }, { getTip }] = await Promise.all([import('@/lib/field-notes/sources/candidate'), import('@/lib/field-notes/store')]);
    const { rows } = await q(`SELECT id::text AS id FROM field_notes.tips WHERE source_url = $1 OR source_url = $2 ORDER BY created_at DESC LIMIT 1`, [canonicalSourceUrl(url), url]);
    return rows[0] ? getTip(q as never, String(rows[0].id)) : null;
  },
  async recentCovers(q, postId) {
    const { rows } = await q(`SELECT slides->0->'blocks'->-1->>'text' AS h FROM field_notes.posts WHERE id::text <> $1 ORDER BY seq DESC LIMIT 3`, [postId]);
    return rows.map((r) => String(r.h ?? ''));
  },
  async claude() {
    const { newAnthropic } = await import('@/lib/anthropic-client');
    const client = newAnthropic();
    return (params) => client.messages.create(params) as never;
  },
  price: async (res, model) => (await import('./ai-events/common')).livePrice(res, model),
  async unschedule(q, postId) {
    const { unscheduleFieldNotesPost } = await import('@/lib/field-notes/schedule');
    return unscheduleFieldNotesPost(q, postId);
  },
});
