/**
 * Theme follow-ons: a template that restyles a frame or slide for its backdrop (or canvas) changes more than the fill
 * when that field is set: its accent colors, logo treatment and headline and arrow colors come with it. A tool result
 * that changed the field names those as follow-ons on that element, so the checker expects them instead of calling
 * them "changed without being asked" (Tommy's first live run, revision 22779ea3: a white theme across the post).
 */
import type { FollowOn, KitCtx, RevisionKit, ToolResult } from '../kit';

export type ThemeOf = (recipe: unknown) => ReadonlyMap<string, string>;

/** The follow-ons for every element whose theme changed between `before` and `after`. */
export function themeFollows(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>, field: string, restyles: string): FollowOn[] {
  const out: FollowOn[] = [];
  for (const [element, color] of after) {
    if (before.get(element) === color) continue;
    out.push({ element, what: 'look', why: `the template's styling for the ${color} ${field} (${restyles})` });
  }
  return out;
}

/** Wraps every tool of the kit (call before withHtml: edit_html draws its own look) to add theme follow-ons. */
export function withThemeFollows<K extends RevisionKit>(kit: K, themeOf: ThemeOf, field: string, restyles: string): K {
  for (const impl of Object.values(kit.tools)) {
    const run = impl.run.bind(impl) as (ctx: KitCtx, a: unknown) => Promise<ToolResult>;
    (impl as { run: typeof run }).run = async (ctx, a) => {
      let before: ReadonlyMap<string, string>;
      try {
        before = themeOf(ctx.post.recipe);
      } catch {
        return run(ctx, a);
      }
      const res = await run(ctx, a);
      if (!res.ok) return res;
      let follows: FollowOn[];
      try {
        follows = themeFollows(before, themeOf(ctx.post.recipe), field, restyles);
      } catch {
        return res;
      }
      const had = new Set((res.follows ?? []).map((f) => `${f.element}|${f.why}`));
      const add = follows.filter((f) => !had.has(`${f.element}|${f.why}`));
      return add.length ? { ...res, follows: [...(res.follows ?? []), ...add] } : res;
    };
  }
  return kit;
}

/** What the slide template restyles with its canvas (SlideTemplate's data-canvas: hook, verb and note colors). */
export const SLIDE_CANVAS_RESTYLES = 'its accent colors and hook, verb and note colors on that slide';
/** Each slide's canvas by element, for the slide kits (carousels: slide-N; Last Few Days: cover, story-N, follow). */
export const canvasesOf = (elementOf: (k: number, total: number) => string = (k) => `slide-${k}`): ThemeOf => (r) => {
  const slides = (r as { render: { slides: { canvas?: string | null }[] } }).render.slides;
  return new Map(slides.map((s, i) => [elementOf(i + 1, slides.length), s.canvas ?? 'black'] as const));
};
