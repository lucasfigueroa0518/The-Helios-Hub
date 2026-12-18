// Offline tests for three scene hooks (2026-12-18): Departures, Trading Floor and Server Hall. Plans on their words, the
// hit on the charged words, sounds in the projector's range and all on disk, the plates in the kit, and every frame drawn
// on a stub canvas with only the plan's words. No network, no model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import * as dep from '../explainers/reel-ai-drama/kit/hooks/scenes/departures.js';
import * as srv from '../explainers/reel-ai-drama/kit/hooks/scenes/server_hall.js';
import * as trd from '../explainers/reel-ai-drama/kit/hooks/scenes/trading_floor.js';
import { eventProblems } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { repeats as foleyRepeats, uncovered as foleyUncovered } from '../explainers/reel-ai-drama/kit/hooks/scenes/foley.js';
import { NAMES as DEP_NAMES } from '../lib/reel-ai-drama/hooks/scenes/departures.sounds.mjs';
import { NAMES as SRV_NAMES } from '../lib/reel-ai-drama/hooks/scenes/server_hall.sounds.mjs';
import { NAMES as TRD_NAMES } from '../lib/reel-ai-drama/hooks/scenes/trading_floor.sounds.mjs';
import { namesFor as recordedFor } from '../lib/reel-ai-drama/hooks/scenes/recorded.mjs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const P = hookPlan as any;
type Cue = { t: number; kind: string; src: string; level_db: number; dur?: number };
type Word = { text: string; start: number; end: number };
const ROOT = process.cwd();
const KIT = path.join(ROOT, 'explainers', 'reel-ai-drama', 'kit');
const fileOf = (src: string) => (src.startsWith('assets/kit/') ? path.join(KIT, src.slice('assets/kit/'.length)) : path.join(ROOT, 'explainers', 'design', 'sfx', src.slice('assets/sfx-library/'.length)));

const said = (s: string): Word[] => {
  const w = s.split(' ').map((x) => { const [text, at] = x.split('@'); return { text: text!, start: Number(at), end: 0 }; });
  w.forEach((x, i) => { x.end = (w[i + 1]?.start ?? x.start + 0.35) - 0.02; });
  return w;
};
let serial = 0;
function asset(over: Record<string, unknown> = {}): Any {
  serial += 1;
  return { id: `B${serial}`, kind: 'person_photo', file: `assets/media/B${serial}.jpg`, people: [`Person ${serial}`], flags: ['identity:verified'], width: 2000, height: 1500, face: { x: 0.45, y: 0.25, w: 0.12, h: 0.2 }, shows: 'A person.', ...over };
}
const person = (name: string) => asset({ people: [name] });
const thing = (kind = 'event_photo') => asset({ kind, people: [], flags: [], face: null, shows: 'A thing.' });
const logo = () => asset({ kind: 'logo', people: [], flags: ['logo'], face: null, width: 960, height: 260, regions: { brightness: 0.1 } });
const mediaOf = (list: Any[]) => Object.fromEntries(list.map((m) => [m.id, m]));
const planOf = (choice: Any, media: Any, words: Word[], duration: number) => P.planHook(choice, { media, words, duration, cueAt });
const b = (m: Any, on: string) => ({ asset: m.id, on });

// The demo lines, word for word (render time).
const BAN = said("Claude's@0 maker@0.418 told@0.726 the@0.946 Pentagon@1.078 no,@1.65 and@1.98 Trump@2.09 banned@2.398 it.@2.75");
const anthropic = logo();
const pentagon = thing();
const trump = person('Donald Trump');
const claude = logo();
const BM = mediaOf([anthropic, pentagon, trump, claude]);
const DEP = { id: 'departures', beats: [b(anthropic, "Claude's")], charged: 'banned', labels: [{ text: 'Anthropic', on: "Claude's", for: anthropic.id }, { text: 'Pentagon', on: 'Pentagon' }, { text: 'Friday', on: 'no' }, { text: '5:01 p.m.', on: 'banned' }] };
const SRV = { id: 'server_hall', beats: [b(claude, "Claude's"), b(anthropic, 'maker'), b(pentagon, 'Pentagon'), b(trump, 'Trump')], charged: 'banned', labels: [{ text: 'Claude', on: "Claude's", for: claude.id }, { text: 'Anthropic', on: 'maker', for: anthropic.id }, { text: 'Pentagon', on: 'Pentagon', for: pentagon.id }, { text: 'no', on: 'no' }, { text: 'Trump', on: 'Trump', for: trump.id }] };

const FUND = said('One@0 hedge@0.2 fund@0.45 alone@0.7 bankrolled@1.05 DeepSeek,@1.6 later@2.1 worth@2.4 $50@2.86 billion.@3.2');
const highflyer = logo();
const deepseek = logo();
const FM = mediaOf([highflyer, deepseek]);
const TRD = { id: 'trading_floor', beats: [b(highflyer, 'hedge fund'), b(deepseek, 'DeepSeek')], charged: '$50 billion', labels: [{ text: 'hedge fund', on: 'hedge fund', for: highflyer.id }, { text: 'bankrolled', on: 'bankrolled' }, { text: 'DeepSeek', on: 'DeepSeek', for: deepseek.id }] };

test('all three scenes are built and registered', () => {
  for (const m of [dep, trd, srv]) {
    assert.equal(typeof m.plan, 'function');
    assert.equal(typeof m.score, 'function');
    assert.equal(typeof m.draw, 'function');
  }
});

test('Departures: clock time parsed from a label; rows only from labels; the answer locks on the charged word', () => {
  assert.deepEqual(dep.clockTime('5:01 p.m.'), { label: '5:01', minute: 301 });
  assert.equal(dep.clockTime('Friday'), null);
  const p = planOf(DEP, BM, BAN, 3.264);
  assert.equal(p.tc, 2.398);
  assert.equal(p.answer, 'BANNED');
  assert.equal(p.time, '5:01');
  assert.ok(p.rows.length >= 3 && p.rows.every((r: Any) => r.t < p.tc), 'a row per label, all before the hit');
  assert.ok(p.reports.length === 0, p.reports.join('; '));
});

test('Departures foley: every visual change listed in order, answered within 0.05 s, never by its neighbour\'s sound; every file on disk', () => {
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  for (const p of [planOf(DEP, BM, BAN, 3.264), planOf({ id: 'departures', beats: [b(anthropic, 'Back')], charged: 'trillion', labels: [{ text: 'garage', on: 'garage' }] }, BM, long, 5.6)]) {
    const v = p.visual as { t: number; what: string }[];
    assert.ok(v.length > 0, 'P.visual is non-empty');
    assert.ok(v.every((x, i) => i === 0 || x.t >= v[i - 1]!.t), 'P.visual is in time order');
    assert.ok(v.some((x) => x.t === p.tc), 'the hit is a visual change');
    const s = dep.score(p);
    assert.deepEqual(foleyUncovered(v, s), [], 'every visual change has a sound');
    assert.deepEqual(foleyRepeats(v, s), [], 'neighbouring changes never get the same file');
    for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  }
  for (const n of dep.sfx) assert.ok(fs.existsSync(path.join(KIT, 'hooks', 'sfx', 'cine', `${n}.mp3`)), n);
});

test('Trading Floor: figures read as money; the counter climbs to the charged figure and freezes on it', () => {
  assert.equal(trd.figureText(50e9, 50e9), '$50 BILLION');
  const p = planOf(TRD, FM, FUND, 3.8);
  assert.equal(p.tc, 2.86);
  assert.ok(p.counter && p.counter.final === '$50 BILLION', JSON.stringify(p.counter));
  assert.ok(p.channels[0].t <= 0.12, 'frame 1 is alive');
  assert.ok(p.reports.length === 0, p.reports.join('; '));
  // no invented in-between figures: the digits spin as reels and lock left to right, the last on the hit
  assert.deepEqual(p.counter.head, '$50');
  assert.deepEqual(p.counter.unit, 'BILLION');
  assert.deepEqual(p.counter.spin, [1, 2]);
  assert.equal(p.counter.locks[1], p.tc);
  assert.ok(p.counter.locks[0] < p.tc - 0.15 && p.counter.locks[0] >= p.counter.climbAt);
  // a spoken figure ("a billion") counts the same way, as said
  const BET = said('Microsoft@0 rejected@0.32 Sam@0.92 Altman@1.22 twice,@1.54 then@2.42 bet@2.7 a@3.12 billion.@3.3');
  const q = planOf({ id: 'trading_floor', beats: [b(highflyer, 'Microsoft'), b(deepseek, 'Sam')], charged: 'a billion', labels: [{ text: 'rejected', on: 'rejected' }] }, FM, BET, 3.84);
  assert.equal(q.counter?.final, 'A BILLION');
  assert.equal(q.counter?.locks.at(-1), q.tc);
  assert.equal(q.channels[0].t, 0, 'the first picture is lit on frame 1');
});

test('Server Hall: a picture races up the aisle on each beat word, the breaker drops on the charged word', () => {
  const p = planOf(SRV, BM, BAN, 3.264);
  assert.equal(p.tc, 2.398);
  assert.equal(p.word, 'BANNED');
  assert.ok(p.waves[0].t <= 0.1, 'frame 1 is alive');
  const ts = p.waves.map((w: Any) => w.t);
  assert.ok(ts.every((t: number, i: number) => i === 0 || t > ts[i - 1]) && ts.every((t: number) => t < p.tc));
  assert.ok(p.reports.length === 0, p.reports.join('; '));
});

// ── Sound ───────────────────────────────────────────────────────────────────────────────────────

function checkScore(p: Any, duration: number) {
  const s = P.hookScore(p) as Cue[];
  assert.deepEqual(eventProblems(s, duration), []);
  for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  assert.ok(s.some((c) => Math.abs(c.t - p.tc) < 0.002 && c.src.endsWith('cine/boom.mp3')), 'the hit lands on tc');
  assert.ok(s.length >= 73 && s.length <= 170, `${p.id}: ${s.length} sounds, the projector's range is 73 to 170`);
}

test('the scores sit in the projector\'s range, land on the hit, and every file exists', () => {
  checkScore(planOf(DEP, BM, BAN, 3.264), 3.264);
  checkScore(planOf(TRD, FM, FUND, 3.8), 3.8);
  checkScore(planOf(SRV, BM, BAN, 3.264), 3.264);
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  checkScore(planOf({ id: 'departures', beats: [b(anthropic, 'Back')], charged: 'trillion', labels: [{ text: 'garage', on: 'garage' }] }, BM, long, 5.6), 5.6);
  checkScore(planOf({ id: 'trading_floor', beats: [b(highflyer, 'Back'), b(deepseek, 'garage')], charged: 'trillion' }, FM, long, 5.6), 5.6);
  checkScore(planOf({ id: 'server_hall', beats: [b(claude, 'Back'), b(trump, 'garage')], charged: 'trillion' }, BM, long, 5.6), 5.6);
});

test('the scenes\' sounds are rendered into the cinematic kit, named sc-<id>-*, and listed in CINE_NAMES', () => {
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const [m, names, id] of [[dep, DEP_NAMES, 'departures'], [trd, TRD_NAMES, 'trading_floor'], [srv, SRV_NAMES, 'server_hall']] as const) {
    // the synthesized names are what its sounds file writes; the rest are the scene's recorded sounds (recorded.mjs)
    assert.deepEqual([...m.sfx].filter((n: string) => !n.includes('-rec-')).sort(), [...names].sort(), `${id}: the module's sfx are what its sounds file writes`);
    for (const n of m.sfx.filter((x: string) => x.includes('-rec-'))) assert.ok(recordedFor(id).includes(n), `${n} is one of ${id}'s recorded sounds`);
    for (const n of m.sfx) {
      assert.ok(n.startsWith(`sc-${id}-`), n);
      assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), n);
      assert.ok((P.CINE_NAMES as string[]).includes(n), `${n} in CINE_NAMES`);
    }
  }
});

test('the plates and textures each scene needs are in the kit', () => {
  for (const m of [dep, trd, srv]) {
    for (const n of m.plates) assert.ok(fs.existsSync(path.join(KIT, 'hooks', 'plates', `${n}.webp`)), n);
    for (const n of m.textures) assert.ok(fs.existsSync(path.join(KIT, 'textures', `${n}.png`)), n);
  }
});

// ── Drawing: every frame runs on a stub canvas, and every word drawn comes from the plan ────────────

function stub(texts: string[]) {
  const gradient = { addColorStop() {} };
  let font = '700 40px x';
  const ctx: Any = {
    get font() { return font; },
    set font(v: string) { font = v; },
    measureText(s: string) { const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 40); return { width: String(s).length * px * 0.62 }; },
    fillText(s: string) { texts.push(s); },
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createConicGradient: () => gradient,
    createPattern: () => ({}),
    getImageData: () => { throw new Error('tainted'); },
  };
  return new Proxy(ctx, { get: (t, k) => (k in t ? t[k] : () => undefined), set: (t, k, v) => { t[k] = v; return true; } });
}
const PIC = { naturalWidth: 1600, naturalHeight: 1200, width: 1600, height: 1200 };
function drawAll(m: Any, p: Any, media: Any) {
  const texts: string[] = [];
  const c = stub(texts);
  const R = { media, img: () => PIC, soft: () => PIC, plate: () => PIC, tex: () => PIC, canvas: (_n: string, w = 10, h = 10) => ({ width: w, height: h, getContext: () => stub(texts) }), cached: (_n: string, _w: number, _h: number, paint: Any) => { paint(stub(texts)); return PIC; } };
  for (let t = 0; t < p.duration; t += 1 / 30) m.draw(c, t, p, R);
  return [...new Set(texts)];
}

test('every frame draws, and the only words drawn are the plan\'s', () => {
  // Departures draws one split-flap glyph per cell: letters, digits and the colon; while spinning any glyph shows.
  const dw = drawAll(dep, planOf(DEP, BM, BAN, 3.264), BM);
  assert.ok(dw.every((s) => /^[A-Z0-9:.' ]?$/.test(s)), dw.join('|'));
  const words = (list: string[]) => list.flatMap((s) => s.split(/\s+/)).filter(Boolean);
  const tw = words(drawAll(trd, planOf(TRD, FM, FUND, 3.8), FM));
  const ta = new Set(['HEDGE', 'FUND', 'BANKROLLED', 'DEEPSEEK', '▲', '▼', '$50', 'BILLION', '▲', '◆']);
  // the counter draws only the real figure (its locked characters one by one, then whole); the tape's partial names are
  // the plan's labels; no other number is ever drawn
  assert.ok(tw.every((w) => ta.has(w) || (w.length === 1 && '$50'.includes(w)) || ['HEDGE', 'FUND', 'BANKROLLED', 'DEEPSEEK'].some((x) => x.startsWith(w))), tw.join(' '));
  assert.ok(!tw.some((w) => /\d/.test(w) && w !== '$50' && w !== '5' && w !== '0'), `an invented figure: ${tw.join(' ')}`);
  const sw = words(drawAll(srv, planOf(SRV, BM, BAN, 3.264), BM));
  const sa = ['CLAUDE', 'ANTHROPIC', 'PENTAGON', 'NO', 'TRUMP', 'BANNED'];
  assert.ok(sw.every((w) => sa.some((x) => x.startsWith(w))), sw.join(' '));
});

// ── Foley: every visual change has its own small sound (round 3) ─────────────────────────────────

test('Trading Floor and Server Hall: every visual change is answered by its own sound, neighbours never the same file', () => {
  const BET = said('Microsoft@0 rejected@0.352 Sam@1.012 Altman@1.342 twice,@1.694 then@2.662 bet@2.97 a@3.432 billion.@3.63');
  const altman = person('Sam Altman');
  const bet = thing();
  const ms = logo();
  const TM = mediaOf([ms, altman, bet, highflyer, deepseek]);
  const cases: [Any, Any, Word[], number, Any][] = [
    [TRD, FM, FUND, 3.8, trd],
    [{ id: 'trading_floor', beats: [b(ms, 'Microsoft'), b(altman, 'Sam'), b(bet, 'bet')], charged: 'a billion', labels: [{ text: 'Microsoft', on: 'Microsoft', for: ms.id }, { text: 'rejected', on: 'rejected' }, { text: 'Sam Altman', on: 'Sam', for: altman.id }, { text: 'twice', on: 'twice' }] }, TM, BET, 4.254, trd],
    [SRV, BM, BAN, 3.264, srv],
    [{ id: 'server_hall', beats: [b(highflyer, 'hedge'), b(bet, 'bankrolled'), b(deepseek, 'DeepSeek')], charged: '$50 billion', labels: [{ text: 'hedge fund', on: 'hedge', for: highflyer.id }, { text: 'bankrolled', on: 'bankrolled', for: bet.id }, { text: 'DeepSeek', on: 'DeepSeek', for: deepseek.id }] }, { ...FM, [bet.id]: bet }, FUND, 4.73, srv],
  ];
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const [choice, media, words, duration, m] of cases) {
    const p = planOf(choice, media, words, duration);
    const v = p.visual as { t: number; what: string }[];
    assert.ok(Array.isArray(v) && v.length >= 5, `${p.id}: the visual changes are listed`);
    assert.ok(v.every((x, i) => i === 0 || x.t > v[i - 1].t), `${p.id}: the visual changes are in order`);
    assert.ok(v.some((x) => x.t === p.tc), `${p.id}: the hit is a visual change`);
    const s = m.score(p);
    assert.deepEqual(foleyUncovered(v, s), [], `${p.id}: every visual change has a sound`);
    assert.deepEqual(foleyRepeats(v, s), [], `${p.id}: neighbouring changes never get the same file`);
    for (const n of m.sfx) assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), `${n} is on disk`);
  }
});
