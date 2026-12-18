import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  actTurns, arrivals, ARRIVAL_ROTATION, BEAT_EVERY, beatGrid, countTicks, cutsFromDiffs, isCountWord, planEnergy, pumpEnvelope,
  resetTime, RESET_WINDOW, revealTime, SEAM, shotTimes, soundCounts, SPEECH_DUCK_DB, SWELL, UNDER_SPEECH, duckEnvelope, SFX_DUCK_DB,
} from '@/explainers/reel-ai-drama/kit/energy.mjs';
import { energyAt, OUTPUTS } from '@/explainers/reel-ai-drama/kit/energy.js';
import { actsOf } from '@/lib/reel-ai-drama/render/energy';

type W = { text: string; start: number; end: number };
const words = (line: string, from = 0.1, step = 0.3): W[] => line.split(' ').map((text, i) => ({ text, start: from + i * step, end: from + i * step + 0.25 }));

/** A fake reel: a hook, eight story frames of 7 s, the close. */
function fakeClock() {
  const lines = [
    'A boss walked into a war',
    'He crossed the border with five colleagues',
    'They met the minister in Kyiv',
    'The software arrived free of charge',
    'By 2023 it ran most of the targeting',
    'Officials called it a turning point',
    'Then the contracts grew',
    'Ten countries signed on',
    'Nobody asked who decides',
  ];
  const clock: { number: number; id: string; name: string; start: number; duration: number; fields: Record<string, string>; words: W[] }[] = [];
  let at = 0;
  lines.forEach((l, i) => {
    const dur = i === 0 ? 6 : 7;
    clock.push({ number: i + 1, id: `0${i + 1}-f${i + 1}`, name: `f${i + 1}`, start: at, duration: dur, fields: { treatment: 'photo', lines: `L${i + 1}`, music: i === 4 ? 'change' : 'hold', shots: `“${l.split(' ').slice(0, 2).join(' ')}” = a; “${l.split(' ').slice(3, 5).join(' ')}” = b` }, words: words(l) });
    at += dur;
  });
  clock.push({ number: 10, id: '10-close', name: 'close', start: at, duration: 2.5, fields: { treatment: 'close' }, words: [] });
  return clock;
}
const total = (c: ReturnType<typeof fakeClock>) => c.reduce((n, f) => n + f.duration, 0);
const speechOf = (c: ReturnType<typeof fakeClock>) => c.flatMap((f) => f.words.map((w) => ({ start: f.start + w.start, end: f.start + w.end })));
const acts = { rungs: [{ id: 'R1', frame: 1 }, { id: 'R2', frame: 3 }, { id: 'R3', frame: 6 }, { id: 'R4', frame: 8 }], peak_frame: 8, landing_frame: 9 };

test('arrivals: every frame start after the hook and each measured cut, never in frame 1, close ones merged', () => {
  const c = fakeClock();
  const a = arrivals(c, { '02-f2': [2.1, 2.3], '01-f1': [3], '03-f3': [6.95] });
  const ts = a.map((x) => x.t);
  for (const f of c.slice(1)) assert.ok(ts.includes(f.start), `frame ${f.number} start`);
  assert.ok(ts.includes(8.1) && !ts.includes(8.3), 'two cuts 0.2 s apart are one arrival');
  assert.ok(!ts.includes(3), 'no arrival inside the hook');
  assert.ok(!ts.some((t) => Math.abs(t - 19.95) < 1e-6), 'a cut in the last 0.15 s is the next frame’s start');
});

test('shotTimes reads the storyboard’s shot words onto the voice', () => {
  const w = words('He crossed the border with five colleagues');
  assert.deepEqual(shotTimes('“He crossed” = a; “border with” = b', w), [0.1, 1]);
});

test('act turns come from the rungs, else the music cues, else the storyboard; ACT_GAP apart, never in frame 1 or the close', () => {
  const c = fakeClock();
  assert.deepEqual(actTurns(c, { acts }).turns, [13, 34, 48]);
  assert.equal(actTurns(c, { acts }).source, 'rungs');
  const near = { rungs: [{ id: 'a', frame: 1 }, { id: 'b', frame: 7 }, { id: 'c', frame: 8 }], peak_frame: 8, landing_frame: null };
  assert.deepEqual(actTurns(c, { acts: near }).turns, [48], 'the peak’s turn wins inside ACT_GAP');
  const cued = actTurns(c, { cues: { music: [{ t: 27.4, action: 'change' }, { t: 2, action: 'change' }] } });
  assert.deepEqual(cued, { turns: [27], source: 'music cues' }, 'snapped onto the cut; none in the hook');
  assert.deepEqual(actTurns(c, {}), { turns: [27], source: 'storyboard marks' });
});

test('actsOf maps each rung to the frame it starts on', () => {
  const c = fakeClock();
  const draft = { rungs: [{ id: 'R1', purpose: '', lines: [{ id: 'L1' }, { id: 'L2' }] }, { id: 'R2', purpose: '', lines: [{ id: 'L3' }] }, { id: 'R3', purpose: '', lines: [{ id: 'L8' }, { id: 'L9' }] }], peak_rung_id: 'R3', landing_rung_id: 'R2' } as never;
  assert.deepEqual(actsOf(draft, c), { rungs: [{ id: 'R1', frame: 1 }, { id: 'R2', frame: 3 }, { id: 'R3', frame: 8 }], peak_frame: 8, landing_frame: 3 });
});

test('the reset lands at 20–25 s as the viewer sees it, on a cut clear of the turns', () => {
  for (const speed of [1, 1.1]) {
    const [a, b] = RESET_WINDOW.map((x) => x * speed);
    const c = fakeClock();
    const cuts = arrivals(c, {}).map((x) => x.t);
    for (const turns of [[], [20 * speed + 0.3], [22.5 * speed], [a, b]]) {
      const t = resetTime({ cuts, pauses: [21.3, 23.9], turns, speed, total: total(c) });
      assert.ok(t !== null && t >= a - 1e-6 && t <= b + 1e-6, `speed ${speed}, turns ${turns}: reset ${t} in [${a}, ${b}]`);
    }
    const t = resetTime({ cuts: [21 * speed], pauses: [], turns: [], speed, total: 60 });
    assert.equal(t, Math.round(21 * speed * 1000) / 1000, 'a cut in the window is taken');
  }
  assert.equal(resetTime({ cuts: [], pauses: [], turns: [], total: 15 }), null, 'a reel too short has none');
});

test('the reveal: the peak frame, else the music’s return after the designer’s cut', () => {
  const c = fakeClock();
  assert.equal(revealTime(c, { acts }), 48);
  assert.equal(revealTime(c, { cues: { music: [{ t: 0, action: 'start' }, { t: 40, action: 'cut' }, { t: 41.5, action: 'resume' }] } }), 41.5);
});

test('counting numbers tick: digits and number words, not "one"', () => {
  assert.ok(isCountWord('2023') && isCountWord('five') && isCountWord('Ten') && isCountWord('$10'));
  assert.ok(!isCountWord('one') && !isCountWord('someone') && !isCountWord('the'));
  const ticks = countTicks(fakeClock());
  assert.ok(ticks.length >= 6, 'five, 2023, Ten each roll');
  assert.ok(ticks.every((t) => t >= 6), 'none in the hook');
});

test('the plan: sound counts, kinds never repeating on arrivals, the loop seam, speech kept on top', () => {
  const c = fakeClock();
  const T = total(c);
  const beats = Array.from({ length: Math.floor(T / 0.68) }, (_, i) => Math.round(i * 0.68 * 1000) / 1000);
  const plan = planEnergy({ clock: c, cuts: { '03-f3': [3.5] }, beats, speech: speechOf(c), cues: null, acts, total: T, speed: 1.1 });
  const n = soundCounts(plan.sounds);
  assert.equal(n.swell, plan.turns.length + 1, 'a swell into each turn and the reset');
  assert.equal(n.sub, plan.turns.length + 1);
  assert.equal(n.bass, plan.turns.length);
  assert.equal(n.whoosh, 1);
  assert.equal(n.chime, 1);
  assert.equal(n.seam, 1);
  assert.ok(n.arrival >= 6, `arrivals: ${n.arrival}`);
  assert.ok(n.thump >= 3, `beat thumps: ${n.thump}`);
  const arr = plan.sounds.filter((s: { kind: string }) => s.kind === 'arrival').map((s: { src: string }) => s.src);
  for (let i = 1; i < arr.length; i++) assert.notEqual(arr[i], arr[i - 1], 'no arrival kind twice in a row');
  assert.ok(arr.every((s: string) => ARRIVAL_ROTATION.includes(s)));
  // the seam: a swell ending on the reel's last instant, so the loop lands on the 0.00 hit
  const seam = plan.sounds.find((s: { kind: string }) => s.kind === 'seam');
  assert.equal(Math.round((seam.t + seam.dur) * 1000) / 1000, Math.round(T * 1000) / 1000);
  assert.equal(seam.dur, SEAM);
  // a turn's swell ends on the turn
  for (const t of plan.turns) assert.ok(plan.sounds.some((s: { kind: string; t: number }) => s.kind === 'swell' && Math.abs(s.t + SWELL - 0.02 - t) < 0.01));
  // nothing of the layer's in the hook; beats every BEAT_EVERY at most
  assert.ok(plan.sounds.every((s: { t: number; kind: string }) => s.t >= 6 - SWELL || s.kind === 'seam'));
  const thumps = plan.sounds.filter((s: { kind: string }) => s.kind === 'thump').map((s: { t: number }) => s.t);
  for (let i = 1; i < thumps.length; i++) assert.ok(thumps[i] - thumps[i - 1] >= BEAT_EVERY * 0.68 - 0.01);
  // under the voice the voice-band sounds play lower
  const sp = speechOf(c);
  for (const s of plan.sounds.filter((x: { kind: string }) => x.kind === 'arrival')) {
    const spoken = sp.some((w) => s.t + 0.3 >= w.start && s.t - 0.1 <= w.end);
    if (spoken) assert.ok(s.gain <= 0.45 * UNDER_SPEECH + 1e-3);
  }
  // each layer frame has a runtime score; frame 1 and the close have none
  assert.deepEqual(Object.keys(plan.frames), c.slice(1, -1).map((f) => f.id));
  const pre = plan.frames['05-f5'].moments.find((m: { kind: string }) => m.kind === 'preturn');
  assert.ok(pre, 'the frame before a turn builds into it');
});

test('the pump ducks under the voice and on the beat, never lifting the music', () => {
  const speech = [{ start: 1, end: 2 }, { start: 3, end: 3.5 }];
  const env = pumpEnvelope({ beats: [0.5, 1.2, 2.5, 4], from: 0, to: 5, total: 5, speech });
  assert.ok(env.every((v: number) => v <= 1 && v > 0.4), 'the music only ever goes down');
  const at = (t: number) => env[Math.round(t * 200)];
  assert.ok(at(1.8) <= Math.pow(10, -SPEECH_DUCK_DB / 20) + 0.01, 'under the voice, the bed is lower');
  assert.ok(at(0.51) < 0.8 && at(0.85) > 0.95, 'a beat dips and recovers');
  const outside = pumpEnvelope({ beats: [0.5, 6], from: 5, to: 7, total: 8, speech: [{ start: 0, end: 4 }] });
  const o = (t: number) => outside[Math.round(t * 200)];
  assert.ok(o(2) <= Math.pow(10, -SPEECH_DUCK_DB / 20) + 0.01, 'the voice ducks the bed in the hook too');
  assert.ok(Math.abs(o(0.55) - o(0.45)) < 0.02, 'no beat pump outside the layer’s span (the hook, the close)');
  assert.ok(o(4.9) > 0.99, 'the bed comes back after the words');
});

test('every non-voice track ducks under the words, gently, and only goes down', () => {
  const env = duckEnvelope({ speech: [{ start: 1, end: 1.4 }, { start: 1.5, end: 2 }], total: 4 });
  const at = (t: number) => env[Math.round(t * 200)];
  const low = Math.pow(10, -SFX_DUCK_DB / 20);
  assert.ok(env.every((v: number) => v <= 1 && v >= low - 1e-6), 'the gain only ever goes down, never past the duck');
  assert.ok(at(0.9) === 1, 'before the word: full level');
  assert.ok(at(1.01) > 0.75, 'a hit on the word’s first instant still lands its transient');
  assert.ok(at(1.8) < low * 1.2, 'under the words: ducked');
  assert.ok(at(1.45) < 0.6, 'a short gap between words stays ducked');
  assert.ok(at(3) > 0.95, 'between lines, hits play at full level');
  const band = duckEnvelope({ speech: [{ start: 1, end: 1.4 }], total: 4, db: 20, lead: 0.07 });
  assert.ok(band[Math.round(1.01 * 200)]! < 0.4, 'the voice range is already down when the word starts');
});

test('the beat is measured from the bed', () => {
  const rate = 11025;
  const sec = 20;
  const x = new Float32Array(rate * sec);
  const period = 60 / 90;
  for (let t = 0.2; t < sec; t += period) for (let i = 0; i < 400; i++) x[Math.floor(t * rate) + i] = Math.sin(i * 0.3) * Math.exp(-i / 120);
  for (let i = 0; i < x.length; i++) x[i] += 0.002 * Math.sin(i * 0.01);
  const { beats, bpm } = beatGrid(x, rate, [[0, sec]]);
  assert.ok(Math.abs(bpm - 90) < 3, `bpm ${bpm}`);
  assert.ok(beats.length > 20);
  assert.ok(beats.every((b: number) => { const k = (b - 0.2) / period; return Math.abs(k - Math.round(k)) * period < 0.05; }), 'on the clicks');
});

test('cuts are measured jumps in the picture, not motion', () => {
  const s = [0, 0.01, 0.012, 0.3, 0.01, 0.011, 0.02, 0.015, 0.2, 0.01].map((d, i) => ({ t: i / 10, d }));
  assert.deepEqual(cutsFromDiffs(s), [0.3, 0.8]);
});

test('the picture layer never touches the words: it only scales, nudges and lays light, camera never wider than the frame', () => {
  const S = { v: 1, dur: 7, moments: [{ t: 0, kind: 'land' }, { t: 1, kind: 'arrive' }, { t: 2, kind: 'beat' }, { t: 2.5, kind: 'count' }, { t: 3, kind: 'reset' }, { t: 4, kind: 'reveal' }, { t: 5, kind: 'turn' }, { t: 6.4, kind: 'preturn', to: 7 }] };
  for (let t = 0; t < 7; t += 1 / 30) {
    const e = energyAt(t, S);
    assert.deepEqual(Object.keys(e).sort(), [...OUTPUTS].sort());
    assert.ok(e.zoom >= 1 && e.zoom <= 1.08, `zoom ${e.zoom} at ${t}`);
    const margin = ((e.zoom - 1) * 1080) / 2;
    assert.ok(Math.abs(e.dx) <= margin + 1e-9 && Math.abs(e.dy) <= margin + 1e-9, 'a nudge stays inside the zoom’s margin');
    for (const k of ['flash', 'vig', 'sweep', 'glow'] as const) assert.ok(e[k] >= 0 && e[k] <= 0.25, `${k} ${e[k]} stays soft`);
    assert.deepEqual(energyAt(t, S), e, 'a pure function of t');
  }
  // nothing in the runtime can ghost, smear, split or double the picture
  const src = fs.readFileSync('explainers/reel-ai-drama/kit/energy.js', 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const bad of [/blur\(/, /drop-shadow/, /cloneNode/, /mix-blend-mode:\s*difference/, /hue-rotate/, /\.filter\s*=/, /textShadow|text-shadow/]) assert.ok(!bad.test(src), `energy.js uses ${bad}`);
});
