// Offline tests for the cinematic five opening hooks (Slot, Decrypt, Bid Storm, Versus, Tower; Lucas, 2026-12-17): gates,
// plans, scores and a dry run of every template on a stub canvas. No network, no model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import { TEMPLATES, TEXTURES_NEEDED } from '../explainers/reel-ai-drama/kit/hooks/templates.js';
import { eventProblems, soundTimes, withSoundFloor } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { loadVoiceScreen, soundVoiceFree } from '../explainers/reel-ai-drama/kit/voice-screen.mjs';
import { codeHook, HOOK_REST, hookOptions, resolveHook, type HookOption } from '../lib/reel-ai-drama/hooks/eligibility';
import type { Asset, HookChoice, HookId, VisualsInventory } from '../lib/reel-ai-drama/types';

// The five were retired on 2026-12-18 (Lucas: of the older sets only Projector Slides and Wall of Screens stay). Their
// code is kept, as for every retired hook; their tests are skipped, with the reason, so the history stays readable.
const retired = (name: string, _fn?: unknown) => test.skip(`${name} (retired 2026-12-18)`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const P = hookPlan as any;
type Cue = { t: number; kind: string; src: string; level_db: number; dur?: number };
const FIVE = ['slot', 'decrypt', 'storm', 'versus', 'tower'] as const;
const ROOT = process.cwd();
const fileOf = (src: string) => (src.startsWith('assets/kit/') ? path.join(ROOT, 'explainers', 'reel-ai-drama', 'kit', src.slice('assets/kit/'.length)) : path.join(ROOT, 'explainers', 'design', 'sfx', src.slice('assets/sfx-library/'.length)));

const LINE = '$44 million for three people, and Hinton walked away from Google that night.';
const WORDS = LINE.split(' ').map((text, i) => ({ text, start: i * 0.32, end: i * 0.32 + 0.28 }));
const PLAIN = 'Three people built it, and nobody saw what came next for them.';

let serial = 0;
function asset(over: Partial<Asset> = {}): Asset {
  serial += 1;
  return {
    id: `V${serial}`, kind: 'person_photo', file: `assets/media/V${serial}.jpg`, url: null, source_page: null, credit: '', license: null,
    shows: 'A person speaking on a stage.', people: [`Person ${serial}`], qids: [], place: null, date_taken: null, date_confidence: 'unknown',
    width: 2000, height: 1500, phash: `p${serial}`, character_image: false, made: false, upscaled: false, flags: ['identity:verified'],
    face: { x: 0.45, y: 0.25, w: 0.12, h: 0.2 }, made_kind: null, regions: { sharp_width_px: 2400, phash: `p${serial}` } as never, ...over,
  } as Asset;
}
const person = (name: string, over: Partial<Asset> = {}) => asset({ people: [name], ...over });
const logo = (over: Partial<Asset> = {}) => asset({ kind: 'logo', people: [], face: null, flags: ['logo'], shows: 'A logo.', width: 960, height: 960, ...over });
const place = (over: Partial<Asset> = {}) => asset({ kind: 'place_photo', people: [], face: null, flags: [], shows: 'A hotel by a lake.', place: 'Lake Tahoe', date_taken: '2012-12', date_confidence: 'exact', ...over });
const inv = (assets: Asset[]): VisualsInventory => ({ assets, usable_count: assets.length, counts: {}, kill: null, usd: 0 });
const ids = (o: HookOption[]) => o.map((x) => x.id);

const rich = () => inv([
  person('Geoffrey Hinton'), person('Ilya Sutskever'), person('Alex Krizhevsky'),
  logo(), logo(), logo(), place(),
]);

// ── Gates ───────────────────────────────────────────────────────────────────────────────────────

retired('Slot: three confirmed photos of people and a dollar figure in the opening words', () => {
  assert.ok(ids(hookOptions(rich(), [], LINE)).includes('slot'));
  assert.ok(!ids(hookOptions(rich(), [], PLAIN)).includes('slot'), 'no figure, no counter, no slot');
  assert.ok(!ids(hookOptions(rich(), [])).includes('slot'), 'no words given: not offered');
  const unconfirmed = inv([person('A'), person('B'), person('C', { flags: [], shows: 'A man; captioned as C; not confirmed.' })]);
  assert.ok(!ids(hookOptions(unconfirmed, [], LINE)).includes('slot'), 'an unconfirmed identity never stands for anyone');
  const group = inv([person('A'), person('B'), asset({ people: ['C', 'D'] })]);
  assert.ok(!ids(hookOptions(group, [], LINE)).includes('slot'), 'a reel names one person');
});

retired('Decrypt: one sharp confirmed face; a soft one only through the fallback', () => {
  assert.ok(ids(hookOptions(inv([person('A')]), [])).includes('decrypt'));
  const soft = inv([person('A', { regions: { sharp_width_px: 600, phash: 'x' } as never })]);
  assert.ok(!ids(hookOptions(soft, [])).includes('decrypt'));
  const pick = resolveHook(null, hookOptions(soft, []), { inventory: soft, sources: [], words: PLAIN }) as HookChoice;
  assert.equal(pick.id, 'decrypt');
  assert.equal(pick.fallback, 'decrypt');
  assert.ok(pick.flags?.some((f) => /Decrypt/.test(f)));
  assert.equal(resolveHook(null, [], { inventory: inv([place()]), sources: [], words: PLAIN }), null, 'no confirmed person: the blueprint');
});

retired('Bid Storm: three different logos and a place photo', () => {
  assert.ok(ids(hookOptions(rich(), [])).includes('storm'));
  assert.ok(!ids(hookOptions(inv([logo(), logo(), place()]), [])).includes('storm'), 'two bidders are no storm');
  assert.ok(!ids(hookOptions(inv([logo(), logo(), logo()]), [])).includes('storm'), 'no place');
  const same = inv([logo({ regions: { phash: 'same' } as never }), logo({ regions: { phash: 'same' } as never }), logo(), place()]);
  assert.ok(!ids(hookOptions(same, [])).includes('storm'), 'the same logo twice is one bidder');
});

retired('Versus: two sides of different identity, each a confirmed person or a logo', () => {
  assert.ok(ids(hookOptions(inv([person('A'), logo()]), [])).includes('versus'));
  assert.ok(!ids(hookOptions(inv([person('A'), person('A')]), [])).includes('versus'), 'one person against themselves');
  assert.ok(!ids(hookOptions(inv([person('A'), place()]), [])).includes('versus'), 'a place is no side');
});

retired('Tower: five different cards of people or logos', () => {
  assert.ok(ids(hookOptions(rich(), [])).includes('tower'));
  assert.ok(!ids(hookOptions(inv([person('A'), person('B'), logo(), logo()]), [])).includes('tower'));
  assert.ok(!ids(hookOptions(inv([person('A'), person('A'), person('B'), logo(), logo()]), [])).includes('tower'), 'one person twice is one card');
});

retired('code picks the strictest cinematic hook first, all ahead of Slide Carousel; each rests after it runs', () => {
  const pick = resolveHook(null, hookOptions(rich(), [], LINE), { inventory: rich(), sources: [], words: LINE }) as HookChoice;
  assert.equal(pick.id, 'slot');
  const plain = resolveHook(null, hookOptions(rich(), [], PLAIN), { inventory: rich(), sources: [], words: PLAIN }) as HookChoice;
  assert.equal(plain.id, 'storm');
  for (const id of FIVE) assert.ok(HOOK_REST[id] >= 2, id);
});

retired('resolve lays out a cinematic hook its scene can draw, whatever order it came in', () => {
  const v = rich();
  const options = hookOptions(v, [], LINE);
  const [h, s, k, l1, l2, l3, pl] = v.assets.map((a) => a.id);
  const storm = resolveHook({ id: 'storm', beats: [l1, h, l2].map((asset) => ({ asset, on: '' })), charged: 'Hinton' }, options, { inventory: v, sources: [], words: LINE }) as HookChoice;
  assert.equal(storm.id, 'storm');
  assert.ok(storm.beats.some((b) => b.asset === pl) && [l1, l2, l3].every((id) => storm.beats.some((b) => b.asset === id)), JSON.stringify(storm.beats));
  const versus = resolveHook({ id: 'versus', beats: [h, h].map((asset) => ({ asset, on: '' })), charged: 'Hinton' }, options, { inventory: v, sources: [], words: LINE }) as HookChoice;
  assert.equal(versus.id, 'versus');
  assert.notEqual(versus.beats[0]!.asset, versus.beats[1]!.asset);
  const slot = resolveHook({ id: 'slot', beats: [h, s, k].map((asset) => ({ asset, on: '' })), charged: '$44 million' }, options, { inventory: v, sources: [], words: LINE }) as HookChoice;
  assert.deepEqual(slot.beats.map((b) => b.asset), [h, s, k], 'a valid choice is kept');
});

// ── Words and names ─────────────────────────────────────────────────────────────────────────────

test('figures and names come from the words and the inventory only', () => {
  assert.equal(P.moneyFigure('$44 million for three')?.display, '$44,000,000');
  assert.equal(P.moneyFigure('worth $34.5 billion')?.display, '$34,500,000,000');
  assert.equal(P.moneyFigure('forty-four million dollars'), null, 'a figure the line spells out has no digits to show');
  assert.equal(P.moneyFigure('44 million dollars')?.compact, '$44M');
  assert.equal(P.moneyFigure('In 2012, three researchers'), null, 'a year is not money');
  assert.equal(P.stampOf('$44 million'), '$44M');
  assert.equal(P.stampOf('48 hours'), '48 HOURS');
  assert.equal(P.stampOf('fired'), null);
  assert.equal(P.surnameOf('Geoffrey Hinton'), 'HINTON');
  assert.equal(P.surnameOf('Martin Luther King Jr.'), 'KING');
});

// ── Plans ───────────────────────────────────────────────────────────────────────────────────────

const mediaOf = (v: VisualsInventory) => Object.fromEntries(v.assets.map((a) => [a.id, a]));
const planOf = (choice: HookChoice, v: VisualsInventory, duration = 5.5, words = WORDS) => P.planHook(choice, { media: mediaOf(v), words, duration, cueAt });
const chosen = (id: HookId, v = rich(), words = LINE) => codeHook(hookOptions(v, [], words).find((o) => o.id === id) as HookOption, { inventory: v, words });

retired('Slot: the figure locks on its words, then the reels lock one after another into the jackpot, under the names', () => {
  const v = rich();
  const p = planOf(chosen('slot', v), v);
  assert.equal(p.figure.text, '$44,000,000');
  assert.equal(p.figure.locks.length, p.figure.text.length);
  assert.ok(p.tc >= Math.max(...p.figure.locks) + 0.79, 'the jackpot after the figure');
  assert.deepEqual(p.reels.map((r: { stop: number }) => r.stop), [Math.round((p.tc - 0.33) * 1000) / 1000, Math.round((p.tc - 0.18) * 1000) / 1000, p.tc]);
  assert.deepEqual(p.reels.map((r: { name: string }) => r.name), ['HINTON', 'SUTSKEVER', 'KRIZHEVSKY']);
  assert.ok(p.tc <= 5.5 - 0.9);
  const made = asset({ made: true, people: [] });
  const hedged = asset({ flags: [], shows: 'A man; captioned as X; not confirmed.' });
  const strip = P.stripFor(['a'], mediaOf(inv([made, hedged, place()])));
  assert.ok(!strip.includes(made.id) && !strip.includes(hedged.id) && strip.length === 1, 'the spinning strip shows no made or unconfirmed picture');
});

retired('Decrypt: coarse to fine, every step before the hit, the name from the inventory', () => {
  const v = inv([person('Geoffrey Hinton')]);
  const p = planOf(chosen('decrypt', v), v);
  const blocks = p.steps.map((s: { block: number }) => s.block);
  assert.equal(blocks[0], 120);
  for (let i = 1; i < blocks.length; i++) assert.ok(blocks[i] < blocks[i - 1]);
  assert.ok(p.steps.every((s: { t: number }) => s.t < p.tc));
  assert.ok(p.tc >= 1.6, 'time to resolve');
  assert.equal(p.name, 'GEOFFREY HINTON');
});

retired('Bid Storm: every bidder lands, then they come back ever faster; the dateline only from the photo\'s own record', () => {
  const v = rich();
  const p = planOf(chosen('storm', v), v);
  const gaps = p.arrivals.slice(1).map((a: { t: number }, i: number) => a.t - p.arrivals[i].t);
  assert.ok(p.arrivals.length >= 6, `${p.arrivals.length} cards`);
  const tail = gaps.slice(-4);
  for (let i = 1; i < tail.length; i++) assert.ok(tail[i] <= tail[i - 1] + 0.001, 'faster and faster');
  assert.ok(p.arrivals.every((a: { t: number }) => a.t < p.tc));
  assert.deepEqual(p.dateline, { place: 'LAKE TAHOE', date: '2012-12', until: p.dateline.until });
  const bare = inv([logo(), logo(), logo(), place({ place: null, date_confidence: 'unknown' })]);
  assert.equal(planOf(chosen('storm', bare), bare).dateline, null, 'no record, no dateline');
});

retired('Versus: the second side on its words, the room opening between them, a figure stamped only when the charged words hold one', () => {
  const v = inv([person('Sundar Pichai'), logo(), place()]);
  const choice = chosen('versus', v);
  const p = planOf(choice, v);
  assert.ok(p.tB >= 0.55 && p.open > p.tB && p.tc > p.open);
  assert.ok(p.pushes.every((t: number) => t > p.open && t < p.tc));
  assert.equal(p.left.name, 'PICHAI');
  assert.equal(p.right.logo, true);
  assert.equal(p.right.name, '', 'a logo carries no invented name');
  assert.equal(planOf({ ...choice, charged: '$44 million' }, v).stamp, '$44M');
  assert.equal(planOf({ ...choice, charged: 'Google' }, v).stamp, null);
});

retired('Tower: five cards land in order; the card pulled is the person the line names', () => {
  const v = rich();
  const p = planOf(chosen('tower', v), v);
  assert.equal(p.cards.length, 5);
  for (let i = 1; i < 5; i++) assert.ok(p.cards[i].land > p.cards[i - 1].land);
  assert.equal(p.cards[p.pulled].label, 'HINTON');
  assert.ok(p.tugs.every((t: number) => t > p.cards[4].land && t < p.tc));
});

// ── Scores ──────────────────────────────────────────────────────────────────────────────────────

const screen = loadVoiceScreen(path.join(ROOT, 'explainers', 'design', 'sfx'));

for (const [label, duration, words] of [
  ['a short line', 2.6, WORDS.slice(0, 7)],
  ['a normal line', 5.5, WORDS],
  ['a long line', 12, LINE.concat(' ', LINE).split(' ').map((text, i) => ({ text, start: i * 0.34, end: i * 0.34 + 0.3 }))],
] as const) {
  retired(`the five plan and score on ${label}: abundant, valid, every file real and voice-free`, () => {
    for (const id of FIVE) {
      const v = id === 'versus' ? inv([person('Sundar Pichai'), logo(), place()]) : id === 'decrypt' ? inv([person('Geoffrey Hinton')]) : rich();
      const p = planOf(chosen(id, v), v, duration, words as typeof WORDS);
      const s = P.hookScore(p) as Cue[];
      assert.deepEqual(eventProblems(s, duration), [], `${id}'s score is valid`);
      if (duration >= 5) assert.ok(s.length >= 40, `${id}: ${s.length} sounds, never fewer`);
      for (const c of s) {
        assert.ok(fs.existsSync(fileOf(c.src)), c.src);
        if (c.src.startsWith('assets/sfx-library/')) assert.ok(soundVoiceFree(screen, c.src.slice('assets/sfx-library/'.length)), `${c.src} is voice-screened`);
        assert.ok(c.t >= 0 && c.t < duration && (c.dur == null || c.t + c.dur <= duration + 0.06), `${id}: ${c.src} at ${c.t}`);
      }
      const opening = s.filter((c) => c.t === 0).map((c) => path.basename(c.src, '.mp3'));
      for (const name of ['boom', 'braam', 'crack', 'ring', 'sub']) assert.ok(opening.includes(name), `${id} opens on ${name}`);
      assert.equal(s.filter((c) => c.t === 0 && c.src.endsWith('/hit.mp3')).length, 0, 'the boom is the opening hit, not doubled');
      assert.ok(s.some((c) => Math.abs(c.t - p.tc) < 0.002 && c.src.endsWith('cine/boom.mp3')), `${id}: the hit lands on tc`);
      assert.ok(!s.some((c) => c.t >= p.tc - 0.15 && c.t < p.tc - 0.05), `${id}: a breath before the hit`);
      assert.ok(s.filter((c) => c.t < p.tc - 0.15 && c.dur != null).every((c) => c.t + c.dur! <= p.tc - 0.15 + 0.05), `${id}: nothing rings into the breath (a click may finish its 50 ms)`);
      assert.equal(s.filter((c) => /cine\/pulse\d+/.test(c.src) && c.t < p.tc).length, p.soundBeats.filter((t: number) => t >= 0 && t < p.tc - 0.15).length, `${id}: a tuned pulse on every beat`);
    }
  });
}

test('the floor counts the cinematic boom as the opening hit; its beds are not event sounds', () => {
  const { added } = (withSoundFloor as unknown as (d: unknown, o: unknown) => { added: unknown[] })(null, { cues: [{ t: 0, kind: 'file', src: 'assets/kit/hooks/sfx/cine/boom.mp3' }], cuts: [], total: 2 });
  assert.equal(added.length, 0);
  assert.deepEqual(soundTimes([{ t: 0.5, kind: 'file', src: 'assets/kit/hooks/sfx/cine/drone.mp3' }, { t: 0.7, kind: 'file', src: 'assets/sfx-library/freesound/ambience/room-tone-641306.mp3' }], null), []);
});

test('the cinematic kit holds exactly what the scores use, at its native level, and stays small', () => {
  const dir = path.join(ROOT, 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
  // The five's own files; the six's (six-*.mp3, cine-sounds-six.mjs) are checked in reel-ai-drama-six-hooks.test.ts.
  const own = fs.readdirSync(dir).filter((f) => f.endsWith('.mp3') && !f.startsWith('six-'));
  assert.deepEqual(own.sort(), (P.CINE_NAMES as string[]).map((n) => `${n}.mp3`).sort());
  const total = own.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  // 8 MB since 2026-12-18: the scenes' recorded foley (mono 48 kbps) lives here too.
  assert.ok(total < 8 * 1024 * 1024, `${(total / 1048576).toFixed(2)} MB`);
});

// ── Templates: every frame draws on a stub canvas, with no picture failing ─────────────────────

function stubCanvas(): unknown {
  const gradient = { addColorStop() {} };
  const target: Record<string, unknown> = {};
  const ctx: unknown = new Proxy(target, {
    get(t, key) {
      if (key in t) return t[key as string];
      if (key === 'canvas') return { width: 1080, height: 1920 };
      if (key === 'measureText') return (s: string) => ({ width: String(s).length * 50 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key === 'createPattern') return () => ({});
      return () => undefined;
    },
    set(t, key, value) {
      t[key as string] = value;
      return true;
    },
  });
  return ctx;
}

retired('every cinematic template draws every moment of its frame', () => {
  const pic = { naturalWidth: 1600, naturalHeight: 1200, width: 1600, height: 1200 };
  for (const id of FIVE) {
    const v = id === 'versus' ? inv([person('Sundar Pichai'), logo(), place()]) : id === 'decrypt' ? inv([person('Geoffrey Hinton')]) : rich();
    const p = planOf(chosen(id, v), v);
    const R = { media: mediaOf(v), img: () => pic, soft: () => pic, plate: () => pic, tex: () => pic, canvas: () => ({ width: 100, height: 100, getContext: () => stubCanvas() }), cached: () => pic };
    const draw = (TEMPLATES as Record<string, (c: unknown, t: number, p: unknown, r: unknown) => void>)[id]!;
    for (let t = 0; t < p.duration; t += 1 / 15) draw(stubCanvas(), t, p, R);
    assert.ok((TEXTURES_NEEDED as Record<string, string[]>)[id]!.includes('grain'), `${id} loads the grain`);
  }
});
