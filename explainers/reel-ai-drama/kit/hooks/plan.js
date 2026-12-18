// The hooks' timing, crops and scores, from slots alone: a HookChoice, the frame's spoken words, its pictures and its length.
// Pure, no DOM. The templates (templates.js) draw from `planHook`'s result; render/compile.ts writes `hookScore`'s cues to
// <id>.events.json, so what is seen and what is heard resolve from the same times. Every cue comes from spoken words; a word
// that can't be found spreads evenly and is reported. Nothing here is tuned to a reel.

import { PLANS_PLATES, SCORES_PLATES } from './plan-plates.js';
import { PLANS_SIX, SCORES_SIX } from './plan-six.js';
import { HERO_BOOST_BY_SCENE, HERO_BOOST_DB, isHero, SCENE_TRIM_DB, OPENING_SCENES, PLANS_SCENES, SCENE_SFX_NAMES, SCORES_SCENES } from './scenes/index.js';

export const W = 1080;
export const H = 1920;
/** Where captions run (presets/reel-ai-drama/caption-skin.html, two lines at 74px): a hook keeps what must be read out of it. */
export const CAPTION_BAND = { top: 292, bottom: 480 };
/** Where the eye rests in a full-frame picture: a face sits here, under the captions. */
export const FACE_PLACE = [0.5, 0.45];

/** Plate geometry, measured from the plates in plates/ (fractions of 1080×1920). */
export const SCREENS = [
  [0.3072, 0.0588, 0.1809, 0.0789],
  [0.0452, 0.0670, 0.1569, 0.0707],
  [0.6051, 0.0871, 0.1090, 0.0484],
  [0.8245, 0.0938, 0.1051, 0.0476],
  [0.4561, 0.1667, 0.1556, 0.0692],
  [0.7367, 0.1674, 0.1702, 0.0766],
  [0.2327, 0.1719, 0.1383, 0.0632],
  [0.0479, 0.1763, 0.1144, 0.0521],
  [0.0452, 0.2619, 0.1330, 0.0595],
  [0.3324, 0.2723, 0.2633, 0.1138],
  [0.7553, 0.2775, 0.1569, 0.0707],
  [0.1636, 0.3452, 0.0971, 0.0432],
  [0.7500, 0.3839, 0.1676, 0.0744],
  [0.0386, 0.4100, 0.1689, 0.0759],
  [0.4747, 0.4211, 0.1569, 0.0707],
  [0.3045, 0.4315, 0.1077, 0.0491],
  [0.8524, 0.4911, 0.1117, 0.0513],
  [0.6210, 0.5149, 0.1449, 0.0662],
  [0.3112, 0.5164, 0.1809, 0.0811],
  [0.0359, 0.5186, 0.1529, 0.0699],
  [0.6729, 0.6057, 0.2074, 0.0908],
  [0.1915, 0.6243, 0.1569, 0.0707],
  [0.4707, 0.6302, 0.1303, 0.0595],
  [0.0386, 0.6414, 0.1051, 0.0476],
  [0.0412, 0.7292, 0.2008, 0.0878],
  [0.7566, 0.7366, 0.1676, 0.0759],
  [0.3564, 0.7381, 0.1569, 0.0714],
  [0.5931, 0.7567, 0.1197, 0.0536],
  [0.2447, 0.8430, 0.1489, 0.0677],
  [0.5346, 0.8445, 0.1503, 0.0677],
  [0.8019, 0.8482, 0.1237, 0.0565],
  [0.0372, 0.8527, 0.1130, 0.0521],
];
export const PLATES = {
  projector: { key: 'projector-key', screen: [0.04920, 0.08631, 0.90160, 0.40997] },
  frontpage: { key: 'frontpage-key', headline: [0.03590, 0.02530, 0.92952, 0.13690], photo: [0.03723, 0.16964, 0.92686, 0.33854] },
  darkroom: { key: 'darkroom-key', tray: [0.14761, 0.23214, 0.70612, 0.51190] },
  screens: { key: 'screens-key' },
};
export const BURN_FRAMES = 44;

export const SFX = (name) => `assets/kit/hooks/sfx/${name}.mp3`;
/** Sound lengths in the bank, seconds (a test holds these to the files): beds repeat to cover a long line. */
export const SFX_SECONDS = { crtroom: 5.01, vcr: 5.0, darkroom: 4.82, fan: 6.0, press: 5.01 };
/** Synthesized clicks, each about a fifth higher than the last: one per hook beat, rising toward the charged words. */
export const TICKS = ['tick1', 'tick2', 'tick3', 'tick4', 'tick5', 'tick6', 'tick7', 'tick8'];
/** Every hook opens on this (Lucas, 2026-12-17: never a quiet open): a hard hit on 0.00, whatever the hook's own score. */
export const OPENING_HIT = { name: 'hit', level_db: -1.5 };
/**
 * Hooks whose opening is their own sound, not the low hit (Lucas: no low hit on Burn; its fire opens loud). The cinematic five
 * (2026-12-17) open on the kit's boom, laid with a braam, a crack, a ring and a sub (cinematic() below).
 */
export const OPENING_FOR = {
  burn: { name: 'fire', level_db: -1, dur: 0.6 },
  ...Object.fromEntries(['slot', 'decrypt', 'storm', 'versus', 'tower'].map((id) => [id, { name: 'cine/boom', level_db: -1.4 }])),
  // The six (plan-six.js) open on their own boom too; Fork's is split left and right.
  ...Object.fromEntries(['redacted', 'deadline', 'vote', 'then_now', 'table'].map((id) => [id, { name: 'cine/boom', level_db: -1.4 }])),
  fork: { name: 'cine/six-boom-l70', level_db: -4.4 },
  // The plates pair (plan-plates.js) open on their own boom, so the bank's hit never doubles it.
  slide_carousel: { name: 'cine/boom', level_db: -1.4 },
  wall_of_screens: { name: 'cine/boom', level_db: -1.4 },
  // The scenes (scenes/) name their own opening.
  ...OPENING_SCENES,
};
/** Every shipped sound in the bank. */
export const SFX_NAMES = ['shutter', 'whoosh', 'hit', 'flash', 'crtroom', 'crtoff', 'staticburst', 'track', 'servo', 'locktone', 'rewind', 'vcr', 'slip', 'darkroom', 'timer', 'fan', 'kachunk', 'press', 'paperspin', 'papersnap', 'fire', 'crinkle1', 'crinkle2', 'crinkle3', 'crinkle4', 'crinkle5', ...TICKS];

/**
 * The cinematic kit (lib/reel-ai-drama/hooks/cine-sounds.mjs): our own synthesis, tuned to C, at its native level, so a cue's
 * level is the approved lab mix's gain. Not onset-trimmed: a riser ends on its mark.
 */
export const CINE_NAMES = ['boom', 'crack', 'braam', 'ring', 'chord', 'sub', 'tick', 'air', 'whoosh', 'drone', 'bowed', 'whir', 'thud', 'pulse65', 'pulse73', 'pulse82', 'pulse98', 'pulse110', 'pulse131', 'pulse147', 'pulse165', 'pulse196', 'pulse220', 'riser10', 'riser15', 'riser20', 'riser25', 'riser30', 'revcym5', 'revcym10', 'revcym16',
  // The plates pair's own instruments (lib/reel-ai-drama/hooks/cine-sounds-plates.mjs, PLATES_SFX_NAMES).
  'pl-advance', 'pl-fan', 'pl-lampon', 'pl-focus', 'pl-poweron', 'pl-hum', 'pl-relay', 'pl-static', 'pl-powerdown', 'pl-crackle', 'pl-shimmer', 'pl-tapestop', 'pl-rumble', 'pl-tom65', 'pl-clunk', 'pl-trem131', 'pl-chsus', 'pl-chmajor', 'pl-chminor', 'pl-pno131', 'pl-pno156', 'pl-pno196', 'pl-pno233', 'pl-pno262', 'pl-pno311', 'pl-pno392', 'pl-pno523', 'pl-glass262', 'pl-glass330', 'pl-glass392', 'pl-glass523', 'pl-glass659', 'pl-glass784', 'pl-glass1047', 'pl-pulse78', 'pl-pulse117', 'pl-pulse156', 'pl-pulse262',
  // The scenes' own instruments (scenes/*.js `sfx`, written by lib/reel-ai-drama/hooks/scenes/*.sounds.mjs).
  ...SCENE_SFX_NAMES];
export const CINE =(name) => `assets/kit/hooks/sfx/cine/${name}.mp3`;
/** Real foley from the shared library (assets/sfx-library → explainers/design/sfx), every file voice-screened; never copied. */
const LIB = (file) => `assets/sfx-library/${file}.mp3`;
const fs1 = (dir, ids) => ids.map((id) => LIB(`freesound/${dir}/${id}`));
export const FOLEY = {
  type: fs1('typewriter', ['240839-1', '240839-2', '240839-3', '240839-4']),
  shutter: fs1('camera-shutter', ['157812-1', '157812-2', '207865-1']),
  pen: fs1('pen-click', ['147758-1', '147758-2', '147758-3']),
  slide: fs1('paper-slide', ['154403-1', '154403-2', '352914-1', '388392-1']),
  card: fs1('cardboard', ['135014-1', '256770-1', '256770-2', '271318-1']),
  drop: fs1('paper-drop', ['241361-1', '241361-2', '241361-3']),
  flutter: fs1('paper-flutter', ['320149-1', '320149-2']),
  room: [LIB('freesound/ambience/room-tone-641306')],
  whooshC: [LIB('pixabay/whoosh-cinematic')],
};
/** The build's steps: C major pentatonic, low register, climbing to one step under home. */
const PULSE_STEPS = [65, 73, 82, 98, 110, 131, 147, 165, 196, 220];
const RISERS = [1, 1.5, 2, 2.5, 3];
const REVCYMS = [0.5, 1, 1.6];

export const round = (n) => Math.round(n * 1000) / 1000;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Beats on their words: found words in order; anything else spreads evenly between its neighbours. Pure. */
export function beatTimes(beats, { words = [], duration, cueAt, report = () => {}, minGap = 0.28 }) {
  const end = voiceEnd(words, duration);
  const raw = beats.map((b) => {
    const on = String(b.on ?? '').trim();
    if (!on) return null;
    const at = cueAt(words, on);
    if (at == null) report(`hook_word_missing: "${on}" is not in the voice; ${b.asset} spreads evenly`);
    return at;
  });
  let last = -Infinity;
  const kept = raw.map((t, i) => {
    if (t == null) return null;
    if (t < last + minGap) {
      report(`hook_beat_close: ${beats[i].asset} on "${beats[i].on}" is too near the one before; it spreads evenly`);
      return null;
    }
    last = t;
    return t;
  });
  const out = [...kept];
  let i = 0;
  while (i < out.length) {
    if (out[i] != null) { i++; continue; }
    let j = i;
    while (j < out.length && out[j] == null) j++;
    const from = i > 0 ? out[i - 1] : null;
    const to = j < out.length ? out[j] : end * 0.9;
    const start = from ?? 0;
    const steps = j - i + (from == null ? 0 : 1);
    for (let k = i; k < j; k++) out[k] = round(start + ((to - start) * (k - i + (from == null ? 0 : 1))) / Math.max(1, steps));
    i = j;
  }
  return out.map((t) => round(t));
}

export function voiceEnd(words, duration) {
  const last = words?.length ? words[words.length - 1] : null;
  return Math.min(duration, last?.end ?? last?.start ?? duration);
}

/** When the charged words start, or `fallback`. */
export function chargedAt(choice, { words, cueAt, report }, fallback) {
  const on = String(choice.charged ?? '').trim();
  const t = on ? cueAt(words, on) : null;
  if (on && t == null) report(`hook_word_missing: the charged words "${on}" are not in the voice`);
  return round(t ?? fallback);
}

/** The times of word starts in [from, to], at least `gap` apart: where a long hold's small moves land. */
export function wordsBetween(words, from, to, gap) {
  const out = [];
  let last = from;
  for (const w of words ?? []) {
    const t = w.start ?? 0;
    if (t >= last + gap && t <= to) { out.push(round(t)); last = t; }
  }
  return out;
}

// ── Crops ───────────────────────────────────────────────────────────────────────────────────────

/** The main subject of a picture, as a box of 0–1 fractions, or null. Pure. */
export function subjectOf(m) {
  return m?.face ?? m?.regions?.faces?.[0] ?? m?.regions?.focus ?? null;
}

/**
 * The part of a picture that fills a box: at `zoom`, with point `at` (0–1) landing on `place` (0–1 of the box) as near as the
 * picture's edges let it. Fractions of the picture: { x, y, w, h }. Pure.
 */
export function coverCrop(m, boxW, boxH, { zoom = 1, at = null, place = FACE_PLACE } = {}) {
  const iw = m.width || 1;
  const ih = m.height || 1;
  const aspect = boxW / boxH;
  const fit = Math.min(iw, ih * aspect) / Math.max(zoom, 1);
  const sw = fit;
  const sh = fit / aspect;
  const s = subjectOf(m);
  const focus = at ?? (s ? [s.x + s.w / 2, s.y + s.h / 2] : [0.5, 0.5]);
  const x = clamp(focus[0] * iw - place[0] * sw, 0, iw - sw);
  const y = clamp(focus[1] * ih - place[1] * sh, 0, ih - sh);
  return { x: x / iw, y: y / ih, w: sw / iw, h: sh / ih };
}

/** How a picture holds the full frame: 'cover', or 'print' (a framed print over a backdrop), or 'logo' (drawn whole on a ground). Pure. */
export function fullFrameLook(m) {
  if (!m) return 'print';
  if (m.kind === 'logo' || m.kind === 'headline') return 'logo';
  const crop = coverCrop(m, W, H);
  // The picture is too small to hold the frame, or its subject would not fit in the crop.
  const sharp = m.regions?.sharp_width_px ?? m.width;
  const wanted = 1080 / crop.w;
  if (sharp < wanted * 0.38) return 'print';
  if (m.face && (m.face.w * 1.05 > crop.w || m.face.h / crop.h > 0.55)) return 'print';
  return 'cover';
}

/** A logo's ground: light under a dark mark, dark under anything else. Pure. */
export function logoGround(m) {
  const b = m?.regions?.brightness;
  return Number.isFinite(b) && b < 0.3 ? '#efece4' : '#0b0b0b';
}

// ── Wall of Screens ─────────────────────────────────────────────────────────────────────────────

/**
 * About five ways to show one image on a TV, read from its faces and subject: the whole picture, close on the face, closer
 * still, what stands beside it, and another part of the scene. Each reads as a different shot. Pure.
 */
export function screenTreatments(m) {
  if (m.kind === 'logo') {
    return [
      { at: [0.5, 0.5], zoom: 1 },
      { at: [0.5, 0.5], zoom: 1.5 },
      { at: [0.3, 0.3], zoom: 2.2 },
      { at: [0.7, 0.6], zoom: 2.2 },
      { at: [0.5, 0.5], zoom: 2.8 },
    ];
  }
  const s = subjectOf(m);
  if (!s) {
    return [
      { at: [0.5, 0.5], zoom: 1 },
      { at: [0.28, 0.38], zoom: 2.4 },
      { at: [0.72, 0.6], zoom: 2.4 },
      { at: [0.55, 0.3], zoom: 1.8 },
      { at: [0.4, 0.72], zoom: 3 },
    ];
  }
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const tight = clamp(0.6 / Math.max(s.w, s.h, 0.05), 1.2, 4.5);
  const faces = m.regions?.faces ?? [];
  const other = faces.length > 1 ? [faces[1].x + faces[1].w / 2, faces[1].y + faces[1].h / 2] : [clamp(cx + (cx < 0.5 ? 0.3 : -0.3)), clamp(cy + 0.3)];
  return [
    { at: [0.5, 0.5], zoom: 1 },
    { at: [cx, cy], zoom: tight },
    { at: [cx, cy - s.h * 0.1], zoom: tight * 1.7 },
    { at: other, zoom: Math.max(1.6, tight * 0.7) },
    { at: [clamp(cx + (cx < 0.5 ? 0.22 : -0.22)), clamp(cy + 0.42)], zoom: 2.1 },
  ];
}

/** Which image and treatment each TV shows, so neighbours differ and the images spread evenly. The largest shows the first image. Pure. */
export function wallCells(screens, assets) {
  let big = 0;
  screens.forEach((q, i) => { if (q[2] * q[3] > screens[big][2] * screens[big][3]) big = i; });
  const order = screens.map((_, i) => i).filter((i) => i !== big).sort((a, b) => (screens[a][1] - screens[b][1]) * 3 + (screens[a][0] - screens[b][0]));
  const cells = screens.map(() => null);
  cells[big] = { asset: assets[0], way: 0, big: true };
  const used = assets.map(() => 0);
  order.forEach((i, n) => {
    const a = n % assets.length;
    cells[i] = { asset: assets[a], way: used[a] % 5, big: false };
    used[a]++;
  });
  return { cells, big };
}

const rnd = (s) => { const v = Math.sin(s * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

// ── Plans ───────────────────────────────────────────────────────────────────────────────────────

function flashbulb(choice, env) {
  const { duration, words } = env;
  const times = beatTimes(choice.beats, env);
  const charged = chargedAt(choice, env, times[times.length - 1]);
  // The last picture freezes on the charged words; a line that says them early still fires every picture first.
  const lastBefore = times[times.length - 2] ?? 0;
  const freezeAt = round(Math.min(Math.max(charged, lastBefore + 0.25), Math.max(lastBefore + 0.25, duration - 0.8)));
  const shots = choice.beats.map((b, i) => ({ asset: b.asset, t: i === times.length - 1 ? freezeAt : times[i] }));
  shots[0].t = 0;
  const end = voiceEnd(words, duration);
  // Past the freeze the press keeps shooting: a long hold stays alive, each flash with its shutter.
  const later = wordsBetween(words, freezeAt + 0.9, end - 0.2, 1.05);
  return { id: 'flashbulb', duration, shots, freeze: shots.length - 1, freezeAt, later };
}

function wall(choice, env) {
  const { duration } = env;
  const times = beatTimes(choice.beats, env);
  const assets = choice.beats.map((b) => b.asset);
  const charged = chargedAt(choice, env, times[times.length - 1]);
  // Inside the screen before the charged words land; whatever appears inside can be read before the frame ends.
  const hold = 1.2;
  const tIn = round(clamp(charged - 0.35, Math.min(1.3, duration * 0.3), Math.max(Math.min(1.3, duration * 0.3), duration - hold - 0.35)));
  const tEnter = round(Math.max(0.3, tIn - 0.55));
  const first = round(Math.min(Math.max(charged, tIn + 0.3), duration - hold));
  const later = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] })).filter((b, i) => i > 0 && b.t > first + 0.05);
  const inside = [{ asset: pickInside(choice, times, charged), t: first }];
  for (const b of later) {
    const prev = inside[inside.length - 1];
    // An inset joins the picture already on screen, so that one stays readable; a new main picture replaces it and has to wait.
    const wait = inside.length % 2 === 1 ? 0.6 : hold;
    if (b.asset !== prev.asset && b.t >= prev.t + wait && b.t <= duration - hold) inside.push({ asset: b.asset, t: b.t });
  }
  const { cells, big } = wallCells(SCREENS, assets);
  const others = SCREENS.map((_, i) => i).filter((i) => i !== big).sort((a, b) => rnd(a + 3) - rnd(b + 3));
  const kills = {};
  const from = tEnter * 0.28;
  others.forEach((i, n) => { kills[i] = round(from + (tEnter - from) * Math.pow(n / others.length, 0.85)); });
  return { id: 'wall_of_screens', duration, assets, cells, big, kills, tEnter, tIn, inside, entered: assets[0], charged };
}

/** What appears inside the screen first: the beat on or nearest after the charged words, never the picture we entered. */
function pickInside(choice, times, charged) {
  const later = choice.beats.findIndex((b, i) => i > 0 && times[i] >= charged - 0.05);
  const at = later >= 0 ? later : choice.beats.length - 1;
  return choice.beats[Math.max(at, Math.min(1, choice.beats.length - 1))].asset;
}

function lockOn(choice, env) {
  const { duration, media, words } = env;
  const times = beatTimes(choice.beats, env);
  const charged = chargedAt(choice, env, times[times.length - 1]);
  const targets = [];
  let start = 0;
  choice.beats.forEach((b, i) => {
    const m = media[b.asset] ?? {};
    const logo = m.kind === 'logo';
    const lock = round(Math.max(times[i], start + 0.75));
    if (lock > duration - 0.5 && i > 0) return;
    const s = subjectOf(m) ?? { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
    // Close enough to read a face, never so close the brackets leave the frame.
    const aspect = (m.width || 1) / (m.height || 1);
    const fh = logo ? 0.7 : clamp(Math.max(s.h / 0.42, (s.w / 0.62) * aspect * (16 / 9)), 0.12, 1);
    const n = logo ? 2 : clamp(Math.floor((lock - start) / 0.38) + 1, 2, 4);
    const steps = [];
    for (let k = 0; k < n; k++) {
      const f = k / (n - 1);
      steps.push({ t: round(lock - (lock - start) * (1 - f)), h: Math.pow(fh, f) });
    }
    targets.push({ asset: b.asset, logo, start, lock, steps, box: { x: s.x, y: s.y, w: s.w, h: s.h } });
    start = round(lock + Math.max(0.55, Math.min(1, (times[i + 1] ?? lock + 1) - lock - 0.8)));
  });
  // A figure on the charged words is the line's point: it stamps over the picture, in the voice's own words.
  const said = String(choice.charged ?? '').trim();
  const stamp = /\d/.test(said) && said.length <= 18 ? { text: said, t: charged, until: round(Math.min(duration, (targets.find((x) => x.start > charged)?.start ?? duration))) } : null;
  const beatsAfter = wordsBetween(words, (targets[targets.length - 1]?.lock ?? 0) + 1.2, voiceEnd(words, duration) - 0.2, 1.4);
  return { id: 'lock_on', duration, targets, stamp, charged, pulses: beatsAfter };
}

function rewind(choice, env) {
  const { duration, words, years } = env;
  const times = beatTimes(choice.beats, env);
  const yearOf = (a) => years?.[a] ?? null;
  const dated = choice.beats.map((b, i) => ({ ...b, i, year: yearOf(b.asset) })).filter((b) => b.year != null);
  const landing = dated.length ? dated.reduce((a, b) => (b.year < a.year ? b : a)) : { asset: choice.beats[0].asset, i: 0, year: null };
  const run = dated.filter((b) => b.asset !== landing.asset).sort((a, b) => b.year - a.year);
  // The tape needs a moment to run, whatever word the landing is on.
  const land = round(clamp(Math.max(times[landing.i], 0.3 * run.length + 0.5), 0.6, Math.max(0.6, duration - 1.2)));
  const rew = run.map((b, i) => ({ asset: b.asset, t: round((land * i) / Math.max(1, run.length)), year: b.year }));
  const after = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i], i })).filter((b) => b.i !== landing.i && !run.some((r) => r.asset === b.asset) && b.t > land + 0.4);
  const shots = [{ asset: landing.asset, t: land }, ...after.map(({ asset, t }) => ({ asset, t }))];
  // A last picture far enough off gets the tape run forward into it.
  const last = shots[shots.length - 1];
  const ff = shots.length > 1 && last.t - shots[shots.length - 2].t >= 1.4 ? { from: round(last.t - 0.54), to: last.t } : null;
  const charged = chargedAt(choice, env, land);
  const end = voiceEnd(words, duration);
  const cuts = shots.slice(1).map((s) => s.t);
  // A long hold on the tape still tracks now and then.
  const glitches = wordsBetween(words, land + 1.3, end - 0.3, 1.6).filter((t) => !cuts.some((c) => Math.abs(c - t) < 0.7) && !(ff && t >= ff.from - 0.3));
  return { id: 'rewind', duration, land, rew, shots, ff, charged, cuts, glitches, topYear: run[0]?.year ?? landing.year, landYear: landing.year };
}

function darkroom(choice, env) {
  const { duration, words } = env;
  const times = beatTimes(choice.beats, env);
  const charged = chargedAt(choice, env, voiceEnd(words, duration) * 0.7);
  const developFrom = Math.min(0.4, duration * 0.08);
  const done = round(clamp(charged, Math.min(1.5, duration - 0.6), Math.max(Math.min(1.5, duration - 0.6), duration - 0.6)));
  const prints = [{ asset: choice.beats[0].asset, t: 0, from: developFrom, to: done }];
  const second = choice.beats[1];
  if (second) {
    const t = round(Math.max(times[1], done + 0.5));
    if (t <= duration - 0.9) prints.push({ asset: second.asset, t, from: t + 0.1, to: round(t + Math.min(0.9, duration - t - 0.2)) });
  }
  const agitations = wordsBetween(words, 0.9, done - 0.4, 1.3);
  const lastTo = prints[prints.length - 1].to;
  const after = wordsBetween(words, lastTo + 0.8, voiceEnd(words, duration) - 0.2, 1.4);
  return { id: 'darkroom', duration, prints, done, agitations, after };
}

function slideCarousel(choice, env) {
  const { duration } = env;
  const times = beatTimes(choice.beats, env);
  const slides = choice.beats.map((b, i) => ({ asset: b.asset, t: round(Math.max(times[i], i === 0 ? 0.14 : 0)) }));
  return { id: 'slide_carousel', duration, slides, pullFrom: Math.max(0, slides[0].t - 0.02), pullTo: slides[0].t + 0.5, charged: chargedAt(choice, env, slides[slides.length - 1].t) };
}

function frontPage(choice, env) {
  const { duration } = env;
  const times = beatTimes(choice.beats, env);
  const heads = choice.headlines ?? [];
  const pages = choice.beats.map((b, i) => {
    const prev = i ? times[i - 1] : -Infinity;
    const land = round(Math.max(times[i], i === 0 ? 0.8 : prev + 0.7));
    const spin = round(Math.max(land - 0.5, i === 0 ? 0.3 : prev + 0.2));
    return { asset: b.asset, land, spin, headline: heads.length ? heads[i % heads.length].text : '' };
  }).filter((p, i) => i === 0 || p.land <= duration - 0.6);
  const charged = chargedAt(choice, env, pages[pages.length - 1].land);
  const main = pages.reduce((a, p) => (Math.abs(p.land - charged) < Math.abs(a.land - charged) ? p : a)).land;
  const pushes = pages.map((p, i) => round(p.land + Math.min(0.6, ((pages[i + 1]?.spin ?? duration) - p.land) * 0.4)));
  return { id: 'front_page', duration, pages, main, pushes };
}

function burn(choice, env) {
  const { duration } = env;
  const times = beatTimes(choice.beats, env);
  const charged = chargedAt(choice, env, times[times.length - 1]);
  const burns = [];
  choice.beats.forEach((b, i) => {
    if (i === 0) return;
    const prevEnd = burns.length ? burns[burns.length - 1].t + burns[burns.length - 1].d : 0.2;
    // A word near the end burns in time to finish; there's always at least one burn when a burn fits at all.
    const t = round(Math.max(Math.min(times[i] - 0.35, duration - 0.95), prevEnd + 0.1));
    const room = (times[i + 1] ?? duration) - t - 0.15;
    const main = Math.abs(times[i] - charged) < 0.8;
    const d = round(clamp(room, 0.9, main ? 1.55 : 1.15));
    if (t + 0.9 <= duration) burns.push({ t, d: Math.min(d, duration - t), flipX: i % 2 ? 1 : -1, flipY: i === 3 ? -1 : 1 });
  });
  const shots = [choice.beats[0].asset, ...choice.beats.slice(1, burns.length + 1).map((b) => b.asset)];
  return { id: 'burn', duration, shots, burns };
}

/** Where the cards sit on the board, under the caption band: centre x, centre y, tilt (radians). */
export const BOARD_SLOTS = [[300, 720, -0.06], [790, 680, 0.05], [545, 1110, 0.02], [280, 1480, 0.045], [805, 1450, -0.05], [545, 1790, -0.03]];

// Crime Board (Lucas, 2026-12-10): each picture is pinned to the cork on its words, a red string running from the last pin to
// it; on the charged words the camera pulls back and the remaining strings snap across, so everything reads as connected.
function crimeBoard(choice, env) {
  const { duration } = env;
  const times = beatTimes(choice.beats, env);
  const n = Math.min(choice.beats.length, BOARD_SLOTS.length);
  const pins = choice.beats.slice(0, n).map((b, i) => ({ asset: b.asset, t: i === 0 ? 0 : times[i], slot: BOARD_SLOTS[i] }));
  const last = pins[pins.length - 1].t;
  const charged = chargedAt(choice, env, last);
  const pull = round(clamp(Math.max(charged, last + 0.35), 0.4, Math.max(0.4, duration - 0.6)));
  const links = pins.slice(1).map((p, i) => ({ a: i, b: i + 1, t: round(p.t + 0.05) }));
  // Everything's connected: past the pull, every card two apart is strung too, one after another.
  for (let i = 0; i + 2 < pins.length; i++) links.push({ a: i, b: i + 2, t: round(pull + 0.12 + 0.11 * i) });
  if (pins.length >= 4) links.push({ a: 0, b: pins.length - 1, t: round(pull + 0.12 + 0.11 * (pins.length - 2)) });
  return { id: 'crime_board', duration, pins, links, pull };
}

// ── The cinematic five (Lucas, 2026-12-17): Slot, Decrypt, Bid Storm, Versus, Tower ──────────────
// Ported from the approved lab scenes. Each builds into one hit (`tc`) on or after the charged words; text on screen comes only
// from data: people's names from the inventory, figures and places from the words and the pictures' own records.

const MULT = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, mn: 1e6, billion: 1e9, b: 1e9, bn: 1e9, trillion: 1e12 };
const MULT_LETTER = { thousand: 'K', k: 'K', million: 'M', m: 'M', mn: 'M', billion: 'B', b: 'B', bn: 'B', trillion: 'T' };

/**
 * The first dollar figure a text says ("$44 million", "$34.5bn", "44 million dollars"), or null. `display`: the whole sum
 * written out when it fits a counter ("$44,000,000"), else as said; `compact`: "$44M". Pure.
 */
export function moneyFigure(text) {
  const s = String(text ?? '');
  const m = /\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(thousand|million|billion|trillion|bn|mn|[kmb])\b)?/i.exec(s) ?? /\b(\d[\d,]*(?:\.\d+)?)\s*(thousand|million|billion|trillion)?\s+dollars\b/i.exec(s);
  if (!m) return null;
  const num = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = String(m[2] ?? '').toLowerCase();
  const value = num * (MULT[unit] ?? 1);
  const whole = Math.round(value);
  const full = Math.abs(value - whole) < 1e-6 && whole < 1e15 ? `$${whole.toLocaleString('en-US')}` : null;
  const display = full && full.length <= 15 ? full : `$${m[1]}${unit ? ` ${unit.toUpperCase()}` : ''}`;
  return { display, compact: `$${m[1]}${MULT_LETTER[unit] ?? ''}`, said: m[0].trim(), value };
}

/** What the slam stamps: a figure in the charged words, compact ("$44M", "48 HOURS"); null without one. Pure. */
export function stampOf(charged) {
  const said = String(charged ?? '').trim();
  if (!/\d/.test(said)) return null;
  const money = moneyFigure(said);
  if (money) return money.compact;
  return said.length <= 14 ? said.toUpperCase() : null;
}

const SUFFIX = /^(jr|sr|ii|iii|iv|phd|md)\.?$/i;
/** A person's family name in capitals, as a card or reel labels them ("HINTON"). Pure. */
export function surnameOf(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter((p) => p && !SUFFIX.test(p.replace(/,$/, '')));
  return (parts[parts.length - 1] ?? '').replace(/[,.]$/, '').toUpperCase();
}
/** The name a card prints for a picture: the person's name, or, for one the viewer wouldn't know, their role (`asShown`). */
export const nameOf = (m) => String(m?.shown_as ?? m?.people?.[0] ?? '').trim();
/** The short name a card prints: a family name ("HINTON"), or a role whole ("AMD'S BOSS" never cut to "BOSS"). Pure. */
export const shortName = (m) => (m?.shown_as != null ? nameOf(m).toUpperCase() : surnameOf(nameOf(m)));
export const isLogoMedia = (m) => m?.kind === 'logo' || (m?.flags ?? []).includes('logo');
const verified = (m) => (m?.flags ?? []).includes('identity:verified');
const confirmedMedia = (m) => !isLogoMedia(m) && (m?.people ?? []).length > 0 && verified(m);
const HEDGED = /\b(?:captioned as|not confirmed|unconfirmed|not verified|unverified|a different person)\b/i;

/** How far a face crop zooms so the face takes about `share` of the box's height (1 to `max`). Pure. */
export function faceZoom(m, boxW, boxH, share = 0.3, max = 2.2) {
  const f = subjectOf(m);
  if (!f || !(f.h > 0)) return 1.05;
  const at1 = coverCrop(m, boxW, boxH);
  return round(clamp(at1.h / (f.h / share), 1, max));
}

/** The money figure in the frame's spoken words, with each character's lock time (Slot's drum counter). */
function figureIn(words) {
  for (let i = 0; i < (words ?? []).length; i++) {
    const near = words.slice(i, i + 3).map((w) => w.text).join(' ');
    if (!/\d/.test(String(words[i].text))) continue;
    const money = moneyFigure(near);
    if (!money || !near.startsWith(String(words[i].text))) continue;
    const at = (k) => words[i + k]?.start;
    const first = Math.max(0.25, (at(0) ?? 0) + 0.15);
    const last = Math.max(first + 0.35, (at(2) ?? at(1) ?? first + 0.6) + 0.1);
    const middle = Math.min(last - 0.05, Math.max(first + 0.2, (at(1) ?? (first + last) / 2) + 0.1));
    const groups = money.display.split(',');
    const locks = [];
    groups.forEach((g, k) => {
      const t = k === 0 ? first : k === groups.length - 1 ? last : middle;
      for (let c = 0; c < g.length + (k < groups.length - 1 ? 1 : 0); c++) locks.push(round(t));
    });
    if (groups.length === 1) locks.splice(0, locks.length, ...[...money.display].map((_, c) => round(c < money.display.length - 1 ? first : last)));
    return { text: money.display, locks, orange: groups[0].replace(/^\$/, '').length };
  }
  return null;
}

/**
 * Pictures for Slot's spinning reels besides its three people: real photos and logos of the inventory, never made, drawn,
 * cut out or of an unconfirmed identity; blurred and grey while they spin, never named. Pure.
 */
export function stripFor(beats, media, count = 6) {
  const taken = new Set(beats);
  const ok = (m) => m?.file && !m.made && !m.character_image && !(m.flags ?? []).includes('cutout') && ['person_photo', 'event_photo', 'place_photo', 'product', 'object', 'logo'].includes(m.kind) && (verified(m) || !HEDGED.test(String(m.shows ?? '')));
  return Object.keys(media ?? {}).filter((id) => !taken.has(id) && ok(media[id])).slice(0, count);
}

/** The short role a label gives a picture (choice.labels with `for`), quoted from the script; '' when none. Pure. */
export const labelFor = (choice, asset) => String((choice.labels ?? []).find((l) => l?.for === asset)?.text ?? '').trim();

/**
 * The hook as it prints (Lucas, 2026-12-18): a beat the director marks `known: false` shows a person the viewer wouldn't
 * recognise, so their name is never printed; their role label (`for`) is printed where the name would be, and no longer
 * as a caption beside it. A person with no role label prints neither. A beat without the flag (a plan from before it)
 * keeps today's name. Logos are untouched. Pure.
 */
export function asShown(choice, media) {
  const unknown = (choice?.beats ?? []).filter((b) => b?.known === false && media?.[b.asset] && !isLogoMedia(media[b.asset]) && (media[b.asset].people ?? []).length).map((b) => b.asset);
  if (!unknown.length) return { choice, media };
  const view = { ...media };
  for (const asset of unknown) view[asset] = { ...media[asset], shown_as: labelFor(choice, asset) };
  const labels = (choice.labels ?? []).filter((l) => !(l?.for && unknown.includes(l.for)));
  return { choice: { ...choice, labels }, media: view };
}

/** The hit lands on the payoff word itself (Lucas, 2026-12-17), so it is never pulled ahead of it to keep a template's
 *  full aftermath: a hit needs only this much of the frame after it (pauses stay at most 0.2 s). The aftermath plays in
 *  what is left. */
export const HIT_MIN_AFTER = 0.35;
export const tcWithin = (t, lo, duration, tail) => round(clamp(t, lo, Math.max(lo, duration - Math.min(tail, HIT_MIN_AFTER))));

function slot(choice, env) {
  const { duration, media, words } = env;
  const people = choice.beats.slice(0, 3).map((b) => b.asset);
  const reelsOf = [0, 1, 2].map((i) => people[i % people.length]);
  const figure = figureIn(words);
  const lastLock = figure ? Math.max(...figure.locks) : 0;
  const charged = chargedAt(choice, env, 0);
  const lo = Math.max(1.5, lastLock + 0.8);
  const tc = tcWithin(Math.max(charged, lo), lo, duration, 0.9);
  const stops = [round(tc - 0.33), round(tc - 0.18), tc];
  const reels = reelsOf.map((asset, i) => ({ asset, stop: stops[i], zoom: faceZoom(media[asset], 336, 820, 0.28), name: shortName(media[asset]) }));
  const extra = stripFor(people, media);
  const strip = [...extra, ...people];
  const backdrop = extra.find((id) => media[id]?.kind === 'place_photo') ?? people[0];
  const soundBeats = [...new Set(figure ? figure.locks : [])].filter((t) => t < stops[0] - 0.1).concat(stops.slice(0, 2));
  return { id: 'slot', duration, figure, reels, strip, backdrop, extra, tc, soundBeats, pulse: { beats: soundBeats, charged: tc } };
}

/** Block sizes the face resolves through, coarse to fine. */
const BLOCKS = [120, 80, 50, 30, 18, 11, 6];

function decrypt(choice, env) {
  const { duration, media, words } = env;
  const asset = choice.beats[0].asset;
  const tc = tcWithin(chargedAt(choice, env, 1.8), 1.6, duration, 0.9);
  // Each step on a word where the line has enough of them; else the lab's accelerating steps.
  let at = wordsBetween(words, 0.12, tc - 0.1, 0.1).slice(-6);
  if (at.length < 4) at = [0.11, 0.39, 0.6, 0.76, 0.85, 0.91].map((f) => round(f * tc));
  const times = [0, ...at];
  const steps = times.map((t, i) => ({ t, block: BLOCKS[Math.round((i * (BLOCKS.length - 1)) / Math.max(1, times.length - 1))] }));
  return { id: 'decrypt', duration, asset, steps, tc, name: nameOf(media[asset]).toUpperCase(), role: labelFor(choice, asset), soundBeats: at, pulse: { beats: at, charged: tc } };
}

function storm(choice, env) {
  const { duration, media, words } = env;
  const times = beatTimes(choice.beats, env);
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i], m: media[b.asset] }));
  const logos = beats.filter((b) => isLogoMedia(b.m));
  const person = beats.find((b) => confirmedMedia(b.m)) ?? null;
  const place = beats.find((b) => !isLogoMedia(b.m) && b !== person) ?? person;
  const arrivals = [];
  let last = -Infinity;
  for (const [k, b] of logos.entries()) {
    const t = round(Math.max(k === 0 ? 0.02 : 0, b.t, last + 0.25));
    arrivals.push({ asset: b.asset, t });
    last = t;
  }
  const charged = chargedAt(choice, env, last + 0.9);
  // Room after the last bidder's first card for the storm to build: six or so ever-faster cards.
  const tc = tcWithin(Math.max(charged, (arrivals.length ? last : 0) + 1.4), 1.6, duration, 1.0);
  for (let k = 0; k < arrivals.length; k++) if (arrivals[k].t > tc - 0.25) arrivals[k].t = round(Math.max(0.02, tc - 0.25 - 0.12 * (arrivals.length - 1 - k)));
  // The storm: the same bidders back again and again, each sooner than the last, until the hit.
  let t = arrivals.length ? arrivals[arrivals.length - 1].t : 0;
  let gap = 0.33;
  for (let k = 0; logos.length && t + gap < tc - 0.2 && arrivals.length < 16; k++) {
    t = round(t + gap);
    arrivals.push({ asset: logos[(k + 1) % logos.length].asset, t });
    gap = Math.max(0.07, gap * 0.82);
  }
  const pm = place ? media[place.asset] : null;
  const date = pm && pm.date_confidence !== 'unknown' && pm.date_taken ? String(pm.date_taken) : '';
  const dateline = pm?.place ? { place: String(pm.place).toUpperCase().slice(0, 40), date: date.slice(0, 30), until: round(clamp(tc - 1.0, 1.0, tc)) } : null;
  const soundBeats = arrivals.map((a) => a.t);
  return { id: 'storm', duration, place: place?.asset ?? null, arrivals, person: person && person !== place ? person.asset : null, name: person && person !== place ? nameOf(person.m).toUpperCase() : '', role: person && person !== place ? labelFor(choice, person.asset) : '', big: String(choice.charged ?? '').trim().toUpperCase(), dateline, tc, soundBeats, pulse: { beats: soundBeats, charged: tc } };
}

function versus(choice, env) {
  const { duration, media, words } = env;
  const times = beatTimes(choice.beats, env);
  const side = (b) => (b ? { asset: b.asset, logo: isLogoMedia(media[b.asset]), name: isLogoMedia(media[b.asset]) ? labelFor(choice, b.asset).toUpperCase() : shortName(media[b.asset]) } : null);
  const left = side(choice.beats[0]);
  const right = side(choice.beats[1] ?? choice.beats[0]);
  const room = choice.beats[2]?.asset ?? null;
  const tB = round(clamp(times[1] ?? 0.8, 0.55, Math.max(0.55, duration - 2.2)));
  const vsAt = round(Math.max(0.3, tB - 0.33));
  const charged = chargedAt(choice, env, tB + 1.6);
  let open = round(room ? Math.max(times[2], tB + 0.45) : tB + 0.7);
  const tc = tcWithin(Math.max(charged, open + 0.9), 1.8, duration, 1.0);
  if (open > tc - 0.6) open = round(Math.max(tB + 0.3, tc - 0.9));
  let pushes = wordsBetween(words, open + 0.12, tc - 0.2, 0.12).slice(-8);
  if (pushes.length < 3) pushes = [0.3, 0.5, 0.68, 0.84].map((f) => round(open + (tc - 0.2 - open) * f));
  const soundBeats = [open, ...pushes];
  return { id: 'versus', duration, left, right, room, roomLogo: !!room && isLogoMedia(media[room]), tB, vsAt, open, pushes, tc, stamp: stampOf(choice.charged), soundBeats, pulse: { beats: soundBeats, charged: tc } };
}

function tower(choice, env) {
  const { duration, media, words } = env;
  const beatT = beatTimes(choice.beats, env);
  const pics = choice.beats.slice(0, 5).map((b, i) => ({ asset: b.asset, logo: isLogoMedia(media[b.asset]), label: (labelFor(choice, b.asset) || (isLogoMedia(media[b.asset]) ? '' : shortName(media[b.asset]))).toUpperCase(), zoom: faceZoom(media[b.asset], 290, 150, 0.55, 2.4), at: beatT[i] }));
  const free = (choice.labels ?? []).filter((l) => !l?.for && String(l?.text ?? '').trim());
  const freeT = free.length ? beatTimes(free.map((l) => ({ asset: `the label "${l.text}"`, on: l.on })), env) : [];
  const marks = free.map((l, i) => ({ asset: null, mark: String(l.text).trim().toUpperCase(), label: '', at: freeT[i] })).slice(0, Math.max(0, 5 - Math.min(5, pics.length)));
  const cards = [...pics, ...marks].sort((a, b) => a.at - b.at);
  const times = cards.map((c) => c.at);
  cards.forEach((c) => { delete c.at; });
  let last = -Infinity;
  const lands = cards.map((_, i) => { last = round(Math.max(i === 0 ? 0.12 : 0, times[i], last + 0.14)); return last; });
  const charged = chargedAt(choice, env, last + 0.9);
  const tc = tcWithin(Math.max(charged, last + 0.9), 1.4, duration, 0.9);
  lands.forEach((t, i) => { lands[i] = round(Math.max(0.12 + 0.14 * i, Math.min(t, tc - 0.5 - 0.14 * (lands.length - 1 - i)))); });
  cards.forEach((c, i) => { c.land = lands[i]; });
  // The card pulled is the person the line names, nearest the hit; else the middle one.
  const said = (words ?? []).map((w) => ({ key: String(w.text).toUpperCase().replace(/[^\p{L}\p{N}]/gu, ''), t: w.start ?? 0 }));
  let pulled = Math.min(2, cards.length - 1);
  let best = Infinity;
  cards.forEach((c, i) => { for (const w of said) if (c.label && !c.mark && w.key === c.label && Math.abs(w.t - tc) < best) { best = Math.abs(w.t - tc); pulled = i; } });
  const tugs = [0.39, 0.27, 0.17].map((d) => round(tc - d));
  const wobbleFrom = round(Math.max(lands[lands.length - 1] + 0.2, tc - 0.72));
  const soundBeats = [...lands, ...tugs];
  return { id: 'tower', duration, cards, pulled, tugs, wobbleFrom, tc, soundBeats, pulse: { beats: soundBeats, charged: tc } };
}

const PLANS = { flashbulb, wall_of_screens: wall, lock_on: lockOn, rewind, darkroom, slide_carousel: slideCarousel, front_page: frontPage, burn, crime_board: crimeBoard, slot, decrypt, storm, versus, tower };

/**
 * A hook's plan: every time and crop its template draws and its score plays. `years`: picture id → year, for the tape's
 * counter. `reports`: the words that couldn't be found. Pure; throws only on a hook it doesn't know or one with no beats.
 */
export function planHook(choice, { media = {}, words = [], duration, cueAt, years = {} }) {
  // The plates pair (slide_carousel, wall_of_screens: 2026-12-17 rebuild) and the six (redacted…fork) live in their own files.
  const make = PLANS_SCENES[choice?.id] ?? PLANS_PLATES[choice?.id] ?? PLANS_SIX[choice?.id] ?? PLANS[choice?.id];
  if (!make) throw new Error(`no hook "${choice?.id}"`);
  if (!choice.beats?.length) throw new Error(`hook ${choice.id} has no pictures`);
  const reports = [];
  const shown = asShown(choice, media);
  const env = { media: shown.media, words, duration, cueAt, years, report: (r) => reports.push(r) };
  const plan = make(shown.choice, env);
  // The auditory hook every template shares: its beats' times and the charged words' time, for the rising clicks.
  const quiet = { ...env, report: () => {} };
  // A hook whose visible build isn't on its beats' words (the cinematic five) names its own pulse.
  if (!plan.pulse) {
    const beats = beatTimes(choice.beats, quiet);
    plan.pulse = { beats, charged: chargedAt(choice, quiet, beats[beats.length - 1] ?? 0) };
  }
  const assets = [...new Set(choice.beats.map((b) => b.asset))];
  return { ...plan, assets, reports };
}

// ── Scores ──────────────────────────────────────────────────────────────────────────────────────

/** One sound: a file from the bank at `level_db` over its normalized peak (-1 dBFS). */
export function cue(t, name, level_db, dur = null) {
  return { t: round(Math.max(0, t)), kind: 'file', src: SFX(name), level_db, ...(dur != null ? { dur: round(dur) } : {}) };
}

/** A bed from `from` to `to`, its file repeating with a small overlap. */
export function bed(name, level_db, from, to) {
  const len = SFX_SECONDS[name] ?? 4;
  const out = [];
  for (let at = from; at < to - 0.2; at += len - 0.15) out.push(cue(at, name, level_db, Math.min(len, to - at)));
  return out;
}

// Levels, from the approved mockups' effective peaks. Sounds the mockups left inaudible (generated at -40 dB and below)
// are lifted so every visible move is heard; the press bed stays well under the voice, and Burn has no low hit.
const SCORES = {
  flashbulb: (p) => [
    cue(p.shots[1]?.t ?? 0.3, 'flash', -16),
    cue(0, 'shutter', -3),
    ...p.shots.slice(1).flatMap((s, i) => (i === p.shots.length - 2 ? [cue(s.t, 'shutter', -2), cue(s.t, 'hit', -1.5)] : [cue(s.t, 'shutter', -3)])),
    ...p.later.map((t) => cue(t, 'shutter', -9)),
  ],
  wall_of_screens: (p) => [
    ...bed('crtroom', -8, 0, p.duration),
    ...Object.values(p.kills).map((t) => cue(t, 'crtoff', -20, 0.25)),
    cue(p.tEnter, 'whoosh', -7),
    cue(p.tIn - 0.03, 'staticburst', -10, 0.35),
    ...p.inside.flatMap((s, i) => (i === 0 ? [cue(s.t, 'hit', -2)] : [cue(s.t - 0.03, 'track', -13), cue(s.t, 'staticburst', -14, 0.25), cue(s.t, 'hit', -11)])),
  ],
  lock_on: (p) => [
    ...p.targets.flatMap((tg, i) => [
      ...(i > 0 ? [cue(tg.start - 0.12, 'whoosh', -9)] : []),
      ...tg.steps.map((s) => cue(s.t, 'servo', -5)),
      cue(tg.lock, 'locktone', -4),
    ]),
    cue(p.charged, 'hit', p.stamp ? -3 : -6),
    ...p.pulses.map((t) => cue(t, 'servo', -14)),
  ],
  rewind: (p) => [
    cue(0.03, 'rewind', -5.5, Math.max(0.3, p.land - 0.03)),
    cue(p.land, 'hit', -1.5),
    ...bed('vcr', -18, p.land, p.duration),
    ...p.cuts.flatMap((t) => [cue(t - 0.02, 'track', -11), cue(t, 'hit', -8)]),
    ...(p.ff ? [cue(p.ff.from, 'rewind', -9, p.ff.to - p.ff.from)] : []),
    ...p.glitches.map((t) => cue(t, 'track', -14)),
    ...(Math.abs(p.charged - p.land) > 0.4 && !p.cuts.some((t) => Math.abs(t - p.charged) < 0.4) ? [cue(p.charged, 'hit', -9)] : []),
  ],
  darkroom: (p) => [
    cue(0.03, 'slip', -13),
    ...bed('darkroom', -7, 0, p.done),
    cue(p.prints[0].from, 'timer', -10, Math.max(0.3, p.done - p.prints[0].from)),
    ...p.agitations.map((t) => cue(t, 'slip', -18)),
    cue(p.done, 'hit', -2.5),
    cue(p.done, 'shutter', -7),
    ...bed('darkroom', -10, p.done, p.duration),
    ...p.prints.slice(1).flatMap((s) => [cue(s.t - 0.02, 'slip', -9), cue(s.to, 'hit', -7)]),
    ...p.after.map((t) => cue(t, 'slip', -18)),
  ],
  slide_carousel: (p) => [
    ...bed('fan', -20, 0, p.duration),
    ...p.slides.map((s) => cue(s.t - 0.01, 'kachunk', -2)),
  ],
  // Each page lands on its own paper crinkle, none repeated; the press bed sits far under the voice (Lucas, 2026-11-07).
  front_page: (p) => [
    cue(0, 'press', -26, p.pages[0].land),
    ...p.pages.map((s, i) => cue(s.land - 0.12, `crinkle${(i % 5) + 1}`, s.land === p.main ? -1.5 : -4, 1.2)),
  ],
  burn: (p) => p.burns.map((b) => cue(b.t - 0.05, 'fire', -1, b.d + 0.2)),
  // A pin pressed in for every card, the string pulled for every link, and one hit as the board pulls back.
  crime_board: (p) => [
    ...p.pins.map((s) => cue(s.t + 0.04, 'papersnap', -3)),
    ...p.links.map((l) => cue(l.t, 'slip', l.t > p.pull ? -12 : -9)),
    cue(p.pull - 0.25, 'whoosh', -8),
    cue(p.pull, 'hit', -1.5),
  ],
  ...Object.fromEntries(['slot', 'decrypt', 'storm', 'versus', 'tower'].map((id) => [id, (p) => CINE_SCORES[id](p)])),
};

// ── The cinematic five's sound (Lucas, 2026-12-17: abundant, cinematic, never game-like; "DO NOT do fewer sounds. EVER.") ──
// The approved lab mix (round 2), event by event: a boom, braam, crack, ring and sub on 0.00; a tension drone and a bowed tone
// under the build; a tuned pulse on every beat climbing the music's pentatonic scale with air before it; a riser and a reverse
// cymbal into a breath of near silence; the hit (boom, sub, braam, crack, ring, the home chord, a cinematic whoosh); one
// aftershock and the bowed tail; and each hook's own foley from the voice-screened library. Levels are the lab's gains.

/** One sound at a gain (the lab's linear gain over the file's own level). */
export function at(t, src, gain, dur = null) {
  return { t: round(Math.max(0, t)), kind: 'file', src, level_db: Math.round(20 * Math.log10(Math.max(gain, 0.001)) * 10) / 10, ...(dur != null ? { dur: round(Math.max(0.05, dur)) } : {}) };
}
export const pick = (list, i) => list[i % list.length];

/** The shared cinematic layers around a hit at `tc`, with the hook's own foley; the breath before the hit is kept clear. Pure. */
export function cinematic(p, beats, fx = []) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const add = (t, src, gain, dur = null) => { if (t >= 0 && t <= duration) out.push(at(t, src, gain, dur)); };
  add(0, CINE('boom'), 0.85); add(0, CINE('braam'), 0.32, 1.3); add(0, CINE('crack'), 0.45); add(0, CINE('ring'), 0.16); add(0, CINE('sub'), 0.5);
  add(0, CINE('drone'), 0.27, gap); add(0.4, CINE('bowed'), 0.16, Math.max(0.3, gap - 0.4));
  const n = beats.length;
  const steps = n <= PULSE_STEPS.length ? PULSE_STEPS.slice(-n) : [...Array(n - PULSE_STEPS.length).fill(65), ...PULSE_STEPS];
  beats.forEach((t, i) => { add(t, CINE(`pulse${steps[i]}`), 0.5 + 0.35 * (i / n)); add(t - 0.12, CINE('air'), 0.18 + 0.12 * (i / n)); });
  const rd = [...RISERS].reverse().find((d) => d <= gap - 0.2) ?? (gap >= 1 ? 1 : null);
  if (rd) add(gap - rd, CINE(`riser${Math.round(rd * 10)}`), 0.5);
  const cd = [...REVCYMS].reverse().find((d) => d <= gap - 0.1);
  if (cd) add(gap - cd, CINE(`revcym${Math.round(cd * 10)}`), 0.6);
  add(tc, CINE('boom'), 1.0); add(tc, CINE('sub'), 0.85); add(tc, CINE('braam'), 0.55); add(tc, CINE('crack'), 0.6); add(tc, CINE('ring'), 0.32); add(tc, CINE('chord'), 0.55);
  add(tc - 0.04, FOLEY.whooshC[0], 0.35);
  add(tc + 1.0, CINE('boom'), 0.25); add(tc + 0.5, CINE('pulse65'), 0.35); add(tc + 0.1, CINE('bowed'), 0.12, Math.max(0.2, duration - tc - 0.2));
  for (const [t, src, gain, dur] of fx) add(t, src, gain, dur ?? null);
  // The breath: nothing starts in the 0.15 s before the hit, and nothing earlier rings into it.
  return out
    .filter((c) => !(c.t >= gap && c.t < tc - 0.05))
    .map((c) => (c.t < gap && (c.dur == null || c.t + c.dur > gap) ? { ...c, dur: round(Math.max(0.05, gap - c.t)) } : c));
}

const CINE_SCORES = {
  slot: (p) => {
    const locks = p.soundBeats.slice(0, -2);
    const stops = p.reels.map((r) => r.stop);
    const hits = [...locks, ...stops.slice(0, 2)];
    return cinematic(p, p.soundBeats, [
      [0, CINE('whir'), 0.5, p.tc - 0.15],
      ...hits.flatMap((t, i) => [[t, pick(FOLEY.pen, i), 0.8], [t, CINE('thud'), 0.45], [t + 0.02, pick(FOLEY.card, i), 0.35]]),
      [p.tc - 0.62, CINE('air'), 0.5],
      [p.tc, FOLEY.flutter[0], 0.6], [p.tc, FOLEY.shutter[0], 0.6],
    ]);
  },
  decrypt: (p) => cinematic(p, p.soundBeats, [
    [0, CINE('whir'), 0.45, p.tc - 0.15],
    ...p.soundBeats.flatMap((t, i) => [[t, pick(FOLEY.type, i), 0.7], [t, CINE('tick'), 0.4]]),
    [p.tc, FOLEY.shutter[1], 0.9], [p.tc + 0.08, FOLEY.shutter[2], 0.5],
  ]),
  storm: (p) => cinematic(p, p.soundBeats, [
    [0, FOLEY.room[0], 0.35, p.duration],
    ...p.soundBeats.flatMap((t, i) => [[t, pick(FOLEY.slide, i), 0.45 + i * 0.025], [t, pick(FOLEY.drop, i), 0.2]]),
    [p.tc, FOLEY.flutter[1], 0.9], [p.tc + 0.04, FOLEY.flutter[0], 0.6], [p.tc - 0.05, FOLEY.whooshC[0], 0.6],
  ]),
  versus: (p) => cinematic(p, p.soundBeats, [
    [0, FOLEY.whooshC[0], 0.6],
    [p.vsAt, CINE('thud'), 0.7], [p.vsAt, CINE('boom'), 0.35],
    [p.tB, CINE('whoosh'), 0.6], [p.tB + 0.15, CINE('thud'), 0.7], [p.tB + 0.15, CINE('boom'), 0.35],
    ...p.soundBeats.flatMap((t, i) => [[t, CINE('thud'), 0.4 + i * 0.05], [t, pick(FOLEY.card, i), 0.35]]),
    [p.tc, CINE('ring'), 0.6], [p.tc - 0.12, CINE('air'), 0.5],
  ]),
  tower: (p) => cinematic(p, p.soundBeats, [
    ...p.cards.flatMap((c, i) => [[c.land, pick(FOLEY.card, i), 0.9], [c.land, CINE('thud'), 0.4]]),
    ...p.tugs.map((t, i) => [t, pick(FOLEY.slide, i), 0.6]),
    [p.tc, CINE('whoosh'), 0.6],
    ...[0.06, 0.18, 0.3, 0.44, 0.62, 0.8].map((d, i) => [p.tc + d, pick(FOLEY.card, i), 0.85 - i * 0.08]),
    [p.tc + 0.1, FOLEY.drop[0], 0.6],
  ]),
};

/**
 * The auditory hook every hook carries on top of its own score (Lucas, 2026-12-17): a hard hit on 0.00, and a click on
 * every beat up to the charged words, each a step higher than the last, so the opening climbs into its hit. Pure.
 */
export function auditoryHook(plan, own = []) {
  const open = OPENING_FOR[plan.id] ?? OPENING_HIT;
  const opened = own.some((c) => c.t <= 0.05 && c.src?.endsWith(`/${open.name}.mp3`));
  const out = opened ? [] : [open.name.startsWith('cine/') ? at(0, CINE(open.name.slice(5)), Math.pow(10, open.level_db / 20)) : cue(0, open.name, open.level_db, open.dur)];
  const pulse = plan.pulse ?? { beats: [], charged: null };
  const until = Number.isFinite(pulse.charged) ? pulse.charged + 0.02 : Infinity;
  const beats = (pulse.beats ?? []).filter((t) => Number.isFinite(t) && t > 0.12 && t <= until);
  beats.forEach((t, i) => out.push(cue(t, TICKS[Math.min(i, TICKS.length - 1)], -10 + Math.min(i, 4))));
  return out;
}

/** The hook's sounds as `file` events, in order, inside the frame: its own score plus the shared auditory hook. Pure. */
export function hookScore(plan) {
  const raw = (SCORES_SCENES[plan.id] ?? SCORES_PLATES[plan.id] ?? SCORES_SIX[plan.id] ?? SCORES[plan.id])(plan);
  // the scene's main sound: louder, on its own lightly ducked track (scenes/index.js HERO_SCENES)
  const trim = SCENE_TRIM_DB[plan.id] ?? 0;
  const boost = HERO_BOOST_BY_SCENE[plan.id] ?? HERO_BOOST_DB;
  const own = raw.map((c) => {
    const level = (c.level_db ?? 0) + trim;
    return isHero(plan.id, c.src) ? { ...c, hero: true, level_db: round(Math.min(HERO_BOOST_DB, level + boost)) } : trim ? { ...c, level_db: round(level) } : c;
  });
  const out = [...own, ...auditoryHook(plan, own)].filter((c) => c.t < plan.duration - 0.02).map((c) => (c.dur != null && c.t + c.dur > plan.duration ? { ...c, dur: round(plan.duration - c.t) } : c));
  return out.map((c) => (c.dur != null && c.dur < 0.05 ? { ...c, dur: 0.05 } : c)).sort((a, b) => a.t - b.t);
}
