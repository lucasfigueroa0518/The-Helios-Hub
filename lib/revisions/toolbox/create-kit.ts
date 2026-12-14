/**
 * `createKit(adapter)`: a full `RevisionKit` from a type's adapter and engines. The agent, engine, worker, routes
 * and box don't change (TOOLBOX.md). read_post's RecipeView comes from `adapter.elements()`. A tool the type
 * supplies nothing for is simply absent from `kit.tools` (the agent answers not_for_this_type for a missing key,
 * and coverage counts only present tools); write, find and design fall back to the shared general engines, so a new
 * type has them the day its adapter exists, unless it lists them in `without`.
 *
 * `lazyKit`: a kit whose members build the real one on first call, so importing a kit opens nothing; it declares
 * its tools up front (`LazyShape`).
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';

import { KIT_TOOLS, type CostPlan, type KitCtx, type KitToolName, type LoadedPost, type RevisionKit, type ToolImpl, type ToolResult } from '../kit';

import { viewOf } from './fields';
import { notFor } from './results';
import { arrangeTool } from './tools/arrange';
import { browseTool } from './tools/browse';
import { designTool } from './tools/design';
import { findTool } from './tools/find';
import { generateTool } from './tools/generate';
import { scoreTool } from './tools/score';
import { setTool } from './tools/set';
import { swapItemTool } from './tools/swap_item';
import { timeTool } from './tools/time';
import { voiceTool } from './tools/voice';
import { writeTool } from './tools/write';
import type { ToolboxOptions, TypeAdapter } from './types';

/** A tool the type doesn't have, answering with the type's own reason (coverage does not count it). */
export function notForTool(reason: string): ToolImpl<never> & { notForThisType: string } {
  return { estimateUsd: () => 0, run: async () => notFor(reason), notForThisType: reason };
}

/**
 * The shared tools for an adapter: each shared tool the type supplies something for, minus `without`, with
 * `overrides` swapped in, and the type's `notFor` reasons for the tools it then lacks.
 */
export function sharedTools<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions = {}): RevisionKit['tools'] {
  const all: RevisionKit['tools'] = {
    browse: browseTool(adapter),
    set: setTool(adapter),
    arrange: arrangeTool(adapter),
    time: timeTool(adapter),
    write: writeTool(adapter, opts),
    find: findTool(adapter, opts),
    generate: generateTool(adapter),
    voice: voiceTool(adapter),
    score: scoreTool(adapter),
    design: designTool(adapter, opts),
    swap_item: swapItemTool(adapter),
  };
  for (const t of adapter.without ?? []) delete all[t];
  for (const [t, impl] of Object.entries(adapter.overrides ?? {})) (all as Record<string, unknown>)[t] = impl;
  for (const t of KIT_TOOLS) if (!all[t]) delete all[t];
  for (const [t, why] of Object.entries(adapter.notFor ?? {}) as [KitToolName, string][]) if (why && !all[t]) (all as Record<string, unknown>)[t] = notForTool(why);
  return all;
}

/** The tools a kit really has (not the ones that only say why not), sorted: what lazyKit declares up front. */
export const realTools = (kit: Pick<RevisionKit, 'tools'>): KitToolName[] =>
  (KIT_TOOLS as readonly KitToolName[]).filter((t) => kit.tools[t] && !kit.tools[t]!.notForThisType);

export function createKit<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions = {}): RevisionKit {
  const tools = sharedTools(adapter, opts);

  async function load(q: Query, refs: ActionTarget): Promise<LoadedPost | null> {
    const got = await adapter.load(q, refs);
    if (!got) return null;
    return { status: got.status, recipe: got.recipe, files: got.files, view: viewOf(adapter, got.recipe, got.status) };
  }

  return {
    vertical: adapter.vertical,
    label: adapter.label,
    stageTags: adapter.stageTags,
    guide: adapter.guide,
    load,
    snapshot: (q, refs) => adapter.snapshot(q, refs),
    restore: (q, refs, snap) => adapter.restore(q, refs, snap),
    tools,
    factCheck: (ctx, targets) => adapter.factCheck(ctx, targets),
    typeChecks: (ctx) => adapter.typeChecks(ctx),
    async render(ctx, touched) {
      const out = await adapter.render(ctx, touched);
      // What the render stored (new files, derived values) is what the next tool sees.
      const fresh = await load(ctx.q, ctx.refs);
      if (fresh) Object.assign(ctx.post, fresh);
      return out;
    },
    view: (ctx, target, atMs) => adapter.view(ctx, target, atMs),
    unschedule: (q, refs) => adapter.unschedule(q, refs),
    // Read each time: a type may learn its real price with the post (Carousels' recorded costs).
    get factCheckUsd() {
      return adapter.factCheckUsd;
    },
  };
}

/** What a lazy kit declares before it is built: the tools it really has, and its own reasons for the ones it lacks. */
export type LazyShape = { tools: readonly KitToolName[]; notFor?: Partial<Record<KitToolName, string>> };

/** A lazily built kit: `built()` is the real kit (tests check its tools against the declared shape). */
export type LazyKit = RevisionKit & { ready(): Promise<void>; built(): Promise<RevisionKit> };

/**
 * A kit whose members build the real one on first call, so the registry can import it eagerly without opening a
 * database or loading a client. Its `tools` are the declared shape only (coverage sees real gaps: a tool the type
 * lacks is absent, or answers with the type's own reason). Estimates are synchronous, so they need the built kit:
 * `ready()` builds it (the agent awaits it before anything else, and `load` builds it too). An estimate asked
 * before that throws rather than say $0 for a paid step.
 */
export function lazyKit(vertical: RevisionKit['vertical'], label: string, stageTags: readonly string[], guide: RevisionKit['guide'], shape: LazyShape, build: () => Promise<RevisionKit>): LazyKit {
  let real: RevisionKit | null = null;
  let pending: Promise<RevisionKit> | null = null;
  const get = async () => {
    if (real) return real;
    pending ??= build().then((k) => (real = k));
    return pending;
  };
  type AnyTool = { estimateUsd(a: unknown, post: LoadedPost, plan?: CostPlan): number; run(ctx: KitCtx, a: unknown): Promise<ToolResult>; checksFacts?(a: unknown, post: LoadedPost): boolean };
  const tools: Record<string, AnyTool> = {};
  for (const name of shape.tools) {
    tools[name] = {
      estimateUsd: (a, post, plan) => {
        if (!real) throw new Error(`${label}: the kit is not built yet, so this step can't be priced (await kit.ready() first)`);
        const t = (real.tools as Record<string, AnyTool | undefined>)[name];
        return t ? t.estimateUsd(a, post, plan) : 0;
      },
      checksFacts: (a, post) => {
        const t = real ? (real.tools as Record<string, AnyTool | undefined>)[name] : undefined;
        return t?.checksFacts ? t.checksFacts(a, post) : name === 'write' || name === 'swap_item';
      },
      run: async (ctx, a) => {
        const t = ((await get()).tools as Record<string, AnyTool | undefined>)[name];
        return t ? t.run(ctx, a) : notFor(`${label} have no ${name} tool`);
      },
    };
  }
  for (const [name, why] of Object.entries(shape.notFor ?? {})) if (why && !tools[name]) tools[name] = notForTool(why) as AnyTool;
  return {
    vertical,
    label,
    stageTags,
    guide,
    ready: async () => {
      await get();
    },
    built: get,
    load: async (q, refs) => (await get()).load(q, refs),
    snapshot: async (q, refs) => (await get()).snapshot(q, refs),
    restore: async (q, refs, s) => (await get()).restore(q, refs, s),
    tools: tools as RevisionKit['tools'],
    factCheck: async (ctx, t) => (await get()).factCheck(ctx, t),
    typeChecks: async (ctx) => (await get()).typeChecks(ctx),
    render: async (ctx, t) => (await get()).render(ctx, t),
    view: async (ctx, t, at) => (await get()).view(ctx, t, at),
    unschedule: async (q, refs) => (await get()).unschedule(q, refs),
    // Read once built (the agent awaits ready() before pricing anything).
    get factCheckUsd() {
      return real?.factCheckUsd;
    },
    get html() {
      return real?.html;
    },
  };
}
