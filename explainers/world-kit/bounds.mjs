// The text-bounds check (Explainers 3.3, EX3-92): every piece of text on screen, measured in a
// real browser, every STEP seconds of every frame. Deterministic, no model.
//
//   node assets/kit/bounds.mjs all      every frame with a scene module (no argument works too)
//   node assets/kit/bounds.mjs <id>     one frame
//
// It reports text cut off by the frame edge, text crossing the shape it belongs in (textBox()),
// and readable text in the keep-outs (the caption band y < 570, the bottom y > 1600, the right
// edge x > 940), except the cards that live there (the title and dictionary cards). Set text (a
// room's sign, inside [data-set]: lens.js set() and every ROOM piece render() draws) is
// background: it may sit in the band or leave the frame on a close shot, but not cover the focal. The 3.2
// fine-tuning reel's "happy to help!" ran out of its bubble and off the screen, and the picture
// check never photographed it; this looks at every moment. Frame 1 from the opener bank
// (EX3-102) is skipped: code drew it, and its letters leave the frame on purpose.
//
// Items too (2026-11-29, render review 3 class 5: a split pane clipped its own props, a chip sat on
// a badge): a prop (data-object) or a UI piece (chip, pill, card, bubble, tile, label…) at rest that
// is cut by the frame edge or by the edge of the pane or clip it is drawn in, or that crowds a pane's
// edge; two UI pieces or two readable texts that overlap (one resting inside the other is placement,
// not a collision); neighbours in a row or column whose gap is far below the row's own spacing.
// Motion is the animator's: a thing moving between samples is not judged.
//
// Frames are drawn in Node (try.mjs's hooks stub the CDN ink) and measured in the headless Chrome
// HyperFrames already downloads, through the project's puppeteer-core (HyperFrames' runtime) or
// the repo's playwright-core. Without a driver or a Chrome, it prints
// { ok: true, skipped } and exits 0: the check is a guard, never a blocker of the build.
//
// Prints JSON { ok, errors[], checked, skipped? } and exits 1 on any error, so the builder's one fix
// round sees it (Explainers 4.2, fail open: the job turns what is left into warnings and renders
// anyway). With errors it also prints `problems: [{ frame, check, rule, message }]`, one per error
// (check `bounds`, rule `breakage:bounds`; `load` for a frame module that does not load), as
// try.mjs does.

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { isBankOpener, projectFrames } from './frames.mjs';
import { FONTS } from './mount.mjs';
import { preparedScene } from './try.mjs'; // also registers the hooks that let frame modules load in Node

/** Seconds between measurements. */
export const STEP = 0.2;
/** The keep-outs for readable text (frame.md), in screen px. */
export const KEEP_OUT = { top: 570, bottom: 1600, right: 940 };
/** A depth-of-field blur (px, lens.js data-blur) at which text is background, like set text. */
export const BACKGROUND_BLUR = 3;
/** Roles allowed in the keep-outs: the cards designed for the top band. */
export const EXEMPT_ROLES = new Set(['title', 'definition']);
/** How far text may cross a line before it counts (px). */
const SLACK = 3;
/** The share of a text's width or height inside a keep-out that counts as in it. */
const IN_KEEP_OUT = 0.25;
const W = 1080;
const H = 1920;

/**
 * The problems with the text measured at one moment. `items`: [{ label, role, rect: [l, t, r, b],
 * box: [l, t, r, b] | null, set? }] in screen px, plus the focal's box as { focal: true, rect }.
 * Text entirely outside the frame is out of the camera's view, not a problem. Set text (inside
 * [data-set]: the room's signs, lens.js set(), every ROOM piece) is background: only covering the
 * focal or other readable text is a problem for it.
 */
export function textProblems(items) {
  const out = [];
  const focals = items.filter((it) => it.focal).map((it) => it.rect);
  const texts = items.filter((it) => !it.focal);
  const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  for (const { label, role, rect, box, set } of texts) {
    const [l, t, r, b] = rect;
    if (r <= 0 || l >= W || b <= 0 || t >= H) continue;
    const name = `"${label || 'text'}"`;
    if (set) {
      // set text (a sign or label of the room, [data-set]): background, so it may sit in the
      // caption band or run off the frame on a closer shot; it may not cover what the viewer reads
      const area = Math.max(1, (r - l) * (b - t));
      if (focals.some((f) => overlap(rect, f) / area >= IN_KEEP_OUT)) out.push(`${name} (set text) covers the focal`);
      for (const o of texts) {
        if (o.set || o.rect === rect) continue;
        if (overlap(rect, o.rect) / area >= IN_KEEP_OUT) out.push(`${name} (set text) covers "${o.label || 'text'}"`);
      }
      continue;
    }
    if (l < -SLACK || t < -SLACK || r > W + SLACK || b > H + SLACK) out.push(`${name} is cut off by the frame edge`);
    if (box && (l < box[0] - SLACK || t < box[1] - SLACK || r > box[2] + SLACK || b > box[3] + SLACK)) out.push(`${name} runs outside its box (use textBox(); never place text in a shape by hand)`);
    if (!EXEMPT_ROLES.has(role)) {
      // In a keep-out when a real share of it is (a glyph's edge grazing the line is not).
      const h = Math.max(1, b - t);
      const w = Math.max(1, r - l);
      if ((Math.min(b, KEEP_OUT.top) - Math.max(t, 0)) / h >= IN_KEEP_OUT) out.push(`${name} is in the caption band (y < ${KEEP_OUT.top})`);
      if ((Math.min(b, H) - Math.max(t, KEEP_OUT.bottom)) / h >= IN_KEEP_OUT) out.push(`${name} is in the bottom keep-out (y > ${KEEP_OUT.bottom})`);
      if ((Math.min(r, W) - Math.max(l, KEEP_OUT.right)) / w >= IN_KEEP_OUT) out.push(`${name} is in the right keep-out (x > ${KEEP_OUT.right})`);
    }
  }
  return out;
}

/** Problems over a frame's moments ([{ t, problems[] }]) as one line per problem with its times. */
export function summarize(moments) {
  const spans = new Map();
  for (const { t, problems } of moments) {
    for (const p of problems) {
      const s = spans.get(p);
      if (s) s.to = t;
      else spans.set(p, { from: t, to: t });
    }
  }
  return [...spans].map(([p, { from, to }]) => `${p} at ${from.toFixed(1)}${to > from ? `–${to.toFixed(1)}` : ''}s`);
}

// ── Items: cut, overlapping, crowded (2026-11-29) ───────────────────────────────────────────
/** UI pieces (data-ui) judged for cuts, overlaps and spacing; containers, paths and icons are not. */
export const UI_ITEMS = ['pill', 'chip', 'card', 'bubble', 'tile', 'concept', 'stop', 'stop-label', 'label', 'object-label', 'courier-label', 'packet', 'phone'];
/** A thing with less than this share of it showing is leaving or out of view, not cut. */
const CUT_MIN = 0.15;
/** A thing with at least this share of it showing is whole. */
const CUT_MAX = 0.92;
/** Closer than this (px) to a pane's inner edge, a thing crowds it. */
export const PANE_MARGIN = 8;
/** Two pieces overlapping by more than this share of the smaller collide. */
const OVERLAP = 0.15;
/** One piece this much inside another rests on it (a chip in its card): placement, not collision. */
const NESTED = 0.9;
/** A gap under this share of its row's other gaps, and under half of MIN_GAP, crowds. */
const CROWD = 0.4;
const MIN_GAP = 24;
/** Moved more than this (px) since or until a sample this near (s): in transit, not judged. */
const TRANSIT_PX = 3;
const TRANSIT_DT = 0.25;

const areaOf = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** The name an item goes by in a problem: its kind and its id or words. */
const itemName = (it) => (it.kind === 'object' ? `prop ${it.label}` : it.kind === 'text' ? `"${it.label || 'text'}"` : `${it.type}${it.label ? ` "${it.label}"` : ''}`);
const itemKey = (it) => `${it.kind}:${it.type ?? ''}:${it.label ?? ''}`;
/** Where on screen, for pieces with no words of their own (to the nearest 40 px). */
const near = (...items) => {
  if (items.every((it) => it.label)) return '';
  const r = items.reduce((u, it) => [Math.min(u[0], it.rect[0]), Math.min(u[1], it.rect[1]), Math.max(u[2], it.rect[2]), Math.max(u[3], it.rect[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const q = (v) => Math.round(v / 40) * 40;
  return ` near x ${q((r[0] + r[2]) / 2)}, y ${q((r[1] + r[3]) / 2)}`;
};

/**
 * The item problems at moment k of a frame's measured moments ([{ t, items }], time order). An item
 * is { kind: 'object' | 'ui' | 'text', type, label, rect, parent (index of the item it is drawn
 * inside, or -1), clip: { rect, pane } | null }. Only items at rest are judged: one whose box moved
 * since or until a sample within TRANSIT_DT is in transit.
 */
export function itemProblems(moments, k) {
  const out = [];
  const { items = [] } = moments[k] ?? {};
  const around = [moments[k - 1], moments[k + 1]].filter((m) => m && Math.abs(m.t - moments[k].t) <= TRANSIT_DT);
  const atRest = (it) => {
    let moved = false;
    for (const m of around) {
      const there = (m.items ?? []).filter((o) => itemKey(o) === itemKey(it));
      if (!there.length) continue;
      if (there.some((o) => o.rect.every((v, i) => Math.abs(v - it.rect[i]) <= TRANSIT_PX))) return true;
      moved = true;
    }
    return !moved;
  };
  // one piece drawn as two groups (a concept around its tile): the same box twice counts once
  const iou = (a, b) => {
    const i = areaOf(meet(a, b));
    return i / (areaOf(a) + areaOf(b) - i || 1);
  };
  const alias = items.map((it, i) => it.kind !== 'text' && items.slice(0, i).some((o) => o.kind === it.kind && iou(o.rect, it.rect) >= 0.8));
  const still = items.map((it, i) => !alias[i] && atRest(it));
  const ancestorOf = (a, b) => {
    for (let p = items[b]?.parent; p >= 0; p = items[p]?.parent) if (p === a) return true;
    return false;
  };
  const say = (msg) => !out.includes(msg) && out.push(msg);
  items.forEach((it, i) => {
    if (it.kind === 'text' || alias[i]) return;
    const area = areaOf(it.rect);
    if (!(area > 0)) return;
    const name = itemName(it) + near(it);
    const inFrame = areaOf(meet(it.rect, [0, 0, W, H])) / area;
    if (still[i] && inFrame > CUT_MIN && inFrame < CUT_MAX) say(`${name} is cut by the frame edge`);
    const c = it.clip;
    // a pane's edge is a wall: nothing crosses it, moving or not; another clip (a screen, a window)
    // is judged at rest (content may scroll through it)
    if (c && inFrame >= CUT_MAX && (still[i] || c.pane)) {
      const where = c.pane ? `the ${c.pane} pane's edge` : 'the edge of the clip it is drawn in';
      const inClip = areaOf(meet(it.rect, c.rect)) / area;
      if (inClip > CUT_MIN && inClip < CUT_MAX) say(`${name} is cut by ${where} (place it inside the pane with layout.js split())`);
      else if (inClip >= CUT_MAX) {
        // a pane's inner edges only: the frame's own edges are the safe area's business
        const gaps = [[it.rect[1] - c.rect[1], c.rect[1] > 1], [c.rect[3] - it.rect[3], c.rect[3] < H - 1], [it.rect[0] - c.rect[0], c.rect[0] > 1], [c.rect[2] - it.rect[2], c.rect[2] < W - 1]];
        if (c.pane && still[i] && gaps.some(([d, inner]) => inner && d < PANE_MARGIN)) say(`${name} crowds ${where} (keep it inside the pane's safe area: layout.js split())`);
      }
    }
  });
  // overlaps: two UI pieces, or two readable texts, at rest, neither drawn inside the other
  const inUi = (i) => {
    for (let p = items[i]?.parent; p >= 0; p = items[p]?.parent) if (items[p]?.kind === 'ui') return true;
    return false;
  };
  // a text inside a UI piece goes with its piece (the pieces' overlap names it)
  const pieces = items.map((it, i) => ({ it, i })).filter(({ it, i }) => still[i] && (it.kind === 'ui' || (it.kind === 'text' && !inUi(i))) && areaOf(it.rect) > 0);
  for (let a = 0; a < pieces.length; a++) {
    for (let b = a + 1; b < pieces.length; b++) {
      const A = pieces[a];
      const B = pieces[b];
      if (A.it.kind !== B.it.kind || A.it.visible === false || B.it.visible === false) continue;
      // a text drawn twice (its halo, its shadow) is one text
      if (A.it.kind === 'text' && A.it.label === B.it.label) continue;
      if (ancestorOf(A.i, B.i) || ancestorOf(B.i, A.i)) continue;
      const on = meet(meet(A.it.rect, B.it.rect), [0, 0, W, H]);
      const ov = areaOf(on);
      const small = Math.min(areaOf(A.it.rect), areaOf(B.it.rect));
      const names = [itemName(A.it), itemName(B.it)].sort();
      if (ov > small * OVERLAP && ov < small * NESTED) say(`${names[0]} and ${names[1]} overlap${near(A.it, B.it)} (space them with layout.js row()/column())`);
    }
  }
  // spacing: UI pieces of one type in a row (or a column) with one gap far under the others
  const byType = new Map();
  items.forEach((it, i) => {
    if (!still[i] || it.kind !== 'ui' || it.parent >= 0 && items[it.parent]?.kind === 'ui' && items[it.parent]?.type === it.type) return;
    byType.set(it.type, [...(byType.get(it.type) ?? []), it]);
  });
  for (const list of byType.values()) {
    for (const axis of [0, 1]) {
      const lo = axis;
      const hi = axis + 2;
      const cross = 1 - axis;
      const mid = (r) => (r[cross] + r[cross + 2]) / 2;
      const size = (r) => r[cross + 2] - r[cross];
      const lines = [];
      for (const it of [...list].sort((p, q) => mid(p.rect) - mid(q.rect))) {
        const line = lines.find((l) => Math.abs(mid(l[0].rect) - mid(it.rect)) <= Math.min(size(l[0].rect), size(it.rect)) * 0.35);
        if (line) line.push(it);
        else lines.push([it]);
      }
      for (const line of lines) {
        if (line.length < 3) continue;
        line.sort((p, q) => p.rect[lo] - q.rect[lo]);
        const gaps = line.slice(1).map((it, j) => it.rect[lo] - line[j].rect[hi]);
        gaps.forEach((gp, j) => {
          const others = gaps.filter((_, q) => q !== j).sort((x, y) => x - y);
          const usual = others[Math.floor(others.length / 2)];
          if (gp >= 0 && gp < MIN_GAP / 2 && usual > 0 && gp < usual * CROWD) say(`${itemName(line[j])} and ${itemName(line[j + 1])}${near(line[j], line[j + 1])} crowd each other: their gap is far under the ${axis ? 'column' : 'row'}'s own spacing (lay the ${axis ? 'column' : 'row'} out with layout.js ${axis ? 'column' : 'row'}())`);
        });
      }
    }
  }
  return out;
}

/** Measure every piece of text in the SVG on the page (runs in the browser). */
function measure(svgs) {
  const host = document.getElementById('w');
  return svgs.map((svg) => {
    host.innerHTML = svg;
    const items = [];
    for (const el of host.querySelectorAll('[data-k="text"], text')) {
      if (el.parentElement?.closest('[data-k="text"]')) continue; // inside measured text
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      let op = 1;
      for (let n = el; n && n !== host; n = n.parentElement) {
        const a = parseFloat(n.getAttribute('opacity') ?? '1');
        if (Number.isFinite(a)) op *= a;
      }
      if (op < 0.15) continue;
      const shape = el.closest('[data-k="textbox"]')?.querySelector('[data-k="shape"]');
      const b = shape?.getBoundingClientRect();
      items.push({
        label: (el.getAttribute('data-text') ?? el.textContent ?? '').trim().slice(0, 40),
        role: el.closest('[data-role]')?.getAttribute('data-role') ?? null,
        rect: [r.left, r.top, r.right, r.bottom],
        box: b ? [b.left, b.top, b.right, b.bottom] : null,
        // set text, or text the lens blurs by BACKGROUND_BLUR (3 px; inlined: this runs in the page)
        set: (!!el.closest('[data-set]') || parseFloat(el.closest('[data-blur]')?.getAttribute('data-blur') ?? '0') >= 3) && !el.closest('[data-k="focus"]'),
      });
    }
    for (const f of host.querySelectorAll('[data-k="focus"]')) {
      const r = f.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) items.push({ focal: true, rect: [r.left, r.top, r.right, r.bottom] });
    }
    // the props, UI pieces and readable texts for itemProblems (UI_ITEMS, inlined: this runs in the page)
    const UI = new Set(['pill', 'chip', 'card', 'bubble', 'tile', 'concept', 'stop', 'stop-label', 'label', 'object-label', 'courier-label', 'packet', 'phone']);
    const sel = '[data-object], [data-ui], [data-k="text"], text';
    const els = [];
    const things = [];
    const opacityOf = (el) => {
      let op = 1;
      for (let n = el; n && n !== host; n = n.parentElement) {
        const a = parseFloat(n.getAttribute('opacity') ?? '1');
        if (Number.isFinite(a)) op *= a;
      }
      return op;
    };
    const clipOf = (el) => {
      for (let n = el.parentElement; n && n !== host; n = n.parentElement) {
        const cp = n.getAttribute?.('clip-path');
        const m = cp && /url\(#([^)]+)\)/.exec(cp);
        if (!m) continue;
        const def = document.getElementById(m[1]);
        const kids = def ? [...def.children] : [];
        if (kids.length !== 1 || kids[0].tagName.toLowerCase() !== 'rect') return null;
        const ctm = n.getScreenCTM();
        if (!ctm) return null;
        const q = (x, y) => new DOMPoint(x, y).matrixTransform(ctm);
        const a = (k) => parseFloat(kids[0].getAttribute(k) ?? '0') || 0;
        const ps = [q(a('x'), a('y')), q(a('x') + a('width'), a('y')), q(a('x'), a('y') + a('height')), q(a('x') + a('width'), a('y') + a('height'))];
        const rect = [Math.min(...ps.map((p) => p.x)), Math.min(...ps.map((p) => p.y)), Math.max(...ps.map((p) => p.x)), Math.max(...ps.map((p) => p.y))];
        const share = ((rect[2] - rect[0]) * (rect[3] - rect[1])) / (1080 * 1920);
        // a pane or a window onto part of the frame; a clip around the whole frame is no edge
        if (share < 0.1 || share > 0.95) return null;
        // a pane: split()'s (data-pane), or a clip across the frame's whole width or height
        const across = rect[2] - rect[0] >= 1080 * 0.9 || rect[3] - rect[1] >= 1920 * 0.9;
        return { rect, pane: n.getAttribute('data-pane') ?? n.closest('[data-pane]')?.getAttribute('data-pane') ?? (across ? 'split' : null) };
      }
      return null;
    };
    for (const el of host.querySelectorAll(sel)) {
      const ui = el.getAttribute('data-ui');
      const isText = !el.hasAttribute('data-object') && !ui;
      if (isText && el.parentElement?.closest('[data-k="text"]')) continue;
      if (ui && !UI.has(ui)) continue;
      if (isText && (el.closest('[data-set]') || el.closest('[data-role="title"], [data-role="definition"]'))) continue;
      // a piece's body: its shapes, not the blurred shadows and glows around them (filter)
      let r = el.getBoundingClientRect();
      if (!isText) {
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const s of el.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text, image, use')) {
          let soft = false;
          for (let n = s; n && n !== el.parentElement; n = n.parentElement) if (n.hasAttribute?.('filter')) soft = true;
          if (soft || s.closest('clipPath, defs, mask')) continue;
          const q = s.getBoundingClientRect();
          if (q.width <= 0 && q.height <= 0) continue;
          b[0] = Math.min(b[0], q.left);
          b[1] = Math.min(b[1], q.top);
          b[2] = Math.max(b[2], q.right);
          b[3] = Math.max(b[3], q.bottom);
        }
        if (b[2] > b[0] && b[3] > b[1]) r = { left: b[0], top: b[1], right: b[2], bottom: b[3], width: b[2] - b[0], height: b[3] - b[1] };
      }
      if (r.width < 6 || r.height < 6 || opacityOf(el) < 0.3) continue;
      const label = (el.getAttribute('data-object') ?? (el.getAttribute('data-text') ?? el.textContent ?? '').trim()).slice(0, 30);
      // shown at all: some point of its box hits it (a text under the next sheet of a pile does not)
      let visible = false;
      for (let gy = 1; gy <= 3 && !visible; gy++) {
        for (let gx = 1; gx <= 3 && !visible; gx++) {
          const hit = document.elementFromPoint(r.left + (r.width * gx) / 4, r.top + (r.height * gy) / 4);
          if (hit && (hit === el || el.contains(hit))) visible = true;
        }
      }
      els.push(el);
      things.push({ kind: el.hasAttribute('data-object') ? 'object' : ui ? 'ui' : 'text', type: el.hasAttribute('data-object') ? 'object' : ui ?? 'text', label, rect: [r.left, r.top, r.right, r.bottom], clip: clipOf(el), visible, el });
    }
    for (const it of things) {
      let parent = -1;
      for (let n = it.el.parentElement; n && n !== host && parent < 0; n = n.parentElement) parent = els.indexOf(n);
      it.parent = parent;
      delete it.el;
    }
    return { texts: items, things };
  });
}

/**
 * A browser driver: puppeteer-core from the project's node_modules (HyperFrames' own runtime),
 * else playwright-core (the repo's). Returns { launch(executablePath) → { page(), close() } }.
 */
export async function driver() {
  const bases = [process.env.HELIOS_NODE_MODULES, join(process.cwd(), 'node_modules'), dirname(fileURLToPath(import.meta.url))].filter(Boolean);
  const load = (name) => {
    for (const base of bases) {
      try {
        return createRequire(join(base, 'noop.js'))(name);
      } catch {
        // try the next
      }
    }
    return null;
  };
  const pptr = load('puppeteer-core');
  if (pptr) {
    return {
      name: 'puppeteer-core',
      async launch(executablePath) {
        const b = await pptr.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
        return {
          async page() {
            const pg = await b.newPage();
            await pg.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
            return pg;
          },
          close: () => b.close(),
        };
      },
    };
  }
  const pw = load('playwright-core');
  if (pw) {
    return {
      name: 'playwright-core',
      async launch(executablePath) {
        const b = await pw.chromium.launch({ executablePath, headless: true });
        return { page: () => b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), close: () => b.close() };
      },
    };
  }
  return null;
}

/** The headless Chrome HyperFrames downloaded (or HELIOS_CHROME). */
export function findChrome() {
  if (process.env.HELIOS_CHROME && existsSync(process.env.HELIOS_CHROME)) return process.env.HELIOS_CHROME;
  const names = new Set(['chrome-headless-shell', 'chrome', 'Google Chrome for Testing']);
  const roots = [join(process.env.HOME ?? homedir(), '.cache', 'hyperframes', 'chrome'), join(homedir(), '.cache', 'hyperframes', 'chrome')];
  const walk = (dir, depth) => {
    if (depth > 5 || !existsSync(dir)) return null;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isFile() && names.has(name) && st.mode & 0o111) return p;
      if (st.isDirectory()) {
        const hit = walk(p, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  for (const r of roots) {
    const hit = walk(r, 0);
    if (hit) return hit;
  }
  return null;
}

/**
 * Check the frames of the project at `root` (or only `only`).
 * @param {string} root @param {string | null} [only]
 * @returns {Promise<{ ok: boolean, errors: string[], checked: number, skipped?: string, problems?: Array<{ frame: string, check: string, rule: string, message: string }> }>}
 */
export async function checkBounds(root, only = null) {
  const drv = await driver();
  if (!drv) return { ok: true, errors: [], checked: 0, skipped: 'no browser driver (puppeteer-core or playwright-core) is installed' };
  const executablePath = findChrome();
  if (!executablePath) return { ok: true, errors: [], checked: 0, skipped: 'no headless Chrome found (HyperFrames downloads one on first render)' };
  const page_ = join(root, '.hyperframes', 'bounds.html');
  mkdirSync(dirname(page_), { recursive: true });
  writeFileSync(page_, `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS.replaceAll('url("assets/', 'url("../assets/')} html,body{margin:0;background:#fff}#w{position:absolute;left:0;top:0;width:${W}px;height:${H}px}</style></head><body><div id="w"></div></body></html>`);
  const browser = await drv.launch(executablePath);
  const problems = [];
  let checked = 0;
  try {
    const page = await browser.page();
    await page.goto(pathToFileURL(page_).href);
    await page.evaluate(() => document.fonts.ready);
    for (const f of projectFrames(root).filter((x) => !only || x.id === only)) {
      const file = join(root, 'assets', 'frames', `${f.id}.js`);
      if (!f.id || !existsSync(file) || !(f.duration > 0)) continue;
      // Frame 1 from the bank (EX3-102) is code's art: its letters fly off-screen on purpose, and
      // its hook carries no text. Nothing in it goes back to a worker.
      if (isBankOpener(root, f)) continue;
      let scene;
      try {
        scene = (await import(/* webpackIgnore: true */ `${pathToFileURL(file).href}?bounds`)).default;
        if (typeof scene?.draw === 'function') scene = await preparedScene(root, scene, f.duration); // as mount.mjs draws it
      } catch (e) {
        problems.push(problemOf(f.id, 'load', `failed to load: ${e?.message ?? e}`));
        continue;
      }
      const times = [...Array.from({ length: Math.floor(f.duration / STEP) + 1 }, (_, i) => Math.min(i * STEP, f.duration - 1 / 30))];
      const moments = [];
      for (let i = 0; i < times.length; i += 10) {
        const batch = times.slice(i, i + 10);
        const svgs = [];
        for (const t of batch) {
          try {
            svgs.push(`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${scene.draw(t)}</svg>`);
          } catch {
            svgs.push('<svg></svg>'); // try.mjs reports draw errors
          }
        }
        const measured = await page.evaluate(measure, svgs);
        measured.forEach((m, k) => moments.push({ t: batch[k], problems: textProblems(m.texts), items: m.things }));
        checked += batch.length;
      }
      moments.forEach((m, k) => m.problems.push(...itemProblems(moments, k)));
      problems.push(...summarize(moments).map((e) => problemOf(f.id, 'bounds', e)));
    }
  } finally {
    await browser.close();
  }
  const errors = problems.map((p) => `${p.frame}: ${p.message}`);
  return { ok: errors.length === 0, errors, checked, ...(problems.length ? { problems } : {}) };
}

/** A problem as the job reads it (E: a warning row per problem left after the fix round). */
function problemOf(frame, check, message) {
  return { frame, check, rule: `breakage:${check}`, message };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : null;
  const result = await checkBounds(process.cwd(), only).catch((e) => ({ ok: true, errors: [], checked: 0, skipped: `the check could not run: ${e instanceof Error ? e.message : String(e)}` }));
  // Write, then exit once stdout has drained: process.exit() right after console.log cut a piped
  // report off at 64 KB, and the job read the cut JSON as "no errors" (2026-11-03).
  process.stdout.write(`${JSON.stringify(result, null, 1)}\n`, () => process.exit(result.ok ? 0 : 1));
}
