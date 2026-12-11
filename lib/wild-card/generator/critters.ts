/**
 * Our critters, always inside a real scene from the Explainers world (build-2-contract.md §3,
 * generator.md G24, G33; the owner, 2026-12-07: never a cut-out laid on another ground). The world
 * kit builds the place (set.js: the front-on room of the critter scenes look note, or one of its
 * exteriors), stands every critter in it through its perspective camera (lens.js critterAt: true
 * scale, a contact shadow, lit by the kit's rig) and headless Chrome renders one finished, opaque
 * picture. Deterministic code; no model is called.
 *
 * - critterCard() is the architect's grammar for a critter element's line: the place (named once),
 *   the room's fixtures, then each critter in it (body, where it stands, mood, arms, prop), the
 *   shape, and room for words. One element can hold several critters; critters sharing a picture
 *   (a frame, or one panel of it) share one scene.
 * - critterStills() makes one scene per frame the element appears on (frames whose scenes are the
 *   same share one file), or one scene when the element is on no frame. The row's how says what
 *   holds on every frame (a one-critter element's body, the place, the shape); each frame's line
 *   adds to it or overrides it. A row whose lines name no body takes its fallback, with the reason.
 * - CRITTER_BODIES and critterBodyIn() give the body words synchronously (a test pins them to
 *   cast.js), for sync checks.
 *
 * Read-only on the repo; scenes land in outDir/assets.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Browser } from 'playwright';

import { fallbackAsset, imageSize, safeName } from './images';
import type { MadeAsset } from './post-types';
import type { AssetRow, Charter } from './types';

export const CAST_JS = 'explainers/world-kit/cast.js';
/** The critter look's durable reference folder; a durable-asset row that points at it is drawn as a critter scene. */
export const CRITTER_REFERENCE = 'explainers/world-kit/reference/critter-d';
const KIT_DIR = 'explainers/world-kit';

type CastModule = {
  critter(x: number, y: number, opts: Record<string, unknown>): string;
  BODIES: string[];
  MOODS: Record<string, unknown>;
  ARM_POSES: Record<string, unknown>;
  PROPS: Record<string, unknown>;
  CRITTER_CM: number;
  CRITTER_PX: number;
  D: { MOODS: Record<string, unknown>; BODY_COLORS: Record<string, unknown> };
};

let castCache: { root: string; mod: Promise<CastModule> } | null = null;
export function loadKit(root: string = process.cwd()): Promise<CastModule> {
  if (!castCache || castCache.root !== root) castCache = { root, mod: import(pathToFileURL(path.join(root, CAST_JS)).href) as Promise<CastModule> };
  return castCache.mod;
}

// ---------- the kit's scene modules (typed only as far as this file uses them) ----------

type Vec3 = [number, number, number];
/** A screen box: [x0, y0, x1, y1] in px. */
export type Box = [number, number, number, number];
interface Lens {
  (x: number, y: number, z?: number): [number, number, number];
  scaleAt(x: number, y: number, z?: number): number;
  near: number;
}
type Rig = Record<string, unknown>;
interface SceneItem {
  svg: string;
  at?: Vec3;
  bounds?: [Vec3, Vec3];
  id?: string;
  part?: string;
}
interface LensKit {
  lens(o: { pos: Vec3; target: Vec3; fov: number; w: number; h: number; cx?: number; cy?: number }): Lens;
  rig(P: Lens, o?: { mood?: string }): Rig;
  critterAt(P: Lens, x: number, y: number, z: number, opts: Record<string, unknown>, R: Rig | null): { svg: string; s: number; feet: Vec3; box: Box; reach: Box };
  render(P: Lens, o: { env: SceneItem[]; items: SceneItem[] }): string;
  boundsOf(it: SceneItem, P?: Lens | null): [Vec3, Vec3] | null;
}
interface SetBuilder {
  shelving(o: Record<string, unknown>): void;
  desk(o: Record<string, unknown>): void;
  chair(o: Record<string, unknown>): void;
  sign(o: Record<string, unknown>): void;
  exterior(kind: string, o?: Record<string, unknown>): { spots: Record<string, Vec3> };
  done(): { env: SceneItem[]; items: SceneItem[] };
}
interface SetKit {
  frontRoom(P: Lens, R: Rig | null, o: Record<string, unknown>): { env: SceneItem[] };
  setBuilder(P: Lens, R: Rig, SET?: Record<string, unknown>): SetBuilder;
  EXTERIOR_KINDS: string[];
  EXTERIOR_ABOUT: Record<string, string>;
}
interface DrawKit {
  scope(prefix: string, ground?: string): void;
  ground(name?: string): string;
  defs(): string;
}
interface DrawnKit {
  drawnAt(P: Lens, spec: string, x: number, y: number, z?: number, o?: Record<string, unknown>): SceneItem;
}
export interface SceneKit {
  cast: CastModule;
  lens: LensKit;
  set: SetKit;
  draw: DrawKit;
  drawn: DrawnKit;
}

let sceneCache: { root: string; mod: Promise<SceneKit> } | null = null;
/** cast.js with the modules a scene is built from (lens, set, draw, drawn), read-only. */
export function loadSceneKit(root: string = process.cwd()): Promise<SceneKit> {
  if (!sceneCache || sceneCache.root !== root) {
    const load = (file: string): Promise<unknown> => import(pathToFileURL(path.join(root, KIT_DIR, file)).href);
    sceneCache = {
      root,
      mod: Promise.all([loadKit(root), load('lens.js'), load('set.js'), load('draw.js'), load('drawn.js')]).then(
        ([cast, lens, set, draw, drawn]) => ({ cast, lens, set, draw, drawn }) as SceneKit,
      ),
    };
  }
  return sceneCache.mod;
}

// ---------- the kit's words ----------

/** The kit's words a critter line may use. */
export interface KitWords {
  /** The drawn bodies (orange is the hero's). */
  bodies: string[];
  moods: string[];
  arms: string[];
  props: string[];
}

export function kitWords(kit: CastModule): KitWords {
  const bodies = Object.keys(kit.D?.BODY_COLORS ?? {}).length ? Object.keys(kit.D.BODY_COLORS) : kit.BODIES;
  const moods = [...new Set([...Object.keys(kit.MOODS), ...Object.keys(kit.D?.MOODS ?? {})])];
  return { bodies, moods, arms: Object.keys(kit.ARM_POSES), props: Object.keys(kit.PROPS ?? {}) };
}

/** The kit's own one-line description of each arm pose, read from the comments in cast.js. */
export async function armPoseNotes(root: string = process.cwd()): Promise<Record<string, string>> {
  const src = await readFile(path.join(root, CAST_JS), 'utf8').catch(() => '');
  const start = src.indexOf('export const ARM_POSES = {');
  if (start < 0) return {};
  const block = src.slice(start, src.indexOf('\n};', start));
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/\/\*\*\s*([\s\S]*?)\s*\*\/\s*\n\s*([a-z]+):/g)) out[m[2]!] = m[1]!.replace(/\s*\n\s*\*?\s*/g, ' ').trim();
  return out;
}

/**
 * The bodies cast.js draws (D.BODY_COLORS, VISUAL_SYSTEM_6 §3), orange the hero's. A constant so a
 * sync check can read it; tests/wild-card-critter-scenes.test.ts pins it to the kit.
 */
export const CRITTER_BODIES: readonly string[] = ['orange', 'green', 'ink', 'white'];

/** The body a line names (a house hex, else a body word), synchronously; null when it names none. */
export function critterBodyIn(text: string): string | null {
  return critterBody(text, { bodies: [...CRITTER_BODIES] });
}

// ---------- the scene vocabulary ----------

/** The shapes a scene is drawn at: full frame is the feed post's own size. */
export const SCENE_SHAPES = {
  full: { w: 1080, h: 1350, words: 'full frame' },
  square: { w: 1080, h: 1080, words: 'square panel' },
  wide: { w: 1080, h: 608, words: 'wide panel' },
} as const;
export type SceneShape = keyof typeof SCENE_SHAPES;
export type WordsRoom = 'top' | 'bottom';
/** The share of the picture kept free of critters for words. */
export const WORDS_SHARE = 0.34;
/** The exteriors set.js draws (EXTERIOR_KINDS; a test pins this list to the kit). */
export const SCENE_EXTERIORS = ['street', 'shopfront', 'park', 'road', 'plaza', 'rooftop', 'dock'] as const;
export type SceneExterior = (typeof SCENE_EXTERIORS)[number];
export type ScenePlace = 'room' | SceneExterior;
/** The place a line that names none is drawn in: the critter scenes look note's front-on room. */
export const DEFAULT_PLACE: ScenePlace = 'room';
/** What the room can hold besides the critters, each drawn by the kit (frontRoom, set.js fixtures, drawn.js). */
export const ROOM_FIXTURES = ['window', 'picture', 'board', 'screen', 'shelf', 'desk', 'chair', 'plant', 'lamp', 'rug'] as const;
export type RoomFixture = (typeof ROOM_FIXTURES)[number];
const FIXTURE_ABOUT: Record<RoomFixture, string> = {
  window: 'a window in the back wall',
  picture: 'a framed picture on the wall',
  board: 'a white board on the wall',
  screen: 'a screen on the wall',
  shelf: 'a shelf of books against the wall',
  desk: 'a desk (or table)',
  chair: 'a chair',
  plant: 'a potted plant',
  lamp: 'a hanging lamp',
  rug: 'a rug under the critters',
};
/** The most critters one scene holds. */
export const MAX_SCENE_CRITTERS = 4;

/** Place words, longest first: a word the place clause names → the place drawn. */
const PLACE_WORDS: [string, ScenePlace][] = [
  ['shop front', 'shopfront'],
  ['town square', 'plaza'],
  ['country road', 'road'],
  ['shopfront', 'shopfront'],
  ['storefront', 'shopfront'],
  ['rooftop', 'rooftop'],
  ['harbour', 'dock'],
  ['harbor', 'dock'],
  ['street', 'street'],
  ['square', 'plaza'],
  ['plaza', 'plaza'],
  ['room', 'room'],
  ['park', 'park'],
  ['road', 'road'],
  ['roof', 'rooftop'],
  ['dock', 'dock'],
  ['quay', 'dock'],
  ['pier', 'dock'],
];
const FIXTURE_WORDS: [string, RoomFixture][] = [
  ['picture frame', 'picture'],
  ['whiteboard', 'board'],
  ['chalkboard', 'board'],
  ['blackboard', 'board'],
  ['noticeboard', 'board'],
  ['bookshelf', 'shelf'],
  ['bookcase', 'shelf'],
  ['television', 'screen'],
  ['painting', 'picture'],
  ['picture', 'picture'],
  ['windows', 'window'],
  ['window', 'window'],
  ['poster', 'picture'],
  ['monitor', 'screen'],
  ['screen', 'screen'],
  ['shelves', 'shelf'],
  ['shelf', 'shelf'],
  ['board', 'board'],
  ['table', 'desk'],
  ['desk', 'desk'],
  ['chair', 'chair'],
  ['plant', 'plant'],
  ['lamp', 'lamp'],
  ['carpet', 'rug'],
  ['rug', 'rug'],
  ['tv', 'screen'],
];

/** The architect's critter card: the kit's vocabulary and the scene grammar a critter line uses. */
export async function critterCard(root: string = process.cwd()): Promise<string> {
  const kit = await loadSceneKit(root);
  const w = kitWords(kit.cast);
  const notes = await armPoseNotes(root);
  const about = kit.set.EXTERIOR_ABOUT ?? {};
  return [
    '# The critter card',
    "Our critters are drawn by the world kit inside a real scene from the Explainers world: a lit place they stand in, grounded by their shadows, made as one finished, opaque picture per frame, or per panel when a frame is split into panels (never a cut-out on another ground). A critter plays only itself: never the viewer, the \"me\" of a post, a real person, a real product, or any AI, named or not. Critters sharing a picture share one scene, so put them all on one critter element's line; each panel of a split frame is its own picture and its own element. The asset row's how says what holds on every frame (a one-critter element's body, its place, its shape); each frame's line says the rest, in these words:",
    `- Place, named once, first, written "Place: <place>": the room (the default when a line names none: the critter scenes room, a front-on room with a warm wall, wainscot and a perspective floor), or the kit's exteriors: ${SCENE_EXTERIORS.map((k) => (about[k] ? `${k} (${about[k]})` : k)).join('; ')}. A place the kit does not draw is drawn as the room, and the asset's note says so.`,
    `- The room's fixtures, after the room, written "Place: the room with a <fixture> and a <fixture>": ${ROOM_FIXTURES.map((f) => `${f} (${FIXTURE_ABOUT[f]})`).join(', ')}. Each goes where it fits beside or above the critters (they move aside or stand further back to make room); one that still does not fit is left out, and the note says so. Exteriors bring their own fixtures.`,
    `- Then each critter in that place, one after another, each starting with its body: "the <body> critter", or "a <body> critter … and another <body> critter" for two of one body. At most ${MAX_SCENE_CRITTERS}. For each:`,
    `  - Body: ${w.bodies.map((b) => (b === 'orange' ? 'orange (the hero)' : b)).join(', ')}.`,
    '  - Where it stands: on the left, in the middle or on the right; in front or at the back. Unsaid, the critters stand left to right in the order the line names them.',
    `  - Mood: ${w.moods.join(', ')}.`,
    `  - Arm pose, written "arms <pose>": ${w.arms.map((a) => (notes[a] ? `${a} (${notes[a]})` : a)).join('; ')}.`,
    `  - Prop, at most one per critter, written "holding a <prop>": ${w.props.join(', ')}.`,
    `- Shape, once: ${SCENE_SHAPES.full.words} (${SCENE_SHAPES.full.w}×${SCENE_SHAPES.full.h}, the default), ${SCENE_SHAPES.square.words} (${SCENE_SHAPES.square.w}×${SCENE_SHAPES.square.h}) or ${SCENE_SHAPES.wide.words} (${SCENE_SHAPES.wide.w}×${SCENE_SHAPES.wide.h}).`,
    `- Room for words, when the composer sets words over the picture: "room for words on top" or "room for words at the bottom" keeps that ${Math.round(WORDS_SHARE * 100)}% of the picture free of critters and fixtures (calm wall, sky or floor).`,
    '- Every scene is lit by day, so the critters\' ink arms and legs read against it. The critters face front; the composer can mirror the whole picture.',
    '- Written out (an illustration of the form only, not a scene to use): "Place: <place>. The <body> critter <where it stands>, mood <mood>, arms <pose>, holding a <prop>; a <body> critter <where it stands>, mood <mood>, arms <pose>. <Shape>, room for words <on top or at the bottom>."',
  ].join('\n');
}

// ---------- reading a line ----------

/** Hex colours the house uses for the two coloured bodies. */
const HEX_BODY: Record<string, string> = { '#138510': 'green', '#1bbf17': 'green', '#ff5e1a': 'orange', '#ff6a2a': 'orange' };
/** Plain face words the kit has no mood name for, as the kit's own face settings. */
const FACE_WORDS: Record<string, Record<string, number>> = { 'half-lidded': { lid: 0.5 }, deadpan: { lid: 0.45 } };
/** Arm poses that are everyday words: matched only when written "arms <pose>". */
const EVERYDAY_POSES = new Set(['down', 'up', 'hold', 'point', 'cover', 'write', 'think', 'wave', 'push', 'carry', 'reach', 'feel', 'offer']);
/** Moods that are everyday words: matched only when written "mood <mood>". */
const EVERYDAY_MOODS = new Set(['content']);

const esc = (w: string) => w.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
const wordAt = (text: string, word: string): number => {
  const m = new RegExp(`(^|[^a-z-])${esc(word)}([^a-z-]|$)`, 'i').exec(text);
  return m ? m.index + m[1]!.length : -1;
};
/** The first of `words` the text names, by position. */
const firstNamed = (text: string, words: string[]): string | undefined =>
  words
    .map((w) => ({ w, at: wordAt(text, w) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at || b.w.length - a.w.length)[0]?.w;

/** The body a line names: a house hex, else a body word. */
export function critterBody(text: string, w: Pick<KitWords, 'bodies'>): string | null {
  const t = text.toLowerCase();
  const hex = Object.keys(HEX_BODY).find((h) => t.includes(h));
  if (hex) return HEX_BODY[hex]!;
  return firstNamed(t, w.bodies) ?? null;
}

/** A pose read from one line: mood, arm pose, prop and face words, in the kit's own words. */
export function critterPose(text: string, w: Pick<KitWords, 'moods' | 'arms' | 'props'>): { opts: Record<string, unknown>; said: string[] } {
  const t = text.toLowerCase();
  const opts: Record<string, unknown> = {};
  const said: string[] = [];
  const labelled = (label: string, words: string[]) => {
    const m = new RegExp(`\\b${label}[\\s:=]+(?:are\\s+|is\\s+|in\\s+(?:a\\s+)?)?([a-z-]+)`, 'i').exec(t);
    return m && words.includes(m[1]!) ? m[1]! : undefined;
  };
  const mood = labelled('mood', w.moods) ?? firstNamed(t, w.moods.filter((m) => !EVERYDAY_MOODS.has(m)));
  if (mood) {
    opts.mood = mood;
    said.push(`mood ${mood}`);
  }
  const arms = labelled('arms?(?:\\s+pose)?', w.arms) ?? firstNamed(t, w.arms.filter((a) => !EVERYDAY_POSES.has(a)));
  if (arms) {
    opts.arms = arms;
    said.push(`arms ${arms}`);
  }
  const propRe = new RegExp(`\\b(?:holding|holds|hold|clutching|carrying|prop[\\s:=]+)\\s*(?:a|an|the|its|his|her|their|one)?\\s*(${w.props.map(esc).join('|')})s?\\b`, 'i');
  const prop = w.props.length ? propRe.exec(t)?.[1]?.toLowerCase() : undefined;
  if (prop) {
    opts.hold = arms === 'hold' || arms === 'carry' ? { both: prop } : { r: prop };
    said.push(`holding a ${prop}`);
  }
  for (const [word, face] of Object.entries(FACE_WORDS)) {
    if (wordAt(t, word) >= 0 && opts.lid === undefined) {
      Object.assign(opts, face);
      said.push(`${word} (lid ${face.lid})`);
    }
  }
  return { opts, said };
}

// ---------- reading a scene line ----------

export type Side = 'left' | 'middle' | 'right';
export type Depth = 'front' | 'back';

/** One critter in a scene, from its own words on the line. */
export interface SceneCritter {
  body: string;
  /** critter() options from its words: mood, arms, hold, lid. */
  opts: Record<string, unknown>;
  /** Those words, as the note says them. */
  said: string[];
  side: Side | null;
  depth: Depth | null;
}

/** What one line (a row's how, or a frame's element line) says about the scene. */
export interface SceneLine {
  /** The place it names; null when it names none. */
  place: ScenePlace | null;
  /** A place it names that the kit does not draw (drawn as the room). */
  unknownPlace: string | null;
  fixtures: RoomFixture[];
  /** The critters it names, each with its body. */
  critters: SceneCritter[];
  /** Its pose when it names no critter: it poses the row's critter. */
  pose: { opts: Record<string, unknown>; said: string[] };
  shape: SceneShape | null;
  words: WordsRoom | null;
  notes: string[];
}

const SHAPE_RE = /\b(?:(full)[\s-]*(?:frame|size|bleed)|(square|wide)[\s-]+(?:panel|frame|shape|format|crop)|shape\s*[:=]?\s*(full|square|wide))\b/;
const WORDS_RE = /\b(?:(?:room|space)\s+for\s+(?:the\s+|some\s+|a\s+)?(?:words?|text|headlines?|captions?|titles?|copy)|(?:words?|text)\s+(?:go(?:es)?\s+)?)\s*(?:on|at|along|across|in)\s+(?:the\s+)?(top|bottom)\b/;
const LABEL_RE = /\bplace\s*[:=]\s*([^.;\n]+)/;
const LEAD_RE = /^\s*(?:in|at|on|inside|outside|by|along)\s+(?!(?:the\s+)?(?:left|right|middle|centre|center|top|bottom|front|back)\b)([^:;.,\n]+)/;
const COUNTS: Record<string, number> = { two: 2, three: 3, four: 4, '2': 2, '3': 3, '4': 4 };

/** Blank a matched span (same length, so later indices still hold). */
const blank = (t: string, at: number, length: number) => t.slice(0, at) + ' '.repeat(length) + t.slice(at + length);

function mentionRe(bodies: string[]): RegExp {
  const hexes = Object.keys(HEX_BODY).map(esc).join('|');
  return new RegExp(
    `(?:\\b(a|an|another|one|the|second|third|fourth|other)\\s+)?(?:\\b(two|three|four|2|3|4)\\s+)?(?:\\b(${bodies.map(esc).join('|')})\\b|(${hexes}))((?:[\\s-]+(?!critters?\\b)[#\\w-]+){0,2}?)[\\s-]+critters?\\b`,
    'g',
  );
}

const placeIn = (clause: string): ScenePlace | null => {
  for (const [word, place] of PLACE_WORDS) if (wordAt(clause, word) >= 0 && !(word === 'square' && /\bsquare[\s-]+(?:panel|frame|shape|format|crop)\b/.test(clause))) return place;
  return null;
};
const fixturesIn = (text: string): RoomFixture[] => {
  const found = FIXTURE_WORDS.map(([word, f]) => ({ f, at: wordAt(text, word) })).filter((x) => x.at >= 0);
  return [...new Set(found.sort((a, b) => a.at - b.at).map((x) => x.f))];
};
const sideOf = (t: string): Side | null => {
  const not = '(?!\\s+(?:hand|arm|foot|leg|eye|side of (?:its|his|her|the) (?:face|body)))';
  const hits: { side: Side; at: number }[] = [];
  const find = (re: RegExp, side: Side) => {
    const m = re.exec(t);
    if (m) hits.push({ side, at: m.index });
  };
  find(new RegExp(`\\b(?:on|at|to|in)\\s+the\\s+(?:far\\s+)?left${not}\\b|\\bleft[\\s-]+(?:side|of\\s+the\\s+(?:frame|scene|picture))\\b|\\bfar\\s+left\\b|\\bstands?\\s+(?:on\\s+the\\s+)?left\\b`), 'left');
  find(new RegExp(`\\b(?:on|at|to|in)\\s+the\\s+(?:far\\s+)?right${not}\\b|\\bright[\\s-]+(?:side|of\\s+the\\s+(?:frame|scene|picture))\\b|\\bfar\\s+right\\b|\\bstands?\\s+(?:on\\s+the\\s+)?right\\b`), 'right');
  find(/\b(?:in|at)\s+the\s+(?:middle|centre|center)\b|\bcent(?:re|er)\s+stage\b|\bbetween\b/, 'middle');
  return hits.sort((a, b) => a.at - b.at)[0]?.side ?? null;
};
const depthOf = (t: string): Depth | null => {
  const back = /\b(?:at|in)\s+the\s+back(?:ground)?\b|\bfurther\s+back\b|\bbehind\b/.exec(t);
  const front = /\bin\s+front\b|\bin\s+the\s+foreground\b|\bat\s+the\s+front\b|\bnearest\b|\bclosest\b/.exec(t);
  if (back && (!front || back.index < front.index)) return 'back';
  return front ? 'front' : null;
};

/** Read one line (a row's how or a frame's element line) in the scene grammar critterCard() teaches. */
export function readSceneLine(text: string, w: Pick<KitWords, 'bodies' | 'moods' | 'arms' | 'props'>): SceneLine {
  let t = ` ${String(text ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ')} `;
  const notes: string[] = [];
  // the shape and room for words: once each, anywhere on the line
  const sm = SHAPE_RE.exec(t);
  const shape = sm ? ((sm[1] ?? sm[2] ?? sm[3]) as SceneShape) : null;
  if (sm) t = blank(t, sm.index, sm[0].length);
  const wm = WORDS_RE.exec(t);
  const words = wm ? (wm[1] as WordsRoom) : null;
  if (wm) t = blank(t, wm.index, wm[0].length);
  // the place: a labelled "Place: …", else a leading "In/At/On … " clause, else a place word after a preposition anywhere
  const mentions = mentionRe(w.bodies);
  let clause: string | null = null;
  const lm = LABEL_RE.exec(t);
  if (lm) {
    clause = lm[1]!;
    t = blank(t, lm.index, lm[0].length);
  } else {
    const lead = LEAD_RE.exec(t);
    if (lead) {
      mentions.lastIndex = 0;
      const inner = mentions.exec(lead[1]!);
      clause = inner ? lead[1]!.slice(0, inner.index) : lead[1]!;
      const at = lead.index + lead[0].indexOf(lead[1]!);
      t = blank(t, at, clause.length);
    }
  }
  let place: ScenePlace | null = null;
  let unknownPlace: string | null = null;
  if (clause !== null) {
    place = placeIn(clause);
    if (!place) {
      const named = clause.split(/\bwith\b/)[0]!.replace(/^\s*(?:the|a|an|some|our|its)\s+/, '').trim();
      if (named) unknownPlace = named;
    }
  } else {
    const alt = PLACE_WORDS.map(([word]) => esc(word)).join('|');
    const sm2 = new RegExp(`\\b(?:in|at|on|by|along|outside|across|beside|near|onto|down)\\s+(?:a|an|the)\\s+(?:[a-z-]+\\s+)?(${alt})\\b`).exec(t);
    if (sm2) place = placeIn(sm2[1]!);
  }
  const fixtures = fixturesIn(clause ?? t);
  // the critters: each starts at a body word followed by "critter"; "the" names one already named
  mentions.lastIndex = 0;
  const found = [...t.matchAll(mentions)];
  const critters: (SceneCritter & { text: string })[] = [];
  const pre = found.length ? t.slice(0, found[0]!.index) : t;
  const shared = critterPose(pre, w);
  found.forEach((m, i) => {
    const end = i + 1 < found.length ? found[i + 1]!.index : t.length;
    const seg = t.slice(m.index! + m[0].length, end);
    const body = m[3] ?? HEX_BODY[m[4] ?? ''] ?? critterBody(m[5] ?? '', w) ?? 'ink';
    const article = m[1] ?? '';
    const count = COUNTS[m[2] ?? ''] ?? 1;
    const same = (article === 'the' || article === '') && count === 1 ? critters.find((c) => c.body === body) : undefined;
    if (same) {
      same.text += ` ${seg}`;
      return;
    }
    for (let k = 0; k < count; k++) critters.push({ body, opts: {}, said: [], side: null, depth: null, text: seg });
  });
  const list: SceneCritter[] = critters.map((c) => {
    const pose = critterPose(c.text, w);
    return { body: c.body, opts: { ...shared.opts, ...pose.opts }, said: pose.said.length ? pose.said : shared.said, side: sideOf(c.text), depth: depthOf(c.text) };
  });
  if (list.length > MAX_SCENE_CRITTERS) notes.push(`the line names ${list.length} critters; a scene holds ${MAX_SCENE_CRITTERS}, so the first ${MAX_SCENE_CRITTERS} are drawn`);
  return {
    place,
    unknownPlace,
    fixtures,
    critters: list.slice(0, MAX_SCENE_CRITTERS),
    pose: found.length ? { opts: {}, said: [] } : critterPose(t, w),
    shape,
    words,
    notes,
  };
}

/** One scene, everything decided: what drawCritterScene() draws. */
export interface ScenePlan {
  place: ScenePlace;
  fixtures: RoomFixture[];
  critters: SceneCritter[];
  shape: SceneShape;
  words: WordsRoom | null;
  notes: string[];
}

/**
 * A frame's scene: its line over the row's how (`base`). The line's critters, or else the how's
 * critters posed by the line, or else `bodies` (the first frame line that names any) posed by the
 * line; its place, fixtures, shape and room for words, else the how's, else the defaults. Null when
 * nothing names a body.
 */
export function planScene(base: SceneLine, line: SceneLine | null, bodies: string[] = []): ScenePlan | null {
  const pose = line?.pose ?? { opts: {}, said: [] };
  const unused = [...base.critters];
  let critters: SceneCritter[];
  if (line?.critters.length) {
    critters = line.critters.map((c) => {
      const i = unused.findIndex((b) => b.body === c.body);
      const under = i >= 0 ? unused.splice(i, 1)[0]! : null;
      return under ? { ...c, opts: { ...under.opts, ...c.opts }, said: c.said.length ? c.said : under.said, side: c.side ?? under.side, depth: c.depth ?? under.depth } : c;
    });
  } else if (base.critters.length) {
    critters = base.critters.map((c) => ({ ...c, opts: { ...c.opts, ...pose.opts }, said: pose.said.length ? pose.said : c.said }));
  } else {
    critters = bodies.slice(0, MAX_SCENE_CRITTERS).map((body) => ({ body, opts: { ...base.pose.opts, ...pose.opts }, said: pose.said.length ? pose.said : base.pose.said, side: null, depth: null }));
  }
  if (!critters.length) return null;
  const notes = [...base.notes, ...(line?.notes ?? [])];
  const named = line && (line.place || line.unknownPlace) ? line : base;
  const place = named.place ?? DEFAULT_PLACE;
  if (!named.place && named.unknownPlace) notes.push(`the kit draws no "${named.unknownPlace}", so the scene is the room`);
  const fixtures = line && (line.place || line.unknownPlace || line.fixtures.length) ? line.fixtures : base.fixtures;
  if (place !== 'room' && fixtures.length) notes.push(`${fixtures.join(', ')} ${fixtures.length > 1 ? 'are' : 'is'} for the room, so the ${place} shows its own fixtures`);
  return {
    place,
    fixtures: place === 'room' ? fixtures : [],
    critters,
    shape: line?.shape ?? base.shape ?? 'full',
    words: line?.words ?? base.words ?? null,
    notes,
  };
}

// ---------- drawing a scene ----------

/** Focal length in px: set.js frontCamera's long lens (fov 40 over 1920 px), so the front-on room reads flat as the look note draws it. */
const FOCAL_PX = 2637;
/** The lens height over the ground, cm: looking a little down on the cast, the floor in perspective. */
const EYE_ROOM = 160;
const EYE_OUT = 150;
/** How far behind the cast the room's back wall stands, cm. */
const WALL_GAP = 160;
/** Where the critters stand in each exterior: the kit's own spot, and a nudge (cm) off it. */
const EXTERIOR_STAGE: Record<SceneExterior, { spot: string; nudge: Vec3 }> = {
  street: { spot: 'crossing', nudge: [0, 0, 0] },
  shopfront: { spot: 'pavement', nudge: [0, 60, 0] },
  park: { spot: 'lawn', nudge: [-300, 0, 0] },
  road: { spot: 'road', nudge: [110, 0, 0] },
  plaza: { spot: 'center', nudge: [0, 0, 0] },
  rooftop: { spot: 'center', nudge: [60, 0, 0] },
  dock: { spot: 'edge', nudge: [0, -30, 0] },
};
/** A critter's body height as a share of the frame's width, by how many critters share the scene (capped by the stage area). */
const CRITTER_SHARE = [0, 0.32, 0.27, 0.23, 0.2];
/** When a named piece of the room does not fit, the cast steps back to these shares of its size before the piece is left out. */
const STEP_BACK = [0.86, 0.74];
/** cm between two critters' reach boxes. */
const CRITTER_GAP_CM = 16;
const DEPTH_CM: Record<Depth, number> = { front: -55, back: 95 };

/** A wall, ceiling or floor piece of the room: its depth, and the sizes (cm) and heights off the floor it may take, largest first. */
const PIECES: Record<Exclude<RoomFixture, 'rug'>, { on: 'wall' | 'ceiling' | 'floor'; d: number; sizes: { w: number; h: number; z: number[]; levels?: number }[] }> = {
  window: { on: 'wall', d: 0, sizes: [{ w: 100, h: 112, z: [112, 96] }, { w: 76, h: 84, z: [104, 92] }] },
  picture: { on: 'wall', d: 0, sizes: [{ w: 58, h: 44, z: [128, 110, 88] }, { w: 44, h: 34, z: [104, 92] }] },
  board: { on: 'wall', d: 0, sizes: [{ w: 124, h: 78, z: [108, 94] }, { w: 92, h: 58, z: [100, 90] }] },
  screen: { on: 'wall', d: 0, sizes: [{ w: 100, h: 60, z: [116, 100] }, { w: 76, h: 46, z: [100, 90] }] },
  lamp: { on: 'ceiling', d: 36, sizes: [{ w: 36, h: 0, z: [184, 204] }] },
  shelf: { on: 'floor', d: 32, sizes: [{ w: 100, h: 172, z: [0], levels: 4 }, { w: 100, h: 120, z: [0], levels: 3 }, { w: 84, h: 84, z: [0], levels: 2 }] },
  desk: { on: 'floor', d: 60, sizes: [{ w: 120, h: 75, z: [0] }, { w: 96, h: 75, z: [0] }] },
  chair: { on: 'floor', d: 46, sizes: [{ w: 46, h: 86, z: [0] }] },
  plant: { on: 'floor', d: 56, sizes: [{ w: 56, h: 66, z: [0] }] },
};
/** Screen x of a piece's centre, in the order tried (shares of the width). */
const PIECE_XS = [0.5, 0.2, 0.8, 0.33, 0.67, 0.1, 0.9];

const union = (boxes: Box[]): Box => [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const grow = (b: Box, m: number): Box => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const n1 = (v: number) => Math.round(v * 10) / 10;

/** A world box's screen box through the lens, or null when any corner is behind the lens. */
function boxOnScreen(P: Lens, lo: Vec3, hi: Vec3): Box | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
    const q = P(x, y, z);
    if (q[2] <= P.near + 1) return null;
    xs.push(q[0]);
    ys.push(q[1]);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** A piece of the room where it will stand: world spot and size (cm), and its screen box. */
interface PieceSpot {
  f: Exclude<RoomFixture, 'rug'>;
  x: number;
  y0: number;
  z: number;
  w: number;
  h: number;
  d: number;
  levels: number;
  sb: Box;
}

/**
 * Where each named piece of the room goes: the first size, height and spot (centre, then the
 * sides) where it stays clear of the cast, of the band kept for words and of the pieces already placed.
 */
function placePieces(P: Lens, o: { camX: number; camY: number; back: number; wallH: number; W: number; H: number; fixtures: RoomFixture[]; clear: Box[]; wordsBand: Box | null }): { spots: PieceSpot[]; dropped: RoomFixture[] } {
  const { W, H, clear, wordsBand } = o;
  const spots: PieceSpot[] = [];
  const dropped: RoomFixture[] = [];
  const fits = (sb: Box, floor: boolean) => {
    const inX = (Math.min(sb[2], W) - Math.max(sb[0], 0)) / Math.max(1, sb[2] - sb[0]);
    const inside = floor ? inX >= 0.75 && sb[3] <= H : sb[0] >= 0.02 * W && sb[2] <= 0.98 * W && sb[1] >= 0.015 * H && sb[3] <= H;
    return inside && !clear.some((c) => overlaps(sb, c)) && !(wordsBand && overlaps(sb, wordsBand)) && !spots.some((t) => overlaps(sb, grow(t.sb, 12)));
  };
  for (const f of o.fixtures) {
    if (f === 'rug') continue;
    const pc = PIECES[f];
    const y0 = pc.on === 'wall' ? o.back : pc.on === 'ceiling' ? o.back - 40 - pc.d / 2 : o.back - pc.d - 2;
    const k = FOCAL_PX / (y0 + pc.d / 2 - o.camY);
    let spot: PieceSpot | null = null;
    search: for (const v of pc.sizes) {
      for (const z of v.z) {
        for (const fx of PIECE_XS) {
          const x = o.camX + (fx * W - W / 2) / k - v.w / 2;
          // a lamp is its cord from the ceiling down to the shade just under z
          const sb = boxOnScreen(P, [x, y0, pc.on === 'ceiling' ? z - 20 : z], [x + v.w, y0 + Math.max(1, pc.d), pc.on === 'ceiling' ? o.wallH : z + v.h]);
          if (sb && fits(pc.on === 'ceiling' ? [sb[0], Math.max(0, sb[1]), sb[2], sb[3]] : sb, pc.on === 'floor')) {
            spot = { f, x, y0, z, w: v.w, h: v.h, d: pc.d, levels: v.levels ?? 0, sb };
            break search;
          }
        }
      }
    }
    if (spot) spots.push(spot);
    else dropped.push(f);
  }
  return { spots, dropped };
}

/** One critter as staged: its words, its world spot and its reach box at scale 1 (px from its feet). */
interface Staged {
  c: SceneCritter;
  opts: Record<string, unknown>;
  x: number;
  dy: number;
  r1: Box;
}

/** A drawn scene: the SVG (ground and world), its size, and where each critter landed. */
export interface SceneDrawing {
  svg: string;
  width: number;
  height: number;
  /** Each critter's body box and whole reach (hands, held prop), screen px. */
  critters: { body: string; box: Box; reach: Box }[];
  /** The room's fixtures drawn, and the band kept for words (screen px), if any. */
  fixtures: RoomFixture[];
  wordsBand: Box | null;
  notes: string[];
}

/**
 * The scene as SVG: the place built by the kit's set builder (the front-on room, or an exterior),
 * the critters standing in it through a level, front-on lens framed so every critter is whole
 * (and out of the band kept for words), lit by the kit's rig, each grounded by its contact shadow.
 */
export function drawCritterScene(kit: SceneKit, plan: ScenePlan): SceneDrawing {
  const { lens: K, set: S, draw: Dr, drawn: Dn, cast: C } = kit;
  const { w: W, h: H } = SCENE_SHAPES[plan.shape];
  const notes: string[] = [];
  const outdoor = plan.place === 'room' ? null : plan.place;
  const groundName = outdoor ? 'paper' : 'room';
  const cm = C.CRITTER_CM ?? 72;
  const px = C.CRITTER_PX ?? 142;
  const fov = (2 * Math.atan(H / 2 / FOCAL_PX) * 180) / Math.PI;

  // the ground under everything (the room's paper and faint grid, or the studio paper outdoors)
  Dr.scope('wcg-', groundName);
  const groundSvg = Dr.defs() + Dr.ground(groundName);
  Dr.scope('wcs-', groundName);

  // where the cast stands: the room's floor, or the exterior's own spot (read from the kit)
  let stage: Vec3 = [0, 0, 0];
  if (outdoor) {
    const probe = K.lens({ pos: [0, -800, 150], target: [0, 1000, 150], fov, w: W, h: H });
    const spots = S.setBuilder(probe, K.rig(probe, { mood: 'day' })).exterior(outdoor, { seed: 1 }).spots;
    const st = EXTERIOR_STAGE[outdoor];
    const at = spots[st.spot] ?? [0, 300, 0];
    stage = [at[0] + st.nudge[0], at[1] + st.nudge[1], at[2] + st.nudge[2]];
  }
  const zg = stage[2];
  const eye = zg + (outdoor ? (plan.words === 'top' ? EYE_OUT - 30 : EYE_OUT) : EYE_ROOM);

  // the cast at scale 1: each one's reach (hands, prop) from its feet, from the kit itself
  const P0 = K.lens({ pos: [0, -1000, 40], target: [0, 1000, 40], fov, w: W, h: H });
  const order: Record<Side, number> = { left: 0, middle: 1, right: 2 };
  const cast = plan.critters
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.side ? order[a.c.side] : 1) - (b.c.side ? order[b.c.side] : 1) || a.i - b.i)
    .map(({ c, i }): Staged => {
      const opts: Record<string, unknown> = { ...c.opts, body: c.body, who: `critter-${i + 1}` };
      const d = K.critterAt(P0, 0, 0, 0, opts, null);
      const r1: Box = [(d.reach[0] - d.feet[0]) / d.s, (d.reach[1] - d.feet[1]) / d.s, (d.reach[2] - d.feet[0]) / d.s, (d.reach[3] - d.feet[1]) / d.s];
      return { c, opts, x: 0, dy: c.depth ? DEPTH_CM[c.depth] : 0, r1 };
    });
  // side by side, reach boxes CRITTER_GAP_CM apart (in world cm), the group centred on the stage
  const cmPerPx = cm / px;
  const space = (extra: number) => {
    let x = 0;
    cast.forEach((s, i) => {
      if (i) x += (cast[i - 1]!.r1[2] - s.r1[0]) * cmPerPx + CRITTER_GAP_CM + extra;
      s.x = x;
    });
    const mid = (cast[0]!.x + cast[0]!.r1[0] * cmPerPx + cast[cast.length - 1]!.x + cast[cast.length - 1]!.r1[2] * cmPerPx) / 2;
    for (const s of cast) s.x += stage[0] - mid;
  };

  // the stage area: inside side margins, under the band kept for words (or above it)
  const sideM = 0.06 * W;
  const top = plan.words === 'top' ? WORDS_SHARE * H + 0.02 * H : 0.06 * H;
  const bottom = plan.words === 'bottom' ? (1 - WORDS_SHARE) * H - 0.02 * H : 0.93 * H;
  const sides = new Set(plan.critters.map((c) => c.side));
  const wantX = sides.size === 1 && sides.has('left') ? 0.38 * W : sides.size === 1 && sides.has('right') ? 0.62 * W : 0.5 * W;
  const tall = Math.min((CRITTER_SHARE[cast.length] ?? 0.2) * W, 0.6 * (bottom - top));
  const back = stage[1] + Math.max(WALL_GAP, ...cast.map((s) => s.dy + 70));
  const wordsBand: Box | null = plan.words === 'top' ? [0, 0, W, WORDS_SHARE * H] : plan.words === 'bottom' ? [0, (1 - WORDS_SHARE) * H, W, H] : null;

  // the lens: level and front-on (verticals stay vertical, the vanishing point on the centre
  // line), as close as the stage area allows; shifted (cy) so the front feet sit on its bottom
  const solve = (want: number, wx: number) => {
    let k = want / cm;
    for (let i = 0; i < 40; i++) {
      const D = FOCAL_PX / k;
      const boxesAt = (camX: number, cy: number): Box[] =>
        cast.map((s) => {
          const ki = FOCAL_PX / (D + s.dy);
          const si = (ki * cm) / px;
          const X = W / 2 + (s.x - camX) * ki;
          const Y = cy + (eye - zg) * ki;
          return [X + s.r1[0] * si, Y + s.r1[1] * si, X + s.r1[2] * si, Y + s.r1[3] * si];
        });
      const cy = bottom - Math.max(...boxesAt(stage[0], 0).map((b) => b[3]));
      let u = union(boxesAt(stage[0], cy));
      const shift = Math.min(Math.max(wx - (u[0] + u[2]) / 2, sideM - u[0]), W - sideM - u[2]);
      const camX = stage[0] - shift / k;
      const boxes = boxesAt(camX, cy);
      u = union(boxes);
      const fitsW = u[0] >= sideM - 1 && u[2] <= W - sideM + 1;
      const fitsH = u[1] >= top - 1;
      if (fitsW && fitsH) return { k, D, camX, cy, boxes };
      const f = Math.min(fitsW ? 1 : (W - 2 * sideM) / (u[2] - u[0]), fitsH ? 1 : (bottom - top) / Math.max(1, bottom - u[1]));
      k *= Math.min(0.985, f);
    }
    throw new Error('the cast does not fit the frame');
  };
  /** The scene framed for critters `want` px tall, centred on `wx`: the lens, the cast drawn through it, and where the room's pieces go. */
  const layout = (want: number, wx: number) => {
    space(0);
    let fit = solve(want, wx);
    for (let extra = 20; extra <= 80; extra += 20) {
      if (!fit.boxes.some((a, i) => fit.boxes.some((b, j) => j > i && overlaps(a, b)))) break;
      space(extra);
      fit = solve(want, wx);
    }
    const { D, camX, cy } = fit;
    const camY = stage[1] - D;
    const P = K.lens({ pos: [camX, camY, eye], target: [camX, camY + 4000, eye], fov, w: W, h: H, cx: W / 2, cy });
    const R = outdoor ? K.rig(P, { mood: 'day' }) : K.rig(P);
    // the critters, standing in the place, lit and grounded by the kit
    const drawnCast = cast.map((s) => {
      const d = K.critterAt(P, s.x, stage[1] + s.dy, zg, s.opts, R);
      return { s, x: s.x, d, item: { svg: d.svg, at: [s.x, stage[1] + s.dy, zg + cm / 2] as Vec3, id: String(s.opts.who) } };
    });
    const clear = drawnCast.map((c) => grow(c.d.reach, 0.025 * W));
    // the room's wall tall enough to reach the frame's top at the wall's distance
    const kw = FOCAL_PX / (back - camY);
    const wallH = Math.max(270, Math.ceil(eye + cy / kw + 40));
    const pieces = outdoor ? { spots: [] as PieceSpot[], dropped: [] as RoomFixture[] } : placePieces(P, { camX, camY, back, wallH, W, H, fixtures: plan.fixtures, clear, wordsBand });
    return { camX, camY, P, R, drawnCast, clear, kw, wallH, ...pieces };
  };
  // a named piece that does not fit beside the cast: the cast moves to one side, then steps back
  // (smaller), before the piece is left out
  let L = layout(tall, wantX);
  const pins = wantX > 0.5 * W ? [W, 0] : [0, W];
  const tries = [1, ...STEP_BACK].flatMap((f) => (f === 1 ? pins : [wantX, ...pins]).map((x) => [f * tall, x] as const));
  for (const [want, x] of tries) {
    if (!L.dropped.length) break;
    const next = layout(want, x);
    if (next.dropped.length < L.dropped.length) L = next;
  }
  const { camX, camY, P, R, drawnCast, clear, kw, wallH } = L;
  for (const c of drawnCast) c.s.x = c.x;

  const env: SceneItem[] = [];
  const items: SceneItem[] = drawnCast.map((c) => c.item);
  const placed: RoomFixture[] = [];
  if (outdoor) {
    const B = S.setBuilder(P, R);
    B.exterior(outdoor, { seed: 1, density: 'lived' });
    const built = B.done();
    env.push(...built.env);
    // nothing of the place stands over a critter or fills the lens: the cast reads whole
    for (const it of built.items) {
      const b = K.boundsOf(it, P);
      const sb = b ? boxOnScreen(P, b[0], b[1]) : null;
      if (b && !sb) continue;
      if (sb && clear.some((c) => overlaps(sb, c))) continue;
      if (sb && b && Math.max(b[0][1], b[1][1]) < stage[1] && (Math.min(sb[2], W) - Math.max(sb[0], 0)) * (Math.min(sb[3], H) - Math.max(sb[1], 0)) > 0.12 * W * H) continue;
      items.push(it);
    }
  } else {
    // the room's pieces where placePieces put them
    const windows: Record<string, number>[] = [];
    const pendants: Record<string, number>[] = [];
    const B = S.setBuilder(P, R);
    for (const f of L.dropped) notes.push(`the ${f} did not fit beside the critters${wordsBand ? ' and the room for words' : ''}, so it was left out`);
    for (const { f, x, y0, z, w: pw, h: ph, d: pd, levels } of L.spots) {
      placed.push(f);
      if (f === 'window') windows.push({ x, z, w: pw, h: ph });
      else if (f === 'lamp') pendants.push({ x: x + pw / 2, z });
      else if (f === 'picture' || f === 'board' || f === 'screen') {
        const kind = f === 'picture' ? 'frame' : f;
        B.sign({ a: [x - 500, back], b: [x + 500, back], n: [0, -1, 0], s: 500, z, w: pw, h: ph, kind, show: f === 'picture' ? 'map' : f === 'board' ? 'board' : 'lines', env: true });
      } else if (f === 'shelf') B.shelving({ at: [x, y0], facing: '-y', len: pw, depth: pd, h: ph, levels, contents: 'books', seed: 3 });
      else if (f === 'desk') B.desk({ at: [x, y0], facing: '-y', size: [pw, pd, ph] });
      else if (f === 'chair') B.chair({ at: [x, y0], facing: '-y', w: pw });
      else if (f === 'plant') items.push(Dn.drawnAt(P, 'plant', x + pw / 2, y0 + pd / 2, 0, { id: 'plant' }));
    }
    const rug = plan.fixtures.includes('rug')
      ? { x: [Math.min(...cast.map((s) => s.x)) - 75, Math.max(...cast.map((s) => s.x)) + 75], y: [stage[1] + Math.min(...cast.map((s) => s.dy)) - 45, stage[1] + Math.max(...cast.map((s) => s.dy)) + 70] }
      : null;
    if (rug) placed.push('rug');
    // the room wide enough that its wall and floor fill the frame at the wall's distance
    const half = Math.abs(camX) + W / 2 / kw + 160;
    env.push(...S.frontRoom(P, R, { back, x: [-half, half], near: camY - 50, h: wallH, windows, rug, pendants, mood: 'day' }).env);
    const built = B.done();
    env.push(...built.env);
    items.push(...built.items);
  }
  const world = K.render(P, { env, items });

  const critters = drawnCast.map((c) => ({ body: c.s.c.body, box: c.d.box.map(n1) as Box, reach: c.d.reach.map(n1) as Box }));
  for (const c of critters) {
    const r = c.reach;
    if (r[0] < 0 || r[1] < 0 || r[2] > W || r[3] > H) notes.push(`the ${c.body} critter runs off the frame`);
  }
  return { svg: groundSvg + world, width: W, height: H, critters, fixtures: placed, wordsBand, notes };
}

/** A drawn scene as an opaque PNG at its own size. */
export async function renderSceneSvg(browser: Browser, scene: Pick<SceneDrawing, 'svg' | 'width' | 'height'>, dest: string): Promise<void> {
  const { width: W, height: H } = scene;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  try {
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#FFFFFF}svg{display:block}</style></head><body><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${scene.svg}</svg></body></html>`,
    );
    await page.screenshot({ path: dest, clip: { x: 0, y: 0, width: W, height: H }, omitBackground: false });
  } finally {
    await page.close().catch(() => undefined);
  }
}

// ---------- the scenes ----------

const errLine = (err: unknown) => (err instanceof Error ? err.message.split('\n')[0]! : String(err));
const SIDE_WORDS: Record<Side, string> = { left: 'on the left', middle: 'in the middle', right: 'on the right' };

/** The note's words for a scene. */
function sceneSaid(plan: ScenePlan, drawing: SceneDrawing): string {
  const place = plan.place === 'room' ? `the room${drawing.fixtures.length ? ` with ${drawing.fixtures.map((f) => `a ${f}`).join(', ')}` : ''}` : `the ${plan.place}`;
  const cast = plan.critters.map((c) => `${c.body} critter${c.side || plan.critters.length > 1 ? ` ${SIDE_WORDS[c.side ?? 'middle']}` : ''}${c.depth ? `, ${c.depth === 'front' ? 'in front' : 'at the back'}` : ''}${c.said.length ? `: ${c.said.join(', ')}` : ''}`);
  const words = plan.words ? `; room for words ${plan.words === 'top' ? 'on top' : 'at the bottom'} (no critter or fixture in that ${Math.round(WORDS_SHARE * 100)}%)` : '';
  return `${place}; ${cast.join('; ')}${words}`;
}

/**
 * One finished scene per frame the row's element appears on (MadeAsset.frame set), or one (frame
 * null) when the element is on no frame. Frames whose scenes are the same share one file.
 */
export async function critterStills(o: { root: string; outDir: string; browser: () => Promise<Browser>; row: AssetRow; charter: Charter }): Promise<MadeAsset[]> {
  const { row } = o;
  let kit: SceneKit;
  try {
    kit = await loadSceneKit(o.root);
  } catch (err) {
    return [fallbackAsset(row, `the world kit could not be loaded (${errLine(err)})`)];
  }
  const w = kitWords(kit.cast);
  const base = readSceneLine(row.how, w);
  const frames = o.charter.frames.frames.flatMap((f) => {
    const el = f.elements.find((e) => e.name === row.element);
    return el ? [{ n: f.n as number | null, line: readSceneLine(el.what, w) as SceneLine | null }] : [];
  });
  const bodies = frames.find((f) => f.line?.critters.length)?.line?.critters.map((c) => c.body) ?? [];
  const todo = frames.length ? frames : [{ n: null, line: null }];
  if (!planScene(base, todo[0]!.line, bodies)) return [fallbackAsset(row, `the row names no critter body (${w.bodies.join(', ')}), so no scene was drawn`)];
  const dir = path.join(o.outDir, 'assets');
  await mkdir(dir, { recursive: true });
  const byScene = new Map<string, { file: string; width: number | null; height: number | null; said: string; notes: string[] }>();
  const out: MadeAsset[] = [];
  for (const f of todo) {
    const plan = planScene(base, f.line, bodies);
    if (!plan) {
      out.push({ ...fallbackAsset(row, `frame ${f.n}'s line names no critter body, so no scene was drawn`), frame: f.n });
      continue;
    }
    const key = JSON.stringify(plan);
    let scene = byScene.get(key);
    if (!scene) {
      let drawing: SceneDrawing;
      try {
        drawing = drawCritterScene(kit, plan);
      } catch (err) {
        out.push({ ...fallbackAsset(row, `the kit could not draw the scene${f.n ? ` on frame ${f.n}` : ''} (${errLine(err)})`), frame: f.n });
        continue;
      }
      const file = path.join(dir, `${safeName(row.element)}${f.n ? `-f${f.n}` : ''}.png`);
      try {
        await renderSceneSvg(await o.browser(), drawing, file);
      } catch (err) {
        out.push({ ...fallbackAsset(row, `the critter scene${f.n ? ` for frame ${f.n}` : ''} did not render (${errLine(err)})`), frame: f.n });
        continue;
      }
      const size = imageSize(await readFile(file), '.png');
      scene = { file, width: size?.width ?? drawing.width, height: size?.height ?? drawing.height, said: sceneSaid(plan, drawing), notes: [...plan.notes, ...drawing.notes] };
      byScene.set(key, scene);
    }
    const posed = f.line ? f.line.critters.some((c) => c.said.length) || f.line.pose.said.length > 0 : true;
    const { file, width, height } = scene;
    const shape = SCENE_SHAPES[plan.shape];
    out.push({
      element: row.element,
      tool: row.tool,
      status: 'ready',
      file,
      width,
      height,
      note: `critter scene from the world kit, an opaque ${shape.w}×${shape.h} picture (${shape.words}) to set as a whole picture, never cut out${f.n ? `, frame ${f.n}` : ''}: ${scene.said}${scene.notes.length ? `. Note: ${[...new Set(scene.notes)].join('; ')}` : ''}${f.n && !posed ? " (the frame's line names no pose in the kit's words)" : ''}`,
      frame: f.n,
      source: null,
      costUsd: 0,
    });
  }
  return out;
}
