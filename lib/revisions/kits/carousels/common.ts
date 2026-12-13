/**
 * Helpers both slide kits (Carousels, Last Few Days) share on top of the shared toolbox: path walking for their
 * fields, span runs, hashtags in a caption, structured values, and the one `set` wrapper both need (see setWithAsides).
 * Results, clone/same/errText, the meter wrapper and the supplied photo now come from lib/revisions/toolbox.
 * Pure code: no model, no database, no storage.
 */
import type { SetAside, Target } from '../../kit';
import { normPath, type ElementDef, type FieldDef } from '../../toolbox';
import type { SpanRole, SpanRun } from '@/lib/social/render/types';

/** The record's list of story frames, as a path segment (stories.2.photo); a field name, not the Stories content type. */
const STORY_LIST = 'stories';

/** The meter as a paid dep sees it (same shape as the old path's `Metered`, descriptions/carousels.ts). */
export type Metered = { spend(usd: number): void; stopped(): boolean; halt(): never };

/** `slides/3/photoFocus/x` → ['slides', '3', 'photoFocus', 'x']. */
export const segments = (path: string) => path.split('/').map((s) => s.trim()).filter(Boolean);

/** Numbers in a path become `#`, so `sides/2/label` matches the spec key `sides/#/label`. */
export const patternOf = (segs: readonly string[]) => segs.map((s) => (/^\d+$/.test(s) ? '#' : s)).join('/');

export function getAt(root: unknown, segs: readonly string[]): unknown {
  let cur: unknown = root;
  for (const s of segs) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[s];
  }
  return cur;
}

/** Sets a value deep inside an object, making objects (or arrays, for a numeric next key) on the way. null deletes. */
export function setAt(root: Record<string, unknown>, segs: readonly string[], value: unknown): void {
  let cur: Record<string, unknown> = root;
  segs.slice(0, -1).forEach((s, i) => {
    const next = cur[s];
    if (next === null || next === undefined || typeof next !== 'object') cur[s] = /^\d+$/.test(segs[i + 1]!) ? [] : {};
    cur = cur[s] as Record<string, unknown>;
  });
  const last = segs[segs.length - 1]!;
  if (value === null || value === undefined) {
    if (Array.isArray(cur) && /^\d+$/.test(last)) cur.splice(Number(last), 1);
    else delete cur[last];
  } else cur[last] = value;
}

export const runText = (r?: SpanRun | null) => (r ?? []).map((s) => s.text).join('');
const ROLES: readonly SpanRole[] = ['narrative', 'hook', 'pivot'];

export function isSpanRun(v: unknown): v is SpanRun {
  return Array.isArray(v) && v.every((s) => s && typeof s === 'object' && typeof (s as { text?: unknown }).text === 'string' && ROLES.includes((s as { role?: SpanRole }).role as SpanRole));
}

/** New words as a span run, keeping each old hook / pivot phrase's colour where the new words still carry it. */
export function respan(old: SpanRun | undefined | null, value: string): SpanRun {
  let out: SpanRun = [{ text: value, role: 'narrative' }];
  for (const m of (old ?? []).filter((s) => s.role !== 'narrative' && s.text.trim())) {
    const mark = m.text.trim();
    let hit = false;
    out = out.flatMap((sp) => {
      if (hit || sp.role !== 'narrative') return [sp];
      const i = sp.text.indexOf(mark);
      if (i < 0) return [sp];
      hit = true;
      return [
        { text: sp.text.slice(0, i), role: 'narrative' as const },
        { text: mark, role: m.role },
        { text: sp.text.slice(i + mark.length), role: 'narrative' as const },
      ].filter((x) => x.text);
    });
  }
  return out;
}

const HASHTAG = /(^|\s)#[\p{L}_][\p{L}\p{N}_]*/gu;
/** Every hashtag in a caption, without the leading space. */
export const hashtagsOf = (caption: string) => [...caption.matchAll(HASHTAG)].map((m) => m[0].trim());

/** Normalizes "#a, b #c" into ['#a', '#b', '#c']. */
export function parseHashtags(v: unknown): string[] | null {
  const raw = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[\s,]+/) : null;
  if (!raw) return null;
  const tags = raw.map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`));
  return tags.every((t) => /^#[\p{L}_][\p{L}\p{N}_]*$/u.test(t)) ? [...new Set(tags)] : null;
}

/**
 * The caption with its hashtag lines replaced by one line of `tags` (none: removed). A line made only of hashtags
 * is a hashtag line; tags inside sentences stay. `tail` (the credits block a caption must end with) keeps its place.
 */
export function withHashtags(caption: string, tags: readonly string[], tail?: string): string {
  let head = caption;
  let end = '';
  if (tail && caption.endsWith(`\n\n${tail}`)) {
    head = caption.slice(0, -(tail.length + 2));
    end = tail;
  }
  const lines = head.split('\n').filter((l) => !(l.trim() && l.trim().split(/\s+/).every((w) => /^#[\p{L}_][\p{L}\p{N}_]*$/u.test(w))));
  const body = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return [body, tags.join(' '), end].filter(Boolean).join('\n\n');
}

/** The slide (1-based) a target names: `slide-3`, `story-2` (+1 for the cover), or a path `slides/3/...`. */
export function slideOfTarget(t: Target | undefined, storyOffset = 0): number | null {
  if (!t) return null;
  const el = t.element ?? '';
  let m = /^slide-(\d+)$/.exec(el);
  if (m) return Number(m[1]);
  m = /^story-(\d+)$/.exec(el);
  if (m) return Number(m[1]) + storyOffset;
  if (el === 'cover') return 1;
  const segs = segments(t.path ?? '');
  if ((segs[0] === 'slides' || segs[0] === STORY_LIST) && /^\d+$/.test(segs[1] ?? '')) return Number(segs[1]) + (segs[0] === STORY_LIST ? storyOffset : 0);
  if (segs[0] === 'cover') return 1;
  return null;
}

/** Plain text of designed HTML (for fact checks and alt text). */
export const htmlText = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

/** A custom one-slide design (D5, D6): its HTML replaces the template's drawing of that slide. Stored on the slide. */
export type CustomDesign = { html: string; brief: string; at: string };
export const CUSTOM_DESIGN_KEY = 'customDesign';
export const designOf = (slide: unknown): CustomDesign | null => {
  const d = (slide as Record<string, unknown> | undefined)?.[CUSTOM_DESIGN_KEY] as CustomDesign | undefined;
  return d && typeof d.html === 'string' && d.html.trim() ? d : null;
};

/** One rendered slide as the kits' renderers hand it back. */
export type RenderedSlide = { slide: number; file: string; fitProblems: string[]; renderProblems: string[]; png: Buffer | null };

/** Problems that mean a broken slide (never shippable) vs. a house rule the edit can set aside. */
export const isBrokenProblem = (p: string) => /image failed to load|font|bounds|not stored|could not be drawn|did not draw/i.test(p);

/** The prompt line a person's request rides along with (the type's own writer runs unchanged otherwise). */
export function personRequestLine(where: string, brief: string): string {
  return `A person reviewing this post asked for this change to ${where}: "${brief.trim()}". Keep that change as far as the source supports it; change nothing else.`;
}

/**
 * A structured value as the shared `set` can carry it: its validation takes text, not objects, for a text field, so a
 * list of hashtags or names becomes their plain list and any other object or list (a span list, a chart, a photo)
 * becomes JSON, which the field's `apply` reads back (parseJson).
 */
export function flatValue(path: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value) && value.every((x) => typeof x === 'string')) {
    if (/(^|\/)hashtags$/.test(path)) return value.join(' ');
    if (/(^|\/)names$/.test(path)) return value.join(', ');
  }
  return JSON.stringify(value);
}

/** An object or list written as JSON text (flatValue), or undefined when the text is not JSON. */
export function parseJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (!/^[[{]/.test(t)) return undefined;
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return undefined;
  }
}

/** A span field's new value: a span list (as such or as JSON), else words that keep the old colour roles. */
export function spanValue(old: SpanRun | undefined | null, v: unknown): SpanRun | null {
  if (isSpanRun(v)) return v;
  const parsed = parseJson(v);
  if (isSpanRun(parsed)) return parsed;
  return typeof v === 'string' ? respan(old, v) : null;
}

/** A custom design as `design` writes it (JSON {html, brief, at}), or null for anything else. */
export function designValue(v: unknown): CustomDesign | null {
  const d = (typeof v === 'string' ? parseJson(v) : v) as Partial<CustomDesign> | undefined;
  return d && typeof d === 'object' && typeof d.html === 'string' && d.html.trim() ? { html: d.html, brief: String(d.brief ?? ''), at: String(d.at ?? '') } : null;
}

/**
 * Both slide kits' fields as the toolbox takes them (no `set` override): a text or media field accepts JSON values
 * (a span list, a chart, a photo, a hashtag or name list), flattened to the text its `apply` reads back (flatValue);
 * and each field reports the house rules a value sets aside (`asides`, read on the changed recipe), for set and for
 * engine patches alike.
 */
export function houseField<R>(def: FieldDef<R>, asides: (path: string, value: unknown, after: R) => SetAside[]): FieldDef<R> {
  return {
    ...def,
    ...(def.kind === 'text' || def.kind === 'media' ? { accepts: 'json' as const } : {}),
    apply: (r, v) => def.apply(r, flatValue(def.path, v)),
    asides: (r, v) => asides(def.path, v, r),
  };
}

/** Every field of every element through houseField. */
export const houseElements = <R>(els: ElementDef<R>[], asides: (path: string, value: unknown, after: R) => SetAside[]): ElementDef<R>[] =>
  els.map((e) => ({ ...e, fields: e.fields.map((f) => houseField(f, asides)) }));
