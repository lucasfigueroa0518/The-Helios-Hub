/**
 * `swap_item`: a different item (story, question, image, idea) for the post or one part of it, from the type's
 * remake step. With an `items` pool the shared layer picks the item first: a link matches exactly or as one of the
 * item's links (a link not in the pool goes to the remake as is, when the type takes links), a topic by shared words
 * (`pools.itemText` gives an item's words), neither the pool's best. A type can pick for itself (`pools.pickItem`).
 * Three results: a patch (through `set`'s checks), a whole change, or a new post (this one unchanged, but reported as
 * touched whole so render redraws it and the message can finish).
 */
import type { ArgsOf, Target, ToolImpl, ToolResult } from '../../kit';
import { applyPatch, changeOf, commit, guardOf, paid, working } from '../commit';
import { MAX_LIMIT, pickItem } from '../pools';
import { clone, errText, failed, metered, notFound, ok, withSpent } from '../results';
import { isResult, type TypeAdapter } from '../types';
import { estimateOf, madeExtras, partOf } from './common';

export function swapItemTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'swap_item'>> | undefined {
  const engine = adapter.engines?.remake;
  if (!engine) return undefined;
  const rules = adapter.rules ?? {};
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'swap_item', a, post, 0, plan),
    checksFacts: () => adapter.swapChecksFacts !== false,
    async run(ctx, a) {
      const g = await guardOf(adapter, ctx, 'swap_item', a);
      if (g) return g;
      const r = working<R>(ctx);
      let target: Target = {};
      if (a.target && (a.target.element || a.target.path)) {
        const part = partOf(adapter, r, a.target, 'swap_item');
        if (isResult(part)) return part;
        target = part.target;
      }
      const topic = a.topic?.trim() || undefined;
      const url = a.url?.trim() || undefined;
      let item: unknown;
      const pools = adapter.pools;
      if (pools?.pickItem) {
        let got: { item?: unknown } | ToolResult;
        try {
          got = await pools.pickItem(ctx, clone(r), target, a);
        } catch (e) {
          return failed(`the waiting items could not be read (${errText(e)}); this post stays as it is`);
        }
        if (isResult(got)) return got;
        item = got.item;
      } else if (pools?.items) {
        let list: unknown[];
        try {
          list = await pools.items(ctx, undefined, MAX_LIMIT);
        } catch (e) {
          return failed(`the waiting items could not be read (${errText(e)}); this post stays as it is`);
        }
        const takesLinks = rules.itemsTakeLinks !== false;
        const pick = pickItem(list, { topic, url }, { unit: rules.itemUnit, links: takesLinks, match: rules.itemMatch, ...(pools.itemText ? { text: pools.itemText } : {}) });
        if ('item' in pick) item = pick.item;
        else if (!url || !takesLinks) return notFound(pick.none);
      }
      const m = metered(ctx.meter);
      const made = await paid(m, 'the swap', () => engine(ctx, { recipe: clone(r), target, topic, url, ...(item !== undefined ? { item } : {}) }, m));
      if (isResult(made)) return withSpent(made, m.spent);
      // A new post leaves this one's fields as they are, but the message still has to render, check and look at the
      // post before it can report: with nothing touched, render drew nothing and look/report could never pass. So a
      // new post counts the whole post as touched (as the video kits already say), and render redraws it as it is.
      if ('newPost' in made) return ok(made.newPost.summary, made.newPost.touched?.length ? made.newPost.touched : [{ element: 'post', what: 'structure' }], { spentUsd: m.spent, data: made.newPost.data });
      if ('change' in made) {
        const c = made.change;
        return commit(adapter, ctx, { ...c, factsChanged: c.factsChanged ?? true, spentUsd: Math.max(m.spent, c.spentUsd ?? 0) });
      }
      const applied = await applyPatch(adapter, ctx, r, made.patch, 'swap');
      if (isResult(applied)) return withSpent(applied, m.spent);
      const x = madeExtras(made);
      return commit(adapter, ctx, changeOf(r, applied, { summary: `Swapped in a new item: ${applied.paths.join(', ')}.${x.note}`, setAside: x.setAside, data: x.data, factsChanged: true, spentUsd: m.spent }));
    },
  };
}
