import test from 'node:test';
import assert from 'node:assert/strict';

import {
  alignWords, bareClock, cutsByFrame, cutsFromScores, parseSceneScores, presentInventory, renderClock, renderSpeech, scriptVoices, wordKeys,
  type SceneScore, type Word,
} from '@/lib/reel-ai-drama/render/bare';
import { hookOptions } from '@/lib/reel-ai-drama/hooks/eligibility';
import type { VisualsInventory } from '@/lib/reel-ai-drama/types';

const heardOf = (line: string, from = 0, step = 0.3): Word[] => line.split(' ').map((text, i) => ({ text, start: from + i * step, end: from + i * step + 0.25 }));
/** Scene scores at 30 fps: quiet, with a hard cut (or a dissolve) at each given time. */
function scoresWith(cuts: number[], { dissolve = [] as number[], to = 20 } = {}): SceneScore[] {
  const out: SceneScore[] = [];
  for (let i = 0; i <= to * 30; i++) {
    const t = Math.round((i / 30) * 1000) / 1000;
    let s = 0.002;
    if (cuts.some((c) => Math.abs(c - t) < 1 / 60)) s = 0.4;
    for (const d of dissolve) if (t >= d && t < d + 0.15) s = 0.08 + (t - d);
    out.push({ t, s });
  }
  return out;
}

const SCRIPT = [
  '# SCRIPT — Test', '', '---', '',
  '## L1 — The man (Frame 1)', '', '**Lines:** L1', '', '    Demis Hassabis once fought to break DeepMind free of Google.', '',
  '## L2 — The lab (Frame 2)', '', '**Lines:** L2', '', '    Google had bought his spin-out lab in 2014.', '',
  '## L3 — The call (Frame 3)', '', '    Pichai phoned to say no.', '',
  '## Closing question (Frame 4)', '', '    Should he have taken it?', '',
].join('\n');
const FRAMES = [
  { n: 1, name: 'The man', line_ids: ['L1'], treatment: 'photo', music: 'start' },
  { n: 2, name: 'The lab', line_ids: ['L2'], treatment: 'collage', music: 'hold' },
  { n: 3, name: 'The call', line_ids: ['L3'], treatment: 'photo', music: 'change' },
  { n: 4, name: 'Close', line_ids: [], treatment: 'close', music: 'end' },
];
/** What Whisper heard: "Dennis" for Demis, "3" for free, "spin -out" split. */
const HEARD: Word[] = [
  ...heardOf('Dennis Hassabis once fought to break DeepMind 3 of Google.', 0.02),
  ...heardOf('Google had bought his spin -out lab in 2014.', 3.32),
  ...heardOf('Pichai phoned to say no.', 7.05),
  ...heardOf('Should he have taken it?', 9.6),
];

test('scriptVoices: one voice per frame from the indented blocks', () => {
  const v = scriptVoices(SCRIPT);
  assert.equal(v.get(1), 'Demis Hassabis once fought to break DeepMind free of Google.');
  assert.equal(v.get(4), 'Should he have taken it?');
  assert.equal(v.size, 4);
  assert.deepEqual(wordKeys('spin-out'), ['spin', 'out']);
  assert.deepEqual(wordKeys('$5'), ['5']);
});

test('alignWords: the script\'s text on the heard timing, misheard words included', () => {
  const w = alignWords('Demis Hassabis once fought to break DeepMind free of Google.', HEARD.slice(0, 10));
  assert.equal(w.length, 10);
  assert.equal(w[0]!.text, 'Demis');
  assert.equal(w[0]!.start, HEARD[0]!.start);
  assert.equal(w[7]!.text, 'free');
  assert.equal(w[7]!.start, HEARD[7]!.start, 'a misheard word keeps its heard time');
  // a hyphenated word heard as two takes both parts' span
  const lab = alignWords('Google had bought his spin-out lab in 2014.', heardOf('Google had bought his spin -out lab in 2014.', 3));
  const spin = lab.find((x) => x.text === 'spin-out')!;
  assert.equal(spin.start, 3 + 4 * 0.3);
  assert.equal(spin.end, 3 + 5 * 0.3 + 0.25);
  // a word nothing was heard for shares its neighbours' gap, in order
  const gap = alignWords('one two three four', [{ text: 'one', start: 0, end: 0.2 }, { text: 'four', start: 1, end: 1.2 }]);
  assert.deepEqual(gap.map((x) => x.text), ['one', 'two', 'three', 'four']);
  assert.ok(gap[1]!.start >= 0.2 && gap[2]!.end <= 1 && gap[1]!.end <= gap[2]!.start + 1e-9);
});

test('cutsFromScores: hard cuts at their frame, a dissolve at its start', () => {
  const s = scoresWith([3.2, 7], { dissolve: [9.5] });
  const cuts = cutsFromScores(s);
  assert.ok(cuts.some((c) => Math.abs(c - 3.2) < 0.02));
  assert.ok(cuts.some((c) => Math.abs(c - 7) < 0.02));
  assert.ok(cuts.some((c) => Math.abs(c - 9.5) < 0.02), `dissolve start in ${cuts}`);
  assert.equal(cutsFromScores([{ t: 1, s: 0.1 }]).length, 0, 'below CUT_SCORE is no cut');
});

test('bareClock: each frame from its first word, snapped to the cut just before it', () => {
  const { frames, problems } = bareClock({ frames: FRAMES, voices: scriptVoices(SCRIPT), heard: HEARD, scores: scoresWith([3.2, 7], { dissolve: [9.5] }), duration: 11.5 });
  assert.deepEqual(frames.map((f) => f.n), [1, 2, 3, 4]);
  assert.equal(frames[0]!.start, 0);
  assert.ok(Math.abs(frames[1]!.start - 3.2) < 0.02);
  assert.ok(Math.abs(frames[2]!.start - 7) < 0.02);
  assert.ok(Math.abs(frames[3]!.start - 9.5) < 0.02, 'the close starts where its fade does');
  assert.equal(frames[0]!.end, frames[1]!.start);
  assert.equal(frames[3]!.end, 11.5);
  assert.equal(frames[0]!.words[0]!.text, 'Demis');
  assert.equal(frames[1]!.words.length, 8);
  assert.equal(frames[1]!.id, '02-the-lab');
  assert.deepEqual(problems, []);
});

test('bareClock: a frame with no cut near its first word starts just before it and is reported', () => {
  const { frames, problems } = bareClock({ frames: FRAMES, voices: scriptVoices(SCRIPT), heard: HEARD, scores: scoresWith([3.2]), duration: 11.5 });
  assert.ok(Math.abs(frames[2]!.start - (7.05 - 0.05)) < 1e-6);
  assert.equal(frames[2]!.cut, null);
  assert.equal(problems.length, 2);
  assert.match(problems[0]!, /frame 3 .*no cut/);
});

test('bareClock: a voiceless frame that isn\'t the close is folded into the one before and reported', () => {
  const frames = [FRAMES[0]!, { n: 2, name: 'Silent', line_ids: ['L9'], treatment: 'photo', music: 'hold' }, ...FRAMES.slice(1).map((f) => ({ ...f, n: f.n + 1 }))];
  const voices = new Map([[1, scriptVoices(SCRIPT).get(1)!], [3, scriptVoices(SCRIPT).get(2)!], [4, scriptVoices(SCRIPT).get(3)!], [5, scriptVoices(SCRIPT).get(4)!]]);
  const out = bareClock({ frames, voices, heard: HEARD, scores: scoresWith([3.2, 7], { dissolve: [9.5] }), duration: 11.5 });
  assert.deepEqual(out.frames.map((f) => f.n), [1, 3, 4, 5]);
  assert.match(out.problems[0]!, /frame 2 .*folded into frame 1/);
});

test('renderClock, renderSpeech, cutsByFrame: the stored clock on the 1× render timeline', () => {
  const { frames } = bareClock({ frames: FRAMES, voices: scriptVoices(SCRIPT), heard: HEARD, scores: scoresWith([3.2, 5, 7], { dissolve: [9.5] }), duration: 11.5 });
  const clock = renderClock(frames, 1.1);
  assert.ok(Math.abs(clock[1]!.start - 3.2 * 1.1) < 0.03);
  assert.ok(Math.abs(clock[0]!.duration - frames[0]!.end * 1.1) < 1e-3);
  assert.equal(clock[0]!.words[0]!.start, Math.round(0.02 * 1.1 * 1000) / 1000);
  assert.equal(clock[2]!.fields.music, 'change');
  assert.equal(clock[3]!.fields.treatment, 'close');
  const speech = renderSpeech(clock);
  assert.equal(speech.length, HEARD.length - 1, 'one interval per script word (spin-out was heard as two)');
  assert.ok(Math.abs(speech[10]!.start - 3.32 * 1.1) < 0.01);
  const cuts = cutsByFrame(clock, [5], 1.1);
  assert.ok(Math.abs(cuts['02-the-lab']![0]! - (5 - frames[1]!.start) * 1.1) < 1e-3);
});

test('presentInventory: hook options offer only the pictures that came back', () => {
  const asset = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, kind, file: `media/${id}.jpg`, shows: `${id}`, people: [], flags: [], width: 1600, height: 1200, date_taken: null, date_confidence: 'unknown', ...extra });
  const inventory = {
    assets: [
      asset('V1', 'person_photo', { people: ['Ada'], flags: ['faces:1'] }),
      asset('V2', 'person_photo', { people: ['Bob'], flags: ['faces:1'] }),
      asset('V3', 'logo'),
      asset('V4', 'logo'),
      asset('M1', 'object', { file: 'media/M1.png', made: true }),
    ],
    usable_count: 5, counts: {}, kill: null, usd: 0,
  } as unknown as VisualsInventory;
  const back = presentInventory(inventory, ['V1.jpg', 'V3.jpg', 'notes.txt']);
  assert.deepEqual(back.assets.map((a) => a.id), ['V1', 'V3']);
  const offered = new Set(hookOptions(back, [], 'Ada fought Bob').flatMap((o) => o.assets));
  for (const id of offered) assert.ok(['V1', 'V3'].includes(id), `${id} is not back in media/`);
  const all = new Set(hookOptions(inventory, [], 'Ada fought Bob').flatMap((o) => o.assets));
  assert.ok([...all].some((id) => !['V1', 'V3'].includes(id)), 'the full inventory would have offered a missing picture');
});

test('parseSceneScores: ffmpeg metadata print to { t, s }', () => {
  const text = 'frame:0    pts:0       pts_time:0\nlavfi.scene_score=0.000000\nframe:1    pts:512     pts_time:0.033333\nlavfi.scene_score=0.401000\n';
  assert.deepEqual(parseSceneScores(text), [{ t: 0, s: 0 }, { t: 0.033333, s: 0.401 }]);
});

test('bareClock: a weak peak right at a frame\'s first word is still its cut (two similar pictures); a cut a little after the word counts', () => {
  const scores = scoresWith([3.2], { dissolve: [9.5] }).map((x) => (Math.abs(x.t - 7.3) < 1 / 60 ? { ...x, s: 0.12 } : x));
  const { frames, problems } = bareClock({ frames: FRAMES, voices: scriptVoices(SCRIPT), heard: HEARD, scores, duration: 11.5 });
  assert.ok(Math.abs(frames[2]!.start - 7.3) < 0.02, `frame 3 at ${frames[2]!.start}`);
  assert.deepEqual(problems, []);
  assert.equal(cutsFromScores(scores).some((c) => Math.abs(c - 7.3) < 0.02), false, 'not a cut anywhere else');
});
