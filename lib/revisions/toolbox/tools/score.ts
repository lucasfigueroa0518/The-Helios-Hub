/** `score`: music, sound effects or the mix, done by the type; the shared layer checks the op and the level. */
import type { ArgsOf, ToolImpl } from '../../kit';
import { bad } from '../results';
import type { TypeAdapter } from '../types';
import { estimateOf } from './common';
import { runStructural, SCORE_OPS } from './structure';

export function scoreTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'score'>> | undefined {
  const own = adapter.score;
  if (!own) return undefined;
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'score', a, post, 0, plan),
    run(ctx, a) {
      if (!(SCORE_OPS as readonly string[]).includes(a.op)) return Promise.resolve(bad(`score op is one of: ${SCORE_OPS.join(', ')}.`));
      if (a.level_db != null && !Number.isFinite(Number(a.level_db))) return Promise.resolve(bad('level_db is a number of decibels.'));
      if (a.op === 'mix' && a.level_db == null) return Promise.resolve(bad('score op mix needs level_db.'));
      return runStructural(adapter, ctx, 'score', a, (r) => own.call(adapter, ctx, r, a));
    },
  };
}
