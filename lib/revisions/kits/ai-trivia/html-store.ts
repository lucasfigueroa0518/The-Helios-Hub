/**
 * AI Trivia's HTML store (edit_html): a clip's slide as the markup TriviaSlide renders, kept on the frame's copy
 * (`html`, `handEdited: true`) like the other Stories kits. The clip build (lib/stories/trivia/render/clip.ts) writes it
 * in place of TriviaSlide's markup in that clip's HyperFrames project. There are no media placeholders: a slide has
 * no photo.
 */
import { defaultDirection } from '@/lib/stories/trivia/direction';
import { LINE_PX, QUESTION_PX } from '@/lib/stories/trivia/render/layout';
import type { SlideInput } from '@/lib/stories/trivia/render/TriviaSlide';
import type { TriviaCopy } from '@/lib/stories/render/types';

import { CRITTER_DATA } from '@/lib/stories/trivia/render/critter';

import type { HtmlStore } from '../../kit';
import { frameIds, handEditedIds, htmlStillOpen, saveHandEdit } from '../stories/html-store';
import { handEditedHtml, readRecipe, setIdOf, type SetRecipe } from '../stories/recipe';

/** What the designer is told about a clip's slide. */
export const TRIVIA_HTML_DESIGN_SYSTEM = [
  'The element is one slide of "Are you smarter than AI?", a 1080 by 1920 px video frame (the question clip, then the answer clip). Its markup is a div#tv-stage; trivia.css and the fonts (Pragmatica Extended for display, Roboto for text) are on the page. Keep the root div#tv-stage.',
  'The slide keeps the whole question, every option and, on the answer clip, the answer line, word for word: the trivia check ran on them. Text stays out of the top 250 px and the bottom 340 px. Palette: black, white, orange and green only.',
  'Elements keep their ids (tv-sign, tv-question, the choices): the clip\'s timeline animates them by id, so a removed id simply does not animate.',
].join(' ');

/** The markup TriviaSlide draws for a frame, at the largest sizes (the clip build fits them when it draws the template). */
async function slideMarkup(copy: TriviaCopy & { role: 'question' | 'answer' }): Promise<string> {
  const React = await import('react');
  (globalThis as { React?: unknown }).React = React;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { TriviaSlide } = await import('@/lib/stories/trivia/render/TriviaSlide');
  const s: SlideInput = {
    role: copy.role,
    question: copy.question,
    options: copy.options,
    correct: copy.correct,
    answerLine: copy.answerLine,
    questionPx: QUESTION_PX[0],
    linePx: LINE_PX[0],
    critter: copy.critter ?? defaultDirection(),
    ...(copy.opponent ? { opponent: copy.opponent } : {}),
  };
  // The critter's direction is data the clip build puts back (clip.ts compositionHtml); the editor sees only what is drawn.
  return renderToStaticMarkup(React.createElement(TriviaSlide, { s })).replace(CRITTER_DATA, '');
}

export function triviaHtmlStore(elementOf: HtmlStore['elementOf']): HtmlStore {
  return {
    elements: frameIds,
    elementOf,
    async htmlOf(ctx, element) {
      const r = (await readRecipe(ctx.q, setIdOf(ctx.refs))) ?? (ctx.post.recipe as SetRecipe);
      const f = r.frames.find((x) => x.id === element);
      if (!f || (f.role !== 'question' && f.role !== 'answer')) throw new Error(`no clip frame ${element}`);
      return { html: handEditedHtml(f.copy) ?? (await slideMarkup(f.copy as TriviaCopy & { role: 'question' | 'answer' })), placeholders: [], language: 'html' };
    },
    save: saveHandEdit,
    handEdited: handEditedIds,
    stillOpen: htmlStillOpen,
  };
}
