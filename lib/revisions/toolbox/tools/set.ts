/**
 * `set`: one value the agent already has into one field. Never calls a model. The whole check is `setValue`
 * (commit.ts): field lookup, locked refusal, kind/options/max, already-that-value refusal, `apply`, caption rule.
 */
import type { ArgsOf, ToolImpl } from '../../kit';
import { changeOf, commit, guardOf, setValue, working } from '../commit';
import { findField } from '../fields';
import { isResult, type TypeAdapter } from '../types';

export function setTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'set'>> {
  return {
    estimateUsd(a, post, plan) {
      const r = post.recipe as R;
      const def = findField(adapter, r, String(a.path ?? ''));
      if (def?.knockOnUsd) return def.knockOnUsd(a.value, r, plan);
      return adapter.estimates?.set?.(a, post, plan) ?? 0;
    },
    // A field that can change a fact is fact-checked after the set (kitTool), so the agent prices that check.
    checksFacts: (a, post) => !!findField(adapter, post.recipe as R, String(a.path ?? ''))?.facts,
    async run(ctx, a) {
      const g = await guardOf(adapter, ctx, 'set', a);
      if (g) return g;
      const r = working<R>(ctx);
      const res = await setValue(adapter, ctx, r, String(a.path ?? ''), a.value);
      if (isResult(res)) return res;
      return commit(adapter, ctx, changeOf(r, res));
    },
  };
}
