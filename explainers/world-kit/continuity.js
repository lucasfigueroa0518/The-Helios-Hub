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
 *  drawn at all, so a thing that is hidden never shows as a dot. */
export function dropSpecks(svg) {
  const s = String(svg ?? '');
  if (!SPECK_HINT.test(s) && !/opacity="0(?:\.00[0-4]\d*)?"/.test(s)) return s;
  let out = '';
  let last = 0;
  const re = /<g\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[2]) continue;
    const tf = attrOf(m[1], 'transform');
    const op = attrOf(m[1], 'opacity');
    const hidden = (tf && scaleOf(tf) < SPECK_SCALE) || (op !== undefined && Number(op) <= 0.004);
    if (!hidden) continue;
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

/** A drawing as a ghost of itself (the outgoing shot fading during a same-camera change): its
 *  identity and check markers renamed, so no check reads its things as drawn twice. */
export const asGhost = (svg) => String(svg ?? '').replace(/\sdata-(who|look|frame-who|frame-kind|frame-box|object|key|label|label-box|carry|carry-box|concept|k|shell|filled|courier)=/g, ' data-ghost-$1=');
