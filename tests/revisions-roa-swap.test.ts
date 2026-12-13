/**
 * Real or AI? swap_item when the pool has no open image of the round's truth: the kit makes one through deps.roaMake (the
 * daily run's spec path in live.ts). Offline: roaMake, the pool, the image layout and the renderer are stubs.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createRealOrAiKit, ROA_MAKE_AI_USD, ROA_MAKE_REAL_USD, ROA_SWAP_USD, roaChecks, roaOf } from '@/lib/revisions/kits/real-or-ai';
import { readRecipe } from '@/lib/revisions/kits/stories/recipe';
import type { Query } from '@/lib/social/store/pg';
import { ROA_IMAGE_WORST_USD } from '@/lib/seed/one-box/workers/roa';
import { roaPoolKey, type RoaRevealData, type Truth } from '@/lib/stories/roa/types';
import { proofOf } from '@/lib/stories/roa/validate';

import { A1, A2, R1, real, seed, stubs } from './fixtures/revisions/kits/real-or-ai';

async function ctxOf(kit: RevisionKit, q: Query, setId: string): Promise<KitCtx> {
  const post = await kit.load(q, { setId });
  assert.ok(post);
  return { q, refs: { setId }, post, meter: createCostMeter(2), attachments: [], now: () => new Date() };
}
const truths = async (q: Query, setId: string): Promise<Truth[]> => roaOf((await readRecipe(q, setId))!).rounds.map((r) => r.truth);

// A new real photo the finder found: Commons, with its licence and credit (the reveal's proof).
const R3 = real('ccccccccccccccc3', 'nature_weather', 0.75);
R3.c.provenance = { kind: 'commons', url: 'https://commons.test/glacier', licence: 'CC BY-SA 4.0', credit: 'Ann Lee / Wikimedia Commons', place: 'Norway', year: '2021' };

test('no open real image in the pool: swap_item makes one (finder), keeps the truth, sets provenance and credit', async () => {
  const { q, setId } = await seed();
  const made: string[] = [];
  const s = stubs({
    roaPool: async () => ({ pool: [R1, A1, A2], used: new Set<string>() }), // R1 and A1 are on the set: only A2 is open
    roaMake: async (_q, i) => (made.push(`${i.truth}:${i.like.key}`), { p: R3, tried: 'searched the photo bank, Wikimedia Commons and NASA for "glacier"' }),
  });
  const kit = createRealOrAiKit(s.deps);
  const ctx = await ctxOf(kit, q, setId);
  // The pool can't serve round 1 (real), so the estimate is the fallback's price; round 2 (AI, A2 open) is free.
  assert.equal(kit.tools.swap_item!.estimateUsd({ target: { element: 'round 1' } }, ctx.post), ROA_MAKE_REAL_USD);
  assert.equal(kit.tools.swap_item!.estimateUsd({ target: { element: 'round 2' } }, ctx.post), ROA_SWAP_USD);

  const r = await kit.tools.swap_item!.run(ctx, { target: { element: 'round 1' } });
  assert.equal(r.ok, true, r.ok ? '' : `${r.error}: ${r.note}`);
  assert.deepEqual(made, [`real:${roaPoolKey(R1.c.imageKey)}`]);
  assert.deepEqual((r as Extract<ToolResult, { ok: true }>).data, { key: roaPoolKey(R3.c.imageKey) });
  assert.deepEqual(await truths(q, setId), ['real', 'ai']);
  const rec = (await readRecipe(q, setId))!;
  assert.deepEqual(roaOf(rec).rounds[0]!.provenance, R3.c.provenance);
  const reveal = rec.frames[1]!.copy as RoaRevealData;
  assert.equal(reveal.truth, 'real');
  assert.equal(reveal.proof, proofOf(R3.c.provenance));
  assert.match(reveal.proof, /Ann Lee/);
  assert.deepEqual(roaChecks(rec).hard, []);
  assert.ok(s.calls.includes(`mark:real_or_ai:${roaPoolKey(R3.c.imageKey)}:true`), 'the made image is taken from the pool on save');
});

test('the fallback finds nothing: the note names what was tried and the round is unchanged', async () => {
  const { q, setId } = await seed();
  const s = stubs({
    roaPool: async () => ({ pool: [R1, A1, A2], used: new Set<string>() }),
    roaMake: async () => ({ p: null, tried: 'searched the photo bank, Wikimedia Commons and NASA for "glacier", and nothing passed' }),
  });
  const kit = createRealOrAiKit(s.deps);
  const before = await readRecipe(q, setId);
  const r = await kit.tools.swap_item!.run(await ctxOf(kit, q, setId), { target: { element: 'round 1' } });
  assert.equal(r.ok, false);
  assert.ok(r.ok === false && r.error === 'not_found');
  const note = r.ok === false ? r.note : '';
  assert.match(note, /no open real image/);
  assert.match(note, /photo bank, Wikimedia Commons and NASA/);
  assert.match(note, /unchanged/);
  assert.deepEqual(await readRecipe(q, setId), before);
});

test('a made image of the other truth is never used; an AI round prices the image model', async () => {
  const { q, setId } = await seed();
  const s = stubs({
    roaPool: async () => ({ pool: [R1, A1], used: new Set<string>() }), // nothing open at all
    roaMake: async () => ({ p: R3, tried: 'made an AI image from "a fox"' }),
  });
  const kit = createRealOrAiKit(s.deps);
  const ctx = await ctxOf(kit, q, setId);
  assert.equal(kit.tools.swap_item!.estimateUsd({ target: { element: 'round 2' } }, ctx.post), ROA_MAKE_AI_USD);
  assert.ok(ROA_MAKE_AI_USD >= ROA_IMAGE_WORST_USD);
  const r = await kit.tools.swap_item!.run(ctx, { target: { element: 'round 2' } });
  assert.ok(r.ok === false && /provenance says real/.test(r.note), r.ok ? 'swapped' : r.note);
  assert.deepEqual(await truths(q, setId), ['real', 'ai']);
});
