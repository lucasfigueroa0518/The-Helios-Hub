/**
 * Revisions that do anything: the Real or AI? kit on PGlite (openLocalStoriesDb). Offline: the renderer, storage, the
 * pool, the image layout, the reveal writer and the designer are stubs. Two rounds, a pool of four.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createRealOrAiKit, roaChecks, roaOf } from '@/lib/revisions/kits/real-or-ai';
import { readRecipe } from '@/lib/revisions/kits/stories/recipe';
import type { Query } from '@/lib/social/store/pg';
import type { Photo } from '@/lib/stories/render/types';
import { roaPoolKey, type Truth } from '@/lib/stories/roa/types';

import { A2, seed, stubs } from './fixtures/revisions/kits/real-or-ai';

async function ctxOf(kit: RevisionKit, q: Query, setId: string): Promise<KitCtx> {
  const post = await kit.load(q, { setId });
  assert.ok(post);
  return { q, refs: { setId }, post, meter: createCostMeter(2), attachments: [], now: () => new Date() };
}
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const truths = async (q: Query, setId: string): Promise<Truth[]> => roaOf((await readRecipe(q, setId))!).rounds.map((r) => r.truth);

test('coverage: every real_or_ai leaf is makeable by a tool the kit has', () => {
  const kit = createRealOrAiKit(stubs().deps);
  for (const leaf of TYPE_LEAVES.real_or_ai) assert.ok(LEAF_TOOLS[leaf]!.some((t) => kit.tools[t]), `leaf ${leaf}`);
});

test('the built set passes its hard checks; a reveal that says the other truth is hard', async () => {
  const { q, setId } = await seed();
  const r = (await readRecipe(q, setId))!;
  assert.deepEqual(roaChecks(r).hard, []);
  (r.frames[1]!.copy as { truth: Truth }).truth = 'ai';
  assert.ok(roaChecks(r).hard.some((h) => /50\/50/.test(h)));
});

test('set cannot change a round\'s truth or image; it changes the proof and the crop of both frames; restore', async () => {
  const { q, setId } = await seed();
  const kit = createRealOrAiKit(stubs().deps);
  const before = await readRecipe(q, setId);
  const snap = await kit.snapshot(q, { setId });
  const t = await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/2/copy/truth', value: 'ai' });
  assert.equal(t.ok === false && t.error, 'bad_args');
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'round 1/proof', value: 'Iceland, 2019 · Jane Roe' }));
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'round 1/photo/focus', value: 'top' }));
  const after = (await readRecipe(q, setId))!;
  assert.equal((after.frames[1]!.copy as { proof: string }).proof, 'Iceland, 2019 · Jane Roe');
  for (const i of [0, 1]) assert.deepEqual((after.frames[i]!.copy as { photo: Photo }).photo.focus, { x: 0.5, y: 0 });
  assert.deepEqual(after.frames[2]!.copy, before!.frames[2]!.copy);
  await kit.restore(q, { setId }, snap);
  assert.deepEqual(await readRecipe(q, setId), before);
});

test('factCheck: a proof that names nothing of the provenance is hard', async () => {
  const { q, setId } = await seed();
  const kit = createRealOrAiKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'round 1/proof', value: 'Shot on a phone' }));
  const fc = await kit.factCheck(await ctxOf(kit, q, setId));
  assert.ok(fc.hard.some((h) => /round 1/.test(h)), fc.hard.join('; '));
});

test('swap_item keeps the drawn truth (50/50); Undo opens the pool image again', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createRealOrAiKit(s.deps);
  const snap = await kit.snapshot(q, { setId });
  const r = ok(await kit.tools.swap_item!.run(await ctxOf(kit, q, setId), { target: { element: 'round 2' } }));
  assert.deepEqual(r.data, { key: roaPoolKey(A2.c.imageKey) });
  assert.deepEqual(await truths(q, setId), ['real', 'ai']);
  const rec = (await readRecipe(q, setId))!;
  assert.deepEqual(roaChecks(rec).hard, []);
  assert.equal((rec.frames[3]!.copy as { cta?: string }).cta, 'Play at link in bio', 'the call to action stays on the last reveal');
  await kit.restore(q, { setId }, snap);
  assert.ok(s.calls.includes(`mark:real_or_ai:${roaPoolKey(A2.c.imageKey)}:false`));
});

test('arrange: a new round draws its truth from the coin; move keeps the call to action last; find is refused', async () => {
  const { q, setId } = await seed();
  const kit = createRealOrAiKit(stubs({ rand: () => 0.2 }).deps);
  const add = ok(await kit.tools.arrange!.run(await ctxOf(kit, q, setId), { op: 'add', target: {} }));
  assert.ok(add.setAside?.some((x) => /2 rounds/.test(x.rule)));
  assert.deepEqual(await truths(q, setId), ['real', 'ai', 'real']);
  let rec = (await readRecipe(q, setId))!;
  assert.deepEqual(roaChecks(rec).hard, []);
  assert.equal((rec.frames[5]!.copy as { cta?: string }).cta, 'Play at link in bio');
  ok(await kit.tools.arrange!.run(await ctxOf(kit, q, setId), { op: 'move', target: { element: 'round 3' }, to: 1 }));
  rec = (await readRecipe(q, setId))!;
  assert.deepEqual(roaOf(rec).rounds.map((x) => x.truth), ['real', 'real', 'ai']);
  assert.deepEqual(roaChecks(rec).hard, []);
  assert.equal((rec.frames[5]!.copy as { cta?: string }).cta, 'Play at link in bio');
  assert.equal((rec.frames[3]!.copy as { cta?: string }).cta, undefined);
  // find is not for this type, in its own words (a Real or AI? image comes with its provenance, from the pool).
  const find = await kit.tools.find!.run({} as never, { target: {}, url: 'https://x.test/a.jpg' });
  assert.ok(find.ok === false && find.error === 'not_for_this_type' && /provenance/.test(find.note));
});

test('write asks the reveal writer for an effort line; render redraws only that round, new keys', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createRealOrAiKit(s.deps);
  const before = (await readRecipe(q, setId))!;
  const w = ok(await kit.tools.write!.run(await ctxOf(kit, q, setId), { target: { element: 'round 1' }, brief: 'say how cold it was' }));
  assert.ok(s.calls.includes('line:say how cold it was'));
  const ctx = await ctxOf(kit, q, setId);
  await kit.render(ctx, w.touched);
  const after = (await readRecipe(q, setId))!;
  assert.equal((after.frames[1]!.copy as { payoff: string; line: string }).payoff, 'effort');
  assert.match(after.frames[1]!.storage_path!, /\.revr1\.jpg$/);
  for (const i of [0, 2, 3]) assert.equal(after.frames[i]!.storage_path, before.frames[i]!.storage_path);
  assert.ok(!s.uploads.some((u) => before.frames.some((f) => f.storage_path === u)), 'never overwrites a file');
});
