/**
 * The renderer (makers-contract.md §2): each composed frame inside the frame kit's shell, rendered
 * by local Playwright at FRAME_W×FRAME_H (device scale 1) to a PNG, and measured.
 *
 * Measured per frame: every charter element present exactly once as [data-el] (missing-element), no
 * other data-el names (unknown-element), each words element's text equal to its words after
 * whitespace collapse (words-changed), no [data-el] overflowing its box or leaving the frame
 * (overflow, off-frame), no text within EDGE_MARGIN_PX of an edge (edge), no rendered text under
 * MIN_TEXT_PX (small-text), every <img> loaded (broken-image). A page that fails to load, an unknown
 * icon or a font that fails is a render-error.
 *
 * low-contrast: a words element whose lines lie over an <img> or a background picture is sampled
 * once more with its text hidden; each run of its text (a lit span is its own run) is compared,
 * pixel by pixel, with what is under its lines. When the lowest tenth of that area is under
 * MIN_TEXT_CONTRAST (WCAG ratio, the text colour's alpha blended in), the run is flagged.
 *
 * Each frame's page is written as a file (outDir/html/frame-<n>.html) and opened by file URL, so the
 * fonts and the asset images load from disk by path. One browser serves a whole run: pass it in, or
 * renderFrames opens and closes its own.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Browser } from 'playwright';

import { hookPartsByName } from '@/lib/wild-card/ideator/hook';

import { framePage } from './frame-kit';
import { EDGE_MARGIN_PX, FRAME_H, FRAME_W, MIN_TEXT_CONTRAST, MIN_TEXT_PX, type ComposedFrame, type RenderedFrame, type RenderIssue, type Words } from './post-types';
import type { Charter } from './types';

/** One browser for a run. File-URL pages load file-URL fonts only with file access allowed. */
export async function openBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright');
  return chromium.launch({ args: ['--allow-file-access-from-files', '--font-render-hinting=none'] });
}

export async function closeBrowser(browser: Browser | null | undefined): Promise<void> {
  if (browser) await browser.close().catch(() => undefined);
}

/** frame n → element name → the words that element must show (the hook's parts from the charter, the rest from words). */
export function wordsByFrame(charter: Charter, words: Words): Map<number, Map<string, string>> {
  const written = new Map(words.slots.map((s) => [`${s.frame}:${s.element}`, s.text]));
  const out = new Map<number, Map<string, string>>();
  const hook = hookPartsByName(charter.frames.frames[0], charter.glance.hook);
  for (const f of charter.frames.frames) {
    const m = new Map<string, string>();
    for (const el of f.elements) {
      if (el.kind !== 'words') continue;
      if (el.text === 'hook') m.set(el.name, hook.get(el.name)?.part ?? '');
      else if (el.text === 'write') {
        const t = written.get(`${f.n}:${el.name}`);
        if (t !== undefined) m.set(el.name, t);
      }
    }
    out.set(f.n, m);
  }
  return out;
}

/** One issue as a line for the composer's tool error and the review page's flags. */
export function issueLine(i: RenderIssue): string {
  return `frame ${i.frame}${i.element ? ` · ${i.element}` : ''} · ${i.kind}: ${i.message}`;
}

type MeasureArg = { n: number; w: number; h: number; margin: number; minText: number; elements: string[]; words: Record<string, string> };
type Measured = { element: string | null; kind: RenderIssue['kind']; message: string };

/**
 * Runs in the page. Kept as plain JS source (not a bundled function) so no transpiler helper leaks
 * into the browser.
 */
const MEASURE_JS = String.raw`(arg) => {
  const out = [];
  const seen = new Set();
  const add = (element, kind, message) => {
    const key = kind + '|' + (element || '') ;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ element, kind, message });
  };
  const root = document.getElementById('frame');
  const W = arg.w, H = arg.h, M = arg.margin, MIN = arg.minText;
  const r1 = (x) => Math.round(x);
  const owner = (node) => {
    const e = node.nodeType === 1 ? node : node.parentElement;
    const o = e ? e.closest('[data-el]') : null;
    return o ? o.getAttribute('data-el') : null;
  };

  // Elements present exactly once; no unknown names.
  const els = Array.from(root.querySelectorAll('[data-el]'));
  const counts = new Map();
  for (const e of els) { const n = e.getAttribute('data-el'); counts.set(n, (counts.get(n) || 0) + 1); }
  for (const name of arg.elements) {
    const c = counts.get(name) || 0;
    if (c === 0) add(name, 'missing-element', 'no tag with data-el="' + name + '" in this frame');
    else if (c > 1) add(name, 'missing-element', 'data-el="' + name + '" appears ' + c + ' times; it must appear exactly once');
  }
  for (const n of counts.keys()) {
    if (!arg.elements.includes(n)) add(n, 'unknown-element', '"' + n + '" is not an element of frame ' + arg.n + ' (its elements: ' + arg.elements.join(', ') + ')');
  }

  // Words: the text as written (text-transform ignored), <br> and block boundaries count as spaces.
  const collapse = (s) => s.replace(/\s+/g, ' ').trim();
  const textOf = (node) => {
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') return ' ';
    if (tag === 'script' || tag === 'style' || tag === 'template') return '';
    const cs = getComputedStyle(node);
    if (cs.display === 'none') return '';
    let s = '';
    for (const c of node.childNodes) s += textOf(c);
    return cs.display.startsWith('inline') || cs.display === 'contents' ? s : ' ' + s + ' ';
  };
  for (const name of Object.keys(arg.words)) {
    const nodes = els.filter((e) => e.getAttribute('data-el') === name);
    if (nodes.length !== 1) continue;
    const want = collapse(arg.words[name]);
    const got = collapse(textOf(nodes[0]));
    if (got !== want) add(name, 'words-changed', 'shows "' + got + '" but its words are "' + want + '"');
  }

  // Boxes: inside the frame; content within the box.
  for (const e of els) {
    const name = e.getAttribute('data-el');
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) {
      add(name, 'off-frame', 'its box (' + r1(r.left) + ',' + r1(r.top) + ' to ' + r1(r.right) + ',' + r1(r.bottom) + ') leaves the ' + W + '×' + H + ' frame');
    }
    const cs = getComputedStyle(e);
    if (!(e instanceof SVGElement) && !cs.display.startsWith('inline') && e.tagName !== 'IMG') {
      // Tight leading lets glyphs stand a little proud of their line box; that is ink, not overflow.
      const slack = Math.max(2, 0.25 * parseFloat(cs.fontSize));
      const dx = e.scrollWidth - e.clientWidth, dy = e.scrollHeight - e.clientHeight - slack;
      if (dx > 1 || dy > 1) add(name, 'overflow', 'its content is ' + (dx > 1 ? r1(dx) + 'px wider' : '') + (dx > 1 && dy > 1 ? ' and ' : '') + (dy > 1 ? r1(dy) + 'px taller' : '') + ' than its box (' + r1(r.width) + '×' + r1(r.height) + ')');
    }
  }

  // Text: every visible run, its owner box, the edge margin and the size floor.
  const scaleOf = (el) => {
    if (el instanceof SVGElement) {
      const m = el.getScreenCTM && el.getScreenCTM();
      return m ? Math.hypot(m.c, m.d) : 1;
    }
    let s = 1;
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const t = getComputedStyle(p).transform;
      if (t && t !== 'none') { const m = new DOMMatrix(t); s *= Math.hypot(m.c, m.d); }
      const z = parseFloat(getComputedStyle(p).zoom || '1');
      if (z && z !== 1) s *= z;
    }
    return s;
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue || !t.nodeValue.trim()) continue;
    const p = t.parentElement;
    if (!p || p.closest('style,script,template')) continue;
    const cs = getComputedStyle(p);
    if (cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const rects = Array.from(range.getClientRects()).filter((x) => x.width > 0.5 && x.height > 0.5);
    if (!rects.length) continue;
    const name = owner(t);
    const snippet = '"' + collapse(t.nodeValue).slice(0, 40) + '"';
    const size = parseFloat(cs.fontSize) * scaleOf(p);
    if (size < MIN - 0.25) add(name, 'small-text', snippet + ' renders at ' + (Math.round(size * 10) / 10) + 'px; the floor is ' + MIN + 'px');
    for (const x of rects) {
      if (x.left < M || x.top < M || x.right > W - M || x.bottom > H - M) {
        add(name, 'edge', snippet + ' reaches (' + r1(x.left) + ',' + r1(x.top) + ' to ' + r1(x.right) + ',' + r1(x.bottom) + '); text keeps ' + M + 'px from every edge');
        break;
      }
    }
    if (name) {
      const box = p.closest('[data-el]').getBoundingClientRect();
      const slack = Math.max(1.5, 0.25 * size);
      for (const x of rects) {
        if (x.left < box.left - 1.5 || x.right > box.right + 1.5 || x.top < box.top - slack || x.bottom > box.bottom + slack) {
          add(name, 'overflow', snippet + ' runs outside its box');
          break;
        }
      }
    }
  }

  // Images.
  for (const img of Array.from(root.querySelectorAll('img'))) {
    if (!img.complete || img.naturalWidth === 0) add(owner(img), 'broken-image', 'the image ' + (img.getAttribute('src') || '(no src)') + ' did not load');
  }

  // Fonts that failed.
  for (const f of Array.from(document.fonts)) {
    if (f.status === 'error') add(null, 'render-error', 'the font ' + f.family + ' ' + f.weight + ' failed to load');
  }
  return out;
}`;

// ---------- low contrast ----------

type Rect = { x: number; y: number; w: number; h: number };
type TextRun = { color: string; rects: Rect[]; snippet: string };
type OverPicture = { name: string; runs: TextRun[] };

/**
 * Runs in the page: the words elements whose lines lie over an <img> or a background picture (not
 * one inside the element itself), each with its text runs (colour and line boxes). The found
 * elements' text is then hidden (transparent, no shadow) so the next screenshot shows what is under it.
 */
const OVER_PICTURE_JS = String.raw`(arg) => {
  const root = document.getElementById('frame');
  const collapse = (s) => s.replace(/\s+/g, ' ').trim();
  const pics = [];
  for (const el of Array.from(root.querySelectorAll('*'))) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const isPic = el.tagName === 'IMG' || (cs.backgroundImage && cs.backgroundImage.includes('url('));
    if (!isPic) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) pics.push({ el, r });
  }
  const hit = (x, r) => x.x < r.right && r.left < x.x + x.w && x.y < r.bottom && r.top < x.y + x.h;
  const out = [];
  const all = Array.from(root.querySelectorAll('[data-el]'));
  for (const name of arg.names) {
    const nodes = all.filter((e) => e.getAttribute('data-el') === name);
    if (nodes.length !== 1) continue;
    const host = nodes[0];
    const runs = [];
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!t.nodeValue || !t.nodeValue.trim()) continue;
      const p = t.parentElement;
      const cs = getComputedStyle(p);
      if (cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      const rects = Array.from(range.getClientRects()).filter((x) => x.width > 0.5 && x.height > 0.5).map((x) => ({ x: x.left, y: x.top, w: x.width, h: x.height }));
      if (rects.length) runs.push({ color: cs.color, rects, snippet: collapse(t.nodeValue).slice(0, 40) });
    }
    if (!runs.length) continue;
    const over = pics.some((p) => !host.contains(p.el) && runs.some((run) => run.rects.some((x) => hit(x, p.r))));
    if (!over) continue;
    host.setAttribute('data-contrast-hide', '');
    out.push({ name, runs });
  }
  if (out.length) {
    const st = document.createElement('style');
    st.textContent = '[data-contrast-hide], [data-contrast-hide] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; -webkit-text-stroke: 0 !important; caret-color: transparent !important; }';
    document.head.appendChild(st);
  }
  return out;
}`;

/** An rgb()/rgba() colour as [r, g, b, a] (0–255, alpha 0–1); null for any other form. */
export function parseCssColor(css: string): [number, number, number, number] | null {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(css.trim());
  if (!m) return null;
  let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  if (!Number.isFinite(a)) a = 1;
  return [Number(m[1]), Number(m[2]), Number(m[3]), a];
}

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (r: number, g: number, b: number) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG contrast ratio between two opaque sRGB colours. */
export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = luminance(...a);
  const lb = luminance(...b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The share of a run's area allowed under the floor: the contrast is read at this low percentile. */
const LOW_SHARE = 0.1;
/** At most about this many pixels are sampled per run. */
const MAX_SAMPLES = 40_000;

/**
 * The contrast a text run keeps against the pixels under its lines (raw RGB, `width` px wide): the
 * value at the LOW_SHARE percentile of the per-pixel ratios, the text colour blended over each pixel
 * by its alpha. Null when nothing could be sampled.
 */
export function runContrast(px: { data: Uint8Array; width: number; height: number; channels: number }, color: [number, number, number, number], rects: Rect[]): number | null {
  const ratios: number[] = [];
  const area = rects.reduce((s, r) => s + Math.max(0, r.w) * Math.max(0, r.h), 0);
  const step = Math.max(1, Math.floor(Math.sqrt(area / MAX_SAMPLES)));
  const [tr, tg, tb, ta] = color;
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(px.width, Math.ceil(r.x + r.w));
    const y1 = Math.min(px.height, Math.ceil(r.y + r.h));
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        const i = (y * px.width + x) * px.channels;
        const bg: [number, number, number] = [px.data[i]!, px.data[i + 1]!, px.data[i + 2]!];
        const fg: [number, number, number] = [ta * tr + (1 - ta) * bg[0], ta * tg + (1 - ta) * bg[1], ta * tb + (1 - ta) * bg[2]];
        ratios.push(contrastRatio(fg, bg));
      }
    }
  }
  if (!ratios.length) return null;
  ratios.sort((a, b) => a - b);
  return ratios[Math.min(ratios.length - 1, Math.floor(LOW_SHARE * ratios.length))]!;
}

/** Hide the words over pictures, shoot the frame again, and flag each run under MIN_TEXT_CONTRAST. */
async function lowContrast(page: import('playwright').Page, names: string[]): Promise<Measured[]> {
  if (!names.length) return [];
  const found = (await page.evaluate(`(${OVER_PICTURE_JS})(${JSON.stringify({ names })})`)) as OverPicture[];
  if (!found.length) return [];
  const shot = await page.screenshot({ clip: { x: 0, y: 0, width: FRAME_W, height: FRAME_H } });
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height, channels: info.channels };
  const out: Measured[] = [];
  for (const el of found) {
    let worst: { ratio: number; snippet: string } | null = null;
    for (const run of el.runs) {
      const color = parseCssColor(run.color);
      if (!color || color[3] === 0) continue;
      const ratio = runContrast(px, color, run.rects);
      if (ratio !== null && (!worst || ratio < worst.ratio)) worst = { ratio, snippet: run.snippet };
    }
    if (worst && worst.ratio < MIN_TEXT_CONTRAST) {
      out.push({
        element: el.name,
        kind: 'low-contrast',
        message: `"${worst.snippet}" keeps only ${Math.round(worst.ratio * 10) / 10}:1 against the picture under it (its lowest tenth); words over a picture need ${MIN_TEXT_CONTRAST}:1: put a scrim under them, or move them`,
      });
    }
  }
  return out;
}

/**
 * Render every frame to outDir/frame-<n>.png and measure it. A charter frame with no composed frame,
 * or a composed frame the charter doesn't have, is a render-error.
 */
export async function renderFrames(o: {
  frames: ComposedFrame[];
  charter: Charter;
  words: Words;
  outDir: string;
  browser?: Browser;
  /** Repo root for the shell's fonts and CSS (default process.cwd()). */
  root?: string;
}): Promise<{ rendered: RenderedFrame[]; issues: RenderIssue[] }> {
  const outDir = path.resolve(o.outDir);
  const htmlDir = path.join(outDir, 'html');
  await mkdir(htmlDir, { recursive: true });
  const own = o.browser ? null : await openBrowser();
  const browser = o.browser ?? own!;
  const rendered: RenderedFrame[] = [];
  const issues: RenderIssue[] = [];
  const words = wordsByFrame(o.charter, o.words);
  const charterFrames = new Map(o.charter.frames.frames.map((f) => [f.n, f]));
  const composed = new Set(o.frames.map((f) => f.n));
  for (const f of o.charter.frames.frames) {
    if (!composed.has(f.n)) issues.push({ frame: f.n, element: null, kind: 'render-error', message: `frame ${f.n} was not submitted` });
  }
  const context = await browser.newContext({ viewport: { width: FRAME_W, height: FRAME_H }, deviceScaleFactor: 1 });
  try {
    for (const frame of [...o.frames].sort((a, b) => a.n - b.n)) {
      const cf = charterFrames.get(frame.n);
      if (!cf) {
        issues.push({ frame: frame.n, element: null, kind: 'render-error', message: `the charter has no frame ${frame.n}` });
        continue;
      }
      const { html, unknownIcons } = framePage(frame.html, { root: o.root });
      for (const name of unknownIcons) issues.push({ frame: frame.n, element: null, kind: 'render-error', message: `no line icon named "${name}"` });
      const htmlFile = path.join(htmlDir, `frame-${frame.n}.html`);
      const png = path.join(outDir, `frame-${frame.n}.png`);
      await writeFile(htmlFile, html);
      const page = await context.newPage();
      try {
        await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load', timeout: 30_000 });
        await page.evaluate('document.fonts.ready.then(() => true)');
        const arg: MeasureArg = {
          n: frame.n,
          w: FRAME_W,
          h: FRAME_H,
          margin: EDGE_MARGIN_PX,
          minText: MIN_TEXT_PX,
          elements: cf.elements.map((e) => e.name),
          words: Object.fromEntries(words.get(frame.n) ?? []),
        };
        const found = (await page.evaluate(`(${MEASURE_JS})(${JSON.stringify(arg)})`)) as Measured[];
        for (const m of found) issues.push({ frame: frame.n, element: m.element, kind: m.kind, message: m.message });
        await page.screenshot({ path: png, clip: { x: 0, y: 0, width: FRAME_W, height: FRAME_H } });
        rendered.push({ n: frame.n, png });
        // After the frame's own PNG: this pass hides the words it samples.
        const wordNames = cf.elements.filter((e) => e.kind === 'words').map((e) => e.name);
        for (const m of await lowContrast(page, wordNames)) issues.push({ frame: frame.n, element: m.element, kind: m.kind, message: m.message });
      } catch (err) {
        issues.push({ frame: frame.n, element: null, kind: 'render-error', message: err instanceof Error ? err.message.split('\n')[0]! : String(err) });
      } finally {
        await page.close().catch(() => undefined);
      }
    }
  } finally {
    await context.close().catch(() => undefined);
    await closeBrowser(own);
  }
  return { rendered, issues };
}
