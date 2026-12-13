/** `time`: place, move or remove something in time, done by the type; the shared layer checks the op and the times. */
import type { ArgsOf, ToolImpl } from '../../kit';
import { bad } from '../results';
import type { TypeAdapter } from '../types';
import { estimateOf } from './common';
import { runStructural, TIME_OPS } from './structure';

export function timeTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'time'>> | undefined {
  const own = adapter.time;
  if (!own) return undefined;
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'time', a, post, 0, plan),
    run(ctx, a) {
      if (!(TIME_OPS as readonly string[]).includes(a.op)) return Promise.resolve(bad(`time op is one of: ${TIME_OPS.join(', ')}.`));
      if (typeof a.what !== 'string' || !a.what.trim()) return Promise.resolve(bad('time needs what to place, move or remove.'));
      // `remove` names what goes; it needs no time.
      const timed = a.op !== 'remove' || a.at_ms != null;
      if (timed && (typeof a.at_ms !== 'number' || !Number.isFinite(a.at_ms) || a.at_ms < 0)) return Promise.resolve(bad('at_ms is a time in milliseconds from the start.'));
      if (timed && a.end_ms != null && (!Number.isFinite(a.end_ms) || a.end_ms < a.at_ms)) return Promise.resolve(bad('end_ms comes after at_ms.'));
      return runStructural(adapter, ctx, 'time', a, (r) => own.call(adapter, ctx, r, a));
    },
  };
}
