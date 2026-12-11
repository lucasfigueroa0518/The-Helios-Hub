import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOOK_REST, restedOptions, type HookOption } from '@/lib/reel-ai-drama/hooks/eligibility';
import { RISER_MAX_USES, riserIntoHits, ruleRisers, shortlistRisers } from '@/lib/reel-ai-drama/render/risers';
// @ts-expect-error plain JS kit module
import { hookScore, planHook } from '@/explainers/reel-ai-drama/kit/hooks/plan.js';

const opt = (id: HookOption['id']): HookOption => ({ id, meaning: '', needs: '', assets: [] });

test('a hook used recently rests; burn rests longest', () => {
  const options = [opt('burn'), opt('slide_carousel'), opt('crime_board'), opt('flashbulb')];
  const recent = ['flashbulb', 'lock_on', 'rewind', 'burn'];
  const ids = restedOptions(options, recent).map((o) => o.id);
  assert.ok(!ids.includes('flashbulb'));
  assert.ok(!ids.includes('burn'), `burn rests ${HOOK_REST.burn} reels`);
  assert.deepEqual(ids, ['slide_carousel', 'crime_board']);
});

test('when every option rests, the one used longest ago stays', () => {
  const ids = restedOptions([opt('burn'), opt('flashbulb')], ['flashbulb', 'x', 'burn']).map((o) => o.id);
  assert.deepEqual(ids, ['burn']);
  assert.deepEqual(restedOptions([], ['burn']), []);
});

test('crime board plans pins, strings and a pull-back, and scores them', () => {
  const words = 'they were all connected to the same quiet money all along'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const cueAt = (ws: { text: string; start: number }[], on: string) => ws.find((w) => w.text === on.split(' ')[0])?.start ?? null;
  const choice = { id: 'crime_board', beats: [{ asset: 'a', on: 'they' }, { asset: 'b', on: 'connected' }, { asset: 'c', on: 'same' }, { asset: 'd', on: 'money' }], charged: 'money' };
  const plan = planHook(choice, { words, duration: 4, cueAt });
  assert.equal(plan.pins.length, 4);
  assert.ok(plan.links.length >= 5, 'sequential strings plus cross strings');
  assert.ok(plan.pull >= plan.pins[3].t);
  const score = hookScore(plan);
  assert.ok(score.some((c: { src: string }) => c.src.endsWith('hit.mp3')));
});

const menu = [{ id: 'r1', land: 4 }, { id: 'r2', land: 3 }, { id: 'r3', land: 2 }];
const riser = (t: number, id: string | null) => ({ t, kind: 'riser', dur: 1.5, gain: 0.6, id });

test('risers: at most twice each, never back to back', () => {
  const problems: string[] = [];
  const out = ruleRisers([riser(5, 'r1'), riser(10, 'r1'), riser(15, 'r1'), riser(20, 'r1'), riser(25, null)], menu, problems);
  const ids = out.filter((s) => s.kind === 'riser').map((s) => s.id);
  assert.equal(ids.length, 5);
  for (let i = 1; i < ids.length; i++) assert.notEqual(ids[i], ids[i - 1]);
  for (const id of new Set(ids)) assert.ok(ids.filter((x) => x === id).length <= RISER_MAX_USES);
});

test('risers: code builds one into every hit with room', () => {
  const st: { t: number; kind: string; dur: number; gain: number; id?: string | null }[] = [{ t: 0.5, kind: 'hit', dur: 0, gain: 0.9 }, { t: 8, kind: 'hit', dur: 0, gain: 0.9 }, { t: 14, kind: 'sub', dur: 0, gain: 0.9 }, riser(14, 'r1')];
  const n = riserIntoHits(st, (h, dur) => ({ t: h.t, kind: 'riser', dur, gain: 0.6, id: null }));
  assert.equal(n, 1, 'the 8 s hit gets one; the opening hit and the sub that has one do not');
});

test('a riser shortlist narrows the menu to listed ids the library holds', () => {
  const all = [...menu, { id: 'r9', land: 3 }];
  assert.deepEqual(shortlistRisers(menu, all, ['r9', 'r2', 'missing']).map((e) => e.id), ['r9', 'r2']);
  assert.deepEqual(shortlistRisers(menu, all, []).map((e) => e.id), ['r1', 'r2', 'r3']);
});
