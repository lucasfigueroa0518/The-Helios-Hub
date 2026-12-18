// The definition hook's energy layer (Explainers 5.0, iteration 5, 2026-12-17). Frame 2's picture is the
// builder's own scene (it carries the meaning); this layer is code's, always on and the same for every
// reel, so it scales: it wraps the picture in a camera that lands and drifts in 3D, drives a transition
// into every camera moment of the score (a snap zoom into a cut in, a landing from closer for a pull
// back, a whip, a slow push), puts light, rings and particles on every moment where it happens on
// screen, dips the colour in the breath, pops it with a flash on the peak, shakes the peak when the
// score says so, and adds depth (soft foreground blurs moving faster than the picture). Around every
// moment it leaves motion trails (the picture a few frames back, fading) and splits the colour on
// the transitions; it bumps the camera on every word the hook's sound ticks on (seen and heard); on
// the peak it adds speed lines, a light sweep and sparkle stars, after a vignette that closes in the
// breath. The score (hook-plan.mjs scoreModule) says when and where; nothing here decides meaning.
// The composition (mount.mjs frameHtml) draws hookCamera(t, SCORE, scene.draw) and tilts the world
// with hookTilt(t, SCORE) when the frame has a score.
import { T } from './draw.js';
import { lightColor } from './light.js';

const W = 1080;
const H = 1920;
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const easeOut = (u) => 1 - Math.pow(1 - clamp01(u), 3);
const easeIn = (u) => Math.pow(clamp01(u), 2.2);
const easeInOut = (u) => { u = clamp01(u); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
const prog = (t, a, b) => (b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a)));
const f2 = (n) => (Math.round(n * 100) / 100).toString();
function rand(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

/** How long the peak's shake lasts (s) and how far it moves at its start (px). */
export const SHAKE_DUR = 0.32;
export const SHAKE_PX = 11;
/** The camera never goes wider than this, so the picture's edges never show (shake, tilt, whip). */
export const BASE_ZOOM = 1.06;
/** The first instant lands from this much closer, over LAND seconds. */
export const LAND_FROM = 0.07;
export const LAND = 0.55;
/** The slow push over the whole frame. */
export const DRIFT = 0.07;
/** The slow sideways drift (px), inside the base zoom's margin. */
export const PAN = 13;
/** A push moment's extra zoom toward its part. */
export const PUSH = 0.09;
/** A camera moment's transition into its framing (s), and the outgoing wind-up before it. */
export const IN = 0.22;
export const OUT = 0.08;
/** The gentle 3D sway of the world (degrees). */
export const SWAY = 2.5;
/** Every moment's punch in, and the word ticks' smaller bump (zoom fraction). */
export const PUNCH = 0.03;
export const BUMP = 0.009;
/** How long a moment's motion trails last (s), and the trail frames (frames back). */
export const TRAIL = 0.32;
export const TRAIL_FRAMES = [2, 4, 6];
/** The colour split's offset (px) on the peak. */
export const SPLIT = 7;

const isCam = (m, k) => m.techniques.includes(k);

/** The shake's offset at time t: a decaying jitter from the peak, steady per frame (no randomness). */
export function shakeAt(t, score) {
  if (!score?.shake || score.peak == null) return [0, 0];
  const u = (t - score.peak) / SHAKE_DUR;
  if (u < 0 || u >= 1) return [0, 0];
  const k = SHAKE_PX * (1 - u) * (1 - u);
  const f = Math.round(t * 30);
  return [k * Math.sin(f * 2.39), k * 0.7 * Math.cos(f * 3.71)];
}

/**
 * The hook camera at t: zoom about (cx, cy), offset (dx, dy), motion blur (bx, by), the world's tilt
 * (rx, ry, degrees) and the colour (sat).
 */
export function rigAt(t, S) {
  const M = S?.moments ?? [];
  let zoom = BASE_ZOOM + DRIFT * easeInOut(t / (S?.dur || 5)) + LAND_FROM * (1 - easeOut(prog(t, 0, LAND)));
  let cx = W / 2, cy = H / 2, dx = 0, bx = 0, by = 0, ry = 0, sat = 1;
  M.forEach((m, i) => {
    const next = M[i + 1]?.t ?? S.dur;
    const u = prog(t, m.t, m.t + IN);
    const wind = prog(t, m.t - OUT, m.t);
    if (isCam(m, 'cut_in') && m.t > 0.05) {
      if (t < m.t && t >= m.t - OUT) { zoom *= 1 + 0.05 * easeIn(wind); by = Math.max(by, 6 * wind); }
      if (t >= m.t && u < 1) { zoom *= 1 + 0.16 * (1 - easeOut(u)); bx = Math.max(bx, 9 * (1 - u)); by = Math.max(by, 9 * (1 - u)); }
    }
    if (isCam(m, 'pull_back') && m.t > 0.05 && t >= m.t && u < 1) {
      zoom *= 1 + 0.12 * (1 - easeOut(u));
      by = Math.max(by, 5 * (1 - u));
    }
    if (isCam(m, 'whip') && m.t > 0.05) {
      const side = i % 2 ? -1 : 1;
      if (t < m.t && t >= m.t - OUT) { dx -= side * 120 * easeIn(wind); bx = Math.max(bx, 30 * wind); ry -= side * 4 * wind; zoom *= 1 + 0.12 * wind; }
      if (t >= m.t && u < 1) { dx += side * 160 * (1 - easeOut(u)); bx = Math.max(bx, 36 * (1 - u)); ry += side * 5 * (1 - u); zoom *= 1 + 0.28 * (1 - easeOut(u)); }
    }
    // every moment lands: a punch in that settles, a small knock for things that arrive or pop
    if (!m.peak && t >= m.t && t < m.t + 0.3) {
      const k = 1 - easeOut((t - m.t) / 0.3);
      zoom *= 1 + PUNCH * k;
      if (m.techniques.some((x) => x === 'arrive' || x === 'pop' || x === 'combine')) { const f = Math.round(t * 30); dx += 3 * k * Math.sin(f * 2.1); }
    }
    if (isCam(m, 'cut_in') && m.t > 0.05 && t >= m.t && u < 1) ry += (i % 2 ? -1 : 1) * 7 * (1 - easeOut(u));
    if (isCam(m, 'push') && t >= m.t) {
      const p = easeInOut(prog(t, m.t, Math.max(m.t + 0.4, next)));
      zoom *= 1 + PUSH * p;
      cx += (m.at.x - cx) * Math.min(1, p * 1.2);
      cy += (m.at.y - cy) * Math.min(1, p * 1.2);
    }
  });
  for (const b of S?.beats ?? []) if (t >= b && t < b + 0.16) zoom *= 1 + BUMP * (1 - easeOut((t - b) / 0.16));
  // the breath: the colour dips; the peak: a punch in and a colour pop that settles
  if (S?.breath && t >= S.breath.from && t < S.breath.to) sat = 1 - 0.25 * prog(t, S.breath.from, S.breath.from + 0.08);
  if (S?.peak != null && t >= S.peak) {
    const u = prog(t, S.peak, S.peak + 0.45);
    zoom *= 1 + 0.05 * (1 - easeOut(u));
    sat = 1 + 0.35 * (1 - easeOut(u));
  }
  const [sx, sy] = shakeAt(t, S);
  const rx = SWAY * 0.6 * Math.sin(t * 0.9 + 1.2);
  ry += SWAY * Math.sin(t * 0.7);
  const pan = PAN * Math.sin(t * 0.55 + 0.4);
  // the colour split: on the peak, and through every cut in, pull back and whip
  let split = 0;
  if (S?.peak != null && t >= S.peak && t < S.peak + 0.24) split = SPLIT * (1 - easeOut((t - S.peak) / 0.24));
  for (const m of M) if (m.t > 0.05 && ['cut_in', 'pull_back', 'whip'].some((k) => isCam(m, k)) && t >= m.t && t < m.t + IN) split = Math.max(split, 4 * (1 - (t - m.t) / IN));
  // the vignette closes in the breath and opens on the peak
  let vig = 0.1;
  if (S?.breath && t >= S.breath.from - 0.15 && t < S.breath.to) vig = 0.1 + 0.22 * prog(t, S.breath.from - 0.15, S.breath.to);
  else if (S?.peak != null && t >= S.peak) vig = 0.1 + 0.22 * (1 - easeOut(prog(t, S.peak, S.peak + 0.25)));
  return { zoom, cx, cy, dx: dx + sx + pan, dy: sy + pan * 0.4, bx, by, rx, ry, sat, split, vig };
}

/** The world's 3D tilt at t, as a CSS transform (the ground stays flat behind it: depth). */
export function hookTilt(t, S) {
  if (!S) return '';
  const c = rigAt(t, S);
  // scaled a touch so the tilted picture's edges never show against the ground
  return `perspective(1800px) rotateX(${f2(c.rx)}deg) rotateY(${f2(c.ry)}deg) scale(1.05)`;
}

/**
 * The hit kinds a moment can take, by what it does. A frame's moments walk their family's list from
 * the frame's own seed and never repeat the hit before them, so no one kind (the ring above all)
 * takes over: most of them are particles.
 */
export const HITS = {
  land: ['popLines', 'confetti', 'dotRing', 'sparkle', 'swirl', 'ring'],
  light: ['glint', 'sparkle'],
  many: ['confetti', 'fountain', 'burst'],
  travel: ['spark', 'swirl'],
};
const familyOf = (m) =>
  m.techniques.some((k) => k === 'light' || k === 'react') ? 'light'
    : m.techniques.some((k) => k === 'split' || k === 'multiply') ? 'many'
      : m.techniques.includes('travel') && !m.techniques.some((k) => k === 'arrive' || k === 'pop' || k === 'combine' || k === 'transform') ? 'travel'
        : 'land';
const seedOf = (S) => Math.round((S?.dur ?? 5) * 997) + (S?.moments?.length ?? 0) * 31;

/** Every moment's hit kind ('peak', or one of HITS), in moment order. */
export function hitKinds(S) {
  const out = [];
  let prev = null;
  const seed = seedOf(S);
  (S?.moments ?? []).forEach((m, i) => {
    if (m.peak) { out.push('peak'); prev = 'peak'; return; }
    const list = HITS[familyOf(m)];
    let k = list[(seed + i * 5) % list.length];
    if (k === prev) k = list[(list.indexOf(k) + 1) % list.length];
    out.push(k);
    prev = k;
  });
  return out;
}

function ring(x, y, r, tau, len, o = {}) {
  if (tau < 0 || tau > len) return '';
  const u = tau / len;
  const rr = r * (0.35 + 1.1 * easeOut(u));
  return `<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(rr)}" fill="none" stroke="${o.color ?? lightColor('warm')}" stroke-width="${f2((o.w ?? 12) * (1 - u) + 1)}" opacity="${f2(0.85 * (1 - u))}"/>`;
}

function glow(x, y, r, tau, len, id, peak = 0.55) {
  if (tau < -0.04 || tau > len) return '';
  const a = tau < 0 ? easeIn((tau + 0.04) / 0.04) : 1 - easeOut(tau / len);
  return `<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(r * 1.3)}" fill="url(#${id}-glow)" opacity="${f2(peak * a)}"/>`;
}

function particles(x, y, r, tau, n, seed, len = 0.8, spread = 1) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const out = [];
  const k = r / 260;
  for (let i = 0; i < n; i++) {
    const ang = rnd() * Math.PI * 2;
    const v = (520 + rnd() * 760) * k * spread;
    const px = x + Math.cos(ang) * v * tau;
    const py = y + Math.sin(ang) * v * tau * 0.85 + 1500 * tau * tau;
    const life = 1 - tau / (len * (0.6 + rnd() * 0.4));
    if (life <= 0) continue;
    const s = 8 + rnd() * 10;
    const c = i % 4 === 0 ? T['orange'] : i % 4 === 1 ? T['green-lit'] ?? lightColor('warm') : i % 4 === 2 ? T['orange-lit'] : lightColor('warm');
    out.push(`<rect x="${f2(px - s / 2)}" y="${f2(py - s / 4)}" width="${f2(s)}" height="${f2(s * 0.55)}" rx="${f2(s * 0.27)}" fill="${c}" opacity="${f2(life)}" transform="rotate(${f2(ang * 57 + tau * 420)} ${f2(px)} ${f2(py)})"/>`);
  }
  return out.join('');
}

function glint(x, y, r, tau, len, id, i) {
  if (tau < 0 || tau > len) return '';
  const u = easeInOut(tau / len);
  const bx = x - r * 1.4 + u * r * 2.8;
  return `<g clip-path="url(#${id}-spot${i})"><rect x="${f2(bx - 46)}" y="${f2(y - r * 1.6)}" width="92" height="${f2(r * 3.2)}" fill="${lightColor('hot')}" opacity="${f2(0.5 * Math.sin(Math.PI * u))}" transform="rotate(18 ${f2(bx)} ${f2(y)})"/></g>`;
}

/** A four-point sparkle star. */
function star(x, y, s, rot, o, fill) {
  const p = [[0, -s], [s * 0.22, -s * 0.22], [s, 0], [s * 0.22, s * 0.22], [0, s], [-s * 0.22, s * 0.22], [-s, 0], [-s * 0.22, -s * 0.22]];
  return `<polygon points="${p.map(([a, b]) => `${f2(x + a)},${f2(y + b)}`).join(' ')}" fill="${fill}" opacity="${f2(o)}" transform="rotate(${f2(rot)} ${f2(x)} ${f2(y)})"/>`;
}

function stars(x, y, r, tau, len, seed, n = 4) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = r * (0.7 + rnd() * 0.6);
    const delay = rnd() * 0.12;
    const u = clamp01((tau - delay) / (len - delay));
    if (u <= 0 || u >= 1) continue;
    const sz = (16 + rnd() * 22) * Math.sin(Math.PI * u);
    out.push(star(x + Math.cos(a) * d, y + Math.sin(a) * d, sz, u * 90, 0.95, i % 2 ? lightColor('hot') : lightColor('warm')));
  }
  return out.join('');
}

/** The peak's speed lines: streaks flying out of the spot. */
function speedLines(x, y, r, tau, len = 0.3, seed = 5) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const u = easeOut(tau / len);
  const out = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.2;
    const r0 = r * (0.9 + u * 1.6);
    const r1 = r0 + 90 + rnd() * 140 * (1 - u);
    out.push(`<line x1="${f2(x + Math.cos(a) * r0)}" y1="${f2(y + Math.sin(a) * r0)}" x2="${f2(x + Math.cos(a) * r1)}" y2="${f2(y + Math.sin(a) * r1)}" stroke="${i % 3 ? lightColor('warm') : T['orange-lit']}" stroke-width="${f2(7 * (1 - u) + 1)}" stroke-linecap="round" opacity="${f2(0.9 * (1 - u))}"/>`);
  }
  return out.join('');
}

/** A comic pop: short thick strokes snapping out of the spot. */
function popLines(x, y, r, tau, len = 0.3, seed = 3) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const u = easeOut(tau / len);
  const out = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rnd() * 0.3;
    const r0 = r * (0.55 + 0.5 * u);
    const r1 = r0 + r * 0.32 * (1 - u) + 14;
    out.push(`<line x1="${f2(x + Math.cos(a) * r0)}" y1="${f2(y + Math.sin(a) * r0)}" x2="${f2(x + Math.cos(a) * r1)}" y2="${f2(y + Math.sin(a) * r1)}" stroke="${i % 2 ? T['orange-lit'] : lightColor('warm')}" stroke-width="${f2(12 * (1 - u) + 2)}" stroke-linecap="round" opacity="${f2(1 - u * u)}"/>`);
  }
  return out.join('');
}

/** A ring made of dots, flying apart as it grows. */
function dotRing(x, y, r, tau, len = 0.45, seed = 9) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const u = tau / len;
  const rr = r * (0.4 + 1.0 * easeOut(u));
  const out = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rnd() * 0.15;
    const d = rr * (0.92 + rnd() * 0.16);
    out.push(`<circle cx="${f2(x + Math.cos(a) * d)}" cy="${f2(y + Math.sin(a) * d)}" r="${f2(7 * (1 - u) + 1.5)}" fill="${i % 3 ? lightColor('warm') : T['orange-lit']}" opacity="${f2(0.95 * (1 - u))}"/>`);
  }
  return out.join('');
}

/** Particles shot upward that arc and fall. */
function fountain(x, y, r, tau, len = 0.8, seed = 17) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const k = r / 260;
  const out = [];
  for (let i = 0; i < 20; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 1.6;
    const v = (700 + rnd() * 700) * k;
    const px = x + Math.cos(a) * v * tau;
    const py = y + Math.sin(a) * v * tau + 2200 * k * tau * tau;
    const life = 1 - tau / (len * (0.65 + rnd() * 0.35));
    if (life <= 0) continue;
    const s = 7 + rnd() * 8;
    out.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="${f2(s / 2)}" fill="${i % 3 === 0 ? T['orange'] : i % 3 === 1 ? T['orange-lit'] : lightColor('warm')}" opacity="${f2(life)}"/>`);
  }
  return out.join('');
}

/** Bright dots swirling out of the spot on a spiral. */
function swirl(x, y, r, tau, len = 0.6, seed = 23) {
  if (tau < 0 || tau > len) return '';
  const rnd = rand(seed);
  const u = tau / len;
  const out = [];
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a = a0 + easeOut(u) * 2.4;
    const d = r * (0.3 + 1.1 * easeOut(u)) * (0.85 + rnd() * 0.3);
    const o = Math.sin(Math.PI * Math.min(1, u * 1.2));
    out.push(`<circle cx="${f2(x + Math.cos(a) * d)}" cy="${f2(y + Math.sin(a) * d)}" r="${f2(4 + 5 * (1 - u))}" fill="${i % 2 ? lightColor('hot') : lightColor('warm')}" opacity="${f2(0.95 * o)}"/>`);
  }
  return out.join('');
}

/** How strong the motion trails are at t (0: none): right after every moment, most on the peak. */
export function trailAt(t, S) {
  let k = 0;
  for (const m of S?.moments ?? []) {
    const len = m.peak ? TRAIL * 1.4 : TRAIL;
    if (t >= m.t && t < m.t + len) k = Math.max(k, (m.peak ? 1 : 0.8) * (1 - (t - m.t) / len));
  }
  return k;
}

/** Words in the picture: SVG text and the kit's drawn-letter groups. */
const TEXT_SEL = ['text', '[data-k="text"]'];
export const TEXT_CSS = [
  `.hk-notext :is(${TEXT_SEL.join(',')}){visibility:hidden}`,
  `.hk-onlytext *{visibility:hidden}`,
  `.hk-onlytext :is(${TEXT_SEL.join(',')}),.hk-onlytext :is(${TEXT_SEL.join(',')}) *{visibility:visible}`,
].join('');

/** A copy of the picture under its own ids (a trail frame must not borrow the live frame's clips). */
const retag = (svg, p) => svg.replace(/(\sid=")([^"]+)"/g, `$1${p}$2"`).replace(/url\(#([^)]+)\)/g, `url(#${p}$1)`).replace(/(href=")#([^"]+)"/g, `$1#${p}$2"`);

/** Every moment's accent at t, in screen space (it moves with the picture inside the camera). */
function accents(t, S, id) {
  const out = [];
  const kinds = hitKinds(S);
  const ringPeak = seedOf(S) % 2 === 0; // half the frames' peaks ring; the rest burst into sparks
  S.moments.forEach((m, i) => {
    const { x, y, r } = m.at;
    const tau = t - m.t;
    const kind = kinds[i];
    if (kind === 'peak') {
      out.push(glow(x, y, r * 1.4, tau, 0.6, id, 0.8), speedLines(x, y, r, tau), particles(x, y, r, tau, 40, 99 + i, 1, 1.4), stars(x, y, r * 1.2, tau, 0.6, 61 + i, 6));
      out.push(ringPeak ? ring(x, y, r * 1.3, tau, 0.5, { w: 18 }) : fountain(x, y, r * 1.2, tau, 0.9, 71 + i), dotRing(x, y, r * 0.9, tau - 0.06, 0.5, 81 + i));
    } else if (kind === 'glint') out.push(glint(x, y, r, tau, 0.4, id, i), stars(x, y, r, tau, 0.45, 41 + i, 4));
    else if (kind === 'sparkle') out.push(glow(x, y, r * 0.8, tau, 0.3, id, 0.4), stars(x, y, r * 1.1, tau, 0.5, 47 + i, 7));
    else if (kind === 'burst') out.push(glow(x, y, r, tau, 0.35, id), particles(x, y, r, tau, 14, 7 + i, 0.7, 1.1));
    else if (kind === 'confetti') out.push(glow(x, y, r * 0.8, tau, 0.3, id, 0.4), particles(x, y, r, tau, 24, 31 + i, 0.8, 1.2), stars(x, y, r, tau, 0.4, 21 + i, 2));
    else if (kind === 'fountain') out.push(glow(x, y, r * 0.8, tau, 0.3, id, 0.4), fountain(x, y, r, tau, 0.8, 53 + i));
    else if (kind === 'spark') out.push(glow(x, y, r * 0.7, tau, 0.3, id, 0.4), particles(x, y, r * 0.7, tau, 8, 13 + i, 0.55, 0.8));
    else if (kind === 'swirl') out.push(glow(x, y, r * 0.7, tau, 0.3, id, 0.4), swirl(x, y, r, tau, 0.6, 59 + i));
    else if (kind === 'popLines') out.push(glow(x, y, r * 0.8, tau, 0.25, id, 0.45), popLines(x, y, r, tau, 0.3, 37 + i), stars(x, y, r, tau, 0.35, 43 + i, 2));
    else if (kind === 'dotRing') out.push(glow(x, y, r, tau, 0.35, id), dotRing(x, y, r, tau, 0.45, 29 + i), particles(x, y, r, tau, 10, 33 + i, 0.6));
    else out.push(glow(x, y, r, tau, 0.35, id), ring(x, y, r, tau, 0.42), particles(x, y, r, tau, 12, 31 + i, 0.7));
  });
  return out.join('');
}

/** Soft out-of-focus shapes in front of the picture, moving faster than it: depth. */
function foreground(c, dark) {
  const spots = [[90, 260, 150], [1000, 520, 120], [60, 1500, 170], [1010, 1760, 140]];
  const fill = dark ? lightColor('warm') : (T['paper-lit'] ?? '#ffffff');
  return spots.map(([x, y, r]) => {
    const k = 1.6;
    const px = (x - c.cx) * (1 + (c.zoom - 1) * k) + c.cx + c.dx * k;
    const py = (y - c.cy) * (1 + (c.zoom - 1) * k) + c.cy + c.dy * k;
    return `<circle cx="${f2(px)}" cy="${f2(py)}" r="${f2(r * c.zoom)}" fill="${fill}" opacity="${dark ? 0.08 : 0.22}" filter="url(#hk-fg)"/>`;
  }).join('');
}

/**
 * The frame's picture (svg markup) inside the hook layer at t. Without a score it is unchanged.
 * `dark`: the frame's ground is dark (the foreground blurs glow instead of veil).
 */
/**
 * `video`: the layer over a finished video whose words are burned in (the remaster of a reel with no
 * project, 2026-12-17): no full-frame flash or sheen and no foreground bokeh (they wash the burned-in
 * captions grey), no blur or colour split on the accents (on a light picture they smear dark).
 */
export function hookCamera(t, S, draw, { dark = false, video = false } = {}) {
  const inner = typeof draw === 'function' ? draw(t) : draw;
  if (!S) return inner;
  if (!S.moments) { // an older score: the peak's shake only
    const [x, y] = shakeAt(t, S);
    return x || y ? `<g transform="translate(${f2(x)} ${f2(y)})">${inner}</g>` : inner;
  }
  const c = rigAt(t, S);
  const id = 'hk';
  const defs = [
    `<radialGradient id="${id}-glow"><stop offset="0" stop-color="${lightColor('warm')}" stop-opacity="1"/><stop offset="1" stop-color="${lightColor('warm')}" stop-opacity="0"/></radialGradient>`,
    `<filter id="${id}-fg" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="28"/></filter>`,
    ...S.moments.map((m, i) => `<clipPath id="${id}-spot${i}"><circle cx="${f2(m.at.x)}" cy="${f2(m.at.y)}" r="${f2(m.at.r * 1.2)}"/></clipPath>`),
  ];
  const fx = [];
  if (!video && (c.bx > 0.5 || c.by > 0.5)) { defs.push(`<filter id="${id}-mb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${f2(c.bx)} ${f2(c.by)}"/></filter>`); fx.push(`url(#${id}-mb)`); }
  if (!video && c.split > 0.4) {
    const k = f2(c.split);
    defs.push(`<filter id="${id}-rgb" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feOffset in="SourceGraphic" dx="${k}" result="r0"/><feColorMatrix in="r0" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r"/><feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g"/><feOffset in="SourceGraphic" dx="-${k}" result="b0"/><feColorMatrix in="b0" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b"/><feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/><feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1"/></filter>`);
    fx.push(`url(#${id}-rgb)`);
  }
  if (Math.abs(c.sat - 1) > 0.01) { defs.push(`<filter id="${id}-sat" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="${f2(c.sat)}"/></filter>`); fx.push(`url(#${id}-sat)`); }
  const acc = accents(t, S, id);
  const cam = `translate(${f2(c.dx)} ${f2(c.dy)}) translate(${f2(c.cx)} ${f2(c.cy)}) scale(${f2(c.zoom)}) translate(${f2(-c.cx)} ${f2(-c.cy)})`;
  // motion trails: the picture a few frames back under the live one, fading (only what moved shows)
  // (words are never ghosted, smeared or split: trails carry no text, and while the blur or colour
  // split runs, the picture's words are drawn again, sharp, over the filtered picture)
  let trails = '';
  const tr = typeof draw === 'function' ? trailAt(t, S) : 0;
  if (tr > 0.05) trails = TRAIL_FRAMES.map((k, j) => `<g class="hk-notext" opacity="${f2(tr * (0.42 - j * 0.12))}">${retag(draw(Math.max(0, t - k / 30)), `tr${k}-`)}</g>`).join('');
  const smear = fx.some((f) => f !== `url(#${id}-sat)`);
  let pic = `<g transform="${cam}">${trails}${smear ? `<g class="hk-notext">${inner}</g>` : inner}<g data-hook="accents">${acc}</g></g>`;
  for (const f of fx) pic = `<g filter="${f}">${pic}</g>`;
  if (smear) pic += `<g transform="${cam}" class="hk-onlytext">${retag(inner, 'tx-')}</g>`;
  // the peak's flash, over everything for a moment
  let flash = '';
  if (!video && S.peak != null && t >= S.peak && t < S.peak + 0.14) flash = `<rect x="0" y="0" width="${W}" height="${H}" fill="${T['paper-lit'] ?? '#fff'}" opacity="${f2(0.4 * (1 - (t - S.peak) / 0.14))}"/>`;
  // the peak's light sweep, corner to corner
  let sheen = '';
  if (!video && S.peak != null && t >= S.peak && t < S.peak + 0.4) {
    const u = easeInOut((t - S.peak) / 0.4);
    const x = -500 + u * 2100;
    sheen = `<rect x="${f2(x)}" y="-400" width="160" height="2800" fill="${T['paper-lit'] ?? '#fff'}" opacity="${f2(0.35 * Math.sin(Math.PI * u))}" transform="rotate(20 ${f2(x)} 960)"/>`;
  }
  defs.push(`<radialGradient id="${id}-vig" cx="50%" cy="50%" r="75%"><stop offset="0.55" stop-color="${T['ink-dark'] ?? '#000'}" stop-opacity="0"/><stop offset="1" stop-color="${T['ink-dark'] ?? '#000'}" stop-opacity="1"/></radialGradient>`);
  const vig = `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#${id}-vig)" opacity="${f2(c.vig)}"/>`;
  const css = trails || smear ? `<style>${TEXT_CSS}</style>` : '';
  return `${css}<defs>${defs.join('')}</defs>${pic}${video ? '' : foreground(c, dark)}${sheen}${vig}${flash}`;
}
