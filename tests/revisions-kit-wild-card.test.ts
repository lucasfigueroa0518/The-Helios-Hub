/**
 * Revisions that do anything: the Wild Card kit on PGlite with the real schema files (social_hub, revisions,
 * wild_card). Offline: Lucas's makers are a fake engine with canned results (each charges a fixed amount to its
 * tally), frame storage and downloads are stubs. One small two-frame carousel.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { CHANGED_AFTER_NOTE, runPendingUndo, undoMessage, WORKER_UNDO } from '@/lib/revisions/engine';
import { htmlRead, type KitCtx, type RevisionKit, type ToolResult } from '@/lib/revisions/kit';
import { shownText, staleFrames, WILD_CARD_KIT_ESTIMATES, wildCardKit, type WcRecipe } from '@/lib/revisions/kits/wild-card';
import { kitCoverageGaps, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { claimNextRequested, claimPendingUndo, createRequest, finishMessage, saveSnapshot } from '@/lib/revisions/store';
import type { Query } from '@/lib/social/store/pg';
import type { Post } from '@/lib/wild-card/generator/post-types';
import { framePath } from '@/lib/wild-card/hub/frames';
import { REVISE_ESTIMATES } from '@/lib/wild-card/hub/seed';

import { makePost, POST, REFS, seed, setup } from './fixtures/revisions/kits/wild-card';

const SOCIAL_EXCLUDE = ['explainers', 'reel_ai_drama', 'wild_card'] as const;

async function ctxFor(kit: RevisionKit, q: Query): Promise<KitCtx> {
  const post = (await kit.load(q, REFS))!;
  return { q, refs: REFS, post, meter: createCostMeter(100), attachments: [], now: () => new Date() };
}
const okRes = (r: ToolResult) => {
  assert.ok(r.ok, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const stored = async (q: Query) => (await q(`SELECT caption, frames, post, cost_usd FROM wild_card.posts WHERE id = $1::uuid`, [POST])).rows[0] as { caption: string; frames: { path: string }[]; post: Post; cost_usd: string };
const costRows = async (q: Query) => (await q(`SELECT vendor, stage, usd::float AS usd, run_id FROM wild_card.cost_events ORDER BY at, id`, [])).rows as { vendor: string; stage: string; usd: number; run_id: string | null }[];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('every Wild Card leaf has a tool; the live kit is registered and imports no generator', () => {
  assert.deepEqual(kitCoverageGaps(wildCardKit), []);
  assert.deepEqual(kitCoverageGaps(setup().kit), []);
  assert.equal(wildCardKit.vertical, 'wild_card');
  const src = readFileSync('lib/revisions/kits/wild-card.ts', 'utf8');
  assert.doesNotMatch(src, /from '@\/lib\/wild-card\/(generator|hub\/seed|hub\/deps)'/, 'the kit file pulls no generator into the web bundle');
  assert.match(src, /webpackIgnore: true \*\/ '@\/lib\/revisions\/kits\/wild-card\/live'/);
  assert.ok(WORKER_UNDO.has('wild_card'));
  near(WILD_CARD_KIT_ESTIMATES.remake, REVISE_ESTIMATES.writer + REVISE_ESTIMATES.composer + REVISE_ESTIMATES.caption + REVISE_ESTIMATES.reviewer);
});

test('load: the caption, each frame with its file and word slots, and the reviewer’s flags; snapshot is {caption, frames, post}', async () => {
  const { q, frames } = await seed();
  const { kit } = setup();
  const post = (await kit.load(q, REFS))!;
  assert.equal(post.status, 'review');
  assert.deepEqual(post.files, frames.map((f) => f.path));
  assert.deepEqual(post.view.elements.map((e) => e.id), ['caption', 'frame-1', 'frame-2', 'post']);
  const f2 = post.view.elements.find((e) => e.id === 'frame-2')!;
  assert.deepEqual(f2.fields.map((f) => [f.path, f.value]), [
    ['frames/2/file', frames[1]!.path],
    ['frames/2/job', 'The punchline'],
    ['frames/2/punch', 'Tools & taste win'],
  ]);
  assert.equal(f2.fields[2]!.limit, '≤ 12 words');
  assert.match(String(post.view.elements.find((e) => e.id === 'post')!.fields[0]!.value), /punchline lands/);
  const snap = await kit.snapshot(q, REFS);
  assert.deepEqual(Object.keys(snap.recipe as object).sort(), ['caption', 'frames', 'post']);
  assert.deepEqual(snap.files, frames.map((f) => f.path));
  assert.equal((snap.recipe as WcRecipe).post!.words.slots.length, 2);
});

test('set caption: exact, free, the post’s copy follows; over 2,200 characters is refused', async () => {
  const { q } = await seed();
  const { kit, fx } = setup();
  const ctx = await ctxFor(kit, q);
  assert.equal(kit.tools.set!.estimateUsd({ path: 'caption', value: 'x' }, ctx.post), 0);
  const r = okRes(await kit.tools.set!.run(ctx, { path: 'caption', value: 'Shorter and sharper. #helios' }));
  assert.equal(r.spentUsd, 0);
  const s = await stored(q);
  assert.equal(s.caption, 'Shorter and sharper. #helios');
  assert.equal(s.post.caption, 'Shorter and sharper. #helios');
  const long = await kit.tools.set!.run(ctx, { path: 'caption', value: 'x'.repeat(2201) });
  assert.equal(long.ok, false);
  // A caption alone needs no reviewer: type_checks is free.
  const checks = await kit.typeChecks(ctx);
  assert.deepEqual(checks.hard, []);
  assert.equal(fx.calls.reviewer, 0);
  assert.deepEqual(await costRows(q), []);
});

test('the frame HTML carries its words (the renderer only checks them), so a word slot set is redrawn by the composer', () => {
  const p = makePost();
  assert.equal(shownText('<p data-el="a">Tools &amp; <span class="lit">taste</span>\n win</p>'), 'Tools & taste win');
  assert.deepEqual(staleFrames(p), []);
  p.words.slots[1]!.text = 'Taste wins';
  assert.deepEqual(staleFrames(p), [2]);
  assert.deepEqual(staleFrames(p, [1]), []);
});

test('set a word slot: saved free, priced as a composer step; render redraws and stores only its frame', async () => {
  const { q, frames } = await seed();
  const { kit, fx } = setup();
  const ctx = await ctxFor(kit, q);
  near(kit.tools.set!.estimateUsd({ path: 'frames/2/punch', value: 'Taste wins' }, ctx.post), WILD_CARD_KIT_ESTIMATES.words);
  const r = okRes(await kit.tools.set!.run(ctx, { path: 'frames/2/punch', value: 'Taste wins' }));
  assert.deepEqual(r.touched, [{ element: 'frame-2', what: 'words' }]);
  assert.equal(r.factsChanged, true);
  assert.equal(fx.calls.composer.length, 0, 'set itself calls no model');
  assert.equal((await stored(q)).post.words.slots[1]!.text, 'Taste wins');

  const out = await kit.render(ctx, r.touched);
  assert.equal(fx.calls.composer.length, 1);
  assert.match(fx.calls.composer[0]!.join('\n'), /frame 2 · punch: these words now read exactly “Taste wins”/);
  assert.deepEqual(fx.calls.stored.map((s) => s.numbers), [[2]], 'only frame 2 is stored again');
  const s = await stored(q);
  assert.equal(s.frames[0]!.path, frames[0]!.path, 'frame 1 keeps its file');
  assert.notEqual(s.frames[1]!.path, frames[1]!.path, 'frame 2 has a fresh name; the old file stays');
  assert.match(s.frames[1]!.path, /frame-2\.r\d+/);
  assert.deepEqual(out.files, s.frames.map((f) => f.path));
  assert.equal(out.images.length, 2);
  assert.deepEqual(await costRows(q), [{ vendor: 'anthropic', stage: 'revise', usd: 0.2, run_id: null }]);
  near(Number(s.cost_usd), 0.2);
  near(ctx.meter.spent, 0.2);

  // Rendering again redraws nothing: the frame now shows its words.
  await kit.render(ctx, r.touched);
  assert.equal(fx.calls.composer.length, 1);

  // The redraw changed the post, so type_checks runs the reviewer (paid, recorded).
  const checks = await kit.typeChecks(ctx);
  assert.equal(fx.calls.reviewer, 1);
  assert.deepEqual(checks.hard, []);
  assert.ok(checks.soft.some((x) => x.rule === 'The punchline lands'));
  assert.equal((await costRows(q)).length, 2);
});

test('write the caption: the caption step in fix mode, priced and recorded', async () => {
  const { q } = await seed();
  const { kit, fx } = setup();
  const ctx = await ctxFor(kit, q);
  const args = { target: { element: 'caption' }, brief: 'warmer, one line' };
  near(kit.tools.write!.estimateUsd(args, ctx.post), REVISE_ESTIMATES.caption + REVISE_ESTIMATES.reviewer);
  const r = okRes(await kit.tools.write!.run(ctx, args));
  assert.equal(fx.calls.caption, 1);
  assert.equal(fx.calls.writer.length, 0);
  near(r.spentUsd, 0.04);
  assert.match((await stored(q)).caption, /^A new caption/);
  assert.deepEqual(fx.calls.downloads.length, 2, 'the frames come from the bucket when the PNGs are not on this disk');
  assert.deepEqual(await costRows(q), [{ vendor: 'anthropic', stage: 'revise', usd: 0.04, run_id: null }]);
});

test('write a frame: writer and composer scoped to it, the caption again because its words changed', async () => {
  const { q, frames } = await seed();
  const { kit, fx } = setup();
  const ctx = await ctxFor(kit, q);
  const args = { target: { element: 'frame-1' }, brief: 'punchier headline' };
  near(kit.tools.write!.estimateUsd(args, ctx.post), WILD_CARD_KIT_ESTIMATES.remake);
  const r = okRes(await kit.tools.write!.run(ctx, args));
  assert.match(fx.calls.writer[0]![0]!, /^frame 1: Note from the review: punchier headline/);
  assert.equal(fx.calls.composer.length, 1);
  assert.equal(fx.calls.caption, 1);
  assert.deepEqual(fx.calls.stored.map((s) => s.numbers), [[1]]);
  assert.deepEqual(r.touched, [{ element: 'frame-1', what: 'look' }, { element: 'caption', what: 'words' }]);
  near(r.spentUsd, 0.34);
  const s = await stored(q);
  assert.equal(s.post.words.slots[0]!.text, 'AI agents ship faster, rewritten');
  assert.equal(s.post.words.slots[1]!.text, 'Tools & taste win');
  assert.equal(s.frames[1]!.path, frames[1]!.path);
  assert.equal(s.caption, s.post.caption);
  near(s.post.costUsd, 1.2 + 0.34);
  near((await costRows(q)).reduce((a, x) => a + x.usd, 0), 0.34);
  // Render shows the stored frames and redraws nothing.
  await kit.render(ctx, r.touched);
  assert.equal(fx.calls.composer.length, 1);
});

test('design the whole post: every frame remade, the caption written again from the note; the reviewer’s facts fail is hard', async () => {
  const { q } = await seed();
  const { kit, fx, } = setup();
  const ctx = await ctxFor(kit, q);
  const args = { target: { element: 'post' }, brief: 'a bolder, darker look' };
  near(kit.tools.design!.estimateUsd(args, ctx.post), WILD_CARD_KIT_ESTIMATES.remake);
  const r = okRes(await kit.tools.design!.run(ctx, args));
  assert.match(fx.calls.writer[0]![0]!, /^Note from the review: The frame’s look or layout: a bolder, darker look/);
  assert.deepEqual(fx.calls.stored.map((s) => s.numbers), [[1, 2]]);
  assert.ok(r.summary.includes('frames 1, 2 changed'));
  fx.failFacts();
  const checks = await kit.typeChecks(ctx);
  assert.deepEqual(checks.hard, ['facts: Every number is in the charter (frame 2 says 90%)']);
  assert.equal((await stored(q)).post.review.checks[0]!.pass, false, 'the new review is kept on the post');
  // design on the caption is refused, for free.
  const capDesign = await kit.tools.design!.run(ctx, { target: { element: 'caption' }, brief: 'x' });
  assert.equal(capDesign.ok, false);
  assert.equal(kit.tools.find!.notForThisType, undefined, 'find puts a given picture on a frame (revisions-kit-wild-card-pictures.test.ts)');
});

test('a published post is refused, and nothing is spent', async () => {
  const { q } = await seed({ postedAt: '2026-12-10T15:00:00Z' });
  const { kit, fx } = setup();
  const ctx = await ctxFor(kit, q);
  assert.equal(ctx.post.status, 'published');
  for (const res of [
    await kit.tools.set!.run(ctx, { path: 'caption', value: 'new words' }),
    await kit.tools.write!.run(ctx, { target: { element: 'frame-1' }, brief: 'x' }),
  ]) {
    assert.equal(res.ok, false);
    assert.match((res as { note: string }).note, /published/);
  }
  assert.equal(fx.calls.writer.length + fx.calls.composer.length, 0);
  assert.equal((await stored(q)).caption, 'The first caption #helios');
});

test('claims: the Wild Card worker takes wild_card messages and their Undo; the social worker never does. Undo puts back {caption, frames, post}; a later file change refuses it', async () => {
  const { q, itemId, frames } = await seed();
  const { kit } = setup();
  registerKit(kit);
  try {
    const msg = await createRequest(q, { vertical: 'wild_card', refs: REFS, itemId, by: 'tommy', instruction: 'Frame 2 says it better', kind: 'message' });
    assert.equal(await claimNextRequested(q, { exclude: [...SOCIAL_EXCLUDE] }), null, 'the social worker leaves it');
    const claimed = await claimNextRequested(q, { only: 'wild_card' });
    assert.equal(claimed?.id, msg.id);

    // The agent's run, by hand: snapshot, two changes, render, finish.
    const before = await kit.snapshot(q, REFS);
    await saveSnapshot(q, msg.id, before);
    const ctx = await ctxFor(kit, q);
    okRes(await kit.tools.set!.run(ctx, { path: 'caption', value: 'Changed caption' }));
    const w = okRes(await kit.tools.set!.run(ctx, { path: 'frames/2/punch', value: 'Taste wins' }));
    const out = await kit.render(ctx, w.touched);
    await finishMessage(q, msg.id, { status: 'applied', note: 'done', plan: null, afterFiles: out.files, spendUsd: 0.2 });
    assert.notEqual((await stored(q)).frames[1]!.path, frames[1]!.path);

    const deps = { q, notify: async () => undefined, now: () => new Date() };
    const asked = await undoMessage(deps, itemId, msg.id, 'tommy');
    assert.equal(asked.ok, true, asked.note);
    assert.match(asked.note, /minute or two/, 'Undo runs on the Wild Card worker');
    assert.equal(await claimPendingUndo(q, { exclude: [...SOCIAL_EXCLUDE] }), null, 'the social worker never runs it');
    const pending = await claimPendingUndo(q, { only: 'wild_card' });
    assert.equal(pending?.row.id, msg.id);
    const done = await runPendingUndo(deps, pending!.row, pending!.prior);
    assert.equal(done.ok, true, done.note);
    const s = await stored(q);
    assert.deepEqual({ caption: s.caption, frames: s.frames, post: s.post }, before.recipe);

    // A second message, then the post's frames change outside it: Undo would overwrite that, so it is refused.
    const msg2 = await createRequest(q, { vertical: 'wild_card', refs: REFS, itemId, by: 'tommy', instruction: 'again', kind: 'message' });
    await claimNextRequested(q, { only: 'wild_card' });
    await saveSnapshot(q, msg2.id, await kit.snapshot(q, REFS));
    const ctx2 = await ctxFor(kit, q);
    const w2 = okRes(await kit.tools.set!.run(ctx2, { path: 'frames/1/headline', value: 'Agents ship' }));
    const out2 = await kit.render(ctx2, w2.touched);
    await finishMessage(q, msg2.id, { status: 'applied', note: 'done', plan: null, afterFiles: out2.files, spendUsd: 0.2 });
    const now = (await stored(q)).frames;
    await q(`UPDATE wild_card.posts SET frames = $2::jsonb WHERE id = $1::uuid`, [POST, JSON.stringify([now[0], { ...now[1], path: framePath(POST, 2, 'other') }])]);
    const refused = await undoMessage(deps, itemId, msg2.id, 'tommy');
    assert.equal(refused.ok, false);
    assert.equal(refused.note, CHANGED_AFTER_NOTE);
  } finally {
    restoreRegistryForTest();
  }
});

test('worker split: the social worker excludes wild_card at both places; the Wild Card worker claims only wild_card', () => {
  const social = readFileSync('scripts/social_worker.ts', 'utf8');
  assert.equal((social.match(/exclude: \['explainers', 'reel_ai_drama', 'wild_card'\]/g) ?? []).length, 2);
  const wc = readFileSync('scripts/wild_card_worker.ts', 'utf8');
  assert.match(wc, /only: 'wild_card'/);
  assert.match(wc, /startUpRevisions\(\{ query: socialQuery, filter: revisionsFilter, log \}\)/);
  assert.match(wc, /max: 1,/);
  assert.match(wc, /holdAwake\(\)/);
});

test('a caption set earlier in the message is kept when a frame is remade afterwards', async () => {
  const { createRequest, saveSnapshot } = await import('@/lib/revisions/store');
  const { q, itemId } = await seed();
  const { kit, fx } = setup();
  const msg = await createRequest(q, { vertical: 'wild_card', refs: REFS, itemId, by: 'tommy', instruction: 'Caption, then frame 1', kind: 'message' });
  await q(`UPDATE revisions.requests SET status = 'running' WHERE id = $1`, [msg.id]);
  await saveSnapshot(q, msg.id, await kit.snapshot(q, REFS));
  okRes(await kit.tools.set!.run(await ctxFor(kit, q), { path: 'caption', value: 'My own caption #helios' } as never));
  const r = okRes(await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 'frame-1' }, brief: 'punchier headline' }));
  assert.equal(fx.calls.caption, 0, 'the caption step never ran');
  assert.ok(!r.touched.some((t) => t.element === 'caption'));
  const s = await stored(q);
  assert.equal(s.caption, 'My own caption #helios');
  assert.equal(s.post.caption, 'My own caption #helios');
});

// ── edit_html on frames (agentic revision loop, Task 8) ──────────────────────────────────────────────────────────

const HAND = '<p data-el="punch" class="lit">Tools &amp; taste win</p><div style="color:#ff5e1a">hand made</div>';

test('edit_html frame renders without the composer', async () => {
  const { q, frames } = await seed();
  const { kit, fx } = setup();
  const store = kit.html!;
  assert.deepEqual(store.elements((await kit.load(q, REFS))!), ['frame-1', 'frame-2']);
  assert.match((htmlRead(await store.htmlOf(await ctxFor(kit, q), 'frame-2'))).html, /Tools &amp; taste win/);
  const ctx = await ctxFor(kit, q);
  const r = okRes(await kit.tools.edit_html!.run(ctx, { target: { element: 'frame-2' }, html: HAND }));
  assert.deepEqual(r.touched, [{ element: 'frame-2', what: 'look' }]);
  // The composer, writer, caption step and reviewer were not called; the renderer drew frame 2 only.
  assert.equal(fx.calls.composer.length, 0);
  assert.equal(fx.calls.writer.length, 0);
  assert.deepEqual(fx.calls.drawn, [[2]]);
  assert.deepEqual(fx.calls.stored.map((s) => s.numbers), [[2]]);
  const s = await stored(q);
  assert.equal(s.post.composed.frames[1]!.html, HAND);
  assert.equal(s.post.composed.frames[1]!.handEdited, true);
  assert.equal(s.post.composed.frames[0]!.handEdited, undefined);
  assert.equal(s.frames[0]!.path, frames[0]!.path);
  assert.notEqual(s.frames[1]!.path, frames[1]!.path);
  assert.deepEqual([...store.handEdited((await kit.load(q, REFS))!)], ['frame-2']);
  // Render shows the stored frames and redraws nothing; the words rule keeps the frame out of the composer's stale list.
  await kit.render(ctx, r.touched);
  assert.equal(fx.calls.composer.length, 0);
  assert.deepEqual(staleFrames(s.post), []);
  assert.equal(store.stillOpen('frames/2/punch', 'x'), false);
  assert.equal(store.stillOpen('caption', 'x'), true);
});

test('write on a frame declares the caption follow-on', async () => {
  const { q } = await seed();
  const { kit } = setup();
  const r = okRes(await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 'frame-1' }, brief: 'punchier headline' }));
  assert.deepEqual(r.follows, [{ element: 'caption', what: 'words', why: 'Wild Card captions follow the frame words' }]);
});

test('missing assets on disk come back as a failed tool result, not an end', async () => {
  const { q, frames } = await seed();
  const post = makePost();
  post.assets = [{ element: 'photo', tool: 'photo bank', status: 'ready', file: '/nowhere/photo.jpg', width: 10, height: 10, note: '', frame: 1, source: 'x', costUsd: 0 }] as never;
  await q(`UPDATE wild_card.posts SET post = $2::jsonb WHERE id = $1::uuid`, [POST, JSON.stringify(post)]);
  const { kit, fx } = setup();
  const res = await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 'frame-2' }, html: HAND });
  assert.equal(res.ok, false);
  assert.match(!res.ok ? res.note : '', /working files are not on this machine/);
  // Nothing was saved or drawn.
  assert.deepEqual(fx.calls.drawn, []);
  const s = await stored(q);
  assert.equal(s.post.composed.frames[1]!.handEdited, undefined);
  assert.deepEqual(s.frames.map((f) => f.path), frames.map((f) => f.path));
});

test('a remake of another frame keeps a hand-edited frame, and undo gives back the template', async () => {
  const { q } = await seed();
  const { kit, fx } = setup();
  const snap = await kit.snapshot(q, REFS);
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 'frame-2' }, html: HAND }));
  okRes(await kit.tools.write!.run(await ctxFor(kit, q), { target: { element: 'frame-1' }, brief: 'punchier headline' }));
  assert.equal(fx.calls.composer.length, 1);
  const s = await stored(q);
  assert.equal(s.post.composed.frames[1]!.html, HAND, 'the composer\'s own drawing of frame 2 was not kept');
  assert.equal(s.post.composed.frames[1]!.handEdited, true);
  assert.equal(fx.calls.stored.at(-1)!.numbers.includes(2), false, 'frame 2 was not stored again');
  await kit.restore(q, REFS, snap);
  assert.deepEqual([...kit.html!.handEdited((await kit.load(q, REFS))!)], []);
});

test('find on a hand-edited frame swaps the picture\'s file inside its HTML and draws it without the composer', async () => {
  const { q } = await seed();
  const old = path.join(mkdtempSync(path.join(tmpdir(), 'wc-asset-')), 'photo.jpg');
  writeFileSync(old, 'old picture');
  const post = makePost();
  post.assets = [{ element: 'photo', tool: 'photo bank', status: 'ready', file: old, width: 10, height: 10, note: '', frame: 2, source: 'x', costUsd: 0 }] as never;
  post.charter.frames.frames[1]!.elements.push({ name: 'photo', kind: 'picture', tags: [], what: 'a photo', text: '', says: '', room: '' } as never);
  await q(`UPDATE wild_card.posts SET post = $2::jsonb WHERE id = $1::uuid`, [POST, JSON.stringify(post)]);
  const { kit, fx } = setup();
  const html = `<div data-el="photo"><img src="${old}"></div><p data-el="punch">Tools &amp; taste win</p>`;
  okRes(await kit.tools.edit_html!.run(await ctxFor(kit, q), { target: { element: 'frame-2' }, html }));
  fx.calls.drawn.length = 0;
  const r = okRes(await kit.tools.find!.run(await ctxFor(kit, q), { target: { element: 'frame-2' }, url: 'https://x.test/p.jpg' }));
  assert.deepEqual(r.touched, [{ element: 'frame-2', what: 'look' }]);
  assert.equal(fx.calls.composer.length, 0, 'the composer did not run');
  assert.deepEqual(fx.calls.drawn, [[2]]);
  const s = await stored(q);
  const f = s.post.composed.frames[1]!;
  const fresh = s.post.assets.find((a) => a.element === 'photo')!.file!;
  assert.notEqual(fresh, old);
  assert.equal(f.handEdited, true);
  assert.ok(f.html.includes(fresh) && !f.html.includes(old), f.html);
  assert.match(f.html, /Tools &amp; taste win/);
});
