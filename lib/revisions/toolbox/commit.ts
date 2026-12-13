/**
 * The one change path (D25.1, the video family's model): tools work on `ctx.post.recipe`;
 * guard → clone → apply → afterChange → write(next, prev) → mirror onto ctx.post (recipe + view), so the next tool
 * in the same message sees the change. `setValue` is `set`'s whole check, and every engine patch goes through it
 * (D25.3): an engine can never write something `set` would refuse.
 */
import type { KitCtx, KitToolName, SetAside, ToolResult, Touched } from '../kit';

import { findField, nearPaths, normPath, validate, viewOf } from './fields';
import { bad, clone, dedupe, dedupeAside, errText, failed, notFound, ok, same, STALE_NOTE } from './results';
import type { Change, Metered, Patch, TypeAdapter } from './types';
import { isResult } from './types';

/** What one applied value did. */
export type Applied = { summary: string; touched: Touched[]; setAside: SetAside[]; factsChanged: boolean; paths: string[] };

type SetOut = Applied | ToolResult | { unchanged: string };

/** The recipe the tools work on (D25.1). */
export const recipeOf = <R>(ctx: KitCtx): R => ctx.post.recipe as R;

/** The adapter's guard for this tool and its args, as a refusal (or null when the tool may run). */
export async function guardOf<R>(adapter: TypeAdapter<R>, ctx: KitCtx, tool: KitToolName, args?: unknown): Promise<ToolResult | null> {
  const why = await adapter.guard?.(ctx, recipeOf<R>(ctx), tool, args ?? {});
  return why ? failed(why) : null;
}

/**
 * Puts one value into one field of `r` (a working clone, mutated): find the field (elements, then `field()`),
 * refuse a locked one, validate kind/options/max, refuse the value it already has, `apply`, then the caption rule
 * (setting the caption's text locks it; a field the caption is built from rebuilds an unlocked caption; unlocking
 * rebuilds it).
 */
async function put<R>(adapter: TypeAdapter<R>, ctx: KitCtx, r: R, path: string, value: unknown): Promise<SetOut> {
  const p = normPath(path);
  if (!p) return bad('set needs a path from read_post.');
  const def = findField(adapter, r, p);
  if (!def) {
    const near = nearPaths(adapter, r, p);
    return notFound(`There is no field ${p}.${near.length ? ` Fields near it: ${near.join(', ')}.` : ''} read_post lists every field.`);
  }
  if (def.locked) return bad(`${p} can't be set: ${def.locked}`);
  const v = validate(value, def);
  if ('note' in v) return bad(v.note);
  if (same(def.get(r), v.value)) return { unchanged: `${p} already has that value.` };
  if (def.check) {
    const no = await def.check(ctx, r, v.value);
    if (typeof no === 'string') return bad(`${p}: ${no}`);
    if (no) return no;
  }
  const cap = adapter.caption;
  const capBefore = cap ? { ...cap.get(r) } : null;
  const why = await def.apply(r, v.value);
  if (why) return bad(`${p}: ${why}`);
  const setAside = def.asides?.(r, v.value) ?? [];
  const touched: Touched[] = [{ element: def.element, what: def.what }];
  if (cap && capBefore) {
    const el = cap.element ?? 'caption';
    const now = cap.get(r);
    if (def.captionText) {
      if (!now.locked) cap.set(r, now.text, true);
    } else if (!now.locked && (def.caption || capBefore.locked)) {
      const text = await cap.rebuild(ctx, r);
      if (text !== now.text) {
        cap.set(r, text, false);
        touched.push({ element: el, what: 'words' });
      }
    }
  }
  return { summary: `Set ${p}${def.note ? ` (${def.note})` : ''}.`, touched, setAside, factsChanged: !!def.facts, paths: [p] };
}

/** `set` on a working clone: the whole check, with "already that value" as a refusal. */
export async function setValue<R>(adapter: TypeAdapter<R>, ctx: KitCtx, r: R, path: string, value: unknown): Promise<Applied | ToolResult> {
  const out = await put(adapter, ctx, r, path, value);
  return 'unchanged' in out ? bad(out.unchanged) : out;
}

/**
 * Several values as one change (a writer's, finder's or designer's patch), each through `set`'s checks on the same
 * working clone. A value already there is skipped; any refusal refuses the whole patch (nothing is kept).
 */
export async function applyPatch<R>(adapter: TypeAdapter<R>, ctx: KitCtx, r: R, patch: Patch, who: string): Promise<Applied | ToolResult> {
  if (!Array.isArray(patch)) return failed(`the ${who} returned no field values`);
  const out: Applied = { summary: '', touched: [], setAside: [], factsChanged: false, paths: [] };
  for (const p of patch) {
    if (!p || typeof p !== 'object' || typeof p.path !== 'string') return failed(`the ${who} returned a value without a path`);
    const res = await put(adapter, ctx, r, p.path, p.value);
    if ('unchanged' in res) continue;
    if (isResult(res)) return { ...res, note: `the ${who}'s ${normPath(p.path)} was refused: ${res.ok ? res.summary : res.note}` } as ToolResult;
    out.touched.push(...res.touched);
    out.setAside.push(...res.setAside);
    out.factsChanged ||= res.factsChanged;
    out.paths.push(...res.paths);
  }
  if (!out.paths.length) return failed(`nothing new came back from the ${who}`);
  out.summary = `Set ${out.paths.join(', ')}.`;
  return out;
}

/** An applied value or patch as a Change on `next`. */
export const changeOf = <R>(next: R, a: Applied, extra: Partial<Change<R>> = {}): Change<R> => ({
  next,
  summary: extra.summary ?? a.summary,
  touched: [...a.touched, ...(extra.touched ?? [])],
  setAside: [...a.setAside, ...(extra.setAside ?? [])],
  factsChanged: extra.factsChanged ?? a.factsChanged,
  ...(extra.spentUsd !== undefined ? { spentUsd: extra.spentUsd } : {}),
  ...(extra.data !== undefined ? { data: extra.data } : {}),
});

/** Saves a change: afterChange (downstream derivations), the adapter's guarded write, then the mirror on ctx.post. */
export async function commit<R>(adapter: TypeAdapter<R>, ctx: KitCtx, change: Change<R>): Promise<ToolResult> {
  const prev = recipeOf<R>(ctx);
  const spentUsd = change.spentUsd ?? 0;
  const touched = [...change.touched];
  try {
    const more = await adapter.afterChange?.(ctx, change.next, prev, touched);
    if (more) touched.push(...more);
  } catch (e) {
    return failed(`the change could not be finished (${errText(e)}), so nothing was changed`, spentUsd);
  }
  if (!same(change.next, prev)) {
    let note: string | null;
    try {
      note = await adapter.write(ctx, change.next, prev);
    } catch (e) {
      note = errText(e);
    }
    if (note === STALE_NOTE) return failed(STALE_NOTE, spentUsd);
    if (note) return failed(`the change could not be saved (${note}), so nothing was changed`, spentUsd);
  }
  ctx.post.recipe = change.next;
  ctx.post.view = viewOf(adapter, change.next, ctx.post.status);
  return ok(change.summary, dedupe(touched), { spentUsd, setAside: dedupeAside(change.setAside ?? []), factsChanged: change.factsChanged, data: change.data });
}

/** A working clone of the recipe for one tool. */
export const working = <R>(ctx: KitCtx): R => clone(recipeOf<R>(ctx));

/**
 * Runs a paid step: the meter's own stop goes to the engine as it is; any other throw is a `failed` result that
 * says what it cost. Afterwards, a stop the step swallowed is re-thrown.
 */
export async function paid<T>(m: Metered, what: string, fn: () => Promise<T>): Promise<T | ToolResult> {
  let out: T;
  try {
    out = await fn();
  } catch (e) {
    if (m.stopped()) throw e;
    return failed(`${what} failed (${errText(e)}), so nothing was changed`, m.spent);
  }
  m.check();
  return out;
}
