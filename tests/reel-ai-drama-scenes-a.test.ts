// Offline tests for three scene hooks (2026-12-18): Fight Night, Courtroom and Boardroom. Plans on their words, the hit on
// the charged words, sounds in the projector's range and all on disk, the plates in the kit, and every frame drawn on a stub
// canvas with only the plan's words. No network, no model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import * as board from '../explainers/reel-ai-drama/kit/hooks/scenes/boardroom.js';
import * as court from '../explainers/reel-ai-drama/kit/hooks/scenes/courtroom.js';
import * as fight from '../explainers/reel-ai-drama/kit/hooks/scenes/fight_night.js';
import { eventProblems } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { BOARDROOM_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/boardroom.sounds.mjs';
import { COURTROOM_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/courtroom.sounds.mjs';
import { FIGHT_NIGHT_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/fight_night.sounds.mjs';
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
  return { id: `A${serial}`, kind: 'person_photo', file: `assets/media/A${serial}.jpg`, people: [`Person ${serial}`], flags: ['identity:verified'], width: 2000, height: 1500, face: { x: 0.45, y: 0.25, w: 0.12, h: 0.2 }, shows: 'A person.', ...over };
}
const person = (name: string) => asset({ people: [name] });
const thing = (kind = 'document') => asset({ kind, people: [], flags: [], face: null, shows: 'A thing.' });
const logo = () => asset({ kind: 'logo', people: [], flags: ['logo'], face: null, width: 960, height: 260, regions: { brightness: 0.1 } });
const mediaOf = (list: Any[]) => Object.fromEntries(list.map((m) => [m.id, m]));
const planOf = (choice: Any, media: Any, words: Word[], duration: number) => P.planHook(choice, { media, words, duration, cueAt });
const b = (m: Any, on: string) => ({ asset: m.id, on });

// The three demo lines, word for word.
const DEMIS = said('Demis@0 Hassabis@0.374 once@0.88 fought@1.254 to@1.562 break@1.694 DeepMind@1.914 free@2.42 of@2.684 Google.@2.97');
const hassabis = person('Demis Hassabis');
const google = logo();
const deepmind = logo();
const FM = mediaOf([hassabis, google, deepmind]);
const FIGHT = { id: 'fight_night', beats: [b(hassabis, 'Hassabis'), b(google, 'fought'), b(deepmind, 'DeepMind')], charged: 'free', labels: [] };

const MUSK = said('Elon@0 Musk@0.22 asked@0.594 to@0.968 run@1.122 OpenAI,@1.32 years@2.178 before@2.574 suing@2.882 it.@3.256');
const musk = person('Elon Musk');
const email = thing();
const openai = logo();
const chart = thing();
const CM = mediaOf([musk, email, openai, chart]);
const COURT = { id: 'courtroom', beats: [b(musk, 'Musk'), b(email, 'asked'), b(openai, 'OpenAI'), b(chart, 'years')], charged: 'suing', labels: [] };

const ILYA = said('Ilya@0 Sutskever@0.264 fired@0.792 Sam@1.276 Altman,@1.562 then@2.068 regretted@2.376 it@2.882 within@2.992 days.@3.19');
const board1 = thing('event_photo');
const altman = person('Sam Altman');
const BM = mediaOf([board1, altman]);
const BOARD = { id: 'boardroom', beats: [b(board1, 'Sutskever'), b(altman, 'Sam Altman')], charged: 'regretted', labels: [{ text: 'chief scientist', on: 'Sutskever', for: board1.id }, { text: "OpenAI's board", on: 'fired' }] };

test('all three scenes are built and registered', () => {
  for (const m of [fight, court, board]) {
    assert.equal(typeof m.plan, 'function');
    assert.equal(typeof m.score, 'function');
    assert.equal(typeof m.draw, 'function');
  }
});

test('Fight Night: screens power on alternately on their words, frame 1 alive, the bell on the charged word', () => {
  const p = planOf(FIGHT, FM, DEMIS, 3.556);
  assert.equal(p.tc, 2.42);
  assert.equal(p.hit.word, 'FREE');
  assert.ok(p.reports.length === 0, p.reports.join('; '));
  const keys = p.keys.map((k: Any) => k.t);
  assert.ok(keys.every((t: number, i: number) => i === 0 || t >= keys[i - 1]), 'camera keys in time order');
});

test('Courtroom: exhibits lettered on their words, the first by 0.17 s, the gavel on the charged word', () => {
  const p = planOf(COURT, CM, MUSK, 3.52);
  assert.equal(p.tc, 2.882);
  assert.equal(p.hit.word, 'SUING');
  assert.ok(p.reports.length === 0, p.reports.join('; '));
});

test('Boardroom: plates light near to far on their words, the head plate last, the hit on the charged word', () => {
  const p = planOf(BOARD, BM, ILYA, 4.034);
  assert.equal(p.tc, 2.376);
  assert.equal(p.hit.word, 'REGRETTED');
  assert.deepEqual(p.named.map((n: Any) => n.plate), ['L7', 'R6', 'head']);
  assert.deepEqual(p.named.map((n: Any) => n.text), ['CHIEF SCIENTIST', "OPENAI'S BOARD", 'SAM ALTMAN']);
  assert.ok(p.named[0].t <= 0.17, 'frame 1 is alive');
  assert.equal(p.named[1].t, 0.792);
  assert.ok(p.glints.length > 0 && p.glints.every((g: Any) => g.t < p.named[2].t), 'the light runs to the head before it lights');
});

test('Boardroom foley: every visual change listed in order, answered within 0.05 s, never by its neighbour\'s sound; every file on disk', async () => {
  const { uncovered, repeats } = await import('../explainers/reel-ai-drama/kit/hooks/scenes/foley.js');
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  for (const p of [planOf(BOARD, BM, ILYA, 4.034), planOf({ id: 'boardroom', beats: [b(board1, 'Back'), b(altman, 'garage')], charged: 'trillion' }, BM, long, 5.6)]) {
    const v = p.visual as { t: number; what: string }[];
    assert.ok(v.length > 0, 'P.visual is non-empty');
    assert.ok(v.every((x, i) => i === 0 || x.t >= v[i - 1]!.t), 'P.visual is in time order');
    assert.ok(v.some((x) => x.t === p.tc), 'the hit is a visual change');
    const s = board.score(p);
    assert.deepEqual(uncovered(v, s), [], 'every visual change has a sound');
    assert.deepEqual(repeats(v, s), [], 'neighbouring changes never get the same file');
    for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  }
  for (const n of board.sfx) assert.ok(fs.existsSync(path.join(KIT, 'hooks', 'sfx', 'cine', `${n}.mp3`)), n);
});

// ── Sound ───────────────────────────────────────────────────────────────────────────────────────

function checkScore(p: Any, duration: number) {
  const s = P.hookScore(p) as Cue[];
  assert.deepEqual(eventProblems(s, duration), []);
  for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  assert.ok(s.some((c) => Math.abs(c.t - p.tc) < 0.002 && c.src.endsWith('cine/boom.mp3')), 'the hit lands on tc');
  assert.ok(s.length >= 73 && s.length <= 170, `${p.id}: ${s.length} sounds, the projector's range is 73 to 170`);
  return s;
}

test('the scores sit in the projector\'s range, land on the hit, and every file exists', () => {
  checkScore(planOf(FIGHT, FM, DEMIS, 3.556), 3.556);
  checkScore(planOf(COURT, CM, MUSK, 3.52), 3.52);
  checkScore(planOf(BOARD, BM, ILYA, 4.034), 4.034);
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  checkScore(planOf({ id: 'fight_night', beats: [b(hassabis, 'Back'), b(google, 'garage')], charged: 'trillion' }, FM, long, 5.6), 5.6);
  checkScore(planOf({ id: 'courtroom', beats: [b(musk, 'Back'), b(openai, 'garage')], charged: 'trillion' }, CM, long, 5.6), 5.6);
  checkScore(planOf({ id: 'boardroom', beats: [b(board1, 'Back'), b(altman, 'garage')], charged: 'trillion' }, BM, long, 5.6), 5.6);
});

test('the scenes\' sounds are rendered into the cinematic kit, named sc-<id>-*, and listed in CINE_NAMES', () => {
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const [m, names, id] of [[fight, FIGHT_NIGHT_SFX_NAMES, 'fight_night'], [court, COURTROOM_SFX_NAMES, 'courtroom'], [board, BOARDROOM_SFX_NAMES, 'boardroom']] as const) {
    // the synthesized names are what its sounds file writes; the rest are the scene's recorded sounds (recorded.mjs)
    assert.deepEqual([...m.sfx].filter((n: string) => !n.includes('-rec-')).sort(), [...names].map((n) => (n.startsWith('sc-') ? n : `sc-${id}-${n}`)).sort(), `${id}: the module's sfx are what its sounds file writes`);
    for (const n of m.sfx.filter((x: string) => x.includes('-rec-'))) assert.ok(recordedFor(id).includes(n), `${n} is one of ${id}'s recorded sounds`);
    for (const n of m.sfx) {
      assert.ok(n.startsWith(`sc-${id}-`), n);
      assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), n);
      assert.ok((P.CINE_NAMES as string[]).includes(n), `${n} in CINE_NAMES`);
    }
  }
});

test('the plates and textures each scene needs are in the kit', () => {
  for (const m of [fight, court, board]) {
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
  return [...new Set(texts)].flatMap((s) => s.split(/\s+/)).filter(Boolean);
}

test('every frame draws, and the only words drawn are the plan\'s', () => {
  const allowed = (extra: string[]) => new Set(extra.flatMap((s) => s.split(/\s+/)));
  const fw = drawAll(fight, planOf(FIGHT, FM, DEMIS, 3.556), FM);
  const fa = allowed(['DEMIS HASSABIS', 'FREE']);
  assert.ok(fw.every((w) => fa.has(w)), fw.join(' '));
  const cw = drawAll(court, planOf(COURT, CM, MUSK, 3.52), CM);
  const ca = allowed(['ELON MUSK', 'SUING', 'EXHIBIT', 'A', 'B', 'C', 'D']);
  assert.ok(cw.every((w) => ca.has(w)), cw.join(' '));
  const bw = drawAll(board, planOf(BOARD, BM, ILYA, 4.034), BM);
  const ba = allowed(['CHIEF SCIENTIST', "OPENAI'S BOARD", 'SAM ALTMAN', 'REGRETTED']);
  assert.ok(bw.every((w) => ba.has(w)), bw.join(' '));
});

// ── Foley: every visual change has its own sound (round 3, 2026-12-18) ─────────────────────────────

test('Fight Night and Courtroom: every visual change is listed in order, answered within 0.05 s, never by the same sound as its neighbour', async () => {
  const { uncovered, repeats } = await import('../explainers/reel-ai-drama/kit/hooks/scenes/foley.js');
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  const cases: [Any, Any][] = [
    [fight, planOf(FIGHT, FM, DEMIS, 3.556)],
    [court, planOf(COURT, CM, MUSK, 3.52)],
    [fight, planOf({ id: 'fight_night', beats: [b(hassabis, 'Back'), b(google, 'garage')], charged: 'trillion' }, FM, long, 5.6)],
    [court, planOf({ id: 'courtroom', beats: [b(musk, 'Back'), b(openai, 'garage')], charged: 'trillion', labels: [{ text: 'the email', on: 'just' }] }, CM, long, 5.6)],
  ];
  for (const [m, p] of cases) {
    assert.ok(p.visual.length > 0, `${p.id}: P.visual is listed`);
    assert.ok(p.visual.every((v: Any, i: number) => i === 0 || v.t > p.visual[i - 1].t), `${p.id}: P.visual in time order`);
    assert.ok(p.visual.some((v: Any) => Math.abs(v.t - p.tc) < 0.002), `${p.id}: the hit is a visual change`);
    const s = m.score(p);
    assert.deepEqual(uncovered(p.visual, s), [], `${p.id}: every visual change has a sound`);
    assert.deepEqual(repeats(p.visual, s), [], `${p.id}: neighbouring changes sound different`);
    for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  }
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const n of [...fight.sfx, ...court.sfx]) assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), n);
});
