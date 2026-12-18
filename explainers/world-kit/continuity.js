// The Explainers world kit, cast continuity (hx-6): a shot is a camera, never an edit of the scene
// (EX3-90), so a critter (or an object) that is in a place stays there in every later shot of it, seen whole,
// glimpsed behind the set, or hidden by it, until a shot lists it in `away` (it left on screen).
// shots.js shotFrame sets the critters a drawn shot keeps; castItems and lens.js render() read it;
// try.mjs holds a shot list to the same rule. Plumbing only: builders follow frame.md, not this file.

const isCamShot = (s) => !!(s && s.camera && Array.isArray(s.cast));
const placeKey = (s) => s?.place ?? null;

/**
 * The critters still in shot `k`'s place: every id an earlier camera shot of the same place cast,
 * less any `away` since (critters that left the place on screen).
 * @param {any[]} shots @param {number} k @returns {Set<string>}
 */
export function placeCast(shots, k) {
  const out = new Set();
  const shot = shots?.[k];
  if (!isCamShot(shot)) return out;
  for (let j = 0; j < k; j++) {
    if (!isCamShot(shots[j]) || placeKey(shots[j]) !== placeKey(shot)) continue;
    for (const id of shots[j].cast) out.add(id);
    for (const id of [].concat(shots[j].away ?? [])) out.delete(id);
  }
  for (const id of [].concat(shot.away ?? [])) out.delete(id);
  return out;
}

/** The critters the shot being drawn keeps although its cast leaves them out. */
let KEEP = null;
/** Set them (an iterable of ids, or null); returns the previous set. */
export function setPlaceKeep(ids) {
  const prev = KEEP;
  KEEP = ids ? new Set(ids) : null;
  return prev;
}
/** True when `it` (a critter or an object: any item with an id) is still in the drawn shot's place:
 *  an earlier shot of the place cast it and no shot since lists it in `away` (2026-11-17: objects too,
 *  so a thing seen in shot 1 is not dropped by a later shot's shorter cast). */
export const staysInPlace = (it) => !!(KEEP && it && typeof it === 'object' && KEEP.has(it.id));

/**
 * Cast continuity in one frame's shot list: a critter (an id in `critters`) a camera shot of a
 * place casts, left out of a later camera shot of the same place that does not list it in `away`.
 * @param {any[]} shots @param {Iterable<string>} critters @returns {string[]}
 */
export function castContinuityProblems(shots, critters) {
  if (!Array.isArray(shots)) return [];
  const who = new Set(critters);
  const out = [];
  shots.forEach((s, k) => {
    if (!isCamShot(s)) return;
    for (const id of placeCast(shots, k)) {
      if (!who.has(id) || s.cast.includes(id)) continue;
      const place = placeKey(s) ? `"${placeKey(s)}"` : 'the place';
      out.push(`shot ${k + 1} (${s.kind}) leaves "${id}" out of its cast, but ${id} is in ${place} from an earlier shot: a shot is a camera, so keep ${id} in the cast where it stands (the camera shows it whole, a glimpse of its body behind the set or at the frame's edge, or the set hides it), or list it in the shot's \`away\` once it has left ${place} on screen`);
    }
  });
  return out;
}

// ── First-try plumbing (2026-11-17, scene-fit.js and setlock.js): no builder calls these ─────────

/** Fitted cameras: the frame's shot list → Map(shot index → camera). shotFrame draws a camera shot
 *  with its fitted camera when one is set (scene-fit.js prepareScene fits them). */
const CAMERAS = new WeakMap();
/** Set (camera) or clear (null) the fitted camera of shot `i` of the list `shots`. */
export function setShotCamera(shots, i, camera) {
  if (!shots || typeof shots !== 'object') return;
  const m = CAMERAS.get(shots) ?? new Map();
  if (camera) m.set(i, camera);
  else m.delete(i);
  CAMERAS.set(shots, m);
}
/** A camera tried while fitting: { shots, i, camera } or null. It wins over a fitted camera. */
let PROBE = null;
/** Set the camera being tried (or null); returns the previous one. */
export function setProbeCamera(p) {
  const prev = PROBE;
  PROBE = p;
  return prev;
}
/** True while scene-fit.js is trying a camera (shots.js then draws each shot plainly). */
export const probing = () => !!PROBE;
/** The camera shot `i` of `shots` is drawn with instead of its own, or null. */
export function shotCameraOverride(shots, i) {
  if (PROBE && PROBE.shots === shots && PROBE.i === i) return PROBE.camera;
  return CAMERAS.get(shots)?.get(i) ?? null;
}

/** The place's dressing drawer (setlock.js registers it when it loads): render() calls it. */
let DRESSER = null;
/** Register the dressing drawer: (P, R, place, items, undress) => items. */
export function setDresser(fn) {
  DRESSER = typeof fn === 'function' ? fn : null;
}
/** The registered dressing drawer, or null. */
export const dresser = () => DRESSER;

// ── Shots of one camera, read off the drawing (2026-11-29, VISUAL-AUDIT class 2) ────────────────
// shots.js shotFrame uses these when two consecutive shots keep the same camera (the cut does not
// read as a cut, so the things both shots draw must stay put or glide, never pop), and at a real cut
// (nothing chopped mid-flight, no blank frames). Plumbing only: builders follow frame.md.

/** One SVG tag: [whole, slash, name, attrs, selfClose]. Attribute values never hold '>'. */
const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
const attrOf = (attrs, k) => attrs.match(new RegExp(`\\s${k}="([^"]*)"`))?.[1];

/** The end index of the element whose start tag ends at `from` (its `</name>` after nesting). */
function closeOf(svg, name, from) {
  const re = new RegExp(`<(/?)${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*?(/?)>`, 'g');
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    if (m[2]) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return svg.length;
}

/** The smallest scale a transform attribute applies (the product of its scale() and matrix() factors). */
function scaleOf(tf) {
  let sx = 1;
  let sy = 1;
  for (const f of String(tf).matchAll(/(scale|matrix)\s*\(([^)]*)\)/g)) {
    const a = f[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (f[1] === 'scale') {
      sx *= Math.abs(a[0] ?? 1);
      sy *= Math.abs(a.length > 1 ? a[1] : a[0] ?? 1);
    } else if (a.length === 6) {
      sx *= Math.hypot(a[0], a[1]);
      sy *= Math.hypot(a[2], a[3]);
    }
  }
  return Math.min(sx, sy);
}

/** Below this a group is a speck: hidden means not drawn. */
export const SPECK_SCALE = 0.04;
const SPECK_HINT = /scale\(\s*-?(?:0*\.0[0-3]|0*\.00|0[\s,)]|\d*\.?\d+e-)/;

/** `svg` without its specks: a group scaled under SPECK_SCALE (or drawn at opacity ≤ 0.004) is not
 *  drawn at all, so a thing that is hidden never shows as a dot. The scale is the group's size on
 *  screen: its own transform times every enclosing group's (2026-12-17: a photo drawn at 0.035 inside
 *  a phone scaled 33× is full size, never a speck). */
export function dropSpecks(svg) {
  const s = String(svg ?? '');
  if (!SPECK_HINT.test(s) && !/opacity="0(?:\.00[0-4]\d*)?"/.test(s)) return s;
  let out = '';
  let last = 0;
  // every <g> open and close, with the scale each open group carries (1 without a transform)
  const re = /<(\/?)g\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const stack = [];
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[3]) continue;
    if (m[1]) {
      stack.pop();
      continue;
    }
    const tf = attrOf(m[2], 'transform');
    const op = attrOf(m[2], 'opacity');
    const own = tf ? scaleOf(tf) : 1;
    const onScreen = stack.reduce((k, x) => k * x, own);
    const hidden = (tf && onScreen < SPECK_SCALE) || (op !== undefined && Number(op) <= 0.004);
    if (!hidden) {
      stack.push(own);
      continue;
    }
    const end = closeOf(s, 'g', m.index + m[0].length);
    out += s.slice(last, m.index);
    last = end;
    re.lastIndex = end;
  }
  return out + s.slice(last);
}

/** The identity attributes a drawn thing carries, outermost first in each group: an id that is the
 *  same thing in two shots, with the attribute that boxes it. */
const IDENTITY = [
  ['data-carry', 'data-carry-box', 'box'],
  ['data-frame-who', 'data-frame-box', 'box'],
  ['data-key', 'data-pins', 'pins'],
  ['data-label-box', 'data-label-box', 'box', 'data-label'],
  ['data-who', null, null],
];

/** Where an identity stands: { x, y (its foot), h (its height) } from its box or pins, or null. */
function anchorOf(kind, raw) {
  if (!raw) return null;
  if (kind === 'box') {
    const b = raw.split(/\s+/).map(Number);
    if (b.length !== 4 || !b.every(Number.isFinite) || !(b[3] > b[1])) return null;
    return { x: (b[0] + b[2]) / 2, y: b[3], h: b[3] - b[1] };
  }
  const pins = Object.fromEntries(raw.split(';').filter(Boolean).map((p) => {
    const [n, xy] = p.split(':');
    return [n, (xy ?? '').split(',').map(Number)];
  }));
  const base = pins.base;
  const top = pins.top;
  if (!base || !top || !base.every(Number.isFinite) || !top.every(Number.isFinite)) return null;
  return { x: base[0], y: base[1], h: Math.max(1, base[1] - top[1]) };
}

/**
 * The things in a drawing that keep an identity across shots: Map(id → { svg, start, end, anchor,
 * shown }) for each outermost tagged group (a carried element, a label, a lens entity or critter,
 * an object, a critter). `shown` is false while the group itself is popping in (opacity < 1 or
 * scaled on its own tag).
 */
export function identitiesOf(svg) {
  const s = String(svg ?? '');
  const out = new Map();
  if (!/data-(carry|label-box|frame-who|key|who)="/.test(s)) return out;
  const re = /<g\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[2]) continue;
    const hit = IDENTITY.find(([k]) => attrOf(m[1], k) !== undefined);
    if (!hit) continue;
    const id = `${hit[3] ?? hit[0]}:${attrOf(m[1], hit[3] ?? hit[0])}`;
    const end = closeOf(s, 'g', m.index + m[0].length);
    if (!out.has(id)) {
      const op = attrOf(m[1], 'opacity');
      const tf = attrOf(m[1], 'transform');
      out.set(id, { svg: s.slice(m.index, end), start: m.index, end, anchor: hit[1] ? anchorOf(hit[2], attrOf(m[1], hit[1])) : null, shown: !(op !== undefined && Number(op) < 0.999) && !(tf && /scale/.test(tf)) });
    }
    re.lastIndex = end;
  }
  return out;
}

/** `svg` with the groups of `ids` (from identitiesOf) replaced by `swap(id, group)` ('' removes). */
export function swapIdentities(svg, found, swap) {
  const s = String(svg ?? '');
  const list = [...found.entries()].sort((a, b) => a[1].start - b[1].start);
  let out = '';
  let last = 0;
  for (const [id, it] of list) {
    if (it.start < last) continue;
    out += s.slice(last, it.start) + (swap(id, it) ?? it.svg);
    last = it.end;
  }
  return out + s.slice(last);
}

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image', 'use']);
const UNDRAWN = new Set(['defs', 'clipPath', 'mask', 'filter', 'pattern', 'linearGradient', 'radialGradient', 'symbol', 'marker']);

/** How much a drawing shows: the number of shapes drawn at an opacity of at least 0.05 and a scale
 *  of at least SPECK_SCALE (nothing in defs, clips, masks or filters). 0 is a blank picture. */
export function visibleWeight(svg) {
  const s = String(svg ?? '');
  const stack = [];
  let n = 0;
  let hide = 0;
  for (const m of s.matchAll(TAG)) {
    const [, close, name, attrs, self] = m;
    if (close) {
      const top = stack.pop();
      if (top) hide = top.hide;
      continue;
    }
    const op = attrOf(attrs, 'opacity');
    const tf = attrOf(attrs, 'transform');
    const gone = hide || UNDRAWN.has(name) || /\sdata-ui="ground"/.test(attrs) || (op !== undefined && Number(op) < 0.05) || (tf && scaleOf(tf) < SPECK_SCALE) || /display="none"|visibility="hidden"/.test(attrs) ? 1 : 0;
    if (SHAPES.has(name) && !gone) n++;
    if (!self) {
      stack.push({ hide });
      hide = gone;
    }
  }
  return n;
}

// ── Things in flight (a real cut never chops one mid-arc) ──────────────────────────────────────
/** While shotFrame draws a shot, the kit's travelling things (an arc, a courier, a travel, a packet,
 *  a hop or a slide) note here that they are between their start and their landing. */
let FLIGHT = null;
/** Note that something is in flight now (a no-op outside a recording). */
export function noteFlight() {
  if (FLIGHT) FLIGHT.n++;
}
/** Run fn() and return [its result, how many flights it noted]. */
export function withFlights(fn) {
  const prev = FLIGHT;
  FLIGHT = { n: 0 };
  try {
    const r = fn();
    return [r, FLIGHT.n];
  } finally {
    FLIGHT = prev;
  }
}

// ── The camera punch on impacts (2026-12-17) ────────────────────────────────────────────
/** A shot's camera punches in by `amount` on an impact the shot draws: full on the first rendered
 *  frame at or after the hit (up over one frame), settled over `settle` s with no overshoot; at most
 *  one per `gap` s, and none in the first `afterCut` s of a shot. */
export const PUNCH = { amount: 0.03, settle: 0.2, gap: 0.6, afterCut: 2 / 30, fps: 30 };
let LANDS = null;
/** Objects note the moments things land while a shot draws them (objects.js play, lensObject). */
export function noteLand(...ts) {
  if (LANDS) for (const t of ts) if (Number.isFinite(t)) LANDS.push(t);
}
/** A frame's sound hits (sound.mjs HIT_KINDS, written to assets/sfx/hits.js at their final,
 *  frame-snapped times), set by the composition before each draw (mount.mjs): the camera punches on them. */
let EVENT_HITS = [];
export function setEventHits(ts) { EVENT_HITS = Array.isArray(ts) ? ts.filter((t) => Number.isFinite(t)) : []; }
export const eventHits = () => EVENT_HITS;
/** Run fn() and return [its result, the land times noted while it ran]. */
export function collectLands(fn) {
  const prev = LANDS;
  LANDS = [];
  try {
    const r = fn();
    return [r, LANDS];
  } finally {
    LANDS = prev;
  }
}
/** The land times a shot [cutAt, endAt) punches on: none in its first PUNCH.afterCut s, at most one
 *  per PUNCH.gap s (the earliest wins). */
export function punchTimes(lands, cutAt = 0, endAt = Infinity) {
  const sorted = [...new Set(lands.map((t) => Math.round(t * 1000) / 1000))].sort((a, b) => a - b);
  const out = [];
  for (const t of sorted) {
    if (t < cutAt + PUNCH.afterCut - 1e-6 || t >= endAt) continue;
    if (out.length && t - out[out.length - 1] < PUNCH.gap - 1e-6) continue;
    out.push(t);
  }
  return out;
}
/** The camera's punch zoom factor at frame time t for the punch times (1 = none). */
export function punchAt(t, times) {
  const { fps, settle, amount } = PUNCH;
  let k = 0;
  for (const h of times) {
    const peak = Math.ceil(h * fps - 1e-6) / fps;
    const tau = t - peak;
    if (tau <= -1 / fps || tau >= settle) continue;
    k = Math.max(k, tau < 0 ? 1 + tau * fps : 0.5 * (1 + Math.cos((Math.PI * tau) / settle)));
  }
  return 1 + amount * k;
}

/** A drawing as a ghost of itself (the outgoing shot fading during a same-camera change): its
 *  identity and check markers renamed, so no check reads its things as drawn twice. The tag
 *  contract's markers (BUILD-CONTRACT 2026-12-01: data-prop, data-owner, data-target, data-overlay,
 *  data-subject, data-held-by, data-rests-on, data-words, data-shot, data-picture) go with them. */
export const asGhost = (svg) => String(svg ?? '').replace(/\sdata-(who|look|frame-who|frame-kind|frame-box|object|key|label|label-box|carry|carry-box|concept|k|shell|filled|courier|prop|owner|owner-max|target|overlay|subject|held-by|rests-on|words|shot|picture)=/g, ' data-ghost-$1=');

// ── Glitches at a cut (2026-12-02) ─────────────────────────────────────────────────────────────
// Three things a viewer reads as the picture glitching, checked on the frame's own drawing:
// the picture flips back to a shot it already left; a thing changes its look at the instant of a
// cut (the same identity drawn with other shapes, colours or words in the incoming shot); and, after
// a change of picture, a thing from the outgoing picture is flown, shrunk or faded by hand inside the
// incoming one (a hand-made transition). A change of picture is a hard cut (shots.js); a camera move
// inside one picture is the only bridge.

/** [a b c d e f] for one transform attribute (translate, scale, matrix; rotate and skew read as none). */
function matrixOf(tf) {
  let m = [1, 0, 0, 1, 0, 0];
  const mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
  for (const f of String(tf ?? '').matchAll(/(translate|scale|matrix)\s*\(([^)]*)\)/g)) {
    const a = f[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (f[1] === 'translate') m = mul(m, [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]);
    else if (f[1] === 'scale') m = mul(m, [a[0] ?? 1, 0, 0, a.length > 1 ? a[1] : a[0] ?? 1, 0, 0]);
    else if (a.length === 6) m = mul(m, a);
  }
  return m;
}
const mulM = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];

/** A thing's look, whatever its place and size: its drawn shapes (tag and paint) and words, counted. */
export function lookOf(svg) {
  const s = String(svg ?? '');
  const n = new Map();
  const add = (k) => n.set(k, (n.get(k) ?? 0) + 1);
  let hide = 0;
  const stack = [];
  for (const m of s.matchAll(TAG)) {
    const [, close, name, attrs, self] = m;
    if (close) {
      hide = stack.pop() ?? 0;
      continue;
    }
    const gone = hide || UNDRAWN.has(name) || Number(attrOf(attrs, 'opacity') ?? 1) < 0.05 ? 1 : 0;
    if (!gone && SHAPES.has(name)) {
      const paint = (attrOf(attrs, 'fill') ?? '').replace(/url\(#[^)]*\)/, 'url');
      add(`${name}:${paint}`);
      if (name === 'text') {
        const words = s.slice(m.index + m[0].length, closeOf(s, 'text', m.index + m[0].length)).replace(/<[^>]*>/g, '').trim();
        if (words) add(`"${words}"`);
      }
    }
    if (!self) {
      stack.push(hide);
      hide = gone;
    }
  }
  return n;
}

/** The identities of a drawing where they land on the page: Map(id → { look, x, y, h, op }), the
 *  anchor carried through every enclosing group's transform and opacity. */
function placedIdentities(svg) {
  const s = String(svg ?? '');
  const found = identitiesOf(s);
  const out = new Map();
  if (!found.size) return out;
  const starts = new Map([...found.entries()].map(([id, it]) => [it.start, id]));
  const stack = [];
  let m = [1, 0, 0, 1, 0, 0];
  let op = 1;
  for (const t of s.matchAll(TAG)) {
    const [, close, name, attrs, self] = t;
    const id = !close && name === 'g' ? starts.get(t.index) : undefined;
    if (id !== undefined) {
      const it = found.get(id);
      const a = it.anchor;
      const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      const own = attrOf(attrs, 'opacity');
      out.set(id, { look: lookOf(it.svg), x: a ? m[0] * a.x + m[2] * a.y + m[4] : null, y: a ? m[1] * a.x + m[3] * a.y + m[5] : null, h: a ? a.h * k : null, op: op * (own !== undefined ? Number(own) : 1) });
    }
    if (close) {
      [m, op] = stack.pop() ?? [m, op];
      continue;
    }
    if (self) continue;
    stack.push([m, op]);
    const tf = attrOf(attrs, 'transform');
    if (tf) m = mulM(m, matrixOf(tf));
    const o = attrOf(attrs, 'opacity');
    if (o !== undefined) op *= Number(o);
  }
  return out;
}

/** The kit draws more detail on a bigger thing (words for placeholder bars, rims): across a cut, the
 *  side drawn at least LOD_RATIO times bigger may gain detail, never lose it. At about one size, a
 *  few shapes (LOD_SLACK of them) may differ and every word must match. */
const LOD_RATIO = 1.25;
const LOD_SLACK = 0.1;
const wordsOf = (n) => [...n.keys()].filter((k) => k.startsWith('"'));

/** What differs between two looks, in words ('' when they match). `grow`: how many times bigger the
 *  thing is drawn on b's side. */
export function lookChange(a, b, grow = 1) {
  if (!(grow < LOD_RATIO && grow > 1 / LOD_RATIO)) {
    const [small, big] = grow >= LOD_RATIO ? [a, b] : [b, a];
    const lost = wordsOf(small).filter((w) => !big.has(w));
    return lost.length ? `the bigger shot drops the words ${lost.slice(0, 3).join(', ')}` : '';
  }
  const gone = wordsOf(a).filter((w) => !b.has(w));
  const added = wordsOf(b).filter((w) => !a.has(w));
  const shapes = (n) => [...n].filter(([k]) => !k.startsWith('"')).reduce((s, [, v]) => s + v, 0);
  const keys = new Set([...a.keys(), ...b.keys()].filter((k) => !k.startsWith('"')));
  let moved = 0;
  for (const k of keys) moved += Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0));
  const out = [];
  if (gone.length) out.push(`loses the words ${gone.slice(0, 3).join(', ')}`);
  if (added.length) out.push(`gains the words ${added.slice(0, 3).join(', ')}`);
  if (moved > Math.max(1, LOD_SLACK * Math.max(shapes(a), shapes(b)))) out.push(`${moved} of its ${Math.max(shapes(a), shapes(b))} shapes change (${shapes(a)} → ${shapes(b)})`);
  return out.join('; ');
}

/** The words a drawing shows where they land on the page: [{ w, x, y, op }] for each <text>, through
 *  every enclosing group's transform and opacity. Words name a thing even when no identity does. */
function placedWords(svg) {
  const s = String(svg ?? '');
  const out = [];
  const stack = [];
  let m = [1, 0, 0, 1, 0, 0];
  let op = 1;
  let hide = 0;
  for (const t of s.matchAll(TAG)) {
    const [, close, name, attrs, self] = t;
    if (close) {
      [m, op, hide] = stack.pop() ?? [m, op, hide];
      continue;
    }
    const own = attrOf(attrs, 'opacity');
    const tf = attrOf(attrs, 'transform');
    const mm = tf ? mulM(m, matrixOf(tf)) : m;
    const oo = op * (own !== undefined ? Number(own) : 1);
    const gone = hide || UNDRAWN.has(name) ? 1 : 0;
    if (name === 'text' && !gone) {
      const w = s.slice(t.index + t[0].length, closeOf(s, 'text', t.index + t[0].length)).replace(/<[^>]*>/g, '').trim();
      const x = Number(attrOf(attrs, 'x') ?? 0);
      const y = Number(attrOf(attrs, 'y') ?? 0);
      if (w && Number.isFinite(x) && Number.isFinite(y)) out.push({ w, x: mm[0] * x + mm[2] * y + mm[4], y: mm[1] * x + mm[3] * y + mm[5], op: oo });
    }
    if (!self) {
      stack.push([m, op, hide]);
      [m, op, hide] = [mm, oo, gone];
    }
  }
  return out;
}

/** How far a cut-side check looks after the cut (s): a hand-made transition runs inside it. */
const HAND_BRIDGE = 0.5;

/**
 * The glitches at a frame's cuts. `cuts`: [{ i, at, picture: boolean }] (snapped shot i starts at
 * `at`; picture: the two shots draw different pictures). `drawShot(k, t)`: the frame drawn as shot k
 * alone at frame time t. `drawAt(t)`: the frame as it plays. `shotOf(svg)`: the shot number a
 * drawing shows. Problem strings.
 */
export function cutGlitchProblems({ cuts, drawShot, drawAt, shotOf, end }) {
  const out = [];
  const f = (v) => v.toFixed(2);
  for (const c of cuts) {
    // 1. the picture never goes back to a shot it left
    let seen = -1;
    for (let k = -12; k <= 18; k++) {
      const t = c.at + k / 30;
      if (t < 0 || t >= end) continue;
      const n = shotOf(drawAt(t));
      if (n == null) continue;
      if (n < seen) {
        out.push(`at ${f(t)}s the picture flips back to shot ${n} after shot ${seen} was on screen (a flash): a cut lands once`);
        break;
      }
      seen = Math.max(seen, n);
    }
    // 2. one thing, one look, at the instant of the cut
    const t0 = c.at + 1 / 120;
    const A = placedIdentities(drawShot(c.i - 1, t0));
    const B0 = placedIdentities(drawShot(c.i, t0));
    for (const [id, b] of B0) {
      const a = A.get(id);
      if (!a || id.startsWith('data-carry:') || a.op < 0.5 || b.op < 0.5) continue;
      const change = lookChange(a.look, b.look, a.h && b.h ? b.h / a.h : 1);
      if (change) out.push(`shots ${c.i} and ${c.i + 1} at ${f(c.at)}s: ${id.replace(/^data-[a-z-]+:/, '')} changes its look across the cut (${change}). A cut changes the camera, never the thing: draw it with the same art in both shots`);
    }
    // 3. after a change of picture, nothing from the outgoing picture is moved by hand
    if (!c.picture) continue;
    const t1 = Math.min(c.at + HAND_BRIDGE, (c.next ?? end) - 1 / 30);
    if (t1 <= t0) continue;
    const B1 = placedIdentities(drawShot(c.i, t1));
    for (const [id, b] of B0) {
      const a = A.get(id);
      if (!a || id.startsWith('data-carry:') || a.op < 0.5 || b.op < 0.5 || b.x == null) continue;
      const later = B1.get(id);
      const scale = Math.max(1, b.h ?? 1);
      const what = !later || later.op < 0.3 ? 'fades out' : later.x != null && Math.hypot(later.x - b.x, later.y - b.y) > Math.max(24, 0.15 * scale) ? 'flies off' : later.h != null && Math.abs(later.h / scale - 1) > 0.15 ? 'shrinks or grows' : '';
      if (what) out.push(`shot ${c.i + 1} at ${f(c.at)}s: ${id.replace(/^data-[a-z-]+:/, '')} from the outgoing picture ${what} in the first ${HAND_BRIDGE}s of the new one (a hand-made transition). A change of picture is a hard cut: draw each picture whole, or keep one picture and move the camera`);
    }
    // the same for words drawn outside any identity: the outgoing picture's words, still up at the
    // same place in the new one, that fade or fly off inside HAND_BRIDGE
    const near = (p, list, d, minOp) => list.some((q) => q.w === p.w && q.op >= minOp && Math.hypot(q.x - p.x, q.y - p.y) <= d);
    const wa = placedWords(drawShot(c.i - 1, t0)).filter((p) => p.op >= 0.5);
    const w0 = placedWords(drawShot(c.i, t0)).filter((p) => p.op >= 0.5 && near(p, wa, 12, 0.5));
    const w1 = placedWords(drawShot(c.i, t1));
    const left = [...new Set(w0.filter((p) => !near(p, w1, 24, 0.3)).map((p) => p.w))];
    if (left.length) out.push(`shot ${c.i + 1} at ${f(c.at)}s: the outgoing picture's words ${left.slice(0, 3).map((w) => `"${w}"`).join(', ')} stay up into the new picture, then fade or fly off in its first ${HAND_BRIDGE}s (a hand-made transition, read as a double exposure). A change of picture is a hard cut: draw each picture whole, or keep one picture and move the camera`);
  }
  return out;
}
