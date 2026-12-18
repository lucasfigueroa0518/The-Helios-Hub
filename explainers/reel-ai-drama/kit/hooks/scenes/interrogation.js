// Interrogation Table (scene hook, 2026-12-18): an investigation: a secret, who was really behind it. A real concrete
// interrogation room, a steel table under one conical lamp on a chain, a one-way mirror (plates/interrogation-key,
// generated for Helios; the lamp is lifted off as plates/interrogation-lamp so it can swing). The lamp snaps on with the
// first word; a glossy print slaps down on the table on each picture's word, and the lamp swings to it, lighting one print
// at a time while the camera pushes down onto the table. A picture said again swings the lamp back to its print. On the
// charged words the lamp stops dead over the print that matters, the rest of the table falls into the dark, the camera
// crashes in and the charged words are stamped in orange in the print's white foot, under its picture. A wide picture gets a
// print turned on its side; every picture fills its window by the shared fit (scenes/fit.js). Its sound: the room's recorded
// air under everything, real foley on the lamp, each print and the stamp, over the synthesized instruments.
//
// Words: a label `for` a print is typed on its label tape (stuck across the picture's foot) (black embossing tape, paper-white letters); a known person's
// print carries their name. The stamp is the charged words' figure ("$50B"), else the charged words when short. Nothing
// else is printed. Contract: scenes/README.md.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

export const plates = ['interrogation-key', 'interrogation-lamp'];
export const textures = ['grain'];
/** The synthesized instruments (lib/reel-ai-drama/hooks/scenes/interrogation.sounds.mjs writes them to sfx/cine/). */
export const sfx = ['sc-interrogation-clank', 'sc-interrogation-hum', 'sc-interrogation-room', 'sc-interrogation-slap1', 'sc-interrogation-slap2', 'sc-interrogation-creak1', 'sc-interrogation-creak2', 'sc-interrogation-chain', 'sc-interrogation-swing', 'sc-interrogation-lowhit', 'sc-interrogation-stamp', 'sc-interrogation-tick', 'sc-interrogation-tock', 'sc-interrogation-flick',
  // recorded for the room (lib/reel-ai-drama/hooks/scenes/recorded.mjs): its air, the lamp's switch, a print on steel, the stamp, a chair
  'sc-interrogation-rec-room', 'sc-interrogation-rec-lamp', 'sc-interrogation-rec-print', 'sc-interrogation-rec-stamp', 'sc-interrogation-rec-chair',
  // round 3, a sound for every visual change (scenes/foley.js): four print landings, the lamp's chain three ways, three
  // flicker pings, the folder, a print slid on steel, knuckles, a pen, the steel door, a second stamp, the tape recorder
  'sc-interrogation-rec-land-toss', 'sc-interrogation-rec-land-slap', 'sc-interrogation-rec-land-stack', 'sc-interrogation-rec-land-flick',
  'sc-interrogation-rec-chain-a', 'sc-interrogation-rec-chain-b', 'sc-interrogation-rec-chain-c',
  'sc-interrogation-rec-flick-a', 'sc-interrogation-rec-flick-b', 'sc-interrogation-rec-flick-c',
  'sc-interrogation-rec-folder', 'sc-interrogation-rec-slide', 'sc-interrogation-rec-knock', 'sc-interrogation-rec-pen',
  'sc-interrogation-rec-door', 'sc-interrogation-rec-stamp2', 'sc-interrogation-rec-tape'];
export const opening = { name: 'cine/boom', level_db: -1.4 };

// ── The room (1080 space) ───────────────────────────────────────────────────────────────────────

const K = 1080 / 1530; // frame width over the plate's (plan.js W is read only inside functions: import cycle)
/** The table top's corners in the plate: near-left, near-right, far-right, far-left; its size in metres. */
const TABLE = [[262 * K, 1582 * K], [795 * K, 1728 * K], [1182 * K, 1376 * K], [765 * K, 1312 * K]];
const TW = 0.76;
const TD = 1.2;
/** The lamp sprite's box, and the pivot it swings from (the chain's ceiling hook). */
const LAMP = [580 * K, 0, 380 * K, 730 * K];
const PIVOT = [764 * K, 0];
const RIM = [767 * K, 708 * K];
/** A print's size on the table, in millimetres (an oversized glossy with a deep white foot for the label and the stamp),
 *  and its picture window: upright for an upright picture, turned on its side for a wide one (a wordmark, a landscape), so
 *  the picture fills the window without losing its sides. */
export const PRINT = { w: 300, h: 420 };
export const PRINT_WIDE = { w: 420, h: 350 };
const WINDOW = { tall: { x: 14, y: 14, w: 272, h: 290 }, wide: { x: 14, y: 14, w: 392, h: 226 } };
/** The print's shape for a picture (inventory entry): wide when the picture is clearly wider than tall. */
export function printShape(m) { return (m?.width || 1) / (m?.height || 1) > 1.25 ? 'wide' : 'tall'; }
const sizeOf = (p) => (p.shape === 'wide' ? PRINT_WIDE : PRINT);

function homog(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2; const dx2 = x3 - x2; const dy1 = y1 - y2; const dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3; const sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den; const h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1; const b = x3 - x0 + h * x3; const d = y1 - y0 + g * y1; const e = y3 - y0 + h * y3;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; };
}
let toImage = null;
/** A point on the table (metres from the near-left corner: X along the near edge, Y away) in the plate's 1080 frame. */
export function tablePoint(X, Y) { toImage ??= homog(TABLE); return toImage(X / TW, Y / TD); }

/** The affine that draws millimetre space (origin top-left, y toward the camera) onto the table at (X, Y) turned by rot. */
function tableAffine(X, Y, rot, w, h) {
  const cs = Math.cos(rot); const sn = Math.sin(rot);
  const at2 = (lx, ly) => { const dx = (lx - w / 2) / 1000; const dy = -(ly - h / 2) / 1000; return tablePoint(X + dx * cs - dy * sn, Y + dx * sn + dy * cs); };
  const L = at2(0, h / 2); const Rt = at2(w, h / 2); const T = at2(w / 2, 0); const B = at2(w / 2, h);
  const a = (Rt[0] - L[0]) / w; const b = (Rt[1] - L[1]) / w; const c = (B[0] - T[0]) / h; const d = (B[1] - T[1]) / h;
  const C = tablePoint(X, Y);
  return [a, b, c, d, C[0] - a * w / 2 - c * h / 2, C[1] - b * w / 2 - d * h / 2];
}

// ── Plan ────────────────────────────────────────────────────────────────────────────────────────

/** At least this many moments (a print or a swing back) before the hit. */
export const MIN_STEPS = 5;
const GAP = 0.2;
/** Where the prints lie: along the lamp's swing, near-left to far-right, alternating a little either side. */
const PATH = { a: [0.2, 0.3], b: [0.57, 0.97], side: [0.83, -0.56] };
const ORDERS = { 1: [0], 2: [0, 1], 3: [0, 2, 1], 4: [1, 3, 0, 2], 5: [1, 4, 0, 3, 2], 6: [2, 5, 0, 4, 1, 3], 7: [2, 6, 0, 5, 1, 4, 3] };
const ROTS = [-0.09, 0.07, -0.04, 0.1, -0.11, 0.05, -0.06];
/** The lamp's strike: it stutters through these levels, one every FLICK seconds from STRIKE, then stays on. */
export const STRIKE = 0.03;
export const FLICK = 0.022;
export const FLICKS = [1, 0.25, 0.9, 0.5, 1];
/** The camera starts down onto the table here; the lamp heads for a moment's print this long before it; a print falls for
 *  FALL before it lands; the print that matters comes to the top of the pile TOP_AT before the hit; the stamp lands STAMP_AT
 *  after it. */
export const PUSH_AT = 0.12;
export const SWING_LEAD = 0.12;
export const FALL = 0.07;
export const TOP_AT = 0.6;
export const STAMP_AT = 0.04;

function slotPlace(s, side) {
  return [PATH.a[0] + (PATH.b[0] - PATH.a[0]) * s + PATH.side[0] * side, PATH.a[1] + (PATH.b[1] - PATH.a[1]) * s + PATH.side[1] * side];
}

export function plan(choice, env) {
  const { duration, media = {}, report = () => {} } = env;
  const bt = beatTimes(choice.beats, { ...env, minGap: GAP });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: bt[i] }));
  const tc = tcWithin(chargedAt(choice, env, beats[beats.length - 1].t), 1.4, duration, 0.9);
  const labels = labelsOf(choice, env);
  const onHit = beats.length > 1 ? [...beats].reverse().find((b) => b.t >= tc - 0.12) ?? null : null;
  // Steps: a new print on a new picture's word, a swing back on a picture said again.
  const prints = [];
  const steps = [];
  for (const b of beats) {
    if (b === onHit) continue;
    if (b.t >= tc - 0.18) { report(`hook_beat_late: ${b.asset} lands in the breath before the hit; it is not a print`); continue; }
    const t = steps.length ? Math.max(b.t, steps[steps.length - 1].t + GAP) : b.t;
    if (t >= tc - 0.18) { report(`hook_crowded: ${b.asset} has no room before the hit`); continue; }
    const had = prints.findIndex((p) => p.asset === b.asset);
    if (had >= 0) { steps.push({ t: round(t), p: had, again: true }); continue; }
    if (!media[b.asset]?.file && !media[b.asset]) report(`hook_asset_missing: ${b.asset}`);
    prints.push({ asset: b.asset, t: round(t) });
    steps.push({ t: round(t), p: prints.length - 1, again: false });
  }
  if (!prints.length) { const b = beats[0]; prints.push({ asset: b.asset, t: 0.05 }); steps.push({ t: 0.05, p: 0, again: false }); }
  // Frame 1 is alive: the first print lands by 0.17 s.
  steps[0].t = prints[0].t = round(clamp(Math.min(steps[0].t, 0.17), 0.08, tc - 0.3));
  // The hit: back to the print of the picture on the charged words, or that picture slapped down last, or the last print.
  let hitP = onHit ? prints.findIndex((p) => p.asset === onHit.asset) : prints.length - 1;
  const fresh = !!onHit && hitP < 0;
  // Places: the prints spread along the lamp's swing, each new one on the other side of the last.
  const n = prints.length;
  const order = ORDERS[n] ?? prints.map((_, i) => i);
  prints.forEach((p, i) => {
    const s = n === 1 ? 0.5 : 0.04 + (0.92 * order[i]) / (n - 1);
    const [X, Y] = slotPlace(s, (i % 2 ? 1 : -1) * 0.05);
    Object.assign(p, { k: i, s, X: round(X), Y: round(Y), rot: ROTS[i % ROTS.length], shape: printShape(media[p.asset]) });
  });
  if (fresh) { const [X, Y] = slotPlace(0.5, 0.02); prints.push({ asset: onHit.asset, t: round(tc), k: n, s: 0.5, X: round(X), Y: round(Y), rot: 0.03, last: true, shape: printShape(media[onHit.asset]) }); hitP = n; }
  // The build: while there are too few moments, the lamp swings back over an earlier print in the longest gap.
  for (let guard = 0; steps.length < MIN_STEPS && guard < 8; guard++) {
    const marks = [...steps.map((s) => s.t), tc - 0.25];
    let best = null;
    for (let i = 0; i < marks.length - 1; i++) { const g = marks[i + 1] - marks[i]; if (g >= 2 * GAP + 0.1 && (!best || g > best.g)) best = { i, g }; }
    if (!best) break;
    const prev = steps[best.i];
    const back = steps.slice(0, best.i).reverse().find((s) => s.p !== prev.p)?.p ?? (prev.p + 1) % prints.length;
    if (prints[back].t > marks[best.i] + best.g / 2) break;
    steps.splice(best.i + 1, 0, { t: round(marks[best.i] + best.g / 2), p: back, again: true });
  }
  // Tape: a label for the print, else the person's name, else a free label landing with it.
  const free = labels.filter((l) => !l.for || !prints.some((p) => p.asset === l.for));
  prints.forEach((p) => {
    const own = labels.find((l) => l.for === p.asset);
    p.tape = own?.text ?? (personName(media[p.asset]) || null);
  });
  for (const l of free) {
    const near = prints.filter((p) => !p.tape && Math.abs(p.t - l.t) < 0.3).sort((a, b) => Math.abs(a.t - l.t) - Math.abs(b.t - l.t))[0];
    if (near) near.tape = l.text;
    else report(`hook_label_unplaced: "${l.text}" has no print on its word; it shows nowhere`);
  }
  const extra = [...new Set(prints.map((p) => p.asset).filter((id) => !choice.beats.some((b) => b.asset === id)))];
  const soundBeats = steps.map((s) => s.t);
  const out = {
    id: 'interrogation', duration, tc, extra, prints, steps,
    hit: { p: hitP, fresh, word: hitWord(choice.charged) },
    soundBeats, pulse: { beats: soundBeats.filter((t) => t > 0.12), charged: tc },
  };
  out.visual = visualOf(out);
  return out;
}

/** Changes closer than this are one change (they share their sound). */
const SAME = 0.02;
function merged(list) {
  const v = [...list].sort((a, b) => a.t - b.t);
  const out = [];
  for (const x of v) { const prev = out[out.length - 1]; if (prev && x.t - prev.t < SAME) prev.what += `; ${x.what}`; else out.push({ ...x }); }
  return out;
}

/** Whether the print that matters visibly comes to the top of the pile: a print laid after it is already on the table. */
function pulledUp(P) {
  const at = P.tc - TOP_AT;
  const hp = P.prints[P.hit.p];
  return !P.hit.fresh && hp && hp.t < at && P.prints.some((p) => p.k > hp.k && p.t < at);
}

/** Every visual change `draw` shows, in time order (scenes/foley.js): the lamp's stuttering strike, the camera starting
 *  down, each swing of the lamp toward another print, each print dropping into the light and landing, each swing back, the
 *  print that matters pulled to the top, the hit and the stamp. */
export function visualOf(P) {
  const v = FLICKS.map((x, i) => ({ t: round(STRIKE + i * FLICK), what: i === 0 ? 'the lamp strikes on' : i === FLICKS.length - 1 ? 'the lamp catches, full on' : x < 0.6 ? 'the lamp flickers down' : 'the lamp flickers back up' }));
  v.push({ t: PUSH_AT, what: 'the camera starts pushing down onto the table' });
  P.steps.forEach((s, i) => {
    const pr = P.prints[s.p];
    if (i > 0 && s.p !== P.steps[i - 1].p) v.push({ t: round(s.t - SWING_LEAD), what: `the lamp swings toward print ${s.p + 1}` });
    if (s.again) { v.push({ t: s.t, what: `the lamp is back over print ${s.p + 1}; the camera jolts` }); return; }
    v.push({ t: round(Math.max(0, s.t - FALL)), what: `print ${s.p + 1} drops into the light` });
    v.push({ t: s.t, what: `print ${s.p + 1} lands on the steel${pr.tape ? ' with its label tape' : ''}; the camera jolts` });
  });
  if (P.hit.fresh) v.push({ t: round(P.tc - FALL), what: 'the print that matters drops into the light' });
  if (pulledUp(P)) v.push({ t: round(P.tc - TOP_AT), what: 'the print that matters is pulled to the top of the pile' });
  v.push({ t: P.tc, what: `the hit: the lamp stops dead over the print that matters${P.hit.fresh ? ' as it is slapped down' : ''}, the room falls dark, the camera crashes in` });
  if (P.hit.word) v.push({ t: round(P.tc + STAMP_AT), what: 'the stamp lands in the print\'s white foot' });
  return merged(v);
}

// ── Score ───────────────────────────────────────────────────────────────────────────────────────

const SC = (n) => CINE(`sc-interrogation-${n}`);
const PULSES = ['pulse65', 'pulse73', 'pulse82', 'pulse98', 'pulse110', 'pulse131', 'pulse147', 'pulse165'];
const RISERS = [3, 2.5, 2, 1.5, 1];
const REVCYMS = [1.6, 1, 0.5];
const BED_LEN = 4;
/** The recorded room bed's length (recorded.mjs BED_LEN). */
const REC_LEN = 10;
const pick = (list, i) => list[i % list.length];

function mixer(p) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => { if (t + 0.01 < 0 || t > duration) return; out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead }); };
  const bedA = (src, t, gain, len, bed = BED_LEN) => { for (let s = t; s < t + len - 0.05; s += bed - 0.15) A(src, s, gain, { trim: Math.min(bed, t + len - s) }); };
  const riser = () => { const d = RISERS.find((x) => x <= gap - 0.05); if (d) A(CINE(`riser${Math.round(d * 10)}`), gap - d, 0.36); };
  const revcym = () => { const d = REVCYMS.find((x) => x <= gap - 0.05); if (d) A(CINE(`revcym${Math.round(d * 10)}`), gap - d, 0.4); };
  const done = () => out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
  return { A, bedA, riser, revcym, gap, done };
}

/** The wall clock's ticks: once a second at first, quicker and quicker into the breath before the hit. */
export function clockTimes(p) {
  const gap = p.tc - 0.15;
  const out = [];
  let t = 0.3;
  while (t < gap - 0.08) { out.push(round(t)); t += Math.max(0.24, 0.5 - 0.26 * (t / Math.max(0.5, gap))); }
  return out;
}

export function score(p) {
  const { duration, tc } = p;
  const { A, bedA, riser, revcym, gap, done } = mixer(p);
  // the lamp snapping on, the bulb's hum, the room
  A(SC('clank'), 0.02, 0.9); A(CINE('boom'), 0, 0.5); A(CINE('sub'), 0, 0.42); A(SC('creak1'), 0.06, 0.45);
  bedA(SC('hum'), 0.03, 0.42, gap - 0.03); bedA(SC('room'), 0, 0.5, gap); A(CINE('drone'), 0.25, 0.14, { trim: gap - 0.25 });
  p.steps.forEach((s, i) => {
    const t = s.t;
    A(CINE(PULSES[Math.min(i, PULSES.length - 1)]), t, 0.3 + 0.04 * Math.min(i, 6));
    if (i > 0) A(CINE('air'), t - 0.12, 0.12 + 0.02 * i);
    // the lamp swinging to it: the chain's creak and the air of its arc
    A(SC(i % 2 ? 'creak2' : 'creak1'), t + 0.04, 0.42 + 0.03 * Math.min(i, 5)); A(SC('swing'), t - 0.05, 0.28); A(SC('hum'), t + 0.02, 0.12, 0.12);
    if (s.again) { A(SC('chain'), t + 0.02, 0.4); A(CINE('thud'), t, 0.22); return; }
    A(SC(i % 2 ? 'slap2' : 'slap1'), t, 0.95); A(pick(FOLEY.slide, i), t + 0.03, 0.34); A(pick(FOLEY.drop, i), t + 0.01, 0.22);
    A(CINE('thud'), t + 0.01, 0.32 + 0.02 * Math.min(i, 6)); A(pick(FOLEY.card, i), t + 0.02, 0.2);
    // the print's flutter as it drops, and its edge settling after the slap
    A(pick(FOLEY.flutter, i), Math.max(0, t - 0.09), 0.2); A(SC(i % 2 ? 'slap1' : 'slap2'), t + 0.1, 0.12);
  });
  // the swing's far ends between moments: a creak each time the lamp turns
  p.steps.forEach((s, i) => { const nx = p.steps[i + 1]?.t ?? gap; if (nx - s.t > 0.45) A(SC(i % 2 ? 'creak1' : 'creak2'), s.t + (nx - s.t) * 0.62, 0.22); });
  // the wall clock, ticking faster into the hit; the bulb crackling as the lamp is jolted
  clockTimes(p).forEach((t, i) => A(SC(i % 2 ? 'tock' : 'tick'), t, 0.3 + 0.02 * Math.min(i, 8)));
  p.steps.forEach((s, i) => A(SC('flick'), s.t + 0.06, 0.25 + 0.03 * Math.min(i, 5)));
  riser(); revcym();
  // the hit: the lamp stops dead, one low hit, the stamp, the rest of the room goes dark
  A(SC('lowhit'), tc, 1); A(CINE('boom'), tc, 0.9); A(CINE('sub'), tc, 0.85); A(CINE('braam'), tc, 0.36); A(CINE('crack'), tc, 0.25);
  A(SC('chain'), tc, 0.6); A(SC('creak2'), tc + 0.02, 0.35); A(SC('stamp'), tc + 0.04, 0.95); A(SC('clank'), tc + 0.12, 0.35);
  if (p.hit.fresh) A(SC('slap1'), tc, 0.8);
  A(FOLEY.whooshC[0], tc - 0.06, 0.38, { lead: true }); A(CINE('whoosh'), tc, 0.5); A(CINE('ring'), tc + 0.04, 0.22);
  A(CINE('pulse65'), tc + 0.5, 0.3); A(CINE('boom'), tc + 1, 0.2);
  bedA(SC('hum'), tc + 0.2, 0.3, duration - tc - 0.2);
  // The room itself, recorded: its air (fluorescent buzz, vents, a far door) from the first frame, gone in the breath, back
  // after the hit a little lower (the light dies, the air stays); the lamp's switch on its strike; a print slapped on the steel
  // on the frame each one lands; the rubber stamp on the frame it hits; a chair scraped back as the room flinches.
  bedA(SC('rec-room'), 0, 0.6, gap, REC_LEN);
  A(SC('rec-lamp'), 0.03, 0.85);
  p.steps.forEach((s, i) => { if (!s.again) A(SC('rec-print'), s.t, 0.9 - 0.03 * Math.min(i, 4)); });
  if (p.hit.fresh) A(SC('rec-print'), tc, 1);
  if (p.hit.word) A(SC('rec-stamp'), tc + 0.05, 0.8);
  A(SC('rec-chair'), tc + 0.24, 0.38);
  bedA(SC('rec-room'), tc + 0.1, 0.45, duration - tc - 0.1, REC_LEN);
  // Round 3: a small, different sound on every visual change (P.visual). The strike's every stutter its own electrical ping;
  // the camera's push a breath of air; each swing the lamp's chain (creaking, swaying, jolted, in turn); the first print out
  // of a snapped-open folder; each landing its own throw (tossed and sliding, slapped flat, a stack dropped, flicked and
  // skidding); a swing back the detective's knuckles on the steel or his pen; the print that matters slid to the top; on the
  // hit the steel door slams down the corridor and the chain jolts dead; the stamp a second, heavier thud; the tape recorder
  // clunks off after it.
  const flick = rotor(['flick-a', 'flick-b', 'flick-c']);
  const chain = rotor(['chain-a', 'chain-b', 'chain-c']);
  const land = rotor(['land-toss', 'land-slap', 'land-stack', 'land-flick']);
  const tap = rotor(['knock', 'pen']);
  FLICKS.forEach((_, i) => A(SC(`rec-${flick()}`), STRIKE + i * FLICK, i === 0 ? 0.3 : 0.2));
  // the camera's push: a breath of air as it gathers speed (just after its start, so the lamp's last flicker keeps its own sound)
  A(CINE('air'), PUSH_AT + 0.03, 0.18);
  p.steps.forEach((s, i) => {
    if (i > 0 && s.p !== p.steps[i - 1].p) A(SC(`rec-${chain()}`), s.t - SWING_LEAD, 0.3);
    if (s.again) { A(SC(`rec-${tap()}`), s.t, 0.34); return; }
    if (i === 0) A(SC('rec-folder'), Math.max(0, s.t - FALL), 0.3);
    A(SC(`rec-${land()}`), s.t, 0.42);
  });
  if (pulledUp(p)) A(SC('rec-slide'), tc - TOP_AT, 0.32);
  A(SC('rec-door'), tc, 0.5); A(SC('rec-chain-c'), tc + 0.01, 0.34);
  // the stamp's second, heavier thud as it bites (its own moment, apart from the hit's)
  if (p.hit.word) A(SC('rec-stamp2'), tc + STAMP_AT + 0.02, 0.55);
  A(SC('rec-tape'), tc + 0.85, 0.3);
  return done();
}

// ── Draw ────────────────────────────────────────────────────────────────────────────────────────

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

/** The lamp's light: off, then a stuttering strike just after 0. */
function lampOn(t) {
  if (t < STRIKE) return 0;
  if (t < STRIKE + FLICKS.length * FLICK) return FLICKS[Math.min(FLICKS.length - 1, Math.floor((t - STRIKE) / FLICK))];
  return 1;
}

/** The light's spot along the swing (0–1), by a damped pendulum chasing each moment's print; stiff and dead on the hit. */
const swings = new WeakMap();
function poolAt(P, t) {
  if (!swings.has(P)) {
    const dt = 1 / 240;
    const n = Math.ceil((P.duration + 0.1) / dt);
    const xs = new Float32Array(n + 1);
    let x = P.prints[P.steps[0].p].s > 0.5 ? -0.1 : 1.1;
    let v = 0;
    for (let i = 0; i <= n; i++) {
      const tt = i * dt;
      const hit = tt >= P.tc;
      let target = x;
      if (hit) target = P.prints[P.hit.p].s;
      else { const st = [...P.steps].reverse().find((s) => tt >= s.t - SWING_LEAD) ?? P.steps[0]; target = P.prints[st.p].s; }
      const w = hit ? 2 * Math.PI / 0.5 : 2 * Math.PI / 0.95;
      const z = hit ? 0.95 : 0.32;
      v += (-w * w * (x - target) - 2 * z * w * v) * dt;
      x += v * dt;
      xs[i] = x;
    }
    swings.set(P, { xs, dt });
  }
  const { xs, dt } = swings.get(P);
  return xs[Math.max(0, Math.min(xs.length - 1, Math.round(t / dt)))];
}

function cam(c, t, tc, Z, cx, cy, kick = 0) {
  const d = t - tc;
  let z = Z; let sx = 0; let sy = kick;
  if (d >= 0) z *= 1 + 0.06 * Math.exp(-d * 6);
  if (d >= 0 && d < 0.45) { const a = 18 * Math.exp(-d * 9); const q = rng(Math.floor(t * 60) + 11); sx = (q() - 0.5) * 2 * a; sy += (q() - 0.5) * 2 * a; }
  const T = [z, 0, 0, z, W / 2 - cx * z + sx, H / 2 - cy * z + sy];
  c.setTransform(...T);
  return T;
}

/** How a print's picture fills its window (scenes/fit.js): sized as the viewer reads it once the camera is down at the table
 *  (about 1.7 px a millimetre), lit by the lamp; a face on its eyes, a logo whole and ungraded. One recipe per picture. */
const recipes = new Map();
function printRecipe(m, im, id, WIN) {
  const key = `${id}:${WIN.w}:${im?.naturalWidth || im?.width || 0}`;
  if (!recipes.has(key)) {
    const mm = m.width ? m : { ...m, width: im?.naturalWidth || im?.width || 1, height: im?.naturalHeight || im?.height || 1 };
    recipes.set(key, fitRecipe(mm, { w: WIN.w * 1.7, h: WIN.h * 1.7, role: 'print', light: 0.72, person: personName(m) || null }));
  }
  return recipes.get(key);
}

/** A print's picture in its window: the shared fit, then the room's documentary grade (never on a logo). */
function printPicture(c, R, id, win) {
  const { x, y, w, h } = win;
  const m = R.media[id] ?? {};
  let im = null;
  try { im = R.img(id); } catch { im = null; }
  c.fillStyle = '#3a3c40';
  c.fillRect(x, y, w, h);
  if (!im) return;
  drawFit(c, im, printRecipe(m, im, id, win), x, y, w, h, { extra: 'grayscale(.3) contrast(1.1)' });
}

function fitFont(c, s, max, width, font, weight) {
  c.font = `${weight} ${max}px ${font}`;
  const w = c.measureText(s).width;
  return w > width ? Math.floor((max * width) / w) : max;
}

/** The stamp's inked box in its canvas (1040 x 600 px, the box centred at 520, 300): its width and height in canvas px. */
function stampBox(c, word) {
  c.save();
  const size = fitFont(c, word, 170, 420, PRAG, 700);
  c.font = `700 ${size}px ${PRAG}`;
  const tw = c.measureText(word).width;
  c.restore();
  return { w: 2 * (tw + 70), h: 2 * (size * 0.95 + 56) };
}

/** The stamp, inked once on its own canvas: the word in orange in a double frame, the ink broken a little by the grain. */
function stampCanvas(R, word) {
  return R.cached(`interrogation:stamp:${word}`, 1040, 600, (g) => {
    g.scale(2, 2);
    const size = fitFont(g, word, 170, 420, PRAG, 700);
    g.font = `700 ${size}px ${PRAG}`;
    const tw = g.measureText(word).width;
    const bw = tw + 70; const bh = size * 0.95 + 56;
    const x = 260 - bw / 2; const y = 150 - bh / 2;
    g.strokeStyle = ORANGE; g.fillStyle = ORANGE;
    g.lineWidth = 9; g.strokeRect(x, y, bw, bh);
    g.lineWidth = 3; g.strokeRect(x + 14, y + 14, bw - 28, bh - 28);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(word, 260, 154);
    const grain = R.soft('tex:grain');
    if (grain) {
      g.globalCompositeOperation = 'destination-out';
      g.globalAlpha = 0.16;
      g.fillStyle = g.createPattern(grain, 'repeat');
      g.fillRect(0, 0, 1040, 600);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  });
}

/** Where a print lies at t: its fall onto the table and the slide after the slap. */
function printPose(p, t) {
  const a = t - p.t;
  const fall = clamp((a + FALL) / FALL);
  const slide = E.out(a / 0.14);
  const q = rng(p.k * 7 + 3);
  const dx = (q() - 0.5) * 0.03; const dy = (q() - 0.5) * 0.03;
  return { X: p.X - dx * (1 - slide), Y: p.Y - dy * (1 - slide), rot: p.rot + (q() - 0.5) * 0.12 * (1 - slide), lift: 1 - E.out(fall), fall };
}

/** One print on the table, in its own millimetre space. */
function drawPrint(c, R, P, p, t, T) {
  const ps = printPose(p, t);
  if (ps.fall <= 0) return;
  const { w, h } = sizeOf(p);
  const WIN = WINDOW[p.shape ?? 'tall'];
  const A = tableAffine(ps.X, ps.Y, ps.rot, w, h);
  c.save();
  c.setTransform(...T);
  c.transform(...A);
  // falling: bigger and lifted, its shadow wide and soft; on the table: a tight contact shadow
  const s = 1 + 0.45 * ps.lift;
  c.translate(w / 2, h / 2 - 160 * ps.lift); c.scale(s, s); c.translate(-w / 2, -h / 2);
  c.globalAlpha = clamp(ps.fall * 1.6);
  c.shadowColor = `rgba(0,0,0,${0.75 - 0.35 * ps.lift})`; c.shadowBlur = 10 + 50 * ps.lift; c.shadowOffsetX = 4 + 30 * ps.lift; c.shadowOffsetY = 8 + 60 * ps.lift;
  c.fillStyle = '#eeebe4';
  c.fillRect(0, 0, w, h);
  c.shadowColor = 'transparent';
  printPicture(c, R, p.asset, WIN);
  // the gloss: a soft sheen across the print
  const gl = c.createLinearGradient(0, 0, w, h);
  gl.addColorStop(0, 'rgba(255,255,255,0.12)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,0.05)');
  c.fillStyle = gl; c.fillRect(WIN.x, WIN.y, WIN.w, WIN.h);
  // the label tape stuck across the picture's foot, half on the white
  if (p.tape) {
    c.save();
    c.translate(w / 2, WIN.y + WIN.h + 2); c.rotate(-0.035);
    const fs = fitFont(c, p.tape, 24, w * 0.8, ROB, 700);
    c.font = `700 ${fs}px ${ROB}`;
    c.letterSpacing = '2px';
    const tw = Math.min(w * 0.86, c.measureText(p.tape).width + 34);
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 4; c.shadowOffsetY = 2;
    c.fillStyle = '#111214'; c.fillRect(-tw / 2, -fs * 0.85, tw, fs * 1.7);
    c.shadowColor = 'transparent';
    c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(-tw / 2, -fs * 0.85, tw, fs * 0.45);
    c.fillStyle = PAPER; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(p.tape, 0, 2);
    c.restore();
  }
  // the stamp on the print that matters: in the white foot under the picture, never over it, as wide as the foot allows
  const d = t - P.tc - STAMP_AT;
  if (p.k === P.hit.p && d >= 0 && P.hit.word) {
    const st = stampCanvas(R, P.hit.word);
    const box = stampBox(c, P.hit.word);
    const footY = WIN.y + WIN.h + 24;
    const footH = h - footY - 8;
    const fit = Math.min((w * 0.88) / box.w, (footH * 1.08) / box.h);
    const k = 1 + 0.35 * (1 - E.out5(d / 0.06));
    c.save();
    c.translate(w / 2, footY + footH / 2); c.rotate(-0.05); c.scale(k * fit, k * fit);
    c.globalAlpha = clamp(d / 0.03);
    c.drawImage(st, -520, -300);
    c.restore();
  }
  c.restore();
}

export function draw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  const on = lampOn(t);
  const s = poolAt(P, t);
  const [PX, PY] = slotPlace(clamp(s, -0.15, 1.15), 0);
  const pool = tablePoint(PX, PY);
  // The camera: wide on the lamp and the table, pushing down onto the table and the lit print; a crash in on the hit.
  const u = clamp(t / Math.max(0.1, tc));
  const tableC = tablePoint(TW / 2, TD / 2);
  // down at the table by the second print, so each picture reads as it lands; the lamp's strike is the only wide moment
  const push = E.out(clamp((t - PUSH_AT) / Math.max(0.3, Math.min(1.6, tc * 0.55))));
  let Z = lerp(1.25, 3.1, push) + 0.35 * u;
  let ax = lerp(540, lerp(tableC[0], pool[0], 0.75), push);
  let ay = lerp(790, lerp(tableC[1], pool[1], 0.75) - 10, push);
  const hp = P.prints[P.hit.p];
  if (d >= 0) {
    const e = E.out5(d / 0.3);
    // aim at the print's foot line (the tape), a little toward the stamp: the picture above, the stamp below, both whole
    const sz = sizeOf(hp);
    const Af = tableAffine(hp.X, hp.Y, hp.rot, sz.w, sz.h);
    const fy = WINDOW[hp.shape ?? 'tall'].y + WINDOW[hp.shape ?? 'tall'].h + 18;
    const hc = [Af[0] * sz.w / 2 + Af[2] * fy + Af[4], Af[1] * sz.w / 2 + Af[3] * fy + Af[5]];
    Z = lerp(Z, 5.6, e) * (1 + 0.02 * d); ax = lerp(ax, hc[0], e); ay = lerp(ay, hc[1], e);
  }
  const last = P.steps.reduce((m, x) => (t >= x.t ? x.t : m), -9);
  const kick = 7 * Math.exp(-(t - last) / 0.05);
  const T = cam(c, t, tc, Z, ax + 4 * Math.sin(t * 1.1), ay + 3 * Math.sin(t * 0.8), kick);
  const z = T[0];
  // The room, with a little depth of field once the camera is down at the table.
  c.filter = z > 2.6 ? `blur(${Math.min(5, (z - 2.6) * 1.6).toFixed(1)}px)` : 'none';
  c.drawImage(R.plate('interrogation-key'), 0, 0, W, H);
  c.filter = 'none';
  // The print that matters comes to the top of the pile as the lamp heads back to it.
  const top = t >= tc - TOP_AT ? P.hit.p : -1;
  for (const p of P.prints) if (p.k !== top) drawPrint(c, R, P, p, t, T);
  if (top >= 0) drawPrint(c, R, P, P.prints[top], t, T);
  // The light: everything multiplied by the room's dim ambient plus the lamp's pool; on the hit the rest goes dark.
  const dark = d >= 0 ? E.out(d / 0.3) : 0;
  const amb = (0.05 + 0.3 * on) * (1 - 0.8 * dark);
  const M = R.canvas('interrogation:light', W, H);
  const m = M.getContext('2d');
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.globalCompositeOperation = 'source-over';
  const av = Math.round(255 * amb);
  m.fillStyle = `rgb(${av},${av},${av})`;
  m.fillRect(0, 0, W, H);
  m.setTransform(...T);
  m.globalCompositeOperation = 'lighter';
  m.save();
  m.transform(...tableAffine(PX, PY, 0, 1000, 1000));
  const r = lerp(330, 230, dark);
  for (const [rad, a] of [[r * 2.2, 0.16], [r, 0.78]]) {
    const g = m.createRadialGradient(500, 500, rad * 0.25, 500, 500, rad);
    g.addColorStop(0, `rgba(255,236,205,${a * on})`);
    g.addColorStop(1, 'rgba(255,236,205,0)');
    m.fillStyle = g;
    m.fillRect(500 - rad, 500 - rad, 2 * rad, 2 * rad);
  }
  m.restore();
  // the lamp and the wall around it keep their own light
  const theta = clamp(Math.atan2(pool[0] - PIVOT[0], pool[1] - PIVOT[1]), -0.3, 0.3);
  m.save();
  m.translate(PIVOT[0], PIVOT[1]); m.rotate(-theta); m.translate(-PIVOT[0], -PIVOT[1]);
  const lg = m.createRadialGradient(RIM[0], RIM[1] - 60, 20, RIM[0], RIM[1] - 60, 330);
  lg.addColorStop(0, `rgba(255,240,220,${0.85 * on + 0.1})`); lg.addColorStop(1, 'rgba(255,240,220,0)');
  m.fillStyle = lg; m.fillRect(RIM[0] - 330, RIM[1] - 390, 660, 660);
  m.restore();
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'multiply';
  c.drawImage(M, 0, 0);
  c.restore();
  // The lamp on its chain, swung.
  c.save();
  c.translate(PIVOT[0], PIVOT[1]); c.rotate(-theta); c.translate(-PIVOT[0], -PIVOT[1]);
  c.filter = `brightness(${(0.55 + 0.4 * on).toFixed(2)})`;
  c.drawImage(R.plate('interrogation-lamp'), LAMP[0], LAMP[1], LAMP[2], LAMP[3]);
  c.filter = 'none';
  // the bulb under the rim, and the cone of light in the dusty air down to the pool
  c.globalCompositeOperation = 'screen';
  const bg = c.createRadialGradient(RIM[0], RIM[1] + 4, 4, RIM[0], RIM[1] + 4, 120);
  bg.addColorStop(0, `rgba(255,244,225,${0.9 * on})`); bg.addColorStop(1, 'rgba(255,200,150,0)');
  c.fillStyle = bg; c.fillRect(RIM[0] - 120, RIM[1] - 116, 240, 240);
  c.restore();
  if (on > 0) {
    c.save();
    c.globalCompositeOperation = 'screen';
    const rimL = rot(PIVOT, [RIM[0] - 118, RIM[1]], -theta); const rimR = rot(PIVOT, [RIM[0] + 118, RIM[1]], -theta);
    const pr = 0.36 * (1 - 0.3 * dark);
    const fl = tablePoint(PX - pr, PY - pr * 0.3); const fr = tablePoint(PX + pr, PY + pr * 0.3);
    c.beginPath(); c.moveTo(...rimL); c.lineTo(...rimR); c.lineTo(fr[0], fr[1] + 20); c.lineTo(fl[0], fl[1] + 20); c.closePath();
    const cg = c.createLinearGradient(0, RIM[1], 0, pool[1]);
    cg.addColorStop(0, `rgba(255,232,200,${0.13 * on})`); cg.addColorStop(1, `rgba(255,232,200,${0.03 * on})`);
    c.fillStyle = cg; c.fill();
    c.clip();
    const q = rng(5);
    for (let i = 0; i < 70; i++) {
      const x = 300 + q() * 500 + 12 * Math.sin(t * (0.6 + q()) + i);
      const y = RIM[1] + ((q() * 520 + t * 20 * (0.4 + q())) % 520);
      c.fillStyle = `rgba(255,228,195,${0.35 * on * (0.4 + 0.6 * Math.abs(Math.sin(t * 1.3 + i)))})`;
      c.beginPath(); c.arc(x, y, 1.1 + q() * 1.6, 0, 7); c.fill();
    }
    c.restore();
    // the bulb's hot spot glinting on the glossy print under it
    c.save();
    c.globalCompositeOperation = 'screen';
    const gs = c.createRadialGradient(pool[0] + 6, pool[1] - 8, 2, pool[0] + 6, pool[1] - 8, 46);
    gs.addColorStop(0, `rgba(255,250,240,${0.22 * on})`); gs.addColorStop(1, 'rgba(255,250,240,0)');
    c.fillStyle = gs; c.fillRect(pool[0] - 40, pool[1] - 54, 92, 92);
    c.restore();
  }
  finish(c, R, t, tc);
}

const rot = (o, p, a) => { const cs = Math.cos(a); const sn = Math.sin(a); const x = p[0] - o[0]; const y = p[1] - o[1]; return [o[0] + x * cs - y * sn, o[1] + x * sn + y * cs]; };

/** A documentary grade, vignette, the light on the hit, moving grain. */
function finish(c, R, t, tc) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  const lg = c.createLinearGradient(0, 0, W * 0.5, H);
  lg.addColorStop(0, '#24303a'); lg.addColorStop(1, '#7a4a26');
  c.globalCompositeOperation = 'soft-light'; c.globalAlpha = 0.4; c.fillStyle = lg; c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  const v = c.createRadialGradient(W / 2, H * 0.52, H * 0.2, W / 2, H * 0.52, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.72)');
  c.fillStyle = v; c.fillRect(0, 0, W, H);
  const d = t - tc;
  const fl = d >= 0 ? 0.32 * Math.exp(-d * 10) : 0;
  if (fl > 0.01) { c.fillStyle = `rgba(255,236,214,${fl})`; c.fillRect(0, 0, W, H); }
  const grain = R.soft('tex:grain');
  if (grain) {
    const q = rng(Math.floor(t * 24) + 1);
    c.save(); c.globalCompositeOperation = 'overlay'; c.globalAlpha = 0.42; c.translate(-q() * 400, -q() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat'); c.fillRect(0, 0, W + 400, H + 400); c.restore();
  }
}
