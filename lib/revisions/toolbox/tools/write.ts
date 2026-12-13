/**
 * `write`: new words for a target's text fields from the type's writer, else the shared general writer. The
 * writer returns a patch; each value goes through `set`'s checks. Words can change facts: the engine checks them.
 */
import type { ArgsOf, ToolImpl } from '../../kit';
import { applyPatch, changeOf, commit, guardOf, paid, working } from '../commit';
import { generalWriter, WRITER_ESTIMATE_USD } from '../engines/writer';
import { bad, clone, metered, withSpent } from '../results';
import { isResult, type ToolboxOptions, type TypeAdapter } from '../types';
import { briefOf, estimateOf, madeExtras, needsBrief, partOf } from './common';

export function writeTool<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions): ToolImpl<ArgsOf<'write'>> {
  const own = adapter.engines?.writer;
  const engine = own ?? generalWriter(adapter, opts);
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'write', a, post, own ? 0 : WRITER_ESTIMATE_USD, plan),
    async run(ctx, a) {
      const brief = briefOf(a.brief);
      if (!brief && needsBrief(adapter, 'write')) return bad('write needs a brief: what the new words should do.');
      const g = await guardOf(adapter, ctx, 'write', a);
      if (g) return g;
      const r = working<R>(ctx);
      const part = partOf(adapter, r, a.target, 'write');
      if (isResult(part)) return part;
      if (part.field?.locked) return bad(`${part.field.path} can't be changed: ${part.field.locked}`);
      const fields = (part.field ? [part.field] : part.fields).filter((f) => f.kind === 'text' && !f.design && !f.locked);
      if (!fields.length) return bad(`${part.element.label} has no words to write; use set, find or design for its other fields.`);
      const m = metered(ctx.meter);
      const made = await paid(m, 'the writer', () => engine(ctx, { recipe: clone(r), target: part.target, brief, fields }, m));
      if (isResult(made)) return withSpent(made, m.spent);
      const applied = await applyPatch(adapter, ctx, r, made.patch, 'writer');
      if (isResult(applied)) return withSpent(applied, m.spent);
      const x = madeExtras(made);
      return commit(adapter, ctx, changeOf(r, applied, { summary: `Wrote ${applied.paths.join(', ')}.${x.note}`, setAside: x.setAside, data: x.data, factsChanged: true, spentUsd: m.spent }));
    },
  };
}
