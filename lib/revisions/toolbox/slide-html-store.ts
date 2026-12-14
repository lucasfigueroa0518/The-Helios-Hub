/**
 * The HtmlStore for the kits that draw a slide from a template and let a custom HTML replace it (Carousels, Last Few
 * Days, AI Events, Field Notes). Each kit keeps the field it already has, so nothing is migrated:
 *   key 'customDesign': slide.customDesign = { html, brief: 'edit_html', at, handEdited: true }
 *   key 'customHtml':    slide.customHtml = the html, slide.handEdited = true
 * `htmlOf` is the stored HTML, else the template's drawing of that slide (a placeholder turns a media URL back into
 * its `{{name}}`, as the kit's render swaps it in again). The kit's render already draws a stored custom HTML, so
 * saving only has to store it and mark it hand-edited.
 */
import type { DesignInput } from '../kits/carousels/design-live';
import type { HtmlStore, KitCtx, LoadedPost, ToolResult } from '../kit';

import { changeOf, commit, guardOf, recipeOf, working } from './commit';
import { failed } from './results';
import { adapterElementOf, type HtmlDesigner } from './tools/edit_html';
import type { Metered, TypeAdapter } from './types';

type Row = Record<string, unknown>;

export type SlideHtmlStoreOptions<R> = {
  adapter: TypeAdapter<R>;
  /** The stored slide rows, in order. */
  slides: (r: R) => Row[];
  /** The render post the template draws from (what `slideHtml` takes). */
  renderPost: (r: R) => unknown;
  /** One slide (0-based) as the template draws it. */
  slideHtml: (post: unknown, index: number, ctx: KitCtx) => Promise<string>;
  key: 'customDesign' | 'customHtml';
  /** Media that stay `{{name}}` in the HTML: the URL (or data URI) the template draws for that slide, or null when it has none. */
  placeholders?: Record<string, (post: unknown, index: number) => string | null>;
  /** The element id of slide n (1-based). Default `slide-N`. */
  elementOfSlide?: (r: R, n: number) => string;
  /** Paths (beyond captions, alt text, photos and clearing the custom design) that still work on a hand-edited slide. */
  open?: (path: string, value: unknown) => boolean;
};

const html = (row: Row | undefined, key: 'customDesign' | 'customHtml'): string => {
  const v = row?.[key];
  const s = key === 'customDesign' ? (v as { html?: unknown } | undefined)?.html : v;
  return typeof s === 'string' && s.trim() ? s : '';
};

/** Whether this slide's stored HTML was written by edit_html. */
export function isHandEdited(row: Row | undefined, key: 'customDesign' | 'customHtml'): boolean {
  if (!html(row, key)) return false;
  return key === 'customDesign' ? (row!.customDesign as { handEdited?: unknown }).handEdited === true : row!.handEdited === true;
}

/** Clears the hand-edited mark of a slide whose custom HTML was removed. */
export function clearHandEdited(row: Row): void {
  delete row.handEdited;
}

/** Every media URL a slide draws, in a fixed order, so a changed photo lines up with the one it replaced. */
export function mediaUrlsOf(row: Row | undefined): string[] {
  if (!row) return [];
  const out: string[] = [];
  const add = (v: unknown) => out.push(typeof v === 'string' ? v : '');
  add(row.photoUrl);
  const cover = row.lfdCover as { photos?: Array<{ url?: unknown }>; image?: { url?: unknown }; meme?: { url?: unknown } } | undefined;
  for (const p of cover?.photos ?? []) add(p?.url);
  add(cover?.image?.url);
  add(cover?.meme?.url);
  return out;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Every photo credit a slide prints, in a fixed order (parallel to mediaUrlsOf's photos). */
export function creditsOf(row: Row | undefined): string[] {
  if (!row) return [];
  const out: string[] = [];
  const add = (v: unknown) => out.push(typeof v === 'string' ? v : '');
  add(row.photoCredit);
  const cover = row.lfdCover as { photos?: Array<{ credit?: unknown }>; image?: { credit?: unknown }; meme?: { credit?: unknown } } | undefined;
  for (const p of cover?.photos ?? []) add(p?.credit);
  add(cover?.image?.credit);
  add(cover?.meme?.credit);
  return out;
}

/**
 * A photo changed on a hand-edited slide: the new URL replaces the old one inside its stored HTML (a custom slide
 * keeps its photos inline). Mutates `next`. Returns the slides (0-based) it changed.
 */
export function followPhotos(next: Row[], prev: Row[], key: 'customDesign' | 'customHtml'): number[] {
  const changed: number[] = [];
  next.forEach((row, i) => {
    if (!isHandEdited(row, key)) return;
    const was = mediaUrlsOf(prev[i]);
    const now = mediaUrlsOf(row);
    let text = html(row, key);
    const before = text;
    now.forEach((url, j) => {
      const old = was[j];
      if (!url || !old || old === url) return;
      text = text.split(old).join(url).split(escapeHtml(old)).join(escapeHtml(url));
    });
    // The slide prints the photo's credit too: the new credit replaces the old one where the HTML shows it.
    const creditWas = creditsOf(prev[i]);
    creditsOf(row).forEach((credit, j) => {
      const old = creditWas[j];
      if (!credit || !old || old === credit) return;
      text = text.split(escapeHtml(old)).join(escapeHtml(credit)).split(old).join(credit);
    });
    if (text === before) return;
    if (key === 'customDesign') (row.customDesign as { html: string }).html = text;
    else row.customHtml = text;
    changed.push(i);
  });
  return changed;
}

/** A slide store, which also gives a designer the slide's own fields and its neighbours'. */
export type SlideHtmlStore = HtmlStore & { slideContext(post: LoadedPost, element: string): { slide: Row; neighbours: Row[] } | null };

const plain = (row: Row | undefined): Row => {
  const { customDesign: _d, customHtml: _h, handEdited: _e, ...rest } = row ?? {};
  return rest;
};

export function slideHtmlStore<R>(o: SlideHtmlStoreOptions<R>): SlideHtmlStore {
  const tokenOf = (name: string) => `{{${name}}}`;
  const slidesOf = (post: LoadedPost) => o.slides(post.recipe as R);
  const nameOf = (r: R, n: number) => o.elementOfSlide?.(r, n) ?? `slide-${n}`;
  const indexOf = (r: R, element: string): number => o.slides(r).findIndex((_, i) => nameOf(r, i + 1) === element);

  return {
    slideContext(post, element) {
      const r = post.recipe as R;
      const i = indexOf(r, element);
      if (i < 0) return null;
      const rows = o.slides(r);
      return { slide: plain(rows[i]), neighbours: [rows[i - 1], rows[i + 1]].filter((x): x is Row => !!x).map(plain) };
    },
    elements: (post) => slidesOf(post).map((_, i) => nameOf(post.recipe as R, i + 1)),
    elementOf: adapterElementOf(o.adapter),

    async htmlOf(ctx: KitCtx, element: string) {
      const r = recipeOf<R>(ctx);
      const i = indexOf(r, element);
      if (i < 0) throw new Error(`${element} is not a slide of this post`);
      const stored = html(o.slides(r)[i], o.key);
      const post = o.renderPost(r);
      let text = stored || (await o.slideHtml(post, i, ctx));
      const tokens: string[] = [];
      for (const [name, valueOf] of Object.entries(o.placeholders ?? {})) {
        const token = tokenOf(name);
        if (!stored) {
          const value = valueOf(post, i);
          if (value) text = text.split(value).join(token).split(escapeHtml(value)).join(token);
        }
        if (text.includes(token)) tokens.push(token);
      }
      return { html: text, placeholders: tokens, language: 'html' as const };
    },

    async save(ctx: KitCtx, element: string, text: string): Promise<ToolResult> {
      const g = await guardOf(o.adapter, ctx, 'edit_html', { element });
      if (g) return g;
      const next = working<R>(ctx);
      const i = indexOf(next, element);
      const row = i < 0 ? undefined : o.slides(next)[i];
      if (!row) return failed(`${element} is not a slide of this post, so nothing was changed`);
      if (o.key === 'customDesign') row.customDesign = { html: text, brief: 'edit_html', at: ctx.now().toISOString(), handEdited: true };
      else {
        row.customHtml = text;
        row.handEdited = true;
      }
      return commit(o.adapter, ctx, changeOf(next, { summary: '', touched: [], setAside: [], factsChanged: false, paths: [] }, { summary: `Edited the HTML of ${element}.`, touched: [{ element, what: 'look' }] }));
    },

    handEdited: (post) => new Set(slidesOf(post).flatMap((row, i) => (isHandEdited(row, o.key) ? [nameOf(post.recipe as R, i + 1)] : []))),

    // Media, caption and alt text keep working (their change is followed into the HTML or lives outside it); so does
    // clearing the custom design, which hands the slide back to the template. New HTML through set goes via edit_html.
    stillOpen: (path, value) => {
      const p = path.replace(/^\/+|\/+$/g, '');
      if (/^slides\/\d+\/(photo|photoUrl|altText)$/.test(p) || p === 'caption' || p.startsWith('caption/')) return true;
      if (new RegExp(`^slides/\\d+/${o.key}$`).test(p)) return value === null || value === '';
      return o.open?.(p, value) ?? false;
    },
  };
}

/**
 * edit_html's designer for the slide kits, built on the kit's own design call (deps.design). It gets the slide's
 * current HTML to change, or (fresh) the brief alone.
 */
export function slideDesigner(design: (input: DesignInput, m: Metered) => Promise<{ html: string }>, typeLabel: string, store: SlideHtmlStore): HtmlDesigner {
  return (input, m) => {
    const around = store.slideContext(input.ctx.post, input.element);
    return design(
      {
        typeDesign: input.designSystem,
        typeLabel,
        brief: input.current ? `Change the slide's current HTML (currentHtml below) as asked, keeping everything else: ${input.brief}` : input.brief,
        slide: { ...(around?.slide ?? {}), ...(input.current ? { currentHtml: input.current } : {}) },
        neighbours: around?.neighbours ?? [],
      },
      m,
    );
  };
}
