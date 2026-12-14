/**
 * AI Drama find and generate on a frame with no picture (a frame `arrange add` or `split` made): the step adds a new
 * piece and fills it, instead of refusing. generate refuses a clip up front, for free. Offline: the fixture's stubs.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Queryable } from '@/lib/explainers/db';
import type { DirectorPlan } from '@/lib/reel-ai-drama/types';
import { createCostMeter } from '@/lib/revisions/caps';
import type { KitCtx, ToolResult } from '@/lib/revisions/kit';
import { DRAMA_CLIP_NOTE } from '@/lib/revisions/kits/reel-ai-drama';
import type { VideoRecipe } from '@/lib/revisions/kits/explainers/video-core';

import { fixture, JOB, REFS, type Fx } from './fixtures/revisions/kits/reel-ai-drama';

async function ctxOf(fx: Fx): Promise<KitCtx> {
  const post = await fx.kit.load(fx.q, REFS);
  assert.ok(post, 'the post loads');
  return { q: fx.q, refs: REFS, post, meter: createCostMeter(2), attachments: [], now: () => new Date('2026-12-10T12:00:00Z') };
}
const recipe = (ctx: KitCtx) => ctx.post.recipe as VideoRecipe;
const okOf = (r: ToolResult) => {
  assert.ok(r.ok, `tool failed: ${r.ok ? '' : `${r.error}: ${r.note}`}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const plan = async (db: Queryable) =>
  JSON.parse((await db.query<{ content: string }>(`SELECT content FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = 'director_plan' ORDER BY seq DESC LIMIT 1`, [JOB])).rows[0]!.content) as DirectorPlan;

async function withNewFrame(o: Parameters<typeof fixture>[0] = {}) {
  const fx = await fixture(o);
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'add', target: { element: 'scene:f2' } }));
  const added = recipe(ctx).scenes[2]!;
  assert.deepEqual(added.media, [], 'a new frame starts with no picture');
  return { fx, ctx, id: added.id };
}

test('generate on a new, empty frame adds a piece with the made picture; it is stored and read back', async () => {
  const { fx, ctx, id } = await withNewFrame();
  const g = okOf(await fx.kit.tools.generate!.run(ctx, { target: { element: `scene:${id}` }, kind: 'image', brief: 'a drawn car with a $1 tag' }));
  assert.equal(g.spentUsd, 0.08);
  const s = recipe(ctx).scenes.find((x) => x.id === id)!;
  assert.equal(s.media.length, 1);
  assert.equal(s.media[0]!.prompt, 'a drawn car with a $1 tag');
  const p = await plan(fx.db);
  assert.deepEqual(p.frames[2]!.blueprint!.pieces.map((x) => x.asset), ['M1']);
  assert.equal(p.frames[1]!.blueprint!.pieces[0]!.asset, 'V1', 'the other frames keep their pictures');
  const again = await fx.kit.load(fx.q, REFS);
  assert.equal((again!.recipe as VideoRecipe).scenes[2]!.media.length, 1, 'the new piece is read back from the plan');
});

test('find with a link on a new, empty frame (a path to the frame) adds a piece with the found picture', async () => {
  const { fx, ctx, id } = await withNewFrame();
  okOf(await fx.kit.tools.find!.run(ctx, { target: { path: `scenes/${id}` }, url: 'https://img.test/car.png' }));
  const s = recipe(ctx).scenes.find((x) => x.id === id)!;
  assert.equal(s.media[0]!.url, 'https://img.test/car.png');
  assert.deepEqual((await plan(fx.db)).frames[2]!.blueprint!.pieces.map((x) => x.asset), ['V2']);
});

test('a failed find on a new frame leaves no empty piece behind', async () => {
  const { fx, ctx, id } = await withNewFrame({ noPhotoRoute: true });
  const before = JSON.stringify(recipe(ctx));
  const r = await fx.kit.tools.find!.run(ctx, { target: { element: `scene:${id}` }, query: 'a car' });
  assert.equal(r.ok, false, 'the photo route found nothing, so find fails');
  assert.match((r as { note: string }).note, /no photo found/);
  assert.equal(JSON.stringify(recipe(ctx)), before);
  assert.deepEqual(((await fx.kit.load(fx.q, REFS))!.recipe as VideoRecipe).scenes[2]!.media, []);
});

test('a frame that is not there is refused, naming a target that exists; the code-built close takes no picture', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const gone = await fx.kit.tools.generate!.run(ctx, { target: { element: 'scene:nope' }, kind: 'image', brief: 'x' });
  assert.equal(gone.ok, false);
  const close = await fx.kit.tools.generate!.run(ctx, { target: { element: 'scene:f3' }, kind: 'image', brief: 'x' });
  assert.equal(close.ok, false);
  assert.match((close as { note: string }).note, /built by code.*scenes\/f1\/media\/p1/);
  assert.equal(close.spentUsd, 0);
});

test('generate with kind clip is refused for free: AI Drama makes stills only', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const before = JSON.stringify(recipe(ctx));
  const r = await fx.kit.tools.generate!.run(ctx, { target: { path: 'scenes/f1/media/p1' }, kind: 'clip', brief: 'the dealer waving' });
  assert.equal(r.ok, false);
  assert.equal((r as { error: string }).error, 'not_for_this_type');
  assert.equal((r as { note: string }).note, DRAMA_CLIP_NOTE);
  assert.equal(r.spentUsd, 0);
  assert.equal(JSON.stringify(recipe(ctx)), before);
});

test('voice with words on a new, empty frame adds its first line, priced and recorded like any line', async () => {
  const { fx, ctx, id } = await withNewFrame();
  const args = { target: { element: `scene:${id}` }, text: 'And then it sold the car.' };
  assert.equal(fx.kit.tools.voice!.estimateUsd(args, ctx.post), 0.05);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, args));
  const s = recipe(ctx).scenes.find((x) => x.id === id)!;
  assert.equal(s.lines.length, 1);
  assert.equal(s.lines[0]!.text, 'And then it sold the car.');
  assert.deepEqual(fx.voiced, [[s.number]], 'only the new frame was voiced');
  assert.match(v.summary, new RegExp(`re-recorded ${s.lines[0]!.id}`));
  const p = await plan(fx.db);
  assert.deepEqual(p.frames[2]!.line_ids, [s.lines[0]!.id]);
});
