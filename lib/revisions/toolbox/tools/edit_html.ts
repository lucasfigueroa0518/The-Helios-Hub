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
/** The kit's designer (built on its own design call, e.g. designSlide). Spends through `m`; `ctx` is the post's (which job, which model), also on `input.ctx`. */
export type HtmlDesigner = (input: HtmlDesignInput, m: Metered, ctx: KitCtx) => Promise<{ html: string }>;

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

/**
 * A picture in HTML: an image, an inline drawing, a video or canvas, a CSS url(), a media placeholder, or an element
 * that says it is one (role="img", an aria-label: an icon or logo drawn by a class).
 */
const PICTURE = /<(?:img|svg|picture|video|canvas|object|embed)\b|url\(|\{\{[a-z_][a-z0-9_]*\}\}|\brole\s*=\s*["']?img\b|\baria-label\s*=\s*["'][^"']*[\p{L}\p{N}]/iu;
/** Words CSS draws itself (content: "MORNING DOWNLOAD" on a ::before or ::after). */
const CSS_WORDS = /\bcontent\s*:\s*(["'])((?:\\.|(?!\1).)*)\1/giu;

/**
 * HTML that draws nothing a reader sees: no words (the store's own textOf, else htmlText, plus words CSS draws) and no
 * picture (a plain colour or gradient only). Saving it over an element that showed something blanks the element
 * (live 2026-12-14, revision 8b2c76e6: the closer became a white page).
 */
export function showsNothing(html: string, textOf: (html: string) => string = htmlText): boolean {
  if (textOf(html) || PICTURE.test(html)) return false;
  for (const m of html.matchAll(CSS_WORDS)) if (/[\p{L}\p{N}]/u.test(m[2] ?? '')) return false;
  return true;
}

/** The person's words ask for an element with nothing on it ("a plain orange card, no text"): a blank save is then the ask. */
export function asksForBlank(words: string | undefined): boolean {
  return !!words && /\b(?:blank|plain|empty|solid\s+colou?r|no\s+(?:text|words|copy|writing)|without\s+(?:any\s+)?(?:text|words|copy)|nothing\s+on\s+it|just\s+(?:a\s+|the\s+)?colou?r)\b/i.test(words);
}

/** The refusal line for a blank save, or null: the new HTML shows nothing where the old showed something, and the person didn't ask for blank. */
export function blankProblem(next: string, current: string | null | undefined, o: { textOf?: (html: string) => string; request?: string } = {}): string | null {
  if (asksForBlank(o.request)) return null;
  // No current HTML: the element is drawn by its template, which shows something.
  if (current != null && current.trim() && showsNothing(current, o.textOf)) return null;
  return showsNothing(next, o.textOf) ? 'the new HTML shows nothing (no words and no picture where the element had them)' : null;
}

/** Why the new HTML can't be stored: designProblems, a dropped placeholder, or one the store doesn't know. */
export function htmlProblems(next: string, cur: { html: string; placeholders: readonly string[]; language: 'html' | 'scene-module' }, o: { textOf?: (html: string) => string; request?: string } = {}): string[] {
  // Links already in the current HTML stay allowed; anything new from outside is refused.
  const had = cur.html.match(/https?:\/\/[^\s"')<>]+/gi) ?? [];
  let out = designProblems(next, had);
  // A scene module is code: its own script and handlers are what it is made of, and a tag name inside one of its
  // strings loads nothing. What it may not do is reach outside its folder (moduleProblems).
  if (cur.language === 'scene-module') out = [...out.filter((p) => p !== 'it has a script' && p !== 'it has an event handler' && p !== 'it loads an outside page or file'), ...moduleProblems(next)];
  const blank = cur.language === 'html' ? blankProblem(next, cur.html, o) : null;
  if (blank) out.push(blank);
  for (const p of cur.placeholders) if (!next.includes(p)) out.push(`it drops the placeholder ${p} (keep every placeholder: they are the element's media)`);
  for (const p of new Set(next.match(/\{\{[a-z_][a-z0-9_]*\}\}/gi) ?? [])) if (!cur.placeholders.includes(p)) out.push(`it uses an unknown placeholder ${p}`);
  return out;
}

/** A scene module's string literals (quoted and the fixed parts of template literals), comments left out. */
function moduleStrings(code: string): string[] {
  const out: string[] = [];
  const re = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|\$\{[^}]*\}|[^`\\])*)`/g;
  for (const m of code.matchAll(re)) {
    const body = m[1] ?? m[2] ?? m[3];
    if (body != null) out.push(m[3] != null ? body.replace(/\$\{[^}]*\}/g, ' ') : body);
  }
  return out;
}

/** What a scene module may not do: load code or data from anywhere but its own folder, or run code from text. */
export function moduleProblems(code: string): string[] {
  const out: string[] = [];
  // Static imports from the folder only (./ or ../: the kit and its custom pieces); strings and comments don't count.
  const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  for (const m of bare.matchAll(/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]/g)) {
    const spec = m[1] ?? m[2] ?? '';
    if (!/^\.\.?\//.test(spec)) out.push(`it imports from outside its folder (${spec})`);
  }
  const code0 = bare.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");
  if (/(?<![.\w$])import\s*\(/.test(code0)) out.push('it imports code while it runs');
  if (/(?<![.\w$])(?:fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\b(?!\s*:)|\bnew\s+Worker\b/.test(code0)) out.push('it uses the network');
  if (/(?<![.\w$])eval\s*\(|\bnew\s+Function\b|(?<![.\w$])Function\s*\(/.test(code0)) out.push('it runs code from text');
  return [...new Set(out)];
}

/**
 * The words a scene module shows: its strings, without markup, interpolations, file paths or code values (colours,
 * sizes, point lists, transforms, single lowercase keywords). A code change that keeps its words is not a change of fact.
 */
export function moduleText(code: string): string {
  const keep = (s: string) => {
    const t = s.trim();
    if (!t) return false;
    if (/^\.{0,2}\//.test(t)) return false; // a path
    if (/^#[0-9a-f]{3,8}$/i.test(t)) return false; // a colour
    if (/^[a-z-]+\(.*\)$/i.test(t)) return false; // rgb(…), translate(…), url(…)
    if (/^[a-z][a-z0-9_-]*$/.test(t)) return false; // a keyword or an id
    if (/^-?[\d.]+(?:px|em|rem|deg|ms|s)$/.test(t) || /^-?[\d.]+%?(?:[\s,]+-?[\d.]+%?)+$/.test(t)) return false; // a size or a list of points (a lone number or percent is kept)
    return /[\p{L}\p{N}]/u.test(t);
  };
  return moduleStrings(code)
    .map((s) => htmlText(s.replace(/\\n/g, ' ')))
    .flatMap((s) => (keep(s) ? [s] : []))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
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
      // Not readable (a video's working folder is gone): a failed step the agent works around.
      if ('ok' in cur) return cur;
      const m = metered(ctx.meter);
      let next = given;
      if (!next) {
        const system = typeof designSystem === 'function' ? designSystem(ctx.post) : designSystem;
        const input: HtmlDesignInput = { designSystem: system, brief, ...(a.fresh ? {} : { current: cur.html }), placeholders: [...cur.placeholders], language: cur.language, element, ctx };
        const made = await paid(m, 'the designer', () => designer(input, m, ctx));
        if (isResult(made)) return withSpent(made, m.spent);
        next = typeof made.html === 'string' ? made.html.trim() : '';
        if (!next) return failed('the designer returned nothing, so the element was not changed', m.spent);
      }

      const textOf = store.textOf ?? htmlText;
      const problems = htmlProblems(next, cur, { textOf: store.textOf, request: ctx.request });
      if (problems.length) return bad(`The HTML was refused: ${problems.join('; ')}. Nothing was saved.`, m.spent);
      const saved = await store.save(ctx, element, next);
      if (!saved.ok) return withSpent(saved, m.spent);
      const label = ctx.post.view.elements.find((e) => e.id === element)?.label ?? element;
      return {
        ...saved,
        spentUsd: Math.max(saved.spentUsd ?? 0, m.spent),
        setAside: dedupeAside([{ rule: "the template's fixed design", where: label }, ...(saved.setAside ?? [])]),
        ...(saved.factsChanged || textOf(cur.html) !== textOf(next) ? { factsChanged: true } : {}),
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
