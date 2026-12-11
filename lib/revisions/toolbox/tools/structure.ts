/**
 * The shared runner for a type's own structural tools (arrange, time, score): guard, the type's method on a working
 * clone, extra set-asides, commit. The op vocabulary is checked in each tool's file. A type with no method for one
 * has no such tool.
 */
import type { KitCtx, KitToolName, SetAside, ToolResult } from '../../kit';
import { commit, guardOf, recipeOf, working } from '../commit';
import { isResult, type Change, type TypeAdapter } from '../types';

export const ARRANGE_OPS = ['add', 'remove', 'move', 'split', 'merge', 'duplicate', 'cover'] as const;
export const TIME_OPS = ['place', 'move', 'remove'] as const;
export const SCORE_OPS = ['music', 'sfx', 'mix'] as const;

/** Runs a type's method on a working clone and commits what it returns (a refusal stands as it is). */
export async function runStructural<R>(adapter: TypeAdapter<R>, ctx: KitCtx, tool: KitToolName, args: unknown, fn: (r: R) => Promise<Change<R> | ToolResult>, after?: (before: R, c: Change<R>) => SetAside[]): Promise<ToolResult> {
  const g = await guardOf(adapter, ctx, tool, args);
  if (g) return g;
  const r = working<R>(ctx);
  // A throw (the meter's ceiling included) goes to the engine as it is: it puts the snapshot back.
  const out = await fn(r);
  if (isResult(out)) return out;
  const extra = after?.(recipeOf<R>(ctx), out) ?? [];
  return commit(adapter, ctx, { ...out, setAside: [...(out.setAside ?? []), ...extra] });
}

