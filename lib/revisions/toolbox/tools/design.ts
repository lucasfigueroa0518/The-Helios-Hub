/**
 * `design` (D5, D6): a custom design for one element when no field of its template can make the change, from the
 * type's designer, else the shared general designer. Patches the element's design field; the template's fixed
 * design is the house rule set aside.
 */
import type { ArgsOf, ToolImpl } from '../../kit';
import { applyPatch, changeOf, commit, guardOf, paid, working } from '../commit';
import { DESIGN_ESTIMATE_USD, generalDesigner } from '../engines/designer';
import { bad, clone, metered, withSpent } from '../results';
import { isResult, type ToolboxOptions, type TypeAdapter } from '../types';
import { briefOf, estimateOf, madeExtras, needsBrief, partOf } from './common';

export function designTool<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions): ToolImpl<ArgsOf<'design'>> {
  const own = adapter.engines?.designer;
  const engine = own ?? generalDesigner(adapter, opts);
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'design', a, post, own ? 0 : DESIGN_ESTIMATE_USD, plan),
    async run(ctx, a) {
      const brief = briefOf(a.brief);
      if (!brief && needsBrief(adapter, 'design')) return bad('design needs a brief: what the part should show that its template has no setting for.');
      const g = await guardOf(adapter, ctx, 'design', a);
      if (g) return g;
      const r = working<R>(ctx);
      const part = partOf(adapter, r, a.target, 'design');
      if (isResult(part)) return part;
      const m = metered(ctx.meter);
      const made = await paid(m, 'the designer', () => engine(ctx, { recipe: clone(r), target: part.target, brief, fields: part.fields }, m));
      if (isResult(made)) return withSpent(made, m.spent);
      const applied = await applyPatch(adapter, ctx, r, made.patch, 'designer');
      if (isResult(applied)) return withSpent(applied, m.spent);
      const x = madeExtras(made);
      const fixed = adapter.rules?.designAside === false ? [] : [{ rule: "the template's fixed design", where: part.element.label }];
      return commit(adapter, ctx, changeOf(r, applied, { summary: `Made a custom design for ${part.element.label}.${x.note}`, setAside: [...fixed, ...x.setAside], data: x.data, spentUsd: m.spent }));
    },
  };
}
