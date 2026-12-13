/** `generate`: a made image or clip from the type's media maker. A type with none has no `generate` tool. */
import type { ArgsOf, ToolImpl } from '../../kit';
import { applyPatch, changeOf, commit, guardOf, paid, working } from '../commit';
import { bad, clone, metered, withSpent } from '../results';
import { isResult, type TypeAdapter } from '../types';
import { briefOf, estimateOf, madeExtras, needsBrief, partOf } from './common';

export function generateTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'generate'>> | undefined {
  const engine = adapter.engines?.media;
  if (!engine) return undefined;
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'generate', a, post, 0, plan),
    async run(ctx, a) {
      const brief = briefOf(a.brief);
      if (!brief && needsBrief(adapter, 'generate')) return bad('generate needs a brief: what the picture or clip should show.');
      if (a.kind !== 'image' && a.kind !== 'clip') return bad('generate kind is image or clip.');
      const g = await guardOf(adapter, ctx, 'generate', a);
      if (g) return g;
      const r = working<R>(ctx);
      const part = partOf(adapter, r, a.target, 'generate');
      if (isResult(part)) return part;
      const m = metered(ctx.meter);
      const made = await paid(m, `the ${a.kind}`, () => engine(ctx, { recipe: clone(r), target: part.target, kind: a.kind, brief }, m));
      if (isResult(made)) return withSpent(made, m.spent);
      const applied = await applyPatch(adapter, ctx, r, made.patch, `${a.kind} maker`);
      if (isResult(applied)) return withSpent(applied, m.spent);
      const x = madeExtras(made);
      return commit(adapter, ctx, changeOf(r, applied, { summary: `Made a new ${a.kind}: ${applied.paths.join(', ')}.${x.note}`, setAside: x.setAside, data: x.data, spentUsd: m.spent }));
    },
  };
}
