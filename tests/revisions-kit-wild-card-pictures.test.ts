/**
 * Wild Card picture changes: find on a frame with a picture the person gives (an attachment or a link) puts it in
 * place of that frame's picture and the composer draws the frame again with it; other frames keep theirs. With
 * nothing given, and for generate, a plain refusal, for free. Offline: the fixture's fake engine, a stubbed fetch.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createWildCardKit, NO_MAKER_NOTE, NO_SOURCE_NOTE, swapPicture, WILD_CARD_KIT_ESTIMATES } from '@/lib/revisions/kits/wild-card';
import { createWildCardSteps, type StepEngine } from '@/lib/revisions/kits/wild-card/steps';
import { stubPictureDeps } from '@/lib/wild-card/generator/images';
import type { MadeAsset, Post } from '@/lib/wild-card/generator/post-types';
import { framePath } from '@/lib/wild-card/hub/frames';
import type { Query } from '@/lib/social/store/pg';

import { charter, fakeEngine, makePost, POST, REFS, seed } from './fixtures/revisions/kits/wild-card';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

/** The fixture's carousel with one photo element on both frames, its file on this disk. */
function withPhoto(dir: string): Post {
  const old = path.join(dir, 'old.jpg');
  writeFileSync(old, 'old');
  const c = structuredClone(charter);
  for (const f of c.frames.frames) f.elements.push({ name: 'photo', kind: 'picture', tags: [], what: 'a photo', text: 'none', says: '', room: '' } as never);
  const asset: MadeAsset = { element: 'photo', tool: 'stock', status: 'ready', file: old, width: 1080, height: 1350, note: 'found', frame: null, source: 'https://stock.test/old.jpg', costUsd: 0.02 };
  return { ...makePost(), charter: c as never, assets: [asset] };
}

async function setupPictures() {
  const { q } = await seed();
  const dir = mkdtempSync(path.join(tmpdir(), 'wc-pic-'));
  const post = withPhoto(dir);
  await q(`UPDATE wild_card.posts SET post = $2::jsonb WHERE id = $1::uuid`, [POST, JSON.stringify(post)]);
  const fx = fakeEngine();
  const composedWith: MadeAsset[][] = [];
  const compose = fx.engine.composePost;
  fx.engine.composePost = async (o) => (composedWith.push(o.assets), compose(o));
  const pictureCalls: string[] = [];
  const stub = stubPictureDeps({ usdPerCall: 0.01 });
  (fx.engine as StepEngine).pictures = () => ({
    ...stub,
    findArchive: async (a) => (pictureCalls.push(`archive:${a.query}`), stub.findArchive(a)),
    generate: async (a) => (pictureCalls.push(`generate:${a.prompt}`), stub.generate(a)),
  });
  const fetched: string[] = [];
  const steps = createWildCardSteps({
    engine: fx.engine,
    create: async () => {
      throw new Error('no live model in tests');
    },
    dataDir: dir,
    rootDir: process.cwd(),
    capUsd: 5,
    log: () => undefined,
    fetchImage: async (src) => (fetched.push(src), Buffer.from('new picture')),
    storeFrames: async (postId, _pngs, so) => so!.numbers!.map((n) => ({ path: framePath(postId, n, so!.tag), width: 1080, height: 1350 })),
  });
  const kit = createWildCardKit({ steps: async () => steps, recordSpend: async () => undefined });
  const ctx = await ctxFor(kit, q, [{ id: 'att1', kind: 'image', url: 'https://files.test/ceo.png' }]);
  return { q, kit, fx, ctx, composedWith, fetched, pictureCalls };
}
async function ctxFor(kit: RevisionKit, q: Query, attachments: KitCtx['attachments'] = []): Promise<KitCtx> {
  const post = (await kit.load(q, REFS))!;
  return { q, refs: REFS, post, meter: createCostMeter(100), attachments, now: () => new Date() };
}
const stored = async (q: Query) => (await q(`SELECT post FROM wild_card.posts WHERE id = $1::uuid`, [POST])).rows[0] as { post: Post };

test('an attached image replaces frame 2’s picture; the redraw uses it and frame 1 keeps the old one', async () => {
  const { q, kit, fx, ctx, composedWith, fetched } = await setupPictures();
  const args = { target: { element: 'frame-2' }, attachment_id: 'att1' };
  near(kit.tools.find!.estimateUsd(args, ctx.post), WILD_CARD_KIT_ESTIMATES.picture);
  const r = await kit.tools.find!.run(ctx, args);
  assert.ok(r.ok, r.ok ? '' : r.note);
  assert.deepEqual(fetched, ['https://files.test/ceo.png']);
  assert.equal(fx.calls.composer.length, 1);
  assert.match(fx.calls.composer[0]![0]!, /^frame 2: use the new picture for photo/);
  const used = composedWith[0]!;
  const f2 = used.find((a) => a.element === 'photo' && a.frame === 2)!;
  const f1 = used.find((a) => a.element === 'photo' && a.frame === 1)!;
  assert.equal(readFileSync(f2.file!, 'utf8'), 'new picture');
  assert.equal(f2.source, 'https://files.test/ceo.png');
  assert.equal(readFileSync(f1.file!, 'utf8'), 'old', 'frame 1 keeps the old picture');
  assert.equal(used.filter((a) => a.element === 'photo' && a.frame === null).length, 0);
  near(r.spentUsd, 0.2);
  assert.deepEqual((await stored(q)).post.assets, used, 'the new assets are saved on the post');
  // The reviewer checks it afterwards (type_checks).
  await kit.typeChecks(ctx);
  assert.equal(fx.calls.reviewer, 1);
});

test('a link works the same; with nothing at all find refuses for free', async () => {
  const { kit, ctx, fetched, fx } = await setupPictures();
  const r = await kit.tools.find!.run(ctx, { target: { element: 'frame-2' }, url: 'https://img.test/team.jpg' });
  assert.ok(r.ok);
  assert.deepEqual(fetched, ['https://img.test/team.jpg']);
  const none = await kit.tools.find!.run(ctx, { target: { element: 'frame-2' } });
  assert.equal(none.ok, false);
  assert.equal((none as { note: string }).note, NO_SOURCE_NOTE);
  assert.equal(none.spentUsd, 0);
  assert.equal(fx.calls.composer.length, 1);
});

test('find with search words: the photo bank and archives find it, vision picks it, the frame is redrawn with it', async () => {
  const { kit, ctx, fetched, pictureCalls, composedWith } = await setupPictures();
  const args = { target: { element: 'frame-2' }, query: 'Miami skyline at night' };
  near(kit.tools.find!.estimateUsd(args, ctx.post), WILD_CARD_KIT_ESTIMATES.picture + WILD_CARD_KIT_ESTIMATES.photoSearch);
  const r = await kit.tools.find!.run(ctx, args);
  assert.ok(r.ok, r.ok ? '' : r.note);
  assert.deepEqual(fetched, [], 'nothing given to fetch');
  assert.deepEqual(pictureCalls, ['archive:Miami skyline at night']);
  const f2 = composedWith[0]!.find((a) => a.element === 'photo' && a.frame === 2)!;
  assert.match(f2.source!, /^stub:\/\/archive\//);
  assert.ok(r.spentUsd > 0.2, 'the vision pick is charged too');
});

test('generate kind=image makes an AI picture for the frame; a clip is refused for free', async () => {
  const { kit, ctx, pictureCalls, composedWith } = await setupPictures();
  const args = { target: { element: 'frame-2' }, kind: 'image' as const, brief: 'a robot handing a coffee to a founder' };
  near(kit.tools.generate!.estimateUsd(args, ctx.post), WILD_CARD_KIT_ESTIMATES.picture + WILD_CARD_KIT_ESTIMATES.photoMake);
  const r = await kit.tools.generate!.run(ctx, args);
  assert.ok(r.ok, r.ok ? '' : r.note);
  assert.equal(pictureCalls.length, 1);
  assert.match(pictureCalls[0]!, /^generate:/);
  assert.ok(composedWith[0]!.some((a) => a.element === 'photo' && a.frame === 2 && a.file && a.file !== composedWith[0]!.find((x) => x.frame === 1)!.file));
  const clip = await kit.tools.generate!.run(ctx, { target: { element: 'frame-2' }, kind: 'clip', brief: 'a moving skyline' });
  assert.equal(clip.ok, false);
  assert.equal((clip as { note: string }).note, NO_MAKER_NOTE);
  assert.equal(clip.spentUsd, 0);
});

test('a design brief about another picture is no longer refused by word match', async () => {
  const { kit, ctx, fx } = await setupPictures();
  const r = await kit.tools.design!.run(ctx, { target: { element: 'frame-2' }, brief: 'swap the photo and the headline positions' });
  assert.ok(r.ok);
  assert.equal(fx.calls.writer.length, 1);
});

test('swapPicture: a per-frame picture is replaced in place; a frame with no row gets one', () => {
  const p = withPhoto(mkdtempSync(path.join(tmpdir(), 'wc-sw-')));
  const perFrame = { ...p, assets: [1, 2].map((n) => ({ ...p.assets[0]!, frame: n })) };
  const out = swapPicture(perFrame, 2, 'photo', '/x/new.png', 'u');
  assert.deepEqual(out.map((a) => [a.frame, a.file]), [[1, p.assets[0]!.file], [2, '/x/new.png']]);
  assert.deepEqual(swapPicture({ ...p, assets: [] }, 1, 'photo', '/x/n.png', 'u').map((a) => [a.element, a.frame, a.status]), [['photo', 1, 'ready']]);
});
