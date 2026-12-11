/**
 * The Wild Card frame kit (makers-contract.md §2): the fixed page shell every composed frame is
 * rendered in, and KIT_REFERENCE, the short plain reference the composer reads in its system prompt.
 *
 * The shell holds the fonts (Pragmatica Extended from app/fonts by file URL; Roboto from the local
 * design fonts, or Google Fonts when they are missing; Gochi Hand from the case-board kit), the Helios
 * tokens as CSS variables (read from the design system's own colors_and_type.css), the Premium stage
 * recipes (premium.css, scoped under .premium), the Daily Carousels palette, every material's CSS
 * (materials.ts), a few helper classes (placement, comic panels and speech bubbles, a picture that
 * fills the frame on a focal point, a scrim for words over a picture), and line icons: an
 * `<i data-icon="name"></i>` in the composer's HTML becomes inline Lucide SVG before render.
 *
 * The frame has no ground of its own (G22): every background is a material the charter names. The
 * page behind an unpainted frame is white.
 *
 * KIT_REFERENCE describes tools, never a design: no sample layouts and no sample copy.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { icons as LUCIDE } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ICONS as HOUSE_ICONS } from '@/lib/social/render/icons';

import { materialsCss, materialsReference } from './materials';
import { EDGE_MARGIN_PX, FRAME_H, FRAME_W, MIN_TEXT_CONTRAST, MIN_TEXT_PX } from './post-types';

const DESIGN_DIR = 'explainers/design/helios-design-system';
const PRAGMATICA = ['app/fonts/PragmaticaExtended-Bold.woff2', 'app/fonts/PragmaticaExtended-Bold.otf'];
/** The AI Drama case-board kit's hand-lettered face (explainers/real-case/kit/components/style.js FONT_FILES.gochi). */
const GOCHI_HAND = 'explainers/real-case/design/fonts/GochiHand-Regular.ttf';
const ROBOTO_DIR = 'explainers/design/fonts';
const ROBOTO_WEIGHTS = [300, 400, 500, 700] as const;
const GOOGLE_ROBOTO = 'https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700&display=block';

// ---------- icons ----------

const pascal = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .split('-')
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join('');

/** True when `name` (kebab-case, as on lucide.dev) is a Lucide line icon. */
export function hasIcon(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(LUCIDE, pascal(name));
}

/**
 * Inline SVG for a Lucide line icon by its kebab-case name: 24-unit viewBox, stroke currentColor,
 * sized by CSS (100% of its box). Null for a name that is not in the set.
 */
export function icon(name: string, o: { strokeWidth?: number } = {}): string | null {
  const Comp = (LUCIDE as Record<string, unknown>)[pascal(name)];
  if (!Comp) return null;
  return renderToStaticMarkup(
    createElement(Comp as Parameters<typeof createElement>[0], { strokeWidth: o.strokeWidth ?? 2, width: '100%', height: '100%', 'aria-hidden': true } as Record<string, unknown>),
  );
}

/** The house icon names (lib/social/render/icons.ts); any other Lucide name works too. */
export const HOUSE_ICON_NAMES: readonly string[] = Object.keys(HOUSE_ICONS);

const ICON_TAG = /<i\b([^>]*?)\sdata-icon\s*=\s*["']([^"']*)["']([^>]*)>\s*<\/i>/gi;

/**
 * Replace every `<i data-icon="name" …></i>` with `<span class="icon …" data-icon="name" …>svg</span>`,
 * keeping the tag's other attributes. `data-stroke` sets the stroke width. Unknown names are left
 * as empty spans and listed in `unknown`.
 */
export function expandIcons(html: string): { html: string; unknown: string[] } {
  const unknown: string[] = [];
  const out = html.replace(ICON_TAG, (_m, before: string, name: string, after: string) => {
    let attrs = `${before} ${after}`.replace(/\s+/g, ' ').trim();
    const stroke = /data-stroke\s*=\s*["']?([\d.]+)/i.exec(attrs);
    const svg = icon(name, { strokeWidth: stroke ? Number(stroke[1]) : undefined });
    if (!svg) unknown.push(name);
    if (/\bclass\s*=\s*["']/i.test(attrs)) attrs = attrs.replace(/\bclass\s*=\s*(["'])/i, 'class=$1icon ');
    else attrs = `class="icon" ${attrs}`;
    return `<span ${attrs.trim()} data-icon="${name}">${svg ?? ''}</span>`;
  });
  return { html: out, unknown };
}

// ---------- the shell ----------

function rootDirOf(root?: string): string {
  return root ?? process.cwd();
}

function readOr(file: string, fallback: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

/** The design system's `:root { … }` token block, read from its own colors_and_type.css. */
function heliosTokens(root: string): string {
  const css = readOr(path.join(root, DESIGN_DIR, 'colors_and_type.css'), '');
  const m = /:root\s*\{[\s\S]*?\n\}/.exec(css);
  return m ? m[0] : ':root { --helios-orange: #FF5E1A; --helios-green: #138510; --stage-top: #161616; --stage-bottom: #0B0B0B; --stage-ink: #FFFFFF; --stage-orange: #FF6A2A; --font-heading: "Pragmatica Extended", Helvetica, Arial, sans-serif; --font-body: Roboto, Helvetica, Arial, sans-serif; }';
}

function fontFaces(root: string): { css: string; links: string } {
  const prag = PRAGMATICA.map((f) => path.join(root, f)).filter((f) => existsSync(f));
  const fmt = (f: string) => (f.endsWith('.woff2') ? 'woff2' : 'opentype');
  const faces: string[] = [];
  if (prag.length) {
    faces.push(
      `@font-face { font-family: 'Pragmatica Extended'; font-weight: 700; font-style: normal; font-display: block; src: ${prag.map((f) => `url('${pathToFileURL(f).href}') format('${fmt(f)}')`).join(', ')}; }`,
    );
  }
  const gochi = path.join(root, GOCHI_HAND);
  if (existsSync(gochi)) faces.push(`@font-face { font-family: 'Gochi Hand'; font-weight: 400; font-style: normal; font-display: block; src: url('${pathToFileURL(gochi).href}') format('truetype'); }`);
  const roboto = ROBOTO_WEIGHTS.map((w) => ({ w, file: path.join(root, ROBOTO_DIR, `Roboto-${w}.woff2`) }));
  const local = roboto.every((r) => existsSync(r.file));
  if (local) {
    for (const r of roboto) faces.push(`@font-face { font-family: 'Roboto'; font-weight: ${r.w}; font-style: normal; font-display: block; src: url('${pathToFileURL(r.file).href}') format('woff2'); }`);
  }
  return { css: faces.join('\n'), links: local ? '' : `<link rel="stylesheet" href="${GOOGLE_ROBOTO}">` };
}

/** The Daily Carousels palette (app/social/render/preview/preview.css, the `.helios-slide` canvases). */
const DAILY_CAROUSELS_CSS = `
.dc { background: var(--dc-canvas); color: var(--dc-ink); }
.dc, .dc[data-canvas="dark"] {
  --dc-canvas: #0A0A0A; --dc-ink: #FFFFFF; --dc-ink-2: rgba(255,255,255,0.66); --dc-ink-3: rgba(255,255,255,0.45);
  --dc-hook: #FF5E1A; --dc-pivot: #1BBF17; --dc-rule: rgba(255,255,255,0.36); --dc-hairline: rgba(255,255,255,0.24);
  --dc-frame: #141414; --dc-icon: rgba(255,94,26,0.17);
}
.dc[data-canvas="green"] {
  --dc-canvas: #138510; --dc-ink: #FFFFFF; --dc-ink-2: rgba(255,255,255,0.86); --dc-ink-3: rgba(255,255,255,0.72);
  --dc-hook: #0A0A0A; --dc-pivot: #FFFFFF; --dc-rule: rgba(255,255,255,0.48); --dc-hairline: rgba(255,255,255,0.32);
  --dc-frame: #0E6E0C; --dc-icon: rgba(255,255,255,0.24);
}
.dc[data-canvas="orange"] {
  --dc-canvas: #FF5E1A; --dc-ink: #0A0A0A; --dc-ink-2: rgba(10,10,10,0.78); --dc-ink-3: rgba(10,10,10,0.62);
  --dc-hook: #0A0A0A; --dc-pivot: #0A0A0A; --dc-rule: rgba(10,10,10,0.40); --dc-hairline: rgba(10,10,10,0.28);
  --dc-frame: #E5541A; --dc-icon: rgba(10,10,10,0.18);
}
.dc[data-canvas="white"] {
  --dc-canvas: #FFFFFF; --dc-ink: #0A0A0A; --dc-ink-2: #525252; --dc-ink-3: #737373;
  --dc-hook: #FF5E1A; --dc-pivot: #138510; --dc-rule: rgba(10,10,10,0.30); --dc-hairline: rgba(10,10,10,0.16);
  --dc-frame: #F5F5F5; --dc-icon: rgba(255,94,26,0.30);
}
.dc .dc-wordmark { font-family: var(--font-body); font-weight: 700; font-size: 26px; letter-spacing: 0.40em; text-transform: uppercase; color: var(--dc-ink); }
.dc .dc-hook { color: var(--dc-hook); }
.dc .dc-pivot { color: var(--dc-pivot); }
`;

/** A speech bubble's tail: an open ink stroke filled white, drawn under the bubble's bottom border. */
const BUBBLE_TAIL = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="44" height="36" viewBox="0 0 44 36"><path d="M8 -2 L3 33 L38 -2" fill="#FFFFFF" stroke="#0A0A0A" stroke-width="4" stroke-linejoin="round"/></svg>')}")`;

/** Comic panels, speech bubbles, a picture that fills its box on a focal point, and a scrim for words over a picture. */
const HELPER_CSS = `
.panels { display: grid; gap: 28px; }
.panel { position: relative; overflow: hidden; border: 5px solid #0A0A0A; border-radius: 14px; background: #FFFFFF; }
.bubble { position: relative; display: inline-block; isolation: isolate; padding: 22px 32px 58px; color: #0A0A0A; font-family: var(--font-body); font-weight: 500; font-size: 34px; line-height: 1.2; }
.bubble::before { content: ''; position: absolute; inset: 0 0 32px 0; z-index: -1; background: #FFFFFF; border: 4px solid #0A0A0A; border-radius: 34px; }
.bubble::after { content: ''; position: absolute; bottom: 0; left: 52px; width: 44px; height: 36px; background: ${BUBBLE_TAIL} no-repeat 0 0 / 44px 36px; }
.bubble[data-tail="right"]::after { left: auto; right: 52px; transform: scaleX(-1); }
.bubble[data-tail="top-left"], .bubble[data-tail="top-right"] { padding: 58px 32px 22px; }
.bubble[data-tail="top-left"]::before, .bubble[data-tail="top-right"]::before { inset: 32px 0 0 0; }
.bubble[data-tail="top-left"]::after { bottom: auto; top: 0; transform: scaleY(-1); }
.bubble[data-tail="top-right"]::after { bottom: auto; top: 0; left: auto; right: 52px; transform: scale(-1, -1); }
.bubble[data-tail="none"] { padding: 22px 32px; }
.bubble[data-tail="none"]::before { inset: 0; }
.bubble[data-tail="none"]::after { content: none; }
.pic-fill { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: var(--focus-x, 50%) var(--focus-y, 50%); }
.scrim { position: absolute; left: 0; right: 0; bottom: 0; height: var(--scrim-h, 55%); pointer-events: none;
  background: linear-gradient(to bottom, rgba(var(--scrim-rgb, 10, 10, 10), 0) 0%, rgba(var(--scrim-rgb, 10, 10, 10), 0.18) 16%, rgba(var(--scrim-rgb, 10, 10, 10), 0.48) 34%, rgba(var(--scrim-rgb, 10, 10, 10), 0.72) 50%, rgba(var(--scrim-rgb, 10, 10, 10), 0.86) 66%, rgba(var(--scrim-rgb, 10, 10, 10), 0.92) 100%); }
.scrim[data-from="top"] { top: 0; bottom: auto; transform: scaleY(-1); }
.scrim[data-from="all"] { inset: 0; height: auto; background: rgba(var(--scrim-rgb, 10, 10, 10), var(--scrim-a, 0.55)); }
`;

const KIT_CSS = `
:root { --font-hand: 'Gochi Hand', 'Comic Sans MS', cursive; }
html, body { margin: 0; padding: 0; background: #FFFFFF; }
body { width: ${FRAME_W}px; height: ${FRAME_H}px; overflow: hidden; }
#frame {
  position: relative; width: ${FRAME_W}px; height: ${FRAME_H}px; overflow: hidden;
  color: #0A0A0A;
  font-family: var(--font-body); font-weight: 400; font-size: 32px; line-height: 1.3;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
  --safe: ${EDGE_MARGIN_PX + 24}px;
}
#frame *, #frame *::before, #frame *::after { box-sizing: border-box; }
#frame :is(h1, h2, h3, h4, h5, h6, p, figure, blockquote, ul, ol) { margin: 0; padding: 0; }
#frame img { display: block; max-width: none; }
.stage { background: linear-gradient(180deg, var(--stage-top) 0%, var(--stage-bottom) 100%); color: var(--stage-ink); }
.fill { position: absolute; inset: 0; }
.safe { position: absolute; inset: var(--safe); }
.stack { display: flex; flex-direction: column; }
.row { display: flex; flex-direction: row; align-items: center; }
.center { display: flex; align-items: center; justify-content: center; }
.headline { font-family: var(--font-heading); font-weight: 700; text-transform: uppercase; line-height: 0.95; letter-spacing: -0.02em; }
.lit { color: var(--stage-orange); text-shadow: 0 0 36px rgba(var(--premium-glow-rgb), 0.32); }
.icon { display: inline-block; width: 1em; height: 1em; flex: none; vertical-align: middle; line-height: 0; }
.icon svg { display: block; width: 100%; height: 100%; }
/* Premium recipes at frame size: their web sizes sit under the ${MIN_TEXT_PX}px floor. */
#frame .premium .hp-eyebrow, #frame .premium.hp-eyebrow { font-size: 28px; gap: 20px; }
#frame .premium .hp-eyebrow::before { width: 56px; height: 3px; }
#frame .premium .hp-footer { font-size: 26px; padding-top: 28px; }
#frame .premium .hp-cta { font-size: 32px; padding: 22px 40px; gap: 14px; }
#frame .premium .hp-tile { width: 112px; height: 112px; border-radius: 30px; }
#frame .premium .hp-tile--sm { width: 80px; height: 80px; border-radius: 22px; }
#frame .premium .hp-dot { width: 10px; height: 10px; }
`;

/**
 * One frame as a full HTML page: the shell around the composer's HTML (icons already expanded by
 * the caller, or expanded here when `expand` is left on).
 */
export function framePage(body: string, o: { root?: string; expand?: boolean } = {}): { html: string; unknownIcons: string[] } {
  const root = rootDirOf(o.root);
  const { html, unknown } = o.expand === false ? { html: body, unknown: [] } : expandIcons(body);
  const fonts = fontFaces(root);
  const premium = readOr(path.join(root, DESIGN_DIR, 'premium.css'), '');
  const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=${FRAME_W}, height=${FRAME_H}">
${fonts.links}
<style>
${fonts.css}
${heliosTokens(root)}
${premium}
${DAILY_CAROUSELS_CSS}
${KIT_CSS}
${HELPER_CSS}
${materialsCss()}
</style></head>
<body><div id="frame">${html}</div></body></html>`;
  return { html: page, unknownIcons: unknown };
}

// ---------- the composer's reference ----------

export const KIT_REFERENCE = `# The frame kit

## The frame
- Each frame you submit is HTML placed inside the fixed page's frame box (#frame): ${FRAME_W}×${FRAME_H}px, position: relative, overflow hidden. Write only that inner HTML: no <html>, <head>, <body>, <script> or external links.
- Size everything in px at frame size. Lay out with absolute positioning or flexbox; inline style attributes and <style> blocks inside your HTML both work.
- The frame has no ground of its own. Put the background material the charter names on your outermost box, with .fill so it covers the frame. Unpainted, the page behind is white and the default text near-black.
- Every charter element is one tag with data-el="its exact name". A words element's tag holds only its words; a styled part of the words (one lit line, a highlighted word) is a <span> inside it. Other tags need no data-el.

## Fonts
- var(--font-heading): Pragmatica Extended, bold (700) only. Wide: an uppercase letter is roughly 0.8 of its font size wide.
- var(--font-body): Roboto, weights 300, 400, 500, 700. On a dark ground use 400 or heavier for body text.
- var(--font-hand): Gochi Hand, a hand-lettered marker face, one weight (the .hand class sets it).
- The frame's default text is Roboto 400, 32px, line-height 1.3, near-black.

${materialsReference()}

## Colour and type variables (use them by name, e.g. color: var(--stage-orange))
- Brand: --helios-orange #FF5E1A (the one accent), --helios-green #138510, --helios-green-on-dark #1BBF17 (green on a dark ground), --helios-sun (the mark's yellow-orange-red gradient, small accents only).
- Stage (the dark surface): --stage-top, --stage-bottom (charcoal), --stage-ink (white), --stage-ink-2 (66% white), --stage-ink-3 (45% white), --stage-orange #FF6A2A (orange lifted for the dark ground), --stage-red.
- Light and depth: --premium-glow-rgb and --premium-red-rgb (use as rgba(var(--premium-glow-rgb), a)), --premium-hairline, --premium-highlight, --premium-shadow-lift, --premium-glass, --premium-glass-line, --premium-glass-shadow, --premium-tile (the glossy orange gradient).
- Neutrals --neutral-0 … --neutral-950; radii --radius-sm 6, -md 12, -lg 16, -xl 24, -2xl 32, -pill; spacing --s-1 4 … --s-10 128 (px).
- Daily Carousels palette, inside an element with class "dc" and data-canvas="dark" | "green" | "orange" | "white": --dc-canvas, --dc-ink, --dc-ink-2, --dc-ink-3, --dc-hook (marks the hook once), --dc-pivot (marks the turn), --dc-rule, --dc-hairline, --dc-frame, --dc-icon (the faint icon behind the words).

## The stage and the palettes
- .premium (the bg-helios-stage material): the lit stage of the Helios design system. data-premium="full" turns the light up for covers. .premium--spot adds a warm spotlight behind a headline; set --premium-spot-y (e.g. 70%) to where it sits. .stage is the same charcoal, unlit.
- .dc with data-canvas: the Daily Carousels palette variables. It also paints its canvas, so use it only where that canvas matches the charter's background material. .dc-wordmark styles the quiet HELIOS wordmark; .dc-hook and .dc-pivot colour a span.

## Helper classes
- Placement: .fill (absolute, covers the frame or its positioned parent), .safe (absolute, inset ${EDGE_MARGIN_PX + 24}px from the frame's edges: text inside it clears the edge margin), .stack (flex column), .row (flex row, centred vertically), .center (centres its content both ways).
- Type: .headline (Pragmatica, uppercase, line-height 0.95, tight tracking; set the font-size yourself), .lit (stage orange with a soft glow).
- Comic panels: .panels is a CSS grid with 28px gutters (set its box and grid-template-columns/rows yourself); each .panel is a white cell with a 5px ink border that clips what it holds. A critter scene fills its panel whole with pic-fill; place bubbles and any other picture inside a panel absolutely.
- Speech bubbles: .bubble is a white rounded bubble with an ink outline and a tail at its bottom left, Roboto 500 34px unless you set a size. data-tail="right", "top-left", "top-right" or "none" moves or drops the tail. The tail sits inside the bubble's own box, so the bubble can be a words element.
- A picture that fills its box: <img class="pic-fill"> covers its positioned parent (the frame, a panel or a card) with object-fit: cover. Set --focus-x and --focus-y (e.g. 50% and 30%) to keep the picture's subject in view.
- A scrim for words over a picture: an empty box with class scrim, placed after the picture and before the words, darkens the picture's bottom in an eased fade (--scrim-h, default 55%). data-from="top" fades down from the top; data-from="all" tints the whole picture (--scrim-a, default 0.55). --scrim-rgb sets its colour as "r, g, b" (default near-black).
- Inside .premium, the design system's recipes (already sized for the frame):
  - .hp-headline (big extended uppercase white) with .hp-lit on its lit word or line;
  - .hp-eyebrow (tracked uppercase orange label with a short leading rule; .hp-eyebrow--bare drops the rule); .hp-body (Roboto light, 66% white; on a dark ground add font-weight:400);
  - .hp-card (dark card, orange glow in one corner; data-num="01" adds a faint ghost numeral);
  - .hp-glass (frosted pane; add .hp-glass--pill for a chip); .hp-tile and .hp-tile--sm (glossy orange tile for one white line icon);
  - .hp-lift (lifted image or media box; add .hp-lift--lit for warm corner light; logos and memes get .hp-lift only);
  - .hp-rule (a rule fading to both edges, optional label in the middle); .hp-dot (a small sun-gradient divider, never a stand-in for the logo);
  - .hp-footer (hairline footer, small tracked labels); .hp-cta (the orange pill); .hp-orb (a halo round the whole sun mark image); .hp-beam (a light beam from above, in a positioned parent).

## Images
- Place a file you were given with <img src="ITS ABSOLUTE PATH, exactly as listed">. Size it with width/height and object-fit; never crop, cover, recolour or invert a logo.
- An element drawn per frame (a critter scene) has one file per frame: on each frame, use that frame's file.
- Transparent PNGs (cut-outs) sit straight on the surface. Mirror a whole critter scene or a drawing with transform: scaleX(-1) when it should face the other way; never mirror a photo or a cut-out of a real person or thing.
- Draw anything else (cards, bubbles, rules, frames, charts, simple shapes) with HTML, CSS or inline <svg>. Nothing loads from the web.

## Line icons
- Write <i data-icon="NAME"></i>; code swaps it for an inline line icon (Lucide, 24-unit grid). It takes the text colour (color) and the size of its box (font-size, or width and height). data-stroke="1.5" changes the stroke width; class and style attributes are kept.
- NAME is any Lucide icon's kebab-case name (lucide.dev). The house set: ${HOUSE_ICON_NAMES.join(', ')}.
- Line icons only: never emoji, never filled clip art.

## What the render measures (each failure comes back to you by frame and element)
- Every element of the frame appears exactly once as [data-el]; no other data-el names.
- A words element's text equals its words after whitespace is collapsed (CSS text-transform is fine; a <br> or a block child counts as a space).
- No [data-el] box sits outside the frame, and no content overflows its own box.
- No line of text comes within ${EDGE_MARGIN_PX}px of a frame edge, and no rendered text is under ${MIN_TEXT_PX}px (transforms count).
- Words set over a picture (an <img> or a background image under them) keep a contrast of at least ${MIN_TEXT_CONTRAST}:1 against the pixels under their lines, measured with the words hidden. Put a scrim under them, or move them.
- Every <img> loads; every icon name exists.
`;
