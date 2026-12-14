/**
 * The HTML store the Morning Download and Real or AI? kits share (edit_html, HtmlStore in kit.ts).
 *
 * A frame's HTML is the markup the Stories renderer draws it with (render.ts frameHtml), its photos as placeholders
 * ({{photo}} for Morning Download, {{image}} for Real or AI?'s round image, {{logo}}, {{peek_<i>}}). A hand edit is
 * stored on the frame's copy (`html`, `handEdited: true`), so Undo, which writes the whole recipe back, takes it away.
 * The frame is then drawn from that HTML alone, opaque, in place of its template (common.ts redrawStills): nothing is
 * laid over it, and `design` writes the same HTML (designedFrameField); a band-clip frame's HTML is the layer over its
 * clip. The placeholders are swapped for the frame's current photo at draw time, so
 * a swapped image reaches the edited frame and Real or AI?'s image stays the one its provenance vouches for.
 */
import { htmlText } from '../../toolbox/engines/designer';
import type { HtmlStore, KitCtx, LoadedPost, ToolResult } from '../../kit';
import { failed } from '../../toolbox';
import { htmlProblems } from '../../toolbox/tools/edit_html';
import { frameHtml, LAYER_CSS, storyPage, storyPhotoUrl } from '@/lib/stories/render/render';
import type { FrameData } from '@/lib/stories/render/types';

import { asFrame, clone, elementOf, frameOf, handEditedHtml, overlayOf, readRecipe, sentReason, setIdOf, splitPath, WRITABLE, writeRecipe, type FieldDef, type FrameRec, type SetRecipe } from './recipe';

/** The main photo's placeholder: Morning Download's story photo, or Real or AI?'s round image. */
export type MainPlaceholder = '{{photo}}' | '{{image}}';
const MAIN = ['{{photo}}', '{{image}}'] as const;
const NOTHING = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** The media a frame's markup shows: its photo, a paid/free logo, an opener's peek cards, each with its placeholder. */
function mediaOf(d: FrameData, main: MainPlaceholder): Array<{ ph: string; src: string }> {
  const x = d as { photo?: { src: string }; logo?: { src: string }; peek?: Array<{ src: string } | null> };
  const out: Array<{ ph: string; src: string }> = [];
  if (x.photo?.src) out.push({ ph: main, src: x.photo.src });
  if (x.logo?.src) out.push({ ph: '{{logo}}', src: x.logo.src });
  (x.peek ?? []).forEach((p, i) => { if (p?.src) out.push({ ph: `{{peek_${i}}}`, src: p.src }); });
  return out;
}

/** What React writes into an attribute for this text. */
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

/** Markup with each photo's URL turned back into its placeholder. */
function withPlaceholders(markup: string, d: FrameData, main: MainPlaceholder): { html: string; placeholders: string[] } {
  let html = markup;
  const placeholders: string[] = [];
  for (const m of mediaOf(d, main)) {
    const url = storyPhotoUrl(m.src);
    const next = html.split(attr(url)).join(m.ph).split(url).join(m.ph);
    if (next !== html) placeholders.push(m.ph);
    html = next;
  }
  return { html, placeholders };
}

/** Stored HTML with the placeholders swapped for the frame's current media (the main photo hidden when `hidePhoto`). */
function withMedia(html: string, d: FrameData, hidePhoto: boolean): string {
  let out = html;
  for (const m of mediaOf(d, '{{photo}}')) {
    const url = hidePhoto && m.ph === '{{photo}}' ? NOTHING : attr(storyPhotoUrl(m.src));
    out = out.split(m.ph).join(url);
    if (m.ph === '{{photo}}') out = out.split('{{image}}').join(url);
  }
  return out;
}

/**
 * The page a hand-edited frame is drawn from: the stored HTML with its media in, inside the Stories page. `over`: the
 * frame as the top layer of a band-clip video (backdrop and photo hidden, transparent page, the way the renderer
 * draws a clip frame's own over layer), so the clip shows through. Null when the frame isn't hand-edited.
 */
export async function handEditedPage(f: FrameRec, opts: { over?: boolean } = {}): Promise<string | null> {
  const html = handEditedHtml(f.copy);
  if (!html) return null;
  const body = withMedia(html, f.copy, Boolean(opts.over));
  const page = await storyPage(opts.over ? body.replace('class="st-host"', 'class="st-host" data-layer="over"') : body);
  return opts.over ? page.replace('</style></head>', `${LAYER_CSS}\n</style></head>`) : page;
}

/** What the designer is told about a Stories frame's HTML (the kit's guide covers the look). */
export const STORIES_HTML_DESIGN_SYSTEM = [
  'The element is one Instagram Story frame, 1080 by 1920 px, as a div.st-host holding the frame. The Stories CSS (stories.css, the .st-* classes) and the fonts are already on the page: Pragmatica Extended for headlines, Roboto for body text. Keep the root div.st-host and its size.',
  'Keep text out of the top 250 px and the bottom 340 px (Instagram\'s own controls). Palette: black, white, orange and green only. Never cover the subject of a photo with text.',
  'Media are placeholders ({{photo}}, {{image}}, {{logo}}, {{peek_<n>}}): put each in an img src and keep every one of them. Never write a URL.',
].join(' ');

type Opts = {
  /** The main photo's placeholder for this type. */
  main: MainPlaceholder;
  /** HtmlStore.elementOf, built on the kit's adapter (adapterElementOf). */
  elementOf: HtmlStore['elementOf'];
};

const recipeOf = (ctx: KitCtx): Promise<SetRecipe | null> => readRecipe(ctx.q, setIdOf(ctx.refs));

/** HtmlStore.save for every Stories-family kit: the HTML goes on the frame's copy, guarded like any write (in review, not sent, set unchanged). */
export async function saveHandEdit(ctx: KitCtx, element: string, html: string): Promise<ToolResult> {
  const r = await recipeOf(ctx);
  if (!r) return failed('this Story set could not be found');
  if (!WRITABLE.includes(r.set.status)) return failed(`this set is ${r.set.status}; it must be in review before it can change`);
  const f = r.frames.find((x) => x.id === element);
  if (!f) return failed(`no frame ${element}`);
  const sent = sentReason(f);
  if (sent) return failed(`${sent[0]!.toUpperCase()}${sent.slice(1)}`);
  const next = clone(r);
  const i = next.frames.findIndex((x) => x.id === element);
  next.frames[i] = { ...f, copy: handEdit(f.copy, stillHtml(html)) };
  if (!(await writeRecipe(ctx.q, r, next))) return failed('the set changed or left review while this ran, so the HTML was not saved');
  return { ok: true, summary: `Frame ${f.seq} is now drawn from its own HTML.`, touched: [{ element, what: 'look' }], spentUsd: 0 };
}

const WORD = /[\p{L}\p{N}]+/gu;
const plain = (t: string) => t.replace(/&#x?[0-9a-f]+;/gi, ' ');
/** Every string a frame's copy holds (not its HTML): the words the kit's own checks already read. */
export function copyStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => copyStrings(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'html') copyStrings(x, out);
  return out;
}
/** The words of `shown` (in order) that none of `known` has: what a hand edit adds to what the template and the copy say. */
export function wordsAdded(shown: string, known: readonly string[]): string {
  const have = new Set(known.flatMap((t) => plain(t).toLowerCase().match(WORD) ?? []));
  return (plain(shown).match(WORD) ?? []).filter((w) => !have.has(w.toLowerCase())).join(' ');
}
/** What a hand-edited frame's HTML adds to what its template would show with the same copy ('' when it adds none or isn't hand-edited). */
export async function htmlAdds(r: SetRecipe, f: FrameRec): Promise<string> {
  const html = handEditedHtml(f.copy);
  return html ? wordsAdded(htmlText(html), [htmlText(await frameHtml(asFrame(r, f))), ...copyStrings(f.copy)]) : '';
}

/** HtmlStore.handEdited, stillOpen and elements for every Stories-family kit. */
export const handEditedIds = (post: LoadedPost): Set<string> => new Set((post.recipe as SetRecipe).frames.filter((f) => handEditedHtml(f.copy)).map((f) => f.id));
export const frameIds = (post: LoadedPost): string[] => (post.recipe as SetRecipe).frames.map((f) => f.id);
/** Only clearing the edit (back to the template) and the clip under the frame stay open: the words, crop and credit are in the HTML now. */
export const htmlStillOpen = (path: string, value: unknown): boolean => (/^frames\/\d+\/html$/.test(path) ? value === null || value === '' : /(^|\/)video(\/|$)/.test(path));

/**
 * A frame's whole markup as it shows now, media as placeholders and any motion taken out: its hand edit, else its
 * template's markup with an old custom design layer folded in (so a redraw sees the layer's words and replaces them,
 * never stacks a second copy on the template's). What edit_html and design start from.
 */
export async function frameMarkup(r: SetRecipe, f: FrameRec, main: MainPlaceholder): Promise<{ html: string; placeholders: string[] }> {
  const stored = handEditedHtml(f.copy);
  if (stored) return { html: stillHtml(stored), placeholders: mediaOf(f.copy, main).map((m) => m.ph).filter((p) => stored.includes(p)) };
  const got = withPlaceholders(await frameHtml(asFrame(r, f)), f.copy, main);
  const layer = overlayOf(f.copy)?.html;
  return { html: stillHtml(layer?.trim() ? foldLayer(got.html, layer) : got.html), placeholders: got.placeholders };
}

/** CSS that moves (an animation, a transition, its keyframes), out of every style block and style attribute. A frame is a still. */
export function stillHtml(html: string): string {
  const css = (t: string) => t.replace(/@(?:-webkit-)?keyframes\s+[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi, '').replace(/(?:-webkit-)?(?:animation|transition)(?:-[a-z-]+)?\s*:[^;}]*;?/gi, '');
  return html
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, a: string, b: string, c: string) => a + css(b) + c)
    .replace(/(\sstyle\s*=\s*)(["'])([\s\S]*?)\2/gi, (_m, a: string, q: string, b: string) => a + q + css(b) + q);
}

/** An old design layer (a whole transparent page) put inside the frame's host as its top layer: its styles and its body. */
export function foldLayer(markup: string, layer: string): string {
  const styles = (layer.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) ?? []).join('');
  const body = (/<body\b[^>]*>([\s\S]*)<\/body>/i.exec(layer)?.[1] ?? layer.replace(/<!doctype[^>]*>|<\/?(?:html|head|body)\b[^>]*>|<meta\b[^>]*>|<title>[\s\S]*?<\/title>|<style\b[^>]*>[\s\S]*?<\/style>/gi, '')).trim();
  const inner = `<div class="st-design-layer" style="position:absolute;left:0;top:0;width:1080px;height:1920px;z-index:10">${styles}${body}</div>`;
  const end = markup.lastIndexOf('</div>');
  return end < 0 ? markup + inner : markup.slice(0, end) + inner + markup.slice(end);
}

/**
 * `frames/<n>/design` for the Stories still kits: what `design` writes. The designer redraws the frame's whole markup
 * (frameMarkup), and the result is the frame's own HTML, drawn in place of its template like a hand edit, so a bigger
 * label replaces the template's label instead of being laid over it (revision 43bf4a43: the closer's label drawn
 * twice). Checked like edit_html's HTML (placeholders kept, nothing from outside, not blank).
 */
export function designedFrameField(r: SetRecipe, path: string, main: MainPlaceholder): FieldDef | null {
  const keys = splitPath(path);
  if (keys[0] !== 'frames' || keys[2] !== 'design' || keys.length !== 3) return null;
  const f = frameOf(r, `frames/${keys[1] ?? ''}`);
  if (!f) return null;
  const sent = sentReason(f);
  return {
    path: keys.join('/'), kind: 'text', element: elementOf(f), what: 'look', design: true, ...(sent ? { locked: sent } : {}),
    get: (rr) => handEditedHtml(rr.frames.find((x) => x.id === f.id)!.copy) ?? '',
    async check(ctx, rr, value) {
      const cur = rr.frames.find((x) => x.id === f.id)!;
      const now = await frameMarkup(rr, cur, main);
      const problems = htmlProblems(String(value ?? ''), { ...now, language: 'html' }, { request: ctx.request });
      return problems.length ? `the design was refused: ${problems.join('; ')}` : null;
    },
    apply: (rr, value) => {
      const html = String(value ?? '').trim();
      if (!html) return 'design needs HTML; clearing a frame\'s own HTML is frames/<n>/html set to null';
      const i = rr.frames.findIndex((x) => x.id === f.id);
      rr.frames[i] = { ...rr.frames[i]!, copy: handEdit(rr.frames[i]!.copy, stillHtml(html)) };
      return null;
    },
  };
}

/** The frame's copy drawn from `html`: the hand edit stored, and any old design layer dropped (the HTML is the whole frame now). */
function handEdit(copy: FrameData, html: string): FrameData {
  const next = { ...copy, html, handEdited: true } as Record<string, unknown>;
  delete next.overlay;
  return next as unknown as FrameData;
}

export function storiesHtmlStore(opts: Opts): HtmlStore {
  return {
    elements: frameIds,
    elementOf: opts.elementOf,
    async htmlOf(ctx, element) {
      const r = (await recipeOf(ctx)) ?? (ctx.post.recipe as SetRecipe);
      const f = r.frames.find((x) => x.id === element);
      if (!f) throw new Error(`no frame ${element}`);
      return { ...(await frameMarkup(r, f, opts.main)), language: 'html' };
    },
    save: saveHandEdit,
    handEdited: handEditedIds,
    stillOpen: htmlStillOpen,
  };
}
