/**
 * Text on screen kit: the HTML store edit_html works on. The one HTML element is the text plate (the words and
 * their cue laid over the clip). Its starting HTML is the engine's plate as HTML (html-plate.ts plateHtml); once
 * edit_html saves, the HTML sits in the draft (`plateHtml`, committed by render) and the plate is marked
 * hand-edited in the recipe, so Undo restores the engine's plate and clears the mark with everything else.
 *
 * A hand-edited plate draws the words too, so set, write and design on the words are refused as well (they would
 * change nothing on the video). Clearing `plate/html` goes back to the engine's plate and clears the mark.
 */
import { CUE_MARK, plateHtml } from '@/lib/reels/visual/html-plate';

import type { HtmlStore, LoadedPost } from '../../kit';
import { adapterElementOf, commit, guardOf, notFound, working, type TypeAdapter } from '../../toolbox';

import { effective, type Reel } from './recipe';

/** The plate HTML's canvas: the engine's 1080 reference width at the reel's 9:16. htmlPlatePng scales it to the clip. */
export const PLATE_CANVAS = { w: 1080, h: 1920 } as const;

/** The elements a hand-edited plate draws: the plate itself and the words on it. */
const DRAWN_BY_PLATE = ['plate', 'words'] as const;

export function plateHtmlStore(adapter: TypeAdapter<Reel>): HtmlStore {
  const base = adapterElementOf(adapter);
  return {
    elements: () => ['plate'],

    elementOf(post, target, tool) {
      const el = base(post, target, tool);
      // edit_html on the words edits the plate that draws them.
      return tool === 'edit_html' && el === 'words' ? 'plate' : el;
    },

    async htmlOf(ctx) {
      const e = effective(ctx.post.recipe as Reel);
      const html = e.plateHtml ?? plateHtml(e.onScreenCopy, e.plate ?? {}, PLATE_CANVAS.w, PLATE_CANVAS.h, { profile: e.grade, cue: e.fullStoryCue });
      return { html, placeholders: html.includes(CUE_MARK) ? [CUE_MARK] : [], language: 'html' };
    },

    async save(ctx, element, html) {
      if (element !== 'plate') return notFound(`${element} has no HTML on a text on screen reel; the plate does.`);
      const stop = await guardOf(adapter, ctx, 'edit_html', { html });
      if (stop) return stop;
      const next = working<Reel>(ctx);
      next.draft.plateHtml = html;
      if (!next.handEdited.includes('plate')) next.handEdited = [...next.handEdited, 'plate'];
      return commit(adapter, ctx, { next, summary: 'The text plate is hand-edited HTML now (shown after render).', touched: [{ element: 'plate', what: 'look' }] });
    },

    handEdited: (post: LoadedPost) => new Set<string>((post.recipe as Reel).handEdited?.includes('plate') ? DRAWN_BY_PLATE : []),

    // Only clearing the HTML (back to the engine's plate) works on a hand-edited plate outside edit_html.
    stillOpen: (path, value) => path === 'plate/html' && (value === null || value === ''),
  };
}
