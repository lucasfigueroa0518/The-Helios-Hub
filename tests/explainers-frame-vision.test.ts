// The picture net with Jev vision (visual audit 2026-12-01, BUILD-CONTRACT.md § C). Offline: a stubbed Jev
// transport, synthetic grey videos and tiny fixture stills. No paid call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import sharp from 'sharp';

import { FRAME_VISION, FRAME_VISION_BOX_MODEL, FRAME_VISION_FAIL_AT, FRAME_VISION_KINDS, type FrameVisionKind } from '@/lib/explainers/jev/questions/frame-vision';
import {
  findBlips,
  findCuts,
  JEV_IMAGES_HEADER,
  NET_SAMPLING,
  netFindings,
  netFixFrames,
  netFixPrompt,
  netFrames,
  netPass,
  netViolations,
  repeated,
  sampleStills,
  shotTiming,
  storyboardShots,
  visionFails,
  type FrameVisionCall,
  type FrameVisionJev,
  type NetFrame,
  type NetStill,
} from '@/lib/explainers/render/picture';

const SIZE = 64;
const flat = (v: number) => new Uint8Array(SIZE).fill(v);
const video = (frames: Uint8Array[]) => {
  const out = new Uint8Array(frames.length * SIZE);
  frames.forEach((f, i) => out.set(f, i * SIZE));
  return out;
};
const run = (n: number, v: number) => Array.from({ length: n }, () => flat(v));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'frame-vision-'));
const p0 = () => Object.fromEntries(FRAME_VISION_KINDS.map((k) => [k, 0.02])) as Record<FrameVisionKind, number>;

test('findBlips: runs of up to 8 frames between matching neighbours; 9 frames, steady change and cuts are not blips', () => {
  const six = findBlips(video([...run(4, 10), ...run(6, 200), ...run(4, 10)]), SIZE);
  assert.deepEqual(six.map((b) => [b.frame, b.len]), [[4, 6]], 'a 6-frame bleed-through is found (the old scan stopped at 3)');
  assert.deepEqual(findBlips(video([...run(3, 10), ...run(2, 200), ...run(3, 10)]), SIZE).map((b) => b.len), [2]);
  assert.equal(findBlips(video([...run(3, 10), ...run(9, 200), ...run(3, 10)]), SIZE).length, 0, 'nine frames is a shot, not a blip');
  assert.equal(findBlips(video([...run(4, 10), ...run(4, 200)]), SIZE).length, 0, 'a cut that stays is no blip');
  assert.equal(findBlips(video([0, 30, 60, 90, 120, 150, 180].map(flat)), SIZE).length, 0, 'steady change');
  // a shake: a block of pixels swinging back and forth (periods of 6, 8 and 15 frames) is motion, never a blip
  for (const period of [6, 8, 15]) {
    const swing = Array.from({ length: 60 }, (_, f) => {
      const x = Math.round(8 + 6 * Math.sin((2 * Math.PI * f) / period));
      const fr = flat(10);
      for (let k = x; k < x + 16; k++) fr[k] = 200;
      return fr;
    });
    assert.equal(findBlips(video(swing), SIZE).length, 0, `a ${period}-frame shake`);
  }
});

test('findCuts: one-frame changes over a third of the picture, merged when close', () => {
  assert.deepEqual(findCuts(video([...run(30, 10), ...run(30, 200), ...run(30, 10)]), SIZE), [1, 2]);
  assert.deepEqual(findCuts(video(run(20, 10)), SIZE), []);
});

test('shots: storyboard lines timed by `at`, by their cue words in the timing, or not at all', () => {
  const board = ['## Frame 4 — A', '- look: world', '- shots:', '  - wide — the mailbox — at 0s — angle: x', '  - close — the flag — on "the flag" — why: y', '- scene: z', '## Frame 5 — B', '- shots:', '  - medium — two — on "nowhere"'].join('\n');
  const shots = storyboardShots(board);
  assert.equal(shots.get(4)?.length, 2);
  const timing = ['This', 'is', 'the', 'flag.'].map((text, i) => ({ text, start: i, end: i + 0.5 }));
  assert.deepEqual(shotTiming(shots.get(4)![0], timing), { start: 0, cueEnd: null, what: 'wide — the mailbox', next: 0 });
  assert.deepEqual(shotTiming(shots.get(4)![1], timing), { start: 2, cueEnd: 3.5, what: 'close — the flag', next: 3 });
  assert.equal(shotTiming(shots.get(5)![0], timing).start, null, 'a cue the line never says: untimed');
});

const F = (o: Partial<NetFrame> & Pick<NetFrame, 'id' | 'number' | 'start' | 'duration'>): NetFrame => ({ look: 'world', voiceover: 'A line.', codeOwned: false, shots: [], ...o });

test('sampleStills: settle and end of each shot, ±3 frames around every cut, after each cue, blips first, capped per frame', () => {
  const frames = [
    F({ id: '02-define', number: 2, start: 0, duration: 4 }),
    F({ id: '03-handoff', number: 3, start: 4, duration: 2, codeOwned: true }),
    F({ id: '04-analogy', number: 4, start: 6, duration: 6, shots: [{ start: 0, cueEnd: null, what: 'wide' }, { start: 3, cueEnd: 3.5, what: 'close' }] }),
  ];
  const stills = sampleStills(frames, [9], [{ t: 7, frame: 210, len: 4, jump: 0.1, bridge: 0 }]);
  const of = (id: string) => stills.filter((s) => s.frame === id);
  const four = of('04-analogy');
  const near = (t: number, why: string) => four.some((s) => Math.abs(s.local - t) < 0.002 && s.why === why);
  assert.ok(near(3 - 3 / 30, 'before_cut') && near(3 + 3 / 30, 'after_cut'), '±3 frames around the shot cut');
  // the same shot start without a cut in the video is a recompose (a cross-fade): never sampled mid-fade
  const soft = sampleStills(frames, [], []).filter((s) => s.frame === '04-analogy');
  assert.ok(!soft.some((s) => Math.abs(s.local - (3 + 3 / 30)) < 0.002), 'no still in the middle of a recompose');
  assert.ok(soft.some((s) => Math.abs(s.local - (3 + NET_SAMPLING.settle)) < 0.002 && s.why === 'settle'), 'it is seen once it settles');
  assert.ok(near(3 / 30, 'after_cut'), 'and after the frame join');
  assert.ok(of('03-handoff').some((s) => s.why === 'before_cut'), 'the frame before a join gets its last frames');
  assert.ok(near(NET_SAMPLING.settle, 'settle') && near(3 + NET_SAMPLING.settle, 'settle'), 'each shot once it settles');
  assert.ok(near(3 - NET_SAMPLING.endGap, 'end') || near(3 - 3 / 30, 'before_cut'), 'each shot at its end');
  assert.ok(near(3.5 + NET_SAMPLING.cueAfter, 'cue'), 'after the cue words');
  assert.ok(near(1 + 2 / 30, 'blip'), 'the middle of a blip');
  assert.deepEqual(stills.map((s) => s.t), [...stills.map((s) => s.t)].sort((a, b) => a - b), 'in time order');
  // a re-check samples only the fixed frames
  assert.ok(sampleStills(frames, [], [], { only: new Set(['04-analogy']) }).every((s) => s.frame === '04-analogy'));
  // the cap: a frame with many cuts keeps blips and cuts first
  const busy = [F({ id: '05-payoff', number: 5, start: 0, duration: 30, shots: Array.from({ length: 15 }, (_, i) => ({ start: i * 2, cueEnd: i * 2 + 0.5, what: `s${i}` })) })];
  const capped = sampleStills(busy, Array.from({ length: 14 }, (_, i) => (i + 1) * 2), []);
  assert.equal(capped.length, NET_SAMPLING.maxPerFrame);
  assert.ok(capped.every((s) => s.why === 'before_cut' || s.why === 'after_cut'), 'over the cap, the cuts win');
});

test('thresholds are code\'s: a "partly" or "unclear" answer (near the middle) fails', () => {
  for (const k of FRAME_VISION_KINDS) assert.ok(FRAME_VISION_FAIL_AT[k] < 0.5, `${k}: a middle answer fails`);
  assert.deepEqual(visionFails({ ...p0(), ghost: 0.45, floating: 0.39 }), ['ghost']);
  assert.deepEqual(visionFails(p0()), []);
  assert.equal(Object.keys(FRAME_VISION.questions).length, 10, 'nine yes/no kinds and one box');
});

test('findings: code-owned frames and blips on a frame join are flagged, never sent; a second round only for repeats', () => {
  const frames = [F({ id: '03-handoff', number: 3, start: 0, duration: 2, codeOwned: true }), F({ id: '04-analogy', number: 4, start: 2, duration: 6 })];
  const still = (frame: string, local: number, start: number): NetStill => ({ frame, number: frame === '03-handoff' ? 3 : 4, t: start + local, local, why: 'settle', file: `.hyperframes/vision/${frame}.jpg` });
  const found = netFindings(frames, [
    { still: still('03-handoff', 1, 0), p: { ...p0(), ghost: 0.9 } },
    { still: still('04-analogy', 1, 2), p: { ...p0(), subject_covered: 0.5 } },
    { still: still('04-analogy', 2, 2), p: { ...p0(), subject_covered: 0.8 } },
  ], [{ t: 5, frame: 150, len: 3, jump: 0.1, bridge: 0 }, { t: 7.95, frame: 238, len: 2, jump: 0.1, bridge: 0 }]);
  const key = (f: { frame: string; kind: string; fixable: boolean }) => `${f.frame}:${f.kind}:${f.fixable}`;
  assert.deepEqual(found.map(key), ['03-handoff:ghost:false', '04-analogy:subject_covered:true', '04-analogy:blip:true', '04-analogy:blip:false']);
  const covered = found.find((f) => f.kind === 'subject_covered')!;
  assert.deepEqual([covered.p, covered.times, covered.worst?.local], [0.8, [1, 2], 2], 'the worst still is the surest');
  assert.deepEqual(netFixFrames(found).map((f) => [f.id, f.findings.length]), [['04-analogy', 2]]);
  const rules = netViolations(found).map((v) => `${v.rule}@${v.frame}`);
  assert.deepEqual(rules, ['picture:ghost@3', 'picture:subject_covered@4', 'breakage:transient@4', 'breakage:transient@4']);
  assert.match(netViolations(found)[0].detail, /code-owned frame: flagged, never sent to a builder/);
  // round 2: only what the re-check repeats
  const again = [{ ...covered, times: [2] }, { ...covered, kind: 'floating' as const }];
  assert.deepEqual(repeated(found, again).map((f) => f.kind), ['subject_covered']);
  const brief = netFixPrompt({ id: '04-analogy', findings: [{ ...covered, box: { left: 0.2, right: 0.45, top: 0.6, bottom: 0.8 } }] }, 2);
  assert.match(brief, /- 04-analogy: subject covered: part of the shot’s main subject is hidden .*at 1\.00s, 2\.00s; around 20–45% across, 60–80% down; a still: \.hyperframes\/vision\/04-analogy\.jpg/);
  assert.match(brief, /Your last fix did not clear these/);
  assert.match(brief, /Do not run the picture check and do not render: the worker does both\.$/);
  assert.doesNotMatch(netFixPrompt({ id: '04-analogy', findings: [covered] }, 1), /last fix/);
});

test('netPass: one Jev call per still with the image in the state and the images header; a box on the worst; costs recorded', async () => {
  const dir = tmp();
  const jpeg = await sharp({ create: { width: 18, height: 32, channels: 3, background: '#cc3333' } }).jpeg().toBuffer();
  const frames = [F({ id: '02-define', number: 2, start: 0, duration: 2, voiceover: 'The flag goes up.', shots: [{ start: 0, cueEnd: null, what: 'close — the flag' }] }), F({ id: '03-handoff', number: 3, start: 2, duration: 1, codeOwned: true })];
  const calls: { state: Record<string, unknown>; keys: string[]; model?: string; headers?: Record<string, string> }[] = [];
  const jev: FrameVisionJev = {
    async systemOne(request, options) {
      const state = request.state as Record<string, unknown>;
      calls.push({ state, keys: Object.keys(request.questions), model: request.model, headers: options?.headers });
      if ('where' in request.questions) return { model: 'jev-preview-1', usage: { input_tokens: 2500, output_tokens: 0 }, answers: { where: { type: 'box', box: { top: 0.6, bottom: 0.8, left: 0.2, right: 0.45 }, confidence: 0.7 } } } as never;
      const answers = Object.fromEntries(FRAME_VISION_KINDS.map((k) => [k, { type: 'noul', noul: k === 'floating' && state.shot === 'close — the flag' ? 0.55 : 0.03 }]));
      return { model: 'jev-1', usage: { input_tokens: 2500, output_tokens: 0 }, answers } as never;
    },
  };
  const recorded: FrameVisionCall[] = [];
  const pass = await netPass({
    video: path.join(dir, 'video.mp4'),
    projectDir: dir,
    frames,
    jev,
    record: async (c) => {
      recorded.push(c);
    },
    decode: () => ({ gray: video(run(90, 10)), size: SIZE, fps: 30 }),
    extract: async (_v, stills, out) => {
      fs.mkdirSync(out, { recursive: true });
      return stills.map((s) => {
        const file = path.join(out, `${s.frame}-${s.local.toFixed(3)}.jpg`);
        fs.writeFileSync(file, jpeg);
        return { ...s, file };
      });
    },
  });
  const checks = calls.filter((c) => !c.keys.includes('where'));
  assert.ok(checks.length >= 4 && checks.length === pass.stills, 'one call per still');
  for (const c of checks) {
    assert.deepEqual(c.keys, [...FRAME_VISION_KINDS], 'every glaring kind, one question each');
    assert.equal(c.model, undefined, 'the default model (jev-latest)');
    assert.deepEqual(c.headers, { ...JEV_IMAGES_HEADER });
    assert.equal((c.state.image as { type?: string }).type, 'image', 'the still is the image in the state');
  }
  assert.equal(checks.find((c) => c.state.line === 'The flag goes up.')?.state.shot, 'close — the flag');
  const where = calls.filter((c) => c.keys.includes('where'));
  assert.equal(where.length, 1, 'one box, for the one fixable frame that failed');
  assert.equal(where[0].model, FRAME_VISION_BOX_MODEL);
  const floating = pass.findings.find((f) => f.kind === 'floating')!;
  assert.equal(floating.frame, '02-define');
  assert.deepEqual(floating.box, { left: 0.2, right: 0.45, top: 0.6, bottom: 0.8 });
  assert.ok(floating.worst?.file && !path.isAbsolute(floating.worst.file), 'the brief points at a project-relative still');
  assert.equal(recorded.length, calls.length, 'every call is logged and priced');
  assert.ok(recorded.every((c) => c.usd > 0 && c.inputTokens === 2500));
  assert.equal(pass.calls, calls.length);
});

test('netPass: a Jev that fails every call never throws; no Jev is the blip scan alone', async () => {
  const dir = tmp();
  const frames = [F({ id: '04-analogy', number: 4, start: 0, duration: 3 })];
  const decode = () => ({ gray: video([...run(30, 10), ...run(4, 200), ...run(56, 10)]), size: SIZE, fps: 30 });
  const broken: FrameVisionJev = { systemOne: async () => { throw new Error('down'); } };
  const extract = async (_v: string, stills: NetStill[]) => stills.map((s) => ({ ...s, file: path.join(dir, 'x.jpg') }));
  fs.writeFileSync(path.join(dir, 'x.jpg'), 'jpg');
  const failed = await netPass({ video: 'v.mp4', projectDir: dir, frames, jev: broken, record: async () => {}, decode, extract });
  assert.equal(failed.failedCalls, failed.stills);
  assert.deepEqual(failed.findings.map((f) => f.kind), ['blip']);
  const none = await netPass({ video: 'v.mp4', projectDir: dir, frames, jev: null, record: async () => {}, decode });
  assert.deepEqual(none.findings.map((f) => [f.kind, f.fixable, f.len]), [['blip', true, 4]], 'a 4-frame blip feeds the fix triggers');
  assert.equal(none.calls, 0);
});

test('netFrames: shots timed by the built frames\' manifest, then by cue words; code-owned frames marked', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), [
    '## Frame 3 — Hand-off', '- duration: 2s', '- src: compositions/frames/03-handoff.html', '- voiceover: "Let\'s dive in."', '',
    '## Frame 4 — Analogy', '- duration: 6s', '- src: compositions/frames/04-analogy.html', '- look: world', '- voiceover: "The carrier brings the letter."', '- shots:',
    '  - wide — the mailbox — at 0s', '  - close — the letter — on "the letter"', '  - close — the flag — on "flag"', '',
  ].join('\n'));
  fs.mkdirSync(path.join(dir, 'assets', 'timing'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'timing', '04-analogy.json'), JSON.stringify({ words: ['The', 'carrier', 'brings', 'the', 'letter.'].map((text, i) => ({ text, start: i, end: i + 0.4 })) }));
  fs.mkdirSync(path.join(dir, '.hyperframes', 'sequences'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.hyperframes', 'sequences', 'manifest.json'), JSON.stringify({ frames: [{ id: '04-analogy', stills: [{ t: 0.15, shot: 1 }, { t: 2.4, shot: 2 }, { t: 5.97, shot: 3 }] }] }));
  const [three, four] = netFrames(dir);
  assert.deepEqual([three.codeOwned, three.start, four.start, four.codeOwned], [true, 0, 2, false]);
  assert.equal(four.voiceover, 'The carrier brings the letter.');
  assert.deepEqual(four.shots.map((s) => s.start), [0, 2.25, null], 'shot 2 from the manifest (2.40 − 0.15); shot 3 only has the last still and its cue is never said');
  assert.equal(four.shots[1].cueEnd, 4.4, 'the cue words still time the cue still');
});
