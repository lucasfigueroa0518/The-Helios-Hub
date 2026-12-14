/**
 * The video family's adapter over the shared toolbox (D24): one `TypeAdapter` for the two video kits (Explainers,
 * AI Drama). The type supplies where its recipe lives (`store`), its own generation code (`makers`: writer, voice,
 * music, sound library, designer, finder, generator, idea swap), its downstream steps (`pipeline`, G3/G4) and its
 * checks; this file turns them into the adapter's fields, engines and structural methods. The shared tools
 * (lib/revisions/toolbox) do the rest: every value, typed or made, goes through `set`'s checks and one commit.
 *
 * Kept here because only video has them: the two-phase `voice` (save the words, then record only the unvoiced
 * lines), the folder-gone rule (only the caption and the cover change without the working files), and the knock-on
 * cost of a scene rebuild (`setUsd`).
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';

import { KIT_TOOLS, type Attachment, type BrowsePool, type CheckResult, type CostPlan, type KitCtx, type RenderOut, type RevisionKit, type Snapshot, type Target, type Touched } from '@/lib/revisions/kit';
import type { PostSnapshot } from '@/lib/revisions/types';
import {
  applyPatch,
  bad,
  changeOf,
  clone,
  commit,
  createKit,
  errText,
  failed,
  findField,
  isResult,
  normPath,
  notFor,
  notFound,
  ok,
  recipeOf,
  same,
  sharedTools,
  working,
  type ElementDef,
  type FieldDef,
  type Patch,
  type TypeAdapter,
  canon,
  dedupe,
  sameStored,
  STALE_NOTE,
  staleNote,
  type LazyShape,
  htmlProblems,
  withHtml,
  type HtmlDesigner,
} from '@/lib/revisions/toolbox';
import { sceneModuleStore, type SceneModuleStoreOpts } from './html-store';

import {
  allLines,
  applyAt,
  arrangeScenes,
  commonChecks,
  factPath,
  getAt,
  houseAside,
  lineOf,
  MUSIC_ACTIONS,
  newId,
  NULLABLE,
  planRender,
  READ_ONLY,
  sceneAt,
  sceneOf,
  scoreLevels,
  sec,
  timeOp,
  touchedOf,
  type Media,
  type RenderPlan,
  type VideoRecipe,
  type VideoRules,
} from './video-core';

export type StoredPost = { status: PostSnapshot['status']; recipe: VideoRecipe; files: string[] };
export type { Patch };

export type VideoStore = {
  read(q: Query, refs: ActionTarget): Promise<StoredPost | null>;
  /** Persist what differs between `prev` and `next` (files in the working folder, new artifact rows). Throws to refuse. */
  write(q: Query, refs: ActionTarget, next: VideoRecipe, prev: VideoRecipe): Promise<void>;
  /** The recipe and the file list, plus whatever the store needs to give the working files back exactly. */
  snapshot(q: Query, refs: ActionTarget, post: StoredPost): Promise<Snapshot>;
  restore(q: Query, refs: ActionTarget, snap: Snapshot): Promise<void>;
};

/** The type's own generation code. Each call is a model or paid step (or a library lookup), injected so tests stub it. */
export type VideoMakers = {
  /** The type's writer: new words for the target, as field values (never applied by the maker). */
  write(ctx: KitCtx, recipe: VideoRecipe, target: Target, brief: string): Promise<{ patch: Patch; spentUsd: number; note?: string }>;
  /** Record these lines' voice (only these), with the recipe's voice, speeds and pronunciations. */
  voice(ctx: KitCtx, recipe: VideoRecipe, lineIds: string[]): Promise<{ spentUsd: number; notes: string[] }>;
  /** A new music track: the named pick, or one found for the query. */
  music(ctx: KitCtx, recipe: VideoRecipe, want: { pick?: string; query?: string }): Promise<{ track: string; mood: string | null; spentUsd: number }>;
  /** A sound from the type's library for a query or pick (free). */
  sfx(ctx: KitCtx, recipe: VideoRecipe, want: { pick?: string; query?: string }): Promise<{ kind: string; what: string } | null>;
  /** A custom scene following the type's and the hub's design system (D5, D6): its code, or a brief for the type's scene builder. */
  design(ctx: KitCtx, recipe: VideoRecipe, sceneId: string, brief: string): Promise<{ html: string | null; brief?: string; spentUsd: number; refused?: string }>;
  /** Found media (G1: a given url or attachment, credit kept). Missing on types with no pictures. */
  find?(ctx: KitCtx, recipe: VideoRecipe, target: Target, want: { query?: string; url?: string; attachment?: Attachment }): Promise<{ patch: Patch; spentUsd: number }>;
  /** Made media (an AI or drawn image, a clip). */
  generate?(ctx: KitCtx, recipe: VideoRecipe, target: Target, kind: 'image' | 'clip', brief: string): Promise<{ patch: Patch; spentUsd: number }>;
  /** A different idea for this one-idea post: a new post for the same slot (idea-swap design). */
  swap(ctx: KitCtx, recipe: VideoRecipe, want: { topic?: string; url?: string }): Promise<{ summary: string; spentUsd: number; data?: unknown }>;
  browse(ctx: KitCtx, recipe: VideoRecipe, pool: BrowsePool, query: string | undefined, limit: number): Promise<unknown[]>;
};

export type PipelineOut = RenderOut & { notes: string[]; spentUsd: number; ran: string[] };
export type VideoPipeline = {
  /** Run the planned downstream steps on the stored recipe (G3). New files go under new names, never overwriting. */
  run(ctx: KitCtx, recipe: VideoRecipe, plan: RenderPlan): Promise<PipelineOut>;
  view(ctx: KitCtx, recipe: VideoRecipe, target?: Target, atMs?: number): Promise<string[]>;
};

export type VideoSpec = {
  rules: VideoRules;
  label: string;
  stageTags: readonly string[];
  guide: RevisionKit['guide'];
  store: VideoStore;
  makers: VideoMakers;
  pipeline: VideoPipeline;
  checks: {
    /** Hard: claims not in the source, invented quotes and numbers. */
    facts(ctx: KitCtx, recipe: VideoRecipe, targets?: Target[]): Promise<CheckResult>;
    /** The type's own rules beyond the shared ones. */
    type(ctx: KitCtx, recipe: VideoRecipe): CheckResult | Promise<CheckResult>;
  };
  unschedule(q: Query, refs: ActionTarget): Promise<{ ok: boolean; note: string }>;
  /** USD estimates for the paid steps (the agent asks for `cost` and the $2 OK from these). */
  estimates: {
    voicePerLine: number;
    write: number;
    music: number;
    /** The designer's own price for a custom scene (the scene rebuild a design brief causes is added by `sceneUsd`). */
    design(sceneId: string, recipe: VideoRecipe): number;
    find: number;
    generate: { image: number; clip: number };
    /** swap_item: a whole new production queued for the same slot, at that type's per-production cost (never $0). */
    swap(recipe: VideoRecipe): number;
    /** An extra path-based knock-on cost of a `set` (none of the two video types needs one today). */
    setUsd?(path: string, recipe: VideoRecipe): number;
    /**
     * The price of one scene rebuilt at render (Explainers: the rebuild session's share of the per-reel cap, what the
     * render meter charges). Every change that leaves a scene to rebuild is priced by it: `changeUsd`. Absent: free.
     */
    sceneUsd?(recipe: VideoRecipe): number;
  };
  /** Said plainly when the working files are gone. */
  folderGoneNote: string;
  /**
   * edit_html on the scenes' modules (html-store.ts): where the working folder is, each scene's module file, and the
   * designer that edits a module from a brief.
   */
  html?: Pick<SceneModuleStoreOpts, 'dirOf' | 'moduleIdOf' | 'customIsModule'> & { designer: HtmlDesigner; designSystem: string; designUsd: number };
};

/** Paths that live outside the working folder (artifact rows): they work after the folder is cleaned up. */
const OFF_FOLDER = /^(caption|cover)(\/|$)/;
const POOLS: readonly BrowsePool[] = ['photos', 'items', 'music', 'sfx', 'voices'];
/** Elements that are not scenes, as `resolveTarget` names them. */
const PARTS = ['voice', 'captions', 'music', 'sfx', 'mix', 'syncs', 'caption', 'cover'];

// ── Fields ─────────────────────────────────────────────────────────────────

/** The render-time cost of setting `value` at `path` on `r` (D16 knock-on: scene rebuilds, re-recorded lines). */
type Knock = (path: string, value: unknown, r: VideoRecipe, plan?: CostPlan) => number;

function def(path: string, kind: FieldDef<VideoRecipe>['kind'], rules: VideoRules, knock: Knock | undefined, extra: Partial<FieldDef<VideoRecipe>> = {}): FieldDef<VideoRecipe> {
  const t = touchedOf(path)[0]!;
  return {
    path,
    kind,
    what: t.what,
    element: t.element,
    ...(factPath(path) ? { facts: true } : {}),
    ...(/\/custom_html$/.test(path) ? { design: true } : {}),
    // null or '' clears a number or time to the post's default (a line's speed, a duration, a level).
    ...(kind !== 'text' && kind !== 'media' && NULLABLE.test(path) ? { clearable: true } : {}),
    // Hashtags may come as a list.
    ...(path === 'caption/hashtags' ? { accepts: 'json' as const } : {}),
    get: (r) => getAt(r, path),
    apply: (r, v) => applyAt(r, path, path === 'caption/hashtags' && Array.isArray(v) ? v.join(' ') : v, rules),
    // House rules a value sets aside (a non-cut transition, the hashtag count).
    asides: (r) => houseAside(r, path, rules),
    ...(knock ? { knockOnUsd: (v: unknown, r: VideoRecipe, plan?: CostPlan) => knock(path, v, r, plan) } : {}),
    ...extra,
  };
}

/** Every element of the reel with every editable field (D1). The clock shows in labels and limits, never as a field. */
export function videoElements(recipe: VideoRecipe, rules: VideoRules, knock?: Knock): ElementDef<VideoRecipe>[] {
  const d = (path: string, kind: FieldDef<VideoRecipe>['kind'], extra: Partial<FieldDef<VideoRecipe>> = {}) => def(path, kind, rules, knock, extra);
  const lim = (limit: string | undefined) => (limit ? { limit } : {});
  const opts = (options: readonly string[]) => ({ options: [...options] });
  const spanOf = (id: string) => recipe.clock?.scenes.find((s) => s.id === id);
  const lineSpan = (sceneId: string, lineId: string) => {
    const ws = recipe.clock?.words.filter((w) => w.scene === sceneId && w.line === lineId) ?? [];
    return ws.length ? `spoken ${sec(ws[0]!.start_ms)}–${sec(ws.at(-1)!.end_ms)}` : undefined;
  };
  const elements: ElementDef<VideoRecipe>[] = [];
  for (const s of recipe.scenes) {
    const p = `scenes/${s.id}`;
    const span = spanOf(s.id);
    const fields: FieldDef<VideoRecipe>[] = [];
    for (const l of s.lines) {
      fields.push(d(`${p}/lines/${l.id}/text`, 'text', lim([lineSpan(s.id, l.id), l.voiced ? null : 'not voiced yet'].filter(Boolean).join('; ') || undefined)));
      if (rules.lineLabels) fields.push(d(`${p}/lines/${l.id}/on_screen`, 'text'));
      fields.push(d(`${p}/lines/${l.id}/pause_ms`, 'time'), d(`${p}/lines/${l.id}/speed`, 'number', lim('0.5–2, empty = the post speed')));
    }
    fields.push(
      d(`${p}/name`, 'text'),
      d(`${p}/on_screen`, 'text'),
      d(`${p}/shows`, 'text'),
      d(`${p}/shots`, 'text'),
      d(`${p}/duration_ms`, 'time'),
      d(`${p}/hold_ms`, 'time'),
      d(`${p}/transition`, 'enum', opts(rules.transitions)),
      d(`${p}/camera`, 'enum', opts(rules.cameras)),
      d(`${p}/look`, 'enum', opts(rules.looks)),
      d(`${p}/motion`, 'text'),
      d(`${p}/custom_html`, 'text', lim('a custom scene from design; empty = the template')),
    );
    if (rules.media) {
      fields.push(d(`${p}/style`, 'enum', opts(['cutouts', 'paper'])));
      for (const m of s.media) {
        const q = `${p}/media/${m.id}`;
        fields.push(
          d(`${q}/url`, 'media'),
          d(`${q}/credit`, 'text'),
          d(`${q}/treatment`, 'text'),
          d(`${q}/crop`, 'text', lim('x,y,w,h in the picture, or empty')),
          d(`${q}/on`, 'text', lim('the spoken words it appears on')),
          d(`${q}/prompt`, 'text'),
        );
      }
    }
    const when = span ? ` (${sec(span.start_ms)}–${sec(span.end_ms)})` : '';
    elements.push({ id: `scene:${s.id}`, kind: 'scene', label: `Scene ${s.number}: ${s.name}${s.beat ? ` [${s.beat}]` : ''}${s.code_owned ? ' (built by code)' : ''}${when}`, fields });
  }
  elements.push({
    id: 'voice',
    kind: 'voice',
    label: 'Voice',
    fields: [d('voice/voice_id', 'text'), d('voice/speed', 'number', lim('0.5–2')), ...recipe.voice.pronounce.map((x) => pronounce(x.word, rules, knock))],
  });
  elements.push({
    id: 'captions',
    kind: 'captions',
    label: 'Burned-in captions (follow the voice)',
    fields: [d('captions/on', 'bool'), d('captions/look', 'enum', opts(rules.captionLooks)), ...recipe.captions.overrides.map((o) => override(o.id, rules, knock))],
  });
  elements.push({
    id: 'music',
    kind: 'music',
    label: 'Music',
    fields: [
      d('music/on', 'bool'),
      d('music/track', 'text'),
      d('music/mood', 'text'),
      d('music/level_db', 'number'),
      ...recipe.music.changes.flatMap((c) => [
        d(`music/changes/${c.id}/at_ms`, 'time', lim(c.anchor ? `on "${c.anchor.word}"` : undefined)),
        d(`music/changes/${c.id}/action`, 'enum', opts(MUSIC_ACTIONS)),
        d(`music/changes/${c.id}/style`, 'text'),
        d(`music/changes/${c.id}/level_db`, 'number'),
        d(`music/changes/${c.id}/dur_ms`, 'time'),
      ]),
    ],
  });
  elements.push({
    id: 'sfx',
    kind: 'sfx',
    label: 'Sound effects',
    fields: [
      d('sfx/on', 'bool'),
      ...recipe.sfx.events.flatMap((e) => [
        d(`sfx/events/${e.id}/at_ms`, 'time', lim(e.anchor ? `on "${e.anchor.word}"` : undefined)),
        d(`sfx/events/${e.id}/kind`, 'enum', opts(rules.sfxKinds)),
        d(`sfx/events/${e.id}/what`, 'text'),
        d(`sfx/events/${e.id}/dur_ms`, 'time'),
        d(`sfx/events/${e.id}/level_db`, 'number'),
      ]),
    ],
  });
  elements.push({ id: 'mix', kind: 'mix', label: 'Mix', fields: [d('mix/voice_db', 'number'), d('mix/music_db', 'number'), d('mix/sfx_db', 'number'), d('mix/loudness_lufs', 'number')] });
  if (recipe.syncs.length) {
    elements.push({ id: 'syncs', kind: 'syncs', label: 'Things pinned to words', fields: recipe.syncs.map((s) => d(`syncs/${s.id}/what`, 'text', lim(`on "${s.anchor.word}" in ${s.anchor.scene}`))) });
  }
  elements.push({ id: 'caption', kind: 'caption', label: 'Instagram caption', fields: [d('caption/text', 'text', lim(`≤ ${rules.captionMax} characters`)), d('caption/hashtags', 'text')] });
  if (rules.cover && recipe.cover) {
    elements.push({ id: 'cover', kind: 'cover', label: 'Cover', fields: [d('cover/at_ms', 'time', lim('a moment of the video')), d('cover/url', 'media')] });
  }
  return elements;
}

const pronounce = (word: string, rules: VideoRules, knock?: Knock) =>
  def(`voice/pronounce/${word}`, 'text', rules, knock, { limit: 'how the voice says it; captions keep the spelling', get: (r) => r.voice.pronounce.find((x) => x.word === word)?.say });
const override = (id: string, rules: VideoRules, knock?: Knock) =>
  def(`captions/overrides/${id}`, 'text', rules, knock, { limit: 'hand-set caption text for this line', get: (r) => r.captions.overrides.find((o) => o.id === id)?.text });

/** Paths not listed but settable: a new pronunciation or caption override, a scene's design brief; ids and derived values are locked. */
function dynamicField(r: VideoRecipe, path: string, rules: VideoRules, knock?: Knock): FieldDef<VideoRecipe> | null {
  if (READ_ONLY.test(path)) return def(path, 'text', rules, undefined, { locked: 'it is derived or an id', apply: () => 'read only' });
  const pron = /^voice\/pronounce\/(.+)$/.exec(path);
  if (pron) return pronounce(pron[1]!, rules, knock);
  const over = /^captions\/overrides\/(.+)$/.exec(path);
  if (over) return lineOf(r, over[1]!) ? override(over[1]!, rules, knock) : null;
  const brief = /^scenes\/([^/]+)\/design_brief$/.exec(path);
  if (brief && sceneOf(r, brief[1])) return def(path, 'text', rules, knock, { get: (x) => sceneOf(x, brief[1])?.design_brief ?? null });
  // A new picture piece on a frame that has none (a frame arrange add or split made): its first field adds it.
  const piece = /^scenes\/([^/]+)\/media\/([^/]+)\/(url|credit|prompt)$/.exec(path);
  if (piece && rules.media) {
    const s = sceneOf(r, piece[1]);
    if (!s || s.code_owned || s.media.length) return null;
    return def(path, piece[3] === 'url' ? 'media' : 'text', rules, knock, {
      get: () => null,
      apply: (x, v) => {
        const sc = sceneOf(x, piece[1]);
        if (!sc) return `no scene ${piece[1]}`;
        if (!sc.media.some((m) => m.id === piece[2])) sc.media.push(blankPiece(piece[2]!));
        return applyAt(x, path, v, rules);
      },
    });
  }
  // A first spoken line on a frame that has none (a frame arrange add made): setting its text adds it, unvoiced.
  const line = /^scenes\/([^/]+)\/lines\/([^/]+)\/text$/.exec(path);
  if (line) {
    const s = sceneOf(r, line[1]);
    if (!s || s.lines.length || lineOf(r, line[2]!)) return null;
    return def(path, 'text', rules, knock, {
      get: () => null,
      apply: (x, v) => {
        const sc = sceneOf(x, line[1]);
        if (!sc) return `no scene ${line[1]}`;
        if (!sc.lines.some((l) => l.id === line[2])) sc.lines.push({ id: line[2]!, text: '', on_screen: null, pause_ms: 0, speed: null, fact_ids: [], voiced: false });
        return applyAt(x, path, v, rules);
      },
    });
  }
  return null;
}

/** An empty picture piece (its url, credit and prompt are set right after). */
export const blankPiece = (id: string): Media => ({ id, asset: null, url: null, credit: null, license: null, treatment: '', crop: null, on: '', made: false, prompt: null });

/** The path a first spoken line takes on a frame with none: scenes/<frame>/lines/<new id>/text. */
export const newLinePath = (r: VideoRecipe, sceneId: string) => `scenes/${sceneId}/lines/${newId('L', [...r.scenes.map((s) => s.id), ...allLines(r).map((x) => x.line.id)])}/text`;

function resolveTarget(r: VideoRecipe, rules: VideoRules, t: Target): { element: string; path?: string } | null {
  const path = normPath(t.path ?? '');
  const el = t.element ?? '';
  const withPath = path ? { path } : {};
  const line = /^line:(.+)$/.exec(el);
  if (line) {
    const hit = lineOf(r, line[1]!);
    return hit ? { element: `scene:${hit.scene.id}`, path: path || `scenes/${hit.scene.id}/lines/${hit.line.id}` } : null;
  }
  if (el.startsWith('scene:') || /^scenes\//.test(path) || (!path && el && !PARTS.includes(el) && sceneOf(r, el))) {
    const s = sceneOf(r, el || path);
    return s ? { element: `scene:${s.id}`, ...withPath } : null;
  }
  const head = (el || path).split('/')[0] ?? '';
  if (PARTS.includes(head)) {
    if (head === 'cover' && !(rules.cover && r.cover)) return null;
    if (head === 'syncs' && !r.syncs.length) return null;
    return { element: head, ...withPath };
  }
  if (t.at_ms != null) {
    const s = sceneAt(r, t.at_ms);
    if (s) return { element: `scene:${s.id}` };
  }
  return null;
}

/** What a change implies beyond the field it set: new words need their voice; a voice-wide change re-voices scenes. */
function knockOnTouched(next: VideoRecipe, prev: VideoRecipe): Touched[] {
  const out: Touched[] = [];
  const was = new Map(allLines(prev).map((x) => [x.line.id, x.line.text]));
  if (allLines(next).some((x) => was.has(x.line.id) && was.get(x.line.id) !== x.line.text)) out.push({ element: 'voice', what: 'sound' });
  if (!same(prev.voice, next.voice)) for (const s of next.scenes) if (s.lines.some((l) => !l.voiced)) out.push({ element: `scene:${s.id}`, what: 'sound' });
  return out;
}

function lineTarget(r: VideoRecipe, t: Target | undefined) {
  const m = /lines\/([^/]+)/.exec(t?.path ?? '') ?? /^line:(.+)$/.exec(t?.element ?? '');
  return m ? lineOf(r, m[1]!) : null;
}

/** The lines a target names: one line, a scene's lines, or none. */
export function linesFor(r: VideoRecipe, t: Target | undefined) {
  const one = lineTarget(r, t);
  if (one) return [one.line];
  const scene = sceneOf(r, t?.element ?? t?.path);
  return scene ? scene.lines : [];
}

/** The words fields a writer may rewrite under a target (explainers/live.ts writableFields: the same paths). */
function writablePaths(r: VideoRecipe, t: Target | undefined): string[] {
  if (!t?.path && !t?.element) return [];
  const want = t?.path ?? (t?.element?.startsWith('scene:') ? `scenes/${t.element.slice(6)}/` : t?.element?.startsWith('line:') ? `/lines/${t.element.slice(5)}/` : (t?.element ?? ''));
  const out: string[] = [];
  for (const s of r.scenes) {
    const paths = [`scenes/${s.id}/name`, `scenes/${s.id}/on_screen`, `scenes/${s.id}/shows`, `scenes/${s.id}/shots`, ...s.lines.map((l) => `scenes/${s.id}/lines/${l.id}/text`)];
    for (const p of paths) if (!want || p.startsWith(want) || p.includes(want) || want.startsWith(p)) out.push(p);
  }
  return out;
}

function fieldValue(r: VideoRecipe, p: string): unknown {
  const m = /^scenes\/([^/]+)\/(?:lines\/([^/]+)\/text|(name|on_screen|shows|shots))$/.exec(p);
  const scene = m ? sceneOf(r, m[1]) : null;
  if (!scene) return null;
  if (m![2]) return scene.lines.find((l) => l.id === m![2])?.text ?? null;
  return (scene as unknown as Record<string, unknown>)[m![3]!] ?? null;
}

/** A scene render rebuilds through the type's scene builder (files.ts runSteps): stale, not custom code, not a bank mount. */
const rebuilds = (s: VideoRecipe['scenes'][number]) => s.stale && !s.custom_html && !(s.code_owned && !s.design_brief);

const cents = (usd: number) => Math.round(usd * 100) / 100;

/**
 * What a change from `prev` to `next` costs at render (M1): every scene it newly leaves to rebuild, at the per-scene
 * price the render meter charges, plus every line it newly leaves unvoiced (render records it, S1). Priced by what
 * the change makes stale, never by the path text, so every way of marking a scene (a field, a design brief, add,
 * split, duplicate, merge, a word pin) is counted.
 */
export function changeUsd(prev: VideoRecipe, next: VideoRecipe, est: Pick<VideoSpec['estimates'], 'sceneUsd' | 'voicePerLine'>): number {
  const was = new Set(prev.scenes.filter(rebuilds).map((s) => s.id));
  const scenes = next.scenes.filter((s) => rebuilds(s) && !was.has(s.id)).length;
  const unvoiced = new Set(allLines(prev).filter((x) => !x.line.voiced).map((x) => x.line.id));
  const lines = allLines(next).filter((x) => !x.line.voiced && !unvoiced.has(x.line.id)).length;
  return cents(scenes * (est.sceneUsd?.(prev) ?? 0) + lines * est.voicePerLine);
}

/**
 * The post as the voice leaves it besides its own recording (S2): the clock, the voiced flags and the event times
 * the sound effects' reel times (their scene's start plus their own offset) are what a recording re-derives; anything else that moved during it is someone else's edit.
 */
export function voiceProjection(r: VideoRecipe): unknown {
  const c = clone(r);
  c.clock = null;
  for (const s of c.scenes) for (const l of s.lines) delete (l as Partial<typeof l>).voiced;
  for (const e of c.sfx.events) delete (e as Partial<typeof e>).at_ms;
  return c;
}

/** The voice's second save refused because the post moved during the recording, after its words were saved. */
const STALE_AFTER_WORDS = 'the voice was recorded, but the post changed while it was being recorded, so the recording was not saved over it; render records the new words';

// ── The adapter ────────────────────────────────────────────────────────────

export function videoAdapter(spec: VideoSpec): TypeAdapter<VideoRecipe> {
  const { rules } = spec;
  const est = spec.estimates;
  const gone = () => failed(spec.folderGoneNote);
  /**
   * What a change costs at render, by what it leaves stale (M1); a change that refuses costs nothing. Within one
   * `cost` call (`plan`), each step is priced on the post as the earlier steps leave it, so a scene two steps both
   * mark (its `shows` and its `shots`) is one rebuild, not two.
   */
  const priced = (r: VideoRecipe, make: (c: VideoRecipe) => VideoRecipe | null, plan?: CostPlan): number => {
    const base = (plan?.recipe as VideoRecipe | undefined) ?? r;
    try {
      const next = make(clone(base));
      if (!next) return 0;
      if (plan) plan.recipe = next;
      return changeUsd(base, next, est);
    } catch {
      return 0;
    }
  };
  const knock: Knock = (path, value, r, plan) =>
    (est.setUsd?.(path, r) ?? 0) + priced(r, (c) => (applyAt(c, path, path === 'caption/hashtags' && Array.isArray(value) ? value.join(' ') : value, rules) ? null : c), plan);
  const elements = (r: VideoRecipe) => videoElements(r, rules, knock);

  /** What each change in this process stored, by the working copy it wrote (see write). */
  const afterWrite = new Map<string, VideoRecipe>();
  /** The post as the next save expects it: what this run's last save stored, or the working copy. */
  const expectedOf = (r: VideoRecipe) => afterWrite.get(canon(r)) ?? r;
  const adapter: TypeAdapter<VideoRecipe> = {
    vertical: rules.vertical,
    label: spec.label,
    stageTags: spec.stageTags,
    guide: spec.guide,

    load: (q, refs) => spec.store.read(q, refs),
    async write(ctx, next, prev) {
      const cur = await spec.store.read(ctx.q, ctx.refs);
      if (!cur) return `${spec.label}: the post could not be found`;
      // The files do not round-trip a recipe exactly (the clock, anchors and ids are re-derived on read), so after a
      // change in this run the post is compared with what that change stored, not with the working copy.
      const expected = expectedOf(prev);
      const stale = staleNote(cur.recipe, expected);
      if (stale) return stale;
      await spec.store.write(ctx.q, ctx.refs, next, prev);
      const stored = await spec.store.read(ctx.q, ctx.refs);
      if (afterWrite.size > 100) afterWrite.clear();
      if (stored) afterWrite.set(canon(next), stored.recipe);
      return null;
    },
    elements,
    field: (r, path) => dynamicField(r, path, rules, knock),
    resolveTarget: (r, t) => resolveTarget(r, rules, t),
    // Scene-level makers need the working folder; set needs it except for the caption and the cover (the path says);
    // write, arrange, time, voice and score check it per target or op.
    guard(_ctx, r, tool, args) {
      if (r.folder) return null;
      if (tool === 'find' || tool === 'generate' || tool === 'design') return spec.folderGoneNote;
      if (tool === 'set' && !OFF_FOLDER.test(normPath((args as { path?: unknown }).path))) return spec.folderGoneNote;
      return null;
    },
    afterChange: (_ctx, next, prev) => knockOnTouched(next, prev),

    async snapshot(q, refs) {
      const got = await spec.store.read(q, refs);
      if (!got) throw new Error(`${spec.label}: the post could not be found`);
      return spec.store.snapshot(q, refs, got);
    },
    restore: (q, refs, snap) => spec.store.restore(q, refs, snap),
    factCheck: (ctx, targets) => spec.checks.facts(ctx, recipeOf(ctx), targets),
    async typeChecks(ctx) {
      const r = recipeOf<VideoRecipe>(ctx);
      const a = commonChecks(r, rules);
      const b = await spec.checks.type(ctx, r);
      return { hard: [...a.hard, ...b.hard], soft: [...a.soft, ...b.soft] };
    },
    async render(ctx, touched) {
      const recipe = recipeOf<VideoRecipe>(ctx);
      const plan = planRender(recipe, touched);
      if (!recipe.folder && plan.steps.some((s) => s !== 'store')) throw new Error(spec.folderGoneNote);
      const out = await spec.pipeline.run(ctx, recipe, plan);
      ctx.meter.spend(out.spentUsd);
      // Built: nothing is stale any more; the toolbox reads back what the steps measured (the new clock, the new files).
      const done = clone(recipe);
      for (const s of done.scenes) s.stale = false;
      // The voice step recorded every line the plan named (both pipelines throw when it fails), so they are voiced now.
      if (plan.steps.includes('voice')) for (const s of done.scenes) for (const l of s.lines) if (plan.voiceLines.includes(l.id)) l.voiced = true;
      if (plan.steps.length > 1 || plan.scenes.length) await spec.store.write(ctx.q, ctx.refs, done, recipe);
      const fresh = await spec.store.read(ctx.q, ctx.refs);
      return { files: fresh?.files ?? out.files, images: out.images };
    },
    view: (ctx, target, atMs) => spec.pipeline.view(ctx, recipeOf(ctx), target, atMs),
    unschedule: (q, refs) => spec.unschedule(q, refs),

    async arrange(_ctx, r, a) {
      if (a.op === 'cover' && !rules.cover) return notFor(`${spec.label} have no cover choice: Instagram shows the first frame`);
      if (a.op !== 'cover' && !r.folder) return gone();
      return arrangeScenes(r, { op: a.op, target: a.target ?? {}, to: a.to, kind: a.kind }, rules);
    },
    async time(_ctx, r, a) {
      return r.folder ? timeOp(r, a, rules) : gone();
    },
    async score(ctx, r, a) {
      if (!r.folder) return gone();
      if (!a.pick && !a.query) return scoreLevels(r, a);
      if (a.op === 'music') {
        let made;
        try {
          made = await spec.makers.music(ctx, r, { pick: a.pick, query: a.query });
        } catch (e) {
          return failed(`no new music (${errText(e)}); the music stays`);
        }
        ctx.meter.spend(made.spentUsd);
        const changeId = /^music\/changes\/([^/]+)/.exec(a.target?.path ?? '')?.[1];
        if (changeId) {
          const ch = r.music.changes.find((c) => c.id === changeId);
          if (!ch) return notFound(`no music change ${changeId}`, made.spentUsd);
          ch.style = made.track;
        } else {
          r.music.track = made.track;
          r.music.mood = made.mood;
          r.music.on = true;
        }
        if (a.level_db != null) r.music.level_db = Number(a.level_db);
        return { next: r, summary: `music: ${made.track}${changeId ? ` from change ${changeId}` : ''}`, touched: [{ element: 'music', what: 'sound' }], spentUsd: made.spentUsd };
      }
      if (a.op === 'sfx') {
        const found = await spec.makers.sfx(ctx, r, { pick: a.pick, query: a.query }).catch(() => null);
        if (!found) return notFound(`no sound in the library for "${a.pick ?? a.query}"`);
        const id = /^sfx\/events\/([^/]+)/.exec(a.target?.path ?? '')?.[1];
        if (!id) return bad(`found "${found.what}"; place it with time {op:"place", what:"sfx:${found.kind}:${found.what}", at_ms}, or target an effect (sfx/events/<id>) to swap its sound`);
        const ev = r.sfx.events.find((e) => e.id === id);
        if (!ev) return notFound(`no sound effect ${id}`);
        Object.assign(ev, found, a.level_db != null ? { level_db: Number(a.level_db) } : {});
        return { next: r, summary: `sound effect ${id} → ${found.what}`, touched: [{ element: 'sfx', what: 'sound' }] };
      }
      return bad('score op mix takes level_db only');
    },

    // Two phases: the new words, pause, speed, voice or pronunciation are saved first (the voice reads them from
    // where the type keeps them), then only the target's lines and the lines a change left unvoiced are recorded.
    async voice(ctx, r, a) {
      if (!r.folder) return gone();
      const target = lineTarget(r, a.target);
      const at = (field: string) => `scenes/${target!.scene.id}/lines/${target!.line.id}/${field}`;
      const patch: Patch = [];
      // A frame with no line yet (arrange add) takes a first line: its words, then voice records it.
      const empty = !target && a.text != null ? sceneOf(r, a.target?.element ?? a.target?.path) : null;
      if (a.text != null) {
        if (empty && !empty.lines.length) patch.push({ path: newLinePath(r, empty.id), value: a.text });
        else if (!target) return bad('new words need one line as the target (target.path scenes/<scene>/lines/<line>), or a frame with no line yet');
        else patch.push({ path: at('text'), value: a.text });
      }
      if (a.pause_ms != null) {
        if (!target) return bad('a pause needs one line as the target');
        patch.push({ path: at('pause_ms'), value: a.pause_ms });
      }
      if (a.speed != null) patch.push({ path: target ? at('speed') : 'voice/speed', value: a.speed });
      if (a.voice != null) patch.push({ path: 'voice/voice_id', value: a.voice });
      if (a.say_as != null) {
        const word = /^voice\/pronounce\/(.+)$/.exec(a.target?.path ?? '')?.[1];
        if (!word) return bad('say_as needs the word as the target (target.path voice/pronounce/<word>)');
        patch.push({ path: `voice/pronounce/${word}`, value: a.say_as });
      }
      const said: string[] = [];
      const touched: Touched[] = [];
      /** The post before the first phase saved, when it saved: put back if the recording fails (M3). */
      let before: VideoRecipe | null = null;
      if (patch.length) {
        const applied = await applyPatch(adapter, ctx, r, patch, 'voice');
        // A failed patch here only means every value was already there: nothing to save first.
        if (isResult(applied) && !(applied.ok === false && applied.error === 'failed')) return applied;
        if (!isResult(applied)) {
          const was = recipeOf<VideoRecipe>(ctx);
          const first = await commit(adapter, ctx, changeOf(r, applied));
          if (!first.ok) return first;
          before = was;
          touched.push(...first.touched);
          said.push(first.summary);
        }
      }
      /**
       * The first phase saved, but the second can't finish: the saved words are a change (touched, so render, the
       * checks and undo apply), with the reason said. Never "nothing was changed" over words that were saved.
       */
      const keptFirst = (why: string, spentUsd = 0) => ok(`${said.join('; ')}; ${why}`, dedupe(touched), { spentUsd, factsChanged: a.text != null });
      const cur = clone(recipeOf<VideoRecipe>(ctx));
      const scope = new Set([...linesFor(cur, a.target).map((l) => l.id), ...allLines(cur).filter((x) => !x.line.voiced).map((x) => x.line.id)]);
      if (!scope.size) return before ? keptFirst('no line needed a new recording') : bad('voice needs a scene or line target, or a change to the voice');
      for (const id of scope) lineOf(cur, id)!.line.voiced = false;
      // What the post is, as the second save will expect it, before the recording runs (S2).
      const expected = expectedOf(recipeOf<VideoRecipe>(ctx));
      let made;
      try {
        made = await spec.makers.voice(ctx, cur, [...scope]);
      } catch (e) {
        const why = `the voice could not be recorded (${errText(e)})`;
        if (!before) return failed(`${why}, so nothing was changed`);
        // Put the first phase's words back (the store refuses if anything moved since, the maker's files included).
        const back = await commit(adapter, ctx, { next: before, summary: 'put back', touched: [] });
        if (back.ok) return failed(`${why}, so the new words were put back and nothing was changed`);
        return keptFirst(`${why}, and the new words could not be put back (${back.note}): they are saved, not voiced yet, and render records them`);
      }
      ctx.meter.spend(made.spentUsd);
      // Right before the second save: the post may differ from what it was only by the recording's own output (the
      // voiced flags, the clock, the effects' reel times). Anything else is someone else's edit, never overwritten.
      const stored = await spec.store.read(ctx.q, ctx.refs);
      if (!stored || !sameStored(voiceProjection(stored.recipe), voiceProjection(expected))) {
        return before ? keptFirst(STALE_AFTER_WORDS, made.spentUsd) : failed(STALE_NOTE, made.spentUsd);
      }
      afterWrite.set(canon(recipeOf<VideoRecipe>(ctx)), stored.recipe);
      for (const id of scope) lineOf(cur, id)!.line.voiced = true;
      const scenes = new Set([...scope].map((id) => lineOf(cur, id)!.scene.id));
      if (rules.rebuildOnSpoken) for (const s of scenes) sceneOf(cur, s)!.stale = true;
      const t: Touched[] = [{ element: 'voice', what: 'sound' }, ...[...scenes].map((s) => ({ element: `scene:${s}`, what: 'sound' as const }))];
      const summary = [...said, `re-recorded ${[...scope].join(', ')}`, ...made.notes].join('; ');
      const second = await commit(adapter, ctx, { next: cur, summary, touched: [...touched, ...t], factsChanged: a.text != null, spentUsd: made.spentUsd });
      return !second.ok && before ? keptFirst(second.note === STALE_NOTE ? STALE_AFTER_WORDS : `the voice was recorded but not saved (${second.note})`, made.spentUsd) : second;
    },

    pools: {
      ...Object.fromEntries(POOLS.map((pool) => [pool, (ctx: KitCtx, query: string | undefined, limit: number) => spec.makers.browse(ctx, recipeOf(ctx), pool, query, limit)])),
      // A video post's swap is a new render for the same slot, matched by the type's own pool lookup (title or link,
      // never this post's own topic): the remake picks, not the shared word match.
      pickItem: async () => ({}),
    },

    engines: {
      async writer(ctx, i, m) {
        if (!i.recipe.folder && !OFF_FOLDER.test(i.target.path ?? i.target.element ?? '')) return gone();
        const made = await spec.makers.write(ctx, i.recipe, i.target, i.brief);
        m.spend(made.spentUsd);
        // New words on a recorded line need the voice again: say so.
        const unvoiced = made.patch.flatMap((p) => {
          const id = /^scenes\/[^/]+\/lines\/([^/]+)\/text$/.exec(normPath(p.path))?.[1];
          const line = id ? lineOf(i.recipe, id)?.line : undefined;
          return line?.voiced && line.text !== p.value ? [line.id] : [];
        });
        return { patch: made.patch, ...(unvoiced.length ? { note: `Then run voice on ${unvoiced.join(', ')} next.` } : {}) };
      },
      async remake(ctx, i, m) {
        let made;
        try {
          made = await spec.makers.swap(ctx, i.recipe, { topic: i.topic, url: i.url });
        } catch (e) {
          if (m.stopped()) throw e;
          return failed(`no new idea (${errText(e)}); this post stays as it is`);
        }
        m.spend(made.spentUsd);
        return { newPost: { summary: made.summary, data: made.data, touched: [{ element: 'post', what: 'structure' }] } };
      },
      async designer(ctx, i, m) {
        const scene = sceneOf(i.recipe, i.target.element ?? i.target.path);
        if (!scene) return notFound('design needs a scene (target.element)');
        const made = await spec.makers.design(ctx, i.recipe, scene.id, i.brief);
        m.spend(made.spentUsd);
        if (made.refused) return failed(made.refused, m.spent);
        // Code goes in as it is mounted: nothing that reaches outside the reel's folder.
        const problems = made.html ? htmlProblems(made.html, { html: scene.custom_html ?? '', placeholders: [], language: 'scene-module' }) : [];
        if (problems.length) return failed(`the designed scene was refused: ${problems.join('; ')}. Nothing was changed`, m.spent);
        // Either the scene's own code (a custom piece), or a brief the type's scene builder follows at render.
        return {
          patch: [made.html ? { path: `scenes/${scene.id}/custom_html`, value: made.html } : { path: `scenes/${scene.id}/design_brief`, value: made.brief ?? i.brief }],
          ...(scene.code_owned ? { setAside: [{ rule: 'the code-built scenes come from their bank', where: `scene:${scene.id}` }] } : {}),
        };
      },
      ...(rules.media && spec.makers.find
        ? {
            async photo(ctx, i, m) {
              const made = await spec.makers.find!(ctx, i.recipe, i.target, { query: i.query, url: i.url, attachment: i.attachment });
              m.spend(made.spentUsd);
              return { patch: made.patch };
            },
          }
        : {}),
      ...(rules.media && spec.makers.generate
        ? {
            async media(ctx, i, m) {
              const made = await spec.makers.generate!(ctx, i.recipe, i.target, i.kind, i.brief);
              m.spend(made.spentUsd);
              return { patch: made.patch };
            },
          }
        : {}),
    },

    // Every paid step is priced at what it can really cost (M1, M2): a change by the scenes it leaves to rebuild and
    // the lines it leaves to record (`changeUsd` on a copy), never by its path text. `set` is priced per field
    // (knockOnUsd, the same `knock`).
    estimates: {
      set: (a, post, plan) => knock(normPath(a.path), a.value, post.recipe as VideoRecipe, plan),
      arrange: (a, post, plan) => {
        if (a.op === 'cover') return 0;
        return priced(post.recipe as VideoRecipe, (c) => {
          const out = arrangeScenes(c, { op: a.op, target: a.target ?? {}, to: a.to, kind: a.kind }, rules);
          return isResult(out) ? null : out.next;
        }, plan);
      },
      time: (a, post, plan) =>
        priced(post.recipe as VideoRecipe, (c) => {
          const out = timeOp(c, a, rules);
          return isResult(out) ? null : out.next;
        }, plan),
      // The writer can rewrite every words field under its target (scene names, on-screen words, what a scene shows,
      // its shots, the spoken lines), so it is priced as if it does: the scenes that leaves to rebuild and the lines to
      // record (a rewrite of scene 3 is a scene rebuild, not a $0.08 call).
      write: (a, post, plan) =>
        est.write +
        priced(post.recipe as VideoRecipe, (c) => {
          const paths = writablePaths(c, a.target);
          for (const p of paths) applyAt(c, p, `${String(fieldValue(c, p) ?? '')} (rewritten)`, rules);
          return paths.length ? c : null;
        }, plan),
      voice: (a, post, plan) => {
        const r = post.recipe as VideoRecipe;
        const base = (plan?.recipe as VideoRecipe | undefined) ?? r;
        const voiceWide = a.voice != null || (a.speed != null && !lineTarget(base, a.target));
        // The target's lines plus every line a change left unvoiced: voice records them all (N3).
        const scope = new Set([...linesFor(base, a.target).map((l) => l.id), ...allLines(base).filter((x) => !x.line.voiced).map((x) => x.line.id)]);
        if (voiceWide) for (const x of allLines(base)) scope.add(x.line.id);
        // A line an earlier step of this cost call already left to record (a changed text, a new voice) was priced there.
        const voicedBefore = new Set(allLines(r).filter((x) => x.line.voiced).map((x) => x.line.id));
        const pricedEarlier = plan?.recipe ? allLines(base).filter((x) => !x.line.voiced && voicedBefore.has(x.line.id)).map((x) => x.line.id) : [];
        for (const id of pricedEarlier) scope.delete(id);
        return (scope.size || (pricedEarlier.length ? 0 : 1)) * est.voicePerLine;
      },
      score: (a) => (a.op === 'music' && (a.pick || a.query) ? est.music : 0),
      // The designer's own price. Both types' designers write the scene's code (custom_html), which render mounts as
      // it is: no scene rebuild follows (priced anyway, by what the change leaves to rebuild).
      design: (a, post, plan) => {
        const r = post.recipe as VideoRecipe;
        const scene = sceneOf(r, a.target?.element ?? a.target?.path);
        if (!scene) throw new Error('design needs a scene (target.element)');
        return est.design(scene.id, r) + priced(r, (c) => (applyAt(c, `scenes/${scene.id}/custom_html`, 'designed code', rules) ? null : c), plan);
      },
      find: () => est.find,
      generate: (a) => est.generate[a.kind] ?? est.generate.image,
      swap_item: (_a, post) => est.swap(post.recipe as VideoRecipe),
    },
    // A scene's design is its own (no template's fixed design to set aside); a code-built scene's bank is (designer).
    rules: { browseLimit: 12, browseMax: 50, itemUnit: 'idea', designAside: false },
    // A drawn type has no pictures to find: no `find` (and, with no media maker, no `generate`); it says why.
    without: rules.media && spec.makers.find ? [] : ['find'],
    ...(rules.media ? {} : { notFor: { find: drawnNote(spec.label), generate: drawnNote(spec.label) } }),
  };

  return adapter;
}

/** A video kit: the shared toolbox over the video adapter, with edit_html on its scene modules when the type gives them. */
export function createVideoKit(spec: VideoSpec): RevisionKit {
  const adapter = videoAdapter(spec);
  const kit = createKit(adapter);
  if (!spec.html) return kit;
  const { designer, designSystem, designUsd, ...where } = spec.html;
  return withHtml(kit, sceneModuleStore({ ...where, adapter, rules: spec.rules, folderGoneNote: spec.folderGoneNote }), designer, designSystem, designUsd);
}

/** A drawn type's own reason for `find` and `generate`. */
export const drawnNote = (label: string) => `${label} are drawn: there are no photos or clips to find or make; use design for a scene's picture`;

/** The tools a video kit has, declared before it is built (lazyKit; tests/revisions-coverage.test.ts checks the built kit). */
export function videoShape(label: string, rules: Pick<VideoRules, 'media'>): LazyShape {
  // edit_html edits a scene's module (html-store.ts).
  const tools = [...KIT_TOOLS];
  if (rules.media) return { tools };
  return { tools: tools.filter((t) => t !== 'find' && t !== 'generate'), notFor: { find: drawnNote(label), generate: drawnNote(label) } };
}
