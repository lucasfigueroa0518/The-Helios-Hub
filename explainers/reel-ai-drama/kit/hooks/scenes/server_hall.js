// Server Hall (scene hook, 2026-12-18): compute, outages, a model or product switched off. A long, cold data-centre aisle
// (plates/server_hall-key, generated photoreal set) of racks behind smoked-glass doors, a monitor hung over the aisle. The
// camera dollies down the aisle; on each word a picture races up the aisle door by door toward the camera, glowing through
// the smoked glass, light running along the cable trays, while the monitor shows it clearly with its label typed along the
// foot. On the charged words the breaker drops: every rack goes red and dark at once, the fans spin down under an alarm,
// and the monitor burns the charged words in orange. Words only from the plan
// (labels, the charged words); pictures from the inventory. Contract: README.md.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf } from '../plan-plates.js';
import { drawFit, fitRecipe } from './fit.js';
import { FOLEY_TOL, rotor } from './foley.js';

// ── Drawing helpers (copied per scene, as the contract asks: no shared edits) ─────────────────────

const PAPER = '#FEF9F3';
const ORANGE = '#FF5E1A';
const PRAG = '"Pragmatica Extended", sans-serif';
const ROB = 'Roboto, sans-serif';
const lerp = (a, b, x) => a + (b - a) * x;
const E = {
  out: (x) => 1 - Math.pow(1 - clamp(x), 3),
  out5: (x) => 1 - Math.pow(1 - clamp(x), 5),
  inout: (x) => { const y = clamp(x); return y < 0.5 ? 4 * y * y * y : 1 - Math.pow(-2 * y + 2, 3) / 2; },
};
function rng(seed) { let s = Math.floor(Math.abs(seed)) % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const GRADES = {
  documentary: { f: 'grayscale(.45) contrast(1.18) brightness(.8)', a: '#24303a', b: '#7a4a26', o: 0.5 },
  warm: { f: 'grayscale(.4) contrast(1.15) brightness(.82)', a: '#3a2a1e', b: '#8a4a1e', o: 0.5 },
  cold: { f: 'grayscale(.35) contrast(1.15) brightness(.85)', a: '#1c2c3c', b: '#4a5a6a', o: 0.45 },
};
const isLogo = (m) => m?.kind === 'logo' || m?.kind === 'headline' || (m?.flags ?? []).includes('logo');

/** A picture fitted to its slot by the shared fit rules (fit.js): `slot` is the slot as the viewer sees it ({ w, h, role,
 *  light, person }); drawn into (x, y, w, h) under the scene's grade (logos are never graded or cropped). */
function fitted(c, R, id, x, y, w, h, slot, o = {}) {
  const im = R.soft(id);
  if (!im) return null;
  const m0 = R.media[id] ?? {};
  const m = m0.width && m0.height ? m0 : { ...m0, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height };
  const r = fitRecipe(m, slot);
  const gr = r.mode === 'logo' ? null : GRADES[o.grade];
  drawFit(c, im, r, x, y, w, h, { alpha: o.alpha ?? 1, extra: `${gr ? gr.f : ''} ${o.extra ?? ''}`.trim() });
  if (gr) {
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
  return r;
}

function text(c, s, x, y, size, color, o = {}) {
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

function fitSize(c, s, max, width, font = PRAG, weight = 700) {
  c.save();
  c.font = `${weight} ${max}px ${font}`;
  const w = c.measureText(s).width;
  c.restore();
  return w > width ? Math.floor((max * width) / w) : max;
}

/** The map from the unit square onto a quad [TL, TR, BR, BL] (a plane seen in perspective). */
function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2; const dx2 = x3 - x2; const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2; const dy2 = y3 - y2; const dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1; const b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1; const e = y3 - y0 + h * y3;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; };
}

/** A flat picture (a canvas or image region) laid onto a quad in perspective, in thin vertical strips, on top of the
 *  current transform (so the camera moves it with the plate). */
function mapQuad(c, src, sx, sy, sw, sh, quad, n = 80) {
  const P = homography(quad);
  const ws = sw / n;
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 1) / n;
    const [ax, ay] = P(u0, 0);
    const [bx, by] = P(u1, 0);
    const [cx, cy] = P(u0, 1);
    c.save();
    c.transform((bx - ax) / ws, (by - ay) / ws, (cx - ax) / sh, (cy - ay) / sh, ax, ay);
    c.drawImage(src, sx + i * ws, sy, Math.min(ws * 1.6, sw - i * ws), sh, 0, 0, Math.min(ws * 1.6, sw - i * ws), sh);
    c.restore();
  }
}

/** The camera at zoom Z on (cx, cy), kept inside the plate; a punch and shake on the hit, `kick` pixels of jolt. */
function cam(c, t, tc, Z, cx, cy, kick = 0) {
  const d = t - tc;
  let z = Z;
  let sx = 0;
  let sy = kick;
  if (d >= 0) z *= 1 + 0.1 * Math.exp(-d * 6);
  else if (d > -0.15) z *= 1 - 0.025 * ((d + 0.15) / 0.15);
  if (d >= 0 && d < 0.45) {
    const a = 24 * Math.exp(-d * 9);
    const r = rng(Math.floor(t * 60) + 11);
    sx = (r() - 0.5) * 2 * a;
    sy += (r() - 0.5) * 2 * a;
  }
  const hx = W / 2 / z;
  const hy = H / 2 / z;
  const x = clamp(cx, hx, W - hx);
  const y = clamp(cy, hy, H - hy);
  c.setTransform(z, 0, 0, z, W / 2 - x * z + sx, H / 2 - y * z + sy);
  return { z, x, y };
}

/** Vignette, the light at the open and on the hit, an anamorphic streak, moving grain. */
function finish(c, R, t, tc, o = {}) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  const v = c.createRadialGradient(W / 2, H * 0.52, H * 0.22, W / 2, H * 0.52, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${o.vignette ?? 0.7})`);
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  const d = t - tc;
  let fl = d >= 0 ? (o.flash ?? 0.5) * Math.exp(-d * 9) : 0;
  if (t < 0.2) fl = Math.max(fl, 0.2 * Math.exp(-t * 14));
  if (fl > 0.01) {
    c.fillStyle = `rgba(${o.flashCol ?? '255,236,214'},${fl})`;
    c.fillRect(0, 0, W, H);
  }
  const a = d >= 0 ? Math.exp(-d * 3.2) * (o.streak ?? 1) : 0;
  if (a > 0.01) {
    const cy = o.hitY ?? H / 2;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const [h, al, col] of [[220, 0.16, o.streakCol ?? '255,140,60'], [60, 0.4, '255,190,140'], [10, 0.85, '255,245,235']]) {
      const lg = c.createLinearGradient(0, 0, W, 0);
      lg.addColorStop(0, `rgba(${col},0)`);
      lg.addColorStop(0.5, `rgba(${col},${al * a})`);
      lg.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = lg;
      c.fillRect(0, cy - h / 2, W, h);
    }
    c.restore();
  }
  const grain = R.soft('tex:grain');
  if (grain) {
    const r = rng(Math.floor(t * 24) + 1);
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.4;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

/** The plate under the camera, dimmed by `dark` (0 = as shot). */
function plate(c, R, name, dark = 0) {
  c.drawImage(R.plate(name), 0, 0, W, H);
  if (dark > 0.005) {
    c.fillStyle = `rgba(0,0,0,${dark})`;
    c.fillRect(-W, -H, 3 * W, 3 * H);
  }
}

/** The lab's mixer: `A` adds a sound at a gain; beds repeat their file; the 0.15 s breath before the hit stays clear. */
function mixer(p, bedLen = 4) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => {
    if (t + 0.01 < 0 || t > duration) return;
    out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead });
  };
  const bedA = (src, t, gain, len, L = bedLen) => { for (let s = t; s < t + len - 0.05; s += L - 0.15) A(src, s, gain, { trim: Math.min(L, t + len - s) }); };
  const riser = () => { const d = [3, 2.5, 2, 1.5, 1].find((x) => x <= gap - 0.05); if (d) A(CINE(`riser${Math.round(d * 10)}`), gap - d, 0.38); };
  const revcym = () => { const d = [1.6, 1, 0.5].find((x) => x <= gap - 0.05); if (d) A(CINE(`revcym${Math.round(d * 10)}`), gap - d, 0.42); };
  const done = () => out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
  return { A, bedA, riser, revcym, gap, done };
}

// ── Server Hall: the plan ───────────────────────────────────────────────────────────────────────

/** The plate's aisle (plates/server_hall-key): one-point perspective to VP; rack doors of equal depth on both walls, whose
 *  edges sit at x = VP ∓ 1/(A + B·k); the door glass runs from V0 to V1 of the way from the racks' top line to the floor. */
export const VP = [540, 925];
const SLOPE = 2.04;
const A = 0.00194;
const B = 0.0007;
export const DOORS = 15;
const V0 = 0.14;
const V1 = 0.93;
/** The picture's box on each wall, in plate pixels (the glass shows the part of it behind each door). */
const BOX = { left: [0, 330, 470, 1220], right: [610, 330, 470, 1220] };
/** The aisle display hanging over the aisle, three racks in. */
export const SIGN = [270, 560, 540, 340];
const RACE = 0.3;
const GAP = 0.2;
/** The camera (draw and the visual list read these): a surge down the aisle on frame 1 lasting `surge`, then the push from
 *  `push`. On the hit the burned word flickers every `flickStep` until `flick`, then holds. */
export const CAM = { surge: 0.4, push: 0.4 };
export const FLICK = { flick: 0.4, flickStep: 0.08 };
/** Visual changes this close (the foley tolerance) read as one moment to the eye: the visual list keeps them as one change. */
const SAME = FOLEY_TOL + 1e-6;

const edgeX = (k, side) => VP[0] + (side === 'left' ? -1 : 1) / (A + B * k);
const lineY = (x, v) => { const dy = Math.abs(VP[0] - x) * SLOPE; return VP[1] - dy + v * 2 * dy; };
/** Door k's glass on a wall, [TL, TR, BR, BL] (near edge first). */
export function doorGlass(k, side) {
  const x0 = edgeX(k, side);
  const x1 = edgeX(k + 1, side);
  const i = (x1 - x0) * 0.1;
  const a = x0 + i;
  const b = x1 - i;
  return [[a, lineY(a, V0)], [b, lineY(b, V0)], [b, lineY(b, V1)], [a, lineY(a, V1)]];
}

function serverPlan(choice, env) {
  const { duration, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: GAP });
  const labels = labelsOf(choice, env);
  const charged = chargedAt(choice, env, times[times.length - 1]);
  const tc = tcWithin(charged, 1.2, duration, 0.9);
  // Each picture races up the aisle door by door on its word (the first at once), each race ending before the next.
  const waves = [];
  choice.beats.forEach((b, i) => {
    if (times[i] >= tc - 0.12) { report(`hook_beat_late: ${b.asset} lands on the hit; every rack goes dark instead`); return; }
    // the first picture is on the monitor from frame 1 (a black screen is a dead first frame)
    const t = waves.length ? Math.max(times[i], waves[waves.length - 1].t + GAP) : 0;
    waves.push({ t: round(t), asset: b.asset, name: labels.find((l) => l.for === b.asset)?.text ?? null });
  });
  waves.forEach((w, i) => { w.race = round(Math.min(RACE, 0.85 * ((waves[i + 1]?.t ?? tc) - w.t))); });
  // The sign: each label on its word, typed in; the charged words in orange on the hit.
  const sign = [];
  for (const l of labels) {
    if (l.t >= tc - 0.1) { report(`hook_label_late: "${l.text}" lands on the hit; the sign shows the charged words`); continue; }
    const t = sign.length ? Math.max(l.t, sign[sign.length - 1].t + 0.15) : l.t;
    if (t < tc - 0.1) sign.push({ t: round(t), text: l.text });
  }
  const word = hitWord(choice.charged);
  const soundBeats = [...new Set([...waves.map((w) => w.t), ...sign.map((s) => s.t)])].sort((a, b) => a - b);
  // Every visual change the viewer sees (scenes/foley.js): the score answers each with its own small sound.
  const seen = [
    ...waves.flatMap((w, i) => [
      { t: w.t, what: i ? `the monitor cuts to ${w.asset}; its light races up the aisle` : `frame 1: ${w.asset} on the monitor, the camera surges in, light races up the aisle` },
      ...(w.t + w.race < tc - SAME ? [{ t: round(w.t + w.race), what: 'the light reaches the near doors: they flare' }] : []),
    ]),
    ...(CAM.push < tc - 0.1 ? [{ t: CAM.push, what: 'the dolly starts its push down the aisle' }] : []),
    ...sign.map((s) => ({ t: s.t, what: `"${s.text}" types along the monitor's foot` })),
    { t: tc, what: 'the hit: the breaker drops, every rack red and dark, the word burns in orange' },
    ...(tc + FLICK.flick < duration - 0.05 ? [{ t: round(tc + FLICK.flick), what: 'the burned word stops flickering and holds' }] : []),
  ].sort((a, b) => a.t - b.t);
  const visual = [];
  for (const v of seen) {
    const last = visual[visual.length - 1];
    if (last && v.t - last.t <= SAME && v.t !== tc) last.what += ` + ${v.what}`;
    else if (last && v.t - last.t <= SAME) { last.t = v.t; last.what = `${v.what} + ${last.what}`; }
    else visual.push({ t: round(v.t), what: v.what });
  }
  return {
    id: 'server_hall', duration, tc, waves, sign, word, visual,
    soundBeats, sound: { waves: waves.map((w) => ({ t: w.t, race: w.race })), sign: sign.map((s) => ({ t: s.t, n: s.text.replace(/\s/g, '').length })) },
    pulse: { beats: soundBeats.filter((t) => t > 0.12 && t < tc), charged: tc },
  };
}

export const plan = serverPlan;

// ── Server Hall: the score ──────────────────────────────────────────────────────────────────────

const SC = (n) => CINE(`sc-server_hall-${n}`);
const PL = (n) => CINE(`pl-${n}`);
/** The recorded hall (Higgsfield, voice-screened; lib/reel-ai-drama/hooks/scenes/recorded.mjs): the hall's air, the fans
 *  spinning up, the hall alarm. Named here (the kit is copied into each render, so no import from lib/). */
const REC = { hall: 'rec-hall', spinup: 'rec-spinup', alarm: 'rec-alarm' };
/** Round 3 foley (Higgsfield, voice-screened): a distinct small sound for every kind of visual change, 2–3 variants where a
 *  kind repeats, and the hall's own machinery (relay banks, drive seeks, the surge, the breaker, the racks dying). */
const FOL = {
  crt: ['rec-crt-a', 'rec-crt-b', 'rec-crt-c'],
  relays: ['rec-relays-a', 'rec-relays-b'],
  tube: ['rec-tube-a', 'rec-tube-b', 'rec-tube-c'],
  latch: ['rec-latch-a', 'rec-latch-b'],
  type: ['rec-type-a', 'rec-type-b'],
  seek: ['rec-seek-a', 'rec-seek-b'],
  dolly: 'rec-dolly', surge: 'rec-surge', breaker: 'rec-breaker', dying: 'rec-dying', buzz: 'rec-buzz',
};
const BED = 10;
export const sfx = ['fans', 'beep', 'race', 'pane', 'clunk', 'spindown', 'alarm', 'disk', ...Object.values(REC), ...Object.values(FOL).flat()].map((n) => `sc-server_hall-${n}`);

/** When door k lights in a wave: far doors first, racing toward the camera. */
const doorAt = (w, k) => w.t + ((DOORS - 1 - k) / (DOORS - 1)) * w.race;

function serverScore(p) {
  const { duration, tc } = p;
  const { waves, sign } = p.sound;
  const { A: add, bedA, riser, revcym, gap, done } = mixer(p);
  add(CINE('boom'), 0, 0.5); add(CINE('sub'), 0, 0.4); add(CINE('crack'), 0, 0.2);
  // The hall itself from frame 1: fans, air handling, the electrical hum, under everything until the breath; the racks
  // spin up hard as the camera surges in and the first picture lights the aisle.
  bedA(SC(REC.hall), 0, 0.55, gap, BED);
  add(SC(REC.spinup), 0, 0.42, { trim: Math.min(3, gap) });
  bedA(SC('fans'), 0, 0.6, gap); add(CINE('drone'), 0.25, 0.12, { trim: gap - 0.25 });
  for (let t = 0.35; t < gap - 0.3; t += 0.55) add(SC('disk'), t, 0.3);
  // Status chirps from racks down the aisle while nothing races, so a long, sparse line still hums with work.
  for (let t = 0.2; t < gap - 0.2; t += 0.3) if (!waves.some((w) => t > w.t - 0.1 && t < w.t + w.race + 0.1)) add(SC('beep'), t, 0.07);
  // Each wave: the light racing up the aisle, a beep from every other rack it reaches, a glassy tick on the near doors.
  waves.forEach((w, i) => {
    add(SC('race'), Math.max(0, w.t - 0.03), 0.6); if (i) add(CINE('air'), w.t - 0.12, 0.16);
    // the racks the light reaches spin up with it
    if (i) add(SC(REC.spinup), w.t, 0.3, { trim: Math.max(0.2, Math.min(0.6, gap - w.t)) });
    add(CINE(['pulse65', 'pulse98', 'pulse131', 'pulse196', 'pulse220'][Math.min(i, 4)]), w.t + w.race, 0.34);
    for (let k = DOORS - 1; k >= 0; k -= 2) add(SC('beep'), doorAt(w, k), 0.12 + 0.012 * (DOORS - k));
    for (let k = 3; k >= 0; k--) add(SC('pane'), doorAt(w, k), 0.32);
  });
  sign.forEach(({ t, n }) => { for (let k = 0; k < Math.min(n, 12); k++) add(SC('beep'), t + 0.035 * k, 0.09); });
  // Round 3 foley, layered on top: each visual change answered by its own small sound, variants handed out in turn.
  const crt = rotor(FOL.crt);
  const relays = rotor(FOL.relays);
  const tube = rotor(FOL.tube);
  const latch = rotor(FOL.latch);
  const type = rotor(FOL.type);
  waves.forEach((w) => {
    add(SC(crt()), w.t, 0.36); add(SC(relays()), w.t, 0.26);
    // the light reaching the camera: the near strip lights ping on and the near rack doors rattle on their latches
    if (w.t + w.race < tc - 0.06) { add(SC(tube()), round(w.t + w.race), 0.28); add(SC(latch()), round(w.t + w.race), 0.2); }
  });
  sign.forEach(({ t }) => add(SC(type()), t, 0.2));
  if (CAM.push < tc - 0.1) add(SC(FOL.dolly), CAM.push, 0.26, { trim: gap - CAM.push });
  // The hall at work under the line: drive heads seeking, then the power surging into the hit.
  [[0.12, FOL.seek[0]], [0.5, FOL.seek[1]]].forEach(([f, n]) => { if (gap * f < gap - 0.4) add(SC(n), round(gap * f), 0.16, { trim: gap - gap * f }); });
  const sd = Math.min(1.6, gap - 0.3);
  if (sd > 0.3) add(SC(FOL.surge), round(gap - sd), 0.3, { trim: sd });
  riser(); revcym();
  // The hit: the breaker, every rack dark and red, the fans winding down under an alarm.
  add(CINE('boom'), tc, 1); add(CINE('sub'), tc, 0.85); add(SC('clunk'), tc, 0.95); add(SC('spindown'), tc, 0.75); add(SC('alarm'), tc + 0.08, 0.42);
  add(SC(REC.alarm), tc + 0.08, 0.4);
  add(PL('chminor'), tc, 0.5); add(CINE('braam'), tc, 0.42); add(PL('powerdown'), tc, 0.45); add(PL('rumble'), tc, 0.45);
  [0, 0.03, 0.05, 0.08, 0.1, 0.13].forEach((d) => add(PL('relay'), tc + d, 0.38));
  add(FOLEY.whooshC[0], tc - 0.05, 0.38, { lead: true }); add(CINE('whoosh'), tc, 0.45); add(CINE('boom'), tc + 1.1, 0.2);
  // The hall goes dark and quiet, but its air stays: the room back, low, under the alarm.
  bedA(SC(REC.hall), tc + 0.2, 0.32, duration - tc - 0.2, BED);
  // The real breaker under the synth one, the racks dying, and the monitor's word settling with a buzz.
  add(SC(FOL.breaker), tc, 0.6); add(SC(FOL.dying), tc + 0.12, 0.45); add(SC(FOL.buzz), tc + FLICK.flick, 0.24);
  return done();
}

export const score = serverScore;

// ── Server Hall: the picture ────────────────────────────────────────────────────────────────────

/** A wave's picture for one wall, graded cold and lit like a screen, painted once. A photo is fitted to the wall (fit.js);
 *  a logo is not drawn as a mark there (a wordmark across fifteen doors reads as a smeared strip): the racks glow in its own
 *  colours instead, and the monitor shows it whole. */
function wallPicture(R, asset, side) {
  const [, , w, h] = BOX[side];
  return R.cached(`server-${asset}-${side}`, w, h, (g) => {
    g.fillStyle = '#05090e';
    g.fillRect(0, 0, w, h);
    const m = R.media[asset] ?? {};
    const im = R.soft(asset);
    if (im && isLogo(m)) {
      // light, not a picture: added over the racks (doors() screens it), stronger for a colourful mark than a grey one
      const iw = im.naturalWidth || im.width;
      const ih = im.naturalHeight || im.height;
      const chroma = Number.isFinite(m.regions?.chroma) ? m.regions.chroma : 0.4;
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      g.filter = `blur(34px) saturate(1.8) brightness(${(0.45 + 0.7 * clamp(chroma)).toFixed(2)})`;
      g.drawImage(im, 0, 0, iw, ih, -w * 0.3, -h * 0.05, w * 1.6, h * 1.1);
      g.filter = 'none';
    } else if (im) fitted(g, R, asset, 0, 0, w, h, { w, h, role: 'screen', light: 0.3 }, { grade: 'cold' });
    // behind smoked glass: soft, scanned
    g.filter = 'blur(5px)';
    g.drawImage(g.canvas, 0, 0);
    g.filter = 'none';
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 5) g.fillRect(0, y, w, 1.6);
  });
}

function quadPath(c, q) {
  c.beginPath();
  c.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < 4; i++) c.lineTo(q[i][0], q[i][1]);
  c.closePath();
}

/** The doors: each shows the picture of the latest wave that has reached it, flaring as it lands; red after the hit. */
function doors(c, R, P, t) {
  const d = t - P.tc;
  for (const side of ['left', 'right']) {
    const [bx, by, bw, bh] = BOX[side];
    for (let k = 0; k < DOORS; k++) {
      const q = doorGlass(k, side);
      let wave = null;
      for (const w of P.waves) if (t >= doorAt(w, k)) wave = w;
      c.save();
      quadPath(c, q);
      c.clip();
      if (d >= 0) {
        // every rack red at once, then down to a dull pulse with the alarm
        const a = 0.15 + 0.6 * Math.exp(-d / 0.18) + 0.12 * Math.max(0, Math.sin(d * 2 * Math.PI / 0.6));
        c.fillStyle = `rgba(150,12,6,${a})`;
        c.fillRect(q[0][0] - 2, 0, q[1][0] - q[0][0] + 4, H);
      } else if (wave) {
        const age = t - doorAt(wave, k);
        const far = k / DOORS;
        c.globalAlpha = 0.62 - 0.32 * far;
        // a logo's wall is its colours as light on the racks (screened, so the hall stays visible); a photo shows through
        if (isLogo(R.media[wave.asset])) c.globalCompositeOperation = 'screen';
        c.drawImage(wallPicture(R, wave.asset, side), bx, by, bw, bh);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        const flare = Math.exp(-age / 0.06);
        if (flare > 0.02) { c.fillStyle = `rgba(200,230,255,${0.3 * flare})`; c.fillRect(Math.min(q[0][0], q[1][0]) - 2, 0, Math.abs(q[1][0] - q[0][0]) + 4, H); }
        // the glass: a cool sheen down the door
        const lg = c.createLinearGradient(q[0][0], 0, q[1][0], 0);
        lg.addColorStop(0, 'rgba(180,210,240,0.10)');
        lg.addColorStop(0.5, 'rgba(180,210,240,0)');
        c.fillStyle = lg;
        c.fillRect(Math.min(q[0][0], q[1][0]) - 2, 0, Math.abs(q[1][0] - q[0][0]) + 4, H);
      }
      c.restore();
    }
  }
}

/** The light racing up the aisle on each wave: a glow along the cable trays and the floor edges, toward the camera. */
function races(c, P, t) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const w of P.waves) {
    const s = (t - w.t) / Math.max(0.05, w.race);
    if (s < 0 || s > 1.25) continue;
    const kf = (DOORS - 1) * (1 - clamp(s));
    const fade = s > 1 ? 1 - (s - 1) / 0.25 : 1;
    for (const side of ['left', 'right']) {
      const x = VP[0] + (side === 'left' ? -1 : 1) / (A + B * kf);
      for (const v of [0.06, 0.985]) {
        const y = lineY(x, v);
        const r = 30 + 160 * (1 - kf / DOORS);
        const rg = c.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, `rgba(190,225,255,${0.55 * fade})`);
        rg.addColorStop(1, 'rgba(60,120,200,0)');
        c.fillStyle = rg;
        c.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
    }
  }
  c.restore();
}

/** The aisle display: a monitor hung on two drop rods over the aisle, showing each picture as it races in, the label on
 *  its word typed along its foot; the charged words in orange on black on the hit. */
function sign(c, R, P, t) {
  const [x, y, w, h] = SIGN;
  const d = t - P.tc;
  for (const rx of [x + 70, x + w - 78]) {
    const lg = c.createLinearGradient(rx, 0, rx + 8, 0);
    lg.addColorStop(0, '#2a3038');
    lg.addColorStop(0.5, '#6a7480');
    lg.addColorStop(1, '#1a1e24');
    c.fillStyle = lg;
    c.fillRect(rx, y - 330, 8, 322);
  }
  c.fillStyle = '#07090c';
  c.fillRect(x - 14, y - 14, w + 28, h + 28);
  c.strokeStyle = 'rgba(160,180,200,0.4)';
  c.lineWidth = 2;
  c.strokeRect(x - 14, y - 14, w + 28, h + 28);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = '#03060a';
  c.fillRect(x, y, w, h);
  let wave = null;
  for (const wv of P.waves) if (t >= wv.t) wave = wv;
  let s = null;
  for (const it of P.sign) if (t >= it.t) s = it;
  if (d >= 0) {
    c.fillStyle = `rgba(150,12,6,${0.5 * Math.exp(-d / 0.15)})`;
    c.fillRect(x, y, w, h);
    if (P.word) {
      const on = d < FLICK.flick ? (Math.floor(d / FLICK.flickStep) % 2 === 0 ? 1 : 0.4) : 1;
      text(c, P.word, x + w / 2, y + h / 2 + 4, fitSize(c, P.word, 150, w - 50), ORANGE, { blur: 34, shadow: 'rgba(255,94,26,0.95)', dy: 0, alpha: on });
    }
  } else if (wave) {
    const age = t - wave.t;
    fitted(c, R, wave.asset, x, y, w, h, { w, h, role: 'screen', light: 0.45, person: wave.name }, { grade: 'cold', extra: `brightness(${(1 + 0.8 * Math.exp(-age / 0.1)).toFixed(3)})` });
  }
  if (s && d < 0) {
    const shown = s.text.slice(0, Math.max(1, Math.floor((t - s.t) / 0.035) + 1));
    const size = fitSize(c, s.text, 64, w - 60);
    const lg = c.createLinearGradient(0, y + h * 0.55, 0, y + h);
    lg.addColorStop(0, 'rgba(0,0,0,0)');
    lg.addColorStop(1, 'rgba(0,0,0,0.75)');
    c.fillStyle = lg;
    c.fillRect(x, y + h * 0.55, w, h * 0.45);
    text(c, shown, x + w / 2, y + h - 46, size, PAPER, { blur: 16, shadow: 'rgba(0,0,0,0.9)', dy: 0 });
  }
  c.fillStyle = 'rgba(0,0,0,0.16)';
  for (let yy = y; yy < y + h; yy += 4) c.fillRect(x, yy, w, 1.4);
  const gl = c.createLinearGradient(x, y, x + w * 0.6, y + h);
  gl.addColorStop(0, 'rgba(200,220,240,0.09)');
  gl.addColorStop(0.45, 'rgba(200,220,240,0)');
  c.fillStyle = gl;
  c.fillRect(x, y, w, h);
  c.restore();
  // the screen lights the air and racks around it
  c.save();
  c.globalCompositeOperation = 'screen';
  const rg = c.createRadialGradient(x + w / 2, y + h / 2, 40, x + w / 2, y + h / 2, 520);
  rg.addColorStop(0, d >= 0 ? 'rgba(255,90,30,0.3)' : `rgba(150,190,230,${wave ? 0.16 : 0.04})`);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = rg;
  c.fillRect(x - 520, y - 520, w + 1040, h + 1040);
  c.restore();
}

function serverDraw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  // A dolly down the aisle: a quick surge on frame 1, then a push that speeds up into the hit; a jolt on every wave.
  const surge = E.out(clamp(t / CAM.surge));
  const push = Math.pow(clamp((t - CAM.push) / Math.max(0.2, tc - CAM.push)), 1.8);
  const Z = 1.0 + 0.1 * surge + 0.24 * push + (d >= 0 ? 0.03 * clamp(d / 1.5) : 0);
  const last = P.waves.reduce((m, w) => (t >= w.t ? Math.max(m, w.t) : m), -9);
  cam(c, t, tc, Z * (1 + 0.012 * Math.exp(-(t - last) / 0.06)), 540, lerp(960, 860, push), 6 * Math.exp(-(t - last) / 0.05));
  plate(c, R, 'server_hall-key', d >= 0 ? 0.55 * E.out(d / 0.1) : 0.05);
  doors(c, R, P, t);
  races(c, P, t);
  if (d >= 0) {
    // the aisle's own light goes: a red wash pulsing with the alarm
    c.save();
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = `rgba(255,${Math.round(120 - 60 * Math.exp(-d / 0.3))},${Math.round(110 - 60 * Math.exp(-d / 0.3))},1)`;
    c.fillRect(-W, -H, 3 * W, 3 * H);
    c.restore();
  }
  sign(c, R, P, t);
  finish(c, R, t, tc, { hitY: H / 2, streak: 0.45, flash: 0.25, streakCol: '255,80,40' });
}

export const draw = serverDraw;
export const plates = ['server_hall-key'];
export const textures = ['grain'];
export const opening = { name: 'cine/boom', level_db: -1.4 };
