/**
 * The definition hook's score (Explainers 5.0, iteration 5, Lucas 2026-12-17).
 *
 * Frame 2 is the reel's first picture and its hook. It has two layers, each owned by one party:
 *   - MEANING, the picture: the storyboard designs a scene that makes the definition visible and the
 *     frame builder draws it from the reel's own world, its shots deciding what is in frame;
 *   - ENERGY, the hook layer: code, always on, the same for every reel, so it scales: a camera that
 *     lands and drifts in 3D, a transition into every camera moment, light, particles and rings on
 *     every moment, a colour pop and flash on the peak, depth, and the sound design around it all.
 * The score joins them. One small model call (lib/explainers/hook/planner.ts) reads the scene and the
 * word times and picks the few moments that carry the definition: each on a word, a technique chosen
 * for what it makes the viewer understand, and one peak. Code (this file) times them, checks the hard
 * rules and writes what each layer needs: the moments for the builder (scoreMarkdown), the runtime
 * score for the hook layer (scoreModule, with where on screen each moment happens, measured from the
 * builder's own render) and the hook's sound (scoreSound).
 *
 * Earlier iterations: code drawing the hook from generic moves on concept icons (every hook a
 * flowchart), then the builder alone (the concept clear, the energy gone). Iteration 5 keeps both.
 *
 * No DOM, no imports: the planner, the build, the sample script, hook.js and the tests read it.
 */

const r3 = (n) => Math.round(n * 1000) / 1000;
const FPS = 30;
const snap = (t) => r3(Math.round(t * FPS) / FPS);

/**
 * The techniques. `by` says who carries it out: the builder's picture, the builder's shots, or code's
 * hook camera. `for` is what it is good for: a technique is chosen for what it makes the viewer
 * understand, never for energy (the hook layer adds the energy around every moment).
 */
export const TECHNIQUES = {
  // the camera: the builder's shots change what is in frame, code's hook camera moves within it
  cut_in: { by: 'shots', what: 'cut to a closer shot of one part (code drives the cut in as a snap zoom)', for: 'the voice names a part the viewer must see up close to understand' },
  pull_back: { by: 'shots', what: 'cut or widen from a part to the whole picture (code lands it from closer)', for: 'the voice widens to the whole, or the result needs its context to read' },
  push: { by: 'camera', what: 'a slow push toward one part across a phrase', for: 'attention narrows onto the part the voice is explaining' },
  whip: { by: 'camera', what: 'a fast whip with motion blur into the next view', for: 'a jump: from cause to effect, from before to after, from one place to another' },
  // the picture
  arrive: { by: 'picture', what: 'a thing enters and lands with weight (squash, contact shadow, a hit)', for: 'something comes in to do its job: an input, a request, a piece' },
  pop: { by: 'picture', what: 'a thing appears in place with a small squash', for: 'something comes into being: an output, a result, a new part' },
  split: { by: 'picture', what: 'one thing breaks into parts', for: 'a whole is cut, divided or broken down' },
  combine: { by: 'picture', what: 'parts move together and become one', for: 'pieces are joined, mixed or put together' },
  transform: { by: 'picture', what: 'a thing becomes something else, with a flash', for: 'a change of kind or state: before becomes after' },
  travel: { by: 'picture', what: 'a thing moves from one place to another along a path, with a trail', for: 'something is passed, sent, fed in or carried out' },
  multiply: { by: 'picture', what: 'one becomes many', for: 'scale, repetition, copies, "lots of"' },
  react: { by: 'picture', what: 'a part answers what reached it: lights up, tilts, opens', for: 'cause and effect: the part that is acted on responds' },
  light: { by: 'picture', what: 'a glint or glow passes over one part', for: 'marking the part the voice names, without moving anything' },
  // the peak only
  breath: { by: 'camera', what: 'a held beat of about 0.2 s right before the peak: motion holds, colour dips, sound hushes', for: 'the peak lands harder after a moment of stillness' },
  shake: { by: 'camera', what: 'a short camera shake on the peak', for: 'a payoff that is a physical hit or collision' },
};
export const TECHNIQUE_IDS = Object.keys(TECHNIQUES);
/** The camera changes (one per moment, kept apart). */
export const CAMERA = new Set(['cut_in', 'pull_back', 'push', 'whip']);
/** Only on the peak. */
export const PEAK_ONLY = new Set(['breath', 'shake']);

export const MIN_MOMENTS = 3;
export const MAX_MOMENTS = 6;
/** Two moments closer than this read as one blur of motion. */
export const MIN_GAP = 0.35;
/** Two camera changes closer than this read as a slur of angles. */
export const CAMERA_GAP = 0.6;
/** The opening moment lands within this, so the picture moves before the viewer decides. */
export const OPEN_BY = 0.5;
export const BREATH = 0.2;
/** Most techniques on one moment (the peak may stack one more). */
export const MAX_STACK = 2;
/** Where a moment happens when its render shows no clear motion: the middle of the picture area. */
export const CENTER = { x: 540, y: 1040, r: 260 };

/**
 * The model's score → times on the frame's clock. `raw`: { idea, moments: [{ word, techniques, on,
 * shows, peak }], why } with `word` an index into `words` (−1: the frame's first instant) and `peak`
 * true on the one peak moment. Returns the resolved score and the hard-rule problems (scoreProblems).
 */
export function resolveScore(raw, { words, dur }) {
  const at = (w) => (w === -1 ? 0 : Number.isInteger(w) && words[w] ? snap(words[w].start) : null);
  const moments = (raw.moments ?? []).map((m) => ({
    t: at(m.word),
    word: m.word === -1 ? null : words[m.word]?.text ?? null,
    techniques: [...new Set(m.techniques ?? [])],
    on: m.on ?? '',
    shows: m.shows ?? '',
    peak: m.peak === true,
  }));
  const peak = moments.find((m) => m.peak) ?? null;
  const score = {
    v: 5,
    dur: r3(dur),
    idea: raw.idea ?? '',
    moments,
    peak: peak?.t ?? null,
    breath: peak && peak.techniques.includes('breath') && peak.t != null ? { from: r3(Math.max(0, peak.t - BREATH)), to: peak.t } : null,
    shake: Boolean(peak?.techniques.includes('shake')),
    why: raw.why ?? '',
  };
  return { score, problems: scoreProblems(score, raw, words) };
}

/** The hard rules (breakage, never taste). The planner gets them back once and fixes them. */
export function scoreProblems(S, raw = {}, words = []) {
  const p = [];
  const M = S.moments;
  if (M.length < MIN_MOMENTS || M.length > MAX_MOMENTS) p.push(`${M.length} moments: a definition frame has ${MIN_MOMENTS}–${MAX_MOMENTS}.`);
  M.forEach((m, i) => {
    const n = `moment ${i + 1}`;
    if (m.t == null) p.push(`${n}: word ${raw.moments?.[i]?.word} is not in the word list (−1 for the first instant).`);
    if (!m.techniques.length) p.push(`${n}: no technique.`);
    for (const k of m.techniques) if (!TECHNIQUES[k]) p.push(`${n}: "${k}" is not a technique.`);
    for (const k of m.techniques) if (PEAK_ONLY.has(k) && !m.peak) p.push(`${n}: ${k} belongs to the peak only.`);
    if (m.techniques.length > MAX_STACK + (m.peak ? 1 : 0)) p.push(`${n}: ${m.techniques.length} techniques at once; at most ${MAX_STACK}${m.peak ? ' (3 on the peak)' : ''}.`);
    if (m.techniques.filter((k) => CAMERA.has(k)).length > 1) p.push(`${n}: two camera changes at once.`);
    if (!m.on.trim()) p.push(`${n}: it does not say which part of the picture it happens to.`);
    if (!m.shows.trim()) p.push(`${n}: it does not say what it makes the viewer understand.`);
  });
  const timed = M.filter((m) => m.t != null);
  for (let i = 1; i < timed.length; i++) {
    const gap = timed[i].t - timed[i - 1].t;
    if (gap < 0) p.push(`moments ${i} and ${i + 1} are out of order.`);
    else if (gap < MIN_GAP - 1e-6) p.push(`moments ${i} and ${i + 1} are ${gap.toFixed(2)} s apart: at least ${MIN_GAP} s, or they blur into one.`);
  }
  const cams = timed.filter((m) => m.techniques.some((k) => CAMERA.has(k)));
  for (let i = 1; i < cams.length; i++) {
    const gap = cams[i].t - cams[i - 1].t;
    if (gap < CAMERA_GAP - 1e-6) p.push(`two camera changes ${gap.toFixed(2)} s apart (at ${cams[i - 1].t}s and ${cams[i].t}s): at least ${CAMERA_GAP} s.`);
  }
  if (timed.length && timed[0].t > OPEN_BY + 1e-6) p.push(`the first moment is at ${timed[0].t}s: something happens within ${OPEN_BY} s (word −1 or an early word).`);
  const peaks = M.filter((m) => m.peak);
  if (peaks.length !== 1) p.push('exactly one moment is the peak.');
  else if (M[0]?.peak) p.push('the peak is not the opening moment: it pays the opening off.');
  if (S.breath) {
    const before = timed.filter((m) => m.t < S.breath.to).at(-1);
    if (before && S.breath.from - before.t < MIN_GAP - 1e-6) p.push('the breath before the peak needs room after the moment before it.');
  }
  if (S.peak != null && S.peak > S.dur - 0.25) p.push('the peak sits in the last 0.25 s: it needs a moment to land.');
  if (words.length && raw.moments?.some((m) => Number.isInteger(m.word) && m.word >= words.length)) p.push('a word index past the end of the line.');
  return p;
}

/** The score for the builder, as it reads in its message: its moments and what code does around them. */
export function scoreMarkdown(S) {
  const line = (m, i) => {
    const what = m.techniques.map((k) => `${k} (${TECHNIQUES[k]?.what ?? k}; ${TECHNIQUES[k]?.by === 'picture' ? 'you draw it' : TECHNIQUES[k]?.by === 'shots' ? 'your shots' : 'code'})`).join(' + ');
    return `${i + 1}. at ${m.t}s${m.word ? ` on "${m.word}"` : ' (the first instant)'}${m.peak ? ' — THE PEAK' : ''}: ${what}, on ${m.on}. Shows: ${m.shows}`;
  };
  const lines = [`The frame's idea: ${S.idea}`, '', ...S.moments.map(line), ''];
  if (S.breath) lines.push(`Before the peak (${S.breath.from}–${S.breath.to}s) the picture holds still: nothing new starts moving in that window.`);
  lines.push(`Why: ${S.why}`);
  return lines.join('\n').trim();
}

/**
 * The runtime score the hook layer reads (`assets/frames/<id>.score.js`): the moments with where on
 * screen each happens (`spots`, one { x, y, r } per moment, measured from the builder's render;
 * CENTER when missing), the peak, the breath and the shake, and the `beats` the camera bumps on (the
 * word ticks of scoreSound, so every tick is seen as well as heard).
 * @param {any} S
 * @param {Array<{ x: number, y: number, r: number }>} [spots]
 * @param {number[]} [beats]
 */
export function scoreModule(S, spots = [], beats = []) {
  const moments = S.moments.map((m, i) => ({ t: m.t, techniques: m.techniques, peak: m.peak, at: spots[i] ?? CENTER }));
  return `// The definition hook's runtime score (hook-plan.mjs), written by code: hook.js draws the hook layer from it.\nexport default ${JSON.stringify({ v: S.v, dur: S.dur, peak: S.peak, shake: S.shake, breath: S.breath, moments, beats })};\n`;
}

/** A word worth a micro tick: a content word (3+ letters). */
const contentWord = (w) => w.text.replace(/[^A-Za-z]/g, '').length >= 3;
/** The closest two word ticks sit (s). */
export const TICK_GAP = 0.22;

/**
 * The hook's own sounds, on top of the frame's events (the builder voices what physically happens):
 * the hook sound at 0; a whoosh into every camera moment and a soft click as it lands; a pop or a chime on every moment the
 * builder left unvoiced; a soft tick as each content word nothing else marks lands in the captions (an appearance); a
 * reverse swell into the breath, the hush, the peak's low hit, a bright chime and the sweep's whoosh; the music
 * dropping on the peak. `builder`: the frame's own events ({ t, kind }). Kinds are sound.mjs's.
 * @param {any} S
 * @param {{ builder?: Array<{ t: number, kind: string }>, words?: Array<{ text: string, start: number }> }} [o]
 */
export function scoreSound(S, { builder = [], words = [] } = {}) {
  const ev = [{ t: 0, kind: 'hook' }];
  const near = (t, w = 0.06) => [...builder, ...ev].some((e) => Math.abs(e.t - t) < w);
  for (const m of S.moments) {
    if (m.techniques.some((k) => CAMERA.has(k)) && m.t > 0.1) {
      ev.push({ t: r3(m.t - 0.12), kind: 'whoosh', what: m.techniques.includes('whip') ? 'fast whoosh' : 'short whoosh', gain: 0.8 });
      ev.push({ t: r3(m.t + 0.2), kind: 'click', what: 'soft click as the camera lands', gain: 0.5 });
    }
    // a chime for light (never in the first 0.5 s: frame.md § The first frame opens on no sting)
    if (!m.peak && !near(m.t)) ev.push({ t: m.t, kind: m.t >= OPEN_BY && m.techniques.some((k) => k === 'light' || k === 'react') ? 'sting' : 'pop', gain: 0.7 });
  }
  if (S.peak != null) {
    const end = S.breath ? S.breath.from : S.peak;
    const len = r3(Math.min(1.4, Math.max(0.4, end - 0.3)));
    if (end - len > 0.3) ev.push({ t: r3(end - len), kind: 'swell', dur: len });
    ev.push({ t: S.peak, kind: 'impact', what: S.shake ? 'heavy impact' : 'impact', gain: 1 });
    ev.push({ t: r3(S.peak + 0.03), kind: 'sting', what: 'bright chime', gain: 0.6 });
    ev.push({ t: r3(S.peak + 0.08), kind: 'whoosh', what: 'airy whoosh as the light sweeps', gain: 0.55 });
  }
  let last = -1;
  for (const w of words) {
    const t = snap(w.start);
    const hushed = S.breath && t >= S.breath.from - 0.05 && t < S.breath.to + 0.15;
    if (!contentWord(w) || hushed || t - last < TICK_GAP || near(t, 0.12)) continue;
    ev.push({ t, kind: 'tick', gain: 0.5 });
    last = t;
  }
  ev.sort((a, b) => a.t - b.t);
  return { events: ev, hush: S.breath, music: { drop: S.peak ?? 0, silentBefore: true, onBeat: true } };
}
