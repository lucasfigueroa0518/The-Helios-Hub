/** What the shared tools share: resolving a target to its element and fields, and the adapter's estimate. */
import type { ArgsOf, CostPlan, KitToolName, LoadedPost, SetAside, Target, ToolResult } from '../../kit';
import { elementOf, findField } from '../fields';
import { bad, notFound } from '../results';
import type { ElementDef, FieldDef, TypeAdapter } from '../types';

export type Part<R> = { target: Target; element: ElementDef<R>; fields: FieldDef<R>[]; field: FieldDef<R> | null };

/** The element a target names (the type's own grammar, `resolveTarget`), its fields, and the field a path names. */
export function partOf<R>(adapter: TypeAdapter<R>, r: R, given: Target | undefined, tool: KitToolName): Part<R> | ToolResult {
  const t = given && (given.element || given.path) ? given : (adapter.defaultTarget?.(tool, r) ?? given);
  if (!t || (!t.element && !t.path)) return bad(`${tool} needs a target: an element id or a field path from read_post.`);
  const where = adapter.resolveTarget(r, t);
  if (!where) return notFound(`There is no ${t.element ?? t.path} on this post. read_post lists the elements and their fields.`);
  const field = where.path ? findField(adapter, r, where.path) : null;
  const element = elementOf(adapter, r, where.element) ?? { id: where.element, kind: 'part', label: where.element, fields: field ? [field] : [] };
  return { target: { ...t, element: where.element, ...(where.path ? { path: where.path } : {}) }, element, fields: element.fields, field };
}

/** The type's estimate for a tool, else `fallback`. */
export function estimateOf<R, T extends KitToolName>(adapter: TypeAdapter<R>, tool: T, args: ArgsOf<T>, post: LoadedPost, fallback: number, plan?: CostPlan): number {
  const own = adapter.estimates?.[tool] as ((a: ArgsOf<T>, p: LoadedPost, plan?: CostPlan) => number) | undefined;
  return own ? own(args, post, plan) : fallback;
}

export const briefOf = (b: unknown): string => (typeof b === 'string' ? b.trim() : '');

/** A tool that needs a brief, unless the type lets it run without one (`rules.briefOptional`). */
export const needsBrief = <R>(adapter: TypeAdapter<R>, tool: KitToolName): boolean => !adapter.rules?.briefOptional?.includes(tool);

/** What an engine's result adds to the change besides its patch: its set-asides, data and note. */
export const madeExtras = (made: { setAside?: SetAside[]; data?: unknown; note?: string }) => ({
  setAside: made.setAside ?? [],
  ...(made.data !== undefined ? { data: made.data } : {}),
  note: made.note ? ` ${made.note}` : '',
});
