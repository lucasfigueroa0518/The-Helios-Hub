// The caption scrim (Lucas 2026-11-17: "only an issue in SOME frames ... where there's clashing
// visuals behind the captions"; he picked the white gradient over a halo or white text). Code, no
// model: every voiced frame is drawn as the render draws it (scene-fit's prepared scene, freehand ink
// at its real width) and only where the caption words sit is measured. 2026-11-29 (render review 3,
// class 6: "it should have been a white gradient behind the text… In several reels, this has
// happened"): the words' own place is known (the skin's pages, laid out here with the skin's metrics),
// and anything drawn under or crossing it (not plain ground: an edge, a cord, a sign, a shade, glass,
// a mid-tone the ink can't stand out on), or any drawn words under the band, gives that caption page a
// window. The caption skin fades a gradient in over the top of the picture for each window. 2026-12-01
// (visual audit, class 6: a white fog over a dusk room declared `room`, a fade sweeping over the next
// dark frame, a scrim pulsing off and on mid-frame): the gradient's tone comes from the measured
// brightness under the words, not the declared ground (white with ink words over a light picture,
// dark with paper words over a dark one), windows of one tone closer than MERGE_GAP join, and the
// skin keeps every fade inside its frame (mount.mjs fills its CUTS).
//
//   node assets/kit/caption-scrim.mjs        (in the project root; build.ts runs it before captions.mjs)
//
// Writes `var SCRIM = [[start, end], [start, end, "dark"], …];` (reel seconds) into .hyperframes/caption-skin.html and
// prints JSON { ok, windows, samples, clashing, ms, skipped? }. Without a browser driver or a Chrome
// it writes nothing and prints { ok: true, skipped }: a guard, never a blocker. The pixels are
// decoded and counted in the same headless page (no image library needed in the job's project).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { contrastRatio } from './caption-legibility.mjs';
import { projectFrames } from './frames.mjs';
import { darkWindows, frameCuts, quietWindows } from './mount.mjs';

/** The caption band (caption-skin.html .caption-stage): where the words can be. */
export const BAND = { x: 96, y: 292, width: 844, height: 250 };
/** Seconds between measured moments of a frame (each caption page is measured at least once too). */
export const STEP = 0.5;
/** A pixel near the words clashes with the caption ink under this contrast ratio. */
export const CLASH_CONTRAST = 3;
/** A moment needs the scrim when more than this share of the words' zone clashes with the ink. */
export const CLASH_SHARE = 0.02;
/** How far around the words the picture counts as under them (px). */
export const NEAR = 16;
/** Two samples 2 px apart differ by more than this (max channel, 0–255): an edge of something drawn. */
export const EDGE_DIFF = 42;
/** A moment needs the scrim when more than this share of the words' zone is edges (drawn things). */
export const EDGE_SHARE = 0.008;
/** A column (row) of the words' zone with edges on this share of its samples is crossed by a line. */
export const CROSS_SHARE = 0.45;
/** Clashing moments closer than this (seconds) share one window: no flicker between them (a 1.5 s
 *  gap pulsed the scrim off and on mid-frame, 2026-12-01). */
export const MERGE_GAP = 2;
/** A window lasts at least this long (seconds), inside its frame. */
export const MIN_WINDOW = 1.2;
/** Every SAMPLE_PX-th pixel on each axis is measured. */
const SAMPLE_PX = 2;

export const PAPER_INK = [23, 23, 23];
export const DARK_INK = [251, 250, 246];

const linC = (c) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lumOf = ([r, g, b]) => 0.2126 * linC(r) + 0.7152 * linC(g) + 0.0722 * linC(b);
/** The luminance where the two caption inks stand off a picture equally (about 0.19): a sample
 *  under it is dark (paper words read better on it than ink). */
export const TONE_LUM = Math.sqrt((lumOf(PAPER_INK) + 0.05) * (lumOf(DARK_INK) + 0.05)) - 0.05;
/** A clashing caption page whose zone is at least this share dark gets the dark gradient. */
export const DARK_SHARE = 0.5;

// ── Where the words sit: the skin's pages (caption-skin.html; a test keeps the two in step) ──────
/** The skin's paging and type: words a page, characters a page, hold after the last word (s), lines. */
export const PAGING = { MAX_WORDS: 7, MAX_CHARS: 34, HOLD_AFTER: 1.2, MAX_LINES: 2, FONT_PX: 74, LINE_HEIGHT: 1.05 };
/** Pragmatica Extended Bold advances per 1000 px, lowercase as drawn (the skin's ADV). */
export const ADV = { 0: 755, 1: 755, 2: 755, 3: 755, 4: 755, 5: 755, 6: 755, 7: 755, 8: 755, 9: 755, a: 708, b: 737, c: 690, d: 739, e: 721, f: 443, g: 724, h: 709, i: 302, j: 310, k: 652, l: 302, m: 1071, n: 709, o: 740, p: 735, q: 737, r: 472, s: 625, t: 438, u: 706, v: 598, w: 893, x: 655, y: 599, z: 575, '.': 396, ',': 396, '?': 701, '!': 407, "'": 294, '"': 544, '-': 569, ':': 396, ';': 402, '%': 1096, $: 755, '&': 826, '(': 454, ')': 454, '/': 532 };
const SENTENCE_END = /[.?!]["')\]]*$/;
const TRACK = -0.02 * PAGING.FONT_PX;
const GAP = 0.26 * PAGING.FONT_PX;
const LINE_PX = PAGING.FONT_PX * PAGING.LINE_HEIGHT;

const round = (n) => Math.round(n * 1000) / 1000;

/** A word's width in px at the caption size. */
export const wordPx = (text) => Array.from(String(text).toLowerCase()).reduce((n, ch) => n + ((ADV[ch] || 760) * PAGING.FONT_PX) / 1000 + TRACK, 0);

/** The words' lines in the band: [[x0, x1], …] per line (screen px), wrapped as the skin's flex row wraps. */
function linesOf(words) {
  const lines = [];
  for (const w of words) {
    const px = wordPx(w.text);
    const last = lines[lines.length - 1];
    if (!last || last[1] + GAP + px > BAND.x + BAND.width) lines.push([BAND.x, BAND.x + px]);
    else last[1] += GAP + px;
  }
  return lines;
}

/** The reel's caption words, from audio_meta.json and the storyboard's frame starts (as captions.mjs reads them). */
export function captionWords(root, frames = projectFrames(root)) {
  let meta;
  try {
    meta = JSON.parse(readFileSync(join(root, 'audio_meta.json'), 'utf8'));
  } catch {
    return [];
  }
  const startOf = new Map();
  let at = 0;
  for (const f of frames) {
    if (f.number != null) startOf.set(f.number, at);
    at += f.duration > 0 ? f.duration : 0;
  }
  const words = [];
  for (const v of Array.isArray(meta?.voices) ? meta.voices : []) {
    const base = startOf.get(v.frame);
    if (base == null || !Array.isArray(v.words)) continue;
    for (const w of v.words) {
      const text = String(w.text ?? '').trim();
      if (!text || /^[.?!,;:—–-]+$/.test(text) || !Number.isFinite(w.start) || !Number.isFinite(w.end)) continue;
      words.push({ text, start: round(base + w.start), end: round(base + w.end), frame: v.frame });
    }
  }
  return words.sort((a, b) => a.start - b.start);
}

/**
 * The caption pages as the skin shows them: [{ start, end, frame, boxes }] (reel seconds; boxes the
 * lines' [x0, y0, x1, y1] on screen). Same paging as caption-skin.html: a new page at a frame change,
 * MAX_WORDS, MAX_CHARS, a sentence end or a 0.8 s pause; two lines at most; a page stays until the
 * next starts or HOLD_AFTER after its last word, and never past its frame's cut (`cuts`: mount.mjs
 * frameCuts) unless the voice itself runs past it.
 */
export function captionPages(words, cuts = []) {
  const cutList = cuts.map(Number).filter((c) => Number.isFinite(c) && c > 0).sort((a, b) => a - b);
  const cutAfter = (t) => cutList.find((c) => c > t + 0.001) ?? Infinity;
  const pages = [];
  let page = null;
  words.forEach((w, i) => {
    const prev = i > 0 ? words[i - 1] : null;
    const chars = page ? page.chars + 1 + w.text.length : w.text.length;
    const fresh = !page || w.frame !== page.frame || page.words.length >= PAGING.MAX_WORDS || chars > PAGING.MAX_CHARS
      || (prev && SENTENCE_END.test(prev.text)) || (prev && w.start - prev.end > 0.8);
    if (fresh) {
      page = { frame: w.frame, words: [], chars: w.text.length };
      pages.push(page);
    } else page.chars = chars;
    page.words.push(w);
  });
  const clamped = [];
  for (const pg of pages) {
    let rest = pg.words.slice();
    while (rest.length) {
      let n = rest.length;
      while (n > 1 && linesOf(rest.slice(0, n)).length > PAGING.MAX_LINES) n -= 1;
      if (n < rest.length && rest.length - n === 1 && n > 2) n -= 1;
      clamped.push({ frame: pg.frame, words: rest.slice(0, n) });
      rest = rest.slice(n);
    }
  }
  return clamped.map((pg, p) => {
    const next = clamped[p + 1];
    const start = Math.max(0, pg.words[0].start);
    const lastEnd = pg.words[pg.words.length - 1].end;
    let end = Math.min(next ? next.words[0].start : Infinity, lastEnd + PAGING.HOLD_AFTER, Math.max(lastEnd, cutAfter(start)));
    if (end <= start) end = start + 0.01;
    const boxes = linesOf(pg.words).map(([x0, x1], k) => [x0, BAND.y + k * LINE_PX, x1, BAND.y + (k + 1) * LINE_PX].map((v) => Math.round(v)));
    return { start, end: round(end), frame: pg.frame, boxes };
  });
}

/** The page on screen at reel time t, or null. */
export const pageAt = (pages, t) => pages.find((p) => t >= p.start - 1e-6 && t < p.end - 1e-6) ?? null;

/** The still measured: the band's word lines and NEAR around them (screen px). */
export const ZONE_CLIP = { x: BAND.x - NEAR, y: BAND.y - NEAR, width: BAND.width + 2 * NEAR, height: Math.ceil(PAGING.MAX_LINES * LINE_PX) + 2 * NEAR };

// ── The measure ───────────────────────────────────────────────────────────────────────────────
/**
 * How the picture under the words reads (RGBA `data`, w x h: the `clip` still at `scale` px a screen
 * px). `rects`: the words' lines grown by NEAR, in screen px. Self-contained: it also runs inside the
 * page (serialised). Returns { n, low, edge, cross, dark }: the zone's samples, the share under
 * `minContrast` with `ink`, the share that are edges (`edgeDiff` between samples `step` px apart:
 * anything drawn, not plain ground or a soft light), whether a line crosses the zone (a column or
 * a row with edges on `crossShare` of it: a cord, a rail, a shade's edge through the words), and the
 * share darker than `toneLum` (the measured brightness that picks the gradient's tone).
 */
export function zoneMeasure(data, w, h, scale, rects, clip, ink, minContrast, edgeDiff, crossShare, step, toneLum = 0.19) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = (i) => 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]);
  const li = 0.2126 * lin(ink[0]) + 0.7152 * lin(ink[1]) + 0.0722 * lin(ink[2]);
  const s = Math.max(1, Math.round(step * scale));
  let n = 0;
  let low = 0;
  let edge = 0;
  let dark = 0;
  // per line of words: its columns and rows (a line crossing one line of words is a clash)
  const cols = rects.map(() => new Map());
  const rows = rects.map(() => new Map());
  const bump = (m, k, hit) => {
    const v = m.get(k) ?? [0, 0];
    v[0]++;
    if (hit) v[1]++;
    m.set(k, v);
  };
  for (let y = 0; y + s < h; y += s) {
    for (let x = 0; x + s < w; x += s) {
      const sx = clip.x + x / scale;
      const sy = clip.y + y / scale;
      const mine = [];
      rects.forEach((r, k) => {
        if (sx >= r[0] && sx < r[2] && sy >= r[1] && sy < r[3]) mine.push(k);
      });
      if (!mine.length) continue;
      const i = (y * w + x) * 4;
      const l = lum(i);
      n++;
      if (l < toneLum) dark++;
      if ((Math.max(l, li) + 0.05) / (Math.min(l, li) + 0.05) < minContrast) low++;
      let hit = false;
      for (const j of [(y * w + x + s) * 4, ((y + s) * w + x) * 4]) {
        if (Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2])) > edgeDiff) hit = true;
      }
      if (hit) edge++;
      for (const k of mine) {
        bump(cols[k], x, hit);
        bump(rows[k], y, hit);
      }
    }
  }
  // a line through the words: edges on a large share of one column (or row) of a line of words,
  // counting either of two neighbours (a thin cord's two edges)
  const crossed = (m, min) => {
    for (const [k, [tot, hit]] of m) {
      const nb = m.get(k + s);
      if (tot >= min && Math.max(hit, nb ? nb[1] : 0) / tot >= crossShare) return true;
    }
    return false;
  };
  const cross = cols.some((m) => crossed(m, 8)) || rows.some((m) => crossed(m, 24));
  return { n, low: n ? low / n : 0, edge: n ? edge / n : 0, cross, dark: n ? dark / n : 0 };
}

/** Whether a zoneMeasure result needs the scrim. */
export const clashes = (m) => !!m && m.n > 0 && (m.low > CLASH_SHARE || m.edge > EDGE_SHARE || m.cross);

/**
 * Share of the pixels (RGBA, w x h) whose contrast with `ink` is under CLASH_CONTRAST (the plain
 * contrast count over a whole region).
 */
export function clashShare(rgba, w, h, ink, step = SAMPLE_PX) {
  let low = 0;
  let n = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      n++;
      if (contrastRatio([rgba[i], rgba[i + 1], rgba[i + 2]], ink) < CLASH_CONTRAST) low++;
    }
  }
  return n ? low / n : 0;
}

/** zoneMeasure inside the page, on a PNG screenshot (base64): it decodes, then runs the measure's source. */
async function pageZone([b64, src, a]) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  const measure = (0, eval)(`(${src})`);
  return measure(d, bmp.width, bmp.height, bmp.width / a.clip.width, a.rects, a.clip, a.ink, a.minContrast, a.edgeDiff, a.crossShare, a.step, a.toneLum);
}

/**
 * Whether drawn text (any `[data-k="text"]` or `<text>` showing, set text and signs included; not the
 * title or dictionary cards, which live in the band) lies under the caption band: a caption over
 * other words reads as two lines at once even when their contrast is fine (2026-11-24, job 88's quiz
 * board "4,817 x 263" under the captions). Runs inside the page, where the frame is drawn at 1:1.
 */
function pageTextInBand([band, share]) {
  const host = document.getElementById('w');
  if (!host) return false;
  for (const el of host.querySelectorAll('[data-k="text"], text')) {
    if (el.parentElement?.closest('[data-k="text"]')) continue;
    if (el.closest('[data-role="title"], [data-role="definition"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    let op = 1;
    for (let n = el; n && n !== host; n = n.parentElement) {
      const a = parseFloat(n.getAttribute('opacity') ?? '1');
      if (Number.isFinite(a)) op *= a;
    }
    if (op < 0.15) continue;
    const across = Math.min(r.right, band.x + band.width) - Math.max(r.left, band.x);
    const down = Math.min(r.bottom, band.y + band.height) - Math.max(r.top, band.y);
    if (across > 0 && down / r.height >= share) return true;
  }
  return false;
}

/** The share of a text's height inside the band that puts it under the captions. */
export const TEXT_IN_BAND = 0.25;

/** The moments of a frame that are measured, in seconds into the frame. */
export function sampleTimes(duration) {
  const out = [];
  for (let t = STEP / 2; t < duration; t += STEP) out.push(Math.round(t * 1000) / 1000);
  return out;
}

/**
 * The moments of a frame [from, from + duration) measured for its captions (seconds into the frame):
 * every STEP while a page shows, and each page's middle, so a short page is never skipped. With no
 * pages (no voice file), every STEP.
 */
export function captionSampleTimes(pages, from, duration) {
  if (!pages?.length) return sampleTimes(duration);
  const times = new Set();
  for (const t of sampleTimes(duration)) if (pageAt(pages, from + t)) times.add(t);
  for (const p of pages) {
    const a = Math.max(p.start, from);
    const b = Math.min(p.end, from + duration);
    if (b > a) times.add(round((a + b) / 2 - from));
  }
  return [...times].sort((a, b) => a - b);
}

/** One frame's clashes as spans in reel seconds, inside the frame (see frameWindows). */
export function clashSpans(clashed, from, duration) {
  const end = from + duration;
  return clashed
    .map((c) => (Array.isArray(c) ? [from + c[0], from + c[1]] : [from + c - STEP / 2, from + c + STEP / 2]))
    .map(([a, b]) => [Math.max(from, a), Math.min(end, b)])
    .filter(([a, b]) => b > a);
}

/**
 * Windows from one frame's clashes, in reel seconds. Each clash is a moment (seconds into the frame:
 * it covers STEP around it) or a span [a, b] (seconds into the frame: the caption page that clashed);
 * near ones merge (never across a `barrier` span: the other tone's pages), short ones grow to
 * MIN_WINDOW, all inside the frame [from, from + duration].
 */
export function frameWindows(clashed, from, duration, barriers = []) {
  const end = from + duration;
  const spans = clashSpans(clashed, from, duration);
  const wins = mergeWindows(spans, barriers);
  for (const w of wins) {
    const short = MIN_WINDOW - (w[1] - w[0]);
    if (short > 0) {
      w[0] = Math.max(from, w[0] - short / 2);
      w[1] = Math.min(end, w[0] + MIN_WINDOW);
      w[0] = Math.max(from, w[1] - MIN_WINDOW);
    }
  }
  // growing can make neighbours touch
  return mergeWindows(wins, barriers).map(([a, b]) => [round(a), round(b)]);
}

/**
 * The skin's SCRIM list from the light-tone and dark-tone windows (reel seconds): each tone merged on
 * its own (never across a quiet window or the other tone's window), then any overlap left by growth
 * given to the window that started first. Dark windows carry "dark": [[a, b], [a, b, 'dark'], …].
 */
export function toneWindows(light, dark, quiet = []) {
  const L = mergeWindows(light, [...quiet, ...dark]).map((w) => [w[0], w[1]]);
  const Dk = mergeWindows(dark, [...quiet, ...light]).map((w) => [w[0], w[1], 'dark']);
  const out = [];
  for (const w of [...L, ...Dk].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && w[0] < last[1]) w[0] = last[1];
    if (w[1] - w[0] > 1e-3) out.push(w);
  }
  return out.map((w) => [round(w[0]), round(w[1]), ...w.slice(2)]);
}

/** Whether a clashing page reads as dark: the mean of its measured dark shares (zoneMeasure `dark`). */
export const isDarkTone = (shares) => shares.length > 0 && shares.reduce((n, v) => n + v, 0) / shares.length >= DARK_SHARE;

/** Windows joined where the gap between them is at most MERGE_GAP, unless a `quiet` window (or any
 *  barrier span) lies in or across that gap. */
export function mergeWindows(wins, quiet = []) {
  const out = [];
  for (const w of [...wins].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    const between = last && quiet.some(([qa, qb]) => qb > qa && qb > last[1] - 1e-6 && qa < w[0] + 1e-6);
    if (last && w[0] - last[1] <= MERGE_GAP && !between) last[1] = Math.max(last[1], w[1]);
    else out.push([...w]);
  }
  return out;
}

/** Write `var SCRIM = …;` into the skin's text; unchanged when the skin has no SCRIM hole. */
export function fillScrim(html, windows) {
  return html.replace(/^([ \t]*)var SCRIM = \[[\s\S]*?\];/m, (_, indent) => `${indent}var SCRIM = ${JSON.stringify(windows)};`);
}

/** Measure the project's frames and fill the skin. */
export async function captionScrim(root) {
  const started = Date.now();
  const { groundOf, shoot } = await import('./snap.mjs');
  const { preparedScene } = await import('./try.mjs');

  const frames = projectFrames(root);
  const quiet = quietWindows(frames);
  const pages = captionPages(captionWords(root, frames), frameCuts(frames));
  const isQuiet = (a, b) => quiet.some(([qa, qb]) => a >= qa - 1e-6 && b <= qb + 1e-6);
  const jobs = [];
  const perFrame = [];
  const errors = [];
  let at = 0;
  for (const entry of frames) {
    const dur = entry.duration > 0 ? entry.duration : 0;
    const from = at;
    at += dur;
    if (!dur || isQuiet(from, from + dur)) continue;
    const file = join(root, 'assets', 'frames', `${entry.id}.js`);
    if (!entry.id || !existsSync(file)) continue;
    let scene;
    try {
      scene = (await import(`${pathToFileURL(file).href}?scrim${Date.now()}`)).default;
      // as mount.mjs draws it for the render: fitted cameras, the world's dressing
      if (typeof scene?.draw === 'function') scene = await preparedScene(root, scene, dur);
    } catch (e) {
      errors.push(`${entry.id}.js failed to load: ${e?.message ?? e}`);
      continue;
    }
    if (typeof scene?.draw !== 'function') continue;
    const ink = darkWindows([entry]).length ? DARK_INK : PAPER_INK;
    const rec = { id: entry.id, from, dur, clash: [], tone: [] };
    perFrame.push(rec);
    const ground = scene.ground ?? groundOf(entry);
    for (const t of captionSampleTimes(pages, from, dur)) {
      const page = pageAt(pages, from + t);
      // with no voice file, the band's two lines stand in for the words
      const lines = page?.boxes ?? [[BAND.x, BAND.y, BAND.x + BAND.width, BAND.y + Math.round(PAGING.MAX_LINES * LINE_PX)]];
      const rects = lines.map(([x0, y0, x1, y1]) => [x0 - NEAR, y0 - NEAR, x1 + NEAR, y1 + NEAR]);
      jobs.push({
        label: `${entry.id} draw(${t})`,
        ground,
        draw: () => scene.draw(t),
        clip: ZONE_CLIP,
        take: async (buf, pg) => {
          const m = await pg.evaluate(pageZone, [Buffer.from(buf).toString('base64'), zoneMeasure.toString(), { rects, clip: ZONE_CLIP, ink, minContrast: CLASH_CONTRAST, edgeDiff: EDGE_DIFF, crossShare: CROSS_SHARE, step: SAMPLE_PX, toneLum: TONE_LUM }]);
          if (process.env.HELIOS_SCRIM_TRACE) process.stderr.write(`${entry.id} ${round(from + t)} ${JSON.stringify(m)}\n`);
          const words = clashes(m) ? false : await pg.evaluate(pageTextInBand, [BAND, TEXT_IN_BAND]);
          if (!clashes(m) && !words) return;
          // the gradient covers the whole caption page that clashed: it comes in with those words
          rec.clash.push(page ? [page.start - from, page.end - from] : t);
          rec.tone.push(Number(m?.dark) || 0);
        },
      });
    }
  }
  const shot = await shoot(root, jobs);
  if (shot.skipped) return { ok: true, skipped: shot.skipped, windows: [] };
  errors.push(...shot.errors);
  // each clashing page (or moment) gets one tone, from the mean of its measured dark shares
  const light = [];
  const dark = [];
  for (const f of perFrame) {
    const byKey = new Map();
    f.clash.forEach((c, i) => {
      const k = JSON.stringify(c);
      if (!byKey.has(k)) byKey.set(k, { c, shares: [] });
      byKey.get(k).shares.push(f.tone[i] ?? 0);
    });
    const L = [];
    const Dk = [];
    for (const { c, shares } of byKey.values()) (isDarkTone(shares) ? Dk : L).push(c);
    light.push(...frameWindows(L, f.from, f.dur, clashSpans(Dk, f.from, f.dur)));
    dark.push(...frameWindows(Dk, f.from, f.dur, clashSpans(L, f.from, f.dur)));
  }
  const windows = toneWindows(light, dark, quiet);
  const skin = join(root, '.hyperframes', 'caption-skin.html');
  if (existsSync(skin)) {
    const html = readFileSync(skin, 'utf8');
    const next = fillScrim(html, windows);
    if (next !== html) writeFileSync(skin, next);
  }
  const moment = (c) => (Array.isArray(c) ? `${round(c[0])}–${round(c[1])}` : c);
  return {
    ok: errors.length === 0,
    windows,
    samples: jobs.length,
    clashing: Object.fromEntries(perFrame.filter((f) => f.clash.length).map((f) => [f.id, [...new Set(f.clash.map(moment))]])),
    ms: Date.now() - started,
    ...(errors.length ? { errors } : {}),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // no top-level await: tests load this file through a CommonJS transform
  captionScrim(process.cwd())
    .catch((e) => ({ ok: false, windows: [], errors: [e instanceof Error ? e.message : String(e)] }))
    .then((result) => process.stdout.write(`${JSON.stringify(result, null, 1)}\n`, () => process.exit(result.ok ? 0 : 1)));
}
