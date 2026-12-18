// Offline tests for two scene hooks (2026-12-18): Home Movie (small then, enormous now) and Coin Toss (a choice, two roads).
// Plans on their words, the hit on the charged words, nothing invented, sounds in the projector's range and all on disk, the
// plates in the kit. No network, no model: a stub canvas runs every frame and records every word drawn.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import * as coin from '../explainers/reel-ai-drama/kit/hooks/scenes/coin_toss.js';
import * as home from '../explainers/reel-ai-drama/kit/hooks/scenes/home_movie.js';
import { repeats, uncovered } from '../explainers/reel-ai-drama/kit/hooks/scenes/foley.js';
import { eventProblems } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { COIN_TOSS_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/coin_toss.sounds.mjs';
import { HOME_MOVIE_SFX_NAMES } from '../lib/reel-ai-drama/hooks/scenes/home_movie.sounds.mjs';
import { namesFor } from '../lib/reel-ai-drama/hooks/scenes/recorded.mjs';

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
  return { id: `C${serial}`, kind: 'person_photo', file: `assets/media/C${serial}.jpg`, people: [`Person ${serial}`], flags: ['identity:verified'], width: 2000, height: 1500, face: { x: 0.45, y: 0.25, w: 0.12, h: 0.2 }, shows: 'A person.', ...over };
}
const person = (name: string) => asset({ people: [name] });
const thing = (kind = 'product') => asset({ kind, people: [], flags: [], face: null, shows: 'A thing.' });
const logo = () => asset({ kind: 'logo', people: [], flags: ['logo'], face: null, width: 960, height: 260, regions: { brightness: 0.1 } });
const mediaOf = (list: Any[]) => Object.fromEntries(list.map((m) => [m.id, m]));
const planOf = (choice: Any, media: Any, words: Word[], duration: number) => P.planHook(choice, { media, words, duration, cueAt });
const b = (m: Any, on: string) => ({ asset: m.id, on });

// The two demo lines, word for word (reel speed).
const SEGA = said('Sega@0 gave@0.3 future@0.56 AI@0.94 giant@1.22 NVIDIA@1.62 millions@2.14 for@2.76 no@3.02 chip.@3.32');
const sega = logo();
const console_ = thing();
const jensen = person('Jensen Huang');
const chip = thing();
const hq = thing('place_photo');
const HM = mediaOf([sega, console_, jensen, chip, hq]);
const HOME = { id: 'home_movie', beats: [b(sega, 'Sega'), b(console_, 'gave'), b(jensen, 'giant'), b(chip, 'NVIDIA'), b(hq, 'millions')], charged: 'millions', labels: [{ text: 'future AI giant', on: 'future' }, { text: 'mid-1990s', on: 'mid' }] };

const MSFT = said('Microsoft@0 rejected@0.32 Sam@0.92 Altman@1.22 twice,@1.54 then@2.42 bet@2.7 a@3.12 billion.@3.3');
const microsoft = logo();
const altman = person('Sam Altman');
const openai = logo();
const CM = mediaOf([microsoft, altman, openai]);
const COIN = { id: 'coin_toss', beats: [b(microsoft, 'Microsoft'), b(altman, 'Sam Altman'), b(openai, 'bet')], charged: 'bet a billion', labels: [{ text: 'rejected', on: 'rejected', for: microsoft.id }, { text: 'twice', on: 'twice' }] };

test('both scenes are built and registered', () => {
  for (const m of [home, coin]) {
    assert.equal(typeof m.plan, 'function');
    assert.equal(typeof m.score, 'function');
    assert.equal(typeof m.draw, 'function');
  }
});

test('Home Movie: pictures splice in on their words, a title card on its word, the date scratched in, the now on the charged words', () => {
  const p = planOf(HOME, HM, SEGA, 3.8);
  assert.equal(p.tc, 2.14);
  assert.ok(p.shots.length >= home.MIN_SHOTS, `${p.shots.length} shots`);
  assert.ok(p.shots[0].t <= 0.15, 'frame 1 is alive');
  assert.equal(p.shots.find((s: Any) => s.card)?.card, 'FUTURE AI GIANT');
  assert.equal(p.shots.find((s: Any) => s.card)?.t, 0.56);
  assert.equal(p.shots.find((s: Any) => s.asset === jensen.id && !s.again)?.name, 'JENSEN HUANG');
  assert.equal(p.shots.find((s: Any) => s.asset === chip.id && !s.again)?.t, 1.62);
  assert.equal(p.date, 'MID-1990s');
  assert.deepEqual(p.hit, { asset: hq.id, word: 'MILLIONS', name: null });
  assert.ok(p.shots.every((s: Any) => s.t < p.tc - 0.15), 'nothing splices into the breath');
});

test('Coin Toss: face A is the first road, face B the road taken; only face A turns before the hit; it lands B up, flat', () => {
  const p = planOf(COIN, CM, MSFT, 3.85);
  assert.equal(p.tc, 2.7);
  assert.deepEqual(p.faces, { A: { asset: microsoft.id, text: 'REJECTED' }, B: { asset: openai.id, text: 'BET A BILLION' } });
  assert.deepEqual(p.turns.map((x: Any) => [x.t, x.face]), [[0.32, 'A'], [0.92, 'A'], [1.54, 'A']]);
  assert.deepEqual(p.prints.map((x: Any) => [x.asset, x.t, x.name]), [[altman.id, 0.92, 'SAM ALTMAN']]);
  for (let i = 1; i < p.keys.length; i++) assert.ok(p.keys[i].th > p.keys[i - 1].th && p.keys[i].t > p.keys[i - 1].t, 'the coin only ever turns forward');
  for (const tn of p.turns) assert.ok(Math.abs(Math.cos(coin.spinAt(p, tn.t)) - 1) < 1e-3, 'face A square to the camera on its word');
  const end = coin.spinAt(p, p.tc);
  assert.ok(Math.cos(end) < 0 && Math.abs(Math.abs(Math.cos(end)) - coin.FLAT) < 1e-3, 'face B up, lying flat');
  const at = coin.coinPath(p, p.tc - 0.001);
  assert.ok(Math.abs(at.y - coin.LAND[1]) < 3, 'it reaches the table on the charged words');
});

test('Coin Toss: a road with no picture to strike still gets its words; a late picture is reported, never squeezed in', () => {
  const place = thing('place_photo');
  const media = { ...CM, [place.id]: place };
  const p = planOf({ ...COIN, beats: [b(place, 'Microsoft'), b(altman, 'Sam Altman'), b(openai, 'billion')], charged: 'billion' }, media, MSFT, 3.85);
  assert.equal(p.faces.A.asset, null, 'a building is not struck into a coin');
  assert.equal(p.faces.A.text, 'REJECTED');
  assert.equal(p.faces.B.text, 'BILLION');
  assert.ok(p.prints.some((x: Any) => x.asset === place.id), 'the building falls as a print');
  const late = planOf({ ...COIN, beats: [b(microsoft, 'Microsoft'), b(altman, 'then'), b(openai, 'bet')], charged: 'bet' }, CM, MSFT, 3.85);
  assert.ok(late.reports.some((r: string) => r.startsWith('hook_beat_late')), late.reports.join('; '));
});

// ── Sound ───────────────────────────────────────────────────────────────────────────────────────

function checkScore(p: Any, duration: number) {
  const s = P.hookScore(p) as Cue[];
  assert.deepEqual(eventProblems(s, duration), []);
  for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  assert.ok(s.some((c) => Math.abs(c.t - p.tc) < 0.002 && c.src.endsWith('cine/boom.mp3')), 'the hit lands on tc');
  assert.ok(s.filter((c) => c.t >= p.tc - 0.15 && c.t < p.tc - 0.005).every((c) => c.level_db <= -20 || /rush|whoosh-cinematic/.test(c.src)), 'the breath before the hit is near silent but for the lead-ins');
  assert.ok(s.length >= 73 && s.length <= 170, `${p.id}: ${s.length} sounds, the projector's range is 73 to 170`);
  return s;
}

test('both scores sit in the projector\'s range, land on the hit, and every file exists', () => {
  checkScore(planOf(HOME, HM, SEGA, 3.8), 3.8);
  checkScore(planOf(COIN, CM, MSFT, 3.85), 3.85);
  // and on a longer, sparser line
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  checkScore(planOf({ id: 'home_movie', beats: [b(console_, 'garage'), b(hq, 'trillion')], charged: 'trillion' }, HM, long, 5.6), 5.6);
  checkScore(planOf({ id: 'coin_toss', beats: [b(microsoft, 'Back'), b(openai, 'trillion')], charged: 'trillion', labels: [{ text: 'garage', on: 'garage' }] }, CM, long, 5.6), 5.6);
});

test('every visual change has its own small sound: none uncovered, no neighbours sharing a file, every file on disk', () => {
  const long = said('Back@0 then@0.5 it@1.1 was@1.6 just@2.1 a@2.6 garage@3.1 and@3.6 now@4.1 a@4.6 trillion@5.1');
  const plans = [
    planOf(HOME, HM, SEGA, 3.8),
    planOf(COIN, CM, MSFT, 3.85),
    planOf({ id: 'home_movie', beats: [b(console_, 'garage'), b(hq, 'trillion')], charged: 'trillion' }, HM, long, 5.6),
    planOf({ id: 'coin_toss', beats: [b(microsoft, 'Back'), b(openai, 'trillion')], charged: 'trillion', labels: [{ text: 'garage', on: 'garage' }] }, CM, long, 5.6),
  ];
  for (const p of plans) {
    assert.ok(Array.isArray(p.visual) && p.visual.length > 0, `${p.id}: P.visual lists the visual changes`);
    for (let i = 1; i < p.visual.length; i++) assert.ok(p.visual[i].t > p.visual[i - 1].t, `${p.id}: P.visual is in order`);
    assert.ok(p.visual.some((v: Any) => Math.abs(v.t - p.tc) < 0.002), `${p.id}: the hit is a visual change`);
    const s = P.hookScore(p) as Cue[];
    assert.deepEqual(uncovered(p.visual, s), [], `${p.id}: every visual change is answered`);
    assert.deepEqual(repeats(p.visual, s), [], `${p.id}: neighbouring changes never share a file`);
    for (const c of s) assert.ok(fs.existsSync(fileOf(c.src)), c.src);
  }
  const [hm, ct] = plans;
  assert.ok(hm!.visual.some((v: Any) => /title card/.test(v.what)) && hm!.visual.some((v: Any) => /scratches in/.test(v.what)) && hm!.visual.some((v: Any) => /reels race/.test(v.what)));
  assert.ok(ct!.visual.some((v: Any) => /edge-on/.test(v.what)) && ct!.visual.some((v: Any) => /lands flat/.test(v.what)) && ct!.visual.some((v: Any) => /lies still/.test(v.what)));
});

test('the scenes\' sounds are rendered into the cinematic kit, named sc-<id>-*, and listed in CINE_NAMES', () => {
  const dir = path.join(KIT, 'hooks', 'sfx', 'cine');
  for (const [m, names, id] of [[home, HOME_MOVIE_SFX_NAMES, 'home_movie'], [coin, COIN_TOSS_SFX_NAMES, 'coin_toss']] as const) {
    // its own synthesis plus its recorded place (recorded.mjs)
    assert.deepEqual([...m.sfx].sort(), [...names, ...namesFor(id)].sort(), `${id}: the module's sfx are what its sounds file writes, plus its recordings`);
    for (const n of m.sfx) {
      assert.ok(n.startsWith(`sc-${id}-`), n);
      assert.ok(fs.existsSync(path.join(dir, `${n}.mp3`)), n);
      assert.ok((P.CINE_NAMES as string[]).includes(n), `${n} in CINE_NAMES`);
    }
  }
});

test('the plates and textures each scene needs are in the kit', () => {
  for (const m of [home, coin]) {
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
  return new Set(texts);
}

test('every frame draws, and the only words drawn are the plan\'s: labels, names from media, the charged words', () => {
  const hp = planOf(HOME, HM, SEGA, 3.8);
  // a title card may break onto two lines (it is set large): compare words
  assert.deepEqual([...new Set([...drawAll(home, hp, HM)].flatMap((x) => x.split(' ')))].sort(), ['AI', 'FUTURE', 'GIANT', 'HUANG', 'JENSEN', 'MID-1990s', 'MILLIONS'].sort());
  const cp = planOf(COIN, CM, MSFT, 3.85);
  const said2 = [...drawAll(coin, cp, CM)].flatMap((s) => s.split(' '));
  assert.deepEqual([...new Set(said2)].sort(), ['A', 'ALTMAN', 'BET', 'BILLION', 'REJECTED', 'SAM'].sort());
  // without labels or charged words: names only
  const bare = planOf({ ...HOME, labels: undefined, charged: undefined }, HM, SEGA, 3.8);
  assert.deepEqual([...drawAll(home, bare, HM)], ['JENSEN HUANG']);
});
