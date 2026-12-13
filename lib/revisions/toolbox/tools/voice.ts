import type { ArgsOf, ToolImpl } from '../../kit';
import { guardOf, working } from '../commit';
import { viewOf } from '../fields';
import { bad } from '../results';
import type { TypeAdapter } from '../types';
import { estimateOf } from './common';

export function voiceTool<R>(adapter: TypeAdapter<R>): ToolImpl<ArgsOf<'voice'>> | undefined {
  const own = adapter.voice;
  if (!own) return undefined;
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'voice', a, post, 0, plan),
    async run(ctx, a) {
      if (a.speed != null && !Number.isFinite(Number(a.speed))) return bad('speed is a number.');
      if (a.pause_ms != null && (!Number.isFinite(Number(a.pause_ms)) || Number(a.pause_ms) < 0)) return bad('pause_ms is a time in milliseconds.');
      const g = await guardOf(adapter, ctx, 'voice', a);
      if (g) return g;
      const res = await own.call(adapter, ctx, working<R>(ctx), a);
      const got = await adapter.load(ctx.q, ctx.refs);
      if (got) {
        ctx.post.recipe = got.recipe;
        ctx.post.files = got.files;
        ctx.post.view = viewOf(adapter, got.recipe, got.status);
      }
      return res;
    },
  };
}
