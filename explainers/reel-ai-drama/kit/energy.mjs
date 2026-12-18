// The rest-of-reel energy layer for Reel AI Drama (Lucas, 2026-12-17): sound and picture dopamine through every frame
// after the opening hook, the same for every reel. Deterministic, no model. Ported from the Explainers layer
// (explainers/world-kit/layer.mjs, hook-plan.mjs) to this kit's DOM frames, from Lucas's hand prototype on the Room 731
// reel, with every moment found by measurement:
//
//   arrival   every new picture: each frame's start and each cut inside a frame (measured in the browser: the picture's
//             thumbnail jumps; without a browser, the storyboard's `shots:` words). A small sound, never the same kind
//             twice in a row; a camera punch and a soft flash (a frame's start lands from closer).
//   turn      each act turn (assets/acts.json: the first frame of each rung, written from the draft; older projects: the
//             designer's music `change` cues, else the storyboard's `music: change` frames). A reverse swell into a sub
//             and a bass hit; the frame before pushes in and darkens at its edges, the turn lands hard with a flash and
//             a small shake. Turns sit ACT_GAP apart at least.
//   reset     one mid-reel reset in RESET_WINDOW viewer seconds (the render is sped up SPEED times after, so the window
//             is scaled into render time): on a cut or a voice pause nearest the window's middle, clear of the turns.
//             A reverse swell into a whoosh and a sub; the camera lands from closer and a light sweeps across.
//   reveal    the peak (acts.json's peak frame; older projects: the music's return after the designer's cut). A chime
//             and a warm glow.
//   beat      the music's beat, measured from the bed itself (onset autocorrelation per music section): a soft sub
//             thump every BEAT_EVERY beats where nothing else sounds, a small camera bump on the same beat; and the
//             bed pumps on every beat (a gain dip of PUMP_DB that recovers, never above the bed's own level).
//   count     a counting number in the words (digits, number words): a short roll of ticks across the word.
//   seam      the last SEAM seconds swell into the reel's end, so the loop resolves into the 0.00 hit.
//
// Frame 1 is the opening hook's (kit/hooks/) and the close is code's card: neither gets the picture layer, and the beat
// effects and pump run only between them. Words and cards are never ghosted, smeared, colour-split or doubled: the
// picture layer only scales and nudges the whole frame and lays light over it (energy.js).
//
// Writes assets/energy.json (the plan), assets/frames/<id>.energy.js (each frame's runtime score, which mount.mjs
// imports), assets/sfx/energy.wav (the layer's premixed sounds, an audio_meta sfx entry `role: energy`) and the
// pumped bed (assets/bgm/pumped.mp3; audio_meta.bgm.unpumped keeps the original). Run after music, before sound.
//
//   node assets/kit/energy.mjs [--no-browser]
//
// Prints JSON { ok, errors[], warnings[], counts, frames[] }. Never a blocker: assemble.mjs reports its problems as warnings.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { isClose } from './frames.mjs';
import { ENV_RATE, envelopeWav } from './music.mjs';
import { frameClock, readCues, silenceWindows, speechIntervals } from './sound.mjs';
import { loadVoiceScreen, soundVoiceFree } from './voice-screen.mjs';

const r3 = (n) => Math.round(n * 1000) / 1000;
const snap = (t) => r3(Math.round(t * 30) / 30);

/** The reel's playback speed after the render (lib/reel-ai-drama/reel-speed.ts DRAMA_REEL_SPEED). */
export const SPEED = 1.1;
/** Where the mid-reel reset lands, in seconds the viewer sees. */
export const RESET_WINDOW = [20, 25];
/** The reset keeps this far from an act turn's drop when it can. */
export const RESET_CLEAR = 2;
/** Two act turns closer than this: the later goes (unless it is the peak's). */
export const ACT_GAP = 8;
/** Two arrivals closer than this read as one. */
export const ARRIVAL_GAP = 0.5;
/** An arrival this close to a turn, reset or reveal is that moment's (it carries the bigger sound). */
export const MOMENT_GAP = 0.35;
/** A turn snaps onto a frame's start this close to it. */
export const SNAP_TO_CUT = 1;
/** The reverse swell's length into a turn, the reset and the seam (s). */
export const SWELL = 1.1;
/** The loop seam's swell into the end. */
export const SEAM = 1;
/** Beat effects every this many beats (a bar); none within BEAT_CLEAR of another layer sound. */
export const BEAT_EVERY = 4;
export const BEAT_CLEAR = 0.3;
/** The pump: a dip of PUMP_DB on each beat that recovers with time constant PUMP_TAU (s). */
export const PUMP_DB = 3;
export const PUMP_TAU = 0.12;
/** Under the voice the bed also sits SPEECH_DUCK_DB lower (in on SPEECH_ATTACK, out over SPEECH_RELEASE): the pump ducks under the voice, never over it. */
export const SPEECH_DUCK_DB = 3;
export const SPEECH_ATTACK = 0.06;
export const SPEECH_RELEASE = 0.2;
/** Layer sounds inside speech play at this fraction (the voice stays on top); the low ones are below the voice band. */
export const UNDER_SPEECH = 0.35;
export const LOW_KINDS = new Set(['sub', 'thump']);
/** Every source is brought to this peak before its gain (sound.mjs REF_PEAK_DB). */
export const REF_PEAK_DB = -6;
/** The arrivals' sounds, in turn: no kind twice in a row. */
export const ARRIVAL_ROTATION = ['blip', 'click', 'air'];

/**
 * Each sound: a voice-screened library file (assets/sfx-library/…) or a synthesis (ffmpeg aevalsrc; pure tones and
 * seeded noise, no voice can be in them). `gain` is after the peak is set to REF_PEAK_DB.
 */
export const SOURCES = {
  blip: { synth: '0.5*sin(2*PI*(1100*t-2600*t*t))*exp(-t*55)', d: 0.12, gain: 0.45 },
  click: { lib: 'pixabay/click-soft.mp3', gain: 0.4, fallback: 'blip' },
  air: { lib: 'pixabay/whoosh-short.mp3', gain: 0.32, fallback: 'blip' },
  swell: { synth: '(0.6*(random(0)*2-1)+0.4*sin(2*PI*196*t)+0.3*sin(2*PI*294*t))*exp(-t*3.6)', d: SWELL, reverse: true, filter: 'highpass=f=90,lowpass=f=4200', gain: 0.55 },
  sub: { synth: '0.5*sin(2*PI*(55*t-18*t*t))*exp(-t*3.2)*min(1,t*300)', d: 0.9, gain: 0.7 },
  bass: { lib: 'pixabay/impact-bass-2.mp3', gain: 0.6, fallback: 'sub' },
  whoosh: { lib: 'pixabay/whoosh.mp3', gain: 0.5, fallback: 'swell' },
  chime: { lib: 'pixabay/chime.mp3', gain: 0.45, fallback: 'bell' },
  bell: { synth: '0.2*(sin(2*PI*880*t)+sin(2*PI*1320*t)+0.6*sin(2*PI*1760*t))*exp(-t*3)*min(1,t*400)', d: 1.2, gain: 0.45 },
  thump: { synth: '0.5*sin(2*PI*(70*t-60*t*t))*exp(-t*18)*min(1,t*500)', d: 0.25, gain: 0.3 },
  tick: { synth: '0.5*sin(2*PI*3200*t)*exp(-t*400)', d: 0.03, gain: 0.2 },
};

/** Spoken numbers that count (digits always do; "one" is mostly a pronoun, so it doesn't). */
const NUMBER_WORDS = new Set([
  'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen',
  'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
  'hundred', 'hundreds', 'thousand', 'thousands', 'million', 'millions', 'billion', 'billions', 'trillion', 'trillions', 'dozen', 'dozens',
]);
export const isCountWord = (text) => {
  const s = String(text ?? '').toLowerCase();
  return /\d/.test(s) || NUMBER_WORDS.has(s.replace(/[^a-z]/g, ''));
};

// ── Finding the moments (pure) ────────────────────────────────────────────────────────────────────

const wordKey = (w) => String(w ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** When the voice starts saying `phrase` (components/moves.js cueAt: the longest opening found). Pure. */
export function cueAt(words, phrase, after = 0) {
  const want = String(phrase ?? '').split(/\s+/).map(wordKey).filter(Boolean);
  const list = (words ?? []).filter((w) => w.start >= after);
  const said = list.map((w) => wordKey(w.text));
  for (let n = want.length; n >= 1; n--) {
    for (let i = 0; i + n <= said.length; i++) if (want.slice(0, n).every((x, k) => said[i + k] === x)) return list[i].start;
  }
  return null;
}

/** A frame's picture beats from its storyboard `shots:` ("“the words” = what shows; …"), in frame seconds. Pure. */
export function shotTimes(shots, words) {
  const out = [];
  for (const m of String(shots ?? '').matchAll(/[“"]([^”"]+)[”"]\s*=/g)) {
    const t = cueAt(words, m[1]);
    if (t != null) out.push(r3(t));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** The frames that play the layer: after the hook (frame 1), before the close. */
export const layerFrame = (f, i) => i > 0 && !isClose(f);

/**
 * Every new picture in reel seconds: each frame's start after the first, and each cut inside a frame (`cuts[id]`, frame
 * seconds) more than 0.25 s in and 0.15 s before its end. Arrivals closer than ARRIVAL_GAP keep the first. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function arrivals(clock, cuts = {}) {
  const out = [];
  clock.forEach((f, i) => {
    if (i > 0) out.push({ t: r3(f.start), frame: f.number, start: true });
    if (!layerFrame(f, i)) return;
    for (const c of cuts[f.id] ?? []) if (c > 0.25 && c < f.duration - 0.15) out.push({ t: r3(f.start + c), frame: f.number, start: false });
  });
  out.sort((a, b) => a.t - b.t);
  const kept = [];
  for (const a of out) {
    const last = kept.at(-1);
    if (last && a.t - last.t < ARRIVAL_GAP) {
      if (a.start && !last.start) kept[kept.length - 1] = a; // a frame's start wins over a cut just before it
      continue;
    }
    kept.push(a);
  }
  return kept;
}

/** The frame playing at reel time t (a frame's start belongs to it). */
export const frameAt = (clock, t) => [...clock].reverse().find((f) => t >= f.start - 1e-6) ?? clock[0];

/** Snap t onto the nearest frame start within SNAP_TO_CUT. */
const toCut = (clock, t) => {
  const near = clock.slice(1).map((f) => f.start).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  return near != null && Math.abs(near - t) <= SNAP_TO_CUT ? r3(near) : r3(t);
};

/**
 * The act turns in reel seconds, and where they came from. `acts` (assets/acts.json): { rungs: [{ id, frame }],
 * peak_frame }, the first frame of each rung (the first rung opens the reel: no turn). Without it, the designer's music
 * `change` cues (`cues.music`), else the storyboard's `music: change` frames. Never in frame 1 or the close; ACT_GAP
 * apart (a later turn on the peak's frame wins over the one before it). Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function actTurns(clock, { acts = null, cues = null } = {}) {
  const startOf = (n) => clock.find((f) => f.number === Number(n))?.start ?? null;
  const ok = (t) => t != null && t > (clock[1]?.start ?? Infinity) - 1e-6 && !isClose(frameAt(clock, t));
  let source = 'none';
  let raw = [];
  const fromActs = (acts?.rungs ?? []).slice(1).map((r) => startOf(r.frame)).filter((t) => t != null);
  const fromCues = (cues?.music ?? []).filter((c) => c.action === 'change').map((c) => toCut(clock, c.t));
  const fromMarks = clock.filter((f) => String(f.fields?.music ?? '').trim().toLowerCase().startsWith('change')).map((f) => f.start);
  if (acts?.rungs?.length) { raw = fromActs; source = 'rungs'; }
  else if (fromCues.length) { raw = fromCues; source = 'music cues'; }
  else if (fromMarks.length) { raw = fromMarks; source = 'storyboard marks'; }
  const peak = acts?.peak_frame != null ? startOf(acts.peak_frame) : null;
  const out = [];
  for (const t of [...new Set(raw.map(r3))].filter(ok).sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last != null && t - last < ACT_GAP) {
      if (peak != null && Math.abs(t - peak) < 1e-6) out[out.length - 1] = t;
      continue;
    }
    out.push(t);
  }
  return { turns: out, source };
}

/**
 * The reveal in reel seconds: the peak frame's start (acts.json), else the music's return after the designer's `cut`
 * (the silence before a reveal), else the frame after a storyboard `music: drop`, else the last turn. Null when none. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function revealTime(clock, { acts = null, cues = null, turns = [] } = {}) {
  const inside = (t) => t != null && t > (clock[1]?.start ?? Infinity) - 1e-6 && !isClose(frameAt(clock, t));
  if (acts?.peak_frame != null) {
    const t = clock.find((f) => f.number === Number(acts.peak_frame))?.start;
    if (inside(t)) return r3(t);
  }
  const music = cues?.music ?? [];
  const cut = music.findIndex((c) => c.action === 'cut' || c.action === 'drop');
  for (let i = Math.max(0, cut); cut >= 0 && i < music.length; i++) {
    if (i > cut && (music[i].action === 'resume' || music[i].action === 'start') && inside(music[i].t)) return r3(music[i].t);
  }
  const dropped = clock.findIndex((f) => String(f.fields?.music ?? '').trim().toLowerCase().startsWith('drop'));
  if (dropped >= 0 && clock[dropped + 1] && inside(clock[dropped + 1].start)) return r3(clock[dropped + 1].start);
  return turns.length ? turns.at(-1) : null;
}

/** The voice's pauses (≥ 0.2 s) in reel seconds, each as its middle. Pure. */
export function voicePauses(speech) {
  const s = [...(speech ?? [])].sort((a, b) => a.start - b.start);
  const out = [];
  for (let i = 1; i < s.length; i++) if (s[i].start - s[i - 1].end >= 0.2) out.push(r3((s[i].start + s[i - 1].end) / 2));
  return out;
}

/**
 * The mid-reel reset, in render seconds: RESET_WINDOW in viewer seconds times `speed`. On the cut (else the voice pause)
 * nearest the window's middle that keeps RESET_CLEAR from every turn; with none clear, the candidate farthest from the
 * turns; with no candidate, the window's middle (moved clear of a turn when it can be). Always inside the window. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function resetTime({ cuts = [], pauses = [], turns = [], speed = SPEED, total = Infinity }) {
  const [a, b] = RESET_WINDOW.map((x) => x * speed);
  if (total < a + 0.5) return null;
  const hi = Math.min(b, total - 1);
  const mid = (a + hi) / 2;
  const clear = (t) => turns.every((x) => Math.abs(x - t) >= RESET_CLEAR);
  const away = (t) => Math.min(Infinity, ...turns.map((x) => Math.abs(x - t)));
  for (const list of [cuts, pauses]) {
    const inWin = list.filter((t) => t >= a && t <= hi).sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid));
    const ok = inWin.find(clear);
    if (ok != null) return r3(ok);
    if (inWin.length && list === pauses) return r3(inWin.sort((x, y) => away(y) - away(x))[0]);
  }
  const grid = [];
  for (let t = a; t <= hi + 1e-9; t += 0.25) grid.push(t);
  return r3(grid.filter(clear).sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid))[0] ?? grid.sort((x, y) => away(y) - away(x))[0] ?? mid);
}

/** Ticks on counting numbers: a roll of 2–5 ticks across each number word, in reel seconds. Pure. */
export function countTicks(clock) {
  const out = [];
  clock.forEach((f, i) => {
    if (!layerFrame(f, i)) return;
    for (const w of f.words ?? []) {
      if (!isCountWord(w.text) || !(w.end > w.start)) continue;
      const span = Math.max(0.06, w.end - w.start - 0.03);
      const n = Math.max(2, Math.min(5, Math.round(span / 0.07)));
      for (let k = 0; k < n; k++) out.push(r3(f.start + w.start + (span * k) / (n - 1 || 1)));
    }
  });
  return out;
}

/**
 * The whole layer, from what was measured. `clock`: frameClock; `cuts`: { [frame id]: frame seconds }; `beats`: the
 * music's beats in reel seconds; `speech`: speechIntervals; `cues`: readCues (or null); `acts`: assets/acts.json (or
 * null); `total`: reel length. Returns { moments, sounds, pump, frames, sources } with every time in render seconds. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function planEnergy({ clock, cuts = {}, beats = [], speech = [], cues = null, acts = null, total, speed = SPEED }) {
  const first = clock[1]?.start ?? total;
  const closeFrame = clock.find((f) => isClose(f));
  const closeStart = closeFrame ? closeFrame.start : total;
  const quiet = silenceWindows(cues);
  const hushed = (t) => quiet.some((w) => t > w.start && t < w.end);
  // a sound is under the voice when its first 0.3 s touch a word (or it starts within 0.1 s of one ending)
  const spoken = (t) => speech.some((s) => t + 0.3 >= s.start && t - 0.1 <= s.end);
  const { turns, source } = actTurns(clock, { acts, cues });
  const reveal = revealTime(clock, { acts, cues, turns });
  const arr = arrivals(clock, cuts);
  const reset = resetTime({ cuts: arr.map((x) => x.t), pauses: voicePauses(speech), turns, speed, total });
  const big = [...turns, ...(reset != null ? [reset] : []), ...(reveal != null ? [reveal] : [])];
  const designedHits = (cues?.stingers ?? []).filter((s) => s.kind === 'hit').map((s) => s.t);

  const moments = [];
  const sounds = [];
  const add = (t, src, extra = {}) => sounds.push({ t: r3(t), src, ...extra });
  // arrivals: a small sound each, rotating so no kind plays twice in a row
  let k = 0;
  for (const a of arr) {
    const mine = big.some((t) => Math.abs(t - a.t) < MOMENT_GAP);
    moments.push({ t: a.t, kind: a.start ? 'land' : 'arrive' });
    if (mine) continue;
    add(a.t, ARRIVAL_ROTATION[k % ARRIVAL_ROTATION.length], { kind: 'arrival' });
    k++;
  }
  for (const t of turns) {
    moments.push({ t, kind: 'turn' });
    add(t - SWELL + 0.02, 'swell', { kind: 'swell' });
    add(t, 'sub', { kind: 'sub' });
    if (!designedHits.some((h) => Math.abs(h - t) < 0.15)) add(t, 'bass', { kind: 'bass' });
  }
  if (reset != null) {
    moments.push({ t: reset, kind: 'reset' });
    add(reset - SWELL + 0.02, 'swell', { kind: 'swell', gain: 0.5 });
    add(reset, 'whoosh', { kind: 'whoosh' });
    add(reset, 'sub', { kind: 'sub', gain: 0.6 });
  }
  if (reveal != null) {
    const onTurn = turns.some((t) => Math.abs(t - reveal) < MOMENT_GAP);
    const t = r3(reveal + (onTurn ? 0.25 : 0));
    moments.push({ t, kind: 'reveal' });
    add(t, 'chime', { kind: 'chime' });
  }
  add(Math.max(0, total - SEAM), 'swell', { kind: 'seam', gain: 0.6, dur: SEAM });
  moments.push({ t: r3(total - SEAM), kind: 'seam' });
  for (const t of countTicks(clock)) {
    add(t, 'tick', { kind: 'tick' });
  }
  const countStarts = [];
  for (const t of sounds.filter((s) => s.kind === 'tick').map((s) => s.t)) if (!countStarts.length || t - countStarts.at(-1) > 0.4) countStarts.push(t);
  for (const t of countStarts) moments.push({ t, kind: 'count' });
  // the music's beat: a soft thump every BEAT_EVERY beats where nothing else sounds; the pump on every beat
  const live = beats.filter((t) => t >= first + 0.3 && t < closeStart - 0.3 && !hushed(t));
  const taken = () => sounds.map((s) => s.t);
  live.forEach((t, i) => {
    if (i % BEAT_EVERY) return;
    if (taken().some((x) => Math.abs(x - t) < BEAT_CLEAR)) return;
    add(t, 'thump', { kind: 'thump' });
    moments.push({ t: r3(t), kind: 'beat' });
  });
  for (const s of sounds) {
    const base = s.gain ?? SOURCES[s.src]?.gain ?? 0.4;
    s.gain = r3(base * (spoken(s.t) && !LOW_KINDS.has(s.src) ? UNDER_SPEECH : 1));
    if (s.t < 0) s.t = 0;
  }
  sounds.sort((a, b) => a.t - b.t);
  moments.sort((a, b) => a.t - b.t);

  // each layer frame's runtime score, in frame seconds
  /** @type {Record<string, any>} */
  const frames = {};
  clock.forEach((f, i) => {
    if (!layerFrame(f, i)) return;
    const end = f.start + f.duration;
    const own = moments.filter((m) => m.t >= f.start - 1e-6 && m.t < end - 1e-6 && m.kind !== 'seam').map((m) => ({ t: snap(m.t - f.start), kind: m.kind }));
    const next = turns.find((t) => Math.abs(t - end) < 0.05);
    if (next != null) own.push({ t: snap(Math.max(0, f.duration - 0.6)), kind: 'preturn', to: r3(f.duration) });
    frames[f.id] = { v: 1, dur: r3(f.duration), moments: own.sort((a, b) => a.t - b.t) };
  });
  return {
    moments,
    sounds,
    pump: { beats: beats.filter((t) => t >= first && t < closeStart && !hushed(t)).map(r3), from: r3(first), to: r3(closeStart), speech },
    frames,
    turns,
    reset,
    reveal,
    sources: { turns: source, cuts: Object.keys(cuts).length ? 'measured' : 'none' },
  };
}

/**
 * The bed's gain, per 1/rate s: SPEECH_DUCK_DB lower under the voice, and on each pumped beat a dip of PUMP_DB that
 * recovers (PUMP_TAU). Never
 * above 1: the pump only ever takes the music down, so it can never lift it over the voice. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function pumpEnvelope({ beats = [], from = 0, to = Infinity, total, speech = [], rate = ENV_RATE, db = PUMP_DB, tau = PUMP_TAU, speechDb = SPEECH_DUCK_DB }) {
  const n = Math.max(1, Math.ceil(total * rate));
  const depth = 1 - Math.pow(10, -db / 20);
  const out = new Float32Array(n).fill(1);
  // under the voice: the bed a little lower, a fast duck in and a slower release
  const low = Math.pow(10, -speechDb / 20);
  let duck = 1;
  const inSpeech = new Uint8Array(n);
  for (const s of speech) for (let i = Math.max(0, Math.floor((s.start - SPEECH_ATTACK) * rate)); i < Math.min(n, Math.ceil(s.end * rate)); i++) inSpeech[i] = 1;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const want = inSpeech[i] ? low : 1; // the whole reel: frame 1's hook and the close too
    const k = 1 - Math.exp(-1 / (rate * (want < duck ? SPEECH_ATTACK / 3 : SPEECH_RELEASE / 3)));
    duck += (want - duck) * k;
    out[i] = Math.min(1, duck);
  }
  const bs = [...beats].filter((t) => t >= from && t < to).sort((a, b) => a - b);
  let j = -1;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    while (j + 1 < bs.length && bs[j + 1] <= t) j++;
    if (j < 0 || t >= to || t < from) continue;
    const since = t - bs[j];
    // a 10 ms attack into the dip, then the release
    const attack = Math.min(1, since / 0.01);
    out[i] = Math.min(1, out[i] * (1 - depth * attack * Math.exp(-Math.max(0, since - 0.01) / tau)));
  }
  return out;
}

/** How many sounds of each kind the layer plays. Pure. */
export function soundCounts(sounds) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const s of sounds) out[s.kind] = (out[s.kind] ?? 0) + 1;
  return out;
}

// ── The beat, measured from the bed (pure on samples) ─────────────────────────────────────────────

/** Onset strength per hop: the rise of log energy. `x`: mono samples. Pure. */
export function onsets(x, hop) {
  const n = Math.floor(x.length / hop);
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) s += x[k] * x[k];
    e[i] = Math.log10(1e-5 + s / hop); // a -50 dB floor: the noise of a near-silent bed is no onset
  }
  const o = new Float64Array(n);
  for (let i = 1; i < n; i++) o[i] = Math.max(0, e[i] - e[i - 1]);
  return { onset: o, energy: e };
}

/** The beat period (in hops, fractional) of an onset curve: autocorrelation over 70–140 BPM (the beds are 80–100). Pure. */
export function beatPeriod(onset, hopSec, [lo, hi] = [70, 140]) {
  const n = onset.length;
  const mean = onset.reduce((a, b) => a + b, 0) / (n || 1);
  const o = Array.from(onset, (v) => v - mean);
  const ac = (lag) => { let s = 0; for (let i = lag; i < n; i++) s += o[i] * o[i - lag]; return s; };
  const minLag = Math.max(2, Math.floor(60 / hi / hopSec));
  const maxLag = Math.ceil(60 / lo / hopSec);
  let best = null;
  let bestScore = -Infinity;
  const scores = new Map();
  for (let lag = minLag; lag <= maxLag; lag++) {
    // a beat whose half (the eighth notes) also lines up: the beds' pulse often plays twice the beat
    const half = lag / 2;
    const h = ac(Math.floor(half)) + (ac(Math.ceil(half)) - ac(Math.floor(half))) * (half - Math.floor(half));
    const s = ac(lag) + 0.5 * h;
    scores.set(lag, s);
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  if (best == null) return null;
  const a = scores.get(best - 1) ?? bestScore;
  const c = scores.get(best + 1) ?? bestScore;
  const d = a - 2 * bestScore + c;
  const off = d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0;
  return best + off;
}

/** The phase (hops) that puts the most onset on the grid of `period` across [i0, i1). Pure. */
export function beatPhase(onset, period, i0 = 0, i1 = onset.length) {
  let best = 0;
  let bestSum = -Infinity;
  for (let p = 0; p < period; p++) {
    let s = 0;
    for (let q = i0 + p; q < i1; q += period) s += onset[Math.round(q)] ?? 0;
    if (s > bestSum) { bestSum = s; best = p; }
  }
  return best;
}

/**
 * The bed's beats in seconds. `x`: mono samples at `rate`; `sections`: [start, end] seconds the music plays one track
 * (split at the music cues); beats inside a section that is near silent are dropped. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function beatGrid(x, rate, sections, { hop = 256 } = {}) {
  const hopSec = hop / rate;
  const { onset, energy } = onsets(x, hop);
  const sorted = [...energy].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? -9;
  const global = beatPeriod(onset, hopSec) ?? 60 / 90 / hopSec;
  const out = [];
  for (const [s, e] of sections) {
    const i0 = Math.max(0, Math.floor(s / hopSec));
    const i1 = Math.min(onset.length, Math.floor(e / hopSec));
    if (i1 - i0 < 8) continue;
    const period = i1 - i0 >= 6 / hopSec ? beatPeriod(onset.subarray(i0, i1), hopSec) ?? global : global;
    const phase = beatPhase(onset, period, i0, i1);
    for (let q = i0 + phase; q < i1; q += period) {
      // onto the strongest onset within 3 hops of the grid, and the grid follows it (a played beat drifts)
      const g = Math.min(i1 - 1, Math.round(q));
      let i = g;
      for (let k = Math.max(i0, g - 3); k <= Math.min(i1 - 1, g + 3); k++) if (onset[k] > onset[i]) i = k;
      if (!(onset[i] > onset[g] * 1.2)) i = g;
      q += i - g;
      if ((energy[i] ?? -9) < median - 1.5) continue; // the bed is near silent here
      out.push(r3((i + 0.5) * hopSec));
    }
  }
  return { beats: out, bpm: r3(60 / (global * hopSec)) };
}

/** The music's sections: the reel split at the designed music cues that change what plays. Pure. */
export function musicSections(cues, total) {
  const cuts = (cues?.music ?? []).filter((c) => ['start', 'change', 'cut', 'resume', 'drop'].includes(c.action)).map((c) => c.t).filter((t) => t > 0.5 && t < total - 0.5);
  const edges = [0, ...[...new Set(cuts)].sort((a, b) => a - b), total];
  const out = [];
  for (let i = 1; i < edges.length; i++) if (edges[i] - edges[i - 1] > 0.5) out.push([edges[i - 1], edges[i]]);
  return out;
}

// ── Measuring and writing (IO) ────────────────────────────────────────────────────────────────────

const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const ffmpeg = (args) => spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });

export const PLAN_FILE = join('assets', 'energy.json');
export const CUTS_FILE = join('assets', 'energy-cuts.json');
export const ACTS_FILE = join('assets', 'acts.json');
export const TRACK = join('assets', 'sfx', 'energy.wav');
export const PUMPED = join('assets', 'bgm', 'pumped.mp3');
export const FRAME_SCORE = (id) => join('assets', 'frames', `${id}.energy.js`);

/** A thumbnail's luminance (36×64) from a screenshot, in the page. */
async function thumbIn(b64) {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${b64}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 36; c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const L = [];
  for (let i = 0; i < d.length; i += 4) L.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
  return L;
}
const diff = (a, b) => (a && b ? a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length : 0);

/** The sampling step of the cut measurement (s), and what a cut is: a thumbnail jump this big, and CUT_RATIO × the frame's median. */
export const CUT_STEP = 0.1;
export const CUT_DIFF = 0.07;
export const CUT_RATIO = 3;

/** Cuts in one frame's samples ([{ t, d }] where d is the jump from the sample before). Pure. * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function cutsFromDiffs(samples) {
  const ds = samples.map((s) => s.d).filter((d) => d > 0).sort((a, b) => a - b);
  const median = ds[Math.floor(ds.length / 2)] ?? 0;
  const out = [];
  samples.forEach((s, i) => {
    if (i === 0 || s.d < CUT_DIFF || s.d < CUT_RATIO * median) return;
    if (s.d < (samples[i - 1]?.d ?? 0) || s.d < (samples[i + 1]?.d ?? 0)) return;
    out.push(s.t);
  });
  return out;
}

/** Measure each layer frame's cuts in the browser (cached by the module's text and length). */
export async function measureCuts(root, clock, { open = null } = {}) {
  const cache = readJson(join(root, CUTS_FILE), {});
  const keyOf = (f) => createHash('sha1').update(readFileSync(join(root, 'assets', 'frames', `${f.id}.js`))).update(String(f.duration)).digest('hex').slice(0, 16);
  const todo = clock.filter((f, i) => layerFrame(f, i) && existsSync(join(root, 'assets', 'frames', `${f.id}.js`)) && cache[f.id]?.key !== keyOf(f));
  const cuts = Object.fromEntries(clock.filter((f, i) => layerFrame(f, i) && cache[f.id]).map((f) => [f.id, cache[f.id].cuts]));
  if (!todo.length) return { cuts, measured: 0, skipped: null };
  const opener = open ?? (await import('./browser.mjs')).open;
  const b = await opener(root).catch((e) => ({ skipped: `the browser could not start: ${e?.message ?? e}` }));
  if (!b?.page) return { cuts, measured: 0, skipped: b?.skipped ?? 'no browser' };
  const { loadFrame } = await import('./measure.mjs');
  const { projectMedia, objectStrokes } = await import('./frames.mjs');
  const media = projectMedia(root);
  const strokes = objectStrokes(root);
  let measured = 0;
  try {
    for (const f of todo) {
      try {
        await loadFrame(b.page, root, { ...f, number: f.number }, media, strokes);
      } catch {
        continue;
      }
      const thumb = async (t) => {
        await b.page.evaluate((x) => window.__render(x), Math.min(t, f.duration - 1 / 30));
        const shot = await b.page.screenshot({ type: 'jpeg', quality: 45 });
        const b64 = typeof shot === 'string' ? shot : Buffer.from(shot).toString('base64');
        return b.page.evaluate(thumbIn, b64);
      };
      const samples = [];
      let prev = null;
      for (let i = 0; i * CUT_STEP < f.duration; i++) {
        const L = await thumb(i * CUT_STEP).catch(() => null);
        samples.push({ t: r3(i * CUT_STEP), d: prev && L ? diff(prev, L) : 0, L });
        prev = L;
      }
      const found = [];
      for (const t of cutsFromDiffs(samples)) {
        // the exact frame: the biggest of the three 1/30 s steps inside the jump
        const a = samples.find((s) => s.t === r3(t - CUT_STEP))?.L;
        const L1 = await thumb(t - CUT_STEP + 1 / 30).catch(() => null);
        const L2 = await thumb(t - CUT_STEP + 2 / 30).catch(() => null);
        const Lb = samples.find((s) => s.t === t)?.L;
        const steps = [diff(a, L1), diff(L1, L2), diff(L2, Lb)];
        const k = steps.indexOf(Math.max(...steps));
        found.push(snap(t - CUT_STEP + ((k + 1) * 1) / 30));
      }
      cache[f.id] = { key: keyOf(f), cuts: found };
      cuts[f.id] = found;
      measured++;
    }
  } finally {
    await b.close();
  }
  writeFileSync(join(root, CUTS_FILE), `${JSON.stringify(cache, null, 1)}\n`);
  return { cuts, measured, skipped: null };
}

/** Cuts from the storyboard's `shots:` words, for frames the browser could not measure. */
export function storyboardCuts(clock) {
  const out = {};
  clock.forEach((f, i) => { if (layerFrame(f, i)) out[f.id] = shotTimes(f.fields?.shots, f.words); });
  return out;
}

/** The bed's samples (mono, 11025 Hz). */
function decodeMono(file, rate = 11025) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0 || !r.stdout?.length) return null;
  const buf = r.stdout;
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
}

/** The peak of a file in dB (volumedetect). */
function peakDb(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+) dB/.exec(r.stderr ?? '');
  return m ? Number(m[1]) : null;
}

/** Each source as a file at REF_PEAK_DB: library files that pass the voice screen, else the synthesis. */
export function prepareSources(root) {
  const dir = join(root, 'assets', 'sfx', 'energy');
  mkdirSync(dir, { recursive: true });
  const lib = join(root, 'assets', 'sfx-library');
  const screen = loadVoiceScreen(lib);
  const files = {};
  const problems = [];
  const make = (key) => {
    if (files[key]) return files[key];
    const s = SOURCES[key];
    const out = join(dir, `${key}.wav`);
    if (s.lib) {
      const src = join(lib, s.lib);
      if (existsSync(src) && screen && soundVoiceFree(screen, s.lib)) {
        const pk = peakDb(src);
        const r = ffmpeg(['-i', src, '-af', `volume=${r3(REF_PEAK_DB - (pk ?? REF_PEAK_DB))}dB`, '-ar', '48000', '-ac', '2', out]);
        if (r.status === 0) return (files[key] = out);
      }
      problems.push(`${s.lib} is missing or not voice-screened: ${s.fallback} plays instead`);
      return (files[key] = make(s.fallback));
    }
    const chain = [s.filter, s.reverse ? 'areverse' : null].filter(Boolean).join(',');
    const raw = join(dir, `${key}.raw.wav`);
    let r = ffmpeg(['-f', 'lavfi', '-i', `aevalsrc=exprs='${s.synth}':s=48000:d=${s.d}`, ...(chain ? ['-af', chain] : []), '-ac', '2', raw]);
    if (r.status !== 0) { problems.push(`synthesis of ${key} failed: ${String(r.stderr).slice(0, 200)}`); return null; }
    const pk = peakDb(raw);
    r = ffmpeg(['-i', raw, '-af', `volume=${r3(REF_PEAK_DB - (pk ?? REF_PEAK_DB))}dB`, out]);
    rmSync(raw, { force: true });
    return r.status === 0 ? (files[key] = out) : null;
  };
  for (const key of Object.keys(SOURCES)) make(key);
  return { files, problems };
}

/** The layer's sounds premixed into one track of `total` seconds. */
export function premix(root, sounds, files, total) {
  const used = [...new Set(sounds.map((s) => s.src))].filter((k) => files[k]);
  if (!used.length) return { ok: false, error: 'no sounds' };
  const idx = new Map(used.map((k, i) => [k, i]));
  const parts = [];
  const labels = [];
  for (const k of used) {
    const mine = sounds.filter((s) => s.src === k);
    const outs = mine.map((_, j) => `${k}${j}`);
    parts.push(`[${idx.get(k)}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=${mine.length}${outs.map((o) => `[${o}s]`).join('')}`);
    mine.forEach((s, j) => {
      const cut = s.dur ? `,atrim=0:${s.dur}` : '';
      parts.push(`[${outs[j]}s]volume=${s.gain}${cut},adelay=${Math.max(0, Math.round(s.t * 1000))}:all=1[${outs[j]}]`);
      labels.push(`[${outs[j]}]`);
    });
  }
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest,apad=whole_dur=${total},atrim=0:${total},alimiter=limit=0.89:level=false[out]`);
  const out = join(root, TRACK);
  const r = ffmpeg([...used.flatMap((k) => ['-i', files[k]]), '-filter_complex', parts.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', out]);
  return r.status === 0 ? { ok: true } : { ok: false, error: String(r.stderr).trim().slice(-300) };
}

/** Pump the bed (from the unpumped original) and point audio_meta at it. */
export function pumpBed(root, meta, pump, total) {
  const src = meta?.bgm?.unpumped ?? meta?.bgm?.path;
  if (!src || !existsSync(join(root, src))) return { ok: false, error: 'no music bed to pump' };
  const env = join(root, 'assets', 'bgm', 'pump-envelope.wav');
  writeFileSync(env, envelopeWav(Array.from(pumpEnvelope({ ...pump, total }))));
  const out = join(root, PUMPED);
  const r = ffmpeg(['-i', join(root, src), '-i', env, '-filter_complex', `[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[e];[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[m];[m][e]amultiply,atrim=0:${total}[out]`, '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '192k', out]);
  if (r.status !== 0) return { ok: false, error: String(r.stderr).trim().slice(-300) };
  meta.bgm = { ...meta.bgm, path: PUMPED, unpumped: src };
  return { ok: true };
}

// ── The voice on top: every non-voice sound ducks under the words (integrator, 2026-12-17) ─────────────────────────
// The kit's mix had no ducking: the rebuilt hooks measured the voice only 10–16 dB over their sounds. Like a sidechain
// keyed on the voice, every host sound track (the frame events with the hook scores of frame 1, and this layer) dips
// SFX_DUCK_DB while a word is spoken: in over SFX_ATTACK from the word's start (a hit on the word still lands its
// transient), out over SFX_RELEASE after it, so hits between words play at full level. The music ducks in the pump
// (SPEECH_DUCK_DB, on top of music.mjs's own envelope). Run after sound.mjs; the ducked copy sits beside the original
// (audio_meta keeps the original as `unducked`), so a re-run ducks from the original again.

export const SFX_DUCK_DB = 9;
export const SFX_ATTACK = 0.05;
/** Under a word the sounds' voice range (above SPLIT_HZ) ducks this far, their bass only SFX_DUCK_DB: a hit's punch stays
 *  while its crack never covers the word (Lucas, 2026-12-17: the hook's hit now lands on the payoff word itself). */
export const VOICE_BAND_DUCK_DB = 20;
export const SPLIT_HZ = 220;
/** The voice range is already down this long before each word, so a hit's crack on a word's first instant never covers
 *  it; the bass keeps the word-start attack and lands its transient. */
export const VOICE_BAND_LEAD = 0.07;
export const SFX_RELEASE = 0.2;
/** The host tracks that duck. */
/** A hook's main sound (role `hero`, sound.mjs) is not ducked: the gavel or the coin's landing is a short transient that
 *  must be really audible (Lucas, 2026-12-18); the word it lands on carries on past it, and the other events make room. */
export const DUCKED_ROLES = new Set(['events', 'energy']);

/**
 * The gain per 1/rate s for sound under the voice: 1 in silence, down to −db while a word is spoken (a one-pole duck
 * that starts at the word's start, attack/release time constants). Never above 1. Pure.
 * @param {any} [a]
 * @param {any} [b]
 * @param {any} [c]
 */
export function duckEnvelope({ speech = [], total, rate = ENV_RATE, db = SFX_DUCK_DB, attack = SFX_ATTACK, release = SFX_RELEASE, lead = 0 }) {
  const n = Math.max(1, Math.ceil(total * rate));
  const low = Math.pow(10, -db / 20);
  const on = new Uint8Array(n);
  for (const s of speech) for (let i = Math.max(0, Math.floor((s.start - lead) * rate)); i < Math.min(n, Math.ceil(s.end * rate)); i++) on[i] = 1;
  const out = new Float32Array(n);
  let g = 1;
  const ka = 1 - Math.exp(-1 / (rate * attack));
  const kr = 1 - Math.exp(-1 / (rate * release));
  for (let i = 0; i < n; i++) {
    const want = on[i] ? low : 1;
    g += (want - g) * (want < g ? ka : kr);
    out[i] = Math.min(1, g);
  }
  return out;
}

/** Duck every host sound track of the project at `root` under its voice (after sound.mjs). Returns { ok, ducked[], errors[] }. */
export function duckMix(root, { db = SFX_DUCK_DB } = {}) {
  const metaFile = join(root, 'audio_meta.json');
  const meta = readJson(metaFile, null);
  if (!meta) return { ok: false, ducked: [], errors: ['no audio_meta.json'] };
  const clock = frameClock(root);
  const total = r3(clock.reduce((n, f) => n + f.duration, 0));
  const speech = speechIntervals(clock, meta.voices);
  const env = join(root, 'assets', 'sfx', 'duck-envelope.wav');
  mkdirSync(join(root, 'assets', 'sfx'), { recursive: true });
  writeFileSync(env, envelopeWav(Array.from(duckEnvelope({ speech, total, db }))));
  const envHi = join(root, 'assets', 'sfx', 'duck-envelope-voice-band.wav');
  writeFileSync(envHi, envelopeWav(Array.from(duckEnvelope({ speech, total, db: Math.max(db, VOICE_BAND_DUCK_DB), lead: VOICE_BAND_LEAD }))));
  const ducked = [];
  const errors = [];
  for (const s of meta.sfx ?? []) {
    if (s?.source !== 'host' || !DUCKED_ROLES.has(s.role)) continue;
    const src = s.unducked ?? s.file;
    if (!existsSync(join(root, src))) continue;
    const out = src.replace(/(\.\w+)$/, '.ducked.wav');
    // two bands: the bass under SFX_DUCK_DB, the voice range under VOICE_BAND_DUCK_DB
    const fmt = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
    const r = ffmpeg(['-i', join(root, src), '-i', env, '-i', envHi, '-filter_complex',
      `[1:a]aresample=48000,${fmt}[e];[2:a]aresample=48000,${fmt}[eh];[0:a]${fmt},apad,atrim=0:${total},asplit=2[a][b];` +
      `[a]lowpass=f=${SPLIT_HZ},lowpass=f=${SPLIT_HZ}[lo];[b]highpass=f=${SPLIT_HZ},highpass=f=${SPLIT_HZ}[hi];` +
      `[lo][e]amultiply[lod];[hi][eh]amultiply[hid];[lod][hid]amix=inputs=2:normalize=0,atrim=0:${total}[out]`, '-map', '[out]', join(root, out)]);
    if (r.status !== 0) { errors.push(`duck ${src}: ${String(r.stderr).trim().slice(-200)}`); continue; }
    s.unducked = src;
    s.file = out;
    ducked.push(s.role);
  }
  writeFileSync(metaFile, `${JSON.stringify(meta, null, 1)}\n`);
  return { ok: errors.length === 0, ducked, errors };
}

/** The runtime score module a frame's composition imports. */
export const scoreModule = (S) => `// The energy layer's runtime score for this frame (energy.mjs), written by code: energy.js draws from it.\nexport default ${JSON.stringify(S)};\n`;

/** Plan, measure, write and mix the layer for the project at `root`. */
export async function placeEnergy(root, { browser = true, open = null, speed = SPEED } = {}) {
  const errors = [];
  const warnings = [];
  const clock = frameClock(root);
  if (clock.length < 3) return { ok: true, errors, warnings: ['energy: fewer than 3 frames, no layer'], counts: {}, frames: [] };
  const total = r3(clock.reduce((n, f) => n + f.duration, 0));
  const metaFile = join(root, 'audio_meta.json');
  const meta = readJson(metaFile, { voices: [], sfx: [] });
  const cues = readCues(root, clock);
  const acts = readJson(join(root, ACTS_FILE), null);
  const speech = speechIntervals(clock, meta.voices);

  // the cuts: measured, else the storyboard's shot words
  let cuts = {};
  if (browser) {
    const m = await measureCuts(root, clock, { open }).catch((e) => ({ cuts: {}, skipped: e?.message ?? String(e) }));
    cuts = m.cuts;
    if (m.skipped) warnings.push(`energy: cuts from the storyboard (${m.skipped})`);
  }
  const fromBoard = storyboardCuts(clock);
  for (const id of Object.keys(fromBoard)) if (!cuts[id]) cuts[id] = fromBoard[id];

  // the beat, from the bed before any pump
  let beats = [];
  let bpm = null;
  const bed = meta?.bgm?.unpumped ?? meta?.bgm?.path;
  if (bed && existsSync(join(root, bed))) {
    const x = decodeMono(join(root, bed));
    if (x) ({ beats, bpm } = beatGrid(x, 11025, musicSections(cues, total)));
    else warnings.push('energy: the bed could not be decoded; no beat effects');
  } else warnings.push('energy: no music bed; no beat effects or pump');

  const plan = planEnergy({ clock, cuts, beats, speech, cues, acts, total, speed });
  writeFileSync(join(root, PLAN_FILE), `${JSON.stringify({ total, bpm, beats: beats.length, ...plan }, null, 1)}\n`);
  clock.forEach((f) => { if (!plan.frames[f.id]) rmSync(join(root, FRAME_SCORE(f.id)), { force: true }); });
  for (const [id, S] of Object.entries(plan.frames)) writeFileSync(join(root, FRAME_SCORE(id)), scoreModule(S));

  const { files, problems } = prepareSources(root);
  warnings.push(...problems.map((p) => `energy: ${p}`));
  const mixed = premix(root, plan.sounds, files, total);
  if (mixed.ok) {
    meta.sfx = [...(meta.sfx ?? []).filter((s) => !(s?.source === 'host' && s.role === 'energy')), { frame: 1, file: TRACK, offset_s: 0, duration_s: total, volume: 1, source: 'host', role: 'energy' }];
  } else errors.push(`energy: the mix failed: ${mixed.error}`);
  // the bed: ducked under the voice everywhere, pumped on the beat between the hook and the close
  const pumped = pumpBed(root, meta, plan.pump, total);
  if (!pumped.ok) warnings.push(`energy: the bed is not ducked or pumped (${pumped.error})`);
  writeFileSync(metaFile, `${JSON.stringify(meta, null, 1)}\n`);
  return { ok: errors.length === 0, errors, warnings, counts: soundCounts(plan.sounds), frames: Object.keys(plan.frames), bpm, turns: plan.turns, reset: plan.reset, reveal: plan.reveal, sources: plan.sources };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  placeEnergy(process.cwd(), { browser: !process.argv.includes('--no-browser') })
    .catch((e) => ({ ok: false, errors: [e instanceof Error ? e.message : String(e)], warnings: [] }))
    .then((result) => process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(result.ok ? 0 : 1)));
}
