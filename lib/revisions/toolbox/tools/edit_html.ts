/**
 * `edit_html`: change one element's HTML directly, the route when no field or template tool can make the change.
 * The kit's HtmlStore holds the HTML (media as placeholders) and marks the element hand-edited when it saves; from
 * then on the agent refuses set, write and design on it outside the paths the store keeps open (agent.ts kitTool).
 *
 * `html`: the new HTML as is, free. `brief`: the kit's designer changes the current HTML (or, `fresh`, redraws it
 * from the brief alone). Either way the result goes through designProblems and must keep every placeholder.
 */
import type { ArgsOf, HtmlStore, KitCtx, RevisionKit, ToolImpl, ToolResult } from '../../kit';
import { elementOfTarget } from '../../kit';
import { paid } from '../commit';
import { designProblems, htmlText } from '../engines/designer';
import { bad, dedupeAside, failed, metered, notFound, withSpent } from '../results';
import { isResult, type Metered } from '../types';
import { briefOf } from './common';

/** What a kit's designer gets for a brief: its design system, the brief, the current HTML (left out when fresh), its placeholders. */
export type HtmlDesignInput = { designSystem: string; brief: string; current?: string; placeholders: string[]; language: 'html' | 'scene-module' };
/** The kit's designer (built on its own design call, e.g. designSlide). Spends through `m`. */
export type HtmlDesigner = (input: HtmlDesignInput, m: Metered) => Promise<{ html: string }>;

const htmlOfArgs = (v: unknown): string => (typeof v === 'string' && v.trim() ? v : '');

/** Why the new HTML can't be stored: designProblems, a dropped placeholder, or one the store doesn't know. */
export function htmlProblems(next: string, cur: { html: string; placeholders: readonly string[]; language: 'html' | 'scene-module' }): string[] {
  // Links already in the current HTML stay allowed; anything new from outside is refused.
  const had = cur.html.match(/https?:\/\/[^\s"')<>]+/gi) ?? [];
  let out = designProblems(next, had);
  // A scene module is code: its own script and handlers are what it is made of.
  if (cur.language === 'scene-module') out = out.filter((p) => p !== 'it has a script' && p !== 'it has an event handler');
  for (const p of cur.placeholders) if (!next.includes(p)) out.push(`it drops the placeholder ${p} (keep every placeholder: they are the element's media)`);
  for (const p of new Set(next.match(/\{\{[a-z_][a-z0-9_]*\}\}/gi) ?? [])) if (!cur.placeholders.includes(p)) out.push(`it uses an unknown placeholder ${p}`);
  return out;
}

export function editHtmlTool(store: HtmlStore, designer: HtmlDesigner, designSystem: string, designUsd: number): ToolImpl<ArgsOf<'edit_html'>> {
  return {
    estimateUsd: (a) => (htmlOfArgs(a.html) ? 0 : designUsd),
    // Editing HTML can change its words, so cost prices the fact check; it runs only when the words did change.
    checksFacts: () => true,
    async run(ctx: KitCtx, a): Promise<ToolResult> {
      const given = htmlOfArgs(a.html);
      const brief = briefOf(a.brief);
      if (!given === !brief) return bad('edit_html needs exactly one of html (the new HTML as is) or brief (what the designer should change).');
      if (a.fresh && given) return bad('fresh redraws from a brief: give a brief, not html.');
      const element = elementOfTarget(ctx.post, a.target);
      if (!element) return bad('edit_html needs a target: an element id or a field path from read_post.');
      const editable = store.elements(ctx.post);
      if (!editable.includes(element)) return notFound(`${element} has no HTML to edit. edit_html works on: ${editable.join(', ') || 'nothing on this post'}.`);

      const cur = await store.htmlOf(ctx, element);
      const m = metered(ctx.meter);
      let next = given;
      if (!next) {
        const input: HtmlDesignInput = { designSystem, brief, ...(a.fresh ? {} : { current: cur.html }), placeholders: [...cur.placeholders], language: cur.language };
        const made = await paid(m, 'the designer', () => designer(input, m));
        if (isResult(made)) return withSpent(made, m.spent);
        next = typeof made.html === 'string' ? made.html.trim() : '';
        if (!next) return failed('the designer returned nothing, so the element was not changed', m.spent);
      }

      const problems = htmlProblems(next, cur);
      if (problems.length) return bad(`The HTML was refused: ${problems.join('; ')}. Nothing was saved.`, m.spent);
      const saved = await store.save(ctx, element, next);
      if (!saved.ok) return withSpent(saved, m.spent);
      const label = ctx.post.view.elements.find((e) => e.id === element)?.label ?? element;
      return {
        ...saved,
        spentUsd: Math.max(saved.spentUsd ?? 0, m.spent),
        setAside: dedupeAside([{ rule: "the template's fixed design", where: label }, ...(saved.setAside ?? [])]),
        ...(saved.factsChanged || htmlText(cur.html) !== htmlText(next) ? { factsChanged: true } : {}),
      };
    },
  };
}

/** Gives a kit its HTML store and the edit_html tool on it together, so a kit never has one without the other. */
export function withHtml<K extends RevisionKit>(kit: K, store: HtmlStore, designer: HtmlDesigner, designSystem: string, designUsd: number): K {
  kit.html = store;
  kit.tools.edit_html = editHtmlTool(store, designer, designSystem, designUsd);
  return kit;
}
