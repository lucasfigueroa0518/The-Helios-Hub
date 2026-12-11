/** `browse`: list a pool (photos, items, music, sfx, voices). A pool the type doesn't have answers not_for_this_type. */
import type { ArgsOf, BrowsePool, ToolImpl } from '../../kit';
import { clampLimit } from '../pools';
import { errText, failed, notFor, ok } from '../results';
import type { PoolFn, TypeAdapter } from '../types';

export const BROWSE_POOLS: readonly BrowsePool[] = ['photos', 'items', 'music', 'sfx', 'voices'];

/** The pools a type lists (its `pools` minus the swap_item hooks). */
export const poolsOf = <R>(adapter: TypeAdapter<R>): Partial<Record<BrowsePool, PoolFn>> =>
  Object.fromEntries(BROWSE_POOLS.filter((p) => typeof adapter.pools?.[p] === 'function').map((p) => [p, adapter.pools![p]!]));

export function browseTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'browse'>> | undefined {
  const pools = poolsOf(adapter);
  const have = Object.keys(pools);
  if (!have.length) return undefined;
  const rules = adapter.rules ?? {};
  return {
    estimateUsd: () => 0,
    async run(ctx, a) {
      const fn = pools[a.pool];
      if (!fn) return notFor(adapter.notFor?.browse ? `${adapter.notFor.browse} (browse has: ${have.join(', ')}.)` : `${adapter.label} posts have no ${a.pool} to browse (they have: ${have.join(', ')}).`);
      const limit = clampLimit(a.limit, rules.browseLimit, rules.browseMax);
      const query = a.query?.trim().toLowerCase() || undefined;
      let items: unknown[];
      try {
        items = await fn(ctx, query, limit);
      } catch (e) {
        return failed(`could not list ${a.pool}: ${errText(e)}`);
      }
      const list = items.slice(0, limit);
      return ok(`${list.length} from ${a.pool}`, [], { data: list });
    },
  };
}
