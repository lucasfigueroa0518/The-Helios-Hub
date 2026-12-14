/**
 * The shared core of the two video kits (Explainers, AI Drama): one recipe shape for a narrated reel, how a value
 * goes into one of its fields (`applyAt`, behind the toolbox's `set` checks), the structural tools (`arrange`,
 * `time`, the level part of `score`) as pure functions on that recipe, and the knock-on plan `render` follows (G3).
 *
 * Nothing here calls a model, a vendor or the disk. Each kit supplies its storage (where the recipe lives: the
 * working folder, artifact rows), its makers (writer, voice, music, designer, finder, generator, idea swap) and
 * its pipeline (the type's own downstream steps), all injected so tests stub them.
 *
 * Paths: `scenes/<scene id>/lines/<line id>/text`, `scenes/<scene id>/transition`, `music/changes/<id>/at_ms`,
 * `sfx/events/<id>/kind`, `voice/pronounce/<word>`, `caption/text`, `cover/at_ms`, … Array members are addressed
 * by their id (scenes, lines, media, changes, events, syncs) or, for the pronounce map, by the word.
 */
import type { CheckResult, SetAside, Target, Touched, ToolResult } from '@/lib/revisions/kit';
import type { Vertical } from '@/lib/revisions/types';
import { bad, clone, failed, notFor, notFound, type Change as ToolboxChange } from '@/lib/revisions/toolbox';

// ── The recipe ─────────────────────────────────────────────────────────────

/** A moment pinned to a spoken word, so a re-pace keeps it on that word (word anchors). */
export type Anchor = { scene: string; word_index: number; word: string };

export type Line = {
  id: string;
  /** What the voice says (and the burned-in captions show, unless overridden). */
  text: string;
  /** Short words on screen with this line (names, dates, numbers), or null. */
  on_screen: string | null;
  /** Silence after the line, in ms. */
  pause_ms: number;
  /** A per-line voice speed (1 = as recorded), or null for the post's speed. */
  speed: number | null;
  fact_ids: string[];
  /** False when the words changed after the voice was recorded: `voice` must record it before the reel is right. */
  voiced: boolean;
};

/** One picture in a scene (AI Drama pieces: a photo, a cutout, a made drawing…). */
export type Media = {
  id: string;
  asset: string | null;
  url: string | null;
  credit: string | null;
  license: string | null;
  treatment: string;
  /** "x,y,w,h" in the picture's own pixels, or null for the whole picture. */
  crop: string | null;
  /** Spoken words it appears on ('' = the scene's start). */
  on: string;
  /** Made by a generator (AI-made / drawn), not found. */
  made: boolean;
  /** What a made picture should show (its generation brief). */
  prompt: string | null;
};

export type Scene = {
  id: string;
  number: number;
  name: string;
  /** The beat this scene plays in the story (Explainers: opener, definition, hand-off…, close; AI Drama: the rung). */
  beat: string;
  /** Built by code from a bank (Explainers' opener, hand-off and close; AI Drama's close). */
  code_owned: boolean;
  lines: Line[];
  /** On-screen words of the scene beyond the per-line labels (titles, labels, speech bubbles), one per line of text. */
  on_screen: string;
  /** What the scene shows, in plain words (the plan the builder or compiler follows). */
  shows: string;
  /** The picture beats in spoken order, in plain words. */
  shots: string;
  duration_ms: number | null;
  /** Silence held after the scene, in ms. */
  hold_ms: number;
  transition: string;
  camera: string;
  /** Explainers: world | mechanism. AI Drama: the ground (paper, board, …). */
  look: string;
  /** How things enter, move and leave; character moods and beats. */
  motion: string;
  /** AI Drama: cutouts | paper. Explainers: ''. */
  style: string;
  media: Media[];
  /** A custom scene from `design` (HTML/JS following the design system), or null for the template's. */
  custom_html: string | null;
  /** Set by edit_html: `custom_html` is the scene's own module, the master copy (no template or builder redraws it). Clearing custom_html clears it. */
  hand_edited?: boolean;
  /** A `design` brief the type's own scene builder follows at render (D5, D6), or absent. */
  design_brief?: string | null;
  /** True when the scene must be built again before the reel is right (`render` does it). */
  stale: boolean;
};

export const MUSIC_ACTIONS = ['start', 'change', 'drop', 'swell', 'cut', 'resume', 'end'] as const;
export type MusicAction = (typeof MUSIC_ACTIONS)[number];
export type MusicChange = { id: string; at_ms: number; action: MusicAction; style: string | null; level_db: number | null; dur_ms: number | null; anchor: Anchor | null };
export type SfxEvent = { id: string; at_ms: number; kind: string; what: string; dur_ms: number | null; level_db: number; anchor: Anchor | null };
export type Sync = { id: string; /** The path or id of the thing that lands on the word. */ what: string; anchor: Anchor };

export type ClockWord = { scene: string; line: string | null; index: number; text: string; start_ms: number; end_ms: number };
/** Where everything sits in time, from the voice and the scene durations. Derived: read only. */
export type Clock = { scenes: { id: string; start_ms: number; end_ms: number }[]; words: ClockWord[]; total_ms: number };

export type VideoRecipe = {
  version: 1;
  job_id: string;
  /** The job's working folder is on the machine (scene-level tools need it). */
  folder: boolean;
  scenes: Scene[];
  voice: { voice_id: string | null; speed: number; pronounce: { word: string; say: string }[] };
  /** Burned-in captions (derived from the voice; overrides keep a hand-set text per line). */
  captions: { on: boolean; look: string; overrides: { id: string; text: string }[] };
  music: { on: boolean; track: string | null; mood: string | null; level_db: number; changes: MusicChange[] };
  sfx: { on: boolean; events: SfxEvent[] };
  mix: { voice_db: number; music_db: number; sfx_db: number; loudness_lufs: number };
  /** The Instagram caption. */
  caption: { text: string; hashtags: string[]; locked: boolean };
  /** G7: the cover frame or picture (AI Drama). Null on types without a cover choice. */
  cover: { at_ms: number | null; url: string | null } | null;
  syncs: Sync[];
  clock: Clock | null;
  /** The idea behind the post: its topic and source, for facts and swaps. */
  item: { id: string | null; topic: string; source: string | null };
};

// ── Per-type rules the core needs ──────────────────────────────────────────

export type VideoRules = {
  vertical: Vertical;
  transitions: readonly string[];
  /** House rule: transitions that pass the type's lint (Explainers: cut only). Others are set aside (D16). */
  houseTransitions: readonly string[];
  cameras: readonly string[];
  looks: readonly string[];
  captionLooks: readonly string[];
  sfxKinds: readonly string[];
  /** House rule: the fixed beats in order (Explainers' eight). Empty when the story sets its own shape. */
  fixedBeats: readonly string[];
  /** Lines of a scene carry their own on-screen label (AI Drama). */
  lineLabels: boolean;
  /** The type has a cover choice (G7). */
  cover: boolean;
  /** The type uses found or made pictures (AI Drama). */
  media: boolean;
  /** A spoken-word change also rebuilds the scene (AI Drama compiles labels on words). */
  rebuildOnSpoken: boolean;
  captionMax: number;
  hashtagsHouse: { min: number; max: number };
  /** Length the type aims at, in ms (house rule). */
  lengthHouse: { min: number; max: number };
};

// ── Small helpers ──────────────────────────────────────────────────────────

const r0 = (n: number) => Math.round(n);
export const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** A short id unique within a recipe (`prefix` + n). */
export function newId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n += 1) {
    const id = `${prefix}${n}`;
    if (!used.has(id)) return id;
  }
}

export function sceneOf(recipe: VideoRecipe, id: string | undefined): Scene | null {
  if (!id) return null;
  const key = id.replace(/^scene:/, '').replace(/^scenes\//, '').split('/')[0]!;
  return recipe.scenes.find((s) => s.id === key) ?? recipe.scenes.find((s) => String(s.number) === key) ?? null;
}
export function lineOf(recipe: VideoRecipe, lineId: string): { scene: Scene; line: Line } | null {
  for (const scene of recipe.scenes) {
    const line = scene.lines.find((l) => l.id === lineId);
    if (line) return { scene, line };
  }
  return null;
}
export const allLines = (recipe: VideoRecipe) => recipe.scenes.flatMap((s) => s.lines.map((line) => ({ scene: s, line })));

/** dB → linear gain. */
export const gainOf = (db: number) => Math.pow(10, db / 20);
/** Linear gain → dB (one decimal). */
export const dbOf = (gain: number) => (gain > 0 ? Math.round(200 * Math.log10(gain)) / 10 : -60);

/** Hashtags from a string ("#a #b, c") or a list; '#' added, duplicates dropped. */
export function parseHashtags(value: unknown): string[] | null {
  const raw = Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(/[\s,]+/) : null;
  if (!raw) return null;
  const out: string[] = [];
  for (const t of raw) {
    const tag = t.trim().replace(/^#+/, '');
    if (!tag) continue;
    if (!/^[\p{L}\p{N}_]+$/u.test(tag)) return null;
    if (!out.some((x) => x.toLowerCase() === `#${tag}`.toLowerCase())) out.push(`#${tag}`);
  }
  return out;
}

// ── The clock: ms ↔ words ──────────────────────────────────────────────────

/** The word spoken at (or nearest before) `ms`, as an anchor; null without a clock. */
export function anchorAt(recipe: VideoRecipe, ms: number): Anchor | null {
  const words = recipe.clock?.words ?? [];
  if (!words.length) return null;
  let best = words[0]!;
  for (const w of words) {
    if (w.start_ms <= ms) best = w;
    else break;
  }
  return { scene: best.scene, word_index: best.index, word: best.text };
}

/** The time of an anchor on the current clock, or null when the word is gone. */
export function timeOfAnchor(recipe: VideoRecipe, a: Anchor): number | null {
  const w = recipe.clock?.words.find((x) => x.scene === a.scene && x.index === a.word_index);
  return w ? w.start_ms : null;
}

/** The scene playing at `ms`. */
export function sceneAt(recipe: VideoRecipe, ms: number): Scene | null {
  const span = recipe.clock?.scenes.find((s) => ms >= s.start_ms && ms < s.end_ms) ?? recipe.clock?.scenes.at(-1);
  return span ? sceneOf(recipe, span.id) : null;
}

/** The line whose last word ends nearest `ms` (for a hold placed at a moment). */
export function lineEndingNear(recipe: VideoRecipe, ms: number): { scene: Scene; line: Line } | null {
  const words = recipe.clock?.words.filter((w) => w.line) ?? [];
  const ends = new Map<string, number>();
  for (const w of words) ends.set(w.line!, Math.max(ends.get(w.line!) ?? 0, w.end_ms));
  let best: string | null = null;
  let gap = Infinity;
  for (const [id, end] of ends) {
    if (Math.abs(end - ms) < gap) {
      gap = Math.abs(end - ms);
      best = id;
    }
  }
  return best ? lineOf(recipe, best) : null;
}

/** Spoken spans [start, end] in ms (for refusing a cut through words). */
export function speechSpans(recipe: VideoRecipe): [number, number][] {
  const out: [number, number][] = [];
  for (const w of recipe.clock?.words ?? []) out.push([w.start_ms, w.end_ms]);
  return out;
}

// ── Path resolution ────────────────────────────────────────────────────────

type Slot = { parent: Record<string, unknown> | unknown[]; key: string | number };
const KEYED = ['id', 'word'] as const;

/** The slot a path names (parent + key), or null. Array members by `id` (or `word`), never by position. */
export function resolve(recipe: unknown, path: string): Slot | null {
  const segs = path.split('/').filter(Boolean);
  let cur: unknown = recipe;
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i]!;
    const last = i === segs.length - 1;
    if (Array.isArray(cur)) {
      const idx = cur.findIndex((m) => m && typeof m === 'object' && KEYED.some((k) => (m as Record<string, unknown>)[k] === seg));
      if (idx < 0) return null;
      if (last) return { parent: cur, key: idx };
      cur = cur[idx];
    } else if (cur && typeof cur === 'object') {
      const o = cur as Record<string, unknown>;
      if (!(seg in o)) return null;
      if (last) return { parent: o, key: seg };
      cur = o[seg];
    } else return null;
  }
  return null;
}

export function getAt(recipe: unknown, path: string): unknown {
  const s = resolve(recipe, path);
  if (!s) return undefined;
  return (s.parent as Record<string | number, unknown>)[s.key];
}

// ── set ────────────────────────────────────────────────────────────────────

// ── Field values (what `set` and every engine patch put in, after the toolbox's checks) ─────────────────

export type Change = ToolboxChange<VideoRecipe>;
/** A structural change, or a refusal (a toolbox result). */
export type ChangeOrError = Change | ToolResult;

/** Paths that are derived or ids: never set. */
export const READ_ONLY = /^(clock|version|job_id|folder|item)(\/|$)|\/(id|number|code_owned|voiced|fact_ids|stale|made|asset|license|hand_edited)$/;

/** Paths whose value may be cleared to null (the post's default, no picture, no custom scene…). */
export const NULLABLE = /(speed|duration_ms|dur_ms|level_db|at_ms|style|custom_html|crop|prompt|credit|on_screen)$/;
/** Text paths an empty value clears to null rather than ''. */
const NULL_TEXT = /(custom_html|crop|prompt|credit|on_screen|style|track|mood|voice_id)$/;

/** Which element a path's change touches, and how (render reads this). */
export function touchedOf(path: string): Touched[] {
  const segs = path.split('/');
  const head = segs[0];
  if (head === 'scenes') {
    const el = `scene:${segs[1]}`;
    if (segs[2] === 'lines') {
      const field = segs[4];
      if (field === 'text') return [{ element: el, what: 'words' }, { element: 'voice', what: 'sound' }];
      if (field === 'on_screen') return [{ element: el, what: 'words' }];
      return [{ element: el, what: 'timing' }];
    }
    const field = segs[2];
    if (field === 'duration_ms' || field === 'hold_ms') return [{ element: el, what: 'timing' }];
    if (field === 'transition') return [{ element: el, what: 'timing' }];
    if (field === 'media') return [{ element: el, what: 'media' }];
    if (field === 'on_screen' || field === 'name') return [{ element: el, what: 'words' }];
    return [{ element: el, what: 'look' }];
  }
  if (head === 'voice') return [{ element: 'voice', what: 'sound' }];
  if (head === 'captions') return [{ element: 'captions', what: segs[1] === 'look' ? 'look' : 'words' }];
  if (head === 'music') return [{ element: 'music', what: segs[1] === 'changes' && segs[3] === 'at_ms' ? 'timing' : 'sound' }];
  if (head === 'sfx') return [{ element: 'sfx', what: segs[3] === 'at_ms' ? 'timing' : 'sound' }];
  if (head === 'mix') return [{ element: 'mix', what: 'sound' }];
  if (head === 'syncs') return [{ element: 'syncs', what: 'timing' }];
  if (head === 'cover') return [{ element: 'cover', what: 'look' }];
  return [{ element: head ?? 'post', what: 'words' }];
}

/** Paths whose change can alter a fact (spoken words, on-screen words, the caption). */
export const factPath = (path: string) => /\/lines\/[^/]+\/(text|on_screen)$|^scenes\/[^/]+\/on_screen$|^caption\/text$|^captions\/overrides\//.test(path);

/**
 * Puts a value (already checked by kind and options) into one field of `next`, with the reel's own rules and the
 * flags a change implies: new words or speed wait for `voice`; a voice-wide change re-voices every line that says
 * it; a visual change (and, on types that compile labels on words, new words) rebuilds the scene; the caption's
 * words lock it. Mutates `next`; a plain note when the value is refused.
 */
export function applyAt(next: VideoRecipe, path: string, value: unknown, rules: VideoRules): string | null {
  let v = value === '' && NULL_TEXT.test(path) ? null : value;

  const pron = /^voice\/pronounce\/(.+)$/.exec(path);
  if (pron) {
    const say = String(v ?? '').trim();
    if (!say) return 'a pronunciation needs how to say it';
    const hit = next.voice.pronounce.find((x) => x.word === pron[1]);
    if (hit) hit.say = say;
    else next.voice.pronounce.push({ word: pron[1]!, say });
    markVoice(next, pron[1]!);
    return null;
  }
  const over = /^captions\/overrides\/(.+)$/.exec(path);
  if (over) {
    if (!lineOf(next, over[1]!)) return `no line ${over[1]}`;
    const hit = next.captions.overrides.find((o) => o.id === over[1]);
    if (hit) hit.text = String(v ?? '');
    else next.captions.overrides.push({ id: over[1]!, text: String(v ?? '') });
    return null;
  }
  if (path === 'caption/hashtags') {
    const tags = parseHashtags(v ?? '');
    if (!tags) return 'hashtags are words with letters, digits or _';
    next.caption.hashtags = tags;
    next.caption.locked = true;
    return null;
  }
  if (path === 'caption/text') {
    const text = String(v ?? '');
    if (text.length > rules.captionMax) return `the caption is ${text.length} characters; Instagram takes ${rules.captionMax}`;
    next.caption.text = text;
    next.caption.locked = true;
    return null;
  }
  if (/speed$/.test(path) && typeof v === 'number' && (v < 0.5 || v > 2)) return 'speed is between 0.5 and 2';
  if (/\/crop$/.test(path) && v != null) {
    const crop = String(v).replace(/\s/g, '');
    if (!/^\d+,\d+,\d+,\d+$/.test(crop)) return 'crop is x,y,w,h in pixels';
    v = crop;
  }
  const brief = /^scenes\/([^/]+)\/design_brief$/.exec(path);
  if (brief) {
    const s = sceneOf(next, brief[1]);
    if (!s) return `no scene ${brief[1]}`;
    s.design_brief = v == null ? null : String(v);
    s.stale = true;
    return null;
  }
  const slot = resolve(next, path);
  if (!slot) return `${path} is not a field of this reel`;
  (slot.parent as Record<string | number, unknown>)[slot.key] = v;

  // Implied flags.
  const m = /^scenes\/([^/]+)\/lines\/([^/]+)\/(text|speed)$/.exec(path);
  if (m) {
    const hit = lineOf(next, m[2]!);
    if (hit) hit.line.voiced = false;
    if (rules.rebuildOnSpoken && m[3] === 'text') sceneOf(next, m[1])!.stale = true;
  }
  if (/^voice\/(voice_id|speed)$/.test(path)) markVoice(next, null);
  const visual = /^scenes\/([^/]+)\/(on_screen|shows|shots|look|camera|motion|style|custom_html|name|media\/)/.exec(path) ?? /^scenes\/([^/]+)\/lines\/[^/]+\/on_screen$/.exec(path);
  if (visual) sceneOf(next, visual[1])!.stale = true;
  // Clearing a scene's own code gives it back to its template: it is no longer hand-edited.
  const custom = /^scenes\/([^/]+)\/custom_html$/.exec(path);
  if (custom && v == null) delete sceneOf(next, custom[1])!.hand_edited;
  return null;
}

/** A voice-wide change (voice, speed, a pronunciation): every line that says it is re-voiced. */
function markVoice(next: VideoRecipe, word: string | null) {
  const re = word ? new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i') : null;
  for (const s of next.scenes) for (const l of s.lines) if (!re || re.test(l.text)) l.voiced = false;
}

/** House rules a value bends (D16): set aside, never refused. */
export function houseAside(recipe: VideoRecipe, path: string, rules: VideoRules): SetAside[] {
  const out: SetAside[] = [];
  if (/\/transition$/.test(path) && !rules.houseTransitions.includes(String(getAt(recipe, path)))) {
    out.push({ rule: `${rules.vertical === 'explainers' ? 'Explainers' : 'This type'} only uses ${rules.houseTransitions.join(', ')} transitions`, where: path });
  }
  const n = recipe.caption.hashtags.length;
  if (path === 'caption/hashtags' && (n < rules.hashtagsHouse.min || n > rules.hashtagsHouse.max)) out.push({ rule: `${rules.hashtagsHouse.min}–${rules.hashtagsHouse.max} hashtags`, where: 'caption' });
  return out;
}

// ── arrange ────────────────────────────────────────────────────────────────

const renumber = (r: VideoRecipe) => r.scenes.forEach((s, i) => (s.number = i + 1));
const takenIds = (r: VideoRecipe) => [...r.scenes.map((s) => s.id), ...allLines(r).map((x) => x.line.id)];

export function blankScene(r: VideoRecipe, kind: string | undefined): Scene {
  const id = newId('new-', takenIds(r));
  return {
    id,
    number: 0,
    name: kind?.trim() || 'New scene',
    beat: kind?.trim() || 'added',
    code_owned: false,
    lines: [],
    on_screen: '',
    shows: '',
    shots: '',
    duration_ms: null,
    hold_ms: 0,
    transition: 'cut',
    camera: 'hold',
    look: '',
    motion: '',
    style: '',
    media: [],
    custom_html: null,
    stale: true,
  };
}

/** `arrange`: which scenes exist and their order (add, remove, move, split, merge, duplicate), and the cover. */
export function arrangeScenes(recipe: VideoRecipe, args: { op: string; target: Target; to?: number; kind?: string }, rules: VideoRules): ChangeOrError {
  const next = clone(recipe);
  const setAside: SetAside[] = [];
  const target = args.target ?? {};
  const sceneId = target.element ?? target.path;
  const scene = sceneOf(next, sceneId) ?? (target.at_ms != null ? sceneAt(next, target.at_ms) : null);
  const fixed = rules.fixedBeats.length ? { rule: `${rules.fixedBeats.length} fixed beats in order (${rules.fixedBeats.join(', ')})`, where: 'scenes' } : null;

  if (args.op === 'cover') {
    if (!rules.cover || !next.cover) return failed('this type has no cover choice');
    const at = target.at_ms ?? (scene ? next.clock?.scenes.find((s) => s.id === scene.id)?.start_ms : undefined);
    if (at == null) return bad('cover needs a moment (target.at_ms) or a scene');
    next.cover = { at_ms: r0(at), url: null };
    return { next, summary: `cover: the frame at ${sec(at)}`, touched: [{ element: 'cover', what: 'look' }], setAside, factsChanged: false };
  }

  const idx = scene ? next.scenes.findIndex((s) => s.id === scene.id) : -1;
  const pos = (n: number | undefined, max: number) => Math.max(0, Math.min(max, (n ?? max + 1) - 1));
  switch (args.op) {
    case 'add': {
      const s = blankScene(next, args.kind);
      const at = args.to != null ? pos(args.to, next.scenes.length) : idx >= 0 ? idx + 1 : next.scenes.length;
      next.scenes.splice(at, 0, s);
      renumber(next);
      if (fixed) setAside.push(fixed);
      return { next, summary: `added scene ${s.id} at position ${at + 1}; it is empty until write or design fills it`, touched: [{ element: `scene:${s.id}`, what: 'structure' }], setAside, factsChanged: false };
    }
    case 'remove': {
      if (!scene) return notFound('remove needs a scene (target.element)');
      if (next.scenes.length <= 1) return bad('a reel keeps at least one scene');
      next.scenes.splice(idx, 1);
      next.captions.overrides = next.captions.overrides.filter((o) => scene.lines.every((l) => l.id !== o.id));
      next.syncs = next.syncs.filter((s) => s.anchor.scene !== scene.id);
      renumber(next);
      if (fixed) setAside.push(fixed);
      if (scene.code_owned) setAside.push({ rule: 'the code-built scenes (opener, hand-off, close) stay', where: `scene:${scene.id}` });
      return { next, summary: `removed scene ${scene.number} (${scene.name})`, touched: [{ element: `scene:${scene.id}`, what: 'structure' }], setAside, factsChanged: scene.lines.length > 0 };
    }
    case 'move': {
      if (!scene) return notFound('move needs a scene (target.element)');
      if (args.to == null) return bad('move needs `to` (the new position, 1 = first)');
      const [s] = next.scenes.splice(idx, 1);
      next.scenes.splice(pos(args.to, next.scenes.length), 0, s!);
      renumber(next);
      if (fixed) setAside.push(fixed);
      return { next, summary: `moved scene ${scene.id} to position ${args.to}`, touched: [{ element: `scene:${scene.id}`, what: 'structure' }], setAside, factsChanged: false };
    }
    case 'duplicate': {
      if (!scene) return notFound('duplicate needs a scene');
      const copy = clone(next.scenes[idx]!);
      copy.id = newId(`${scene.id}-copy`, takenIds(next));
      for (const l of copy.lines) {
        l.id = newId(`${l.id}c`, takenIds(next));
        l.voiced = false;
      }
      copy.stale = true;
      next.scenes.splice(idx + 1, 0, copy);
      renumber(next);
      if (fixed) setAside.push(fixed);
      return { next, summary: `duplicated scene ${scene.id} as ${copy.id}`, touched: [{ element: `scene:${copy.id}`, what: 'structure' }, { element: 'voice', what: 'sound' }], setAside, factsChanged: false };
    }
    case 'split': {
      if (!scene) return notFound('split needs a scene');
      if (scene.lines.length < 2) return bad(`scene ${scene.id} has ${scene.lines.length} line(s); split needs two or more`);
      const at = args.to != null ? Math.max(1, Math.min(scene.lines.length - 1, args.to)) : Math.ceil(scene.lines.length / 2);
      const a = next.scenes[idx]!;
      const b: Scene = { ...clone(a), id: newId(`${a.id}-b`, takenIds(next)), name: `${a.name} (2)`, lines: a.lines.slice(at), custom_html: null, stale: true, media: [] };
      a.lines = a.lines.slice(0, at);
      a.stale = true;
      // The second half has no code of its own yet, so it is not hand-edited.
      delete b.hand_edited;
      next.scenes.splice(idx + 1, 0, b);
      renumber(next);
      if (fixed) setAside.push(fixed);
      return { next, summary: `split scene ${a.id} after line ${at}: ${b.id} has the rest`, touched: [{ element: `scene:${a.id}`, what: 'structure' }, { element: `scene:${b.id}`, what: 'structure' }], setAside, factsChanged: false };
    }
    case 'merge': {
      if (!scene) return notFound('merge needs a scene (it is merged with the next one)');
      const b = next.scenes[idx + 1];
      if (!b) return bad(`scene ${scene.id} is the last scene; there is nothing after it to merge`);
      const a = next.scenes[idx]!;
      a.lines = [...a.lines, ...b.lines];
      a.media = [...a.media, ...b.media];
      a.on_screen = [a.on_screen, b.on_screen].filter(Boolean).join('\n');
      a.shows = [a.shows, b.shows].filter(Boolean).join(' Then: ');
      a.duration_ms = a.duration_ms != null && b.duration_ms != null ? a.duration_ms + b.duration_ms : null;
      a.stale = true;
      next.scenes.splice(idx + 1, 1);
      for (const s of next.syncs) if (s.anchor.scene === b.id) s.anchor.scene = a.id;
      renumber(next);
      if (fixed) setAside.push(fixed);
      return { next, summary: `merged scene ${b.id} into ${a.id}`, touched: [{ element: `scene:${a.id}`, what: 'structure' }, { element: `scene:${b.id}`, what: 'structure' }], setAside, factsChanged: false };
    }
    default:
      return bad(`arrange op ${args.op} is one of add, remove, move, split, merge, duplicate, cover`);
  }
}

// ── time ───────────────────────────────────────────────────────────────────

/**
 * `time`: place, move or remove something at a moment. `what`:
 *   `music:<action>` (place) · `music/changes/<id>` (move, remove) — a music change;
 *   `sfx:<kind>[:<what>]` (place) · `sfx/events/<id>` (move, remove) — a sound effect;
 *   `hold` — a pause: at_ms…end_ms after the line ending nearest at_ms (remove: no pause there);
 *   `cut` (remove) — take out the silence or whole scenes in at_ms…end_ms (never through spoken words);
 *   `scene/<id>` — the scene's span: end_ms − at_ms becomes its length;
 *   any field path or `syncs/<id>` — remove only: pinning a field to a word is refused (not_for_this_type), because
 *   no render applies a pin yet (neither the frame build nor the scene rebuild reads `syncs`); a stored pin can be taken off.
 * Every placed music change and sound keeps its word anchor, so a later re-pace keeps it on its word.
 */
/** Why `time` will not pin a field to a word: nothing in the build applies a pin yet. */
const pinNote = (rules: VideoRules) =>
  `${rules.vertical === 'explainers' ? 'Explainers' : 'AI Drama reels'} can't pin a line or a frame's part to a moment yet: no render applies it. Move a music change or a sound with time, or change the frame's length (scene/<id>).`;

export function timeOp(recipe: VideoRecipe, args: { op: string; what: string; at_ms: number; end_ms?: number }, rules: VideoRules): ChangeOrError {
  const next = clone(recipe);
  const what = String(args.what ?? '').trim();
  const at = Number(args.at_ms);
  if (!Number.isFinite(at) || at < 0) return bad('time needs at_ms ≥ 0');
  const end = args.end_ms != null ? Number(args.end_ms) : null;
  if (end != null && (!Number.isFinite(end) || end <= at)) return bad('end_ms must be after at_ms');
  const total = next.clock?.total_ms ?? null;
  if (total != null && at > total) return bad(`the reel is ${sec(total)} long`);
  const anchor = anchorAt(next, at);
  const on = anchor ? ` (on "${anchor.word}")` : '';

  let m: RegExpExecArray | null;
  if ((m = /^music:([a-z]+)$/.exec(what))) {
    if (args.op !== 'place') return bad('music:<action> is placed; move or remove a change by its path music/changes/<id>');
    const action = m[1] as MusicAction;
    if (!MUSIC_ACTIONS.includes(action)) return bad(`music actions: ${MUSIC_ACTIONS.join(', ')}`);
    const id = newId('m', next.music.changes.map((c) => c.id));
    next.music.changes.push({ id, at_ms: r0(at), action, style: null, level_db: null, dur_ms: end != null ? r0(end - at) : null, anchor });
    next.music.changes.sort((a, b) => a.at_ms - b.at_ms);
    return { next, summary: `music ${action} at ${sec(at)}${on} (${id})`, touched: [{ element: 'music', what: 'timing' }], setAside: [], factsChanged: false };
  }
  if ((m = /^music\/changes\/([^/]+)$/.exec(what))) {
    const i = next.music.changes.findIndex((c) => c.id === m![1]);
    if (i < 0) return notFound(`no music change ${m[1]}`);
    if (args.op === 'remove') {
      next.music.changes.splice(i, 1);
      return { next, summary: `removed music change ${m[1]}`, touched: [{ element: 'music', what: 'timing' }], setAside: [], factsChanged: false };
    }
    Object.assign(next.music.changes[i]!, { at_ms: r0(at), anchor, ...(end != null ? { dur_ms: r0(end - at) } : {}) });
    next.music.changes.sort((a, b) => a.at_ms - b.at_ms);
    return { next, summary: `moved music change ${m[1]} to ${sec(at)}${on}`, touched: [{ element: 'music', what: 'timing' }], setAside: [], factsChanged: false };
  }
  if ((m = /^sfx:([a-z_-]+)(?::(.+))?$/.exec(what))) {
    if (args.op !== 'place') return bad('sfx:<kind> is placed; move or remove an effect by its path sfx/events/<id>');
    if (!rules.sfxKinds.includes(m[1]!)) return bad(`sound kinds: ${rules.sfxKinds.join(', ')}`);
    const id = newId('s', next.sfx.events.map((e) => e.id));
    next.sfx.events.push({ id, at_ms: r0(at), kind: m[1]!, what: m[2]?.trim() || m[1]!, dur_ms: end != null ? r0(end - at) : null, level_db: 0, anchor });
    next.sfx.events.sort((a, b) => a.at_ms - b.at_ms);
    return { next, summary: `${m[1]} at ${sec(at)}${on} (${id})`, touched: [{ element: 'sfx', what: 'timing' }], setAside: [], factsChanged: false };
  }
  if ((m = /^sfx\/events\/([^/]+)$/.exec(what))) {
    const i = next.sfx.events.findIndex((e) => e.id === m![1]);
    if (i < 0) return notFound(`no sound effect ${m[1]}`);
    if (args.op === 'remove') {
      next.sfx.events.splice(i, 1);
      return { next, summary: `removed sound effect ${m[1]}`, touched: [{ element: 'sfx', what: 'timing' }], setAside: [], factsChanged: false };
    }
    Object.assign(next.sfx.events[i]!, { at_ms: r0(at), anchor, ...(end != null ? { dur_ms: r0(end - at) } : {}) });
    next.sfx.events.sort((a, b) => a.at_ms - b.at_ms);
    return { next, summary: `moved sound effect ${m[1]} to ${sec(at)}${on}`, touched: [{ element: 'sfx', what: 'timing' }], setAside: [], factsChanged: false };
  }
  if (what === 'hold') {
    const hit = lineEndingNear(next, at);
    if (!hit) return failed('there is no voice timing to place a hold on (the working files are needed)');
    const pause = args.op === 'remove' ? 0 : end != null ? r0(end - at) : 600;
    if (pause > 5000) return bad('a hold is at most 5 s');
    const line = lineOf(next, hit.line.id)!.line;
    if (line.pause_ms === pause) return failed(`the pause after ${line.id} already is ${pause} ms`);
    line.pause_ms = pause;
    return { next, summary: `pause after ${line.id} ("${line.text.slice(-30)}") → ${pause} ms`, touched: [{ element: `scene:${hit.scene.id}`, what: 'timing' }], setAside: [], factsChanged: false };
  }
  if (what === 'cut') {
    if (args.op !== 'remove' || end == null) return bad('a cut is time {op:"remove", what:"cut", at_ms, end_ms}');
    const spans = next.clock?.scenes ?? [];
    const whole = spans.filter((s) => s.start_ms >= at && s.end_ms <= end).map((s) => s.id);
    const through = speechSpans(next).some(([a, b]) => b > at && a < end) && !speechSpans(next).filter(([a, b]) => b > at && a < end).every(([a]) => spans.some((s) => whole.includes(s.id) && a >= s.start_ms && a < s.end_ms));
    if (through) return bad('that span has spoken words in it; change the words (write or set on the line) instead of cutting through them');
    const touched: Touched[] = [];
    if (whole.length) {
      if (whole.length >= next.scenes.length) return bad('that would cut the whole reel');
      next.scenes = next.scenes.filter((s) => !whole.includes(s.id));
      next.syncs = next.syncs.filter((s) => !whole.includes(s.anchor.scene));
      renumber(next);
      touched.push(...whole.map((id) => ({ element: `scene:${id}`, what: 'structure' as const })));
    }
    // Silence in the span: pauses and holds inside it go.
    for (const s of next.scenes) {
      const span = spans.find((x) => x.id === s.id);
      if (span && span.end_ms > at && span.end_ms <= end && s.hold_ms > 0) {
        s.hold_ms = 0;
        touched.push({ element: `scene:${s.id}`, what: 'timing' });
      }
      for (const l of s.lines) {
        const ws = next.clock?.words.filter((w) => w.line === l.id) ?? [];
        const lineEnd = ws.at(-1)?.end_ms;
        if (lineEnd != null && lineEnd >= at && lineEnd < end && l.pause_ms > 0) {
          l.pause_ms = 0;
          touched.push({ element: `scene:${s.id}`, what: 'timing' });
        }
      }
    }
    if (!touched.length) return failed(`nothing to cut between ${sec(at)} and ${sec(end)}`);
    return { next, summary: `cut ${sec(at)}–${sec(end)}${whole.length ? `: scenes ${whole.join(', ')}` : ': the pauses there'}`, touched, setAside: whole.length && rules.fixedBeats.length ? [{ rule: 'fixed beats', where: 'scenes' }] : [], factsChanged: whole.length > 0 };
  }
  if ((m = /^scenes?\/([^/]+)$/.exec(what))) {
    const s = sceneOf(next, m[1]);
    if (!s) return notFound(`no scene ${m[1]}`);
    if (end == null) return bad('a scene span needs at_ms and end_ms (its new start and end)');
    s.duration_ms = r0(end - at);
    const span = next.clock?.scenes.find((x) => x.id === s.id);
    const setAside: SetAside[] = [];
    if (span && Math.abs(span.start_ms - at) > 50) setAside.push({ rule: 'scenes follow each other; only the length changed', where: `scene:${s.id}` });
    return { next, summary: `scene ${s.id} is now ${sec(end - at)} long`, touched: [{ element: `scene:${s.id}`, what: 'timing' }], setAside, factsChanged: false };
  }
  if ((m = /^syncs\/([^/]+)$/.exec(what))) {
    const i = next.syncs.findIndex((s) => s.id === m![1]);
    if (i < 0) return notFound(`no sync ${m[1]}`);
    if (args.op === 'remove') {
      next.syncs.splice(i, 1);
      return { next, summary: `unpinned ${m[1]}`, touched: [{ element: 'syncs', what: 'timing' }], setAside: [], factsChanged: false };
    }
    return notFor(pinNote(rules));
  }
  // A field (an on-screen label, a picture, a camera stop…) pinned to a word.
  if (getAt(next, what) !== undefined && /^scenes\//.test(what)) {
    // Ids and derived values (a scene's number, a line's voiced flag) are locked here as they are in `set`.
    if (READ_ONLY.test(what)) return bad(`${what} is derived or an id, so it cannot be pinned to a word`);
    const existing = next.syncs.find((s) => s.what === what);
    if (args.op === 'remove') {
      if (!existing) return notFound(`${what} is not pinned to a word`);
      next.syncs = next.syncs.filter((s) => s !== existing);
      return { next, summary: `unpinned ${what}`, touched: [{ element: 'syncs', what: 'timing' }], setAside: [], factsChanged: false };
    }
    // Saving a pin no render applies would tell the person something moved when nothing did.
    return notFor(pinNote(rules));
  }
  return bad(`time.what is music:<action>, music/changes/<id>, sfx:<kind>[:what], sfx/events/<id>, hold, cut or scene/<id> (got "${what}")`);
}

// ── score (the free parts) ─────────────────────────────────────────────────

/** Mix and levels: `score {op:'mix'|'music'|'sfx', level_db}` with no new material. */
export function scoreLevels(recipe: VideoRecipe, args: { op: string; target?: Target; level_db?: number }): ChangeOrError {
  if (args.level_db == null || !Number.isFinite(Number(args.level_db))) return bad('level_db is needed to change a level');
  const db = Math.round(Number(args.level_db) * 10) / 10;
  if (db < -40 || db > 12) return bad('level_db is between -40 and 12');
  const next = clone(recipe);
  const t = args.target?.path ?? args.target?.element ?? '';
  if (args.op === 'mix') {
    const key = /voice/.test(t) ? 'voice_db' : /music/.test(t) ? 'music_db' : /sfx|effect/.test(t) ? 'sfx_db' : /loud/.test(t) ? 'loudness_lufs' : null;
    if (!key) return bad('mix needs a target: voice, music, sfx or loudness');
    next.mix[key] = key === 'loudness_lufs' ? Math.max(-24, Math.min(-9, db)) : db;
    return { next, summary: `mix ${key} → ${next.mix[key]}`, touched: [{ element: 'mix', what: 'sound' }], setAside: [], factsChanged: false };
  }
  if (args.op === 'music') {
    const ch = /^music\/changes\/([^/]+)/.exec(t);
    if (ch) {
      const c = next.music.changes.find((x) => x.id === ch[1]);
      if (!c) return notFound(`no music change ${ch[1]}`);
      c.level_db = db;
      return { next, summary: `music change ${c.id} level → ${db} dB`, touched: [{ element: 'music', what: 'sound' }], setAside: [], factsChanged: false };
    }
    next.music.level_db = db;
    return { next, summary: `music level → ${db} dB`, touched: [{ element: 'music', what: 'sound' }], setAside: [], factsChanged: false };
  }
  if (args.op === 'sfx') {
    const ev = /^sfx\/events\/([^/]+)/.exec(t);
    if (ev) {
      const e = next.sfx.events.find((x) => x.id === ev[1]);
      if (!e) return notFound(`no sound effect ${ev[1]}`);
      e.level_db = db;
      return { next, summary: `sound effect ${e.id} level → ${db} dB`, touched: [{ element: 'sfx', what: 'sound' }], setAside: [], factsChanged: false };
    }
    next.mix.sfx_db = db;
    return { next, summary: `all sound effects → ${db} dB`, touched: [{ element: 'mix', what: 'sound' }], setAside: [], factsChanged: false };
  }
  return bad('score op is music, sfx or mix');
}

// ── What render must do (G3) ───────────────────────────────────────────────

export type RenderStep = 'voice' | 'pace' | 'scenes' | 'music' | 'sfx' | 'captions' | 'mix' | 'assemble' | 'video' | 'store';
export const STEP_ORDER: readonly RenderStep[] = ['voice', 'pace', 'scenes', 'music', 'sfx', 'captions', 'mix', 'assemble', 'video', 'store'];
export type RenderPlan = {
  steps: RenderStep[];
  /** Lines whose voice must be recorded first (normally `voice` did it already). */
  voiceLines: string[];
  /** Scenes built again (only these). */
  scenes: string[];
  /** Nothing to draw: only stored text changed (the Instagram caption, the cover). */
  metadataOnly: boolean;
};

/**
 * The knock-on chain for what was touched (G3): a voice change re-paces, and timing, captions, music fit and
 * sound sync follow it; a scene's look rebuilds that scene only; sound changes re-mix; then assemble and render.
 * Only stale scenes are rebuilt; a caption or cover change renders nothing.
 */
export function planRender(recipe: VideoRecipe, touched: readonly Touched[]): RenderPlan {
  const steps = new Set<RenderStep>();
  const voiceLines = allLines(recipe)
    .filter((x) => !x.line.voiced)
    .map((x) => x.line.id);
  const scenes = recipe.scenes.filter((s) => s.stale).map((s) => s.id);
  const timeline = () => ['pace', 'captions', 'music', 'sfx'].forEach((s) => steps.add(s as RenderStep));
  if (voiceLines.length) {
    steps.add('voice');
    timeline();
  }
  for (const t of touched) {
    const el = t.element;
    if (el === 'caption' || el === 'cover') continue;
    if (el === 'voice' || t.what === 'timing' || t.what === 'structure') timeline();
    if (el === 'voice' && t.what === 'sound') steps.add('voice');
    if (el.startsWith('scene:') && t.what === 'sound') timeline();
    if (el === 'captions') steps.add('captions');
    if (el === 'music') steps.add('music');
    if (el === 'sfx' || el === 'syncs') steps.add('sfx');
    if (el === 'mix') steps.add('mix');
  }
  if (scenes.length) steps.add('scenes');
  // A voice step with nothing to voice still re-paces (a pause or speed change), never records.
  if (steps.has('voice') && !voiceLines.length) steps.delete('voice');
  const metadataOnly = steps.size === 0 && touched.every((t) => t.element === 'caption' || t.element === 'cover');
  if (steps.size) {
    steps.add('mix');
    steps.add('assemble');
    steps.add('video');
  }
  if (steps.size || touched.length) steps.add('store');
  return { steps: STEP_ORDER.filter((s) => steps.has(s)), voiceLines, scenes, metadataOnly };
}

// ── Checks shared by both video types ──────────────────────────────────────

/** House rules a revision may set aside (D16), reported as `soft`; and the breakages that are `hard`. */
export function commonChecks(recipe: VideoRecipe, rules: VideoRules): CheckResult {
  const hard: string[] = [];
  const soft: SetAside[] = [];
  const unvoiced = allLines(recipe).filter((x) => !x.line.voiced);
  if (unvoiced.length) hard.push(`spoken words changed but not re-recorded: ${unvoiced.map((x) => x.line.id).join(', ')} (run voice on them)`);
  for (const s of recipe.scenes) {
    if (!s.lines.length && !s.shows.trim() && !s.custom_html && !s.code_owned && !s.media.length) hard.push(`scene ${s.id} is empty (write words for it or design it)`);
    if (!rules.houseTransitions.includes(s.transition)) soft.push({ rule: `only ${rules.houseTransitions.join(', ')} transitions`, where: `scene:${s.id}` });
  }
  if (rules.fixedBeats.length) {
    const beats = recipe.scenes.map((s) => s.beat);
    if (beats.length !== rules.fixedBeats.length || beats.some((b, i) => b !== rules.fixedBeats[i])) soft.push({ rule: `${rules.fixedBeats.length} fixed beats in order`, where: 'scenes' });
  }
  const n = recipe.caption.hashtags.length;
  if (n && (n < rules.hashtagsHouse.min || n > rules.hashtagsHouse.max)) soft.push({ rule: `${rules.hashtagsHouse.min}–${rules.hashtagsHouse.max} hashtags`, where: 'caption' });
  if (recipe.caption.text.length > rules.captionMax) hard.push(`the caption is ${recipe.caption.text.length} characters; Instagram takes ${rules.captionMax}`);
  const total = recipe.clock?.total_ms;
  if (total != null && (total < rules.lengthHouse.min || total > rules.lengthHouse.max)) soft.push({ rule: `length ${sec(rules.lengthHouse.min)}–${sec(rules.lengthHouse.max)}`, where: `the reel is ${sec(total)}` });
  for (const y of recipe.syncs) if (timeOfAnchor(recipe, y.anchor) == null && recipe.clock) hard.push(`${y.what} is pinned to "${y.anchor.word}", which is no longer spoken`);
  return { hard, soft };
}

/** Words of a text as a set, for "did the facts change" comparisons. */
export const numbersIn = (s: string) => new Set((s.match(/\d[\d,.]*%?/g) ?? []).map((x) => x.replace(/[,.]$/, '')));
