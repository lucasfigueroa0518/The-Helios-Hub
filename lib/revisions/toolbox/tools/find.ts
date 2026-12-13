/**
 * `find`: a photo for a target from the type's finder, else the hub's shared finder. A url or attachment the
 * person gave goes first (credit recorded as theirs, the licence step set aside); photos already on the post and
 * the type's held photos are never picked again. The finder returns a patch through `set`'s checks.
 */
import type { ArgsOf, SetAside, ToolImpl } from '../../kit';
import { applyPatch, changeOf, commit, guardOf, paid, working } from '../commit';
import { generalPhoto, PHOTO_ESTIMATE_USD } from '../engines/photo';
import { mediaOnPost } from '../fields';
import { clone, metered, notFound, withSpent } from '../results';
import { isResult, type ToolboxOptions, type TypeAdapter } from '../types';
import { estimateOf, madeExtras, partOf } from './common';

export function findTool<R>(adapter: TypeAdapter<R>, opts: ToolboxOptions): ToolImpl<ArgsOf<'find'>> {
  const own = adapter.engines?.photo;
  const engine = own ?? generalPhoto(adapter, opts);
  return {
    estimateUsd: (a, post, plan) => estimateOf(adapter, 'find', a, post, own || a.url || a.attachment_id ? 0 : PHOTO_ESTIMATE_USD, plan),
    async run(ctx, a) {
      const g = await guardOf(adapter, ctx, 'find', a);
      if (g) return g;
      const r = working<R>(ctx);
      const part = partOf(adapter, r, a.target, 'find');
      if (isResult(part)) return part;
      const attachment = a.attachment_id ? ctx.attachments.find((x) => x.id === a.attachment_id) : undefined;
      if (a.attachment_id && !attachment) return notFound(`There is no attachment ${a.attachment_id} on this message.`);
      const url = a.url?.trim() || undefined;
      const exclude = new Set<string>([...mediaOnPost(adapter, r), ...((await adapter.heldPhotos?.(ctx)) ?? [])]);
      const m = metered(ctx.meter);
      const made = await paid(m, 'the photo finder', () => engine(ctx, { recipe: clone(r), target: part.target, query: a.query?.trim() || undefined, url, attachment, exclude, fields: part.fields }, m));
      if (isResult(made)) return withSpent(made, m.spent);
      const applied = await applyPatch(adapter, ctx, r, made.patch, 'photo finder');
      if (isResult(applied)) return withSpent(applied, m.spent);
      const supplied: SetAside[] = url || attachment ? [{ rule: 'photos come through the finder, licence checked', where: part.element.label }] : [];
      const x = madeExtras(made);
      return commit(adapter, ctx, changeOf(r, applied, { summary: `New photo: ${applied.paths.join(', ')}.${x.note}`, setAside: [...x.setAside, ...supplied], data: x.data, spentUsd: m.spent }));
    },
  };
}
