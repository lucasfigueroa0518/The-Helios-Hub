/**
 * Code checks on submit_charter (generator-contract.md §4, build-2-contract.md §4). The tool schema
 * sketches the shape; these check the true binary rules a schema can't: line lengths, caps, frame
 * numbering, names that exist, the hook's place, one carry per factor we keep or translate, material
 * and look ids, asset coverage and blend inputs, check prefixes, fact numbers and the change note's
 * bookkeeping. Meaning stays with the model. Every problem says exactly what to fix; the list goes
 * back to the model through the tool loop.
 *
 * Input keys are snake_case (submitCharterTool); the result is the camelCase CharterDraft.
 */
import { LOOKS, toolNamesFor } from '@/lib/capabilities';
import { hookParts } from '@/lib/wild-card/ideator/hook';
import type { Check } from '@/lib/wild-card/ideator/loop';
import { MAKEABLE_TOOLS, type Brief, type PostFormat } from '@/lib/wild-card/ideator/types';
import { isHttpUrl } from '@/lib/wild-card/ideator/validate';

import { CRITTER_REFERENCE, critterBodyIn } from './critters';
import { MATERIALS } from './materials';

import {
  CHECK_PREFIX,
  COMPOSER_TOOLS,
  DURABLE_ASSET_TOOL,
  ELEMENT_KINDS,
  JOB_TAGS,
  LIMIT_KINDS,
  MAX_ADDED_FACTS,
  MAX_ASSETS,
  MAX_CHECKS_PER_GROUP,
  MAX_ELEMENTS_PER_FRAME,
  MAX_FALLBACK_MAKES,
  MAX_FRAMES,
  MAX_LIMITS,
  MAX_LIST_LINES,
  MAX_TEXT_ROLES,
  MAX_WORDS_PER_LINE,
  REPLACEABLE,
  WORDS_SOURCES,
  type AssetRow,
  type Carry,
  type ChangeNoteEntry,
  type CharterDraft,
  type Element,
  type ElementKind,
  type FallbackMake,
  type Frame,
  type JobTag,
  type LimitKind,
  type LimitLine,
  type Replaceable,
  type TextRole,
  type WordsSource,
} from './types';

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Raw => (isObject(v) ? v : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Kinds whose element needs an asset row (words and shapes the composer draws; motion is the composer's too). */
export const KINDS_NEEDING_ASSETS: readonly ElementKind[] = ['picture', 'mark', 'sound'];

export interface ValidateCharterOptions {
  /** Look ids direction.looks may name (default: every house look). */
  lookIds?: readonly string[];
  /** Tools an asset row may name (default: every capability plus DURABLE_ASSET_TOOL). */
  toolNames?: readonly string[];
  /** Material ids a carry may name (default: every id in MATERIALS). */
  materialIds?: readonly string[];
}

/** Kinds a blended picture's input may name: a picture or a mark with its own asset row. */
export const INPUT_KINDS: readonly ElementKind[] = ['picture', 'mark'];

class Errors {
  readonly list: string[] = [];
  push(msg: string): void {
    this.list.push(msg);
  }

  /** A required one-line field: non-empty and within the word cap. */
  line(v: unknown, where: string): string {
    const s = str(v);
    if (!s) this.push(`${where} is empty; write one line`);
    else this.words(s, where);
    return s;
  }

  words(s: string, where: string): void {
    const n = wordCount(s);
    if (n > MAX_WORDS_PER_LINE) this.push(`${where} has ${n} words; cut it to ${MAX_WORDS_PER_LINE} or fewer (one idea a line, about 15 words)`);
  }

  /** A plain list of lines: at most `cap` lines, each a non-empty line within the word cap. */
  lines(v: unknown, where: string, cap: number, prefix?: string): string[] {
    const raw = arr(v);
    if (!Array.isArray(v)) this.push(`${where} is missing; send a list of lines`);
    if (raw.length > cap) this.push(`${where} has ${raw.length} lines; keep at most ${cap}, dropping the ones that add least`);
    return raw.map((item, i) => {
      const at = `${where} line ${i + 1}`;
      const s = this.line(item, at);
      if (s && prefix && !s.startsWith(prefix)) this.push(`${at} must start "${prefix}"; rewrite it as "${prefix}…"`);
      return s;
    });
  }

  /** A nullable one-line field that must be null (`because` says why). */
  mustBeNull(v: unknown, where: string, because: string): void {
    if (v !== null && v !== undefined) this.push(`${where} must be null ${because}`);
  }
}

function parseElement(v: unknown, where: string, e: Errors): Element {
  const r = obj(v);
  if (!isObject(v)) e.push(`${where} is not an object`);
  const name = str(r.name);
  if (!name) e.push(`${where} has no name; give it a short name used the same way in every section`);
  else e.words(name, `${where} name`);
  const label = name ? `${where} ("${name}")` : where;
  const kindRaw = str(r.kind);
  const kind = (ELEMENT_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as ElementKind) : null;
  if (!kind) e.push(`${label} kind "${kindRaw}" is not one of: ${ELEMENT_KINDS.join(', ')}`);
  const tags: JobTag[] = [];
  for (const t of arr(r.tags)) {
    const tag = str(t);
    if (!(JOB_TAGS as readonly string[]).includes(tag)) e.push(`${label} tag "${tag}" is not one of: ${JOB_TAGS.join(', ')}`);
    else if (!tags.includes(tag as JobTag)) tags.push(tag as JobTag);
  }
  if (!tags.length) e.push(`${label} has no job tag; give it at least one of ${JOB_TAGS.join(', ')}, or drop the element`);
  const what = e.line(r.what, `${label} what`);

  let text: WordsSource | null = null;
  let says: string | null = null;
  let room: string | null = null;
  if (kind === 'words') {
    const t = str(r.text);
    if (!(WORDS_SOURCES as readonly string[]).includes(t)) {
      e.push(`${label} is a words element, so text must be "hook" (a part of the hook, verbatim, on frame 1) or "write" (the writing node writes it)`);
    } else text = t as WordsSource;
    if (text === 'write') {
      if (r.says === null || r.says === undefined || !str(r.says)) e.push(`${label} has text "write", so says needs one line: what these words must get across`);
      else says = e.line(r.says, `${label} says`);
      if (r.room === null || r.room === undefined || !str(r.room)) e.push(`${label} has text "write", so room needs one line: the room the words have`);
      else room = e.line(r.room, `${label} room`);
    } else if (text === 'hook') {
      e.mustBeNull(r.says, `${label} says`, 'when text is "hook": the hook is used verbatim');
      if (r.room === null || r.room === undefined || !str(r.room)) e.push(`${label} carries the hook, so room needs one line: the room the hook has`);
      else room = e.line(r.room, `${label} room`);
    }
  } else if (kind) {
    const because = `for a ${kind} element; only words elements have text, says and room`;
    e.mustBeNull(r.text, `${label} text`, because);
    e.mustBeNull(r.says, `${label} says`, because);
    e.mustBeNull(r.room, `${label} room`, because);
  }
  return { name, kind: kind ?? 'words', tags, what, text, says, room };
}

function parseFrames(v: unknown, format: PostFormat, hookCount: number, e: Errors): CharterDraft['frames'] {
  const r = obj(v);
  const usesPost = e.line(r.uses_post, 'frames.uses_post');
  const raw = arr(r.frames);
  if (!raw.length) e.push('frames.frames is empty; plan at least one frame');
  if (raw.length > MAX_FRAMES) e.push(`frames.frames has ${raw.length} frames; plan at most ${MAX_FRAMES}`);
  if (format === 'photo' && raw.length !== 1) e.push(`the format is photo, so plan exactly one frame (there are ${raw.length})`);
  if (format === 'carousel' && raw.length < 2) e.push(`the format is carousel, so plan at least two frames (there are ${raw.length})`);

  const frames = raw.map((f, i): Frame => {
    const fr = obj(f);
    const where = `frame ${i + 1}`;
    if (!isObject(f)) e.push(`${where} is not an object`);
    const n = typeof fr.n === 'number' ? fr.n : Number.NaN;
    if (n !== i + 1) e.push(`${where} is numbered ${Number.isNaN(n) ? 'nothing' : n}; number the frames 1 to ${raw.length} in viewing order, with no gaps`);
    const job = e.line(fr.job, `${where} job`);
    let seconds: number | null = null;
    if (format === 'reel') {
      if (typeof fr.seconds !== 'number' || !(fr.seconds > 0)) e.push(`${where} needs seconds (a number above 0): the format is reel, so every beat says how long it holds`);
      else seconds = fr.seconds;
    } else if (fr.seconds !== null && fr.seconds !== undefined) {
      e.push(`${where} seconds must be null: only reel beats have seconds (the format is ${format})`);
    }
    const els = arr(fr.elements);
    if (!els.length) e.push(`${where} has no elements; give it the elements that do its job, or drop the frame`);
    if (els.length > MAX_ELEMENTS_PER_FRAME) e.push(`${where} has ${els.length} elements; keep at most ${MAX_ELEMENTS_PER_FRAME}`);
    const elements = els.map((el, j) => parseElement(el, `${where}, element ${j + 1}`, e));
    return { n: i + 1, job, seconds, elements };
  });

  // One name, one thing. A picture, mark, shape, motion or sound may recur on several frames under
  // its one name (the same thing, one asset); words never recur, since each is its own slot to write.
  const seen = new Map<string, { n: number; kind: string }>();
  for (const f of frames) {
    const inFrame = new Set<string>();
    for (const el of f.elements) {
      if (!el.name) continue;
      const key = el.name.toLowerCase();
      if (inFrame.has(key)) e.push(`frame ${f.n} uses the element name "${el.name}" twice; give each element in a frame its own name`);
      inFrame.add(key);
      const first = seen.get(key);
      if (!first) seen.set(key, { n: f.n, kind: el.kind });
      else if (first.n === f.n) continue;
      else if (el.kind === 'words' || first.kind === 'words') e.push(`the words element name "${el.name}" is used in frame ${first.n} and frame ${f.n}; words never recur, so give each its own name`);
      else if (el.kind !== first.kind) e.push(`"${el.name}" is a ${first.kind} in frame ${first.n} and a ${el.kind} in frame ${f.n}; a recurring element keeps its kind, or gets its own name`);
    }
  }

  // The hook is every word on frame 1 (G44): one words element per part, listed in the hook's order,
  // and no other words there; none when the hook is empty. No later frame carries it.
  const first = frames[0];
  if (first) {
    const carriers = first.elements.filter((el) => el.kind === 'words' && el.text === 'hook');
    for (const el of first.elements) {
      if (el.kind === 'words' && el.text === 'write') e.push(`"${el.name}" in frame 1 has text "write"; frame 1's words are the hook's parts and nothing else, so move it to a later frame or drop it`);
    }
    const plural = (n: number) => (n === 1 ? '' : 's');
    if (hookCount === 0 && carriers.length) e.push(`the hook is empty (the first frame has no words), so frame 1 has no words element; drop ${carriers.map((c) => `"${c.name}"`).join(', ')}`);
    else if (carriers.length !== hookCount) e.push(`the hook has ${hookCount} part${plural(hookCount)}, so frame 1 needs ${hookCount} words element${plural(hookCount)} with text "hook", one per part in the hook's order (it has ${carriers.length})`);
  }
  for (const f of frames.slice(1)) {
    for (const el of f.elements) if (el.kind === 'words' && el.text === 'hook') e.push(`"${el.name}" carries the hook in frame ${f.n}; the hook is the first frame's words, so it goes in frame 1`);
  }
  // No rule puts a call to action on the last frame: it appears on the post only when the inspiring post has one (G21).

  return { usesPost, frames };
}

function parseDirection(v: unknown, lookIds: readonly string[], e: Errors): CharterDraft['direction'] {
  const r = obj(v);
  const usesPost = e.line(r.uses_post, 'direction.uses_post');
  if (r.look !== undefined && r.looks === undefined) e.push('direction.look is now direction.looks: send a list of the look ids the post draws from');
  const looks: string[] = [];
  if (!Array.isArray(r.looks)) e.push('direction.looks is missing; send a list of the look ids the post draws from');
  else {
    for (const l of r.looks) {
      const id = str(l);
      if (!lookIds.includes(id)) e.push(`direction.looks holds "${id}", which is not a look id; use ids from: ${lookIds.join(', ')}`);
      else if (!looks.includes(id)) looks.push(id);
    }
    if (!r.looks.length) e.push('direction.looks is empty; name at least one look the post draws from');
  }
  const color = e.lines(r.color, 'direction.color', MAX_LIST_LINES);
  const space = e.lines(r.space, 'direction.space', MAX_LIST_LINES);
  const rawText = arr(r.text);
  if (rawText.length > MAX_TEXT_ROLES) e.push(`direction.text has ${rawText.length} roles; keep at most ${MAX_TEXT_ROLES}`);
  const text = rawText.map((t, i): TextRole => {
    const tr = obj(t);
    const where = `direction.text row ${i + 1}`;
    return { role: e.line(tr.role, `${where} role`), font: e.line(tr.font, `${where} font`), size: e.line(tr.size, `${where} size`), presence: e.line(tr.presence, `${where} presence`) };
  });
  const rawDurable = arr(r.durable_assets);
  if (rawDurable.length > MAX_LIST_LINES) e.push(`direction.durable_assets has ${rawDurable.length} rows; keep at most ${MAX_LIST_LINES}`);
  const durableAssets = rawDurable.map((d, i) => {
    const dr = obj(d);
    const where = `direction.durable_assets row ${i + 1}`;
    return { asset: e.line(dr.asset, `${where} asset`), use: e.line(dr.use, `${where} use`) };
  });
  const readingOrder = e.lines(r.reading_order, 'direction.reading_order', MAX_LIST_LINES);
  return { usesPost, looks, color, space, text, durableAssets, readingOrder };
}

function parseLimits(v: unknown, e: Errors): CharterDraft['limits'] {
  const r = obj(v);
  const usesPost = e.line(r.uses_post, 'limits.uses_post');
  const raw = arr(r.lines);
  if (raw.length > MAX_LIMITS) e.push(`limits.lines has ${raw.length} limits; keep at most ${MAX_LIMITS}`);
  const lines = raw.map((l, i): LimitLine => {
    const lr = obj(l);
    const where = `limits line ${i + 1}`;
    const kind = str(lr.kind);
    if (!(LIMIT_KINDS as readonly string[]).includes(kind)) e.push(`${where} kind "${kind}" is not one of: ${LIMIT_KINDS.join(', ')}`);
    return { text: e.line(lr.text, `${where} text`), kind: (kind || 'check') as LimitKind };
  });
  return { usesPost, lines };
}

function parseAssets(v: unknown, frames: Frame[], toolNames: readonly string[], e: Errors): CharterDraft['assets'] {
  const r = obj(v);
  const usesPost = e.line(r.uses_post, 'assets.uses_post');
  const raw = arr(r.rows);
  if (raw.length > MAX_ASSETS) e.push(`assets.rows has ${raw.length} rows; keep at most ${MAX_ASSETS}`);
  const elements = new Map(frames.flatMap((f) => f.elements).filter((el) => el.name).map((el) => [el.name.toLowerCase(), el]));
  // G32: a fallback make uses a tool that makes a file: not one the composer draws, not a durable asset.
  const composerNames = new Set(toolNamesFor(COMPOSER_TOOLS));
  const fallbackTools = toolNames.filter((t) => t !== DURABLE_ASSET_TOOL && !composerNames.has(t));
  // G51: a critter scene is drawn from lines that name each critter's body (the row's how, or the element's line on a frame); one naming none could only fall back.
  const critterTools = new Set(toolNamesFor(['explainers-world-kit']));
  const drawsCritters = (t: string, h: string) => critterTools.has(t) || (t === DURABLE_ASSET_TOOL && h.includes(CRITTER_REFERENCE));
  const namesNoBody = (element: string, h: string) =>
    ![h, ...frames.flatMap((f) => f.elements).filter((x) => x.name.toLowerCase() === element.toLowerCase()).map((x) => x.what)].some((l) => critterBodyIn(l));
  const noBody = (at: string, element: string) => `${at} draws a critter scene, but neither its how nor the lines of "${element}" name a critter's body; name each critter's body as the critter card says`;
  const rows = raw.map((a, i): AssetRow => {
    const ar = obj(a);
    const where = `assets row ${i + 1}`;
    const element = str(ar.element);
    const el = elements.get(element.toLowerCase());
    if (!element) e.push(`${where} names no element; use an element name from frame by frame`);
    else if (!el) e.push(`${where} names "${element}", which is no element in frame by frame; use an element's exact name`);
    else if (el.kind === 'words') e.push(`${where} is for "${element}", a words element; words need no asset (the writing node writes them), so drop the row`);
    const tool = str(ar.tool);
    if (!toolNames.includes(tool)) e.push(`${where} tool "${tool}" is not one of our tools; use a tool name from the card, or "${DURABLE_ASSET_TOOL}"`);
    // A blended picture's inputs: each a line; one that names an element names a picture or mark with its own row, never itself.
    const inputs: string[] = [];
    if (!Array.isArray(ar.inputs)) e.push(`${where} inputs is missing; send [] unless the picture is blended from others`);
    else {
      ar.inputs.forEach((inp, j) => {
        const at = `${where} input ${j + 1}`;
        const s = e.line(inp, at);
        if (!s) return;
        inputs.push(s);
        const named = elements.get(s.toLowerCase());
        if (!named) return; // a bank ref, resolved by the maker
        if (element && named.name.toLowerCase() === element.toLowerCase()) e.push(`${at} names "${s}", the row's own element; a picture can't be made from itself`);
        else if (!(INPUT_KINDS as readonly string[]).includes(named.kind)) e.push(`${at} names "${s}", a ${named.kind} element; an input is a picture or a mark with its own asset row, or a bank ref`);
        else if (!raw.some((other) => str(obj(other).element).toLowerCase() === s.toLowerCase())) e.push(`${at} names "${s}", which has no asset row; give it a row so it exists before the blend`);
      });
    }
    const how = e.line(ar.how, `${where} how`);
    if (element && drawsCritters(tool, how) && namesNoBody(element, how)) e.push(noBody(where, element));
    // G32: other makes, tried in order when the row's own make finds nothing.
    const fallbackMakes: FallbackMake[] = [];
    if (!Array.isArray(ar.fallback_makes)) e.push(`${where} fallback_makes is missing; send [] when no other make would do the job`);
    else {
      if (ar.fallback_makes.length > MAX_FALLBACK_MAKES) e.push(`${where} has ${ar.fallback_makes.length} fallback makes; keep at most ${MAX_FALLBACK_MAKES}, the likeliest to work first`);
      ar.fallback_makes.forEach((m: unknown, j: number) => {
        const at = `${where} fallback make ${j + 1}`;
        const mo = obj(m);
        const mt = str(mo.tool);
        if (!fallbackTools.includes(mt)) e.push(`${at} tool "${mt}" makes no file; use one of: ${fallbackTools.join(', ')}`);
        const mh = e.line(mo.how, `${at} how`);
        if (mt === tool && mh && mh.toLowerCase() === how.toLowerCase()) e.push(`${at} repeats the row's own make; give another way, or drop it`);
        else if (element && drawsCritters(mt, mh) && namesNoBody(element, mh)) e.push(noBody(at, element));
        fallbackMakes.push({ tool: mt, how: mh });
      });
    }
    return {
      element,
      tool,
      how,
      inputs,
      fallbackMakes,
      fallback: e.line(ar.fallback, `${where} fallback`),
      usableWhen: e.line(ar.usable_when, `${where} usable_when`),
      okToShow: e.line(ar.ok_to_show, `${where} ok_to_show`),
    };
  });
  const covered = new Set(rows.map((x) => x.element.toLowerCase()));
  for (const f of frames) {
    for (const el of f.elements) {
      if (el.name && (KINDS_NEEDING_ASSETS as readonly string[]).includes(el.kind) && !covered.has(el.name.toLowerCase())) {
        e.push(`"${el.name}" (frame ${f.n}) is a ${el.kind} element with no asset row; add a row saying which tool gets it`);
      }
    }
  }
  return { usesPost, rows };
}

function parseChecks(v: unknown, e: Errors): CharterDraft['checks'] {
  const r = obj(v);
  const group = (key: string) => e.lines(r[key], `checks.${key}`, MAX_CHECKS_PER_GROUP, CHECK_PREFIX);
  if (arr(r.trick).length) e.push('checks.trick is gone: code gives each working factor its own check; move anything else to weak_spots, or drop it');
  return { usesPost: e.line(r.uses_post, 'checks.uses_post'), weakSpots: group('weak_spots'), facts: group('facts'), landing: group('landing') };
}

/** glance.carry: exactly one per factor the brief keeps or translates, by its 1-based number; none for a leave. */
function parseCarry(v: unknown, brief: Brief, materialIds: readonly string[], e: Errors): Carry[] {
  const factors = brief.factors ?? [];
  if (!Array.isArray(v)) {
    e.push('glance.carry is missing; send one entry per working factor the brief keeps or translates');
    return [];
  }
  const seen = new Map<number, number>();
  const carry = v.map((c, i): Carry => {
    const cr = obj(c);
    const where = `glance.carry ${i + 1}`;
    const n = cr.factor;
    let factor = 0;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > factors.length) {
      e.push(factors.length ? `${where} factor ${JSON.stringify(n ?? null)} is not a factor number; the brief's factors run 1 to ${factors.length}` : `${where} names factor ${JSON.stringify(n ?? null)}, but the brief has no working factors; send an empty carry list`);
    } else {
      factor = n;
      seen.set(n, (seen.get(n) ?? 0) + 1);
      if (factors[n - 1]!.treatment === 'leave') e.push(`${where} carries factor ${n}, which the brief leaves; drop the entry`);
    }
    const materials: string[] = [];
    if (!Array.isArray(cr.materials)) e.push(`${where} materials is missing; send the material ids that carry it, or []`);
    else {
      for (const m of cr.materials) {
        const id = str(m);
        if (!materialIds.includes(id)) e.push(`${where} material "${id}" is not on the materials card; use its ids (${materialIds.join(', ')})`);
        else if (!materials.includes(id)) materials.push(id);
      }
    }
    return { factor, how: e.line(cr.how, `${where} how`), materials };
  });
  factors.forEach((f, i) => {
    const count = seen.get(i + 1) ?? 0;
    if (f.treatment === 'leave') return;
    if (count === 0) e.push(`factor ${i + 1} (${f.treatment}) has no carry; add one glance.carry entry saying how our post carries it`);
    else if (count > 1) e.push(`factor ${i + 1} has ${count} carry entries; give it exactly one`);
  });
  return carry;
}

/**
 * submit_charter → CharterDraft, or every problem in plain words. The third argument is the options,
 * or just the material ids a carry may name (tests).
 */
export function validateCharter(input: unknown, brief: Brief, optsOrMaterialIds: ValidateCharterOptions | readonly string[] = {}): Check<CharterDraft> {
  if (!isObject(input)) return { ok: false, errors: ['the charter is missing; call submit_charter with the whole charter'] };
  const opts: ValidateCharterOptions = Array.isArray(optsOrMaterialIds) ? { materialIds: optsOrMaterialIds } : (optsOrMaterialIds as ValidateCharterOptions);
  const e = new Errors();
  const lookIds = opts.lookIds ?? LOOKS.map((l) => l.id);
  const toolNames = opts.toolNames ?? [...toolNamesFor(MAKEABLE_TOOLS), DURABLE_ASSET_TOOL];
  const materialIds = opts.materialIds ?? MATERIALS.map((m) => m.id);

  // ---- the brief's hook, trick and format are fixed (G29) ----
  if (input.replace !== undefined && input.replace !== null) e.push("replace is gone: the brief's hook, borrowed trick and format are fixed; only the facts may change");
  const postFormat: PostFormat = brief.format;

  // ---- facts ----
  const facts = obj(input.facts);
  const keep: number[] = [];
  for (const k of arr(facts.keep)) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > brief.facts.length) {
      e.push(brief.facts.length ? `facts.keep holds ${JSON.stringify(k)}; keep numbers run 1 to ${brief.facts.length} (the brief's facts)` : `facts.keep holds ${JSON.stringify(k)}, but the brief has no facts; send an empty keep list`);
    } else if (keep.includes(k)) e.push(`facts.keep lists ${k} twice; list each fact once`);
    else keep.push(k);
  }
  if (brief.proof > 0 && brief.proof <= brief.facts.length && !keep.includes(brief.proof)) e.push(`facts.keep drops fact ${brief.proof}, the study that proves our claim; keep it`);
  const rawAdded = arr(facts.added);
  if (rawAdded.length > MAX_ADDED_FACTS) e.push(`facts.added has ${rawAdded.length} facts; add at most ${MAX_ADDED_FACTS}`);
  const added = rawAdded.map((a, i) => {
    const ar = obj(a);
    const claim = str(ar.claim);
    const sourceUrl = str(ar.source_url);
    if (!claim) e.push(`facts.added ${i + 1} has no claim; state the fact, or drop it`);
    if (!isHttpUrl(sourceUrl)) e.push(`facts.added ${i + 1} source_url "${sourceUrl}" is not an http(s) link; give the link you confirmed it with in this call`);
    return { claim, sourceUrl };
  });
  if (brief.facts.length && !keep.length && !added.length) e.push(`the brief has ${brief.facts.length} facts and the charter keeps none; keep at least one in facts.keep or add a confirmed one`);

  // ---- sections ----
  const glanceRaw = obj(input.glance);
  const glance = {
    useOfPost: e.lines(glanceRaw.use_of_post, 'glance.use_of_post', MAX_LIST_LINES),
    borrowed: e.lines(glanceRaw.borrowed, 'glance.borrowed', MAX_LIST_LINES),
    ours: e.lines(glanceRaw.ours, 'glance.ours', MAX_LIST_LINES),
    carry: parseCarry(glanceRaw.carry, brief, materialIds, e),
    captionCarries: e.lines(glanceRaw.caption_carries, 'glance.caption_carries', MAX_LIST_LINES),
  };
  const frames = parseFrames(input.frames, postFormat, hookParts(brief.hook).length, e);
  const direction = parseDirection(input.direction, lookIds, e);
  const limits = parseLimits(input.limits, e);
  const assets = parseAssets(input.assets, frames.frames, toolNames, e);
  const checks = parseChecks(input.checks, e);

  // ---- change note, both ways ----
  const changeNote: ChangeNoteEntry[] = [];
  const entryFor = new Map<Replaceable, number>();
  arr(input.change_note).forEach((c, i) => {
    const cr = obj(c);
    const where = `change_note entry ${i + 1}`;
    const field = str(cr.field);
    if (!(REPLACEABLE as readonly string[]).includes(field)) {
      e.push(`${where} field "${field}" is not one of: ${REPLACEABLE.join(', ')}; the brief's hook, borrowed trick and format are fixed, so only a change to the facts gets an entry`);
      return;
    }
    if (entryFor.has(field as Replaceable)) e.push(`change_note has two entries for ${field}; write one entry per field`);
    entryFor.set(field as Replaceable, i);
    changeNote.push({ field: field as Replaceable, change: e.line(cr.change, `${where} change`), why: e.line(cr.why, `${where} why`) });
  });
  const dropped = brief.facts.map((_, i) => i + 1).filter((n) => !keep.includes(n));
  const factsChanged = dropped.length > 0 || added.length > 0;
  if (factsChanged && !entryFor.has('facts')) {
    const what = [dropped.length ? `drops brief fact${dropped.length === 1 ? '' : 's'} ${dropped.join(', ')}` : '', added.length ? `adds ${added.length} fact${added.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
    e.push(`the charter ${what}, so change_note needs a "facts" entry: what changed and why it is better for our audience`);
  }
  if (!factsChanged && entryFor.has('facts')) e.push(`change_note has a "facts" entry but the charter keeps every brief fact and adds none; drop the entry`);

  if (e.list.length) return { ok: false, errors: e.list };
  return {
    ok: true,
    value: {
      facts: { keep, added },
      glance,
      frames,
      direction,
      limits,
      assets,
      checks,
      changeNote,
    },
  };
}
