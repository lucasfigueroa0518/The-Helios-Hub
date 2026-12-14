/**
 * The words plate as HTML: the route a hand-edited text plate takes in place of the Python text engine.
 *
 * `plateHtml` is the starting HTML, laid out like the engine's plate (helios_text_engine/spec.json): the word
 * block centered at `center_y` of the height, its size, line height, width, stroke and ink, every pixel value
 * at the 1080 reference width and scaled to the canvas, in the engine's Inter Medium. The cue sits under the
 * words with the engine's pointing hand as the `{{cue_mark}}` placeholder.
 *
 * `htmlPlatePng` draws plate HTML as a transparent PNG in headless Chromium. It loads the engine's Inter plus
 * the Helios fonts the designer is told are loaded (Pragmatica Extended, Roboto), and fills `{{cue_mark}}`.
 * The plate is laid out on a 1080-wide page and scaled to the size asked for, as the engine scales its spec.
 * Free: Playwright only, no model call.
 */
import type { ColorProfile } from './color';

/** The plate settings plateHtml reads (the kit's PlateDesign; every key optional). */
export type PlateHtmlDesign = {
  center_y?: number;
  font_px?: number;
  line_height?: number;
  text_width_px?: number;
  max_lines?: number;
  max_chars_per_line?: number;
  fill?: string;
  stroke?: string;
  stroke_px?: number;
};

/** The engine's house values (helios_text_engine/spec.json). */
export const PLATE_REFERENCE_WIDTH = 1080;
const HOUSE = { center_y: 0.46, font_px: 64, line_height: 1.3, text_width_px: 860, stroke_px: 3, cue_ratio: 0.68 } as const;
/** The engine's ink per grade: [fill, stroke]. */
const INK: Record<ColorProfile, [string, string]> = {
  noir: ['#ffffff', '#000000'],
  paper: ['#000000', '#ffffff'],
  orange: ['#ffffff', '#000000'],
  green: ['#ffffff', '#000000'],
};
/** The engine's pointing hand beside the cue. htmlPlatePng fills it. */
export const CUE_MARK = '{{cue_mark}}';
const ENGINE_FONT = 'helios_text_engine/fonts/Inter-Medium.ttf';
const CUE_MARK_FILE = 'helios_text_engine/fonts/backhand-index-pointing-down.png';
const HEADING_FONT = 'app/fonts/PragmaticaExtended-Bold.otf';
const BODY_FONT = 'lib/field-notes/render/assets/fonts/Roboto-400.woff2';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/**
 * The starting HTML for a plate at `width`×`height`: the words (and the cue, when given) where the engine puts them.
 * Without a profile the ink is the house white on black; a design's fill and stroke win over the grade's.
 */
export function plateHtml(copy: string, design: PlateHtmlDesign, width: number, height: number, opts: { profile?: ColorProfile; cue?: string | null } = {}): string {
  const k = width / PLATE_REFERENCE_WIDTH;
  const [inkFill, inkStroke] = INK[opts.profile ?? 'noir'];
  const fill = design.fill ?? inkFill;
  const stroke = design.stroke ?? inkStroke;
  const font = (design.font_px ?? HOUSE.font_px) * k;
  const strokePx = Math.max(1, Math.round((design.stroke_px ?? HOUSE.stroke_px) * k));
  const lineHeight = design.line_height ?? HOUSE.line_height;
  const top = (design.center_y ?? HOUSE.center_y) * height;
  // The stroke is drawn under the fill, so twice its width shows the engine's stroke outside the letters.
  const ink = `color:${fill};-webkit-text-stroke:${strokePx * 2}px ${stroke};paint-order:stroke fill`;
  const cue = opts.cue?.trim();
  const cueFont = font * HOUSE.cue_ratio;
  const cueHtml = cue
    ? `<div class="plate-cue" style="position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:${px(font * lineHeight)};display:flex;align-items:center;gap:${px(cueFont * 0.45)};white-space:nowrap;font-size:${px(cueFont)};${ink}"><span>${esc(cue)}</span><img src="${CUE_MARK}" alt="" style="height:${px(cueFont * 1.85)}"></div>`
    : '';
  return [
    `<div class="plate" style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:transparent;font-family:'Inter',sans-serif;font-weight:500">`,
    `<div class="plate-words" style="position:absolute;left:50%;top:${px(top)};transform:translate(-50%,-50%);width:max-content;max-width:${px((design.text_width_px ?? HOUSE.text_width_px) * k)};text-align:center;text-wrap:balance;font-size:${px(font)};line-height:${lineHeight};${ink}">${esc(copy)}${cueHtml}</div>`,
    '</div>',
  ].join('');
}

let fontCss: Promise<{ css: string; mark: string }> | null = null;
/** The fonts (engine and brand) as @font-face rules, and the cue mark as a data link. Read once. */
function assets(): Promise<{ css: string; mark: string }> {
  fontCss ??= (async () => {
    const [fsp, path] = await Promise.all([import('node:fs/promises'), import('node:path')]);
    const read = (p: string) => fsp.readFile(path.join(process.cwd(), p));
    const [inter, heading, body, mark] = await Promise.all([read(ENGINE_FONT), read(HEADING_FONT), read(BODY_FONT), read(CUE_MARK_FILE)]);
    const css = [
      `@font-face { font-family: 'Inter'; src: url(data:font/ttf;base64,${inter.toString('base64')}) format('truetype'); font-weight: 500; }`,
      `@font-face { font-family: 'Pragmatica Extended'; src: url(data:font/otf;base64,${heading.toString('base64')}) format('opentype'); font-weight: 700; }`,
      `@font-face { font-family: 'Roboto'; src: url(data:font/woff2;base64,${body.toString('base64')}) format('woff2'); font-weight: 400; }`,
    ].join('\n');
    return { css, mark: `data:image/png;base64,${mark.toString('base64')}` };
  })();
  return fontCss;
}

/** A transparent PNG of plate HTML at exactly `width`×`height`, laid out 1080 wide and scaled (the engine's reference width). */
export async function htmlPlatePng(html: string, width: number, height: number): Promise<Buffer> {
  const { css, mark } = await assets();
  const page = Math.round((PLATE_REFERENCE_WIDTH * height) / width);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${PLATE_REFERENCE_WIDTH}px; height: ${page}px; overflow: hidden; background: transparent; -webkit-font-smoothing: antialiased; }</style></head><body>${html.split(CUE_MARK).join(mark)}</body></html>`;
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: PLATE_REFERENCE_WIDTH, height: page }, deviceScaleFactor: width / PLATE_REFERENCE_WIDTH });
    await tab.setContent(doc, { waitUntil: 'load' });
    await tab.evaluate('document.fonts.ready');
    const png = await tab.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: PLATE_REFERENCE_WIDTH, height: page } });
    const sharp = (await import('sharp')).default;
    const meta = await sharp(png).metadata();
    // Rounding the scaled page can leave a pixel over or under: the plate must match the clip exactly.
    return meta.width === width && meta.height === height ? png : await sharp(png).resize(width, height, { fit: 'fill' }).png().toBuffer();
  } finally {
    await browser.close();
  }
}

/** The plate HTML drawn over a still at the still's size (a frame like the engine's render). */
export async function htmlOverStill(still: Buffer, html: string): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  const meta = await sharp(still).metadata();
  if (!meta.width || !meta.height) throw new Error('The background image has no size.');
  const plate = await htmlPlatePng(html, meta.width, meta.height);
  return sharp(still).composite([{ input: plate, top: 0, left: 0 }]).png().toBuffer();
}
