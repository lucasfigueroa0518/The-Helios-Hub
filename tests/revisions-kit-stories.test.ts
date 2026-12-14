/**
 * Revisions that do anything: the Morning Download kit (`stories`) on PGlite (openLocalStoriesDb). Offline: the
 * renderer, storage, the writer, the fact check, the photo and clip finders and the designer are stubs. One small set.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createStoriesKit, deriveDownstream } from '@/lib/revisions/kits/stories';
import { readRecipe } from '@/lib/revisions/kits/stories/recipe';
import { STALE_NOTE } from '@/lib/revisions/toolbox';
import type { Query } from '@/lib/social/store/pg';
import type { Photo } from '@/lib/stories/render/types';

import { seed, stubs } from './fixtures/revisions/kits/stories';

async function ctxOf(kit: RevisionKit, q: Query, setId: string): Promise<KitCtx> {
  const post = await kit.load(q, { setId });
  assert.ok(post);
  return { q, refs: { setId }, post, meter: createCostMeter(2), attachments: [], now: () => new Date('2026-10-28T12:00:00Z') };
}
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};

test('coverage: every stories leaf is makeable by a tool the kit has', () => {
  const kit = createStoriesKit(stubs().deps);
  for (const leaf of TYPE_LEAVES.stories) assert.ok(LEAF_TOOLS[leaf]!.some((t) => kit.tools[t]), `leaf ${leaf}`);
  assert.equal(kit.vertical, 'stories');
});

test('set changes only the addressed field; snapshot then restore gives the set back', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  const before = await readRecipe(q, setId);
  const snap = await kit.snapshot(q, { setId });
  const r = ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/2/headline', value: 'OpenAI will hire 200 people in London.' }));
  assert.equal(r.factsChanged, true);
  const after = (await readRecipe(q, setId))!;
  assert.equal((after.frames[1]!.copy as { headline: string }).headline, 'OpenAI will hire 200 people in London.');
  for (const i of [0, 2, 3]) assert.deepEqual(after.frames[i]!.copy, before!.frames[i]!.copy);
  await kit.restore(q, { setId }, snap);
  assert.deepEqual(await readRecipe(q, setId), before);
});

test('raw frames/<n>/copy fallback works; the role is refused; nothing is written off review', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/4/copy/note', value: 'see you tomorrow' }));
  assert.equal(((await readRecipe(q, setId))!.frames[3]!.copy as { note?: string }).note, 'see you tomorrow');
  const role = await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/4/copy/role', value: 'story' });
  assert.equal(role.ok, false);
  const locked = await seed({ approve: true });
  const res = await kit.tools.set!.run(await ctxOf(kit, locked.q, locked.setId), { path: 'frames/2/headline', value: 'x y z.' });
  assert.equal(res.ok, false);
});

test('find takes a url (G1) and finds a band clip; caption is not for this type', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createStoriesKit(s.deps);
  ok(await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: { path: 'frames/3/photo' }, url: 'https://img.test/given.jpg' } as never));
  assert.equal(((await readRecipe(q, setId))!.frames[2]!.copy as { photo: Photo }).photo.src, 'https://img.test/given.jpg');
  assert.ok(s.calls.includes('photoFromUrl:https://img.test/given.jpg'));
  // Search words: the photo route (never the old finder), the hit fitted to the band like a given link.
  ok(await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: { path: 'frames/3/photo' }, query: 'a London street' } as never));
  assert.ok(s.calls.some((c) => c.startsWith('route:a London street|')), s.calls.join(' | '));
  assert.ok(s.calls.includes('photoFromUrl:https://found.test/route.jpg'));
  assert.ok(!s.calls.some((c) => c.startsWith('findPhoto:')), 'the old finder is not called');
  ok(await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: { path: 'frames/2/video' }, query: 'clip' } as never));
  assert.ok(s.calls.some((c) => c.startsWith("findClip:")), s.calls.join(" | "));
  assert.ok(((await readRecipe(q, setId))!.frames[1]!.copy as { video?: unknown }).video);
  const caption = await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'caption', value: 'x' });
  assert.equal(caption.ok, false);
});

test('generate makes a picture on request, fits it to the band, and sets aside the no-AI rule', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createStoriesKit(s.deps);
  const r = ok(await kit.tools.generate!.run(await ctxOf(kit, q, setId), { target: { path: 'frames/3/photo' }, kind: 'image', brief: 'a glowing city' } as never));
  assert.ok(s.calls.includes('made:a glowing city'));
  assert.ok(s.calls.includes('photoFromUrl:https://signed.test/made.png'));
  assert.ok((r.setAside ?? []).some((x) => x.rule === 'Makes no AI images'));
});

test('swap_item replaces one story frame from the passed-over stories; the other frames stay', async () => {
  const { q, setId } = await seed();
  const s = stubs({ rewrite: async () => ({ headline: 'Meta shipped a new open model on Tuesday.' }) });
  const kit = createStoriesKit(s.deps);
  const before = (await readRecipe(q, setId))!;
  ok(await kit.tools.swap_item!.run(await ctxOf(kit, q, setId), { target: { element: before.frames[2]!.id } }));
  const after = (await readRecipe(q, setId))!;
  assert.equal((after.frames[2]!.copy as { headline: string }).headline, 'Meta shipped a new open model on Tuesday.');
  assert.deepEqual(after.frames[1]!.copy, before.frames[1]!.copy);
  assert.equal((after.set.payload.stories as Array<{ key: string }>)[1]!.key, 'verge.com/meta');
  assert.ok(Array.isArray(after.set.payload.revision_swaps));
});

test('render redraws only touched frames plus the opener, under new file keys, and runs downstream steps', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createStoriesKit(s.deps);
  const before = (await readRecipe(q, setId))!;
  const ctx = await ctxOf(kit, q, setId);
  ok(await kit.tools.set!.run(ctx, { path: 'frames/3/layout', value: 'type' }));
  const out = await kit.render(ctx, [{ element: before.frames[2]!.id, what: 'look' }]);
  const after = (await readRecipe(q, setId))!;
  assert.match(after.frames[2]!.storage_path!, /\.revr1\.jpg$/);
  assert.match(after.frames[0]!.storage_path!, /\.revr1\.jpg$/, 'the opener peek follows the story');
  assert.equal(after.frames[1]!.storage_path, before.frames[1]!.storage_path, 'an untouched story keeps its file');
  assert.equal(after.frames[3]!.storage_path, before.frames[3]!.storage_path);
  assert.ok(!s.uploads.includes(before.frames[2]!.storage_path!), 'never overwrites the old file');
  assert.ok(out.files.includes(after.frames[2]!.storage_path!));
  const peek = (after.frames[0]!.copy as { peek?: Array<Photo | null> }).peek;
  assert.equal(peek?.[1] ?? null, null, 'the peek has no photo for a type-only story');
});

test('deriveDownstream: the opener counts the story frames', async () => {
  const { q, setId } = await seed();
  const r = (await readRecipe(q, setId))!;
  r.frames = r.frames.filter((f) => f.seq !== 3);
  const { next } = deriveDownstream(r);
  assert.equal((next.frames[0]!.copy as { storyCount: number }).storyCount, 1);
});

test('checks: source name must match the story (hard); length and count are soft', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/2/source/name', value: 'Bloomberg' }));
  const fc = await kit.factCheck(await ctxOf(kit, q, setId), []);
  assert.ok(fc.hard.some((h) => /Bloomberg|source/i.test(h)), fc.hard.join('; '));
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/3/headline', value: `${'A very long line. '.repeat(20)}` }));
  const tc = await kit.typeChecks(await ctxOf(kit, q, setId));
  assert.ok(tc.soft.length > 0);
});

test('design stores a custom layer; render lays it over the frame (D5, D6)', async () => {
  const { q, setId } = await seed();
  let overlaid = 0;
  const s = stubs({ renderStill: async (_f, o) => (o && overlaid++, { jpeg: Buffer.from('jpeg'), problems: [] }) });
  const kit = createStoriesKit(s.deps);
  const ctx = await ctxOf(kit, q, setId);
  const r = ok(await kit.tools.design!.run(ctx, { target: { path: 'frames/4' }, brief: 'a thin orange rule above the sign-off' }));
  assert.ok(r.setAside?.length);
  await kit.render(ctx, r.touched);
  assert.equal(overlaid, 1);
});

test('stale write: a set changed after the agent read it is not overwritten (item 8)', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  const mine = await ctxOf(kit, q, setId);
  const theirs = await ctxOf(kit, q, setId);
  ok(await kit.tools.set!.run(theirs, { path: 'frames/3/headline', value: 'Changed by someone else.' }));
  const before = await readRecipe(q, setId);
  const r = await kit.tools.set!.run(mine, { path: 'frames/2/headline', value: 'From an old read.' });
  assert.ok(!r.ok && r.error === 'failed' && r.note === STALE_NOTE, JSON.stringify(r));
  assert.deepEqual(await readRecipe(q, setId), before, 'nothing was saved');
});
