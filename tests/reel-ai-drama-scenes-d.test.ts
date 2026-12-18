// Offline tests for two scene hooks (2026-12-18): Lock Screen (lock_screen) and Interrogation Table (interrogation). Plans on
// their words, the hit on the charged words, nothing invented, words in the middle and clear of the captions, sound counts
// in the scenes' range, and every plate and sound file in the kit. No network, no model: a stub canvas records where text lands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
// plan.js first: it loads the scene registry, which reads each scene's exports.
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import * as lock from '../explainers/reel-ai-drama/kit/hooks/scenes/lock_screen.js';
import * as room from '../explainers/reel-ai-drama/kit/hooks/scenes/interrogation.js';
import { plateNames, templateFor, textureNames } from '../explainers/reel-ai-drama/kit/hooks/templates.js';
import { eventProblems } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { LOCK_SCREEN_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/lock_screen.sounds.mjs';
import { INTERROGATION_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/interrogation.sounds.mjs';
import { namesFor as recordedFor } from '../lib/reel-ai-drama/hooks/scenes/recorded.mjs';
import { repeats, uncovered } from '../explainers/reel-ai-drama/kit/hooks/scenes/foley.js';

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
const logoOf = (name: string) => asset({ kind: 'logo', people: [], flags: ['logo'], face: null, width: 960, height: 260, shows: `The ${name} logo (wordmark, on a light plate).` });
const photo = (shows: string) => asset({ kind: 'event_photo', people: [], flags: [], face: null, shows });
const mediaOf = (list: Any[]) => Object.fromEntries(list.map((m) => [m.id, m]));
const planOf = (choice: Any, media: Any, words: Word[], duration: number) => P.planHook(choice, { media, words, duration, cueAt });
const b = (m: Any, on: string) => ({ asset: m.id, on });
const l = (text: string, on: string, forId?: string) => ({ text, on, ...(forId ? { for: forId } : {}) });

const openai = logoOf('OpenAI');
const altman = person('Sam Altman');
const fund = logoOf('High-Flyer');
const deepseek = logoOf('DeepSeek');
const gpus = photo('A GPU board on a dark background.');
const flyer = photo('A dark announcement graphic.');
const musk = person('Elon Musk');
const memo = photo('A page of an email printout.');
const MEDIA = mediaOf([openai, altman, fund, deepseek, gpus, flyer, musk, memo]);

const RESCUER = said('Screenshots@0.00 that@0.48 got@0.62 Sam@0.78 Altman@1.06 fired@1.32 came@1.78 from@2.14 his@2.32 rescuer.@2.48');
const FUND = said('One@0.00 hedge@0.22 fund@0.42 alone@0.60 bankrolled@0.94 DeepSeek,@1.46 later@2.18 worth@2.36 $50@2.60 billion.@3.04');
const EMAIL = said('In@0.02 2018,@0.20 Elon@0.66 Musk@0.88 emailed@1.12 that@1.52 OpenAI@1.70 was@2.10 on@2.24 a@2.36 path@2.46 to@2.70 certain@2.82 failure.@3.30');

const LOCK_A = { words: RESCUER, duration: 3.3, choice: { id: 'lock_screen', charged: 'his rescuer', beats: [b(openai, 'Screenshots'), b(altman, 'Sam Altman')], labels: [l('Screenshots', 'Screenshots', openai.id), l('that got Sam Altman fired', 'Sam Altman', openai.id), l('came from his rescuer', 'came')] } };
const LOCK_B = { words: EMAIL, duration: 4.0, choice: { id: 'lock_screen', charged: 'certain failure', beats: [b(musk, 'Elon'), b(memo, 'emailed'), b(openai, 'OpenAI')], labels: [l('OpenAI was on a path to certain failure', 'OpenAI', musk.id)] } };
const ROOM_A = { words: FUND, duration: 3.6, choice: { id: 'interrogation', charged: '$50 billion', beats: [b(fund, 'hedge fund'), b(flyer, 'alone'), b(gpus, 'bankrolled'), b(deepseek, 'DeepSeek'), b(fund, '$50 billion')], labels: [l('one hedge fund', 'hedge fund', fund.id), l('bankrolled', 'bankrolled', gpus.id)] } };
const ROOM_B = { words: EMAIL, duration: 4.0, choice: { id: 'interrogation', charged: 'certain failure', beats: [b(musk, 'Elon'), b(memo, 'emailed'), b(openai, 'OpenAI'), b(memo, 'certain')], labels: [l('emailed', 'emailed', memo.id)] } };
const ALL = [LOCK_A, LOCK_B, ROOM_A, ROOM_B];

// ── Registry and plans ──────────────────────────────────────────────────────────────────────────

test('both scenes are built and registered: plan, score, draw, plates, textures', () => {
  for (const [id, m] of [['lock_screen', lock], ['interrogation', room]] as const) {
    assert.equal(typeof (m as Any).plan, 'function');
    assert.equal(templateFor(id), (m as Any).draw);
    assert.deepEqual(plateNames(id), (m as Any).plates);
    assert.deepEqual(textureNames(id), (m as Any).textures);
  }
});

test('Lock Screen: notifications on their words from their senders, a picture attached, the hidden sender opens on the hit', () => {
  const p = planOf(LOCK_A.choice, MEDIA, RESCUER, 3.3);
  assert.equal(p.tc, 2.32);
  assert.deepEqual(p.notes.map((n: Any) => [n.text, n.name]), [['Screenshots', 'OpenAI'], ['that got Sam Altman fired', 'OpenAI'], ['came from his rescuer', '']]);
  assert.ok(p.notes[0].t <= 0.17, 'frame 1 is alive');
  assert.ok(Math.abs(p.notes[1].t - 0.78) < 0.01 && p.notes[1].pic === altman.id, 'Altman rides on the notification on his name');
  assert.equal(p.open.card, 2, 'the notification that says the charged words is the one that opens');
  assert.equal(p.open.from, null, 'a label with no sender stays hidden');
  assert.deepEqual(p.open.segs, [{ s: 'CAME FROM', hot: false }, { s: 'HIS RESCUER', hot: true }]);
  assert.ok(p.buzzes.length >= lock.MIN_BUZZ && p.buzzes.every((x: Any) => x.t < p.tc - 0.2));
  const q = planOf(LOCK_B.choice, MEDIA, EMAIL, 4.0);
  assert.equal(q.notes[0].name, 'Elon Musk', 'a known person is a sender');
  assert.equal(q.notes.find((n: Any) => n.pic === memo.id)?.from, musk.id, 'a plain photo rides on the sender\'s message');
  assert.deepEqual(q.open.segs.map((s: Any) => s.hot), [false, true]);
});

test('Interrogation: a print per new picture, a swing back for one said again, the hit on the charged words over the print that matters', () => {
  const p = planOf(ROOM_A.choice, MEDIA, FUND, 3.6);
  assert.equal(p.tc, 2.6);
  assert.equal(p.prints.length, 4, 'four pictures, four prints');
  assert.equal(p.prints[0].t, 0.17, 'frame 1 is alive: the first print by 0.17 s');
  assert.ok(Math.abs(p.prints[2].t - 0.94) < 0.01, 'the third print on "bankrolled"');
  assert.equal(p.prints[p.hit.p].asset, fund.id, 'the lamp stops over the hedge fund, said again on the charged words');
  assert.equal(p.hit.fresh, false);
  assert.equal(p.hit.word, '$50B');
  assert.deepEqual(p.prints.map((x: Any) => x.tape), ['ONE HEDGE FUND', null, 'BANKROLLED', null]);
  assert.ok(p.steps.length >= room.MIN_STEPS && p.steps.every((s: Any, i: number) => i === 0 || s.t - p.steps[i - 1].t >= 0.199));
  for (const x of p.prints) { const [px, py] = room.tablePoint(x.X, x.Y); assert.ok(px > 180 && px < 840 && py > 920 && py < 1225, 'every print lies on the table'); }
  const q = planOf(ROOM_B.choice, MEDIA, EMAIL, 4.0);
  assert.equal(q.prints[q.hit.p].asset, memo.id, 'the memo, said again on the charged words');
  assert.equal(q.prints.find((x: Any) => x.asset === musk.id).tape, 'ELON MUSK', 'a known person is named on the tape');
  assert.equal(q.hit.word, 'CERTAIN FAILURE');
});

// ── Sound ───────────────────────────────────────────────────────────────────────────────────────

test('sound: in the scenes\' range (73–170), every file in the kit, the hit on tc, a near-silent breath before it', () => {
  for (const s of ALL) {
    const p = planOf(s.choice, MEDIA, s.words, s.duration);
    const cues = P.hookScore(p) as Cue[];
    assert.deepEqual(eventProblems(cues, s.duration), []);
    assert.ok(cues.length >= 73 && cues.length <= 170, `${p.id}: ${cues.length} sounds`);
    for (const c of cues) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
    assert.ok(cues.some((c) => Math.abs(c.t - p.tc) < 0.002 && c.src.endsWith('cine/boom.mp3')), 'the hit lands on tc');
    assert.ok(cues.filter((c) => c.t >= p.tc - 0.15 && c.t < p.tc - 0.005).every((c) => c.level_db <= -20 || /whoosh-cinematic/.test(c.src)), 'the breath');
  }
});

test('the scenes\' sounds are rendered, listed in CINE_NAMES, and match their modules', () => {
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const [names, own, id] of [[LOCK_SCREEN_SFX_NAMES, lock.sfx, 'lock_screen'], [INTERROGATION_SFX_NAMES, room.sfx, 'interrogation']] as const) {
    // the synthesized names are what its sounds file writes; the rest are the scene's recorded sounds (recorded.mjs), all of them
    assert.deepEqual([...names].sort(), [...own].filter((n: string) => !n.includes('-rec-')).sort());
    assert.deepEqual([...own].filter((n: string) => n.includes('-rec-')).sort(), [...recordedFor(id)].sort(), `${id} uses every recorded sound it has`);
    for (const n of own as string[]) {
      assert.ok(n.startsWith('sc-'));
      assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), n);
      assert.ok((P.CINE_NAMES as string[]).includes(n), `${n} in CINE_NAMES`);
    }
  }
});

test('the recorded room: the bed from 0.00 to the breath and back after the hit; real foley on the frames the draw shows it', () => {
  for (const s of ALL) {
    const p = planOf(s.choice, MEDIA, s.words, s.duration);
    const cues = P.hookScore(p) as Cue[];
    const rec = (n: string) => cues.filter((c) => c.src.endsWith(`sc-${p.id}-rec-${n}.mp3`));
    const room = rec('room');
    assert.ok(room.some((c) => c.t === 0 && c.level_db > -12), `${p.id}: the room bed from 0.00`);
    assert.ok(room.some((c) => c.t > p.tc && c.t < p.tc + 0.3), `${p.id}: the room comes back after the hit`);
    assert.ok(room.every((c) => c.t >= p.tc || c.t + (c.dur ?? 10) <= p.tc - 0.149), `${p.id}: the bed gives way in the breath`);
    if (p.id === 'lock_screen') {
      for (const b of p.buzzes) for (const at of [b.t, b.t + 0.24]) assert.ok(rec('vibrate').some((c) => Math.abs(c.t - at) < 0.002), `a vibration on ${at}`);
      assert.ok(rec('vibrate').some((c) => Math.abs(c.t - p.tc) < 0.002), 'the long buzz on the hit');
    } else {
      assert.ok(rec('lamp').some((c) => Math.abs(c.t - 0.03) < 0.002), 'the lamp switched on with its strike');
      for (const st of p.steps.filter((x: Any) => !x.again)) assert.ok(rec('print').some((c) => Math.abs(c.t - st.t) < 0.002), `a print lands on ${st.t}`);
      assert.ok(rec('stamp').some((c) => c.t > p.tc && c.t < p.tc + 0.1), 'the stamp on its frame');
    }
  }
});

test('interrogation: a wide picture gets a print turned on its side', () => {
  assert.equal(room.printShape({ width: 1600, height: 900 }), 'wide');
  assert.equal(room.printShape({ width: 900, height: 1200 }), 'tall');
});

test('the plates each scene needs are in the kit', () => {
  for (const m of [lock, room]) {
    for (const n of m.plates) assert.ok(fs.existsSync(path.join(KIT, 'hooks', 'plates', `${n}.webp`)), n);
    for (const n of m.textures) assert.ok(fs.existsSync(path.join(KIT, 'textures', `${n}.png`)), n);
  }
});

// ── Drawing: a stub canvas that follows the transform and records every word drawn ──────────────

function recorder() {
  const texts: { s: string; x: number; y: number; t: number }[] = [];
  let m = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  let font = '700 40px x';
  let now = 0;
  const mul = (n: number[]) => { const [a, b2, c, d, e, f] = m as [number, number, number, number, number, number]; m = [a * n[0]! + c * n[1]!, b2 * n[0]! + d * n[1]!, a * n[2]! + c * n[3]!, b2 * n[2]! + d * n[3]!, a * n[4]! + c * n[5]! + e, b2 * n[4]! + d * n[5]! + f]; };
  const gradient = { addColorStop() {} };
  const ctx: Any = {
    get font() { return font; },
    set font(v: string) { font = v; },
    set at(t: number) { now = t; },
    save() { stack.push([...m]); },
    restore() { m = stack.pop() ?? [1, 0, 0, 1, 0, 0]; },
    setTransform(...a: number[]) { m = [...a]; },
    transform(...a: number[]) { mul(a); },
    translate(x: number, y: number) { mul([1, 0, 0, 1, x, y]); },
    scale(x: number, y: number) { mul([x, 0, 0, y, 0, 0]); },
    rotate(r: number) { mul([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); },
    measureText(s: string) { const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 40); return { width: String(s).length * px * 0.62 }; },
    fillText(s: string, x: number, y: number) { texts.push({ s, x: m[0]! * x + m[2]! * y + m[4]!, y: m[1]! * x + m[3]! * y + m[5]!, t: now }); },
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => ({}),
  };
  const proxy = new Proxy(ctx, { get: (t, k) => (k in t ? t[k] : () => undefined), set: (t, k, v) => { t[k] = v; return true; } });
  return { c: proxy, texts };
}
const PIC = { naturalWidth: 1600, naturalHeight: 1200, width: 1600, height: 1200 };
const R = (media: Any) => ({ media, img: () => PIC, soft: () => PIC, plate: () => PIC, tex: () => PIC, canvas: () => ({ width: 10, height: 10, getContext: () => recorder().c }), cached: () => PIC });

function drawAll(p: Any) {
  const { c, texts } = recorder();
  const draw = templateFor(p.id);
  for (let t = 0; t < p.duration; t += 1 / 30) { c.at = t; draw(c, t, p, R(MEDIA)); }
  return texts;
}
const onScreen = (x: { x: number; y: number }) => x.x >= 0 && x.x <= 1080 && x.y >= 0 && x.y <= 1920;

test('words on screen sit in the middle: clear of the captions, never below y 1500; the opened words in 560–1480', () => {
  for (const s of ALL) {
    const p = planOf(s.choice, MEDIA, s.words, s.duration);
    const texts = drawAll(p).filter(onScreen);
    assert.ok(texts.length > 0, `${p.id} draws its words`);
    const bad = texts.filter((x) => x.y < 480 || x.y > 1500);
    assert.deepEqual(bad.map((x) => `${x.s}@${Math.round(x.y)} t${x.t.toFixed(2)}`), [], p.id);
    const hit = texts.filter((x) => x.t >= p.tc + 0.1 && (p.id === 'lock_screen' ? p.open.segs.some((g: Any) => g.s.includes(x.s)) : x.s === p.hit.word));
    if (p.id === 'lock_screen') assert.ok(hit.length > 0 && hit.every((x) => x.y >= 560 && x.y <= 1480), `${p.id}: the opened words in the middle: ${hit.slice(0, 8).map((x) => `${x.s}@${Math.round(x.y)}`).join(" ")}`);
  }
});

test('nothing invented: every word drawn is the script\'s own, a label, or a name from media', () => {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}$ ]/gu, '').split(' ').filter(Boolean);
  for (const s of ALL) {
    const p = planOf(s.choice, MEDIA, s.words, s.duration);
    const allowed = new Set([...s.words.flatMap((w) => norm(w.text)), ...norm(p.hit?.word ?? ''), 'openai', 'sam', 'altman', 'elon', 'musk', '50b']);
    for (const x of drawAll(p)) for (const w of norm(x.s)) assert.ok(allowed.has(w), `${p.id}: "${w}" (in "${x.s}") is not the script's`);
  }
  const bare = planOf({ ...LOCK_A.choice, labels: undefined }, MEDIA, RESCUER, 3.3);
  assert.ok(bare.notes.every((n: Any) => RESCUER.map((w) => w.text).join(' ').includes(n.text)), 'without labels, notifications quote the spoken words');
});

test('every visual change has its own small sound (scenes/foley.js): listed in order, each answered within 0.05 s, neighbours never the same file', () => {
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const s of ALL) {
    const p = planOf(s.choice, MEDIA, s.words, s.duration);
    const v = p.visual as { t: number; what: string }[];
    assert.ok(Array.isArray(v) && v.length >= 6, `${p.id}: ${v?.length} visual changes`);
    for (let i = 1; i < v.length; i++) assert.ok(v[i]!.t >= v[i - 1]!.t, `${p.id}: visual in order at ${v[i]!.t}`);
    assert.ok(v.every((x) => x.t >= 0 && x.t <= p.duration && x.what), `${p.id}: visual times in the hook`);
    assert.ok(v.some((x) => x.t === p.tc), `${p.id}: the hit is a visual change`);
    const events = (p.id === 'lock_screen' ? lock : room).score(p) as { t: number; src: string }[];
    assert.deepEqual(uncovered(v, events), [], `${p.id}: every change answered`);
    assert.deepEqual(repeats(v, events), [], `${p.id}: no neighbours share a sound`);
    for (const e of events) assert.ok(fs.existsSync(fileOf(e.src)), e.src);
  }
  for (const n of [...lock.sfx, ...room.sfx] as string[]) assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), `${n} on disk`);
  // the steps the draw makes are in the list: each buzz (lock), each print landing and each swing toward another print (room)
  const pl = planOf(LOCK_A.choice, MEDIA, LOCK_A.words, LOCK_A.duration);
  for (const b of pl.buzzes) assert.ok(pl.visual.some((x: Any) => Math.abs(x.t - b.t) < 0.02), `buzz ${b.t} listed`);
  const pr = planOf(ROOM_A.choice, MEDIA, ROOM_A.words, ROOM_A.duration);
  for (const st of pr.steps) assert.ok(pr.visual.some((x: Any) => Math.abs(x.t - st.t) < 0.02), `step ${st.t} listed`);
  assert.ok(pr.visual.some((x: Any) => Math.abs(x.t - room.STRIKE) < 0.001), 'the lamp strike listed');
  // the first print landing inside the lamp's stutter (its word at 0.00) still gives every change its own sound
  const early = planOf({ ...ROOM_A.choice, beats: [b(fund, 'One'), ...ROOM_A.choice.beats.slice(1)] }, MEDIA, ROOM_A.words, ROOM_A.duration);
  assert.deepEqual(uncovered(early.visual, room.score(early)), []);
  assert.deepEqual(repeats(early.visual, room.score(early)), []);
});
