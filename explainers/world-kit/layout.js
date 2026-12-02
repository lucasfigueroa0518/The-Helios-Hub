// UI spacing: neighbours never closer than MIN_GAP (4.3 visual fixes, 2026-10-28). An icon, a number
// and a button side by side never touch: lay them out with row() / column(), which keep at least
// MIN_GAP px between neighbours and shrink nothing silently (a row too wide for its width says so).
//
//   const r = row([{ w: 64 }, { w: measure('3/3', 48, 'roboto-700') }, { w: 180 }], { x: 140, y: 900, width: 800 });
//   r.at[0].x … r.at[2].x   (each item's left edge; y is the row's middle)
//
// The frame check (layout-checks.mjs uiCollisionProblems) fails a frame whose UI texts overlap each
// other or straddle an icon or button edge.
//
// Text placement (2026-11-17, first-try lessons): free text never sits over an object and never
// leaves the safe area, by construction. Inside shotFrame's draw these work in the drawing's
// coordinates under the active crop shot, so what they place lands inside the safe area on screen:
//   viewSafe()                         the safe area in the drawing's coordinates for this shot
//   inSafe(box, { pad })               the box moved (never shrunk) inside it
//   placeText({ w, h }, { near, avoid, owner, maxDist })  the nearest spot to `near` clear of the
//                                      `avoid` boxes (the scene's objects) by MIN_GAP, inside the
//                                      safe area; with an `owner` (the thing it belongs to) never
//                                      farther than maxDist from it, and tagged data-owner
//   owned(owner, svg)                  a label, badge, mark or name plate drawn as its owner's
//
// Split screen (2026-11-29, render review 3 class 5): split() owns a two-pane picture's geometry:
// the divider, each pane's rect and padded inner area, the clip, cameras and content fitted to the
// pane. bounds.mjs flags anything cut by a pane's edge or crowding it. It splits top/bottom
// (axis 'y') or left/right (axis 'x', 2026-12-01); beside({ left, right }) is the side-by-side
// picture for a frame that compares two things: each side its own pane (and camera), so nothing is
// ever laid over a camera picture.

import { T, el, g, id, ref } from './draw.js';

/** The least gap between UI neighbours (px). */
export const MIN_GAP = 24;
/** The safe area on screen (core.js FRAME.safe). */
export const SAFE = Object.freeze({ x0: 96, x1: 940, y0: 570, y1: 1600 });

/** The crop shot being drawn ({ on, zoom, at }: the drawing point `on` sits at screen `at`, ×zoom), or null. */
let VIEW = null;
/** Set by shotFrame (the crop it draws under), not by frames. Returns the previous. */
export function setView(view) {
  const prev = VIEW;
  VIEW = view && Number(view.zoom) > 0 ? view : null;
  return prev;
}

/** The safe area in drawing coordinates under the active crop shot (the screen's outside shotFrame). */
export function viewSafe(safe = SAFE) {
  if (!VIEW) return { ...safe };
  const { on, zoom, at } = VIEW;
  const x = (X) => on[0] + (X - at[0]) / zoom;
  const y = (Y) => on[1] + (Y - at[1]) / zoom;
  return { x0: x(safe.x0), x1: x(safe.x1), y0: y(safe.y0), y1: y(safe.y1) };
}

const asBox = (b) => (Array.isArray(b) ? { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] } : b?.box ? asBox(b.box) : b);

/**
 * `box` moved inside the safe area, never shrunk. The box is { x, y, w, h } or [x0, y0, x1, y1]; the
 * area is the view's, inset by `pad`; a box wider or taller than it is centred on it.
 * Returns { x, y, w, h, dx, dy }.
 */
export function inSafe(box, { pad = 0, safe = viewSafe() } = {}) {
  const b = asBox(box);
  const fit = (v, len, lo, hi) => (len > hi - lo ? lo + (hi - lo - len) / 2 : Math.min(Math.max(v, lo), hi - len));
  const x = fit(b.x, b.w, safe.x0 + pad, safe.x1 - pad);
  const y = fit(b.y, b.h, safe.y0 + pad, safe.y1 - pad);
  return { x, y, w: b.w, h: b.h, dx: x - b.x, dy: y - b.y };
}

/**
 * An owner handle as { id, box }. Its id (its labels' data-owner) is a string as it is, else the
 * handle's concept, key, id, who or name; its box is { x, y, w, h }, or null when it has none.
 */
export function ownerOf(owner) {
  return { id: idOf(owner), box: boxOf(owner) };
}
function idOf(owner) {
  if (owner == null) return null;
  if (typeof owner === 'string' || typeof owner === 'number') return String(owner);
  for (const k of ['owner', 'concept', 'key', 'id', 'who', 'name']) if (typeof owner[k] === 'string' && owner[k]) return owner[k];
  return null;
}
function boxOf(owner) {
  const b = owner && typeof owner === 'object' ? asBox(owner) : null;
  return b && Number.isFinite(b.x) && Number.isFinite(b.y) && b.w >= 0 && b.h >= 0 ? b : null;
}
/** How far (px, edge to edge) a label may sit from its owner by default: 1.5× its height plus MIN_GAP. */
const ownerReach = (h, gap = MIN_GAP) => 1.5 * h + gap;

/**
 * Wrap a label or mark as its owner's (data-owner). The checks hold it to its owner; an owner is
 * required.
 */
export function owned(owner, svg) {
  const oid = idOf(owner);
  if (!oid) throw new Error('owned(owner, svg): owner is the id (or handle) of the thing this label, badge or mark belongs to');
  const body = Array.isArray(svg) ? svg.join('') : String(svg ?? '');
  return body ? g({ 'data-owner': oid }, body) : '';
}

/**
 * Where a free text, label, chip or small card of size { w, h } goes: nearest `near`, `gap` clear of
 * the `avoid` boxes, inside the safe area. `near` is its wished centre (default the safe area's
 * middle, or the owner's centre); `avoid` the objects on screen ([x0, y0, x1, y1], { x, y, w, h } or
 * { box }); when no spot is clear, the one crossing least.
 * A text that belongs to a thing names it as `owner` (an id with a box, a handle with a `box`, or
 * { id, box }): its box is avoided too, and the spot is never farther than `maxDist` (edge to edge,
 * default 1.5 × its height + gap) from it; when the owner is out of reach of the safe area, the nearest spot
 * to it is taken and `far` is true. Returns { x, y, w, h, cx, cy, clear, owner, far, attrs } (x, y its
 * top-left; attrs { 'data-owner' } to put on the text's group, or {}).
 */
export function placeText(size, { near = null, avoid = [], gap = MIN_GAP, safe = viewSafe(), step = 12, owner = null, maxDist = null } = {}) {
  const w = Math.max(0, Number(size?.w) || 0);
  const h = Math.max(0, Number(size?.h) || 0);
  const { id: oid, box: ob } = ownerOf(owner);
  if (owner != null && !ob) throw new Error('placeText: an owner carries its box (a handle with `box`, { id, box } or a box) so the text stays by it');
  const boxes = [...(avoid ?? []), ...(ob ? [ob] : [])].filter(Boolean).map(asBox).filter((b) => b && b.w > 0 && b.h > 0);
  const [nx, ny] = near ?? (ob ? [ob.x + ob.w / 2, ob.y + ob.h / 2] : [(safe.x0 + safe.x1) / 2, (safe.y0 + safe.y1) / 2]);
  const limit = ob ? Math.max(0, maxDist ?? ownerReach(h, gap)) : Infinity;
  // the edge-to-edge distance from a spot to the owner's box
  const reach = (x, y) => (ob ? Math.hypot(Math.max(0, ob.x - (x + w), x - (ob.x + ob.w)), Math.max(0, ob.y - (y + h), y - (ob.y + ob.h))) : 0);
  const span = (lo, hi, len) => (len > hi - lo ? [lo + (hi - lo - len) / 2, lo + (hi - lo - len) / 2] : [lo, hi - len]);
  const [xa, xb] = span(safe.x0, safe.x1, w);
  const [ya, yb] = span(safe.y0, safe.y1, h);
  const cost = (x, y) => boxes.reduce((s, b) => {
    const ix = Math.min(x + w + gap, b.x + b.w) - Math.max(x - gap, b.x);
    const iy = Math.min(y + h + gap, b.y + b.h) - Math.max(y - gap, b.y);
    return s + (ix > 0 && iy > 0 ? ix * iy : 0);
  }, 0);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const cands = [[clamp(nx - w / 2, xa, xb), clamp(ny - h / 2, ya, yb)]];
  for (let x = xa; x <= xb + 1e-6; x += step) for (let y = ya; y <= yb + 1e-6; y += step) cands.push([x, y]);
  cands.push([xb, ya], [xa, yb], [xb, yb]);
  // beside its owner: the four sides, centred on it, are candidates too
  if (ob) cands.push(...[[ob.x + ob.w / 2 - w / 2, ob.y + ob.h + gap], [ob.x + ob.w / 2 - w / 2, ob.y - gap - h], [ob.x + ob.w + gap, ob.y + ob.h / 2 - h / 2], [ob.x - gap - w, ob.y + ob.h / 2 - h / 2]].map(([x, y]) => [clamp(x, xa, xb), clamp(y, ya, yb)]));
  const pick = (list) => {
    let best = null;
    for (const [x, y] of list) {
      const c = cost(x, y);
      const d = Math.hypot(x + w / 2 - nx, y + h / 2 - ny);
      if (!best || c < best.c - 1e-6 || (Math.abs(c - best.c) <= 1e-6 && d < best.d)) best = { x, y, c, d };
    }
    return best;
  };
  const inReach = cands.filter(([x, y]) => reach(x, y) <= limit + 1e-6);
  let far = false;
  let best = pick(inReach);
  if (!best) {
    // the owner is out of reach of the safe area: the spot nearest it
    far = true;
    best = cands.map(([x, y]) => ({ x, y, c: cost(x, y), d: reach(x, y) })).sort((a, b) => a.d - b.d || a.c - b.c)[0];
  }
  return { x: best.x, y: best.y, w, h, cx: best.x + w / 2, cy: best.y + h / 2, clear: best.c === 0, owner: oid, far, attrs: oid ? { 'data-owner': oid, ...(Number.isFinite(limit) ? { 'data-owner-max': Math.round(limit) } : {}) } : {} };
}

/**
 * Items [{ w, h? }] in a row, at least MIN_GAP apart. From x, centred on y; with
 * `width`, `align` 'start' | 'center' | 'end' | 'spread' places the row inside it. Returns
 * { at: [{ x, y, w, h }], width, fits } (fits: false when the row is wider than `width`).
 */
export function row(items, o = {}) {
  const { x = 0, y = 0, gap = MIN_GAP, width = null, align = 'start' } = o;
  const gp = Math.max(MIN_GAP, gap);
  const ws = items.map((it) => Math.max(0, Number(it?.w) || 0));
  const total = ws.reduce((a, b) => a + b, 0) + gp * Math.max(0, ws.length - 1);
  const fits = width == null || total <= width + 0.5;
  let x0 = x;
  let g = gp;
  if (width != null && fits) {
    if (align === 'center') x0 = x + (width - total) / 2;
    else if (align === 'end') x0 = x + width - total;
    else if (align === 'spread' && ws.length > 1) g = (width - (total - gp * (ws.length - 1))) / (ws.length - 1);
  }
  const at = [];
  let cx = x0;
  ws.forEach((w, i) => {
    const h = Number(items[i]?.h) || 0;
    at.push({ x: cx, y: y - h / 2, w, h });
    cx += w + g;
  });
  return { at, width: total, fits };
}

/** Items [{ h, w? }] in a column, at least MIN_GAP apart. Returns { at, height }. */
export function column(items, { x = 0, y = 0, gap = MIN_GAP } = {}) {
  const gp = Math.max(MIN_GAP, gap);
  const at = [];
  let cy = y;
  for (const it of items) {
    const h = Math.max(0, Number(it?.h) || 0);
    at.push({ x, y: cy, w: Number(it?.w) || 0, h });
    cy += h + gp;
  }
  return { at, height: Math.max(0, cy - y - gp) };
}

/**
 * The y where a card of height h is clear of the things on screen. Boxes are [x0, y0, x1, y1]: the first
 * of the candidate tops (`tops`, default the upper and the lower clear zones of the safe area)
 * whose band [top, top + h] crosses none of them, else the one crossing least. Returns the y.
 */
export function clearZone(boxes, h, o = {}) {
  const { tops = [270, 1600 - 60], x0 = 104, x1 = 976 } = o;
  const cands = tops.map((t) => (t + h > 1700 ? 1700 - h : t));
  const cost = (top) => (boxes ?? []).reduce((a, b) => {
    const ix = Math.max(0, Math.min(x1, b[2]) - Math.max(x0, b[0]));
    const iy = Math.max(0, Math.min(top + h, b[3]) - Math.max(top, b[1]));
    return a + ix * iy;
  }, 0);
  let best = cands[0];
  let bc = Infinity;
  for (const c of cands) {
    const k = cost(c);
    if (k < bc) {
      bc = k;
      best = c;
    }
    if (k === 0) break;
  }
  return best;
}

// ── Split screen ────────────────────────────────────────────────────────────────────────────
/** Inner padding of a split pane (px). Nothing of a pane's content comes closer than this to its edges. */
export const PANE_PAD = 36;
/** The divider's stroke between two panes (px). */
export const DIVIDER_W = 8;
const FRAME_W = 1080;
const FRAME_H = 1920;

/** The pane names of each split axis. */
const PANE_NAMES = Object.freeze({ y: Object.freeze(['top', 'bottom']), x: Object.freeze(['left', 'right']) });

/**
 * A split screen: two panes, one divider between them. Code owns the geometry; the frame states
 * what goes in which pane. `axis` 'y' (default) stacks them top and bottom, `at` the divider's y
 * (default: the middle of the safe area); `axis` 'x' sets them left and right, `at` the divider's x
 * (default: the middle of the safe area). Returns:
 *   top, bottom        (axis 'y') or left, right (axis 'x'): each pane { name, rect, safe, cx, cy, w, h }. `rect` is the pane's whole
 *                      picture (it runs under the caption band; the gradient handles the words);
 *                      `safe` is where its content goes: inside the frame's safe area and PANE_PAD
 *                      clear of the divider and the frame's edges. cx, cy, w, h describe `safe`.
 *   clip(name, svg)    the pane's picture clipped to its rect (marked data-pane, so the fitting and
 *                      the bounds check know the pane). Draw each pane's picture through it.
 *   divider()          the divider line. frame({ top, bottom }) (or { left, right }) draws both
 *                      panes and the divider.
 *   camera(name, cam)  a lens camera framed for the whole frame, moved (its lens centre, cy or cx)
 *                      so its picture centres in the pane; scene-fit then fits each camera shot's subject inside the pane's `safe`.
 *   fit(name, box)     a 2D group's placement: the content box ([x0, y0, x1, y1] or { x, y, w, h })
 *                      centred in the pane's `safe`, scaled down when it is bigger (never up unless
 *                      `grow`): { scale, dx, dy, transform } (transform: apply to the group).
 *   place(name, box)   a box moved (never shrunk) inside the pane's `safe` (inSafe).
 *   placeText(name, size, o) / row(name, items, o) / column(name, items, o): placeText(), row()
 *                      (centred in the pane, at its middle unless o.y) and column() inside the pane.
 * Everything a pane shows (props, cards, labels, a mover's whole path) is placed through these, so
 * nothing is cut by a pane's edge or crowds it.
 */
export function split({ axis = 'y', at = null, gap = DIVIDER_W, pad = PANE_PAD } = {}) {
  if (!PANE_NAMES[axis]) throw new Error(`split: axis is 'y' (top and bottom) or 'x' (left and right), got "${axis}"`);
  const across = axis === 'x';
  at = at ?? (across ? (SAFE.x0 + SAFE.x1) / 2 : (SAFE.y0 + SAFE.y1) / 2);
  const [n0, n1] = PANE_NAMES[axis];
  const half = gap / 2;
  const pane = (name, rect) => {
    const safe = {
      x0: Math.max(SAFE.x0, rect.x0 + pad),
      x1: Math.min(SAFE.x1, rect.x1 - pad),
      y0: Math.max(SAFE.y0, rect.y0 + pad),
      y1: Math.min(SAFE.y1, rect.y1 - pad),
    };
    return Object.freeze({ name, rect: Object.freeze(rect), safe: Object.freeze(safe), cx: (safe.x0 + safe.x1) / 2, cy: (safe.y0 + safe.y1) / 2, w: safe.x1 - safe.x0, h: safe.y1 - safe.y0 });
  };
  const panes = across
    ? { left: pane('left', { x0: 0, y0: 0, x1: at - half, y1: FRAME_H }), right: pane('right', { x0: at + half, y0: 0, x1: FRAME_W, y1: FRAME_H }) }
    : { top: pane('top', { x0: 0, y0: 0, x1: FRAME_W, y1: at - half }), bottom: pane('bottom', { x0: 0, y0: at + half, x1: FRAME_W, y1: FRAME_H }) };
  const P = (name) => {
    const p = panes[name];
    if (!p) throw new Error(`split: no pane "${name}" (${n0} or ${n1})`);
    return p;
  };
  const clip = (name, svg) => {
    const p = P(name);
    const cid = id(`pane-${name}-${Math.round(at)}`);
    const r = p.rect;
    const s = p.safe;
    return el('clipPath', { id: cid }, el('rect', { x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 }))
      + g({ 'clip-path': ref(`pane-${name}-${Math.round(at)}`), 'data-pane': name, 'data-pane-safe': `${s.x0} ${s.y0} ${s.x1} ${s.y1}`, 'data-pane-box': `${r.x0} ${r.y0} ${r.x1} ${r.y1}` }, Array.isArray(svg) ? svg.join('') : String(svg ?? ''));
  };
  const divider = ({ color = T['paper-dark'] } = {}) => el('line', { ...(across ? { x1: at, y1: 0, x2: at, y2: FRAME_H } : { x1: 0, y1: at, x2: FRAME_W, y2: at }), stroke: color, 'stroke-width': gap, 'data-pane': 'divider' });
  const fit = (name, box, { grow = false } = {}) => {
    const p = P(name);
    const b = asBox(box);
    const k = b.w > 0 && b.h > 0 ? Math.min(p.w / b.w, p.h / b.h) : 1;
    const scale = grow ? k : Math.min(1, k);
    const dx = p.cx - (b.x + b.w / 2) * scale;
    const dy = p.cy - (b.y + b.h / 2) * scale;
    return { scale, dx, dy, transform: `translate(${dx.toFixed(1)} ${dy.toFixed(1)}) scale(${scale.toFixed(4)})` };
  };
  return {
    at,
    axis,
    ...panes,
    clip,
    divider,
    frame: (parts = {}) => clip(n0, parts[n0] ?? '') + clip(n1, parts[n1] ?? '') + divider(),
    camera: (name, cam) => (across
      ? { ...cam, cx: (cam?.cx ?? FRAME_W / 2) + (P(name).cx - (SAFE.x0 + SAFE.x1) / 2) }
      : { ...cam, cy: (cam?.cy ?? FRAME_H / 2) + (P(name).cy - (SAFE.y0 + SAFE.y1) / 2) }),
    fit,
    place: (name, box, o = {}) => inSafe(box, { ...o, safe: P(name).safe }),
    placeText: (name, size, o = {}) => placeText(size, { ...o, safe: P(name).safe }),
    row: (name, items, o = {}) => row(items, { x: P(name).safe.x0, y: P(name).cy, width: P(name).w, align: 'center', ...o }),
    column: (name, items, o = {}) => column(items, { x: P(name).safe.x0, y: P(name).safe.y0, ...o }),
  };
}

/**
 * Two pictures side by side, each clipped to its own pane. A left/right split()
 * whose `left` and `right` are each that side's picture, an SVG string or a function
 * of (pane, split) that draws it through the pane (split.camera(name, cam) for a lens camera,
 * split.fit / place / placeText for flat content). Each side is its own pane, clipped to it, so
 * nothing is laid over another picture. `o` as split() (at, gap, pad). Returns the SVG.
 */
export function beside({ left, right } = {}, o = {}) {
  const S = split({ ...o, axis: 'x' });
  const side = (name, v) => {
    const body = typeof v === 'function' ? v(S[name], S) : v;
    return Array.isArray(body) ? body.join('') : String(body ?? '');
  };
  return S.frame({ left: side('left', left), right: side('right', right) });
}

/**
 * The safe area { x0, y0, x1, y1 } of the pane thing `who` is drawn in, or null. It is the nearest
 * clipped group around it that cuts the frame into a pane (split()'s data-pane-safe, else a clip
 * rect spanning the frame's width or height). A pane drawn by hand counts too: its
 * clip rect is inset by PANE_PAD and kept inside the safe area.
 */
export function paneSafeOf(svg, who) {
  const s = String(svg);
  const at = s.indexOf(`data-frame-who="${who}"`);
  if (at < 0 || !s.includes('clip-path')) return null;
  // the clipped groups that open before `who` and close after it; the innermost wins
  let best = null;
  for (const m of s.matchAll(/<g\b[^>]*\bclip-path="url\(#([^)"]+)\)"[^>]*>/g)) {
    if (m.index > at) break;
    let depth = 0;
    let end = -1;
    const tags = /<g\b|<\/g>/g;
    tags.lastIndex = m.index;
    for (let t = tags.exec(s); t; t = tags.exec(s)) {
      depth += t[0] === '</g>' ? -1 : 1;
      if (depth === 0) {
        end = t.index;
        break;
      }
    }
    if (end < at) continue;
    const given = /data-pane-safe="([^"]+)"/.exec(m[0]);
    if (given) {
      const [x0, y0, x1, y1] = given[1].split(' ').map(Number);
      best = { x0, y0, x1, y1 };
      continue;
    }
    const cp = new RegExp(`<clipPath[^>]*\\bid="${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>\\s*<rect\\b([^>]*)/?>\\s*(?:</rect>)?\\s*</clipPath>`).exec(s);
    if (!cp) continue;
    const num = (k) => Number(new RegExp(`\\b${k}="(-?[\\d.]+)"`).exec(cp[1])?.[1] ?? NaN);
    const [x, y, w, h] = [num('x') || 0, num('y') || 0, num('width'), num('height')];
    if (!(w > 0 && h > 0)) continue;
    const wide = w >= FRAME_W * 0.9 && h < FRAME_H * 0.9;
    const tall = h >= FRAME_H * 0.9 && w < FRAME_W * 0.9;
    if (!wide && !tall) continue;
    best = { x0: Math.max(SAFE.x0, x + PANE_PAD), y0: Math.max(SAFE.y0, y + PANE_PAD), x1: Math.min(SAFE.x1, x + w - PANE_PAD), y1: Math.min(SAFE.y1, y + h - PANE_PAD) };
  }
  return best && best.x1 > best.x0 && best.y1 > best.y0 ? best : null;
}
