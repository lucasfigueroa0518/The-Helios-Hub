// Coin Toss (scene hook, 2026-12-18): a choice between two futures: an offer turned down, two roads.
// Contract: scenes/README.md. The place (plates/coin_toss-key): a dark room, a scarred wooden table under one green-shaded
// hanging lamp. A heavy brass coin, each face struck with one road (a logo or a known face in relief, and the road's words),
// is flicked up into the lamp's light on the first word and turns there in slow motion: each face swings round and catches the
// lamp as its road is said, while the story's other pictures drop as prints onto the table. On the charged words it lands,
// rattles flat with the road taken face up, and the camera drops onto it: the words of that face fill with orange enamel.
// Sound: the flick's ring, the whirr of the spin, a glint on every face, the landing, metal settling, then a beat of silence;
// under it the recorded room (one lamp's hum, wind outside) and real foley for the flick and the landing. The coin is tossed:
// off the thumb fast, floating in slow motion through the lamp's light, fast into the table; the road taken is blank until
// it lands. Recorded foley answers every visual change (P.visual, scenes/foley.js): the rise off the thumb, a spin whoosh on
// every edge-on pass (three in turn), a ring on every face (two in turn), each print landing its own way, the fall, the
// clink, the rattle down flat, the lamp's chain, the camera's drop. Prints and struck pictures fill through the shared fit.
// Plan and score are pure (no DOM); draw paints one canvas frame.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, isLogoMedia, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

export const ID = 'coin_toss';
export const plates = ['coin_toss-key'];
export const textures = ['grain'];
export const sfx = ['sc-coin_toss-flick', 'sc-coin_toss-whirr', 'sc-coin_toss-glint', 'sc-coin_toss-pass', 'sc-coin_toss-land', 'sc-coin_toss-settle', 'sc-coin_toss-tick', 'sc-coin_toss-lamp', 'sc-coin_toss-drop',
  // recorded for the place (lib/reel-ai-drama/hooks/scenes/recorded.mjs): the room, the flick, the landing
  'sc-coin_toss-rec-room', 'sc-coin_toss-rec-flick', 'sc-coin_toss-rec-land',
  // round 3 foley, one for every kind of visual change (recorded.mjs): the coin rising off the thumb, three spin whooshes as
  // it goes edge-on, two rings as a face swings to the lamp, the fall into the table, the clink and the rattle down flat, the
  // last settle, three prints landing on the wood, the lamp creaking on its chain, the camera dropping onto the coin
  'sc-coin_toss-rec-rise', 'sc-coin_toss-rec-spin-a', 'sc-coin_toss-rec-spin-b', 'sc-coin_toss-rec-spin-c', 'sc-coin_toss-rec-ring-a', 'sc-coin_toss-rec-ring-b',
  'sc-coin_toss-rec-fall', 'sc-coin_toss-rec-clink', 'sc-coin_toss-rec-rattle', 'sc-coin_toss-rec-still', 'sc-coin_toss-rec-print-a', 'sc-coin_toss-rec-print-b',
  'sc-coin_toss-rec-print-c', 'sc-coin_toss-rec-creak', 'sc-coin_toss-rec-drop'];
export const opening = { name: 'cine/boom', level_db: -1.4 };

// ── The place, measured on the plate (1080x1920) ───────────────────────────────────────────────────

/** The lamp's mouth (its light), the brightest spot of its pool on the table, and where the coin lands. */
export const LAMP = [540, 496];
export const POOL = [600, 1140];
export const LAND = [572, 1192];
/** How round a flat thing on the table looks from this camera (its height over its width). */
export const FLAT = 0.4;
/** Where the story's other pictures fall onto the table: centre, turn. All inside what the camera sees while the coin flies
 *  (x 224–926 at its closest, a print's half width with its turn about 150), so no print is cut by the frame's edge. */
const SLOTS = [[400, 1318, -0.16], [752, 1262, 0.13], [470, 1432, 0.06], [700, 1422, -0.09]];
/** Where the coin leaves the thumb, and the top of its arc (in the lamp's light). */
export const START = [640, 1380];
const APEX = 760;
/** The coin: radius in the plate's pixels, its edge's thickness. */
const RAD = 128;
const THICK = 0.12;
/** Half turns a second in slow motion. */
const RATE = 3.4;
const FALL = 0.46;
/** A print's fall onto the table; after the landing, when the enamel fills and when the coin lies still. */
const PRINT_FALL = 0.42;
const ENAMEL = 0.08;
const STILL = 0.75;

// ── Plan ────────────────────────────────────────────────────────────────────────────────────────

const isLogo = (m) => isLogoMedia(m) || m?.kind === 'headline';
/** A picture that can be struck into metal: a logo, or one known person. */
const strikable = (m) => !!m && (isLogo(m) || ((m.people ?? []).length === 1 && !!personName(m)));
const wrapPi = (x) => { const y = ((x + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return y; };

export function plan(choice, env) {
  const { duration, media, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: 0.2 });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] }));
  const labels = labelsOf(choice, env);
  const charged = chargedAt(choice, env, beats[beats.length - 1].t);
  const tc = tcWithin(charged, 1.5, duration, 0.9);
  const assets = new Set(beats.map((b) => b.asset));
  const forOf = (asset) => labels.find((l) => l.for === asset)?.text ?? null;
  const free = labels.filter((l) => !(l.for && assets.has(l.for)));
  const word = hitWord(choice.charged);
  const first = beats[0];
  const onHit = beats.length > 1 ? [...beats.slice(1)].reverse().find((b) => b.t >= tc - 0.12) ?? null : null;
  // Face A: the first road (the first picture, struck if it can be, and its words). Face B: the road taken, on the charged words.
  const aAsset = strikable(media[first.asset]) ? first.asset : null;
  const aText = forOf(first.asset) ?? free.find((l) => l.t < tc - 0.1 && l.text !== word)?.text ?? (aAsset ? personName(media[aAsset]) || null : null);
  const bAsset = onHit && onHit.asset !== aAsset && strikable(media[onHit.asset]) ? onHit.asset : null;
  const bText = word ?? (onHit ? forOf(onHit.asset) : null) ?? [...free].reverse().find((l) => l.text !== aText)?.text ?? (bAsset ? personName(media[bAsset]) || null : null);
  if (!bAsset && !bText) report('hook_coin_blank: the road taken has no picture to strike and no words; its face is plain');
  const faces = { A: { asset: aAsset, text: aText }, B: { asset: bAsset, text: bText } };
  // Each spoken moment before the fall turns a face to the lamp: its own road's face, else the road last shown (never the
  // road taken before its word: that face is the payoff).
  const moments = [
    ...beats.filter((b) => b !== onHit).map((b) => ({ t: b.t, asset: b.asset })),
    ...labels.map((l) => ({ t: l.t, text: l.text })),
  ].sort((a, b) => a.t - b.t);
  const flick = 0.04;
  const turns = [];
  let shown = 'A';
  for (const m of moments) {
    if (m.t < flick + 0.24 || m.t > tc - FALL - 0.12) continue;
    const isA = (m.asset && m.asset === faces.A.asset) || (m.text && m.text === faces.A.text);
    const isB = (m.asset && m.asset === faces.B.asset) || (m.text && m.text === faces.B.text);
    const face = isA ? 'A' : isB ? 'B' : shown;
    if (turns.length && m.t - turns[turns.length - 1].t < 0.3) continue;
    turns.push({ t: round(m.t), face });
    shown = face;
  }
  // The other pictures fall as prints onto the table, on their words.
  const prints = [];
  for (const b of beats) {
    if (b === onHit || b.asset === faces.A.asset || b.asset === faces.B.asset) continue;
    if (b.t > tc - 0.5) { report(`hook_beat_late: ${b.asset} would land on the table after the coin; it is left out`); continue; }
    if (prints.length >= SLOTS.length) { report(`hook_crowded: ${b.asset} has no room on the table`); continue; }
    const name = personName(media[b.asset]);
    prints.push({ t: round(Math.max(b.t, 0.12)), asset: b.asset, slot: prints.length, name: name || null, role: name ? forOf(b.asset) : null });
  }
  // The spin: key angles (0 = face A to the camera, π = face B), always turning forward, slowest on each face.
  const keys = [{ t: flick, th: Math.acos(FLAT) }];
  for (const tn of turns) {
    const prev = keys[keys.length - 1];
    const want = tn.face === 'A' ? 0 : 1;
    let m = Math.ceil((prev.th + Math.PI * Math.max(1, Math.round((tn.t - prev.t) * RATE) - 0.4)) / Math.PI);
    if (((m % 2) + 2) % 2 !== want) m += 1;
    keys.push({ t: tn.t, th: round(m * Math.PI) });
  }
  const prev = keys[keys.length - 1];
  let m = Math.ceil((prev.th + Math.PI * Math.max(1, Math.round((tc - prev.t) * RATE) - 0.6)) / Math.PI);
  if (m % 2 === 0) m += 1;
  keys.push({ t: tc, th: round(m * Math.PI + Math.acos(FLAT)) });
  // A soft swoosh each time the coin passes edge-on (the whirr's beats), for the score.
  const passes = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    for (let k = Math.ceil((a.th - Math.PI / 2) / Math.PI); k * Math.PI + Math.PI / 2 < b.th; k++) {
      const target = k * Math.PI + Math.PI / 2;
      // invert the segment's ease numerically
      let lo = 0;
      let hi = 1;
      for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (a.th + (b.th - a.th) * spinEase(mid, i === 0, i === keys.length - 2) < target) lo = mid; else hi = mid; }
      const t = round(a.t + (b.t - a.t) * lo);
      if (t > flick + 0.05 && t < tc - 0.16) passes.push(t);
    }
  }
  const soundBeats = [...new Set([flick, ...turns.map((x) => x.t), ...prints.map((p) => p.t)])].sort((a, b) => a - b);
  // Every visual change draw shows (scenes/foley.js: each gets its own small sound): the first frame, the coin off the
  // thumb, each pass edge-on, each face swinging to the lamp, each print dropping into the light and landing, the coin
  // topping out and falling, the landing and the camera's drop, the enamel filling, the coin lying still.
  const visual = [
    { t: 0, what: 'the room comes up under the lamp' },
    { t: flick, what: 'the coin leaves the thumb; the camera rises with it' },
    ...passes.map((t) => ({ t, what: 'the coin turns edge-on, spinning' })),
    ...turns.map((x) => ({ t: x.t, what: `face ${x.face} swings square to the lamp` })),
    ...prints.flatMap((pr) => [{ t: pr.t, what: 'a print drops into the light' }, { t: round(pr.t + PRINT_FALL), what: 'the print lands flat on the wood' }]),
    { t: round(tc - FALL), what: 'the coin tops out and drops; the camera falls with it' },
    { t: tc, what: 'the hit: the coin strikes the table, the camera drops onto it' },
    { t: round(tc + ENAMEL), what: 'the struck words fill with orange enamel' },
    { t: round(tc + STILL), what: 'the coin lies still, face up' },
  ];
  return {
    id: ID, duration, tc, flick, faces, turns, prints, keys, passes,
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

/** The spin's ease within one stretch: the flick leaves fast; each face is approached slowly; the last stretch runs into the table. */
export function spinEase(u, first, last) {
  const x = clamp(u);
  if (first) return 1 - Math.pow(1 - x, 2.2);
  if (last) return 0.75 * x + 0.25 * (1 - Math.pow(1 - x, 2));
  const io = x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  return 0.35 * x + 0.65 * io;
}

/** The coin's angle at t (before the landing). Pure. */
export function spinAt(P, t) {
  const K = P.keys;
  if (t <= K[0].t) return K[0].th;
  for (let i = 0; i < K.length - 1; i++) {
    const a = K[i];
    const b = K[i + 1];
    if (t <= b.t) return a.th + (b.th - a.th) * spinEase((t - a.t) / Math.max(0.01, b.t - a.t), i === 0, i === K.length - 2);
  }
  return K[K.length - 1].th;
}

// ── Score ───────────────────────────────────────────────────────────────────────────────────────

const S = (n) => CINE(`sc-coin_toss-${n}`);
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
  // the room and the flick: a boom under it, the thumbnail's click, the coin ringing out as it leaves
  A(CINE('boom'), 0, 0.5); A(CINE('sub'), 0, 0.4); A(CINE('crack'), 0, 0.18);
  A(FOLEY.pen[0], p.flick - 0.02, 0.6); A(S('flick'), p.flick, 0.95); A(CINE('whoosh'), p.flick, 0.3);
  bedA(S('lamp'), 0, 0.55, tc + 1.0);
  A(FOLEY.room[0], 0, 0.28, { trim: duration });
  // the recorded room (one lamp's hum, wind outside) from the first frame to the breath; the real flick off the thumb
  bedA(REC('room'), 0, 0.45, gap, REC_LEN);
  A(REC('flick'), p.flick, 0.9);
  bedA(S('whirr'), p.flick + 0.05, 0.38, gap - p.flick - 0.05);
  A(CINE('drone'), 0.2, 0.15, { trim: gap - 0.2 }); A(CINE('bowed'), 0.5, 0.1, { trim: Math.max(0.3, gap - 0.5) });
  // the spin: a swoosh each time the coin goes edge-on
  p.passes.forEach((t, i) => A(S('pass'), t - 0.08, 0.32 + 0.02 * Math.min(i, 8)));
  // and a faint glint each time a face swings square between them
  p.passes.slice(1).forEach((t, i) => { if (!p.turns.some((x) => Math.abs(x.t - (t + p.passes[i]) / 2) < 0.12)) A(S('glint'), (t + p.passes[i]) / 2 - 0.04, 0.14); });
  // each face catching the lamp: its glint just before the word, a felt note and a pulse climbing on the word
  const steps = p.soundBeats;
  const n = steps.length;
  p.turns.forEach((tn) => { A(S('glint'), tn.t - 0.05, tn.face === 'B' ? 0.5 : 0.42); A(PL(tn.face === 'B' ? 'glass523' : 'glass392'), tn.t, 0.16); });
  steps.forEach((t, i) => {
    A(CINE(PULSES[Math.max(0, PULSES.length - n + i)] ?? 'pulse65'), t, 0.34 + 0.3 * (i / Math.max(1, n)));
    A(PL(PNO[Math.min(i, PNO.length - 1)]), t, 0.26);
    if (i > 0) A(CINE('air'), t - 0.12, 0.12 + 0.1 * (i / n));
  });
  // the prints: a flutter as each falls, the slap of paper on wood as it lands
  p.prints.forEach((pr, i) => { A(FOLEY.flutter[i % FOLEY.flutter.length], pr.t, 0.42); A(FOLEY.drop[i % FOLEY.drop.length], pr.t + PRINT_FALL, 0.5); A(FOLEY.slide[i % FOLEY.slide.length], pr.t + PRINT_FALL, 0.25); A(CINE('thud'), pr.t + PRINT_FALL, 0.22); });
  // round 3 foley on every visual change. The toss: the coin rising off the thumb, a spin whoosh each time it goes edge-on
  // (three in turn), a ring as each face swings into the lamp (two in turn), the falling whoosh as it tops out and drops.
  A(REC('rise'), p.flick + 0.03, 0.4);
  const spin = rotor(['spin-a', 'spin-b', 'spin-c']);
  p.passes.forEach((t, i) => A(REC(spin()), t - 0.03, 0.2 + 0.015 * Math.min(i, 8)));
  const ring = rotor(['ring-a', 'ring-b']);
  p.turns.forEach((tn) => A(REC(ring()), tn.t, tn.face === 'B' ? 0.34 : 0.28));
  // each print landing on the wood its own way (glossy slap, papery thwack, card tap)
  const print = rotor(['print-a', 'print-b', 'print-c']);
  p.prints.forEach((pr) => A(REC(print()), pr.t + PRINT_FALL, 0.36));
  A(REC('fall'), tc - FALL, 0.42);
  // the build: a riser and a reverse cymbal into the breath, ticks quickening as the coin tops out and drops
  const rd = RISERS.find((x) => x <= gap - 0.05);
  if (rd) A(CINE(`riser${Math.round(rd * 10)}`), gap - rd, 0.36);
  const cd = REVCYMS.find((x) => x <= gap - 0.05);
  if (cd) A(CINE(`revcym${Math.round(cd * 10)}`), gap - cd, 0.4);
  Array.from({ length: 6 }, (_, i) => round(tc - FALL - 0.3 + (0.42 * i) / 5)).forEach((t, i) => A(CINE('tick'), t, 0.14 + 0.04 * i));
  A(CINE('air'), tc - FALL, 0.3); A(FOLEY.whooshC[0], tc - 0.07, 0.42, { lead: true });
  // the landing: the coin into the wood, the boom, the chord, the camera dropping onto it
  A(S('land'), tc, 1); A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(CINE('crack'), tc, 0.35); A(CINE('braam'), tc, 0.34);
  A(CINE('ring'), tc, 0.28); A(PL('chsus'), tc, 0.42); A(PL('shimmer'), tc + 0.05, 0.32); A(S('drop'), tc + 0.02, 0.6); A(PL('tom65'), tc + 0.01, 0.4);
  // metal settling: the rattle, its edge ticking down faster and faster, then nothing
  A(S('settle'), tc + 0.05, 0.85);
  // round 3, the landing lined up: the clean clink on the strike, the camera dropping onto it, the coin rattling down flat
  // under the enamel's glow, the lamp creaking on its chain from the jolt, the last settle as it lies still
  A(REC('clink'), tc, 0.85); A(REC('drop'), tc + 0.01, 0.45); A(REC('rattle'), tc + 0.06, 0.6); A(PL('glass784'), tc + ENAMEL, 0.2);
  A(REC('creak'), tc + 0.18, 0.3); A(REC('still'), tc + STILL, 0.4);
  // the real landing: its strike is 0.2 s into the file, so it starts in the breath and hits on the landing frame; then the
  // room comes back around the coin lying still
  A(REC('land'), tc - 0.2, 1, { lead: true });
  bedA(REC('room'), tc + 0.1, 0.4, duration - tc - 0.1, REC_LEN);
  [0.1, 0.24, 0.36, 0.46, 0.55, 0.63, 0.7].forEach((d, i) => A(S('tick'), tc + d, 0.42 - 0.04 * i));
  A(PL('pno131'), tc + 1.35, 0.24); A(CINE('boom'), tc + 1.35, 0.18);
  return out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap && !c.src.includes('lamp') && !c.src.includes('room') ? Math.max(0.05, gap - c.t) : c.dur;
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
  in2: (x) => Math.pow(clamp(x), 2),
  inout: (x) => { const y = clamp(x); return y < 0.5 ? 4 * y * y * y : 1 - Math.pow(-2 * y + 2, 3) / 2; },
};
function rng(seed) { let s = Math.floor(Math.abs(seed)) % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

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

// ── The coin's faces: struck brass, cached once per face ────────────────────────────────────────────

const TS = 640; // a face's texture, square
const TR = TS / 2;

/** A canvas holding just the shape of a picture (alpha = where the mark is), for striking it into metal. */
function markMask(R, id, w, h) {
  const m = R.media[id] ?? {};
  const im = R.soft(id);
  const cv = R.canvas(`ct:mask:${id}:${Math.ceil(w)}x${Math.ceil(h)}`, Math.ceil(w), Math.ceil(h));
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, cv.width, cv.height);
  if (!im) return { cv, photo: false };
  const meta = m.width ? m : { ...m, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height };
  const cutout = (m.flags ?? []).includes('cutout');
  if (!isLogo(m) && !cutout) {
    // A photo of a person: a cameo, the photo fitted to their face (a small card read close) in an oval.
    const r = fitRecipe(meta, { w: w * 1.4, h: h * 1.4, role: 'card', light: 0.6, person: m.people?.[0] ?? null });
    c.save();
    c.beginPath();
    c.ellipse(w / 2, h / 2, w * 0.42, h * 0.5, 0, 0, 7);
    c.clip();
    drawFit(c, im, r, 0, 0, w, h, { ground: null });
    c.restore();
    return { cv, photo: true };
  }
  // A logo whole, a cut-out standing whole: the fit's own placement, with no ground (only the mark is struck).
  const r = fitRecipe(meta, { w: w * 1.4, h: h * 1.4, role: 'card', light: 0.6 });
  drawFit(c, im, r, 0, 0, w, h, { ground: null });
  const dw = r.dest.w * w;
  const dh = r.dest.h * h;
  // A logo on an opaque plate: keep only what differs from the plate's colour. Where pixels can't be read, the whole picture.
  try {
    const data = c.getImageData(0, 0, cv.width, cv.height);
    const px = data.data;
    const x0 = Math.floor(r.dest.x * w) + 2;
    const y0 = Math.floor(r.dest.y * h) + 2;
    const x1 = Math.min(cv.width - 1, Math.floor(r.dest.x * w + dw) - 3);
    const y1 = Math.min(cv.height - 1, Math.floor(r.dest.y * h + dh) - 3);
    const corner = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => (y * cv.width + x) * 4);
    const opaque = corner.every((i) => px[i + 3] > 200);
    const bg = [0, 1, 2].map((ch) => corner.reduce((s, i) => s + px[i + ch], 0) / 4);
    for (let i = 0; i < px.length; i += 4) {
      let a = px[i + 3] / 255;
      if (opaque) a *= clamp((Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2])) / 150);
      px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; px[i + 3] = Math.round(255 * a);
    }
    c.putImageData(data, 0, 0);
  } catch {
    /* tainted: the picture as it is */
  }
  return { cv, photo: cutout && !isLogo(m) };
}

/** `src` (an alpha shape) filled with `fill` on a working canvas. */
function tinted(R, key, src, fill) {
  const cv = R.canvas(`${key}:${src.width}x${src.height}`, src.width, src.height);
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, cv.width, cv.height);
  c.drawImage(src, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = fill;
  c.fillRect(0, 0, cv.width, cv.height);
  c.globalCompositeOperation = 'source-over';
  return cv;
}

/** Raised metal: a dark shadow below right, a lamp-lit edge above left, then the top face. */
function strike(c, R, shape, x, y, top, depth = 3) {
  const g = c.createLinearGradient(0, y, 0, y + shape.height);
  g.addColorStop(0, '#a17a40');
  g.addColorStop(1, '#5d4120');
  c.drawImage(tinted(R, 'ct:t1', shape, 'rgba(38,22,8,0.85)'), x + depth * 0.8, y + depth * 1.2);
  c.drawImage(tinted(R, 'ct:t2', shape, 'rgba(255,240,205,0.85)'), x - depth * 0.6, y - depth * 0.8);
  c.drawImage(tinted(R, 'ct:t3', shape, top ?? g), x, y);
}

function paintFace(c, R, face, enamel) {
  const r = TR;
  c.save();
  c.translate(TR, TR);
  c.beginPath();
  c.arc(0, 0, r, 0, 7);
  c.clip();
  // The metal: worn brass, lit from above left, brushed by the lathe.
  const base = c.createRadialGradient(-0.32 * r, -0.4 * r, 0.05 * r, 0, 0, 1.05 * r);
  base.addColorStop(0, '#f2d79c');
  base.addColorStop(0.5, '#c39552');
  base.addColorStop(1, '#6e4a20');
  c.fillStyle = base;
  c.fillRect(-r, -r, 2 * r, 2 * r);
  if (c.createConicGradient) {
    const cg = c.createConicGradient(0.4, 0, 0);
    for (let i = 0; i <= 12; i++) cg.addColorStop(i / 12, i % 2 ? 'rgba(255,238,200,0.22)' : 'rgba(70,45,15,0.2)');
    c.globalCompositeOperation = 'overlay';
    c.fillStyle = cg;
    c.fillRect(-r, -r, 2 * r, 2 * r);
    c.globalCompositeOperation = 'source-over';
  }
  for (let rr = 4; rr < r * 0.86; rr += 3) {
    c.strokeStyle = (rr / 3) % 2 ? 'rgba(255,240,210,0.05)' : 'rgba(40,25,8,0.05)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(0, 0, rr, 0, 7);
    c.stroke();
  }
  // The field sits a little below the rim.
  const field = c.createRadialGradient(0, 0, 0.62 * r, 0, 0, 0.86 * r);
  field.addColorStop(0, 'rgba(0,0,0,0)');
  field.addColorStop(1, 'rgba(30,18,6,0.35)');
  c.fillStyle = field;
  c.beginPath();
  c.arc(0, 0, 0.86 * r, 0, 7);
  c.fill();
  // The raised rim, its inner edge, and a ring of beads.
  c.beginPath();
  c.arc(0, 0, r, 0, 7);
  c.arc(0, 0, 0.9 * r, 0, 7, true);
  const rim = c.createLinearGradient(-r, -r, r, r);
  rim.addColorStop(0, '#fbe5b0');
  rim.addColorStop(0.45, '#c9994f');
  rim.addColorStop(1, '#5a3c16');
  c.fillStyle = rim;
  c.fill();
  c.strokeStyle = 'rgba(40,24,8,0.7)';
  c.lineWidth = 4;
  c.beginPath();
  c.arc(1.5, 2, 0.9 * r, 0, 7);
  c.stroke();
  c.strokeStyle = 'rgba(255,240,205,0.5)';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(-1, -1.5, 0.9 * r - 2, Math.PI * 0.95, Math.PI * 1.75);
  c.stroke();
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const bx = Math.cos(a) * 0.86 * r;
    const by = Math.sin(a) * 0.86 * r;
    c.fillStyle = 'rgba(45,28,10,0.7)';
    c.beginPath(); c.arc(bx + 1, by + 1.4, 3.6, 0, 7); c.fill();
    c.fillStyle = '#dcb877';
    c.beginPath(); c.arc(bx, by, 3.2, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,245,215,0.8)';
    c.beginPath(); c.arc(bx - 1, by - 1.2, 1.1, 0, 7); c.fill();
  }
  // The road: its picture struck in relief, its words beneath (or alone, large).
  const words = face.text ? String(face.text) : '';
  const hasPic = !!face.asset;
  if (hasPic) {
    const pw = words ? 1.34 * r : 1.3 * r;
    const ph = words ? 0.58 * r : 1.1 * r;
    const py = words ? -0.24 * r : 0;
    const { cv: mask, photo } = markMask(R, face.asset, pw, ph);
    strike(c, R, mask, -pw / 2, py - ph / 2, null, 3.2);
    if (photo) {
      // a face struck in metal: the photo's light and shade worked into the relief
      const im = R.soft(face.asset);
      if (im) {
        const tmp = R.canvas(`ct:relief:${mask.width}x${mask.height}`, mask.width, mask.height);
        const t2 = tmp.getContext('2d');
        t2.setTransform(1, 0, 0, 1, 0, 0);
        t2.globalCompositeOperation = 'source-over';
        t2.clearRect(0, 0, tmp.width, tmp.height);
        t2.filter = 'grayscale(1) contrast(1.35) brightness(1.1)';
        t2.drawImage(mask, 0, 0);
        t2.filter = 'none';
        c.globalCompositeOperation = 'overlay';
        c.globalAlpha = 0.9;
        c.drawImage(tmp, -pw / 2, py - ph / 2);
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    }
  }
  if (words) {
    const y = hasPic ? 0.36 * r : 0;
    const width = 2 * Math.sqrt(Math.max(0, Math.pow(0.8 * r, 2) - y * y)) * 0.9;
    const fit = fitLines(c, words, hasPic ? 96 : 150, width, hasPic ? 60 : 84);
    const tw = Math.ceil(2 * r);
    const th = Math.ceil(fit.size * 1.1 * fit.lines.length + 20);
    const cv = R.canvas(`ct:words:${tw}x${th}`, tw, th);
    const tc = cv.getContext('2d');
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.clearRect(0, 0, tw, th);
    tc.font = `700 ${fit.size}px ${PRAG}`;
    tc.textAlign = 'center';
    tc.textBaseline = 'middle';
    tc.letterSpacing = '2px';
    tc.fillStyle = '#000';
    fit.lines.forEach((l, i) => tc.fillText(l, tw / 2, th / 2 + (i - (fit.lines.length - 1) / 2) * fit.size * 1.08));
    let top = null;
    if (enamel) {
      top = c.createLinearGradient(0, y - th / 2, 0, y + th / 2);
      top.addColorStop(0, '#ff8a52');
      top.addColorStop(0.5, ORANGE);
      top.addColorStop(1, '#c23f0a');
    }
    strike(c, R, cv, -tw / 2, y - th / 2, top, 4);
  }
  // Wear: a few scratches and specks.
  const rr = rng(face.asset ? face.asset.length * 31 + words.length : words.length * 17 + 5);
  c.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    c.strokeStyle = i % 2 ? 'rgba(255,240,210,0.16)' : 'rgba(30,18,6,0.18)';
    const x = (rr() - 0.5) * 1.6 * r;
    const y2 = (rr() - 0.5) * 1.6 * r;
    const a = rr() * Math.PI;
    const l = 10 + rr() * 50;
    c.beginPath();
    c.moveTo(x, y2);
    c.lineTo(x + Math.cos(a) * l, y2 + Math.sin(a) * l);
    c.stroke();
  }
  c.restore();
}

/** A face's texture; `blank`: the bare struck brass (rim, beads, lathe marks) with no road on it, for the road taken while
 *  the coin flies: it is only read once it lands. */
function faceTexture(R, P, which, enamel, blank = false) {
  return R.cached(`ct:face:${which}:${enamel ? 1 : 0}:${blank ? 1 : 0}`, TS, TS, (c) => paintFace(c, R, blank ? { asset: null, text: null } : P.faces[which], enamel));
}

/** The reeded edge band between the face's ellipse and the back's (both of horizontal radius `r`, vertical `ry`, `dy` apart). */
function edge(c, r, ry, dy, lit) {
  c.save();
  c.beginPath();
  c.moveTo(-r, -dy / 2);
  c.ellipse(0, dy / 2, r, ry, 0, Math.PI, 0, true);
  c.lineTo(r, -dy / 2);
  c.ellipse(0, -dy / 2, r, ry, 0, 0, Math.PI, false);
  c.closePath();
  const g = c.createLinearGradient(-r, 0, r, 0);
  g.addColorStop(0, '#3d2a12');
  g.addColorStop(0.3, `rgb(${Math.round(150 + 80 * lit)},${Math.round(112 + 60 * lit)},${Math.round(58 + 30 * lit)})`);
  g.addColorStop(0.55, '#8b6430');
  g.addColorStop(1, '#2a1c0b');
  c.fillStyle = g;
  c.fill();
  c.clip();
  // the reeding: fine vertical ridges, crowding toward the sides
  c.lineWidth = 1.4;
  for (let i = 0; i <= 64; i++) {
    const x = -r * Math.cos((i / 64) * Math.PI);
    c.strokeStyle = i % 2 ? 'rgba(20,12,4,0.45)' : 'rgba(255,230,180,0.2)';
    c.beginPath();
    c.moveTo(x, -dy / 2 - ry);
    c.lineTo(x, dy / 2 + ry);
    c.stroke();
  }
  c.restore();
}

/** One exposure of the coin at angle th (0 = face A to camera), centred at the origin, radius r. `view`: the camera's tilt
 *  (0 = side on; 1 = straight down, for the drop). */
function coinOnce(c, R, P, th, r, enamel, wobble = 0, flatOn = false) {
  const cs = Math.cos(th);
  const ry = Math.max(0.012, Math.abs(cs)) * r;
  const dy = THICK * r * Math.sqrt(Math.max(0, 1 - cs * cs));
  const which = cs >= 0 ? 'A' : 'B';
  // the face's angle from square to the camera; the lamp (above, in front) catches it just before square
  const phi = Math.atan2(Math.sin(th), cs) - (which === 'B' ? Math.PI * Math.sign(Math.sin(th) || 1) : 0);
  const facing = which === 'A' ? wrapPi(th) : wrapPi(th - Math.PI);
  const glint = Math.exp(-Math.pow((facing + 0.32) / 0.2, 2)) * (which === 'B' && !enamel && !flatOn ? 0.15 : 1);
  // the road taken passes on the dark side while the coin flies: glimpsed, never read before it lands
  const lit = (0.55 + 0.45 * Math.abs(cs)) * (which === 'B' && !enamel && !flatOn ? 0.5 : 1);
  c.save();
  c.rotate(wobble);
  edge(c, r, ry, dy, glint);
  c.save();
  c.translate(0, -dy / 2);
  c.beginPath();
  c.ellipse(0, 0, r, ry, 0, 0, 7);
  c.clip();
  c.drawImage(faceTexture(R, P, which, enamel && which === 'B', which === 'B' && !flatOn), -r, -ry, 2 * r, 2 * ry);
  // shade and light: dimmer turned away, the lamp's glint sweeping across as the face swings square
  c.fillStyle = `rgba(20,10,2,${which === 'B' && !enamel && !flatOn ? 0.74 : (1 - lit) * 0.85})`;
  c.fillRect(-r, -ry, 2 * r, 2 * ry);
  if (glint > 0.02) {
    c.globalCompositeOperation = 'screen';
    const band = c.createLinearGradient(0, -ry, 0, ry);
    const at0 = clamp(0.5 - facing * 1.2, 0.05, 0.95);
    band.addColorStop(0, 'rgba(255,235,190,0)');
    band.addColorStop(clamp(at0 - 0.22, 0, 1), 'rgba(255,235,190,0)');
    band.addColorStop(at0, `rgba(255,240,205,${0.75 * glint})`);
    band.addColorStop(clamp(at0 + 0.22, 0, 1), 'rgba(255,235,190,0)');
    band.addColorStop(1, 'rgba(255,235,190,0)');
    c.fillStyle = band;
    c.fillRect(-r, -ry, 2 * r, 2 * ry);
  }
  c.restore();
  // the lamp-lit top of the rim
  c.strokeStyle = `rgba(255,236,196,${0.35 + 0.4 * glint})`;
  c.lineWidth = 2.5;
  c.beginPath();
  c.ellipse(0, -dy / 2, r - 1, Math.max(0.5, ry - 1), 0, Math.PI * 1.08, Math.PI * 1.92);
  c.stroke();
  c.restore();
  return { glint, phi };
}

/** The coin at world (x, y): exposures across the shutter for motion blur, then a star where the lamp catches it. */
function drawCoin(c, R, P, x, y, r, th, w, vy, enamel, wobble, landed = false) {
  const size = Math.ceil(r * 2 + 120);
  const cv = R.canvas('ct:coin', size, size);
  const k = cv.getContext('2d');
  k.setTransform(1, 0, 0, 1, 0, 0);
  k.globalCompositeOperation = 'source-over';
  k.globalAlpha = 1;
  k.clearRect(0, 0, size, size);
  const span = Math.abs(w) / 50; // the shutter's sweep in radians
  const n = clamp(Math.ceil(span / 0.06), 1, 8);
  let glint = 0;
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : i / (n - 1) - 0.5;
    k.setTransform(1, 0, 0, 1, size / 2, size / 2 + f * vy / 50);
    k.globalAlpha = 1 / (i + 1);
    const g = coinOnce(k, R, P, th + f * span * Math.sign(w || 1), r, enamel, wobble, landed);
    glint = Math.max(glint, g.glint);
  }
  k.globalAlpha = 1;
  c.drawImage(cv, x - size / 2, y - size / 2);
  if (glint > 0.05) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    const sx = x - r * 0.45;
    const sy = y - r * 0.25;
    const rg = c.createRadialGradient(sx, sy, 0, sx, sy, 90);
    rg.addColorStop(0, `rgba(255,245,220,${0.9 * glint})`);
    rg.addColorStop(1, 'rgba(255,200,140,0)');
    c.fillStyle = rg;
    c.fillRect(sx - 90, sy - 90, 180, 180);
    for (const [len, h, a] of [[260, 3, 0.8], [90, 2, 0.6]]) {
      const lg = c.createLinearGradient(sx - len, 0, sx + len, 0);
      lg.addColorStop(0, 'rgba(255,230,190,0)');
      lg.addColorStop(0.5, `rgba(255,245,225,${a * glint})`);
      lg.addColorStop(1, 'rgba(255,230,190,0)');
      c.fillStyle = lg;
      c.fillRect(sx - len, sy - h / 2, 2 * len, h);
      const vg = c.createLinearGradient(0, sy - len * 0.5, 0, sy + len * 0.5);
      vg.addColorStop(0, 'rgba(255,230,190,0)');
      vg.addColorStop(0.5, `rgba(255,245,225,${a * glint * 0.7})`);
      vg.addColorStop(1, 'rgba(255,230,190,0)');
      c.fillStyle = vg;
      c.fillRect(sx - h / 2, sy - len * 0.5, h, len);
    }
    c.restore();
  }
}

/** A print lying (or falling) at (x, y): a photo in a white border, `flat` 1 = face on to us, FLAT = lying on the table. */
function drawPrint(c, R, pr, x, y, rot, flat, light) {
  const m = R.media[pr.asset] ?? {};
  const im = R.soft(pr.asset);
  const pw = 250;
  const ph = 300;
  c.save();
  c.translate(x, y);
  c.scale(1, flat);
  c.rotate(rot);
  c.shadowColor = 'rgba(0,0,0,0.6)';
  c.shadowBlur = 18;
  c.shadowOffsetY = 8;
  c.fillStyle = '#efe7d8';
  c.fillRect(-pw / 2, -ph / 2, pw, ph);
  c.shadowColor = 'transparent';
  const bx = -pw / 2 + 14;
  const by = -ph / 2 + 14;
  const bw = pw - 28;
  const bh = pr.name ? ph - 84 : ph - 56;
  if (im) {
    const iw = im.naturalWidth || im.width;
    const ih = im.naturalHeight || im.height;
    // fitted on the print's flat face at the size it reads on the table (the camera is about 1.5x), then laid down
    const meta = m.width ? m : { ...m, width: iw, height: ih };
    const r = fitRecipe(meta, { w: bw * 1.5, h: bh * 1.5, role: 'print', light: 0.35 + 0.4 * light, person: m.people?.[0] ?? null });
    drawFit(c, im, r, bx, by, bw, bh, { extra: 'grayscale(.35) contrast(1.12) sepia(.15)', ground: r.mode === 'cutout' ? '#3a3128' : undefined });
  }
  if (pr.name) {
    c.fillStyle = '#2a2018';
    c.font = `700 ${fitSize(c, pr.name, 30, bw - 8)}px ${PRAG}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(pr.name, 0, ph / 2 - 36);
  }
  // the lamp's falloff across the print
  c.fillStyle = `rgba(10,6,2,${clamp(1 - light, 0, 0.8)})`;
  c.fillRect(-pw / 2, -ph / 2, pw, ph);
  c.restore();
}

/** Vignette, the flash on the hit, an anamorphic streak, moving grain. */
function finish(c, R, t, tc, hitY) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.filter = 'none';
  const v = c.createRadialGradient(W / 2, H * 0.5, H * 0.22, W / 2, H * 0.5, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.72)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  const d = t - tc;
  // a warm kick on the landing, never a white frame
  let fl = d >= 0 ? 0.14 * Math.exp(-d * 14) : 0;
  if (t < 0.18) fl = Math.max(fl, 0.18 * Math.exp(-t * 14));
  if (fl > 0.01) { c.fillStyle = `rgba(255,236,214,${fl})`; c.fillRect(0, 0, W, H); }
  const a = d >= 0 ? Math.exp(-d * 3.4) : 0;
  if (a > 0.01) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const [h, al, col] of [[200, 0.14, '255,140,60'], [50, 0.36, '255,190,140'], [8, 0.8, '255,245,235']]) {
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
    c.globalAlpha = 0.4;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

/** Where the coin is (world) and how big, at t before the landing: a real toss, one arc from the thumb (START) through the
 *  lamp's light (APEX) onto the table (LAND), speed-ramped: quick off the thumb, slow motion at the top, quick into the wood.
 *  It never hangs still. Pure. */
export function coinPath(P, t) {
  const { tc, flick } = P;
  const tau = clamp((t - flick) / Math.max(0.4, tc - flick));
  const u = clamp(tau + (0.55 * Math.sin(2 * Math.PI * tau)) / (2 * Math.PI));
  const lift = ((START[1] + LAND[1]) / 2 - APEX) * 4 * u * (1 - u);
  const y = lerp(START[1], LAND[1], u) - lift;
  const x = lerp(START[0], LAND[0], u) + 10 * Math.sin(Math.PI * u) * Math.sin(t * 1.4);
  return { x, y, r: RAD * lerp(1.06, 1, clamp((y - 770) / (LAND[1] - 770))) };
}

export function draw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.filter = 'none';
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  // Where the coin is, and its angle.
  let pos;
  let th;
  let w;
  let vy = 0;
  let wobble = 0;
  let ratioLift = 0;
  if (d < 0) {
    pos = coinPath(P, t);
    th = spinAt(P, t);
    w = (spinAt(P, t + 0.01) - spinAt(P, t - 0.01)) / 0.02;
    vy = (coinPath(P, t + 0.01).y - coinPath(P, t - 0.01).y) / 0.02;
  } else {
    // Landed: it rattles flat (the face's tilt wobbling ever faster, ever smaller), then lies still.
    pos = { x: LAND[0], y: LAND[1], r: RAD };
    const last = P.keys[P.keys.length - 1].th;
    const amp = 0.42 * Math.exp(-d / 0.2) * (d < STILL ? 1 : 0);
    const phase = 2 * Math.PI * (6 * d + 14 * d * d);
    th = last + amp * Math.sin(phase);
    wobble = 0.12 * Math.exp(-d / 0.22) * Math.cos(phase);
    w = 0;
    // the camera dropping overhead: the face rounds out as we come down onto it
    ratioLift = E.out5((d - 0.05) / 0.6);
  }
  // The camera: low on the flick, up with the coin into the light, pushing in as it turns; down with it as it falls; on the
  // hit it drops onto the coin until its face fills the middle of the frame.
  const flickU = E.inout(clamp(t / 0.5));
  const pushU = Math.pow(clamp((t - 0.4) / Math.max(0.3, tc - FALL - 0.4)), 1.6);
  const fallU = E.in2(clamp((t - (tc - FALL)) / FALL));
  const lastTurn = [...P.turns].reverse().find((x) => t >= x.t);
  const kick = lastTurn ? Math.exp(-(t - lastTurn.t) / 0.09) : 0;
  let Z = lerp(1.42, 1.34, flickU) + 0.2 * pushU + 0.015 * kick;
  let cx = lerp(620, 575, flickU);
  let cy = lerp(1270, 900, flickU);
  cy = lerp(cy, 1080, fallU);
  // the camera rides the toss a little: up with the coin into the light, down with it
  if (d < 0) cy += 0.22 * (pos.y - 980) * clamp((t - P.flick) / 0.3);
  let sx = 0;
  let sy = 3 * kick;
  if (d >= 0) {
    const u = E.out5(d / 0.55);
    Z = lerp(Z, 2.85, u) * (1 + 0.06 * Math.exp(-d * 7));
    cx = lerp(cx, LAND[0], u);
    cy = lerp(cy, LAND[1] - 4, u);
    if (d < 0.5) { const a = 22 * Math.exp(-d * 8); const r = rng(Math.floor(t * 60) + 7); sx = (r() - 0.5) * 2 * a; sy = (r() - 0.5) * 2 * a; }
  }
  c.setTransform(Z, 0, 0, Z, W / 2 - cx * Z + sx, H / 2 - cy * Z + sy);
  // The room and the table, the table going soft as the camera comes down close.
  const blur = d >= 0 ? 4 * E.out(d / 0.5) : 0;
  c.filter = blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : 'none';
  c.drawImage(R.plate('coin_toss-key'), 0, 0, W, H);
  c.filter = 'none';
  // The lamp: its bulb flickering a little; on the hit it sways (the table's jolt).
  const flick = 0.92 + 0.08 * Math.sin(t * 37) * Math.sin(t * 13);
  c.save();
  c.globalCompositeOperation = 'lighter';
  const lg = c.createRadialGradient(LAMP[0], LAMP[1], 0, LAMP[0], LAMP[1], 240);
  lg.addColorStop(0, `rgba(255,226,170,${0.32 * flick})`);
  lg.addColorStop(1, 'rgba(255,200,120,0)');
  c.fillStyle = lg;
  c.fillRect(LAMP[0] - 240, LAMP[1] - 240, 480, 480);
  // the cone of light, dust turning in it
  c.beginPath();
  c.moveTo(LAMP[0] - 200, LAMP[1]);
  c.lineTo(LAMP[0] + 200, LAMP[1]);
  c.lineTo(POOL[0] + 430, POOL[1]);
  c.lineTo(POOL[0] - 470, POOL[1]);
  c.closePath();
  c.clip();
  const cone = c.createLinearGradient(0, LAMP[1], 0, POOL[1]);
  cone.addColorStop(0, `rgba(255,220,160,${0.1 * flick})`);
  cone.addColorStop(1, 'rgba(255,210,150,0.02)');
  c.fillStyle = cone;
  c.fillRect(0, LAMP[1], W, POOL[1] - LAMP[1]);
  const r0 = rng(19);
  for (let i = 0; i < 110; i++) {
    const x = 120 + ((r0() * 840 + t * 6 * (0.5 + r0())) % 840);
    const y = LAMP[1] + ((((r0() * 640 - t * 14 * (0.5 + r0())) % 640) + 640) % 640);
    c.fillStyle = `rgba(255,228,190,${0.5 * (0.4 + 0.6 * Math.abs(Math.sin(t * (0.8 + r0()) + i)))})`;
    c.beginPath();
    c.arc(x, y, 2.2 * (0.4 + r0()), 0, 7);
    c.fill();
  }
  c.restore();
  // The prints: each falls through the light on its word and settles flat on the table.
  P.prints.forEach((pr) => {
    if (t < pr.t) return;
    const [px, py, rot] = SLOTS[pr.slot];
    const u = clamp((t - pr.t) / PRINT_FALL);
    const fall = E.in2(u);
    const y = lerp(py - 620, py, fall);
    const flat = lerp(1, FLAT, E.inout(u));
    const light = 1 - 0.55 * clamp(Math.hypot(px - POOL[0], (py - POOL[1]) * 1.6) / 700);
    const bounce = u >= 1 ? 6 * Math.exp(-(t - pr.t - PRINT_FALL) / 0.06) : 0;
    drawPrint(c, R, pr, px, y - bounce, rot + (1 - u) * 0.5 * Math.sign(rot || 1), flat, light);
  });
  // The coin's shadow on the table: soft and wide while it's high, tight under it as it lands.
  const hgt = Math.abs(LAND[1] - pos.y);
  c.save();
  c.filter = `blur(${(4 + hgt * 0.05).toFixed(1)}px)`;
  c.fillStyle = `rgba(0,0,0,${0.62 * Math.exp(-hgt / 420) * clamp((t - 0.25) / 0.3)})`;
  c.beginPath();
  c.ellipse(LAND[0] + hgt * 0.06, LAND[1] + 14, RAD * (1 + hgt * 0.0012), RAD * FLAT * (1 + hgt * 0.0012), 0, 0, 7);
  c.fill();
  c.restore();
  // The coin. After the landing, as the camera comes overhead, its flat face rounds out.
  let thDraw = th;
  if (ratioLift > 0) {
    const cs = Math.cos(th);
    const target = Math.acos(clamp(lerp(Math.abs(cs), 0.94, ratioLift), 0, 1));
    thDraw = Math.PI * Math.round(th / Math.PI) + (cs < 0 ? target : -target) * Math.sign(th - Math.PI * Math.round(th / Math.PI) || 1);
  }
  const enamel = d >= ENAMEL;
  const scaleIn = d >= 0 ? 1 + 0.08 * Math.exp(-d / 0.08) : 1;
  drawCoin(c, R, P, pos.x, pos.y, pos.r * scaleIn, thDraw, w, vy, enamel, wobble, d >= 0);
  // The enamel fills as the coin settles: a bloom of orange light off the struck words.
  if (d >= ENAMEL) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    const e = Math.exp(-(d - ENAMEL) / 0.35);
    const rg = c.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, RAD * 1.3);
    rg.addColorStop(0, `rgba(255,120,40,${0.28 * e})`);
    rg.addColorStop(1, 'rgba(255,94,26,0)');
    c.fillStyle = rg;
    c.fillRect(pos.x - RAD * 1.3, pos.y - RAD * 1.3, RAD * 2.6, RAD * 2.6);
    c.restore();
  }
  const hitY = H / 2 + (LAND[1] - cy) * Z;
  finish(c, R, t, tc, d >= 0 ? hitY : H / 2);
}
