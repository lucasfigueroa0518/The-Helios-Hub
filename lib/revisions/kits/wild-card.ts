/**
 * Revisions that do anything: the Wild Card kit (CONTRACT.md §4) on the shared toolbox (TOOLBOX.md). Leaves:
 * coverage.ts TYPE_LEAVES.wild_card.
 *
 * A Wild Card post is a photo or a carousel of 1080×1350 frames. The composer writes each frame as HTML with its words
 * in it, and the renderer only checks those words (lib/wild-card/generator/render.ts wordsByFrame); so a frame shows new
 * words only after the composer draws it again. The recipe is the post row as Undo keeps it: { caption, frames, post }
 * (lib/wild-card/hub/undo.ts PreviousVersion), with the post's words, charter, composed HTML and review inside `post`.
 *
 *   set caption                     the caption, exactly ($0).
 *   set frames/<n>/<element>        one word slot, exactly. Saving is free; render then has the composer draw the
 *                                   frames whose HTML no longer shows their words (a paid composer step, priced at set).
 *   write caption                   the caption step in fix mode (writeCaption).
 *   write / design a frame          Lucas's revise for one frame: writer and composer scoped to it, the caption again when
 *                                   the words changed (lib/wild-card/hub/seed.ts revisePost, frame scope).
 *   write / design the post         the same for the whole post.
 *   type_checks                     the reviewer (reviewPost) when a paid step or a redraw ran in this message.
 *
 * Changed frames are stored under fresh names, so the old files stay in the bucket for Undo. What the paid steps spend
 * goes on the message's meter and into wild_card.cost_events (stage 'revise', vendor 'anthropic') and the post's cost.
 * The makers run only on the Wild Card worker (the post's working files are there): kits/wild-card/steps.ts, loaded
 * through kits/wild-card/live.ts, which the web app never bundles.
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import type { FrameRef, Q } from '@/lib/wild-card/db/types';
import type { MadeAsset, Post, WrittenSlot } from '@/lib/wild-card/generator/post-types';
import { REVISE_ESTIMATES } from '@/lib/wild-card/hub/revise-estimates';

import { CAPTION_MAX, statusOf, WILD_CARD_STAGE_TAGS, wildCardDescription, type PostRow } from '../descriptions/wild-card';
import { onceUsd, type ArgsOf, type CheckResult, type CostPlan, type KitCtx, type LoadedPost, type RevisionKit, type SetAside, type Snapshot, type Target, type ToolImpl, type ToolResult, type Touched } from '../kit';
import { wildCardHtmlStore } from './wild-card/html-store';
import { bad, clone, commit, createKit, errText, failed, guardOf, isResult, metered, notFor, notFound, paid, staleNote, viewOf, withHtml, withSpent, working, type ElementDef, type FieldDef, type HtmlDesigner, type Metered, type TypeAdapter } from '../toolbox';

export { CAPTION_MAX };

/** The post as the kit works on it: what Undo puts back (PreviousVersion), plus the row id. */
export type WcRecipe = { id: string; caption: string; frames: FrameRef[]; post: Post | null };

export type WcScope = { kind: 'frame'; n: number } | { kind: 'post' };

/** The post a step reads: its id, its made version and its stored frames. */
export type StepIn = { postId: string; post: Post; frames: FrameRef[] };

/**
 * Lucas's makers, run on the Wild Card worker (kits/wild-card/steps.ts). Each charges what it spends to `m` as it goes
 * and hands back the new made version; frames that changed are already stored under fresh names.
 */
export interface WildCardSteps {
  /** revisePost's frame or post scope: writer (fix mode) → composer → caption when the words changed or for the whole post. */
  remake(i: StepIn & { scope: WcScope; note: string; keepCaption?: boolean }, m: Metered): Promise<{ post: Post; caption: string; frames: FrameRef[]; changed: number[]; captionRewritten: boolean }>;
  /** The caption step in fix mode. */
  caption(i: StepIn & { caption: string; note: string }, m: Metered): Promise<{ post: Post; caption: string }>;
  /** The composer in fix mode with these orders (the post's words already hold the new words). */
  redraw(i: StepIn & { orders: string[] }, m: Metered): Promise<{ post: Post; frames: FrameRef[]; changed: number[] }>;
  /** The reviewer on the post as it is: the post with its new review and flags. */
  review(i: StepIn & { caption: string }, m: Metered): Promise<Post>;
  /**
   * Frame n's picture for `element` replaced, then the composer draws that frame again. The new picture is one of: the
   * picture at `source` (a link or an upload), the post's own photo route (photo bank, then the open archives, the best
   * picked by vision) for `search`, or an AI picture from `prompt` (the post's own picture maker).
   */
  picture(i: StepIn & { n: number; element: string } & PictureFrom, m: Metered): Promise<{ post: Post; frames: FrameRef[]; changed: number[] }>;
  /**
   * Frames `draw` drawn straight from their stored HTML by the renderer, with no composer (hand-edited frames): the
   * frames stored again under fresh names, and the post with those frames' render and issues. Throws when the post's
   * picture files are not on this machine.
   */
  drawFrames(i: StepIn & { draw: number[] }, m: Metered): Promise<{ post: Post; frames: FrameRef[]; changed: number[] }>;
  /** One frame's HTML from the composer in fix mode with a brief (and the frame's current HTML, when it starts from it). Only that frame's HTML is taken. */
  designFrame(i: StepIn & { n: number; brief: string; designSystem: string; current?: string }, m: Metered): Promise<{ html: string }>;
  /** The stored frames as local image files the agent can look at, in order. */
  images(i: { postId: string; frames: FrameRef[] }): Promise<string[]>;
}

export type WildCardKitDeps = {
  /** The makers, built for this database connection (live: the Wild Card worker's engine). */
  steps(q: Query): Promise<WildCardSteps>;
  /** Spend that happened: a wild_card.cost_events row (stage 'revise', vendor 'anthropic') and the post's cost. */
  recordSpend?(q: Query, postId: string, usd: number): Promise<void>;
  unschedule?(q: Query, refs: ActionTarget): Promise<{ ok: boolean; note: string }>;
};

export const WILD_CARD_KIT_STAGE_TAGS = WILD_CARD_STAGE_TAGS;

/** What each paid tool costs (lib/wild-card/hub/seed.ts REVISE_ESTIMATES); the reviewer's check is added to every paid step. */
export const WILD_CARD_KIT_ESTIMATES = {
  caption: REVISE_ESTIMATES.caption + REVISE_ESTIMATES.reviewer,
  /** A frame or the whole post: writer, composer, caption (whenever the words change), reviewer. */
  remake: REVISE_ESTIMATES.writer + REVISE_ESTIMATES.composer + REVISE_ESTIMATES.caption + REVISE_ESTIMATES.reviewer,
  /** A given picture on one frame (find): the composer draws that frame again, then the reviewer. */
  picture: REVISE_ESTIMATES.composer + REVISE_ESTIMATES.reviewer,
  /** A searched photo (find with search words): one photo bank/archives search and one vision pick, before the redraw. */
  photoSearch: 0.001 + 0.03,
  /** A made picture (generate kind=image): one AI image, before the redraw. */
  photoMake: 0.07,
  /** One word slot set exactly: the composer draws its frame again, then the reviewer. */
  words: REVISE_ESTIMATES.composer + REVISE_ESTIMATES.reviewer,
};

/** Why a caption rewrite after a frame's words changed is expected. */
const CAPTION_FOLLOWS = 'Wild Card captions follow the frame words';

/** The reviewer's note on a check it left unjudged (lib/wild-card/generator/reviewer.ts NOT_JUDGED). */
const NOT_JUDGED = 'not judged';

const GUIDE: RevisionKit['guide'] = {
  steps: [
    'A Wild Card post takes a trending Instagram post and remakes it as a Helios post: a photo or a carousel of 1080×1350 frames, and a caption.',
    '1. An idea and a brief borrow the inspiring post’s trick; a charter plans every frame (its job, its elements, the words each element says and the room it has).',
    '2. The writer writes the words for each words element. The hook is copied from the idea by code and cannot be rewritten.',
    '3. The asset makers make or find the pictures; the composer draws each frame as HTML with its words in it, and the renderer checks the words and the layout.',
    '4. The caption step writes the caption from the words and the frames; the reviewer checks the whole post against the charter.',
    'A frame shows new words only after the composer draws it again, so setting a frame’s words costs a composer step at render. Remaking a frame (write or design on it) runs the writer and the composer for that frame; the caption is written again when the words changed.',
  ].join('\n'),
  design: [
    'Helios look: bold type, the brand’s orange and green, the frame kit’s cards, icons and rules, pictures the asset makers made for this post.',
    'The composer draws every frame around the pictures the asset makers made. A frame’s picture changes with find on that frame (frame-<n>): a picture the person gives (an attached image as attachment_id, or a link as url), or search words (query) for the post’s own photo route: the photo bank first, then the open archives, the best picked by vision. generate kind=image with a brief makes an AI picture for the frame instead. Real photos for real things (a person, place, product, event); an AI picture only when the person asks for one or nothing real fits. The composer then draws the frame again with it; write and design keep the pictures. A frame’s look or layout changes by remaking it with design and a brief.',
  ].join('\n'),
  rules: [
    'Every claim rests on the charter’s facts; the reviewer’s facts checks are hard.',
    `The caption is at most ${CAPTION_MAX} characters. Text never sits closer than 48px to a frame’s edge and is never under 26px (render issues are shown, not blocked).`,
  ].join('\n'),
  fields: [
    'caption: the Instagram caption, with its hashtags',
    'frames/<n>/<element>: the words of one words element on frame n (its room is the limit)',
    'frames/<n>/file, frames/<n>/job: the stored frame and its job (read only)',
    'review/flags: the reviewer’s open notes (read only)',
    'Targets: caption, frame-<n>, post',
  ].join('\n'),
};

/** find with nothing to put in: Wild Card has no web finder or picture maker in a revision, only a picture the person gives. */
export const NO_SOURCE_NOTE =
  'find on a Wild Card frame needs search words (query), a link (url) or an attached image (attachment_id).';
/** generate kind=clip: Wild Card frames are stills. */
export const NO_MAKER_NOTE = 'Wild Card frames are stills: generate makes an image (kind=image with a brief), not a clip.';

/** The picture element on frame n: the first asset row (not drawn by the composer) for an element the frame carries. */
export function pictureElementOf(post: Post, n: number): string | null {
  const frame = post.charter.frames.frames.find((f) => f.n === n);
  if (!frame) return null;
  const names = new Set(frame.elements.map((e) => e.name));
  const rows = post.assets.filter((a) => names.has(a.element) && a.status !== 'composer' && (a.frame === null || a.frame === n));
  return (rows.find((a) => a.file) ?? rows[0])?.element ?? null;
}

/**
 * The post's assets with frame n's picture for `element` replaced by `file`. One file shared by several frames is
 * split into one per frame first, so the other frames keep the old picture.
 */
export function swapPicture(post: Post, n: number, element: string, file: string, source: string): MadeAsset[] {
  const others = post.charter.frames.frames.filter((f) => f.n !== n && f.elements.some((e) => e.name === element)).map((f) => f.n);
  const fresh = (base: Partial<MadeAsset>): MadeAsset => ({
    element,
    tool: base.tool ?? 'revision',
    status: 'ready',
    file,
    width: null,
    height: null,
    note: 'a picture given in a revision',
    frame: n,
    source,
    costUsd: 0,
  });
  const out: MadeAsset[] = [];
  let done = false;
  for (const a of post.assets) {
    if (a.element !== element) out.push(a);
    else if (a.frame === n) {
      if (!done) out.push(fresh(a));
      done = true;
    } else if (a.frame === null) {
      for (const f of others) if (!post.assets.some((x) => x.element === element && x.frame === f)) out.push({ ...a, frame: f });
      if (!done) out.push(fresh(a));
      done = true;
    } else out.push(a);
  }
  if (!done) out.push(fresh({}));
  return out;
}

/** Where a revision's new picture comes from: given, searched (photo bank and archives) or made (AI). */
export type PictureFrom = { source: string; search?: undefined; prompt?: undefined } | { search: string; source?: undefined; prompt?: undefined } | { prompt: string; source?: undefined; search?: undefined };

const asQ = (q: Query): Q => q as unknown as Q;
const postIdOf = (refs: ActionTarget) => refs.wildCardPostId ?? '';
const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

/** readRow normalizes frames to a list, so a Row always has one. */
type Row = Omit<PostRow, 'frames'> & { frames: FrameRef[]; post: Post | null };

async function readRow(q: Query, postId: string): Promise<Row | null> {
  if (!isUuid(postId)) return null;
  const { rows } = await q(
    `SELECT id::text AS id, caption, frames, post, review_state, posted_at::text AS posted_at, content_item_id::text AS content_item_id
       FROM wild_card.posts WHERE id = $1::uuid`,
    [postId],
  );
  const r = rows[0] as Row | undefined;
  return r ? { ...r, caption: String(r.caption ?? ''), frames: (r.frames ?? []) as FrameRef[], post: (r.post ?? null) as Post | null } : null;
}

const recipeOfRow = (r: Row): WcRecipe => ({ id: r.id, caption: r.caption, frames: r.frames ?? [], post: r.post });
/** What is stored and restored: Undo's PreviousVersion. */
const storedOf = (r: Pick<WcRecipe, 'caption' | 'frames' | 'post'>) => ({ caption: r.caption, frames: r.frames, post: r.post });

async function savePost(q: Query, id: string, r: Pick<WcRecipe, 'caption' | 'frames' | 'post'>): Promise<void> {
  const { updatePost } = await import('@/lib/wild-card/db/posts');
  await updatePost(asQ(q), id, storedOf(r));
}

/** The live spend record: Lucas's cost page reads wild_card.cost_events; a revise also adds to the post's cost. */
async function liveRecordSpend(q: Query, postId: string, usd: number): Promise<void> {
  if (!(usd > 0)) return;
  const [{ recordCost }, { addPostCost }] = await Promise.all([import('@/lib/wild-card/db/costs'), import('@/lib/wild-card/db/posts')]);
  await recordCost(asQ(q), { runId: null, vendor: 'anthropic', stage: 'revise', usd });
  await addPostCost(asQ(q), postId, usd);
}

// ── Words on frames ────────────────────────────────────────────────────────

const slotPath = (s: Pick<WrittenSlot, 'frame' | 'element'>) => `frames/${s.frame}/${s.element}`;
const frameId = (n: number) => `frame-${n}`;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' };
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The text an HTML fragment shows: tags out, entities decoded, whitespace collapsed (as the renderer compares words). */
export function shownText(html: string): string {
  const noTags = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]*>/g, '');
  const decoded = noTags.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
  return squash(decoded);
}

/** Frames whose composed HTML no longer shows every one of their written words: the composer must draw them again. */
export function staleFrames(post: Post, frames?: readonly number[]): number[] {
  const html = new Map(post.composed.frames.map((f) => [f.n, shownText(f.html)]));
  const hand = new Set(post.composed.frames.filter((f) => f.handEdited).map((f) => f.n));
  const out = new Set<number>();
  for (const s of post.words.slots) {
    if (frames && !frames.includes(s.frame)) continue;
    // A hand-edited frame's HTML is the truth; the composer never draws it again.
    if (hand.has(s.frame)) continue;
    const shown = html.get(s.frame);
    if (shown === undefined || !shown.includes(squash(s.text))) out.add(s.frame);
  }
  return [...out].sort((a, b) => a - b);
}

/** The composer's orders for frames whose words were set exactly. */
export function redrawOrders(post: Post, frames: readonly number[]): string[] {
  const out: string[] = [];
  for (const n of frames) {
    for (const s of post.words.slots.filter((x) => x.frame === n)) out.push(`frame ${n} · ${s.element}: these words now read exactly “${s.text}”. Show exactly these words.`);
  }
  out.push(`Change only frame${frames.length === 1 ? '' : 's'} ${frames.join(', ')}; submit every other frame exactly as it is.`);
  return out;
}

// ── The kit ────────────────────────────────────────────────────────────────

type Where = { kind: 'caption' } | { kind: 'frame'; n: number; path?: string } | { kind: 'post' };

/** A target in this type's words: caption, frame-<n> (or frames/<n>/…, frame <n>), post. */
export function whereOf(r: WcRecipe, t: Target | undefined): Where | null {
  if (!t) return null;
  const raw = String(t.path || t.element || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'caption' || raw.startsWith('caption/')) return { kind: 'caption' };
  if (raw === 'post' || raw === 'all' || raw.startsWith('review')) return { kind: 'post' };
  const m = /^frames?[\s/:_-]*(\d+)(?:\/(.+))?$/.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 1 || n > r.frames.length) return null;
  const path = t.path && /^frames\/\d+\//.test(t.path.trim()) ? t.path.trim() : undefined;
  return { kind: 'frame', n, ...(path ? { path } : {}) };
}

const elementOfWhere = (w: Where) => (w.kind === 'frame' ? frameId(w.n) : w.kind);

export function createWildCardKit(deps: WildCardKitDeps): RevisionKit {
  const recordSpend = deps.recordSpend ?? liveRecordSpend;
  /** Messages in which a paid step or a redraw changed the post: type_checks runs the reviewer for them. */
  const toReview = new WeakSet<KitCtx>();

  /** Records what a paid step spent, even when the step then failed (the money is gone either way). */
  async function charge(ctx: KitCtx, postId: string, m: Metered): Promise<void> {
    if (m.spent > 0) await recordSpend(ctx.q, postId, m.spent).catch((e) => console.error(`[revisions] wild card spend not recorded: ${errText(e)}`));
  }

  function elements(r: WcRecipe): ElementDef<WcRecipe>[] {
    const caption: FieldDef<WcRecipe> = {
      path: 'caption',
      kind: 'text',
      element: 'caption',
      what: 'words',
      max: CAPTION_MAX,
      limit: `≤ ${CAPTION_MAX} characters`,
      facts: true,
      get: (x) => x.caption,
      apply(x, v) {
        const text = String(v).trim();
        if (!text) return 'the caption can’t be empty';
        x.caption = text;
        if (x.post) x.post.caption = text;
        return null;
      },
    };
    const charter = r.post?.charter.frames.frames ?? [];
    const frames: ElementDef<WcRecipe>[] = r.frames.map((f, i) => {
      const n = i + 1;
      const plan = charter.find((c) => c.n === n);
      const fields: FieldDef<WcRecipe>[] = [
        { path: `frames/${n}/file`, kind: 'media', element: frameId(n), what: 'look', locked: 'the composer draws the frame; write or design on the frame remakes it', get: () => f.path, apply: () => 'read only' },
      ];
      if (plan) fields.push({ path: `frames/${n}/job`, kind: 'text', element: frameId(n), what: 'words', locked: 'the charter’s plan for the frame', get: () => plan.job, apply: () => 'read only' });
      for (const s of r.post?.words.slots.filter((x) => x.frame === n) ?? []) {
        const room = plan?.elements.find((e) => e.name === s.element)?.room;
        fields.push({
          path: slotPath(s),
          kind: 'text',
          element: frameId(n),
          what: 'words',
          ...(room ? { limit: room } : {}),
          facts: true,
          note: 'the composer draws the frame again at render',
          // One composer pass at render redraws every frame whose words changed, and the reviewer runs once per message
          // (typeChecks): within one cost call each is priced once, however many slots change.
          knockOnUsd: (_v, _r, plan) => onceUsd(plan, 'wc:redraw', REVISE_ESTIMATES.composer) + onceUsd(plan, 'wc:reviewer', REVISE_ESTIMATES.reviewer),
          get: (x) => x.post?.words.slots.find((y) => y.frame === s.frame && y.element === s.element)?.text ?? '',
          apply(x, v) {
            const text = String(v).trim();
            if (!text) return 'a frame’s words can’t be empty';
            const slot = x.post?.words.slots.find((y) => y.frame === s.frame && y.element === s.element);
            if (!slot) return 'that words element is gone';
            slot.text = text;
            return null;
          },
        });
      }
      return { id: frameId(n), kind: 'frame', label: `Frame ${n} of ${r.frames.length}`, fields };
    });
    const post: ElementDef<WcRecipe> = {
      id: 'post',
      kind: 'post',
      label: `The whole ${r.frames.length > 1 ? 'carousel' : 'photo post'}`,
      fields: [{ path: 'review/flags', kind: 'text', element: 'post', what: 'words', locked: 'the reviewer’s notes; they change when the post is checked', get: (x) => (x.post?.flags ?? []).join('\n'), apply: () => 'read only' }],
    };
    return [{ id: 'caption', kind: 'caption', label: 'Caption', fields: [caption] }, ...frames, post];
  }

  async function load(q: Query, refs: ActionTarget) {
    const row = await readRow(q, postIdOf(refs));
    if (!row) return null;
    return { status: await statusOf(q, row), recipe: recipeOfRow(row), files: row.frames.map((f) => f.path) };
  }

  const stepsOf = (ctx: KitCtx) => deps.steps(ctx.q);
  const stepIn = (r: WcRecipe) => ({ postId: r.id, post: clone(r.post!), frames: clone(r.frames) });
  const NO_MADE = 'This post has no made version on file, so only its caption can change.';

  /** write and design: the caption step, or Lucas's revise for one frame or the whole post. */
  function makerTool(tool: 'write' | 'design'): ToolImpl<ArgsOf<'write'>> {
    return {
      estimateUsd(a, post: LoadedPost, plan?: CostPlan) {
        const w = whereOf(post.recipe as WcRecipe, a.target);
        if (!w) return 0;
        // The reviewer runs once per message (typeChecks), so a cost call prices it once.
        const reviewer = onceUsd(plan, 'wc:reviewer', REVISE_ESTIMATES.reviewer);
        if (w.kind === 'caption') return tool === 'write' ? REVISE_ESTIMATES.caption + reviewer : 0;
        return WILD_CARD_KIT_ESTIMATES.remake - REVISE_ESTIMATES.reviewer + reviewer;
      },
      async run(ctx, a): Promise<ToolResult> {
        const brief = typeof a.brief === 'string' ? a.brief.trim() : '';
        if (!brief) return bad(`${tool} needs a brief: what should change.`);
        const g = await guardOf(adapter, ctx, tool, a);
        if (g) return g;
        const r = working<WcRecipe>(ctx);
        const w = whereOf(r, a.target);
        if (!w) return notFound('Name the caption, a frame (frame-<n>) or the whole post (post).');
        if (w.kind === 'caption' && tool === 'design') return bad('design remakes a frame or the whole post; for the caption use write or set.');
        if (!r.post) return failed(NO_MADE);
        const m = metered(ctx.meter);
        const steps = await stepsOf(ctx);
        if (w.kind === 'caption') {
          const out = await paid(m, 'the caption step', () => steps.caption({ ...stepIn(r), caption: r.caption, note: brief }, m));
          await charge(ctx, r.id, m);
          if (isResult(out)) return withSpent(out, m.spent);
          toReview.add(ctx);
          const next: WcRecipe = { ...r, caption: out.caption, post: { ...out.post, caption: out.caption } };
          return commit(adapter, ctx, { next, summary: 'Wrote a new caption.', touched: [{ element: 'caption', what: 'words' }], factsChanged: true, spentUsd: m.spent });
        }
        const scope: WcScope = w.kind === 'frame' ? { kind: 'frame', n: w.n } : { kind: 'post' };
        const note = tool === 'design' ? `The frame’s look or layout: ${brief}` : brief;
        const keepCaption = await captionChangedThisMessage(ctx.q, r);
        const out = await paid(m, scope.kind === 'frame' ? `the remake of frame ${scope.n}` : 'the remake', () => steps.remake({ ...stepIn(r), scope, note, keepCaption }, m));
        await charge(ctx, r.id, m);
        if (isResult(out)) return withSpent(out, m.spent);
        toReview.add(ctx);
        const next: WcRecipe = { ...r, caption: out.caption, frames: out.frames, post: { ...out.post, caption: out.caption } };
        const touched: Touched[] = out.changed.map((n) => ({ element: frameId(n), what: 'look' as const }));
        if (out.captionRewritten) touched.push({ element: 'caption', what: 'words' });
        if (!touched.length) touched.push({ element: elementOfWhere(w), what: 'look' });
        const which = out.changed.length ? `frame${out.changed.length === 1 ? '' : 's'} ${out.changed.join(', ')} changed` : 'no frame changed';
        const done = await commit(adapter, ctx, {
          next,
          summary: `Remade ${scope.kind === 'frame' ? `frame ${scope.n}` : 'the post'}: ${which}${out.captionRewritten ? '; the caption was written again to match' : ''}.`,
          touched,
          factsChanged: true,
          spentUsd: m.spent,
        });
        // The caption step runs after the frame's words changed: that follows from the change, so the checker expects it.
        return done.ok && out.captionRewritten ? { ...done, follows: [{ element: 'caption', what: 'words', why: CAPTION_FOLLOWS }] } : done;
      },
    };
  }

  /** A new picture on one frame (given, searched or made) and that frame drawn again: find and generate share it. */
  async function newPicture(ctx: KitCtx, tool: 'find' | 'generate', a: { target: Target }, from: PictureFrom): Promise<ToolResult> {
      const r = working<WcRecipe>(ctx);
      const w = whereOf(r, a.target) as { kind: 'frame'; n: number };
      if (!r.post) return failed(NO_MADE);
      if (r.post.composed.frames.some((f) => f.n === w.n && f.handEdited)) return bad(`frame ${w.n} is hand-edited: its picture changes inside its HTML with edit_html (the composer no longer draws it).`);
      const element = pictureElementOf(r.post, w.n);
      if (!element) return bad(`frame ${w.n} has no picture (the composer draws it all); its look changes with design.`);
      const m = metered(ctx.meter);
      const steps = await stepsOf(ctx);
      const out = await paid(m, `the new picture on frame ${w.n}`, () => steps.picture({ ...stepIn(r), n: w.n, element, ...from }, m));
      await charge(ctx, r.id, m);
      if (isResult(out)) return withSpent(out, m.spent);
      toReview.add(ctx);
      const next: WcRecipe = { ...r, frames: out.frames, post: { ...out.post, caption: r.caption } };
      const touched: Touched[] = (out.changed.length ? out.changed : [w.n]).map((n) => ({ element: frameId(n), what: 'look' as const }));
      const how = from.source ? 'the picture given' : from.search ? `a photo found for "${from.search}"` : 'a new AI picture';
      return commit(adapter, ctx, { next, summary: `New picture on frame ${w.n} (${element}): ${how}; frame${out.changed.length === 1 ? '' : 's'} ${out.changed.join(', ') || 'none'} drawn again.`, touched, factsChanged: false, spentUsd: m.spent });
  }

  const frameEstimate = (post: LoadedPost, target: Target | undefined, plan: CostPlan | undefined, maker: number) => {
    const w = whereOf(post.recipe as WcRecipe, target);
    if (!w || w.kind !== 'frame') return 0;
    return maker + REVISE_ESTIMATES.composer + onceUsd(plan, 'wc:reviewer', REVISE_ESTIMATES.reviewer);
  };

  /** find: a picture the person gives (an attachment or a link), or one searched for (photo bank, then archives), on one frame. */
  const findTool: ToolImpl<ArgsOf<'find'>> = {
    estimateUsd(a, post: LoadedPost, plan?: CostPlan) {
      const given = Boolean(a.attachment_id || a.url?.trim());
      return frameEstimate(post, a.target, plan, given ? 0 : WILD_CARD_KIT_ESTIMATES.photoSearch);
    },
    async run(ctx, a): Promise<ToolResult> {
      const g = await guardOf(adapter, ctx, 'find', a);
      if (g) return g;
      const w = whereOf(working<WcRecipe>(ctx), a.target);
      if (!w || w.kind !== 'frame') return notFound('find puts a picture on one frame: target frame-<n>.');
      const attachment = a.attachment_id ? ctx.attachments.find((x) => x.id === a.attachment_id) : undefined;
      if (a.attachment_id && !attachment) return notFound(`There is no attachment ${a.attachment_id} on this message.`);
      const source = attachment?.url ?? a.url?.trim();
      if (source) return newPicture(ctx, 'find', a, { source });
      const search = a.query?.trim();
      if (search) return newPicture(ctx, 'find', a, { search });
      return bad(NO_SOURCE_NOTE);
    },
  };

  /** generate kind=image: an AI picture from the brief, by the post's own picture maker, on one frame. */
  const generateTool: ToolImpl<ArgsOf<'generate'>> = {
    estimateUsd(a, post: LoadedPost, plan?: CostPlan) {
      return a.kind === 'image' ? frameEstimate(post, a.target, plan, WILD_CARD_KIT_ESTIMATES.photoMake) : 0;
    },
    async run(ctx, a): Promise<ToolResult> {
      if (a.kind !== 'image') return notFor(NO_MAKER_NOTE);
      const g = await guardOf(adapter, ctx, 'generate', a);
      if (g) return g;
      const w = whereOf(working<WcRecipe>(ctx), a.target);
      if (!w || w.kind !== 'frame') return notFound('generate puts a picture on one frame: target frame-<n>.');
      const prompt = a.brief?.trim();
      if (!prompt) return bad('generate needs a brief: what the picture shows.');
      return newPicture(ctx, 'generate', a as { target: Target }, { prompt });
    },
  };

  /** True when this message already changed the caption (it differs from the message's snapshot): a remake keeps it. */
  async function captionChangedThisMessage(q: Query, r: WcRecipe): Promise<boolean> {
    const { rows } = await q(
      `SELECT snapshot->'recipe'->>'caption' AS caption FROM revisions.requests
        WHERE vertical = 'wild_card' AND kind = 'message' AND status = 'running' AND snapshot IS NOT NULL AND refs->>'wildCardPostId' = $1
        ORDER BY created_at DESC LIMIT 1`,
      [r.id],
    );
    const before = rows[0] ? (rows[0] as { caption: string | null }).caption : null;
    return before != null && before !== r.caption;
  }

  async function snapshot(q: Query, refs: ActionTarget): Promise<Snapshot> {
    const row = await readRow(q, postIdOf(refs));
    if (!row) throw new Error('This Wild Card post is gone.');
    return { recipe: clone(storedOf(row)), files: row.frames.map((f) => f.path) };
  }

  const adapter: TypeAdapter<WcRecipe> = {
    vertical: 'wild_card',
    label: 'Wild Card',
    stageTags: WILD_CARD_KIT_STAGE_TAGS,
    guide: GUIDE,
    notFor: {
      arrange: 'A Wild Card post keeps the frames its charter planned; remake the whole post (write or design on post) to change its shape.',
      time: 'Wild Card frames are stills; there is no timeline.',
      voice: 'Wild Card has no voice.',
      score: 'Wild Card has no music or sound.',
      swap_item: 'A Wild Card post is made from one inspiring post; remake it (write or design on post) instead.',
      browse: 'Wild Card has no pools to browse here.',
    },

    async load(q, refs) {
      const got = await load(q, refs);
      return got && { status: got.status, recipe: got.recipe, files: got.files };
    },

    async write(ctx, next, prev) {
      const row = await readRow(ctx.q, next.id);
      if (!row) return 'This Wild Card post could not be found.';
      if (row.posted_at) return 'This post went out, so it cannot be changed.';
      const stale = staleNote(storedOf(row), storedOf(prev));
      if (stale) return stale;
      await savePost(ctx.q, next.id, next);
      return null;
    },

    elements,

    resolveTarget(r, t) {
      const w = whereOf(r, t);
      if (!w) return null;
      if (w.kind === 'caption') return { element: 'caption', ...(t.path?.trim().startsWith('caption') ? { path: 'caption' } : {}) };
      if (w.kind === 'post') return { element: 'post' };
      return { element: frameId(w.n), ...(w.path ? { path: w.path } : {}) };
    },

    guard(ctx) {
      const st = ctx.post.status;
      return st === 'published' || st === 'rejected' ? `This post is ${st}, so it cannot be changed here.` : null;
    },

    snapshot,
    async restore(q, refs, snap) {
      const s = snap.recipe as Partial<WcRecipe> | null;
      if (!s || typeof s.caption !== 'string' || !Array.isArray(s.frames)) throw new Error('the saved copy of this post is unreadable');
      const id = postIdOf(refs);
      if (!(await readRow(q, id))) throw new Error('This Wild Card post is gone.');
      await savePost(q, id, { caption: s.caption, frames: s.frames, post: s.post ?? null });
    },

    async render(ctx, touched) {
      const r = clone(ctx.post.recipe as WcRecipe);
      const steps = await stepsOf(ctx);
      const asked = [...new Set(touched.filter((t) => t.what === 'words' && /^frame-\d+$/.test(t.element)).map((t) => Number(t.element.slice(6))))];
      const stale = r.post && asked.length ? staleFrames(r.post, asked) : [];
      if (stale.length) {
        const m = metered(ctx.meter);
        let out: Awaited<ReturnType<WildCardSteps['redraw']>>;
        try {
          out = await steps.redraw({ ...stepIn(r), orders: redrawOrders(r.post!, stale) }, m);
        } finally {
          await charge(ctx, r.id, m);
        }
        toReview.add(ctx);
        const next: WcRecipe = { ...r, frames: out.frames, post: { ...out.post, caption: r.caption } };
        const why = await adapter.write(ctx, next, r);
        if (why) throw new Error(why);
        r.frames = next.frames;
        r.post = next.post;
      }
      return { files: r.frames.map((f) => f.path), images: await steps.images({ postId: r.id, frames: r.frames }) };
    },

    async view(ctx, target) {
      const r = ctx.post.recipe as WcRecipe;
      const imgs = await (await stepsOf(ctx)).images({ postId: r.id, frames: r.frames });
      const w = whereOf(r, target);
      return w?.kind === 'frame' ? imgs.slice(w.n - 1, w.n) : imgs;
    },

    // The reviewer's facts checks are the hard facts gate; they run in type_checks after the change.
    factCheck: async () => ({ hard: [], soft: [] }),

    async typeChecks(ctx): Promise<CheckResult> {
      const r = ctx.post.recipe as WcRecipe;
      const hard: string[] = [];
      const soft: SetAside[] = [];
      if (!r.caption.trim()) hard.push('the caption is empty');
      if (r.caption.length > CAPTION_MAX) hard.push(`the caption is ${r.caption.length - CAPTION_MAX} characters over Instagram’s ${CAPTION_MAX}`);
      r.frames.forEach((f, i) => {
        if (!f.path) hard.push(`frame ${i + 1} has no stored file`);
      });
      if (!r.post) return { hard, soft };
      for (const s of r.post.words.slots) if (!s.text.trim()) hard.push(`frame ${s.frame}’s ${s.element} has no words`);
      let post = r.post;
      if (toReview.has(ctx)) {
        const m = metered(ctx.meter);
        const steps = await stepsOf(ctx);
        try {
          post = await steps.review({ ...stepIn(r), caption: r.caption }, m);
        } finally {
          await charge(ctx, r.id, m);
        }
        toReview.delete(ctx);
        const next: WcRecipe = { ...r, post: { ...post, caption: r.caption } };
        const why = await adapter.write(ctx, next, r);
        if (why) throw new Error(why);
        ctx.post.recipe = next;
        ctx.post.view = viewOf(adapter, next, ctx.post.status);
      }
      for (const c of post.review.checks) {
        if (c.pass) continue;
        if (c.group === 'facts' && c.note !== NOT_JUDGED) hard.push(`facts: ${c.check}${c.note ? ` (${c.note})` : ''}`);
        else soft.push({ rule: c.check, where: c.note || c.group });
      }
      for (const i of post.composed.issues) soft.push({ rule: `${i.kind}: ${i.message}`, where: `frame ${i.frame}${i.element ? ` · ${i.element}` : ''}` });
      return { hard, soft };
    },

    unschedule: (q, refs) => (deps.unschedule ?? wildCardDescription.unschedule)(q, refs),

    // Escape hatch (TOOLBOX.md): write and design run Lucas's own makers, which change the frames and store new files
    // themselves, so they can't come back as a field patch.
    overrides: { write: makerTool('write'), design: makerTool('design'), find: findTool, generate: generateTool },
  };

  const store = wildCardHtmlStore({ adapter, steps: stepsOf, stepIn, charge, changed: (ctx) => void toReview.add(ctx) });
  // The designer is the composer in fix mode for one frame (the same maker as design); it needs the post's frame and look.
  const designer: HtmlDesigner = async (input, m) => {
    const r = input.ctx.post.recipe as WcRecipe;
    const n = Number(/^frame-(\d+)$/.exec(input.element)?.[1]);
    if (!r.post || !Number.isInteger(n)) throw new Error(`${input.element} is not a frame of this post`);
    try {
      const out = await (await stepsOf(input.ctx)).designFrame({ ...stepIn(r), n, brief: input.brief, designSystem: input.designSystem, ...(input.current ? { current: input.current } : {}) }, m);
      return { html: out.html };
    } finally {
      await charge(input.ctx, r.id, m);
    }
  };
  return withHtml(createKit(adapter), store, designer, lookOf, REVISE_ESTIMATES.composer);
}

/** The post's look as the designer reads it: the house looks its charter drew from, with the colour, space and type direction. */
function lookOf(post: LoadedPost): string {
  const d = (post.recipe as WcRecipe).post?.charter.direction;
  if (!d) return 'Helios look: bold type, the brand’s orange and green, the frame kit’s cards, icons and rules.';
  return ['Helios look for this post (keep to it):', `Looks: ${d.looks.join(', ')}`, `Colour: ${d.color.join('; ')}`, `Space: ${d.space.join('; ')}`, `Type: ${JSON.stringify(d.text)}`, `Reading order: ${d.readingOrder.join(' → ')}`].join('\n');
}

/** The live kit. Its makers load only on the Wild Card worker (kits/wild-card/live.ts, kept out of the web bundle). */
export const wildCardKit: RevisionKit = createWildCardKit({
  // Worker only (tsx): the generator pulls Playwright and react-dom/server, which the web bundle forbids.
  steps: async (q) => (await import(/* webpackIgnore: true */ '@/lib/revisions/kits/wild-card/live')).liveWildCardSteps(q),
});
