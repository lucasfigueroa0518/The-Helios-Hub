/**
 * The Wild Card HtmlStore: a frame's HTML is the composer's HTML for it (post.composed.frames[n].html, the asset
 * files by their paths as they are). edit_html saves the HTML, marks the frame hand-edited and draws it straight away
 * with the renderer, without the composer, so a frame whose pictures are not on this machine fails the tool with a
 * plain note (not the run). The other frames are untouched; the reviewer runs on the post afterwards.
 */
import type { HtmlStore, KitCtx, LoadedPost, ToolResult } from '../../kit';
import { commit, failed, guardOf, isResult, metered, paid, withSpent, working, type Metered, type TypeAdapter } from '../../toolbox';
import { adapterElementOf } from '../../toolbox/tools/edit_html';
import { shownText, type StepIn, type WcRecipe, type WildCardSteps } from '../wild-card';

export const frameId = (n: number) => `frame-${n}`;
const frameNo = (element: string): number | null => {
  const m = /^frame-(\d+)$/.exec(element);
  return m ? Number(m[1]) : null;
};
const composedOf = (post: LoadedPost) => (post.recipe as WcRecipe).post?.composed.frames ?? [];

export type WildCardHtmlStoreOptions = {
  adapter: TypeAdapter<WcRecipe>;
  steps: (ctx: KitCtx) => Promise<WildCardSteps>;
  stepIn: (r: WcRecipe) => StepIn;
  /** Records what a step spent (also when it failed). */
  charge: (ctx: KitCtx, postId: string, m: Metered) => Promise<void>;
  /** The post changed in this message: the reviewer runs on it in type_checks. */
  changed: (ctx: KitCtx) => void;
};

export function wildCardHtmlStore(o: WildCardHtmlStoreOptions): HtmlStore {
  return {
    elements: (post) => composedOf(post).map((f) => frameId(f.n)),
    elementOf: adapterElementOf(o.adapter),

    async htmlOf(ctx, element) {
      const n = frameNo(element);
      const f = n === null ? undefined : composedOf(ctx.post).find((x) => x.n === n);
      if (!f) return failed(`${element} has no composed HTML to read`) as Extract<ToolResult, { ok: false }>;
      return { html: f.html, placeholders: [], language: 'html' as const };
    },

    async save(ctx, element, html): Promise<ToolResult> {
      const g = await guardOf(o.adapter, ctx, 'edit_html', { element });
      if (g) return g;
      const r = working<WcRecipe>(ctx);
      const n = frameNo(element);
      const f = n === null ? undefined : r.post?.composed.frames.find((x) => x.n === n);
      if (!r.post || !f || n === null) return failed(`${element} has no composed HTML, so nothing was changed`);
      f.html = html;
      f.handEdited = true;
      const m = metered(ctx.meter);
      const steps = await o.steps(ctx);
      const out = await paid(m, `drawing frame ${n}`, () => steps.drawFrames({ ...o.stepIn(r), draw: [n] }, m));
      await o.charge(ctx, r.id, m);
      if (isResult(out)) return withSpent(out, m.spent);
      o.changed(ctx);
      const next: WcRecipe = { ...r, frames: out.frames, post: { ...out.post, caption: r.caption } };
      return commit(o.adapter, ctx, { next, summary: `Edited the HTML of frame ${n} and drew it again (the composer was not run).`, touched: [{ element, what: 'look' }], spentUsd: m.spent });
    },

    textOf: (html) => shownText(html),

    handEdited: (post) => new Set(composedOf(post).filter((f) => f.handEdited === true).map((f) => frameId(f.n))),

    // The caption keeps working; a frame's picture changes inside its HTML, and its words with edit_html.
    stillOpen: (path) => path === 'caption' || path.startsWith('caption/'),
  };
}

