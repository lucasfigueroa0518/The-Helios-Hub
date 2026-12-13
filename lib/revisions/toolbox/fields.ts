/**
 * Field lookup and validation: the one gate every value passes, whether the agent typed it (`set`) or an engine
 * proposed it (a patch). Also builds the RecipeView from the adapter's elements.
 */
import type { FieldView, RecipeView } from '../kit';
import type { PostSnapshot } from '../types';

import type { AnyAdapter, ElementDef, FieldDef } from './types';

export const normPath = (path: unknown): string => String(path ?? '').trim().replace(/^\/+|\/+$/g, '');

/** The field a path names: listed in `elements()` first, then the adapter's raw/dynamic `field()`. */
export function findField<R>(adapter: { elements(r: R): ElementDef<R>[]; field?(r: R, path: string): FieldDef<R> | null }, recipe: R, path: string): FieldDef<R> | null {
  const p = normPath(path);
  if (!p) return null;
  for (const el of adapter.elements(recipe)) {
    const f = el.fields.find((x) => x.path === p);
    if (f) return f;
  }
  return adapter.field?.(recipe, p) ?? null;
}

/** Up to 8 listed paths that share the path's first two segments (said when a path is not a field). */
export function nearPaths(adapter: AnyAdapter, recipe: unknown, path: string): string[] {
  const head = normPath(path).split('/').slice(0, 2).join('/');
  const all = adapter.elements(recipe).flatMap((e: ElementDef<unknown>) => e.fields.map((f) => f.path));
  const near = all.filter((p: string) => head && p.startsWith(head));
  return (near.length ? near : all).slice(0, 8);
}

export const elementOf = <R>(adapter: { elements(r: R): ElementDef<R>[] }, recipe: R, id: string): ElementDef<R> | null => adapter.elements(recipe).find((e) => e.id === id) ?? null;

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const CSS_COLOR = /^(rgba?|hsla?)\([\d\s.,%/]+\)$|^var\(--[\w-]+\)$/i;

/**
 * `value` checked against the field's kind, options and machine limit; the value to apply, or a plain note.
 * null/'' clears a text or media field (to '' and null), and any `clearable` field (to null); other kinds need a
 * value. A field that `accepts: 'json'` takes any non-string value as it is.
 */
export function validate(value: unknown, def: Pick<FieldDef<unknown>, 'path' | 'kind' | 'options' | 'max' | 'accepts' | 'clearable'>): { value: unknown } | { note: string } {
  const { path, kind } = def;
  if (value === undefined) return { note: `${path} needs a value` };
  if (def.clearable && (value === null || value === '')) return { value: null };
  if (def.accepts === 'json' && value !== null && typeof value !== 'string') return { value };
  if ((value === null || value === '') && (kind === 'text' || kind === 'media')) return { value: kind === 'text' ? '' : null };
  if (value === null || value === '') return { note: `${path} needs a value` };
  const listed = (v: string): { value: unknown } | { note: string } => {
    if (!def.options?.length) return { value: v };
    const hit = def.options.find((o) => o.toLowerCase() === v.toLowerCase());
    return hit !== undefined ? { value: hit } : { note: `${path} is one of: ${def.options.join(', ')}` };
  };
  switch (kind) {
    case 'text': {
      if (typeof value === 'object') return { note: `${path} takes text` };
      const text = String(value);
      if (def.options?.length) return listed(text);
      if (def.max != null && [...text].length > def.max) return { note: `${path} is ${[...text].length} characters; it takes at most ${def.max}` };
      return { value: text };
    }
    case 'enum':
      if (typeof value === 'object') return { note: `${path} is one of: ${(def.options ?? []).join(', ')}` };
      return listed(String(value).trim());
    case 'number': {
      const raw = typeof value === 'number' ? '' : String(value).trim().replace(/\s*(db|px|%|x)$/i, '');
      const n = typeof value === 'number' ? value : raw ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return { note: `${path} takes a number` };
      return def.options?.length ? listed(String(n)) : { value: n };
    }
    case 'time': {
      let n: number;
      if (typeof value === 'number') n = value;
      else {
        const m = /^(-?[\d.]+)\s*(ms|s)?$/i.exec(String(value).trim());
        n = m ? Number(m[1]) * (m[2]?.toLowerCase() === 's' ? 1000 : 1) : NaN;
      }
      if (!Number.isFinite(n)) return { note: `${path} takes a time in milliseconds` };
      if (n < 0) return { note: `${path} cannot be negative` };
      return { value: Math.round(n) };
    }
    case 'bool':
      if (typeof value === 'boolean') return { value };
      if (/^(true|on|yes|1)$/i.test(String(value).trim())) return { value: true };
      if (/^(false|off|no|0)$/i.test(String(value).trim())) return { value: false };
      return { note: `${path} is on or off` };
    case 'color': {
      const v = String(value).trim();
      if (def.options?.length && def.options.some((o) => o.toLowerCase() === v.toLowerCase())) return listed(v);
      if (HEX.test(v)) return { value: v.toLowerCase() };
      if (CSS_COLOR.test(v)) return { value: v };
      return { note: `${path} takes a colour (#rrggbb)${def.options?.length ? ` or one of: ${def.options.join(', ')}` : ''}` };
    }
    case 'media': {
      if (typeof value === 'string') return value.trim() ? { value: value.trim() } : { note: `${path} needs a link or a file` };
      if (typeof value === 'object' && !Array.isArray(value)) {
        const o = value as Record<string, unknown>;
        if ((typeof o.src === 'string' && o.src.trim()) || (typeof o.url === 'string' && o.url.trim())) return { value };
      }
      return { note: `${path} takes a link, or a picture with its src and credit` };
    }
    default:
      return { value };
  }
}

/** The media values (URLs) on the post now: the finder never picks one of these again. */
export function mediaOnPost(adapter: AnyAdapter, recipe: unknown): Set<string> {
  const out = new Set<string>();
  for (const el of adapter.elements(recipe) as ElementDef<unknown>[]) {
    for (const f of el.fields) {
      if (f.kind !== 'media') continue;
      const v = f.get(recipe);
      const url = typeof v === 'string' ? v : v && typeof v === 'object' ? ((v as { src?: unknown; url?: unknown; sourceUrl?: unknown }).sourceUrl ?? (v as { src?: unknown }).src ?? (v as { url?: unknown }).url) : null;
      if (typeof url === 'string' && url) out.add(url);
    }
  }
  return out;
}

const toFieldView = (f: FieldDef<unknown>, r: unknown): FieldView => ({
  path: f.path,
  kind: f.kind,
  value: f.get(r),
  ...(f.options?.length ? { options: f.options } : {}),
  ...(f.limit ? { limit: f.limit } : f.locked ? { limit: `can't be set: ${f.locked}` } : {}),
});

/** The recipe as the agent reads it (read_post): every element with every field, minus get/apply and the flags. */
export function viewOf<R>(adapter: { vertical: RecipeView['vertical']; elements(r: R): ElementDef<R>[] }, recipe: R, status: PostSnapshot['status']): RecipeView {
  return {
    vertical: adapter.vertical,
    status,
    elements: adapter.elements(recipe).map((e) => ({ id: e.id, kind: e.kind, label: e.label, fields: e.fields.map((f) => toFieldView(f as FieldDef<unknown>, recipe)) })),
  };
}
