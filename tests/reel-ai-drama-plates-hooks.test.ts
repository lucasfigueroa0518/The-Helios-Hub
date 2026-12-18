// Offline tests for the plates hooks rebuilt from the round-5 lab (Projector Slides = slide_carousel, Wall of Screens =
// wall_of_screens; 2026-12-17): plans on different lines, sound counts never under the lab's, text in the middle, nothing
// invented, the plates and every sound file resolve. No network, no model: a stub canvas records where text lands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import { PLANS_PLATES, SCORES_PLATES, personName } from '../explainers/reel-ai-drama/kit/hooks/plan-plates.js';
import { PLATES_NEEDED_PLATES, TEMPLATES_PLATES, TEXTURES_NEEDED_PLATES } from '../explainers/reel-ai-drama/kit/hooks/templates-plates.js';
import { plateNames, templateFor, textureNames } from '../explainers/reel-ai-drama/kit/hooks/templates.js';
import { eventProblems } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { PLATES_SFX_NAMES } from '../lib/reel-ai-drama/hooks/cine-sounds-plates.mjs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const P = hookPlan as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Cue = { t: number; kind: string; src: string; level_db: number; dur?: number };
type Word = { text: string; start: number; end: number };
const ROOT = process.cwd();
const KIT = path.join(ROOT, 'explainers', 'reel-ai-drama', 'kit');
const fileOf = (src: string) => (src.startsWith('assets/kit/') ? path.join(KIT, src.slice('assets/kit/'.length)) : path.join(ROOT, 'explainers', 'design', 'sfx', src.slice('assets/sfx-library/'.length)));

/** "word@start …" → words (each ends where the next starts). */
const said = (s: string): Word[] => {
  const w = s.split(' ').map((x) => { const [text, at] = x.split('@'); return { text: text!, start: Number(at), end: 0 }; });
  w.forEach((x, i) => { x.end = (w[i + 1]?.start ?? x.start + 0.35) - 0.02; });
  return w;
};
const even = (line: string, step = 0.32): Word[] => line.split(' ').map((text, i) => ({ text, start: i * step, end: i * step + step - 0.04 }));

let serial = 0;
function asset(over: Record<string, unknown> = {}): Any {
  serial += 1;
  return { id: `A${serial}`, kind: 'person_photo', file: `assets/media/A${serial}.jpg`, people: [`Person ${serial}`], flags: ['identity:verified'], width: 2000, height: 1500, face: { x: 0.45, y: 0.25, w: 0.12, h: 0.2 }, shows: 'A person.', ...over };
}
const person = (name: string) => asset({ people: [name] });
const place = () => asset({ kind: 'place_photo', people: [], flags: [], face: null, shows: 'A hotel by a lake.' });
const logo = () => asset({ kind: 'logo', people: [], flags: ['logo'], face: null, width: 960, height: 260, regions: { brightness: 0.1 } });
const mediaOf = (list: Any[]) => Object.fromEntries(list.map((m) => [m.id, m]));
const planOf = (choice: Any, media: Any, words: Word[], duration: number) => P.planHook(choice, { media, words, duration, cueAt });

// ── The lab's four stories, word for word (reel speed), filled the way the lab filled them ────────

const ilya = person('Ilya Sutskever');
const altman = person('Sam Altman');
const ilya2 = person('Ilya Sutskever');
const ilya3 = person('Ilya Sutskever');
const ilya4 = person('Ilya Sutskever');
const ilya5 = person('Ilya Sutskever');
const hinton = person('Geoffrey Hinton');
const hinton2 = person('Geoffrey Hinton');
const [casino, google, city, tahoe, lake] = [place(), place(), place(), place(), place()];
const baidu = logo();
const openai = logo();
const MEDIA = mediaOf([ilya, altman, ilya2, ilya3, ilya4, ilya5, hinton, hinton2, casino, google, city, tahoe, lake, baidu, openai]);
const b = (m: Any, on: string) => ({ asset: m.id, on });
const l = (text: string, on: string, forId?: string) => ({ text, on, ...(forId ? { for: forId } : {}) });

const LAB: Record<string, { words: Word[]; duration: number; choice: Any; floor: number }> = {
  proj_a: { floor: 80, duration: 5.6, words: said('On@0.02 Friday,@0.21 Ilya@0.86 Sutskever@1.12 fired@1.68 Sam@2.03 Altman.@2.29 By@3.07 Monday,@3.20 he@3.85 regretted@3.98 it.@4.31'),
    choice: { id: 'slide_carousel', charged: 'regretted', beats: [b(ilya, 'Ilya'), b(altman, 'Sam'), b(ilya2, 'Monday'), b(ilya3, 'regretted')], labels: [l('Friday', 'Friday'), l('fired', 'fired'), l('Monday', 'Monday')] } },
  proj_b: { floor: 73, duration: 5.5, words: said('Twelve@0.02 million.@0.41 Thirty.@1.12 Forty.@1.94 At@2.55 forty-four,@2.75 Hinton@3.53 went@3.85 to@3.98 sleep.@4.11'),
    choice: { id: 'slide_carousel', charged: 'went to sleep', beats: [b(casino, 'Twelve'), b(google, 'Thirty'), b(city, 'Forty'), b(tahoe, 'forty-four'), b(hinton, 'Hinton'), b(hinton2, 'went')], labels: [l('$12 million', 'Twelve'), l('$30 million', 'Thirty'), l('$40 million', 'Forty'), l('$44 million', 'forty-four')] } },
  wall_a: { floor: 133, duration: 6.3, words: said('Lake@0.02 Tahoe.@0.28 A@0.99 casino@1.16 hotel.@1.51 Room@2.29 seven@2.55 thirty-one,@2.81 and@3.56 a@3.66 forty-four@3.79 million@4.37 dollar@4.70 auction.@4.96'),
    choice: { id: 'wall_of_screens', charged: 'auction', beats: [b(lake, 'Lake'), b(tahoe, 'Tahoe'), b(casino, 'casino'), b(city, 'hotel'), b(google, 'forty-four'), b(baidu, 'million'), b(hinton, 'auction')], labels: [l('Room', 'Room'), l('731', 'thirty-one')] } },
  wall_b: { floor: 139, duration: 5.4, words: said('Under@0.02 oath,@0.34 Ilya@0.93 explained@1.25 why@1.77 he@2.07 flipped.@2.20 The@2.88 company@3.01 would@3.40 be@3.56 destroyed.@3.66'),
    choice: { id: 'wall_of_screens', charged: 'destroyed', beats: [b(ilya3, 'Under'), b(ilya, 'oath'), b(ilya2, 'Ilya'), b(ilya4, 'explained'), b(ilya5, 'why'), b(altman, 'flipped'), b(openai, 'company')], labels: [l('Under oath', 'oath')] } },
};

// Two lines the lab never saw.
const LINE_A = even('Nvidia sold every chip it made that quarter, and Jensen Huang called it the beginning.');
const LINE_B = even('The board met at noon. By six, the founder was out and the vote was final.', 0.29);
const nv = person('Jensen Huang');
const founder = person('Sam Altman');
const board = place();
const room = place();
const nvLogo = logo();
const FRESH = mediaOf([nv, founder, board, room, nvLogo, lake, casino]);
const FRESH_CHOICES = [
  { words: LINE_A, duration: 5.2, choice: { id: 'slide_carousel', charged: 'the beginning', beats: [b(nvLogo, 'Nvidia'), b(room, 'chip'), b(nv, 'Jensen'), b(lake, 'beginning')], labels: [l('Every chip', 'every'), l('CEO, Nvidia', 'Jensen', nv.id)] } },
  { words: LINE_B, duration: 5.6, choice: { id: 'slide_carousel', charged: 'final', beats: [b(board, 'board'), b(founder, 'founder'), b(room, 'vote')], labels: [l('Noon', 'noon'), l('Six', 'six')] } },
  { words: LINE_A, duration: 5.2, choice: { id: 'wall_of_screens', charged: 'the beginning', beats: [b(nv, 'Nvidia'), b(nvLogo, 'sold'), b(room, 'chip'), b(board, 'quarter'), b(founder, 'Jensen'), b(lake, 'beginning')] } },
  { words: LINE_B, duration: 5.6, choice: { id: 'wall_of_screens', charged: 'final', beats: [b(founder, 'board'), b(board, 'noon'), b(room, 'six'), b(nv, 'founder'), b(casino, 'vote')], labels: [l('Noon', 'noon'), l('Out', 'out')] } },
];

// ── Plans ───────────────────────────────────────────────────────────────────────────────────────

test('the plates pair overrides the old slide_carousel and wall_of_screens everywhere it is looked up', () => {
  for (const id of ['slide_carousel', 'wall_of_screens']) {
    assert.equal(templateFor(id), (TEMPLATES_PLATES as Any)[id]);
    assert.deepEqual(plateNames(id), (PLATES_NEEDED_PLATES as Any)[id]);
    assert.deepEqual(textureNames(id), (TEXTURES_NEEDED_PLATES as Any)[id]);
    assert.ok((PLANS_PLATES as Any)[id] && (SCORES_PLATES as Any)[id]);
  }
});

test('Projector: slides on their words, labels on their words, names from media, the hit on the charged words', () => {
  const s = LAB.proj_a!;
  const p = planOf(s.choice, MEDIA, s.words, s.duration);
  assert.equal(p.tc, 3.98);
  assert.equal(p.hit.word, 'REGRETTED');
  assert.equal(p.hit.asset, ilya3.id, 'the picture on the charged words is the one the camera goes through');
  const titles = p.slides.filter((x: Any) => x.title).map((x: Any) => [x.title, x.t]);
  assert.deepEqual(titles.map((x: Any) => x[0]), ['FRIDAY', 'FIRED', 'MONDAY']);
  assert.equal(p.slides[0].t, 0.17, 'frame 1 is alive: the first slide by 0.17 s');
  assert.ok(Math.abs(titles[1][1] - 1.68) < 0.01, 'FIRED on "fired"');
  assert.deepEqual(p.slides.filter((x: Any) => x.name).map((x: Any) => x.name), ['ILYA SUTSKEVER', 'SAM ALTMAN'], 'each person named once, from media');
  assert.ok(p.slides.length >= 7 && p.slides.every((x: Any, i: number) => i === 0 || x.t - p.slides[i - 1].t >= 0.199), 'quick re-slides into the hit, never closer than 0.2 s');
  assert.ok(p.slides.every((x: Any) => x.t < p.tc - 0.15));
  const money = planOf(LAB.proj_b!.choice, MEDIA, LAB.proj_b!.words, 5.5);
  assert.deepEqual(money.slides.filter((x: Any) => x.hot).map((x: Any) => x.title), ['$44 MILLION'], 'the largest figure is the orange one');
  assert.equal(money.hit.word, 'WENT TO SLEEP');
});

test('Wall: hero set, its labels, sets outward on their words, a rush, and the hit mode decided by the charged words', () => {
  const a = planOf(LAB.wall_a!.choice, MEDIA, LAB.wall_a!.words, 6.3);
  assert.equal(a.sets.length, 32);
  assert.deepEqual(new Set(a.sets.map((x: Any) => x.i)).size, 32, 'every set used once');
  assert.equal(a.sets[0].i, 9, 'the big centre set first');
  assert.equal(a.hit.mode, 'unify', 'a picture on the charged words: one picture across all 32');
  assert.equal(a.hit.asset, hinton.id);
  assert.deepEqual(a.channels.slice(1).map((c: Any) => [c.title, !!c.hot]), [['ROOM', false], ['731', true]]);
  assert.ok(a.sets.every((x: Any) => x.t < a.tc), 'every set is on before the hit');
  assert.ok(a.sets.filter((x: Any) => x.kind !== 'rush').length >= 13);
  const w = planOf(LAB.wall_b!.choice, MEDIA, LAB.wall_b!.words, 5.4);
  assert.equal(w.hit.mode, 'die', 'no picture on the charged words: the wall dies');
  assert.equal(w.hit.word, 'DESTROYED');
  assert.ok(w.flip && Math.abs(w.flip.t - 2.2) < 0.01 && w.flip.asset === altman.id, 'the flip lands on the other person\'s word');
  assert.ok(Object.keys(w.flip.to).includes('0'), 'the hero set flips');
  assert.equal(w.channels[1].hot, false, 'a lone title stays paper white');
  assert.ok(w.sets.filter((x: Any) => x.kind === 'roll').every((x: Any) => x.asset === openai.id), 'the build rolls the picture on its own words');
});

for (const [i, f] of FRESH_CHOICES.entries()) {
  test(`fresh line ${i + 1} (${f.choice.id}): plans from its own words, every time inside the frame`, () => {
    const p = planOf(f.choice, FRESH, f.words, f.duration);
    assert.ok(p.tc >= 1.4 && p.tc <= f.duration - 0.9 + 1e-6, `tc ${p.tc}`);
    const times = p.slides ? p.slides.map((x: Any) => x.t) : p.sets.map((x: Any) => x.t);
    assert.ok(times.every((t: number) => t >= 0 && t < p.tc));
    if (p.slides) {
      assert.ok(p.slides.length >= 6, 'at least six slides clack');
      const role = p.slides.find((x: Any) => x.role);
      if ((f.choice.labels ?? []).some((x: Any) => x.for)) assert.deepEqual([role?.name, role?.role], ['JENSEN HUANG', 'CEO, NVIDIA'], 'a role label sits under its person\'s name');
    } else {
      assert.equal(p.sets.length, 32);
    }
  });
}

// ── Sound ───────────────────────────────────────────────────────────────────────────────────────

const scoreOf = (p: Any) => P.hookScore(p) as Cue[];
function checkScore(p: Any, duration: number) {
  const s = scoreOf(p);
  assert.deepEqual(eventProblems(s, duration), []);
  for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  assert.ok(s.some((c) => Math.abs(c.t - p.tc) < 0.002 && c.src.endsWith('cine/boom.mp3')), 'the hit lands on tc');
  assert.ok(s.filter((c) => c.t >= p.tc - 0.15 && c.t < p.tc - 0.005).every((c) => c.level_db <= -20 || /pl-advance|whoosh-cinematic/.test(c.src)), 'the breath before the hit is near silent but for the two lead-ins');
  assert.ok(s.filter((c) => c.t < p.tc - 0.15 && c.dur != null).every((c) => c.t + c.dur! <= p.tc - 0.15 + 0.05), 'beds stop at the breath');
  return s;
}

for (const [id, s] of Object.entries(LAB)) {
  test(`${id}: never fewer sounds than the lab's ${s.floor}`, () => {
    const p = planOf(s.choice, MEDIA, s.words, s.duration);
    const n = checkScore(p, s.duration).length;
    assert.ok(n >= s.floor, `${n} sounds`);
  });
}

test('fresh lines keep the floor too (projector 73, wall 133: the lab\'s fewest)', () => {
  for (const f of FRESH_CHOICES) {
    const p = planOf(f.choice, FRESH, f.words, f.duration);
    const n = checkScore(p, f.duration).length;
    assert.ok(n >= (f.choice.id === 'slide_carousel' ? 73 : 133), `${f.choice.id}: ${n}`);
  }
});

test('the plates sounds are rendered into the cinematic kit and listed in CINE_NAMES', () => {
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const n of PLATES_SFX_NAMES as string[]) {
    assert.ok(n.startsWith('pl-'));
    assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), n);
    assert.ok((P.CINE_NAMES as string[]).includes(n), `${n} in CINE_NAMES`);
  }
});

// ── Drawing: a stub canvas that follows the transform and records every word drawn ──────────────

function recorder() {
  const texts: { s: string; x: number; y: number }[] = [];
  let m = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  let font = '700 40px x';
  const gradient = { addColorStop() {} };
  const ctx: Any = {
    get font() { return font; },
    set font(v: string) { font = v; },
    save() { stack.push([...m]); },
    restore() { m = stack.pop() ?? [1, 0, 0, 1, 0, 0]; },
    setTransform(a: number, b2: number, c: number, d: number, e: number, f: number) { m = [a, b2, c, d, e, f]; },
    translate(x: number, y: number) { m = [m[0]!, m[1]!, m[2]!, m[3]!, m[4]! + m[0]! * x + m[2]! * y, m[5]! + m[1]! * x + m[3]! * y]; },
    scale(x: number, y: number) { m = [m[0]! * x, m[1]! * x, m[2]! * y, m[3]! * y, m[4]!, m[5]!]; },
    measureText(s: string) { const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 40); return { width: String(s).length * px * 0.62 }; },
    fillText(s: string, x: number, y: number) { texts.push({ s, x: m[0]! * x + m[2]! * y + m[4]!, y: m[1]! * x + m[3]! * y + m[5]! }); },
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => ({}),
  };
  const proxy = new Proxy(ctx, { get: (t, k) => (k in t ? t[k] : () => undefined), set: (t, k, v) => { t[k] = v; return true; } });
  return { c: proxy, texts };
}
const PIC = { naturalWidth: 1600, naturalHeight: 1200, width: 1600, height: 1200 };
const R = (media: Any) => ({ media, img: () => PIC, soft: () => PIC, plate: () => PIC, tex: () => PIC, canvas: () => ({ width: 10, height: 10, getContext: () => recorder().c }), cached: () => PIC });

function drawAll(p: Any, media: Any) {
  const { c, texts } = recorder();
  const draw = (TEMPLATES_PLATES as Any)[p.id];
  for (let t = 0; t < p.duration; t += 1 / 30) draw(c, t, p, R(media));
  return texts;
}

test('text sits in the middle: never below y 1500, on any frame of any story', () => {
  const all = [...Object.values(LAB).map((s) => planOf(s.choice, MEDIA, s.words, s.duration)), ...FRESH_CHOICES.map((f) => planOf(f.choice, FRESH, f.words, f.duration))];
  for (const p of all) {
    const texts = drawAll(p, { ...MEDIA, ...FRESH });
    assert.ok(texts.length > 0, `${p.id} draws its words`);
    const low = texts.filter((x) => x.y > 1500);
    assert.deepEqual(low, [], `${p.id}: ${low.map((x) => `${x.s}@${Math.round(x.y)}`).join(', ')}`);
  }
});

test('nothing invented: without labels or charged words, the only words drawn are names from media', () => {
  for (const s of Object.values(LAB)) {
    const bare = { ...s.choice, labels: undefined, charged: undefined };
    const p = planOf(bare, MEDIA, s.words, s.duration);
    assert.equal(p.hit.word, null);
    const allowed = new Set(Object.values(MEDIA).map((m: Any) => personName(m)).filter(Boolean));
    const texts = drawAll(p, MEDIA);
    assert.deepEqual([...new Set(texts.map((x) => x.s))].filter((x) => !allowed.has(x)), [], `${p.id} draws only names`);
    if (p.id === 'wall_of_screens') assert.equal(texts.length, 0, 'the wall carries no names');
  }
  const hedged = asset({ people: ['Somebody'], flags: [], shows: 'A man; captioned as Somebody; not confirmed.' });
  assert.equal(personName(hedged), '', 'a hedged identity is never named');
  assert.equal(personName(logo()), '');
});

test('the plates and textures each hook needs are in the kit', () => {
  for (const [id, names] of Object.entries(PLATES_NEEDED_PLATES as Record<string, string[]>)) {
    for (const n of names) assert.ok(fs.existsSync(path.join(KIT, 'hooks', 'plates', `${n}.${n.startsWith('noise') ? 'png' : 'webp'}`)), `${id}: ${n}`);
    for (const n of (TEXTURES_NEEDED_PLATES as Record<string, string[]>)[id]!) assert.ok(fs.existsSync(path.join(KIT, 'textures', `${n}.png`)), `${id}: ${n}`);
  }
});
