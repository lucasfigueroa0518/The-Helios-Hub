// Home Movie (scene hook, 2026-12-18): small then, enormous now: a humble start that became something huge.
// Contract: scenes/README.md. The place (plates/home_movie-room): a 1970s living room at night, an 8mm projector on a side
// table throwing its picture onto a bedsheet pinned to the wallpaper. The then plays on the sheet as an old home movie (warm
// faded stock, a weaving gate, dust and scratches, a date scratched into the corner, silent-film title cards for the line's
// labels); every picture is a splice the film jumps across, the reels turn, the camera pushes in, and the projector races
// into the hit. The hit: the camera pulls back through the wall into a movie palace (plates/home_movie-cinema), where the now
// fills its huge screen above rows of silhouettes, with the charged words on that screen. Sound: the projector's rattle, a
// splice on every picture, then a cinema-sized swell; under it all the recorded place (an 8mm projector running from the
// first frame, its switch, the reel's tail running out into the hit, then the movie palace's air), and recorded foley on
// every visual change (P.visual, scenes/foley.js): three splice ticks in turn, a card burning in, the gate jumping, a name
// scratched in, the reels racing, the pull back, the palace's curtain and seats. Pictures fill the film
// and the screen through the shared fit (fit.js). Plan and score are pure (no DOM); draw paints one canvas frame.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

export const ID = 'home_movie';
export const plates = ['home_movie-room', 'home_movie-cinema'];
export const textures = ['grain'];
export const sfx = ['sc-home_movie-rattle', 'sc-home_movie-rattle24', 'sc-home_movie-motor', 'sc-home_movie-splice', 'sc-home_movie-gate', 'sc-home_movie-flare', 'sc-home_movie-rush', 'sc-home_movie-swell', 'sc-home_movie-hallboom', 'sc-home_movie-hall',
  // recorded for the place (lib/reel-ai-drama/hooks/scenes/recorded.mjs): the projector running, the movie palace's air, the
  // projector switched on, the film's tail running out
  'sc-home_movie-rec-projector', 'sc-home_movie-rec-cinema', 'sc-home_movie-rec-switch', 'sc-home_movie-rec-runout',
  // round 3 foley, one for every kind of visual change (recorded.mjs): three splices through the gate, a title card burning
  // in, the gate jumping, a name scratched into the film, the reels racing, the pull back through the wall, the palace's
  // curtain and its seats
  'sc-home_movie-rec-splice-a', 'sc-home_movie-rec-splice-b', 'sc-home_movie-rec-splice-c', 'sc-home_movie-rec-burn', 'sc-home_movie-rec-jump',
  'sc-home_movie-rec-scratch', 'sc-home_movie-rec-race', 'sc-home_movie-rec-pullback', 'sc-home_movie-rec-curtain', 'sc-home_movie-rec-seats'];
export const opening = { name: 'cine/boom', level_db: -1.4 };

// ── The place, measured on the plates (1080x1920) ──────────────────────────────────────────────────

/** The projected light on the sheet (TL, TR, BR, BL): the film lands here. */
export const SHEET = [[553, 556], [944, 540], [937, 852], [558, 857]];
/** The projector's lens, and its two reels (centre, radii x/y) on the room plate. */
export const LENS = [308, 1278];
const REELS = [[290, 1121, 44, 56], [136, 1376, 72, 84]];
/** The movie palace's screen (TL, TR, BR, BL) on the cinema plate. */
export const SCREEN = [[255, 605], [690, 637], [688, 875], [260, 882]];
/** The film's own frame (8mm is about 4:3), drawn flat and then laid on the sheet or the screen. */
const FW = 800;
const FH = 620;
/** The movie palace's screen, drawn flat at its own shape (about 1.69:1), then laid on the screen: never stretched. */
const SW = 1040;
const SH = 616;
/** How big the film and the screen read on the frame, against their flat canvases (for the fit's sizes). */
const SHEET_VIEW = 0.85;
const SCREEN_VIEW = 0.82;

/** At least this many pictures (splices) play before the hit. */
export const MIN_SHOTS = 6;
const GAP = 0.2;
/** When a person's name starts to scratch in after their splice; how long before the hit the reels start to race. */
const NAME_IN = 0.05;
const RACE = 1;

// ── Plan ────────────────────────────────────────────────────────────────────────────────────────

const YEARISH = /\d/;

export function plan(choice, env) {
  const { duration, media, report, years = {} } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: GAP });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] }));
  const labels = labelsOf(choice, env);
  const charged = chargedAt(choice, env, beats[beats.length - 1].t);
  const tc = tcWithin(charged, 1.4, duration, 0.9);
  // The now: the picture on the charged words fills the cinema's screen; without one, the last picture does.
  const onHit = beats.length > 1 ? [...beats].reverse().find((b) => b.t >= tc - 0.12) ?? null : null;
  const now = (onHit ?? beats[beats.length - 1]).asset;
  const last = round(tc - 0.18);
  const assets = new Set(choice.beats.map((b) => b.asset));
  // The date scratched into the film: the first label that carries a figure (a year, a decade), else the first picture's year.
  const dated = labels.find((l) => YEARISH.test(l.text) && !(l.for && assets.has(l.for))) ?? null;
  const firstThen = beats.find((b) => b !== onHit)?.asset ?? now;
  const date = dated?.text ?? (years[firstThen] ? String(years[firstThen]) : null);
  const roles = new Map();
  for (const l of labels) if (l.for && assets.has(l.for) && !roles.has(l.for)) roles.set(l.for, l.text);
  // Free labels play as title cards, on their words.
  const cards = labels.filter((l) => l !== dated && !(l.for && assets.has(l.for)));

  const shots = [];
  for (const b of beats) {
    if (b === onHit) continue;
    if (b.t >= last) { report(`hook_beat_late: ${b.asset} lands in the breath before the hit; it does not play on the sheet`); continue; }
    shots.push({ t: b.t, asset: b.asset });
  }
  for (const l of cards) {
    if (l.t >= last) { report(`hook_label_late: "${l.text}" lands after the build; the screen carries the end`); continue; }
    shots.push({ t: l.t, asset: null, card: l.text });
  }
  shots.sort((a, b) => a.t - b.t);
  const kept = [];
  for (const s of shots) {
    const prev = kept[kept.length - 1];
    if (prev && s.t - prev.t < GAP) {
      s.t = round(prev.t + GAP);
      if (s.t >= last) { report(`hook_crowded: ${s.asset ?? `"${s.card}"`} has no room before the hit`); continue; }
    }
    kept.push(s);
  }
  // Frame 1 is alive: the first picture is on the sheet by 0.15 s, whatever its word.
  if (kept.length) kept[0].t = round(clamp(Math.min(kept[0].t, 0.15), 0.04, last));
  // The race into the hit: the film's pictures flash by again, latest first, closer (the projector speeding up).
  const shown = [...new Set([...kept].reverse().filter((s) => s.asset).map((s) => s.asset))];
  if (!shown.length) shown.push(now);
  let again = 0;
  for (const d of [0.44, 0.24]) {
    const t = round(tc - d);
    const prev = kept[kept.length - 1];
    if (prev && t < prev.t + GAP - 0.04) continue;
    let asset = shown[again++ % shown.length];
    if (shown.length > 1 && asset === prev?.asset) asset = shown[again++ % shown.length];
    kept.push({ t, asset, again: true });
  }
  // A long hold jumps the gate: the same picture again, closer, so nothing sits still while the line goes on.
  while (kept.length < MIN_SHOTS && kept.length) {
    let best = null;
    for (let i = 0; i < kept.length - 1; i++) {
      const g = kept[i + 1].t - kept[i].t;
      if (g >= 2 * GAP + 0.05 && (!best || g > best.g)) best = { i, g };
    }
    if (!best) break;
    const before = kept[best.i];
    kept.splice(best.i + 1, 0, { t: round(before.t + best.g / 2), asset: before.asset, card: before.card, again: true });
  }
  if (!kept.length) kept.push({ t: 0.05, asset: now, again: true });
  // A person is named once, on their first picture, scratched along the bottom of the film; their role label under it.
  const seen = new Set();
  for (const s of kept) {
    if (!s.asset || s.again) continue;
    const name = personName(media[s.asset]);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    s.name = name;
    if (roles.has(s.asset)) s.role = roles.get(s.asset);
  }
  kept.forEach((s, i) => { s.k = i; });
  const word = hitWord(choice.charged);
  const soundBeats = kept.map((s) => s.t);
  // Every visual change draw shows (scenes/foley.js: each gets its own small sound): the lamp striking, each splice (a
  // picture, a title card, the gate jumping), each name scratching in, the reels racing, the pull back into the palace.
  const visual = [{ t: 0, what: 'the lamp strikes, the sheet lights, the camera starts pushing in' }];
  for (const s of kept) {
    visual.push({ t: s.t, what: s.card ? `title card "${s.card}" burns in` : s.again ? 'the gate jumps: the picture again, closer' : 'a splice: a new picture rolls through the gate' });
    if (s.name) visual.push({ t: round(s.t + NAME_IN), what: `"${s.name}" scratches in along the film` });
  }
  if (tc - RACE > 0.1) visual.push({ t: round(tc - RACE), what: 'the reels race' });
  visual.push({ t: tc, what: 'the hit: the pull back through the wall into the movie palace, the words on its screen' });
  return {
    id: ID, duration, tc, shots: kept, date: date ? date.toUpperCase().replace(/(\d)S\b/g, '$1s') : null,
    hit: { asset: now, word, name: word ? null : personName(media[now]) || null },
    soundBeats, pulse: { beats: soundBeats.filter((t) => t > 0.12), charged: tc },
    visual: mergeVisual(visual.filter((v) => v.t < duration - 0.05)),
  };
}

/** The visual changes in order; two on the same frame (within 0.02 s) are one change. Pure. */
function mergeVisual(list) {
  const out = [];
  for (const v of [...list].sort((a, b) => a.t - b.t)) {
    const prev = out[out.length - 1];
    if (prev && v.t - prev.t < 0.02) prev.what += `; ${v.what}`;
    else out.push({ ...v });
  }
  return out;
}

// ── Score ───────────────────────────────────────────────────────────────────────────────────────

const S = (n) => CINE(`sc-home_movie-${n}`);
const PL = (n) => CINE(`pl-${n}`);
const PNO = ['pno131', 'pno156', 'pno196', 'pno233', 'pno262', 'pno311', 'pno392', 'pno523'];
const PULSES = ['pulse65', 'pulse73', 'pulse82', 'pulse98', 'pulse110', 'pulse131', 'pulse147', 'pulse165', 'pulse196', 'pulse220'];
const RISERS = [3, 2.5, 2, 1.5, 1];
const REVCYMS = [1.6, 1, 0.5];
const BED_LEN = 4;
/** The recorded beds are 10 s (recorded.mjs BED_LEN). */
const REC_LEN = 10;
const REC = (n) => S(`rec-${n}`);

export function score(p) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => {
    if (t + 0.01 < 0 || t > duration) return;
    out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead });
  };
  const bedA = (src, t, gain, len, bl = BED_LEN) => { for (let s = t; s < t + len - 0.05; s += bl - 0.15) A(src, s, gain, { trim: Math.min(bl, t + len - s) }); };
  const shots = p.soundBeats;
  const n = shots.length;
  // the room: the projector switched on, its lamp striking, the rattle and the crackle of old film, a low drone under it
  A(CINE('boom'), 0, 0.5); A(CINE('sub'), 0, 0.42); A(CINE('crack'), 0, 0.22); A(S('motor'), 0, 0.75); A(PL('lampon'), 0, 0.55);
  const race = round(Math.max(0.6, tc - 1.0));
  bedA(S('rattle'), 0.05, 0.4, race - 0.05);
  bedA(S('rattle24'), race, 0.46, gap - race);
  bedA(PL('crackle'), 0, 0.32, gap);
  A(FOLEY.room[0], 0, 0.3, { trim: gap });
  A(CINE('drone'), 0.25, 0.16, { trim: gap - 0.25 });
  // the recorded room: the projector running (motor, claw, fan) from the first frame to the breath, and its switch on the
  // frame the lamp strikes
  bedA(REC('projector'), 0, 0.8, gap, REC_LEN);
  A(REC('switch'), 0, 0.8);
  // the reel's tail running out as the film races into the hit: its loud clack (0.975 s in) on the last splice
  if (n && shots[n - 1] - 0.975 > 0.3) A(REC('runout'), shots[n - 1] - 0.975, 0.75);
  // every picture is a splice through the gate: a pop, the gate jumping, the lamp flaring, a felt note climbing, a pulse
  shots.forEach((t, i) => {
    A(S('splice'), t - 0.02, 0.8); A(S('gate'), t + 0.01, 0.5); A(S('flare'), t, 0.32 + 0.02 * i);
    A(PL(PNO[Math.min(i, PNO.length - 1)]), t, 0.3);
    A(CINE(PULSES[Math.max(0, PULSES.length - n + i)] ?? 'pulse65'), t, 0.32 + 0.3 * (i / Math.max(1, n)));
    if (i > 0) A(CINE('air'), t - 0.12, 0.12 + 0.1 * (i / n));
    A(FOLEY.shutter[i % FOLEY.shutter.length], t + 0.04, 0.22);
  });
  // round 3 foley on every visual change: each splice its own recorded tick (three in turn), a title card burning in, the
  // gate jumping on a repeat, a name scratched into the emulsion, the lens's focus twist as the push starts, the reels racing
  // (repeats in a row, as in the race into the hit, alternate the jump with the next splice: never the same file twice)
  const splice = rotor(['splice-a', 'splice-b', 'splice-c']);
  let jumped = false;
  p.shots.forEach((s) => {
    if (s.card) A(REC('burn'), s.t, 0.4);
    else if (s.again && !jumped) A(REC('jump'), s.t, 0.3);
    else A(REC(splice()), s.t, 0.36);
    jumped = !!s.again && !jumped && !s.card;
    if (s.name) A(REC('scratch'), s.t + NAME_IN, 0.24);
  });
  A(PL('focus'), 0.02, 0.22);
  if (tc - RACE > 0.1) A(REC('race'), tc - RACE, 0.34);
  // the build: a riser and a reverse cymbal into the breath, the gate chattering faster and faster
  const rd = RISERS.find((x) => x <= gap - 0.05);
  if (rd) A(CINE(`riser${Math.round(rd * 10)}`), gap - rd, 0.4);
  const cd = REVCYMS.find((x) => x <= gap - 0.05);
  if (cd) A(CINE(`revcym${Math.round(cd * 10)}`), gap - cd, 0.42);
  Array.from({ length: 8 }, (_, i) => round(gap - 0.75 + 0.71 * Math.pow(i / 7, 0.6))).forEach((t, i) => A(S('gate'), t, 0.18 + 0.04 * i));
  // the hit: the pull back through the wall (a rush that leads into it), the cinema's boom and its swell
  A(S('rush'), tc - 0.1, 0.7, { lead: true }); A(FOLEY.whooshC[0], tc - 0.06, 0.4, { lead: true });
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(S('hallboom'), tc, 0.85); A(S('swell'), tc, 0.8);
  A(CINE('braam'), tc, 0.38); A(PL('chmajor'), tc, 0.42); A(PL('shimmer'), tc, 0.38); A(CINE('ring'), tc, 0.26); A(CINE('crack'), tc, 0.3);
  A(CINE('whoosh'), tc, 0.5); A(PL('pno131'), tc + 0.22, 0.28); A(PL('pno196'), tc + 0.5, 0.2); A(PL('trem131'), tc + 0.15, 0.12);
  bedA(S('hall'), tc, 0.55, duration - tc);
  // the place after the hit, recorded: the tail whipping free of the gate as we go through the wall, the movie palace's
  // huge air, and the booth's projector running on behind us
  A(REC('runout'), tc, 0.6);
  // round 3: the huge pull back through the wall, the screen flaring, the palace's velvet curtain and its old seats
  A(REC('pullback'), tc, 0.7); A(S('flare'), tc + 0.01, 0.36); A(REC('curtain'), tc + 0.25, 0.34); A(REC('seats'), tc + 0.9, 0.28);
  bedA(REC('cinema'), tc, 0.6, duration - tc, REC_LEN);
  bedA(REC('projector'), tc + 0.08, 0.4, duration - tc - 0.08, REC_LEN);
  A(CINE('boom'), tc + 1, 0.2);
  // the breath before the hit: what starts in it plays at 6% (the two lead-ins excepted); beds stop at its edge
  return out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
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
const isLogo = (m) => isLogoMedia(m) || m?.kind === 'headline';
/** Old film stock: warm, faded, lifted blacks. */
const STOCK = 'sepia(.4) saturate(.8) contrast(1.22) brightness(.97)';

/** A picture filling a box through the shared fit (fit.js): `view` scales the box to the size the viewer sees it at, `light`
 *  is the light on it, `z` zooms in about the eye line (a gate jumping closer; never a logo), `filter` is the scene's grade
 *  (never on a logo). A cut-out stands on a warm wall, as in an old home movie. */
function picture(c, R, id, x, y, w, h, o = {}) {
  const m = R.media[id] ?? {};
  const im = R.soft(id);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  if (!im) { c.fillStyle = '#1a140e'; c.fillRect(x, y, w, h); c.restore(); return; }
  const meta = m.width ? m : { ...m, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height };
  const k = o.view ?? 1;
  const r = fitRecipe(meta, { w: w * k, h: h * k, role: 'screen', light: o.light ?? 0.6, person: m.people?.[0] ?? null });
  const z = r.mode === 'logo' ? 1 : (o.z ?? 1);
  const zx = x + w * 0.5;
  const zy = y + h * 0.42;
  drawFit(c, im, r, zx - (zx - x) * z, zy - (zy - y) * z, w * z, h * z, { extra: o.filter ?? '', ground: r.mode === 'cutout' ? '#4a3b2e' : undefined });
  c.restore();
}

function text(c, s, x, y, size, color, o = {}) {
  c.save();
  c.font = `${o.weight ?? 700} ${size}px ${o.font === 'Rob' ? ROB : PRAG}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (o.ls) c.letterSpacing = `${o.ls}px`;
  c.shadowColor = o.shadow ?? 'rgba(0,0,0,0.55)';
  c.shadowBlur = o.blur ?? 20;
  c.shadowOffsetY = o.dy ?? 3;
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

/** One line, or two balanced lines when one would be smaller than `min`. Never cut. */
function fitLines(c, s, max, width, min) {
  const one = fitSize(c, s, max, width);
  const words = s.split(' ');
  if (one >= min || words.length < 2) return { lines: [s], size: one };
  let best = null;
  for (let k = 1; k < words.length; k++) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
    const size = Math.min(...lines.map((l) => fitSize(c, l, max, width)));
    if (!best || size > best.size) best = { lines, size };
  }
  return best.size > one ? best : { lines: [s], size: one };
}

function textLines(c, fit, x, y, color, o = {}) {
  const lh = fit.size * 1.06;
  fit.lines.forEach((l, i) => text(c, l, x, y + (i - (fit.lines.length - 1) / 2) * lh, fit.size, color, o));
}

/** A flat canvas laid onto a four-corner surface (TL, TR, BR, BL) in thin vertical strips: a trapezoid in perspective. */
function onQuad(c, src, Q, n = 28) {
  const sw = src.width;
  const sh = src.height;
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 1) / n;
    const t0 = [lerp(Q[0][0], Q[1][0], u0), lerp(Q[0][1], Q[1][1], u0)];
    const t1 = [lerp(Q[0][0], Q[1][0], u1), lerp(Q[0][1], Q[1][1], u1)];
    const b0 = [lerp(Q[3][0], Q[2][0], u0), lerp(Q[3][1], Q[2][1], u0)];
    const ws = sw / n;
    c.save();
    c.transform((t1[0] - t0[0]) / ws, (t1[1] - t0[1]) / ws, (b0[0] - t0[0]) / sh, (b0[1] - t0[1]) / sh, t0[0], t0[1]);
    c.drawImage(src, u0 * sw, 0, ws + (i < n - 1 ? 1.2 : 0), sh, 0, 0, ws + (i < n - 1 ? 1.2 : 0), sh);
    c.restore();
  }
}

const quadPath = (c, Q) => { c.beginPath(); c.moveTo(...Q[0]); c.lineTo(...Q[1]); c.lineTo(...Q[2]); c.lineTo(...Q[3]); c.closePath(); };
const centre = (Q) => [(Q[0][0] + Q[1][0] + Q[2][0] + Q[3][0]) / 4, (Q[0][1] + Q[1][1] + Q[2][1] + Q[3][1]) / 4];

/** The camera at zoom Z on (cx, cy), `sx`/`sy` pixels of shake. */
function cam(c, Z, cx, cy, sx = 0, sy = 0) {
  c.setTransform(Z, 0, 0, Z, W / 2 - cx * Z + sx, H / 2 - cy * Z + sy);
}

function dust(c, t, seed, n, box, o = {}) {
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

/** The film's frame at time t: the shot through a weaving gate on faded stock, with dust, hair, scratches and the date. */
function filmFrame(R, P, t, k) {
  const cv = R.canvas('hm:film', FW, FH);
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.filter = 'none';
  const ff = Math.floor(t * 18); // the film's own frame (18 a second)
  const r = rng(ff * 7 + 3);
  const s = P.shots[k];
  const d = t - s.t;
  c.fillStyle = '#0c0907';
  c.fillRect(0, 0, FW, FH);
  // The splice: the new picture rolls down through the gate, the frame line crossing, two over-bright frames.
  const roll = d < 0.11 ? (1 - E.out(d / 0.11)) * FH * 0.6 : 0;
  const wx = (r() - 0.5) * 7;
  const wy = (r() - 0.5) * 6 + roll;
  const flick = 0.9 + 0.12 * r();
  const blow = d < 0.08 ? 1.6 - 7 * d : 1;
  const zoom = (s.again ? 1.28 : 1.04) + 0.05 * clamp(d / 1.5);
  const filter = `${STOCK} brightness(${(flick * blow).toFixed(3)})`;
  const drawShot = (oy) => {
    if (s.card) {
      // A silent-film title card: deep black (the sheet goes dark), a double rule with corner marks, the label large in
      // paper white, glowing a little as projected white does on cloth.
      c.fillStyle = '#050403';
      c.fillRect(wx, oy, FW, FH);
      c.strokeStyle = 'rgba(254,249,243,0.8)';
      c.lineWidth = 4;
      c.strokeRect(wx + 40, oy + 40, FW - 80, FH - 80);
      c.lineWidth = 1.5;
      c.strokeRect(wx + 56, oy + 56, FW - 112, FH - 112);
      c.fillStyle = 'rgba(254,249,243,0.8)';
      for (const [px, py] of [[40, 40], [FW - 40, 40], [FW - 40, FH - 40], [40, FH - 40]]) { c.beginPath(); c.arc(wx + px, oy + py, 9, 0, 7); c.fill(); }
      textLines(c, fitLines(c, s.card, 168, FW - 170, 104), FW / 2 + wx, oy + FH / 2 + 4, PAPER, { blur: 26, shadow: 'rgba(255,236,210,0.45)', dy: 0 });
    } else {
      picture(c, R, s.asset, wx - 6, oy - 6, FW + 12, FH + 12, { z: zoom, filter, view: SHEET_VIEW });
    }
  };
  drawShot(wy);
  if (roll > 1) {
    // the frame before it, above the frame line
    const prev = P.shots[k - 1];
    if (prev?.asset) picture(c, R, prev.asset, wx - 6, wy - FH - 40, FW + 12, FH + 12, { z: prev.again ? 1.28 : 1.06, filter: STOCK, view: SHEET_VIEW });
    c.fillStyle = '#050403';
    c.fillRect(0, wy - 40, FW, 40);
  }
  // The name (and role) scratched along the bottom of the frame, on that picture's first run.
  if (s.name && d >= NAME_IN) {
    const a = clamp((d - NAME_IN) / 0.12);
    const fs = fitSize(c, s.name, 62, FW * 0.82);
    text(c, s.name, FW / 2 + wx * 0.5, FH - (s.role ? 116 : 84) + wy * 0.3, fs, PAPER, { alpha: a, ls: 3, blur: 16, shadow: 'rgba(0,0,0,0.9)', dy: 0 });
    if (s.role) text(c, s.role, FW / 2 + wx * 0.5, FH - 62 + wy * 0.3, fitSize(c, s.role, 36, FW * 0.8, ROB, 500), 'rgba(254,249,243,0.9)', { alpha: a, font: 'Rob', weight: 500, blur: 12, shadow: 'rgba(0,0,0,0.9)', dy: 0 });
  }
  // The date scratched into the corner, white and a little uneven, on every frame.
  if (P.date) {
    c.save();
    c.translate(FW - 56 + wx * 0.4, 70 + wy * 0.4);
    c.rotate(-0.035);
    c.font = `700 ${fitSize(c, P.date, 56, FW * 0.46)}px ${PRAG}`;
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    c.fillStyle = 'rgba(254,249,243,0.88)';
    c.shadowColor = 'rgba(0,0,0,0.85)';
    c.shadowBlur = 6;
    c.fillText(P.date, 0, 0);
    c.restore();
  }
  // Dust, a hair, scratches: different on every film frame, as the gate drags the stock through.
  c.save();
  for (let i = 0; i < 14; i++) {
    const big = r() < 0.18;
    c.fillStyle = r() < 0.55 ? `rgba(0,0,0,${0.5 + 0.4 * r()})` : `rgba(255,248,235,${0.4 + 0.4 * r()})`;
    c.beginPath();
    c.ellipse(r() * FW, r() * FH, (big ? 5 : 1.6) * (0.5 + r()), (big ? 3 : 1.6) * (0.5 + r()), r() * 3, 0, 7);
    c.fill();
  }
  if (r() < 0.35) {
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 1.6;
    c.beginPath();
    const hx = r() * FW;
    const hy = r() * FH;
    c.moveTo(hx, hy);
    c.bezierCurveTo(hx + 30 * (r() - 0.5), hy + 40, hx + 60 * (r() - 0.5), hy + 70, hx + 40 * (r() - 0.5), hy + 110);
    c.stroke();
  }
  const sr = rng(Math.floor(t * 3) + 41);
  for (let i = 0; i < 2; i++) {
    const sx = sr() * FW + 6 * Math.sin(t * 9 + i);
    c.fillStyle = `rgba(255,248,235,${0.16 + 0.14 * r()})`;
    c.fillRect(sx, 0, 1.4, FH);
  }
  // The lamp's hot centre and dark corners: an old projector's uneven light.
  const v = c.createRadialGradient(FW / 2, FH / 2, FH * 0.15, FW / 2, FH / 2, FW * 0.62);
  v.addColorStop(0, 'rgba(255,236,200,0.10)');
  v.addColorStop(1, 'rgba(20,10,4,0.55)');
  c.fillStyle = v;
  c.fillRect(0, 0, FW, FH);
  c.restore();
  // the film's blacks lifted to the bare cloth's tone; a title card stays nearly black, so it reads as a dark card, not beige
  c.globalCompositeOperation = 'lighten';
  c.fillStyle = s.card ? 'rgb(30,25,21)' : 'rgb(92,76,62)';
  c.fillRect(0, 0, FW, FH);
  c.globalCompositeOperation = 'source-over';
  return cv;
}

/** The now on the movie palace's screen: the picture, dimmed under the charged words, which sit large in its middle. */
function screenFrame(R, P, d) {
  const cv = R.canvas('hm:screen', SW, SH);
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.filter = 'none';
  const words = P.hit.word ?? P.hit.name;
  const bright = (1 + 0.3 * Math.exp(-d / 0.14)) * (words ? 0.42 : 1);
  picture(c, R, P.hit.asset, -4, -4, SW + 8, SH + 8, { z: 1.06 - 0.04 * clamp(d / 1.6), view: SCREEN_VIEW, light: 0.7, filter: `contrast(1.08) saturate(.95) brightness(${bright.toFixed(3)})` });
  if (words) {
    // the words as big as the screen holds them: two lines before they shrink
    const fit = fitLines(c, words, 260, SW * 0.9, 170);
    const a = E.out(d / 0.16);
    const rise = lerp(34, 0, E.out5(d / 0.3));
    textLines(c, fit, SW / 2, SH / 2 + rise, P.hit.word ? ORANGE : PAPER, { alpha: a, blur: 34, shadow: 'rgba(0,0,0,0.8)', dy: 4 });
  }
  return cv;
}

/** The room: the plate, the reels turning, the sheet lit by the film, the beam with dust in it. */
function drawRoom(c, R, P, t, lamp, k) {
  const plate = R.plate('home_movie-room');
  c.drawImage(plate, 0, 0, W, H);
  // The reels turn: the plate's own reels, cut out and rotated about their hubs.
  REELS.forEach(([x, y, rx, ry], i) => {
    c.save();
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 7);
    c.clip();
    c.translate(x, y);
    c.scale(1, ry / rx);
    c.rotate((i ? -1 : 1) * t * (2.4 + (t > P.tc - RACE ? 1.4 : 0)) * Math.PI);
    c.scale(1, rx / ry);
    c.translate(-x, -y);
    c.drawImage(plate, x - rx - 4, y - ry - 4, 2 * rx + 8, 2 * ry + 8, x - rx - 4, y - ry - 4, 2 * rx + 8, 2 * ry + 8);
    c.restore();
  });
  // The film on the sheet: multiplied into the lit cloth (its folds and weave stay in the picture). The film's blacks are
  // lifted to the bare cloth's tone first, so a dark picture is unlit sheet, never a black box.
  if (k >= 0) {
    // laid onto the sheet once, on its own layer (strip seams never double up), then multiplied in whole
    const film = filmFrame(R, P, t, k);
    const layer = R.canvas('hm:sheet', W, H);
    const l = layer.getContext('2d');
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.globalAlpha = 1;
    l.fillStyle = '#fff';
    l.fillRect(0, 0, W, H);
    onQuad(l, film, SHEET);
    c.save();
    quadPath(c, SHEET);
    c.clip();
    c.globalCompositeOperation = 'multiply';
    c.drawImage(layer, 0, 0, W, H);
    c.globalCompositeOperation = 'screen';
    c.globalAlpha = 0.1 * clamp(lamp, 0, 1);
    c.drawImage(layer, 0, 0, W, H);
    c.restore();
  }
  // The lamp's flicker on the cloth and the wall around it.
  const [qx, qy] = centre(SHEET);
  c.save();
  c.globalCompositeOperation = lamp < 1 ? 'multiply' : 'screen';
  const g = c.createRadialGradient(qx, qy, 40, qx, qy, 380);
  const f = lamp < 1 ? Math.round(255 * lamp) : 0;
  g.addColorStop(0, lamp < 1 ? `rgb(${f},${f},${f})` : `rgba(255,225,180,${0.12 * (lamp - 1)})`);
  g.addColorStop(1, lamp < 1 ? `rgb(${Math.min(255, f + 60)},${Math.min(255, f + 60)},${Math.min(255, f + 60)})` : 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(qx - 420, qy - 420, 840, 840);
  c.restore();
  // The beam, flickering, dust turning in it.
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.beginPath();
  c.moveTo(LENS[0] - 10, LENS[1] - 8);
  c.lineTo(LENS[0] + 10, LENS[1] + 8);
  c.lineTo(SHEET[2][0], SHEET[2][1]);
  c.lineTo(SHEET[1][0], SHEET[1][1]);
  c.lineTo(SHEET[0][0], SHEET[0][1]);
  c.lineTo(SHEET[3][0], SHEET[3][1]);
  c.closePath();
  c.clip();
  const bm = c.createLinearGradient(LENS[0], LENS[1], qx, qy);
  bm.addColorStop(0, `rgba(255,228,180,${0.3 * lamp})`);
  bm.addColorStop(1, `rgba(255,220,170,${0.03 * lamp})`);
  c.fillStyle = bm;
  c.fillRect(0, 500, W, 820);
  dust(c, t, 13, 140, [280, 520, 680, 780], { vx: 6, vy: 12, size: 2.4, alpha: 0.65 * lamp, col: '255,228,190' });
  c.restore();
  // The lens: a hot core that flares on every splice.
  c.save();
  c.globalCompositeOperation = 'lighter';
  const ds = k >= 0 ? t - P.shots[k].t : 9;
  const fl = 0.45 * lamp + 0.6 * Math.exp(-ds / 0.07) + 0.6 * Math.exp(-t / 0.12);
  const lr = c.createRadialGradient(LENS[0], LENS[1], 0, LENS[0], LENS[1], 150);
  lr.addColorStop(0, `rgba(255,240,215,${Math.min(1, fl)})`);
  lr.addColorStop(1, 'rgba(255,170,90,0)');
  c.fillStyle = lr;
  c.fillRect(LENS[0] - 150, LENS[1] - 150, 300, 300);
  c.restore();
}

/** The movie palace: the plate, the now on its screen, the screen's light on the room, the booth's beam alive with dust. */
function drawCinema(c, R, P, d) {
  c.drawImage(R.plate('home_movie-cinema'), 0, 0, W, H);
  const film = screenFrame(R, P, d);
  c.save();
  quadPath(c, SCREEN);
  c.clip();
  onQuad(c, film, SCREEN);
  c.restore();
  const [sx, sy] = centre(SCREEN);
  c.save();
  c.globalCompositeOperation = 'screen';
  const g = c.createRadialGradient(sx, sy, 200, sx, sy, 900);
  // the screen's spill on the hall: a gentle swell on the hit, never a haze over the stalls
  g.addColorStop(0, `rgba(255,236,210,${0.08 + 0.1 * Math.exp(-d / 0.2)})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(sx - 900, sy - 900, 1800, 1800);
  dust(c, d + 3, 29, 70, [380, 300, 500, 420], { vx: 4, vy: 8, size: 2.2, alpha: 0.45, col: '230,240,255' });
  c.restore();
}

/** Vignette, the flash on the hit, an anamorphic streak, moving grain. */
function finish(c, R, t, tc, hitY) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  const v = c.createRadialGradient(W / 2, H * 0.5, H * 0.24, W / 2, H * 0.5, H * 0.8);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.7)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  const d = t - tc;
  // a warm kick on the hit, never a white frame
  let fl = d >= 0 ? 0.16 * Math.exp(-d * 14) : 0;
  if (t < 0.2) fl = Math.max(fl, 0.2 * Math.exp(-t * 14));
  if (fl > 0.01) { c.fillStyle = `rgba(255,236,214,${fl})`; c.fillRect(0, 0, W, H); }
  const a = d >= 0 ? Math.exp(-d * 3.4) : 0;
  if (a > 0.01) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const [h, al, col] of [[200, 0.16, '255,140,60'], [50, 0.4, '255,190,140'], [8, 0.85, '255,245,235']]) {
      const lg = c.createLinearGradient(0, 0, W, 0);
      lg.addColorStop(0, `rgba(${col},0)`);
      lg.addColorStop(0.5, `rgba(${col},${al * a})`);
      lg.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = lg;
      c.fillRect(0, hitY - h / 2, W, h);
    }
    c.restore();
  }
  const grain = R.soft('tex:grain');
  if (grain) {
    const r = rng(Math.floor(t * 24) + 1);
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.42;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

/** The camera on the sheet at zoom Zc (sheet centre) maps to the camera on the cinema screen at the same apparent size. */
const SHEET_W = Math.hypot(SHEET[1][0] - SHEET[0][0], SHEET[1][1] - SHEET[0][1]);
const SCREEN_W = Math.hypot(SCREEN[1][0] - SCREEN[0][0], SCREEN[1][1] - SCREEN[0][1]);

export function draw(c, t, P, R) {
  const tc = P.tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.filter = 'none';
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  const [qx, qy] = centre(SHEET);
  // The room camera: framed on the sheet with the projector in the corner, pushing in harder and harder into the hit.
  const push = Math.pow(clamp(t / Math.max(0.2, tc)), 1.8);
  const roomZ = (k) => lerp(1.32, 2.15, push) * (1 + 0.02 * k);
  const roomC = () => [lerp(640, qx, E.inout(clamp(t / Math.max(0.3, tc)))), lerp(880, qy + 40, E.inout(clamp(t / Math.max(0.3, tc))))];
  if (t < tc) {
    let k = -1;
    P.shots.forEach((s, i) => { if (t >= s.t) k = i; });
    const ds = k >= 0 ? t - P.shots[k].t : 9;
    // The lamp: up in the first frames, a dip on every splice, a flutter always.
    let lamp = clamp(t / 0.05) * (0.92 + 0.08 * Math.sin(t * 61) * Math.sin(t * 23));
    if (ds < 0.04) lamp *= 0.35;
    const kick = Math.exp(-ds / 0.07);
    const r = rng(Math.floor(t * 30) + 5);
    const hand = 1 + push * 2;
    const [cx, cy] = roomC();
    cam(c, roomZ(kick), cx + Math.sin(t * 1.7) * 4, cy + Math.cos(t * 1.3) * 3, (r() - 0.5) * hand, (r() - 0.5) * hand + 9 * kick);
    drawRoom(c, R, P, t, lamp, k);
    finish(c, R, t, tc, qy);
    return;
  }
  // The hit: the camera pulls back through the wall into the movie palace; the now fills its huge screen.
  const d = t - tc;
  const [sx, sy] = centre(SCREEN);
  // close enough that the screen (and its words) fills the frame's width, the stalls still below it
  const Zend = 1.95 - 0.05 * clamp((d - 0.7) / 2);
  const u = E.out(d / 0.95);
  // Start where the sheet was on the frame (same size, same place), so the cut reads as one move backwards.
  const zSheet = 2.15 * (1 + 0.11 * Math.exp(-d * 6));
  const Zs = Math.max((zSheet * SHEET_W) / SCREEN_W * 1.25, (W * 1.18) / SCREEN_W);
  const Z = lerp(Zs, Zend, u);
  const cx = lerp(sx, 478, u);
  const cy = lerp(sy, 800, u);
  let shx = 0;
  let shy = 0;
  if (d < 0.45) { const a = 20 * Math.exp(-d * 9); const r = rng(Math.floor(t * 60) + 11); shx = (r() - 0.5) * 2 * a; shy = (r() - 0.5) * 2 * a; }
  // Motion blur on the fast part of the pull: the hall again, a little larger, half seen.
  if (d < 0.3) {
    c.globalAlpha = 1;
    cam(c, Z * 1.025, cx, cy, shx, shy);
    drawCinema(c, R, P, d);
    c.globalAlpha = 0.6 + 0.4 * (d / 0.3);
  }
  cam(c, Z, cx, cy, shx, shy);
  drawCinema(c, R, P, d);
  c.globalAlpha = 1;
  // (No wash of the room's plate over the hall on the cut: its white sheet read as a white flash. The pull back is the move.)
  const hitY = H / 2 + (sy - cy) * Z;
  finish(c, R, t, tc, hitY);
}
