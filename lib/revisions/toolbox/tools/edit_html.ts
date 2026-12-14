/**
 * `edit_html`: change one element's HTML directly, the route when no field or template tool can make the change.
 * The kit's HtmlStore holds the HTML (media as placeholders) and marks the element hand-edited when it saves; from
 * then on the agent refuses set, write and design on it outside the paths the store keeps open (agent.ts kitTool).
 *
 * `html`: the new HTML as is, free. `brief`: the kit's designer changes the current HTML (or, `fresh`, redraws it
 * from the brief alone). Either way the result goes through designProblems and must keep every placeholder.
 */
import type { ArgsOf, HtmlStore, KitCtx, LoadedPost, RevisionKit, Target, ToolImpl, ToolResult } from '../../kit';
import { paid } from '../commit';
import { designProblems, htmlText } from '../engines/designer';
import { normPath } from '../fields';
import { bad, dedupeAside, failed, metered, notFound, withSpent } from '../results';
import { isResult, type Metered, type TypeAdapter } from '../types';
import { briefOf, partOf } from './common';

/** What a kit's designer gets for a brief: its design system, the brief, the current HTML (left out when fresh), its placeholders. */
export type HtmlDesignInput = {
  designSystem: string;
  brief: string;
  current?: string;
  placeholders: string[];
  language: 'html' | 'scene-module';
  /** The element being edited and the message's context, for a designer that has to know which one (Wild Card's frame). */
  element: string;
  ctx: KitCtx;
};
/** The kit's designer (built on its own design call, e.g. designSlide). Spends through `m`. */
export type HtmlDesigner = (input: HtmlDesignInput, m: Metered) => Promise<{ html: string }>;

/** A kit's design system: fixed, or read from the post (a Wild Card look, a pillar's look note). */
export type DesignSystemOf = string | ((post: LoadedPost) => string);

/** A target with its path normalized (no leading or trailing slash), as every tool reads it. */
const normTarget = (t: Target | undefined): Target | undefined => (t ? { ...t, ...(t.path !== undefined ? { path: normPath(t.path) } : {}) } : t);

/**
 * HtmlStore.elementOf for a kit built on a toolbox adapter: the element partOf lands on (the adapter's
 * defaultTarget, resolveTarget and its aliases, fields served by field()), so the hand-edited refusal and edit_html
 * resolve exactly as the kit's own tools do.
 */
export function adapterElementOf<R>(adapter: Pick<TypeAdapter<R>, 'elements' | 'resolveTarget' | 'defaultTarget' | 'field'>): HtmlStore['elementOf'] {
  return (post, target, tool) => {
    const part = partOf(adapter as TypeAdapter<R>, post.recipe as R, normTarget(target), tool);
    return isResult(part) ? null : (part.target.element ?? null);
  };
}

/** HtmlStore.elementOf for a kit without an adapter: its `element`, else the view element whose fields hold the normalized path. */
export const viewElementOf: HtmlStore['elementOf'] = (post, target) => {
  const t = normTarget(target);
  if (t?.element) return post.view.elements.some((e) => e.id === t.element) ? t.element : null;
  if (!t?.path) return null;
  return post.view.elements.find((e) => e.fields.some((f) => normPath(f.path) === t.path))?.id ?? null;
};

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

export function editHtmlTool(store: HtmlStore, designer: HtmlDesigner, designSystem: DesignSystemOf, designUsd: number): ToolImpl<ArgsOf<'edit_html'>> {
  return {
    estimateUsd: (a) => (htmlOfArgs(a.html) ? 0 : designUsd),
    // Editing HTML can change its words, so cost prices the fact check; it runs only when the words did change.
    checksFacts: () => true,
    async run(ctx: KitCtx, a): Promise<ToolResult> {
      const given = htmlOfArgs(a.html);
      const brief = briefOf(a.brief);
      if (!given === !brief) return bad('edit_html needs exactly one of html (the new HTML as is) or brief (what the designer should change).');
      if (a.fresh && given) return bad('fresh redraws from a brief: give a brief, not html.');
      const element = store.elementOf(ctx.post, a.target, 'edit_html');
      if (!element) return bad('edit_html needs a target on this post: an element id or a field path from read_post.');
      const editable = store.elements(ctx.post);
      if (!editable.includes(element)) return notFound(`${element} has no HTML to edit. edit_html works on: ${editable.join(', ') || 'nothing on this post'}.`);

      const cur = await store.htmlOf(ctx, element);
      const m = metered(ctx.meter);
      let next = given;
      if (!next) {
        const system = typeof designSystem === 'function' ? designSystem(ctx.post) : designSystem;
        const input: HtmlDesignInput = { designSystem: system, brief, ...(a.fresh ? {} : { current: cur.html }), placeholders: [...cur.placeholders], language: cur.language, element, ctx };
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
export function withHtml<K extends RevisionKit>(kit: K, store: HtmlStore, designer: HtmlDesigner, designSystem: DesignSystemOf, designUsd: number): K {
  kit.html = store;
  kit.tools.edit_html = editHtmlTool(store, designer, designSystem, designUsd);
  return kit;
}
