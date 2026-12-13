/** `arrange`: add, remove, move, split, merge, duplicate or cover, done by the type; the shared layer checks the op and sets aside the min/max house rule. */
import type { ArgsOf, SetAside, ToolImpl } from '../../kit';
import { bad } from '../results';
import type { TypeAdapter } from '../types';
import { estimateOf } from './common';
import { ARRANGE_OPS, runStructural } from './structure';

export function arrangeTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'arrange'>> | undefined {
  const own = adapter.arrange;
  if (!own) return undefined;
  const rules = adapter.rules ?? {};
  const count = (r: R) => (rules.count ? rules.count(r) : adapter.elements(r).length);
  const unit = rules.unit ?? 'elements';
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'arrange', a, post, 0, plan),
    run(ctx, a) {
      if (!(ARRANGE_OPS as readonly string[]).includes(a.op)) return Promise.resolve(bad(`arrange op is one of: ${ARRANGE_OPS.join(', ')}.`));
      if (a.to != null && (!Number.isInteger(a.to) || a.to < 1)) return Promise.resolve(bad('to is a position, counted from 1.'));
      return runStructural(adapter, ctx, 'arrange', a, (r) => own.call(adapter, ctx, r, a), (before, c) => {
        const was = count(before);
        const now = count(c.next);
        const out: SetAside[] = [];
        if (rules.minElements != null && now < rules.minElements && now < was) out.push({ rule: `at least ${rules.minElements} ${unit}`, where: 'post' });
        if (rules.maxElements != null && now > rules.maxElements && now > was) out.push({ rule: `at most ${rules.maxElements} ${unit}`, where: 'post' });
        return out;
      });
    },
  };
}
