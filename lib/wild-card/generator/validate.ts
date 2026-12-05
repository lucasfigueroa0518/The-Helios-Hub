/**
 * Code checks on submit_charter (generator-contract.md §4). The strict tool schema fixes the shape;
 * these check the true binary rules a schema can't: line lengths, caps, frame numbering, names that
 * exist, the hook's and the CTA's places, asset coverage, check prefixes, fact numbers and the change
 * note's bookkeeping. Meaning stays with the model. Every problem says exactly what to fix; the list
 * goes back to the model through the tool loop.
 *
 * Input keys are snake_case (submitCharterTool); the result is the camelCase CharterDraft.
 */
import { CAPABILITIES, LOOKS } from '@/lib/capabilities';
import type { Check } from '@/lib/wild-card/ideator/loop';
import { POST_FORMATS, type Brief, type PostFormat } from '@/lib/wild-card/ideator/types';
import { isHttpUrl } from '@/lib/wild-card/ideator/validate';

import {
  CHECK_PREFIX,
  DURABLE_ASSET_TOOL,
  ELEMENT_KINDS,
  JOB_TAGS,
  LIMIT_KINDS,
  MAX_ADDED_FACTS,
  MAX_ASSETS,
  MAX_CHECKS_PER_GROUP,
  MAX_ELEMENTS_PER_FRAME,
  MAX_FRAMES,
  MAX_LIMITS,
  MAX_LIST_LINES,
  MAX_TEXT_ROLES,
  MAX_WORDS_PER_LINE,
  REPLACEABLE,
  WORDS_SOURCES,
  type AssetRow,
  type ChangeNoteEntry,
  type CharterDraft,
  type Element,
  type ElementKind,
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
  /** Look ids direction.look may name (default: every house look). */
  lookIds?: readonly string[];
  /** Tools an asset row may name (default: every capability plus DURABLE_ASSET_TOOL). */
  toolNames?: readonly string[];
}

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

function replacement(v: unknown, key: string, briefValue: string, e: Errors): string | null {
  if (v === null || v === undefined) return null;
  const s = str(v);
  if (!s) {
    e.push(`replace.${key} is empty; use null to keep the brief's ${key.replace('_', ' ')}`);
    return null;
  }
  if (s === briefValue.trim()) {
    e.push(`replace.${key} is the brief's own ${key.replace('_', ' ')}; use null to keep it`);
    return null;
  }
  return s;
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
      e.push(`${label} is a words element, so text must be "hook" (the hook, verbatim) or "write" (the writing node writes it)`);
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

function parseFrames(v: unknown, format: PostFormat, e: Errors): CharterDraft['frames'] {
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

  // The hook: exactly one element carries it, in frame 1.
  const hookCarriers = frames.flatMap((f) => f.elements.filter((el) => el.kind === 'words' && el.text === 'hook').map((el) => ({ f: f.n, name: el.name })));
  if (hookCarriers.length === 0 && frames.length) e.push('no element carries the hook; put one words element with text "hook" in frame 1');
  if (hookCarriers.length > 1) e.push(`${hookCarriers.length} elements carry the hook (${hookCarriers.map((h) => `"${h.name}" in frame ${h.f}`).join(', ')}); exactly one may, in frame 1`);
  for (const h of hookCarriers) if (h.f !== 1) e.push(`"${h.name}" carries the hook in frame ${h.f}; the hook goes in frame 1`);

  // The CTA lands on the last frame.
  const last = frames[frames.length - 1];
  if (last && !last.elements.some((el) => el.tags.includes('cta'))) e.push(`the last frame (${last.n}) has no element tagged cta; the call to action lands on the last frame`);

  return { usesPost, frames };
}

function parseDirection(v: unknown, lookIds: readonly string[], e: Errors): CharterDraft['direction'] {
  const r = obj(v);
  const usesPost = e.line(r.uses_post, 'direction.uses_post');
  const look = str(r.look);
  if (!lookIds.includes(look)) e.push(`direction.look "${look}" is not a look id; use one of: ${lookIds.join(', ')}`);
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
  return { usesPost, look, color, space, text, durableAssets, readingOrder };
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
    return {
      element,
      tool,
      how: e.line(ar.how, `${where} how`),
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
  return { usesPost: e.line(r.uses_post, 'checks.uses_post'), weakSpots: group('weak_spots'), trick: group('trick'), facts: group('facts'), landing: group('landing') };
}

/** submit_charter → CharterDraft, or every problem in plain words. */
export function validateCharter(input: unknown, brief: Brief, opts: ValidateCharterOptions = {}): Check<CharterDraft> {
  if (!isObject(input)) return { ok: false, errors: ['the charter is missing; call submit_charter with the whole charter'] };
  const e = new Errors();
  const lookIds = opts.lookIds ?? LOOKS.map((l) => l.id);
  const toolNames = opts.toolNames ?? [...CAPABILITIES.map((c) => c.name), DURABLE_ASSET_TOOL];

  // ---- replacements ----
  const rep = obj(input.replace);
  const hook = replacement(rep.hook, 'hook', brief.hook, e);
  const borrowedTrick = replacement(rep.borrowed_trick, 'borrowed_trick', brief.borrowedTrick, e);
  let format: PostFormat | null = null;
  if (rep.format !== null && rep.format !== undefined) {
    const f = str(rep.format);
    if (!(POST_FORMATS as readonly string[]).includes(f)) e.push(`replace.format "${f}" is not one of: ${POST_FORMATS.join(', ')}; use null to keep the brief's`);
    else if (f === brief.format) e.push(`replace.format is the brief's own format (${f}); use null to keep it`);
    else format = f as PostFormat;
  }
  if (hook) e.words(hook, 'replace.hook');
  if (borrowedTrick) e.words(borrowedTrick, 'replace.borrowed_trick');
  const postFormat = format ?? brief.format;

  // ---- facts ----
  const facts = obj(input.facts);
  const keep: number[] = [];
  for (const k of arr(facts.keep)) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > brief.facts.length) {
      e.push(brief.facts.length ? `facts.keep holds ${JSON.stringify(k)}; keep numbers run 1 to ${brief.facts.length} (the brief's facts)` : `facts.keep holds ${JSON.stringify(k)}, but the brief has no facts; send an empty keep list`);
    } else if (keep.includes(k)) e.push(`facts.keep lists ${k} twice; list each fact once`);
    else keep.push(k);
  }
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
  };
  const frames = parseFrames(input.frames, postFormat, e);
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
      e.push(`${where} field "${field}" is not one of: ${REPLACEABLE.join(', ')}`);
      return;
    }
    if (entryFor.has(field as Replaceable)) e.push(`change_note has two entries for ${field}; write one entry per field`);
    entryFor.set(field as Replaceable, i);
    changeNote.push({ field: field as Replaceable, change: e.line(cr.change, `${where} change`), why: e.line(cr.why, `${where} why`) });
  });
  const replaced: Record<Exclude<Replaceable, 'facts'>, boolean> = { hook: hook !== null, borrowed_trick: borrowedTrick !== null, format: format !== null };
  for (const [field, isReplaced] of Object.entries(replaced) as [Exclude<Replaceable, 'facts'>, boolean][]) {
    const label = field.replace('_', ' ');
    if (isReplaced && !entryFor.has(field)) e.push(`replace.${field} replaces the brief's ${label}, so change_note needs a "${field}" entry: what the charter does instead and why it is better for our audience`);
    if (!isReplaced && entryFor.has(field) && rep[field] == null) e.push(`change_note has a "${field}" entry but replace.${field} is null; send the replacement, or drop the entry`);
  }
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
      replace: { hook, borrowedTrick, format },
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
