/**
 * The one copy of the result builders and small helpers every kit used to copy (inventory §5): ok/bad/notFound/
 * failed/notFor, clone, same, errText, and the stop-latching meter wrapper.
 */
import type { SetAside, ToolResult, Touched } from '../kit';
import type { CostMeter } from '../types';

import type { Metered } from './types';

export const ok = (summary: string, touched: Touched[], extra: { spentUsd?: number; setAside?: SetAside[]; factsChanged?: boolean; data?: unknown } = {}): ToolResult => ({
  ok: true,
  summary,
  touched,
  spentUsd: extra.spentUsd ?? 0,
  ...(extra.setAside?.length ? { setAside: extra.setAside } : {}),
  ...(extra.factsChanged ? { factsChanged: true } : {}),
  ...(extra.data !== undefined ? { data: extra.data } : {}),
});
export const bad = (note: string, spentUsd = 0): ToolResult => ({ ok: false, error: 'bad_args', note, spentUsd });
export const notFound = (note: string, spentUsd = 0): ToolResult => ({ ok: false, error: 'not_found', note, spentUsd });
export const failed = (note: string, spentUsd = 0): ToolResult => ({ ok: false, error: 'failed', note, spentUsd });
export const notFor = (note: string): ToolResult => ({ ok: false, error: 'not_for_this_type', note, spentUsd: 0 });

/** The same result with the spend set (a refusal after a paid step still says what it cost). */
export const withSpent = (r: ToolResult, spentUsd: number): ToolResult => ({ ...r, spentUsd: Math.max(r.spentUsd ?? 0, spentUsd) });

export const clone = <T>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T));
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** JSON with object keys sorted (jsonb hands keys back in its own order), so a re-read compares by value. */
export function canon(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
}
/** Same value, whatever the key order. */
export const sameStored = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

/** What a write says when the stored post moved under the tools (D25.1): someone edited it in the hub mid-message. */
export const STALE_NOTE = 'This post changed while I was working on it; nothing was saved. Ask again.';

/**
 * The stale-overwrite guard every adapter's `write(ctx, next, prev)` calls on its own re-read (D25.1): the tools
 * worked from `prev`, so if the stored post is no longer `prev` (key order aside), nothing is written. Returns
 * STALE_NOTE, or null when it is safe to write. `stored` and `prev` are the recipe as `load` builds it (a type may
 * pass both through the same projection to leave out what its save derives elsewhere).
 */
export const staleNote = (stored: unknown, prev: unknown): string | null => (sameStored(stored, prev) ? null : STALE_NOTE);

export function dedupe(t: readonly Touched[]): Touched[] {
  const seen = new Set<string>();
  return t.filter((x) => {
    const k = `${x.element}\u0000${x.what}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function dedupeAside(s: readonly SetAside[]): SetAside[] {
  const seen = new Set<string>();
  return s.filter((x) => {
    const k = `${x.rule}\u0000${x.where}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * The message's meter as a paid step sees it. Once the meter throws (the ceiling), every later spend re-throws the
 * same error, and the tool must let it reach the engine as it is (`stopped()`).
 */
export function metered(meter: CostMeter): Metered {
  let stop: unknown = null;
  let spent = 0;
  const halt = (): never => {
    throw stop;
  };
  return {
    spend(usd: number) {
      if (stop) halt();
      try {
        meter.spend(usd);
        spent += usd;
      } catch (e) {
        stop = e;
        throw e;
      }
    },
    stopped: () => stop !== null,
    halt,
    check: () => {
      if (stop) halt();
    },
    get spent() {
      return spent;
    },
  };
}
