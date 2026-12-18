// Trading Floor (scene hook, 2026-12-18): valuations, crashes, huge bets. A dark trading floor (plates/trading_floor-key,
// generated photoreal set) under a giant LED board, ticker walls behind the desks. Frame 1 is tight on the board as the
// first picture wipes on; the camera pulls back over the floor while each picture lights on its word, its name lighting
// letter by letter beside it, the labels run along the ticker walls, and the number climbs (or falls) with the line, a
// chart drawing under it. On the charged words the bell rings and everything freezes on the real figure in orange: the
// board, the chart, every ticker. Words only from the plan (labels, the figure as said). Contract: README.md.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, moneyFigure, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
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
  if (t < 0.2) fl = Math.max(fl, (o.open ?? 0.2) * Math.exp(-t * 14));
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

// ── Trading Floor: the plan ─────────────────────────────────────────────────────────────────────

/** The plate's big LED board and the three ticker walls behind the desks [TL, TR, BR, BL], in plate pixels. */
export const BOARD = [[175, 456], [894, 181], [910, 740], [194, 810]];
export const TICKERS = [
  [[156, 860], [512, 880], [512, 944], [157, 945]],
  [[649, 881], [896, 872], [896, 947], [650, 947]],
  [[922, 881], [1020, 878], [1021, 939], [924, 939]],
];
const FW = 1600;
const FH = 1000;
const TW = 2400;
const TH = 120;
const GAP = 0.2;
/** The camera's moves (draw and the visual list read these): the pull back off the board starts at `pull` and takes
 *  `pullLen`; the push onto the counter starts at `push`. */
export const CAM = { pull: 0.05, pullLen: 0.5, push: 0.55 };
/** Visual changes this close (the foley tolerance) read as one moment to the eye: the visual list keeps them as one change. */
const SAME = FOLEY_TOL + 1e-6;
const DOWN = /\b(?:crash(?:ed|es)?|fell|fall(?:s|ing)?|lost|los(?:e|es|ing)|wiped|plunge[sd]?|dropped|drop|sank|collapsed?|tumbled|down)\b/i;
const UNITS = [[1e12, 'TRILLION'], [1e9, 'BILLION'], [1e6, 'MILLION']];

/** How a sum reads on the board at value v of a figure: "$12.4 BILLION" while it counts, whole when it lands. */
export function figureText(v, to, sign = '') {
  const [u, name] = UNITS.find(([x]) => to >= x) ?? [1, ''];
  if (u === 1) return `${sign}$${Math.round(v).toLocaleString('en-US')}`;
  const n = v / u;
  const s = Math.abs(v - to) < 1e-6 * to ? String(Math.round(n * 100) / 100) : n.toFixed(1);
  return `${sign}$${s} ${name}`;
}

const SPOKEN = /^(?:A|AN|ONE|\$?\d[\d.,]*)\s+(?:THOUSAND|MILLION|BILLION|TRILLION)$/;
const UNIT_WORD = /^(?:THOUSAND|MILLION|BILLION|TRILLION)$/;

/** The figure split for the board: the head (sign and number, whose digits or letters spin) and the unit (readable once
 *  the climb starts, it is said); each spinning character locks left to right, the last on the hit. Pure. */
export function reels(final, climbAt, tc) {
  const parts = final.split(' ');
  const unit = parts.length > 1 && UNIT_WORD.test(parts[parts.length - 1]) ? parts[parts.length - 1] : '';
  const head = unit ? parts.slice(0, -1).join(' ') : final;
  const spin = [...head].map((ch, i) => (/[0-9A-Z]/.test(ch) ? i : -1)).filter((i) => i >= 0);
  const gap = tc - 0.15;
  const locks = spin.map((_, j) => (j === spin.length - 1 ? round(tc) : round(Math.max(climbAt, gap - 0.1 - 0.13 * (spin.length - 2 - j)))));
  return { head, unit, spin, locks };
}

function tradingPlan(choice, env) {
  const { duration, media, words, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: GAP });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i], m: media[b.asset] }));
  const labels = labelsOf(choice, env);
  const charged = chargedAt(choice, env, beats[beats.length - 1].t);
  const tc = tcWithin(charged, 1.2, duration, 0.9);
  // The board's channels: each picture on its word (the first lights at once), with the name a label gives it.
  const channels = [];
  for (const b of beats) {
    if (b.t >= tc - 0.12) { report(`hook_beat_late: ${b.asset} lands on the hit; the board freezes on the figure instead`); continue; }
    // the first picture is lit on the board from frame 1 (a dark board is a dead first frame)
    const t = channels.length ? Math.max(b.t, channels[channels.length - 1].t + GAP) : 0;
    const named = labels.find((l) => l.for === b.asset);
    channels.push({ t: round(t), asset: b.asset, name: named?.text ?? (personName(b.m) || null) });
  }
  if (!channels.length) channels.push({ t: 0.05, asset: beats[0].asset, name: null });
  // A free label lights on the board's name slot on its word, and every label runs on the tickers from its word.
  const names = channels.filter((c) => c.name).map((c) => ({ t: c.t, text: c.name }));
  for (const l of labels) {
    if (l.for) continue;
    if (l.t >= tc - 0.12) { report(`hook_label_late: "${l.text}" lands on the hit`); continue; }
    names.push({ t: l.t, text: l.text });
  }
  names.sort((a, b) => a.t - b.t);
  const fig = moneyFigure(choice.charged) ?? moneyFigure(labels.map((l) => l.text).join(' '));
  const said = (words ?? []).filter((w) => w.start <= tc + 0.6).map((w) => w.text).join(' ');
  const down = DOWN.test(said);
  const word = fig ? null : hitWord(choice.charged);
  const climbAt = round(clamp(Math.max((names[names.length - 1]?.t ?? 0) + 0.25, tc - 1.1), channels[0].t + 0.2, tc - 0.3));
  // The counter shows only the script's own figure: its digits spin (unreadable reels) and lock one by one, the last on the
  // hit. A spoken figure ("a billion") counts the same way, as said.
  const final = fig ? figureText(fig.value, fig.value, down ? '−' : '') : SPOKEN.test(word ?? '') ? word : null;
  const counter = final ? { from: channels[0].t, climbAt, final, ...reels(final, climbAt, tc), down } : null;
  const shown = counter ? null : word;
  const tape = [...new Set(labels.filter((l) => l.t < tc - 0.12).map((l) => l.text))];
  const soundBeats = [...new Set([...channels.map((c) => c.t), ...names.map((n) => n.t)])].sort((a, b) => a - b);
  const tapeTimes = labels.filter((l) => l.t < tc - 0.12).map((l) => ({ t: l.t, text: l.text }));
  // Every visual change the viewer sees (scenes/foley.js): the score answers each with its own small sound.
  const seen = [
    ...channels.map((c, i) => ({ t: c.t, what: i ? `the board switches to ${c.asset}` : `frame 1: the board lit on ${c.asset}` })),
    { t: CAM.pull, what: 'the camera pulls back off the board' },
    ...(CAM.push < tc - 0.1 ? [{ t: CAM.push, what: 'the camera starts its push onto the counter' }] : []),
    ...names.map((n) => ({ t: n.t, what: `the name slot lights "${n.text}" letter by letter` })),
    ...tapeTimes.map((l) => ({ t: l.t, what: `the ticker walls take "${l.text}"` })),
    ...(counter ? [{ t: counter.climbAt, what: "the counter's reels start spinning" }, ...counter.locks.filter((t) => t < tc - SAME).map((t, j) => ({ t, what: `digit ${j + 1} locks` }))] : []),
    { t: tc, what: 'the hit: the board, the chart and every ticker freeze on the figure' },
  ].sort((a, b) => a.t - b.t);
  const visual = [];
  for (const v of seen) {
    const last = visual[visual.length - 1];
    if (last && v.t - last.t <= SAME && v.t !== tc) last.what += ` + ${v.what}`;
    else if (last && v.t - last.t <= SAME) { last.t = v.t; last.what = `${v.what} + ${last.what}`; }
    else visual.push({ t: round(v.t), what: v.what });
  }
  return {
    id: 'trading_floor', duration, tc, channels, visual, names, counter, word: shown, down, tape, tapeTimes,
    soundBeats, sound: { channels: channels.map((c) => c.t), names: names.map((n) => ({ t: n.t, n: n.text.replace(/\s/g, '').length })), climbAt, counter: !!counter, locks: counter ? counter.locks : [], tape: labels.filter((l) => l.t < tc - 0.12).map((l) => l.t), down },
    pulse: { beats: soundBeats.filter((t) => t > 0.12 && t < tc), charged: tc },
  };
}

export const plan = tradingPlan;

// ── Trading Floor: the score ────────────────────────────────────────────────────────────────────

const SC = (n) => CINE(`sc-trading_floor-${n}`);
const PL = (n) => CINE(`pl-${n}`);
/** The recorded floor (Higgsfield, voice-screened; lib/reel-ai-drama/hooks/scenes/recorded.mjs): the room, the closing
 *  bell, the ticker digits rolling. Named here (the kit is copied into each render, so no import from lib/). */
const REC = { floor: 'rec-floor', bell: 'rec-bell', ticker: 'rec-ticker' };
/** Round 3 foley (Higgsfield, voice-screened): a distinct small sound for every kind of visual change, 2–3 variants where a
 *  kind repeats, and the floor's signature life (desk phones, frantic typing, paper thrown on the bell). */
const FOL = {
  panel: ['rec-panel-a', 'rec-panel-b', 'rec-panel-c'],
  letters: ['rec-letters-a', 'rec-letters-b'],
  tape: ['rec-tape-a', 'rec-tape-b'],
  latch: ['rec-latch-a', 'rec-latch-b', 'rec-latch-c'],
  pull: 'rec-pullback', push: 'rec-push', spin: 'rec-spin',
  phone: ['rec-phone-a', 'rec-phone-b'], typing: ['rec-typing-a', 'rec-typing-b'], paper: 'rec-paper',
};
const BED = 10;
const TICK = 2.48;
/** The recorded bell's big strike sits 0.28 s into the file. */
const BELL_STRIKE = 0.28;
export const sfx = ['room', 'blip', 'blip2', 'board', 'count', 'bell', 'freeze', ...Object.values(REC), ...Object.values(FOL).flat()].map((n) => `sc-trading_floor-${n}`);

function tradingScore(p) {
  const { duration, tc } = p;
  const { channels, names, climbAt, counter, down, locks = [], tape = [] } = p.sound;
  const { A, bedA, riser, revcym, gap, done } = mixer(p);
  A(CINE('boom'), 0, 0.5); A(CINE('sub'), 0, 0.4); A(CINE('crack'), 0, 0.2);
  // The floor itself from frame 1: keyboards, far phones, the hum of the screens, under everything until the breath.
  bedA(SC(REC.floor), 0, 0.5, gap, BED);
  bedA(SC('room'), 0, 0.6, gap); A(CINE('drone'), 0.25, 0.12, { trim: gap - 0.25 });
  // The ticker walls rolling from the first label they carry, the board's reels rolling hard from the climb to the breath.
  const tick0 = tape.length ? tape[0] : null;
  if (tick0 != null && (counter ? climbAt : gap) - tick0 > 0.2) bedA(SC(REC.ticker), tick0, 0.22, (counter ? climbAt : gap) - tick0, TICK);
  if (counter && gap - climbAt > 0.15) bedA(SC(REC.ticker), climbAt, 0.42, gap - climbAt, TICK);
  // Each digit locking in place: a latch and a flip, on the frame it stops.
  locks.forEach((t) => { if (t < tc - 0.01) { A(PL('clunk'), t, 0.34); A(SC('count'), t, 0.4); } });
  // The tickers: a blip as each quote passes, faster and louder into the hit.
  for (let t = 0.1, i = 0; t < gap - 0.04; i++) { A(SC(i % 2 ? 'blip2' : 'blip'), t, 0.14 + 0.16 * (t / gap)); t += lerp(0.16, 0.07, clamp(t / gap)); }
  // The board: a power thump as each picture lights, a note on each, a click as each letter of a name lights.
  channels.forEach((t, i) => { A(SC('board'), t, 0.75); A(CINE(['pulse65', 'pulse98', 'pulse131', 'pulse196'][Math.min(i, 3)]), t, 0.36); A(PL('glass392'), t + 0.02, 0.16); if (i) A(CINE('air'), t - 0.12, 0.16); });
  names.forEach(({ t, n }) => { for (let k = 0; k < Math.min(n, 14); k++) A(SC('count'), t + 0.03 + 0.03 * k, 0.32); });
  // The number climbing: clicks that speed up into the hit.
  if (counter) rollS(climbAt, gap - 0.03, 16).forEach((t, i) => A(SC('count'), t, 0.3 + 0.025 * i));
  riser(); revcym();
  // Round 3 foley, layered on top: each visual change answered by its own small sound, variants handed out in turn.
  const panel = rotor(FOL.panel);
  const letters = rotor(FOL.letters);
  const tapeS = rotor(FOL.tape, 1);
  const latch = rotor(FOL.latch);
  channels.forEach((t, i) => A(SC(panel()), t, i ? 0.42 : 0.32));
  names.forEach(({ t }) => A(SC(letters()), t, 0.2));
  tape.forEach((t) => A(SC(tapeS()), t, 0.17));
  A(SC(FOL.pull), CAM.pull, 0.36);
  if (CAM.push < tc - 0.1) A(SC(FOL.push), CAM.push, 0.22, { trim: gap - CAM.push });
  if (counter) { A(SC(FOL.spin), climbAt, 0.3); locks.forEach((t) => A(SC(latch()), t, t < tc - 0.01 ? 0.36 : 0.55)); }
  // The floor's own life under the line: desk phones going and frantic typing, low, never on the hit.
  [[0.07, FOL.typing[0], 0.16], [0.22, FOL.phone[0], 0.13], [0.45, FOL.typing[1], 0.15], [0.68, FOL.phone[1], 0.12]].forEach(([f, n, g]) => { if (gap * f < gap - 0.4) A(SC(n), round(gap * f), g, { trim: gap - gap * f }); });
  // The hit: the bell, the whole board freezing on the figure.
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(CINE('crack'), tc, 0.4); A(SC('bell'), tc, 0.75); A(SC('freeze'), tc, 0.7);
  A(SC(REC.bell), tc - BELL_STRIKE, 0.6);
  A(PL(down ? 'chminor' : 'chmajor'), tc, 0.5); A(CINE('braam'), tc, 0.4); if (!down) A(PL('shimmer'), tc, 0.35);
  [0, 0.015, 0.03, 0.045].forEach((d) => A(PL('clunk'), tc + d, 0.3));
  A(FOLEY.whooshC[0], tc - 0.05, 0.38, { lead: true }); A(CINE('whoosh'), tc, 0.45); A(CINE('boom'), tc + 1, 0.2);
  bedA(SC('room'), tc + 0.25, 0.32, duration - tc - 0.25);
  // The floor reacts: a beat of frozen hush, then the room comes back under the bell.
  bedA(SC(REC.floor), tc + 0.3, 0.6, duration - tc - 0.3, BED);
  // ... and the traders throw their paper on the bell; a phone and the keyboards start again under it.
  A(SC(FOL.paper), tc + 0.18, 0.3); A(SC(FOL.typing[0]), tc + 0.55, 0.12); A(SC(FOL.phone[1]), tc + 0.8, 0.1);
  return done();
}
const rollS = (a, b, n) => Array.from({ length: n }, (_, i) => round(a + (b - a) * Math.pow(i / Math.max(1, n - 1), 0.55)));

export const score = tradingScore;

// ── Trading Floor: the picture ──────────────────────────────────────────────────────────────────

/** The LED pitch: a dark lattice over anything a board shows. */
function leds(g, w, h, pitch, a) {
  g.fillStyle = `rgba(0,0,0,${a})`;
  for (let x = 0; x < w; x += pitch) g.fillRect(x, 0, pitch * 0.28, h);
  for (let y = 0; y < h; y += pitch) g.fillRect(0, y, w, pitch * 0.28);
}


/** How far the chart has risen at t (0 to 1): a creep while the story builds, then a climb that speeds into the hit. It
 *  shapes the line only; no number is ever drawn from it. */
function rise(k, t, tc) {
  if (t >= tc) return 1;
  if (t < k.from) return 0;
  const creep = 0.06 * clamp((t - k.from) / Math.max(0.1, k.climbAt - k.from));
  if (t < k.climbAt) return creep;
  const u = clamp((t - k.climbAt) / Math.max(0.1, tc - k.climbAt));
  return Math.min(0.999, creep + (1 - creep) * Math.pow(u, 2.2));
}

/** One reel of the counter, spinning: soft bars scrolling down through the cell under a vertical blur, faded at top and
 *  bottom. Never a character, so no invented figure can ever be read. `v` is its speed in cells a second. */
function reel(g, x, y, w, h, t, v, seed) {
  g.save();
  g.beginPath();
  g.rect(x, y - h / 2, w, h);
  g.clip();
  const step = h * 0.7;
  const ph = (t * v * step + seed * 37) % step;
  g.filter = `blur(${Math.round(5 + Math.min(9, v * 0.5))}px)`;
  g.fillStyle = PAPER;
  for (let k = -2; k < 3; k++) {
    const yy = y - h / 2 + ph + k * step;
    g.globalAlpha = 0.5;
    g.fillRect(x + w * 0.2, yy, w * 0.6, h * 0.1);
    g.fillRect(x + w * 0.2, yy + h * 0.1, w * 0.12, h * 0.22);
    g.fillRect(x + w * 0.68, yy + h * 0.28, w * 0.12, h * 0.2);
    g.globalAlpha = 0.25 + Math.min(0.35, v * 0.02);
    g.fillRect(x + w * 0.46, yy - h * 0.3, w * 0.08, h * 0.6);
  }
  g.filter = 'none';
  g.globalAlpha = 1;
  const lg = g.createLinearGradient(0, y - h / 2, 0, y + h / 2);
  lg.addColorStop(0, 'rgba(3,7,13,0.95)');
  lg.addColorStop(0.32, 'rgba(3,7,13,0)');
  lg.addColorStop(0.68, 'rgba(3,7,13,0)');
  lg.addColorStop(1, 'rgba(3,7,13,0.95)');
  g.fillStyle = lg;
  g.fillRect(x, y - h / 2, w, h);
  g.restore();
}

/** The counter before the hit: the figure's sign and locked digits readable, each unlocked digit a spinning reel (slow
 *  while the story builds, fast in the climb), the unit lit once the climb starts. */
function counterFace(g, k, t, tc, cy) {
  const size = fitSize(g, k.final, 220, 1500);
  g.save();
  g.font = `700 ${size}px ${PRAG}`;
  const wOf = (s) => g.measureText(s).width;
  const total = wOf(k.final);
  const x0 = 800 - total / 2;
  g.restore();
  const climb = clamp((t - k.climbAt) / Math.max(0.1, tc - k.climbAt));
  const v = 5 + 17 * climb * climb;
  const style = { align: 'left', blur: 22, shadow: 'rgba(0,0,0,0.8)', dy: 0 };
  [...k.head].forEach((ch, i) => {
    g.save();
    g.font = `700 ${size}px ${PRAG}`;
    const x = x0 + wOf(k.head.slice(0, i));
    const w = wOf(ch);
    g.restore();
    const j = k.spin.indexOf(i);
    if (j >= 0 && t < k.locks[j]) reel(g, x, cy, w, size * 1.05, t, v, i);
    else {
      const lockAge = j >= 0 ? t - k.locks[j] : 9;
      text(g, ch, x, cy + (lockAge < 0.06 ? size * 0.12 * (1 - lockAge / 0.06) : 0), size, PAPER, style);
    }
  });
  if (k.unit && t >= k.climbAt) {
    g.save();
    g.font = `700 ${size}px ${PRAG}`;
    const x = x0 + wOf(`${k.head} `);
    g.restore();
    text(g, k.unit, x, cy, size, PAPER, { ...style, alpha: clamp((t - k.climbAt) / 0.08) });
  }
}

/** The big board, flat: the picture panel, the name lit letter by letter, the chart and the counter; frozen on the hit. */
function boardFace(R, P, t) {
  const fc = R.canvas('trading-face', FW, FH);
  const g = fc.getContext('2d');
  const tc = P.tc;
  const d = t - tc;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#03070d';
  g.fillRect(0, 0, FW, FH);
  let ch = null;
  for (const c of P.channels) if (t >= c.t) ch = c;
  // On the hit the board clears to the figure alone, frozen, as big as the board takes it.
  if (d >= 0) {
    const big = P.counter ? P.counter.final : P.word;
    if (big) {
      const pop = 1 + 0.1 * Math.exp(-d / 0.08);
      g.save();
      g.translate(800, 520);
      g.scale(pop, pop);
      textLines2(g, big, 0, 0, 330, 1500);
      g.restore();
    }
    if (d < 0.08) { g.fillStyle = `rgba(255,255,255,${0.7 * (1 - d / 0.08)})`; g.fillRect(0, 0, FW, FH); }
    leds(g, FW, FH, 9, 0.32);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    for (let i = 1; i < 4; i++) { g.fillRect((FW * i) / 4 - 2, 0, 4, FH); g.fillRect(0, (FH * i) / 4 - 2, FW, 4); }
    return fc;
  }
  if (ch) {
    const age = t - ch.t;
    // a picture comes on as an LED wipe from the top, bright at first
    const wipe = ch === P.channels[0] && ch.t <= 0.02 ? 1 : clamp(age / 0.12);
    g.save();
    g.beginPath();
    g.rect(40, 40, 760, 430 * wipe);
    g.clip();
    // the panel is 760 × 430 on the flat face; on screen it reads about 0.6 of that (the board's warp and the camera)
    fitted(g, R, ch.asset, 40, 40, 760, 430, { w: 456, h: 258, role: 'screen', light: 0.55, person: ch.name }, { grade: 'cold', extra: `brightness(${(1.1 + 0.5 * Math.exp(-age / 0.12)).toFixed(3)})` });
    g.restore();
    if (wipe < 1) { g.fillStyle = 'rgba(220,235,255,0.8)'; g.fillRect(40, 40 + 430 * wipe - 4, 760, 8); }
  }
  // the name slot: the latest name, letter by letter
  let nm = null;
  for (const n of P.names) if (t >= n.t) nm = n;
  if (nm && d < 0) {
    const shown = nm.text.slice(0, Math.max(1, Math.floor((t - nm.t) / 0.03) + 1));
    const size = fitSize(g, `${nm.text} ▲`, 160, 1480);
    text(g, `${shown}${shown.length === nm.text.length ? (P.down ? ' ▼' : ' ▲') : ''}`, 50, 545, size, PAPER, { align: 'left', blur: 18, shadow: 'rgba(160,200,255,0.5)', dy: 0 });
  }
  // the chart: a line drawn left to right with the line spoken, rising (or falling) with the counter
  const k = P.counter;
  const prog = clamp(t / tc);
  const N = Math.max(2, Math.floor(prog * 120));
  const r = rng(77);
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const x = 840 + (720 * i) / 120;
    const tt = (i / 120) * tc;
    const f = k ? rise(k, tt, tc) : Math.pow(i / 120, 1.6);
    const wob = (r() - 0.5) * 38 * (1 - f * 0.6);
    const y = P.down ? 70 + 380 * f + wob * 0.6 : 450 - 380 * f + wob * 0.6;
    pts.push([x, clamp(y, 50, 465)]);
  }
  if (pts.length > 1) {
    g.save();
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.lineTo(pts[pts.length - 1][0], 470);
    g.lineTo(840, 470);
    g.closePath();
    g.fillStyle = 'rgba(254,249,243,0.07)';
    g.fill();
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.strokeStyle = d >= 0 ? ORANGE : 'rgba(254,249,243,0.85)';
    g.lineWidth = 7;
    g.shadowColor = d >= 0 ? 'rgba(255,94,26,0.9)' : 'rgba(180,210,255,0.6)';
    g.shadowBlur = 18;
    g.stroke();
    g.restore();
  }
  // the counter: its reels spinning and locking, then frozen orange on the real figure
  if (k && d < 0 && t >= k.climbAt) counterFace(g, k, t, tc, 800);
  const big = d >= 0 ? (k ? k.final : P.word) : null;
  if (big) {
    const size = fitSize(g, (k ? k.final : big), d >= 0 ? 250 : 220, 1500);
    const pop = d >= 0 ? 1 + 0.12 * Math.exp(-d / 0.08) : 1;
    g.save();
    g.translate(800, 800);
    g.scale(pop, pop);
    text(g, big, 0, 0, size, d >= 0 ? ORANGE : PAPER, { blur: d >= 0 ? 40 : 22, shadow: d >= 0 ? 'rgba(255,94,26,0.85)' : 'rgba(0,0,0,0.8)', dy: 0 });
    g.restore();
  }
  if (d >= 0 && d < 0.08) { g.fillStyle = `rgba(255,255,255,${0.7 * (1 - d / 0.08)})`; g.fillRect(0, 0, FW, FH); }
  leds(g, FW, FH, 9, 0.32);
  // the board's panel seams
  g.fillStyle = 'rgba(0,0,0,0.6)';
  for (let i = 1; i < 4; i++) { g.fillRect((FW * i) / 4 - 2, 0, 4, FH); g.fillRect(0, (FH * i) / 4 - 2, FW, 4); }
  return fc;
}

/** The frozen figure: one line when it fits big, else two (the sum over its unit). */
function textLines2(g, s, x, y, max, width) {
  const one = fitSize(g, s, max, width);
  const parts = s.split(' ');
  if (one >= max * 0.7 || parts.length < 2) { text(g, s, x, y, one, ORANGE, { blur: 44, shadow: 'rgba(255,94,26,0.9)', dy: 0 }); return; }
  const a = parts.slice(0, -1).join(' ');
  const b = parts[parts.length - 1];
  const size = Math.min(fitSize(g, a, max, width), fitSize(g, b, max, width));
  text(g, a, x, y - size * 0.55, size, ORANGE, { blur: 44, shadow: 'rgba(255,94,26,0.9)', dy: 0 });
  text(g, b, x, y + size * 0.55, size, ORANGE, { blur: 44, shadow: 'rgba(255,94,26,0.9)', dy: 0 });
}

/** A ticker wall, flat: the labels running past, faster into the hit, then every wall frozen on the figure. */
function tickerFace(R, P, t, n) {
  const fc = R.canvas(`trading-tick${n}`, TW, TH);
  const g = fc.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#04080c';
  g.fillRect(0, 0, TW, TH);
  const d = t - P.tc;
  g.font = `700 84px ${ROB}`;
  g.textBaseline = 'middle';
  if (d >= 0) {
    const s = P.counter ? P.counter.final : P.word ?? '';
    g.textAlign = 'center';
    g.fillStyle = ORANGE;
    g.shadowColor = 'rgba(255,94,26,0.8)';
    g.shadowBlur = 16;
    g.fillText(s, TW / 2, TH / 2 + 4);
  } else {
    const items = P.tapeTimes.filter((l) => t >= l.t).map((l) => l.text);
    if (items.length) {
      const run = `${items.join(P.down ? '  ▼  ' : '  ▲  ')}  ${P.down ? '▼' : '▲'}    `;
      const w = g.measureText(run).width;
      // speed builds toward the hit: the position is the integral of the speed
      const v0 = 380;
      const x = -((v0 * t + 900 * Math.pow(clamp(t / P.tc), 3) * P.tc / 4 + n * 517) % w);
      g.textAlign = 'left';
      g.fillStyle = 'rgba(254,249,243,0.92)';
      g.shadowColor = 'rgba(160,200,255,0.5)';
      g.shadowBlur = 10;
      for (let xx = x; xx < TW; xx += w) g.fillText(run, xx, TH / 2 + 4);
    }
  }
  g.shadowBlur = 0;
  leds(g, TW, TH, 8, 0.38);
  return fc;
}

function tradingDraw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  const Q = homography(BOARD);
  const pic = Q(0.25, 0.32);
  const cnt = Q(0.5, 0.78);
  // Tight on the board's picture as it lights, a fast pull back to the floor, then a push onto the counter.
  const wp = E.inout(clamp((t - CAM.pull) / CAM.pullLen));
  const push = Math.pow(clamp((t - CAM.push) / Math.max(0.2, tc - CAM.push)), 1.8);
  const Z = lerp(1.95, 1.1 + 0.2 * push, wp);
  const aim = [lerp(pic[0], lerp(540, cnt[0], push), wp), lerp(pic[1], lerp(860, cnt[1] + 120, push), wp)];
  // Once pulled back, keep the board's left edge in frame, so the picture and the name slot on it are never cut off.
  if (wp > 0.5) aim[0] = Math.min(aim[0], Math.min(BOARD[0][0], BOARD[3][0]) - 40 + W / (2 * Z));
  const lastOn = P.channels.reduce((m, x) => (t >= x.t ? Math.max(m, x.t) : m), -9);
  cam(c, t, tc, Z * (1 + 0.015 * Math.exp(-(t - lastOn) / 0.06)), aim[0], aim[1], 8 * Math.exp(-(t - lastOn) / 0.05));
  plate(c, R, 'trading_floor-key', 0.05);
  const fc = boardFace(R, P, t);
  mapQuad(c, fc, 0, 0, FW, FH, BOARD, 90);
  TICKERS.forEach((q, n) => mapQuad(c, tickerFace(R, P, t, n), 0, 0, TW, TH, q, 40));
  // The board lights the floor: a cool spill under it, orange on the hit.
  c.save();
  c.globalCompositeOperation = 'screen';
  const [bx, by] = Q(0.5, 0.7);
  const rg = c.createRadialGradient(bx, by + 200, 40, bx, by + 200, 900);
  const glow = d >= 0 ? `rgba(255,120,60,${0.22 * Math.exp(-d / 0.8) + 0.08})` : `rgba(120,160,220,${P.channels[0].t <= t ? 0.12 : 0})`;
  rg.addColorStop(0, glow);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = rg;
  c.fillRect(bx - 1000, by - 800, 2000, 2000);
  c.restore();
  // the board is already lit on frame 1, so the opening light is a glint, not a haze over it
  finish(c, R, t, tc, { hitY: H / 2, streak: 0.5, flash: 0.32, open: 0.05 });
}

export const draw = tradingDraw;
export const plates = ['trading_floor-key'];
export const textures = ['grain'];
export const opening = { name: 'cine/boom', level_db: -1.4 };
