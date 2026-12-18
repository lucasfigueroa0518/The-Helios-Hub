// Fight Night (scene hook, 2026-12-18): two sides head to head: a rivalry, a lawsuit, a showdown. Contract: scenes/README.md.
// The place: a dark arena from the floor, a packed crowd in silhouette, two giant screens hung either side of the ring, haze
// in the rig's light (plates/fight_night-key). Frame 1 is tight on side A's screen as it powers on, its picture on its words
// and a follow spot banging on; the camera whips to side B's screen as it lights on its words (each later picture lands on
// its side's screen, the camera whipping to it); the crowd swells as the camera pulls back down the arena to the ring. The
// hit: the ring bell, both screens flare, the follow spots swing and cross, and the charged word lights on the ring's LED
// apron as the camera dives to it. Names live on the screens' lower thirds and on the apron, the word on the apron.
//
// This file also holds the small drawing and mixing kit the three scenes built with it share (courtroom.js, boardroom.js):
// helpers copied from templates-plates.js / plan-plates.js (which don't export them) plus a perspective warp.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, coverCrop, faceZoom, logoGround, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

// ── The kit ─────────────────────────────────────────────────────────────────────────────────────

export const PAPER = '#FEF9F3';
export const ORANGE = '#FF5E1A';
export const PRAG = '"Pragmatica Extended", sans-serif';
export const ROB = 'Roboto, sans-serif';
export const lerp = (a, b, x) => a + (b - a) * x;
export const E = {
  out: (x) => 1 - Math.pow(1 - clamp(x), 3),
  out5: (x) => 1 - Math.pow(1 - clamp(x), 5),
  in: (x) => Math.pow(clamp(x), 3),
  inout: (x) => { const y = clamp(x); return y < 0.5 ? 4 * y * y * y : 1 - Math.pow(-2 * y + 2, 3) / 2; },
};
export function rng(seed) { let s = Math.floor(Math.abs(seed)) % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const GRADES = {
  documentary: { f: 'grayscale(.45) contrast(1.18) brightness(.8)', a: '#24303a', b: '#7a4a26', o: 0.5 },
  warm: { f: 'grayscale(.4) contrast(1.15) brightness(.82)', a: '#3a2a1e', b: '#8a4a1e', o: 0.5 },
  screen: { f: 'grayscale(.3) contrast(1.15) brightness(.95)', a: '#1e2a3a', b: '#6a4a2e', o: 0.35 },
};
export const isLogo = (m) => m?.kind === 'logo' || m?.kind === 'headline' || (m?.flags ?? []).includes('logo');
/** Speeds up into b (the plates' rollT). */
export const rollT = (a, b, n) => Array.from({ length: n }, (_, i) => round(a + (b - a) * Math.pow(i / Math.max(1, n - 1), 0.6)));

export function contain(c, im, x, y, w, h) {
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const k = Math.min(w / iw, h / ih);
  c.drawImage(im, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k);
}

/** A logo whole on a white plate (a dark ground only under a light mark), never graded: it follows the shape it sits in. */
export function logoIn(c, R, id, x, y, w, h, pad = 0.7, alpha = 1) {
  const m = R.media[id] ?? {};
  const b = m.regions?.brightness;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = Number.isFinite(b) && b > 0.8 ? logoGround(m) : '#fff';
  c.fillRect(x, y, w, h);
  const im = R.img(id);
  if (im) contain(c, im, x + (w * (1 - pad)) / 2, y + (h * (1 - pad)) / 2, w * pad, h * pad);
  c.restore();
}

/** A real photo filling a box under a grade, its subject kept in (`z` zooms toward it); a logo goes whole on its ground. */
export function photo(c, R, id, x, y, w, h, o = {}) {
  const m = R.media[id] ?? {};
  if (isLogo(m)) return logoIn(c, R, id, x, y, w, h, o.pad ?? 0.7, o.alpha ?? 1);
  const im = R.img(id);
  const { z = 1, place = [0.5, 0.42], grade = 'documentary', blur = 0, alpha = 1, extra = '' } = o;
  const gr = GRADES[grade];
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const crop = coverCrop(m.width ? m : { ...m, width: iw, height: ih }, w, h, { zoom: z, place });
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha = alpha;
  c.filter = `${gr ? gr.f : ''} ${blur ? `blur(${blur.toFixed(1)}px)` : ''} ${extra}`.trim() || 'none';
  c.drawImage(im, crop.x * iw, crop.y * ih, crop.w * iw, crop.h * ih, x, y, w, h);
  c.filter = 'none';
  if (gr) {
    const lg = c.createLinearGradient(x, y, x + w * 0.5, y + h);
    lg.addColorStop(0, gr.a);
    lg.addColorStop(1, gr.b);
    c.globalCompositeOperation = 'soft-light';
    c.globalAlpha = gr.o * alpha;
    c.fillStyle = lg;
    c.fillRect(x, y, w, h);
  }
  c.restore();
}

/**
 * A picture fitted to its slot by the shared fit logic (fit.js): `o.seen` scales the slot to its size as the viewer sees it,
 * `o.role` / `o.light` describe it, the spoken name picks the face; `o.grade` (a GRADES key) and `o.extra` are the scene's
 * grade over the light match (never on logos), `o.push` a slow push into a cover crop, `o.ground` overrides the ground.
 * Returns the recipe (its mode tells the caller what it drew).
 */
const RECIPES = new Map();
export function fitPhoto(c, R, id, x, y, w, h, o = {}) {
  const m = R.media[id] ?? {};
  const im = R.img(id);
  if (!im) return null;
  const seen = o.seen ?? 1;
  const slot = { w: w * seen, h: h * seen, role: o.role ?? 'screen', light: o.light ?? 0.5, person: o.person ?? (personName(m) || null) };
  const key = `${id}|${Math.round(slot.w)}x${Math.round(slot.h)}|${slot.role}|${slot.light}|${slot.person}|${o.whole ? 1 : 0}`;
  let r = RECIPES.get(key);
  if (!r) {
    let mm = m.width ? m : { ...m, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height };
    // a cut-out the pipeline made keeps its source photo in the file (the mask lives beside it): on a screen it is that
    // photo, so it is fitted as one (cover on the face), not stood whole on the floor as a cut-out
    if ((m.flags ?? []).includes('cutout_made')) {
      mm = { ...mm, flags: (mm.flags ?? []).filter((f) => f !== 'cutout'), regions: { ...(mm.regions ?? {}), cut: undefined } };
      // its face boxes were measured on the cut-out's own crop: when the file's shape differs, they point at the wrong
      // place, so the picture is fitted on its own centre instead
      const fa = (im.naturalWidth || im.width) / (im.naturalHeight || im.height);
      if (Math.abs(fa / (mm.width / mm.height) - 1) > 0.03) mm = { ...mm, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height, face: null, regions: { ...mm.regions, faces: [], focus: undefined } };
    }
    r = fitRecipe(mm, slot);
    // a picture made of words (a headline, a screenshot of one) is never cut at its sides: whole over its own blur
    const wordy = m.kind === 'headline' || (m.flags ?? []).includes('text_heavy');
    if ((wordy || o.whole) && r.mode === 'cover' && r.crop.w < 0.97) {
      const ia = mm.width / mm.height;
      const sa = slot.w / slot.h;
      const k = 0.94;
      const dw = ia > sa ? k : (k * ia) / sa;
      const dh = ia > sa ? (k * sa) / ia : k;
      r = { ...r, mode: 'blurfill', crop: { x: 0, y: 0, w: 1, h: 1 }, dest: { x: (1 - dw) / 2, y: (1 - dh) / 2, w: dw, h: dh }, ground: 'blur', why: 'words: whole' };
    }
    RECIPES.set(key, r);
  }
  let rr = r;
  if (o.push && r.mode === 'cover') {
    const k = 1 / (1 + o.push);
    const cw = r.crop.w * k;
    const ch = r.crop.h * k;
    rr = { ...r, crop: { x: r.crop.x + (r.crop.w - cw) * 0.5, y: r.crop.y + (r.crop.h - ch) * 0.42, w: cw, h: ch } };
  }
  const logo = r.mode === 'logo';
  const gr = GRADES[o.grade];
  drawFit(c, im, rr, x, y, w, h, { alpha: o.alpha ?? 1, extra: `${gr && !logo ? gr.f : ''} ${o.extra ?? ''}`.trim(), ...(o.ground !== undefined ? { ground: o.ground } : {}) });
  if (gr && !logo) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    const lg = c.createLinearGradient(x, y, x + w * 0.5, y + h);
    lg.addColorStop(0, gr.a);
    lg.addColorStop(1, gr.b);
    c.globalCompositeOperation = 'soft-light';
    c.globalAlpha = gr.o * (o.alpha ?? 1);
    c.fillStyle = lg;
    c.fillRect(x, y, w, h);
    c.restore();
  }
  return rr;
}

/** A face-led crop zoom for a box (a person fills about `share` of its height). */
export const zoomFor = (R, id, w, h, share = 0.42, max = 2.4) => faceZoom(R.media[id] ?? {}, w, h, share, max);

export function text(c, s, x, y, size, color, o = {}) {
  c.save();
  c.font = `${o.weight ?? 700} ${size}px ${o.font === 'Rob' ? ROB : PRAG}`;
  c.textAlign = o.align ?? 'center';
  c.textBaseline = 'middle';
  if (o.ls) c.letterSpacing = `${o.ls}px`;
  c.shadowColor = o.shadow ?? 'rgba(0,0,0,0.55)';
  c.shadowBlur = o.blur ?? 24;
  c.shadowOffsetY = o.dy ?? 4;
  c.fillStyle = color;
  c.globalAlpha = o.alpha ?? 1;
  c.fillText(s, x, y);
  c.restore();
}

export function fitSize(c, s, max, width, font = PRAG, weight = 700) {
  c.save();
  c.font = `${weight} ${max}px ${font}`;
  const w = c.measureText(s).width;
  c.restore();
  return w > width ? Math.floor((max * width) / w) : max;
}

/** Text that fits its width: one line, or two balanced lines when one would be smaller than `min`. Never cut. */
export function fitLines(c, s, max, width, min, font = PRAG, weight = 700) {
  const one = fitSize(c, s, max, width, font, weight);
  const words = s.split(' ');
  if (one >= min || words.length < 2) return { lines: [s], size: one };
  let best = null;
  for (let k = 1; k < words.length; k++) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
    const size = Math.min(...lines.map((l) => fitSize(c, l, max, width, font, weight)));
    if (!best || size > best.size) best = { lines, size };
  }
  return best.size > one ? best : { lines: [s], size: one };
}

export function textLines(c, fit, x, y, color, o = {}) {
  const lh = fit.size * (o.lh ?? 1.04);
  fit.lines.forEach((l, i) => text(c, l, x, y + (i - (fit.lines.length - 1) / 2) * lh, fit.size, color, o));
}

/** The camera at zoom Z on (cx, cy): a punch and shake on the hit, `kick` pixels of jolt. */
export function cam(c, t, tc, Z, cx, cy, kick = 0, shake = 26) {
  const d = t - tc;
  let z = Z;
  let sx = 0;
  let sy = kick;
  if (d >= 0) z *= 1 + 0.1 * Math.exp(-d * 6);
  else if (d > -0.15) z *= 1 - 0.02 * ((d + 0.15) / 0.15);
  if (d >= 0 && d < 0.45) {
    const a = shake * Math.exp(-d * 9);
    const r = rng(Math.floor(t * 60) + 11);
    sx = (r() - 0.5) * 2 * a;
    sy += (r() - 0.5) * 2 * a;
  }
  c.setTransform(z, 0, 0, z, W / 2 - cx * z + sx, H / 2 - cy * z + sy);
}

/** The camera's place at t from keys [{ t, z, x, y }], eased between them; before the first / after the last it holds. */
export function camAt(keys, t) {
  if (t <= keys[0].t) return keys[0];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (t <= b.t) {
      const u = (b.ease ?? E.inout)((t - a.t) / Math.max(1e-3, b.t - a.t));
      return { z: lerp(a.z, b.z, u), x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) };
    }
  }
  return keys[keys.length - 1];
}

/** Keys in time order, none closer than 0.02 s to the one before (a later key wins over a crowded earlier one). Pure. */
export function cleanKeys(keys) {
  const out = [];
  for (const k of [...keys].sort((a, b) => a.t - b.t)) {
    while (out.length && k.t - out[out.length - 1].t < 0.02) out.pop();
    out.push({ ...k, t: round(k.t) });
  }
  return out;
}

/** Vignette, the light at the open and on the hit, moving grain. */
export function finish(c, R, t, tc, o = {}) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  const v = c.createRadialGradient(W / 2, H * 0.52, H * 0.22, W / 2, H * 0.52, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${o.vignette ?? 0.72})`);
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  const d = t - tc;
  let fl = d >= 0 ? (o.hitFlash ?? 0.5) * Math.exp(-d * 9) : 0;
  if (t < 0.2) fl = Math.max(fl, 0.22 * Math.exp(-t * 14));
  if (fl > 0.01) {
    c.fillStyle = `rgba(${o.flashColor ?? '255,236,214'},${fl})`;
    c.fillRect(0, 0, W, H);
  }
  const grain = R.soft('tex:grain');
  if (grain) {
    const r = rng(Math.floor(t * 24) + 1);
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = o.grain ?? 0.4;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

export function dust(c, t, seed, n, box, o = {}) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = box[0] + ((r() * box[2] + t * (o.vx ?? 8) * (0.5 + r())) % box[2]);
    const y = box[1] + ((((r() * box[3] - t * (o.vy ?? 18) * (0.5 + r())) % box[3]) + box[3]) % box[3]);
    const rad = (o.size ?? 3) * (0.4 + r());
    const a = (o.alpha ?? 0.35) * (0.4 + 0.6 * Math.abs(Math.sin(t * (0.8 + r()) + i)));
    c.fillStyle = `rgba(${o.col ?? '255,220,180'},${a})`;
    c.beginPath();
    c.arc(x, y, rad, 0, 7);
    c.fill();
  }
}

export const bg = (c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); };

/** One affine-mapped triangle of `im` (source points s*) onto d*, the clip pushed out a pixel so cells don't seam. */
function tri(c, im, s0, s1, s2, d0, d1, d2) {
  const cx = (d0[0] + d1[0] + d2[0]) / 3;
  const cy = (d0[1] + d1[1] + d2[1]) / 3;
  const grow = (p) => { const dx = p[0] - cx; const dy = p[1] - cy; const l = Math.hypot(dx, dy) || 1; return [p[0] + (dx / l) * 0.9, p[1] + (dy / l) * 0.9]; };
  const [g0, g1, g2] = [grow(d0), grow(d1), grow(d2)];
  const [x0, y0] = s0; const [x1, y1] = s1; const [x2, y2] = s2;
  const [u0, v0] = d0; const [u1, v1] = d1; const [u2, v2] = d2;
  const den = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(den) < 1e-9) return;
  const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / den;
  const b = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / den;
  const cc = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / den;
  const d = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / den;
  c.save();
  c.beginPath();
  c.moveTo(g0[0], g0[1]);
  c.lineTo(g1[0], g1[1]);
  c.lineTo(g2[0], g2[1]);
  c.closePath();
  c.clip();
  c.transform(a, cc, b, d, u0 - a * x0 - b * y0, v0 - cc * x0 - d * y0);
  c.drawImage(im, 0, 0);
  c.restore();
}

/** Draw canvas `im` onto quad q ([TL, TR, BR, BL] in the current transform's space), bilinear over an n×n grid. */
export function warp(c, im, q, n = 8) {
  const sw = im.width;
  const sh = im.height;
  const P = (u, v) => {
    const tx = lerp(q[0][0], q[1][0], u); const ty = lerp(q[0][1], q[1][1], u);
    const bx = lerp(q[3][0], q[2][0], u); const by = lerp(q[3][1], q[2][1], u);
    return [lerp(tx, bx, v), lerp(ty, by, v)];
  };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const u0 = i / n; const u1 = (i + 1) / n; const v0 = j / n; const v1 = (j + 1) / n;
      const s00 = [u0 * sw, v0 * sh]; const s10 = [u1 * sw, v0 * sh]; const s11 = [u1 * sw, v1 * sh]; const s01 = [u0 * sw, v1 * sh];
      const d00 = P(u0, v0); const d10 = P(u1, v0); const d11 = P(u1, v1); const d01 = P(u0, v1);
      tri(c, im, s00, s10, s11, d00, d10, d11);
      tri(c, im, s00, s11, s01, d00, d11, d01);
    }
  }
}

export const quadCenter = (q) => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
export function quadPath(c, q) {
  c.beginPath();
  c.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < 4; i++) c.lineTo(q[i][0], q[i][1]);
  c.closePath();
}

/** A radial pool of light at (x, y), added. */
export function glow(c, x, y, r, rgb, a) {
  if (a <= 0.005) return;
  c.save();
  c.globalCompositeOperation = 'lighter';
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
  c.restore();
}

/**
 * The plates pair's mixer (plan-plates.js): `A(src, t, gain, { trim, lead })` adds a sound, `bedA` repeats a 4 s bed, `riser`
 * and `revcym` end on the breath before the hit; `done()` keeps the breath (0.15 s before the hit) at 6% except lead-ins.
 */
export function mixer(p) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => {
    if (t + 0.01 < 0 || t > duration) return;
    out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead });
  };
  const bedA = (src, t, gain, len, file = 4) => { for (let s = t; s < t + len - 0.05; s += file - 0.15) A(src, s, gain, { trim: Math.min(file, t + len - s) }); };
  const riser = () => { const d = [3, 2.5, 2, 1.5, 1].find((x) => x <= gap - 0.05); if (d) A(CINE(`riser${Math.round(d * 10)}`), gap - d, 0.38); };
  const revcym = () => { const d = [1.6, 1, 0.5].find((x) => x <= gap - 0.05); if (d) A(CINE(`revcym${Math.round(d * 10)}`), gap - d, 0.42); };
  const done = () => out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
  // the projector's floor: a sparse line still gets a full score, more of the scene's own small sounds spread through the build
  const fill = (min, from, to, add) => {
    const need = min - out.length;
    for (let i = 0; i < need; i++) add(from + ((to - from) * (i + 0.5)) / need, i);
  };
  return { A, bedA, riser, revcym, gap, done, fill };
}

/** The pentatonic pulse steps (the shared kit's), climbing to the hit. */
export const PULSES = [65, 73, 82, 98, 110, 131, 147, 165, 196, 220];
export const pulseFor = (i, n) => CINE(`pulse${PULSES[Math.max(0, PULSES.length - n + i)] ?? 65}`);

/**
 * A scene's visual changes (scenes/foley.js) in time order: `parts` are what draw shows, `{ t, kind, what }`; parts closer
 * than 0.055 s read as one change (one entry, its `what` joined), and each part still gets its own sound at its own time.
 */
export function visualOf(parts) {
  const out = [];
  for (const v of parts.filter((x) => x && Number.isFinite(x.t)).sort((a, b) => a.t - b.t)) {
    const last = out[out.length - 1];
    if (last && v.t - last.t < 0.055) { last.what += `; ${v.what}`; last.parts.push(v); continue; }
    out.push({ t: v.t, what: v.what, parts: [v] });
  }
  return out;
}

// ── The place (plates/fight_night-key, in 1080×1920 frame pixels) ──────────────────────────────────

const PLATE = 'fight_night-key';
const N = (name) => CINE(`sc-fight_night-${name}`);
export const GEO = {
  // the two jumbotrons, [TL, TR, BR, BL]
  screens: [
    [[80, 550], [386, 344], [400, 675], [75, 825]],
    [[767, 375], [1007, 595], [1015, 850], [757, 690]],
  ],
  // the ring's two near apron faces (front-left, front-right), [TL, TR, BR, BL]
  apron: [
    [[202, 1453], [555, 1481], [555, 1576], [200, 1522]],
    [[581, 1481], [880, 1448], [887, 1517], [581, 1576]],
  ],
  // where each side's follow spot hangs, and its corner of the ring
  spotFrom: [[196, 812], [884, 812]],
  corner: [[240, 1395], [845, 1395]],
  // the near ring posts' tops, where the pyro fires
  posts: [[240, 1322], [856, 1322]],
  wide: { z: 1.1, x: 540, y: 1040 },
  apronCam: { z: 2.3, x: 734, y: 1482 },
};
const SCREEN_W = 780;
const SCREEN_H = 600;
const APRON_W = 960;
const APRON_H = 240;
const TILES = [8, 6];

// ── Plan ───────────────────────────────────────────────────────────────────────────────────────

/** The flashes of the crowd's cameras: times only (where is the draw's business). Pure. */
function flashTimes(duration, tc) {
  const r = rng(Math.round(duration * 1000) + 7);
  const out = [];
  for (let t = 0.35 + r() * 0.2; t < tc - 0.2; t += 0.16 + r() * 0.3) out.push(round(t));
  for (let t = tc + 0.04; t < duration - 0.05; t += 0.05 + r() * 0.12) out.push(round(t));
  return out;
}

export function plan(choice, env) {
  const { duration, media, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: 0.2 });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] }));
  const tc = tcWithin(chargedAt(choice, env, beats[beats.length - 1].t), 1.4, duration, 0.9);
  const labels = labelsOf(choice, env);
  const roles = new Map();
  for (const l of labels) if (l.for && !roles.has(l.for)) roles.set(l.for, l.text);
  const nameFor = (id) => roles.get(id) ?? personName(media[id]);
  // The sides: the first picture is side A, the next side B, later ones alternate onto their screens.
  // A person shown straight after a logo is that company's person: they share its side (AMD's logo, then AMD's boss).
  const screens = [[], []];
  const shown = beats.filter((b) => {
    if (b.t < tc - 0.25) return true;
    report(`hook_beat_late: ${b.asset} lands in the breath before the bell; it is not shown`);
    return false;
  });
  const isPerson = (m) => !isLogo(m) && (m?.kind === 'person_photo' || (m?.people ?? []).length > 0);
  let sides = shown.map(() => 0);
  shown.forEach((b, i) => { if (i) sides[i] = isLogo(media[shown[i - 1].asset]) && isPerson(media[b.asset]) ? sides[i - 1] : 1 - sides[i - 1]; });
  if (shown.length > 1 && sides.every((x) => x === 0)) sides = shown.map((_, i) => i % 2);
  shown.forEach((b, i) => screens[sides[i]].push({ t: b.t, asset: b.asset, name: nameFor(b.asset) || null }));
  if (!screens[0].length) screens[0].push({ t: 0.05, asset: beats[0].asset, name: nameFor(beats[0].asset) || null });
  // Frame 1 is alive: side A's screen powers on by 0.17 s.
  screens[0][0].t = round(clamp(Math.min(screens[0][0].t, 0.17), 0.05, tc - 0.3));
  if (!screens[1].length) report('hook_one_side: only one side has a picture; screen B stays dark until the bell');
  // The apron's two faces carry the sides' names as they light; a free label lands on the side lit last before it.
  const apron = [[], []];
  screens.forEach((list, s) => list.forEach((ch) => { if (ch.name) apron[s].push({ t: ch.t, text: ch.name }); }));
  for (const l of labels.filter((x) => !x.for)) {
    if (l.t >= tc - 0.1) { report(`hook_label_late: "${l.text}" lands after the build; the bell's word carries the end`); continue; }
    const lit = [0, 1].map((s) => [...screens[s]].reverse().find((ch) => ch.t <= l.t + 0.02)?.t ?? -1);
    apron[lit[1] > lit[0] ? 1 : 0].push({ t: l.t, text: l.text });
  }
  apron.forEach((list) => list.sort((a, b) => a.t - b.t));
  // The camera: on each picture it whips to that picture's screen; then it pulls back down the arena to the ring, and on
  // the bell it dives to the apron.
  const shots = screens.flatMap((list, side) => list.map((ch) => ({ t: ch.t, side }))).sort((a, b) => a.t - b.t);
  const centre = (side) => { const [x, y] = quadCenter(GEO.screens[side]); return { x, y: y + 10 }; };
  const keys = [{ t: 0, z: 2.45, ...centre(shots[0].side) }];
  let side = shots[0].side;
  const lastShot = shots[shots.length - 1].t;
  const pullFrom = round(clamp(Math.max(lastShot + 0.32, tc - 0.7), 0.2, tc - 0.28));
  for (const s of shots.slice(1)) {
    const from = centre(side);
    const drift = side === 0 ? 18 : -18;
    keys.push({ t: s.t - 0.02, z: 2.66, x: from.x + drift, y: from.y + 8 });
    keys.push({ t: Math.min(s.t + 0.17, pullFrom - 0.02), z: 2.45, ...centre(s.side), ease: E.out5 });
    side = s.side;
  }
  const at0 = centre(side);
  keys.push({ t: pullFrom, z: 2.6, x: at0.x + (side === 0 ? 16 : -16), y: at0.y + 10 });
  keys.push({ t: tc - 0.02, ...GEO.wide });
  keys.push({ t: tc + 0.06, ...GEO.wide, z: GEO.wide.z * 1.02 });
  keys.push({ t: tc + 0.42, ...GEO.apronCam, ease: E.out5 });
  keys.push({ t: duration, ...GEO.apronCam, z: GEO.apronCam.z * 1.04 });
  const soundBeats = shots.map((s) => s.t);
  const flashes = flashTimes(duration, tc);
  const pull = keys.find((k) => k.t === pullFrom) ? pullFrom : null;
  // Every change the viewer sees (scenes/foley.js), each answered by its own sound in the score.
  const visual = visualOf([
    { t: 0, kind: 'open', what: 'the arena opens tight on side A\'s dark screen' },
    ...screens.flatMap((list, s) => list.map((ch, k) => ({
      t: ch.t, kind: 'screen', side: s, first: k === 0, named: !!ch.name, whip: ch.t > shots[0].t,
      what: `${ch.t > shots[0].t ? `the camera whips to side ${'AB'[s]}'s screen; ` : ''}${k ? 'its picture changes' : `side ${'AB'[s]}'s screen powers on and its follow spot bangs on`}, tile by tile${ch.name ? '; its name lights on the apron' : ''}`,
    }))),
    ...apron.flatMap((list, s) => list.filter((e) => !screens[s].some((ch) => ch.t === e.t)).map((e) => ({ t: e.t, kind: 'apron', what: `"${e.text}" lights on the apron` }))),
    ...flashes.filter((t) => t < tc).map((t) => ({ t, kind: 'flash', what: 'a camera flashes in the stands' })),
    ...(pull != null ? [{ t: pull, kind: 'pull', what: 'the camera pulls back down the arena to the ring' }] : []),
    { t: tc, kind: 'hit', what: 'the bell: both screens flare, the spots swing and cross, pyro off the posts, the word lights on the apron' },
    { t: round(tc + 0.06), kind: 'dive', what: 'the camera dives to the apron' },
    ...flashes.filter((t) => t > tc).map((t) => ({ t, kind: 'flash', what: 'a camera flashes in the stands' })),
    { t: round(tc + 0.42), kind: 'land', what: 'the camera lands on the ring apron' },
  ].filter((v) => v.t < duration - 0.05));
  const drums = rollT(Math.max(0.3, screens[0][0].t + 0.2), tc - 0.2, Math.max(4, Math.min(12, Math.round((tc - 0.5) / 0.22))));
  return {
    id: 'fight_night', duration, tc,
    screens, apron, shots, keys: cleanKeys(keys), pullFrom,
    spots: [screens[0][0].t, screens[1][0]?.t ?? null],
    swellFrom: round(screens[1][0]?.t ?? screens[0][0].t),
    flashes, drums, visual,
    hit: { word: hitWord(choice.charged) },
    soundBeats, pulse: { beats: soundBeats.filter((t) => t > 0.12 && t < tc), charged: tc },
  };
}

// ── Score ──────────────────────────────────────────────────────────────────────────────────────

const GLASS = ['glass262', 'glass330', 'glass392', 'glass523', 'glass659', 'glass784', 'glass1047'];

export function score(p) {
  const { duration, tc } = p;
  const { A, bedA, riser, revcym, gap, done, fill } = mixer(p);
  // the open: the boom, and the arena already there
  A(CINE('boom'), 0, 0.6); A(CINE('sub'), 0, 0.45); A(CINE('crack'), 0, 0.25);
  bedA(N('crowd'), 0, 0.42, gap); bedA(N('hall'), 0, 0.6, duration);
  A(CINE('drone'), 0.2, 0.14, { trim: gap - 0.2 });
  // each side's spot bangs on with its first picture
  p.spots.forEach((t) => { if (t == null) return; A(N('spot'), t - 0.01, 0.85); A(CINE('boom'), t, 0.3); A(CINE('sub'), t, 0.25); });
  // every picture: its screen powering on, a climbing pulse and glass note, air ahead of it, a thud
  p.soundBeats.forEach((t, i, all) => {
    A(N('screen'), t, 0.75); A(pulseFor(i, all.length), t, 0.45 + 0.06 * i); A(CINE(`pl-${GLASS[(i * 2) % GLASS.length]}`), t + 0.01, 0.2);
    A(CINE('thud'), t + 0.02, 0.3 + 0.04 * i);
    if (i > 0) { A(CINE('air'), t - 0.12, 0.2); A(CINE('whoosh'), t - 0.1, 0.32); }
  });
  // the walk-out drum, speeding into the bell
  p.drums.forEach((t, i) => A(N('drum'), t, 0.32 + 0.4 * (i / Math.max(1, p.drums.length - 1))));
  // the crowd rising from side B on, the build's riser and reverse cymbal into the breath
  A(N('swell'), p.swellFrom, 0.7, { trim: gap - p.swellFrom });
  riser(); revcym();
  // the crowd's cameras
  p.flashes.forEach((t, i) => A(N('flash'), t, t < tc ? 0.18 + 0.02 * (i % 3) : 0.12));
  // the bell: three strikes, the roar, both screens flaring, the spots swinging
  [0, 0.2, 0.4].forEach((d, i) => A(N('bell'), tc + d, [0.9, 0.62, 0.5][i], { lead: d === 0 }));
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(CINE('braam'), tc, 0.42); A(CINE('crack'), tc, 0.35);
  A(N('roar'), tc, 0.85); A(N('flare'), tc, 0.5); A(CINE('pl-chminor'), tc, 0.45);
  A(N('spot'), tc + 0.03, 0.6); A(N('spot'), tc + 0.09, 0.5);
  A(FOLEY.whooshC[0], tc - 0.06, 0.4, { lead: true }); A(CINE('whoosh'), tc + 0.05, 0.45);
  A(N('drum'), tc + 0.6, 0.35); A(CINE('boom'), tc + 1, 0.22);
  bedA(N('crowd'), tc + 0.5, 0.5, duration - tc - 0.5);
  fill(78, 0.3, tc - 0.2, (t, i) => A(N(i % 2 ? 'drum' : 'flash'), t, 0.2));
  // The arena itself, recorded (on top of everything above, never instead of it). Its air and the stadium drone from
  // 0.00 under the whole hook (cut in the breath by the mix), back on the bell with the crowd's eruption.
  bedA(N('rec-arena'), 0, 0.5, duration, 10); bedA(N('rec-drone'), 0, 0.38, duration, 10);
  bedA(N('rec-arena'), tc + 0.02, 0.5, duration - tc - 0.02, 10); bedA(N('rec-drone'), tc + 0.02, 0.32, duration - tc - 0.02, 10);
  // each screen's LED wall lighting (tile by tile, from its picture's frame), and the spots swinging on the bell
  p.soundBeats.forEach((t, i) => A(N('rec-ledon'), t, 0.42 + 0.03 * i));
  A(N('rec-ledon'), tc + 0.03, 0.45);
  // the press at ringside: a burst where the flashes start, another on the bell's storm of them
  const pops = p.flashes.filter((t) => t < tc - 0.2);
  pops.filter((t, i) => i % 6 === 0).forEach((t) => A(N('rec-flashes'), t, 0.34));
  A(N('rec-flashes'), tc + 0.04, 0.42);
  // the bell: the real bell, the crowd erupting, the pyro jets off the posts, the ropes as the camera lands at the ring
  A(N('rec-bell'), tc, 0.72, { lead: true }); A(N('rec-erupt'), tc + 0.01, 0.6); A(N('rec-pyro'), tc + 0.02, 0.5);
  A(N('rec-punch'), tc + 0.4, 0.45);
  // Round 3, foley for every visual change (Lucas, 2026-12-18): on top of all of the above, never instead of it. The packed
  // house murmuring from 0.00 (cut in the breath, back on the bell); then each change in P.visual gets its own sound, the
  // variants of a kind handed out in turn so no two neighbours sound alike.
  bedA(N('rec-murmur'), 0, 0.38, duration, 10); bedA(N('rec-murmur'), tc + 0.02, 0.48, duration - tc - 0.02, 10);
  const led = rotor(['led-a', 'led-b', 'led-c'].map((n) => N(`rec-${n}`)));
  const cheer = rotor(['cheer-a', 'cheer-b'].map((n) => N(`rec-${n}`)));
  const whip = rotor(['whip-a', 'whip-b'].map((n) => N(`rec-${n}`)));
  const apronOn = rotor(['apron-a', 'apron-b'].map((n) => N(`rec-${n}`)));
  const shutter = rotor(['shutter-a', 'shutter-b', 'shutter-c'].map((n) => N(`rec-${n}`)));
  const answer = {
    // the open: the house PA thumping on under the boom
    open: (v) => A(N('rec-led-c'), v.t, 0.22),
    // a screen: its own LED/electric hit, the crowd cheering it, the whip that brought the camera there, the spot banging on
    screen: (v, i) => {
      A(led(), v.t, 0.26 + 0.03 * Math.min(i, 4)); A(cheer(), v.t + 0.01, 0.2);
      if (v.whip) A(whip(), v.t - 0.02, 0.34);
      if (v.first) A(N('rec-spot-on'), v.t, 0.4);
      if (v.named) A(apronOn(), v.t + 0.02, 0.2);
    },
    apron: (v) => A(apronOn(), v.t, 0.26),
    flash: (v) => A(shutter(), v.t, v.t < tc ? 0.2 : 0.16),
    // the pull back: the crowd rising with it
    pull: (v) => A(N('rec-crowd-rise'), v.t, 0.42, { trim: Math.max(0.3, gap - v.t) }),
    // the bell: the big brass strike over the three dings, the moving heads swinging across
    hit: (v) => { A(N('rec-bell-big'), v.t, 0.8, { lead: true }); A(N('rec-spot-swing'), v.t + 0.01, 0.34); A(N('rec-cheer-b'), v.t + 0.03, 0.4); },
    dive: (v) => A(N('rec-dive'), v.t, 0.42),
    land: (v) => A(N('rec-ropes'), v.t, 0.36),
  };
  let shown = 0;
  for (const v of p.visual ?? []) for (const part of v.parts) answer[part.kind]?.(part, part.kind === 'screen' ? shown++ : 0);
  return done();
}

// ── Draw ───────────────────────────────────────────────────────────────────────────────────────

const latest = (list, t) => { let x = null; for (const e of list) if (t >= e.t) x = e; return x; };

const LED_WHITE = '#eef2fb';
/** One 6×6 cell of an LED wall's sub-pixels: red, green, blue stripes, dark between. */
function paintSubpixels(g) {
  g.fillStyle = '#2a2a2a';
  g.fillRect(0, 0, 6, 6);
  [['#ff8a7a', 0], ['#9dffa0', 2], ['#8fb0ff', 4]].forEach(([col, x]) => { g.fillStyle = col; g.fillRect(x, 0.5, 1.8, 5); });
}
/** Quad q grown by k about its centre. */
const growQuad = (q, k) => { const [cx, cy] = quadCenter(q); return q.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]); };

/** One screen's picture into its offscreen panel: picture, its name on the lower third, the LED wall's tiles lighting. */
function paintScreen(R, P, s, t) {
  const g = R.canvas(`fn-screen${s}`, SCREEN_W, SCREEN_H).getContext('2d');
  const list = P.screens[s];
  const ch = latest(list, t);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#050607';
  g.fillRect(0, 0, SCREEN_W, SCREEN_H);
  const hit = t >= P.tc;
  // Before its side comes, a dark screen with the faint standby glow of its panels; side B mirrors side A on the bell.
  const show = ch ?? (hit && s === 1 ? latest(P.screens[0], t) : null);
  if (!show) return { g, lit: 0.06, emit: 0 };
  const prev = ch ? list[list.indexOf(ch) - 1] ?? null : null;
  const age = t - (ch ? ch.t : P.tc);
  const body = (c, item) => {
    const m = R.media[item.asset] ?? {};
    // the slot as the viewer sees it (the camera sits about 2.45× on a screen), an emissive screen in a dark arena
    const r = fitPhoto(c, R, item.asset, 0, 0, SCREEN_W, SCREEN_H, { seen: 1, role: 'screen', light: 0.6, person: item.name, grade: 'screen', push: 0.05 * Math.min(age, 2), ground: isLogo(m) ? LED_WHITE : undefined });
    if (r?.mode === 'logo') {
      // a logo as the LED wall shows it: the panel's own white light, hot in the middle, falling off to the edges
      const fo = c.createRadialGradient(SCREEN_W / 2, SCREEN_H * 0.48, SCREEN_H * 0.2, SCREEN_W / 2, SCREEN_H / 2, SCREEN_W * 0.66);
      fo.addColorStop(0, 'rgba(255,255,255,0.10)');
      fo.addColorStop(0.55, 'rgba(12,18,30,0.04)');
      fo.addColorStop(1, 'rgba(12,18,30,0.40)');
      c.fillStyle = fo;
      c.fillRect(0, 0, SCREEN_W, SCREEN_H);
    }
    if (item.name) {
      const lg = c.createLinearGradient(0, SCREEN_H * 0.62, 0, SCREEN_H);
      lg.addColorStop(0, 'rgba(0,0,0,0)');
      lg.addColorStop(1, 'rgba(0,0,0,0.85)');
      c.fillStyle = lg;
      c.fillRect(0, SCREEN_H * 0.62, SCREEN_W, SCREEN_H * 0.38);
      const fs = fitSize(c, item.name, 64, SCREEN_W * 0.84);
      text(c, item.name, SCREEN_W / 2, SCREEN_H - 70, fs, PAPER, { ls: 2, blur: 14, shadow: 'rgba(0,0,0,0.8)' });
      c.fillStyle = ORANGE;
      c.fillRect(SCREEN_W / 2 - 46, SCREEN_H - 70 - fs * 0.5 - 22, 92, 6);
    }
  };
  // The LED wall lights tile by tile over 0.12 s (from black, or from the picture before).
  const r = rng(17 + s * 31 + list.indexOf(ch));
  const delays = Array.from({ length: TILES[0] * TILES[1] }, () => r() * 0.12);
  if (prev && age < 0.2) body(g, prev);
  const tw = SCREEN_W / TILES[0];
  const th = SCREEN_H / TILES[1];
  if (age >= 0.2) body(g, show);
  else {
    const scratch = R.canvas('fn-scratch', SCREEN_W, SCREEN_H).getContext('2d');
    scratch.setTransform(1, 0, 0, 1, 0, 0);
    scratch.clearRect(0, 0, SCREEN_W, SCREEN_H);
    body(scratch, show);
    for (let i = 0; i < TILES[0]; i++) for (let j = 0; j < TILES[1]; j++) {
      const a = age - delays[i * TILES[1] + j];
      if (a < 0) continue;
      g.drawImage(scratch.canvas, i * tw, j * th, tw, th, i * tw, j * th, tw + 0.5, th + 0.5);
      if (a < 0.06) { g.fillStyle = `rgba(255,250,240,${0.85 * (1 - a / 0.06)})`; g.fillRect(i * tw, j * th, tw + 0.5, th + 0.5); }
    }
  }
  // Power-on burn, then the bell's flare.
  let bright = 1 + 0.9 * Math.exp(-Math.max(0, age) / 0.12);
  if (hit) bright = Math.max(bright, 1 + 1.6 * Math.exp(-(t - P.tc) / 0.18));
  if (bright > 1.01) {
    g.save();
    g.globalCompositeOperation = 'screen';
    g.globalAlpha = clamp((bright - 1) / 1.6);
    g.drawImage(g.canvas, 0, 0);
    g.restore();
  }
  // The LED wall: cabinets a touch off each other in brightness, the RGB sub-pixels, then the pitch's dark grid.
  const logoUp = isLogo(R.media[show.asset] ?? {});
  const cab = rng(91 + s * 7);
  const cw = SCREEN_W / 6;
  const chh = SCREEN_H / 4;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    const v = cab() - 0.5;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${0.05 * v})` : `rgba(0,0,0,${-0.09 * v})`;
    g.fillRect(i * cw, j * chh, cw, chh);
  }
  g.save();
  g.globalCompositeOperation = 'multiply';
  g.globalAlpha = logoUp ? 0.42 : 0.28;
  g.fillStyle = R.cached ? g.createPattern(R.cached('fn-rgb', 6, 6, paintSubpixels), 'repeat') ?? '#fff' : '#fff';
  g.fillRect(0, 0, SCREEN_W, SCREEN_H);
  g.restore();
  g.fillStyle = `rgba(0,0,0,${logoUp ? 0.24 : 0.22})`;
  for (let y = 0; y < SCREEN_H; y += 6) g.fillRect(0, y, SCREEN_W, 1.4);
  for (let x = 0; x < SCREEN_W; x += 6) g.fillRect(x, 0, 1.2, SCREEN_H);
  return { g, lit: clamp(0.55 + 0.25 * (bright - 1)), emit: logoUp ? 1 : 0.5 };
}

/** One apron face's LED panel: its side's name, then on the bell the charged word (front-right) or a chase (front-left). */
function paintApron(R, P, s, t) {
  const g = R.canvas(`fn-apron${s}`, APRON_W, APRON_H).getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#040404';
  g.fillRect(0, 0, APRON_W, APRON_H);
  const d = t - P.tc;
  let lit = 0;
  if (d >= 0 && (s === 1 || !P.hit.word)) {
    const word = P.hit.word;
    if (word) {
      const fit = fitLines(g, word, 190, APRON_W * 0.86, 120);
      textLines(g, fit, APRON_W / 2, APRON_H / 2 + 6, ORANGE, { alpha: E.out(d / 0.08), blur: 26, shadow: 'rgba(255,94,26,0.75)', dy: 0, lh: 0.95 });
    }
    lit = 1;
  } else if (d >= 0) {
    // the chase: orange chevrons racing toward the corner
    g.save();
    g.fillStyle = ORANGE;
    const off = (d * 900) % 120;
    for (let x = -120 + off; x < APRON_W + 120; x += 120) {
      g.beginPath();
      g.moveTo(x, 30); g.lineTo(x + 50, 30); g.lineTo(x + 100, APRON_H / 2); g.lineTo(x + 50, APRON_H - 30); g.lineTo(x, APRON_H - 30); g.lineTo(x + 50, APRON_H / 2);
      g.closePath();
      g.globalAlpha = 0.85 * E.out(d / 0.1);
      g.fill();
    }
    g.restore();
    lit = 0.8;
  } else {
    const e = latest(P.apron[s], t);
    if (e) {
      const a = t - e.t;
      const fit = fitLines(g, e.text, 120, APRON_W * 0.86, 84);
      textLines(g, fit, APRON_W / 2, APRON_H / 2 + 4, PAPER, { alpha: E.out(a / 0.1), blur: 18, shadow: 'rgba(255,240,220,0.5)', dy: 0, lh: 0.95 });
      lit = 0.6;
    }
  }
  // LED dots
  g.fillStyle = 'rgba(0,0,0,0.5)';
  for (let y = 0; y < APRON_H; y += 6) g.fillRect(0, y, APRON_W, 2);
  for (let x = 0; x < APRON_W; x += 6) g.fillRect(x, 0, 2, APRON_H);
  return { g, lit };
}

/** A follow spot's beam from its rig to a point on the floor, through the haze, with the pool it throws. */
function beam(c, from, to, a, t, seed) {
  if (a <= 0.01) return;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const l = Math.hypot(dx, dy);
  const nx = -dy / l;
  const ny = dx / l;
  const w0 = 10;
  const w1 = 120;
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.beginPath();
  c.moveTo(from[0] + nx * w0, from[1] + ny * w0);
  c.lineTo(to[0] + nx * w1, to[1] + ny * w1);
  c.lineTo(to[0] - nx * w1, to[1] - ny * w1);
  c.lineTo(from[0] - nx * w0, from[1] - ny * w0);
  c.closePath();
  const lg = c.createLinearGradient(from[0], from[1], to[0], to[1]);
  lg.addColorStop(0, `rgba(255,244,228,${0.5 * a})`);
  lg.addColorStop(0.5, `rgba(240,232,220,${0.16 * a})`);
  lg.addColorStop(1, `rgba(230,225,215,${0.1 * a})`);
  c.fillStyle = lg;
  c.fill();
  c.clip();
  dust(c, t, seed, 70, [Math.min(from[0], to[0]) - 130, from[1], Math.abs(dx) + 260, dy], { vx: 6, vy: -10, size: 2.2, alpha: 0.5 * a, col: '255,245,230' });
  c.restore();
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.translate(to[0], to[1]);
  c.scale(1, 0.32);
  const pg = c.createRadialGradient(0, 0, 0, 0, 0, 150);
  pg.addColorStop(0, `rgba(255,240,220,${0.45 * a})`);
  pg.addColorStop(1, 'rgba(255,240,220,0)');
  c.fillStyle = pg;
  c.fillRect(-150, -150, 300, 300);
  c.restore();
  const hg = c.createRadialGradient(from[0], from[1], 0, from[0], from[1], 60);
  c.save();
  c.globalCompositeOperation = 'lighter';
  hg.addColorStop(0, `rgba(255,250,240,${Math.min(1, 0.9 * a)})`);
  hg.addColorStop(1, 'rgba(255,250,240,0)');
  c.fillStyle = hg;
  c.fillRect(from[0] - 60, from[1] - 60, 120, 120);
  c.restore();
}

export function draw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  bg(c);
  const v = camAt(P.keys, t);
  const lastShot = P.shots.reduce((m, s) => (t >= s.t ? Math.max(m, s.t) : m), -9);
  cam(c, t, tc, v.z, v.x, v.y, 10 * Math.exp(-(t - lastShot) / 0.06), 22);
  c.drawImage(R.plate(PLATE), 0, 0, W, H);
  // The haze lifting as the crowd swells, and the house lights' wash dipping before the bell.
  const swell = clamp((t - P.swellFrom) / Math.max(0.2, tc - P.swellFrom));
  glow(c, 540, 1180, 640, '200,205,215', 0.05 + 0.08 * swell + (d >= 0 ? 0.18 * Math.exp(-d / 0.5) : 0));
  // The follow spots: each bangs on with its side, flickering in; on the bell they swing across and cross.
  P.spots.forEach((ts, s) => {
    if (ts == null || t < ts) return;
    const on = clamp((t - ts) / 0.03) * (1 + 0.6 * Math.exp(-(t - ts) / 0.1)) * (0.94 + 0.06 * Math.sin(t * 37 + s));
    const sw = d >= 0 ? E.inout(d / 0.32) : 0;
    const to = [lerp(GEO.corner[s][0], GEO.corner[1 - s][0], sw), lerp(GEO.corner[s][1], GEO.corner[1 - s][1] + 40, sw)];
    beam(c, GEO.spotFrom[s], to, on * (d >= 0 ? 1.3 : 1), t, 41 + s);
  });
  // The screens, mapped onto the plate's jumbotrons, and their light in the haze.
  for (let s = 0; s < 2; s++) {
    const { g, lit, emit } = paintScreen(R, P, s, t);
    warp(c, g.canvas, GEO.screens[s], 8);
    const [x, y] = quadCenter(GEO.screens[s]);
    // the panel's light blooming past its frame into the haze (a white logo wall most of all)
    if (emit > 0) {
      const bl = R.canvas(`fn-bloom${s}`, SCREEN_W / 4, SCREEN_H / 4).getContext('2d');
      bl.setTransform(1, 0, 0, 1, 0, 0);
      bl.clearRect(0, 0, SCREEN_W / 4, SCREEN_H / 4);
      bl.filter = 'blur(7px)';
      bl.drawImage(g.canvas, 0, 0, SCREEN_W / 4, SCREEN_H / 4);
      bl.filter = 'none';
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = (0.16 + 0.2 * emit) * lit;
      warp(c, bl.canvas, growQuad(GEO.screens[s], 1.14), 4);
      c.restore();
    }
    glow(c, x, y + 60, 420, '190,205,230', 0.12 * lit + 0.08 * emit * lit);
  }
  // The apron's LED faces.
  for (let s = 0; s < 2; s++) {
    const { g, lit } = paintApron(R, P, s, t);
    warp(c, g.canvas, GEO.apron[s], 6);
    if (lit > 0) {
      const [x, y] = quadCenter(GEO.apron[s]);
      glow(c, x, y + 40, 260, d >= 0 ? '255,120,60' : '220,220,230', (d >= 0 ? 0.25 : 0.08) * lit);
    }
  }
  // The pyro on the bell: a flame jet off each near ring post, roaring up and dying.
  if (d >= 0 && d < 0.9) {
    const u = d / 0.9;
    const hgt = 420 * E.out(d / 0.12) * (1 - 0.35 * u);
    const a = (1 - E.in(u)) * (0.9 + 0.1 * Math.sin(t * 61));
    GEO.posts.forEach(([px, py], i) => {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const fl = c.createLinearGradient(px, py, px, py - hgt);
      fl.addColorStop(0, `rgba(255,240,200,${0.9 * a})`);
      fl.addColorStop(0.35, `rgba(255,150,50,${0.6 * a})`);
      fl.addColorStop(1, 'rgba(255,80,20,0)');
      c.fillStyle = fl;
      const wob = 8 * Math.sin(t * 47 + i * 2);
      c.beginPath();
      c.moveTo(px - 14, py);
      c.quadraticCurveTo(px - 44 + wob, py - hgt * 0.45, px + wob * 0.5, py - hgt);
      c.quadraticCurveTo(px + 44 + wob, py - hgt * 0.45, px + 14, py);
      c.closePath();
      c.fill();
      c.restore();
      glow(c, px, py - hgt * 0.3, 260, '255,140,60', 0.35 * a);
    });
  }
  // The crowd's cameras going off in the stands.
  P.flashes.forEach((ft, i) => {
    const a = t - ft;
    if (a < 0 || a > 0.09) return;
    const r = rng(1000 + i * 13);
    const x = 30 + r() * 1020;
    const y = 960 + r() * 400;
    glow(c, x, y, 26, '255,255,250', 0.9 * (1 - a / 0.09));
  });
  finish(c, R, t, tc, { hitFlash: 0.4, flashColor: '255,240,225' });
}

export const plates = [PLATE];
export const textures = ['grain'];
// the synthesized kit (lib/reel-ai-drama/hooks/scenes/fight_night.sounds.mjs) and the recorded arena (…/recorded.mjs)
export const sfx = ['crowd', 'swell', 'roar', 'hall', 'bell', 'spot', 'screen', 'drum', 'flash', 'flare', 'rec-arena', 'rec-drone', 'rec-bell', 'rec-flashes', 'rec-ledon', 'rec-pyro', 'rec-erupt', 'rec-punch',
  'rec-murmur', 'rec-shutter-a', 'rec-shutter-b', 'rec-shutter-c', 'rec-led-a', 'rec-led-b', 'rec-led-c', 'rec-spot-on', 'rec-spot-swing',
  'rec-whip-a', 'rec-whip-b', 'rec-cheer-a', 'rec-cheer-b', 'rec-crowd-rise', 'rec-apron-a', 'rec-apron-b', 'rec-dive', 'rec-ropes', 'rec-bell-big',
].map((n) => `sc-fight_night-${n}`);
export const opening = { name: 'cine/boom', level_db: -1.4 };
