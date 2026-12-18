/**
 * The definition hook (Explainers 5.0, iteration 5, 2026-12-17): frame 2's picture is the custom
 * definition scene (meaning) and code's hook layer wraps it (energy). A director call scores the
 * scene (moments on words, techniques chosen for meaning, one peak), code times and checks the score
 * (hook-plan.mjs), the builder gets it in its message, code measures where each moment happens
 * (spots.ts), and hook.js draws the camera, the accents and the peak around the picture, with the
 * hook's sound on the same moments. Offline: the model is never called.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CAMERA_GAP, CENTER, MIN_GAP, OPEN_BY, TECHNIQUE_IDS, resolveScore, scoreMarkdown, scoreModule, scoreSound } from '../explainers/world-kit/hook-plan.mjs';
import { SCAN, spotFromDiff } from '@/lib/explainers/hook/spots';
import { HOOK_PLANNER_SYSTEM, hookPlannerParams, planHook, scoreFromMessage, type RawHookScore } from '@/lib/explainers/hook/planner';
import { builderMessage } from '@/lib/explainers/render/build';

const WORDS = 'Prompt engineering is writing and improving what you ask an AI, to get better results.'.split(' ').map((text, i) => ({ text, start: i * 0.36, end: i * 0.36 + 0.3 }));
const DUR = 5.4;
const m = (word: number, techniques: string[], o: Record<string, string> = {}) => ({ word, techniques, on: o.on ?? 'the yellow message', shows: o.shows ?? 'what changes', peak: false });
/** The score with moment i as its peak (−1: none). */
const peakAt = (moments: ReturnType<typeof m>[], i: number) => moments.map((x, k) => ({ ...x, peak: k === i }));
const BASE = [m(-1, ['travel']), m(3, ['cut_in', 'pop']), m(11, ['pull_back']), m(13, ['transform', 'breath', 'shake'], { on: 'the grey page', shows: 'the reply now fits' })];
/** A score; `moments` without a peak get their last moment as the peak, `peak` moves it. */
const good = (o: { moments?: ReturnType<typeof m>[]; peak?: number } = {}): RawHookScore => {
  const moments = o.moments ?? BASE;
  return { idea: 'A better request brings back a reply that fits.', moments: peakAt(moments, o.peak ?? moments.length - 1), why: 'test' };
};
const problems = (raw: RawHookScore) => resolveScore(raw, { words: WORDS, dur: DUR }).problems;

test('a good score resolves onto its words, with the peak, its breath and its shake', () => {
  const { score, problems: p } = resolveScore(good(), { words: WORDS, dur: DUR });
  assert.deepEqual(p, []);
  assert.equal(score.moments[0].t, 0);
  assert.equal(score.moments[1].word, 'writing');
  assert.equal(score.peak, Math.round((Math.round(WORDS[13]!.start * 30) / 30) * 1000) / 1000);
  for (const x of score.moments) assert.ok(Math.abs(Math.round(x.t * 30) / 30 - x.t) < 0.001, 'snapped to a frame');
  assert.deepEqual(score.breath, { from: Math.round((score.peak - 0.2) * 1000) / 1000, to: score.peak });
  assert.equal(score.shake, true);
});

test('the hard rules catch breakage, never taste', () => {
  assert.match(problems(good({ moments: BASE.slice(2) })).join(), /2 moments/);
  assert.match(problems(good({ moments: [m(4, ['travel']), ...BASE.slice(1)] })).join(), new RegExp(`within ${OPEN_BY}`));
  // two moments too close, two camera changes too close
  const close = good({ moments: [m(-1, ['travel']), m(3, ['cut_in']), m(4, ['push']), m(4, ['light']), m(13, ['transform'])] });
  const pc = problems(close).join(' ');
  assert.match(pc, new RegExp(`at least ${MIN_GAP} s`));
  assert.match(pc, new RegExp(`at least ${CAMERA_GAP} s`));
  // the peak's techniques stay on the peak, stacks stay small, one camera change per moment
  assert.match(problems(good({ moments: [m(-1, ['travel', 'shake']), ...BASE.slice(1)] })).join(), /peak only/);
  assert.match(problems(good({ moments: [m(-1, ['travel', 'pop', 'light']), ...BASE.slice(1)] })).join(), /at most 2/);
  assert.match(problems(good({ moments: [m(-1, ['cut_in', 'push']), ...BASE.slice(1)] })).join(), /two camera changes at once/);
  // one peak, never the opening; every moment says where and what for; known techniques and words
  assert.match(problems(good({ peak: 0 })).join(), /not the opening/);
  assert.match(problems(good({ peak: -1 })).join(), /exactly one moment is the peak/);
  assert.match(problems(good({ moments: [m(-1, ['travel'], { on: ' ' }), ...BASE.slice(1)] })).join(), /which part/);
  assert.match(problems(good({ moments: [m(-1, ['wiggle']), ...BASE.slice(1)] })).join(), /not a technique/);
  assert.match(problems(good({ moments: [...BASE.slice(0, 3), m(40, ['pop'])] })).join(), /not in the word list/);
});

test('the builder reads its moments, and the hook layer gets times, places and the peak', () => {
  const { score } = resolveScore(good(), { words: WORDS, dur: DUR });
  const md = scoreMarkdown(score);
  assert.match(md, /The frame's idea: A better request/);
  assert.match(md, /at 0s \(the first instant\): travel \(.*you draw it\)/);
  assert.match(md, /on "writing": cut_in \(.*your shots\)/);
  assert.match(md, /THE PEAK: transform \(.*\) \+ breath \(.*; code\)/);
  assert.match(md, /holds still/);
  const mod = scoreModule(score, [{ x: 300, y: 900, r: 200 }]);
  const S = JSON.parse(/export default (.*);/.exec(mod)![1]!);
  assert.equal(S.v, 5);
  assert.deepEqual(S.moments[0].at, { x: 300, y: 900, r: 200 });
  assert.deepEqual(S.moments[1].at, CENTER, 'no spot: the middle of the picture');
  assert.equal(S.moments[3].peak, true);
  assert.ok(!mod.includes('idea'), 'the hook layer gets numbers, not the plan');
});

test('the hook\'s sound: hook at 0, whooshes into camera moments, unvoiced moments heard, ticks, the peak', () => {
  const { score } = resolveScore(good(), { words: WORDS, dur: DUR });
  const { events, hush, music } = scoreSound(score, { builder: [{ t: 0.02, kind: 'whoosh' }], words: WORDS });
  const at = (k: string) => events.filter((e: { kind: string }) => e.kind === k).map((e: { t: number }) => e.t);
  assert.deepEqual(events[0], { t: 0, kind: 'hook' });
  assert.ok(at('whoosh').some((t: number) => Math.abs(t - (score.moments[1]!.t - 0.12)) < 0.002), 'a whoosh into the cut in');
  assert.ok(!at('pop').includes(0), 'the builder already voiced the first instant');
  assert.ok(at('pop').includes(score.moments[1]!.t), 'an unvoiced moment gets a pop');
  assert.ok(at('tick').length >= 3, 'content words tick');
  for (const t of at('tick')) assert.ok(!(t >= score.breath!.from - 0.05 && t < score.breath!.to + 0.15), 'no tick in the hush');
  const swell = events.find((e: { kind: string }) => e.kind === 'swell') as { t: number; dur: number } | undefined;
  assert.ok(swell && Math.abs(swell.t + swell.dur - score.breath!.from) < 0.002, 'the swell ends where the hush starts');
  assert.ok(events.some((e: { kind: string; t: number; what?: string }) => e.kind === 'impact' && e.t === score.peak && e.what === 'heavy impact'));
  assert.ok(at('sting').some((t: number) => t > score.peak!), 'a chime on the peak');
  assert.ok(at('sting').every((t: number) => t >= OPEN_BY), 'no sting in the opening');
  assert.deepEqual(hush, score.breath);
  assert.equal(music.drop, score.peak);
});

test('hook.js: the camera never shows the picture\'s edge, transitions land, the peak pops and shakes', async () => {
  const H = (await import('../explainers/world-kit/hook.js')) as Record<string, any>;
  const { score } = resolveScore(good(), { words: WORDS, dur: DUR });
  const S = JSON.parse(/export default (.*);/.exec(scoreModule(score, [{ x: 300, y: 900, r: 200 }, { x: 540, y: 1200, r: 300 }]))![1]!);
  for (let t = 0; t <= DUR; t += 1 / 30) {
    const c = H.rigAt(t, S);
    assert.ok(c.zoom >= H.BASE_ZOOM - 1e-9, `zoom ${c.zoom} at ${t}`);
    assert.ok(Math.abs(c.dx) <= (c.zoom - 1) * 540 + 1, `offset ${c.dx} past the edge at ${t.toFixed(2)}`);
  }
  const cut = S.moments[1].t;
  assert.ok(H.rigAt(cut + 0.01, S).zoom > H.rigAt(cut + 0.3, S).zoom + 0.08, 'the cut in snaps in and settles');
  assert.ok(H.rigAt(cut + 0.01, S).bx > 3, 'with motion blur');
  assert.ok(H.rigAt(score.peak! + 0.02, S).sat > 1.2, 'the colour pops on the peak');
  assert.ok(H.rigAt(score.breath!.from + 0.1, S).sat < 0.85, 'and dips in the breath');
  assert.ok(Math.hypot(...H.shakeAt(score.peak! + 0.04, S)) > 1);
  const pic = H.hookCamera(score.peak! + 0.05, S, '<g id="picture"/>');
  assert.match(pic, /<g id="picture"\/>(<\/g>)?<g data-hook="accents">.*<circle/);
  assert.match(pic, /feColorMatrix/);
  assert.match(H.hookTilt(1, S), /^perspective\(1800px\) rotateX\(/);
  assert.equal(H.hookCamera(1, null, '<g/>'), '<g/>');
  // trails: the picture a few frames back, under its own ids, only right after a moment
  const draw = (u: number) => `<clipPath id="c"><rect width="${u.toFixed(2)}"/></clipPath><g clip-path="url(#c)"/>`;
  const live = H.hookCamera(cut + 0.03, S, draw);
  assert.match(live, /id="tr2-c"/);
  assert.match(live, /url\(#tr2-c\)/);
  assert.ok(!H.hookCamera(cut + 0.6, S, draw).includes('tr2-'), 'no trails between moments');
  assert.match(H.hookCamera(score.peak! + 0.03, S, draw), /hk-rgb/, 'the colour splits on the peak');
  assert.ok(H.rigAt(score.breath!.to - 0.02, S).vig > 0.25, 'the vignette closes in the breath');
  const B = { ...S, beats: [2] };
  assert.ok(H.rigAt(2.01, B).zoom > H.rigAt(2.01, S).zoom, 'a word tick bumps the camera');
  assert.equal(H.hookTilt(1, null), '');
});

test('spots: where the builder\'s render changes, inside the picture area; the middle without motion', () => {
  const { w, h } = SCAN;
  const a = new Uint8Array(w * h);
  const b = new Uint8Array(w * h);
  for (let y = 40; y < 60; y++) for (let x = 20; x < 40; x++) b[y * w + x] = 200;
  const s = spotFromDiff(a, b);
  assert.ok(Math.abs(s.x - 300) < 20 && Math.abs(s.y - 500) < 20, JSON.stringify(s));
  assert.ok(s.r >= 120 && s.r <= 420);
  assert.deepEqual(spotFromDiff(a, a), CENTER);
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) edge[y * w + x] = 200;
  const e = spotFromDiff(a, edge);
  assert.ok(e.x >= 140 && e.y >= 320, 'kept off the edges and the caption band');
});

test('the composition loads a score only for a frame that has one', async () => {
  const { frameHtml } = await import('../explainers/world-kit/mount.mjs');
  const scored = frameHtml('02-define', 5.4, 'paper', { score: true });
  assert.match(scored, /import\('\.\/assets\/frames\/02-define\.score\.js'\)/);
  assert.match(scored, /hookCamera\(t, SCORE, \(u\) => scene\.draw\(u\), \{ dark: DARK \}\)/);
  assert.match(scored, /const DARK = false;/);
  assert.match(scored, /world\.style\.transform = hookTilt\(t, SCORE\)/);
  const plain = frameHtml('04-analogy', 9, 'paper');
  assert.ok(!plain.includes('.score.js'), 'no request for a missing file');
  assert.match(plain, /const SCORE = null;/);
});

test('the frame builder gets the score in its message', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-msg-'));
  fs.mkdirSync(path.join(dir, '.hyperframes', 'frame-packets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets', 'frames'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.hyperframes', 'frame-packets', '_role.md'), 'role');
  fs.writeFileSync(path.join(dir, '.hyperframes', 'frame-packets', '02-define.md'), 'packet');
  assert.ok(!builderMessage(dir, '02-define').includes('<hook_score'));
  fs.writeFileSync(path.join(dir, 'assets', 'frames', '02-define.score.md'), 'SCORE BODY');
  const msg = builderMessage(dir, '02-define');
  assert.match(msg, /<hook_score path="assets\/frames\/02-define\.score\.md">\nSCORE BODY/);
  assert.match(msg, /your hook score/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the director: cached rules, the technique list, the reel\'s facts last; one fix round on problems', async () => {
  const facts = { term: 'prompt engineering', line: WORDS.map((w) => w.text).join(' '), words: WORDS, frameBrief: '- scene: a message goes into a screen', dur: DUR };
  const p = hookPlannerParams(facts, 'claude-x');
  const sys = p.system as Array<{ cache_control?: unknown; text: string }>;
  assert.ok(sys[0]!.cache_control, 'system is cached');
  for (const id of TECHNIQUE_IDS) assert.ok(sys[0]!.text.includes(`- ${id} (`), id);
  assert.ok(!/station|flowchart/i.test(HOOK_PLANNER_SYSTEM));
  const user = String(p.messages[0]!.content);
  assert.match(user, /3: writing \(1\.08s\)/);
  assert.match(user, /a message goes into a screen/);
  const schema = (p.output_config.format.schema as { properties: { moments: { items: { properties: { techniques: { items: { enum: string[] } } } } } } });
  assert.deepEqual(schema.properties.moments.items.properties.techniques.items.enum, TECHNIQUE_IDS);

  const reply = (raw: RawHookScore) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(raw) }], usage: {} });
  assert.equal(scoreFromMessage(reply(good()) as never).moments[3]!.peak, true);
  const sent: unknown[] = [];
  const replies = [reply(good({ peak: 0 })), reply(good())];
  const client = { messages: { create: async (x: unknown) => { sent.push(x); return replies.shift(); } } };
  const r = await planHook(facts, 'claude-x', { client: client as never });
  assert.equal(sent.length, 2, 'one fix round');
  assert.deepEqual(r.problems, []);
  const fix = (sent[1] as { messages: { role: string; content: string }[] }).messages;
  assert.equal(fix.length, 3);
  assert.match(fix[2]!.content, /not the opening/);
});

test('layer.mjs: every frame\'s score from its own events and shots, a peak on its payoff', async () => {
  const L = (await import('../explainers/world-kit/layer.mjs')) as Record<string, any>;
  const events = [
    { t: 0.5, kind: 'pop' }, { t: 0.6, kind: 'impact' }, // closer than MIN_GAP: the stronger stays
    { t: 2, kind: 'foley', what: 'paper' }, // not a hit
    { t: 3, kind: 'sting' }, { t: 4.2, kind: 'pop' },
  ];
  const S = L.frameScore(events, [{ at: 0, kind: 'wide' }, { at: 1.5, kind: 'close' }, { at: 4.25, kind: 'wide' }], 6);
  assert.deepEqual(S.moments.map((m: { t: number }) => m.t), [0.6, 1.5, 3, 4.2]);
  assert.deepEqual(S.moments[1].techniques, ['cut_in']);
  assert.deepEqual(S.moments[3].techniques, ['pop', 'pull_back'], 'a shot change on a hit rides it');
  assert.equal(S.peak, 0.6, 'the last impact is the peak');
  const noImpact = L.frameScore([{ t: 1, kind: 'sting' }, { t: 3, kind: 'pop' }, { t: 5, kind: 'pop' }, { t: 5.6, kind: 'sting' }], [], 6);
  assert.equal(noImpact.peak, 5, 'without one: the last strongest hit after the first 40%');
  assert.ok(noImpact.breath && noImpact.shake);
  assert.equal(L.frameScore([], [], 4).moments.length, 0);
  // spots: the motion-weighted centre of the next 0.35 s; the middle without motion
  const curve = Array(60).fill(0), where = Array(60).fill(null);
  for (let i = 31; i < 40; i++) { curve[i] = 400; where[i] = [300, 800, 100]; }
  assert.deepEqual(L.spotAt({ fps: 30, curve, where }, 1), { x: 300, y: 800, r: 140 });
  assert.deepEqual(L.spotAt({ fps: 30, curve, where }, 0.2), CENTER);
  // the layer's sounds: sound.mjs kinds only; the hook sound is the finish's
  const evs = L.layerEvents({ events: [{ t: 0, kind: 'hook' }, { t: 1, kind: 'swell', dur: 0.6 }, { t: 2, kind: 'tick' }] });
  assert.deepEqual(evs.map((e: { kind: string }) => e.kind), ['whoosh', 'tick']);
  assert.ok(!('dur' in evs[0]), 'dur is only for foley');
});

test('a frame with the layer: the layer owns the punches', async () => {
  const { frameHtml } = (await import('../explainers/world-kit/mount.mjs')) as { frameHtml: (...a: unknown[]) => string };
  const html = frameHtml('04-analogy', 5, 'paper', { score: true });
  assert.match(html, /setEventHits\(SCORE \? \[\] : HITS\)/);
});

test('hits vary: most are particles, none twice in a row, the ring rare', async () => {
  const H = (await import('../explainers/world-kit/hook.js')) as Record<string, any>;
  for (const dur of [3.2, 5, 7.7, 9.1]) {
    const S = { dur, moments: Array.from({ length: 8 }, (_, i) => ({ t: 0.3 + i * 0.6, techniques: ['arrive'], at: { x: 540, y: 900, r: 200 } })) };
    const k = H.hitKinds(S);
    for (let i = 1; i < k.length; i++) assert.notEqual(k[i], k[i - 1]);
    assert.ok(k.filter((x: string) => x === 'ring').length <= 2, k.join(' '));
    assert.ok(new Set(k).size >= 5);
  }
});

test('words stay sharp: trails carry no text; blur and split draw the words again over it', async () => {
  const H = (await import('../explainers/world-kit/hook.js')) as Record<string, any>;
  const S = { dur: 4, peak: 3, moments: [{ t: 1, techniques: ['arrive', 'cut_in'], at: { x: 540, y: 900, r: 200 } }, { t: 3, peak: true, techniques: ['arrive'], at: { x: 540, y: 900, r: 200 } }] };
  const out = H.hookCamera(1.05, S, () => '<rect/><text>hi</text>');
  assert.match(out, /class="hk-notext"/);
  assert.match(out, /class="hk-onlytext"/);
  assert.match(out, /\.hk-notext :is\(text,\[data-k="text"\]\)\{visibility:hidden\}/);
  const calm = H.hookCamera(2.2, S, () => '<rect/><text>hi</text>');
  assert.doesNotMatch(calm, /hk-onlytext/, 'no copy when nothing smears');
});

test('faceArt: true perspective at an angle, nothing from behind', async () => {
  const L = (await import('../explainers/world-kit/lens.js')) as Record<string, any>;
  const P = L.lens({ pos: [-80, -120, 60], target: [0, 0, 40], fov: 40 });
  const art = '<text>hi</text>';
  const front = L.faceArt(P, [-26, 0, 60], [52, 0, 0], [0, 0, -32], art);
  assert.ok((front.match(/<clipPath/g) ?? []).length > 1, 'an angled screen is laid in pieces');
  const square = L.faceArt(L.lens({ pos: [0, -2000, 44], target: [0, 0, 44], fov: 4 }), [-26, 0, 60], [52, 0, 0], [0, 0, -32], art);
  assert.equal((square.match(/<clipPath/g) ?? []).length, 1, 'square on and far: one piece');
  assert.equal(L.faceArt(P, [26, 0, 60], [-52, 0, 0], [0, 0, -32], art), '', 'seen from behind: no art');
});

test('a screen faces its reader', async () => {
  const { screenReaderProblems } = (await import('../explainers/world-kit/try.mjs')) as Record<string, any>;
  const screen = (readY: number) => ({ laptop: [{ origin: [-26, 0, 60], U: [52, 0, 0], V: [0, 0, -32], read: [0, readY, 0] }] });
  assert.match(screenReaderProblems(screen(-1), {})[0], /readBy/);
  // the critter behind a screen that faces the camera (token, 2026-12-17)
  const behind = screenReaderProblems(screen(-1), { layout: { laptop: { readBy: 'asker' }, asker: { at: [0, 30, 0], face: 'front' } } });
  assert.match(behind[0], /faces the front/);
  // turned to the critter: fine; over the shoulder: fine
  assert.deepEqual(screenReaderProblems(screen(1), { layout: { laptop: { readBy: 'asker' }, asker: { at: [0, 30, 0], face: 'front' } } }), []);
  assert.deepEqual(screenReaderProblems(screen(-1), { layout: { laptop: { readBy: 'asker' }, asker: { at: [0, -40, 0], face: 'back' } } }), []);
  assert.deepEqual(screenReaderProblems(screen(-1), { layout: { laptop: { readBy: 'viewer' } } }), []);
  assert.match(screenReaderProblems(screen(1), { layout: { laptop: { readBy: 'viewer' } } })[0], /front of the set/);
});

test('video mode: no flash, sheen, bokeh, blur or split over a video with burned-in words', async () => {
  const H = await import('../explainers/world-kit/hook.js');
  const S = { peak: 1, moments: [{ t: 1, techniques: ['arrive'], at: { x: 540, y: 1200, r: 120 }, peak: true }] } as never;
  const full = H.hookCamera(1.02, S, '', {});
  const vid = H.hookCamera(1.02, S, '', { video: true });
  assert.match(full, /width="1080" height="1920" fill="#[0-9A-Fa-f]{6}" opacity="0\.\d+"\/>$/, 'the editable layer flashes on the peak');
  assert.ok(!/url\(#hk-(rgb|mb|fg)\)|rotate\(20 /.test(vid), 'video mode applies no split, blur, bokeh or sheen');
  assert.ok(!/fill="#[0-9A-Fa-f]{6}" opacity="0\.\d+"\/>$/.test(vid), 'video mode has no full-frame flash');
  assert.match(vid, /data-hook="accents"/, 'the accents stay');
});

test('remaster source: a not-posted folder and a frame drawing another ground than its storyboard row are refused', async () => {
  const { NOT_POSTED_MARK, remasterSourceProblems } = await import('@/lib/explainers/remaster-source');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remaster-src-'));
  const row = (n: number, id: string, ground: string) => `## Frame ${n} — x\n\n- duration: 4s\n- src: compositions/frames/${id}.html\n- ground: ${ground}\n`;
  fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), `# Storyboard\n\n${row(5, '05-payoff', 'paper')}\n${row(6, '06-example', 'stage')}`);
  fs.mkdirSync(path.join(dir, 'assets', 'frames'), { recursive: true });
  const mod = (ground: string) => `export default { ground: '${ground}', draw: () => '' };\n`;
  fs.writeFileSync(path.join(dir, 'assets', 'frames', '05-payoff.js'), mod('paper'));
  // night is the stage's old name: the same ground
  fs.writeFileSync(path.join(dir, 'assets', 'frames', '06-example.js'), mod('night'));
  assert.deepEqual(await remasterSourceProblems(dir), []);
  // b0b562f6 (2026-12-17): an undone revision left frame 6 on the light room ground under the stage's white captions
  // (a second folder: ESM caches a module by its URL)
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'remaster-src-'));
  fs.cpSync(dir, dir2, { recursive: true });
  fs.writeFileSync(path.join(dir2, 'assets', 'frames', '06-example.js'), mod('room'));
  fs.writeFileSync(path.join(dir2, NOT_POSTED_MARK), 'x\n');
  const problems = await remasterSourceProblems(dir2);
  assert.equal(problems.length, 2, problems.join(' | '));
  assert.match(problems[0]!, /not-the-posted-folder/);
  assert.match(problems[1]!, /06-example\.js draws ground "room" but the storyboard says "stage"/);
});
