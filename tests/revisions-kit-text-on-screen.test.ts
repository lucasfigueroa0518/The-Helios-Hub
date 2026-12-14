/**
 * Revisions that do anything: the text on screen kit (`reels`) on PGlite with the real reels and spine
 * schema files plus db/revisions_kit_text_on_screen.sql. Offline: storage, ffmpeg, the text engine, the
 * copy, scene and motion writers, the image model and the video model are all stubs. One small reel.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { volumeOfDb } from '@/lib/revisions/kits/text-on-screen';
import { recipeKey, type Reel } from '@/lib/revisions/kits/text-on-screen/recipe';
import { sqlReelStore } from '@/lib/revisions/kits/text-on-screen/store';
import { STALE_NOTE } from '@/lib/revisions/toolbox';
import type { Query } from '@/lib/social/store/pg';

import { COPY, NEW_COPY, REFS, seedReel, setup, VIDEO, VISUAL } from './fixtures/revisions/kits/text-on-screen';

async function seed(o: { lock?: boolean } = {}) {
  return (await seedReel(o)).q;
}

async function ctxFor(kit: RevisionKit, q: Query, attachments: KitCtx['attachments'] = []): Promise<KitCtx> {
  const post = (await kit.load(q, REFS))!;
  return { q, refs: REFS, post, meter: createCostMeter(100), attachments, now: () => new Date() };
}
const read = async (q: Query) => (await sqlReelStore.read(q, REFS))!;
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : r.note);
  return r as Extract<ToolResult, { ok: true }>;
};
/** The recipe with one dotted path removed, for "only this changed". */
function without(r: Reel, ...paths: string[]): unknown {
  const c = JSON.parse(JSON.stringify(r));
  for (const p of paths) {
    const keys = p.split('.');
    let o = c;
    for (const k of keys.slice(0, -1)) o = o[k];
    delete o[keys[keys.length - 1]];
  }
  return c;
}

test('coverage: every text on screen leaf has a tool the kit implements', () => {
  const { kit } = setup();
  for (const leaf of TYPE_LEAVES.reels) {
    assert.ok(LEAF_TOOLS[leaf].some((t) => t in kit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf].join(', ')}`);
  }
});

test('load: the view has every element with stable paths', async () => {
  const q = await seed();
  const { kit } = setup();
  const post = (await kit.load(q, REFS))!;
  const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
  for (const p of ['words/text', 'words/full_story_cue', 'plate/design', 'hook/type', 'hook/timing', 'hook/sound', 'look/grade', 'scene/prompt', 'motion/prompt', 'caption/text', 'caption/call_to_action', 'caption/viewer_stake', 'caption/sources', 'hashtags/list', 'music/song', 'music/song_volume', 'music/clip_volume', 'cover/at_ms', 'cover/url']) {
    assert.ok(paths.includes(p), p);
  }
  assert.equal(post.status, 'review');
  assert.equal((post.recipe as Reel).motion.hook, 'glitch');
  assert.equal((post.recipe as Reel).music.audioId, 'song-a');
});

test('set on free fields changes only that field (caption, hashtags, volume, cover)', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const cases: Array<[string, unknown, string]> = [
    ['caption/text', 'A different caption.', 'caption.text'],
    ['hashtags/list', ['ai', '#openai', '#tests'], 'caption.hashtags'],
    ['music/song_volume', 40, 'mix.song'],
    ['cover/at_ms', 2500, 'cover.atMs'],
  ];
  for (const [p, value, field] of cases) {
    const before = await read(q);
    ok(await kit.tools.set!.run(ctx, { path: p, value }));
    const after = await read(q);
    assert.deepEqual(without(after, field), without(before, field), p);
    assert.notDeepEqual(after, before, p);
  }
  const r = await read(q);
  assert.deepEqual(r.caption.hashtags, ['#ai', '#openai', '#tests']);
  assert.equal(r.mix.song, 40);
  assert.equal(r.cover.atMs, 2500);
  assert.equal(calls.image + calls.kling.length + calls.plates.length, 0, 'B tools call no model and render nothing');
});

test('set words goes to the draft; render re-lays words, hook and sound over the clean clip under new names (G3)', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const res = ok(await kit.tools.set!.run(ctx, { path: 'words/text', value: NEW_COPY }));
  assert.equal(res.factsChanged, true);
  const mid = await read(q);
  assert.equal(mid.words.onScreenCopy, COPY, 'the stored words wait for render');
  assert.equal(mid.draft.onScreenCopy, NEW_COPY);
  const out = await kit.render(ctx, res.touched);
  assert.deepEqual(calls.plates, [NEW_COPY]);
  assert.deepEqual(calls.overlays, ['glitch']);
  assert.deepEqual(calls.sfx, ['glitch-strobe.wav']);
  assert.equal(calls.kling.length + calls.image, 0);
  const r = await read(q);
  assert.equal(r.words.onScreenCopy, NEW_COPY);
  assert.deepEqual(r.draft, {});
  assert.match(r.video.path!, /reel\.revid1\.mp4$/);
  assert.notEqual(r.still.visualJobId, VISUAL);
  assert.ok(!out.files.includes(`${VIDEO}/reel.mp4`) && !out.files.includes(`${VISUAL}/frame.png`), 'render writes new names');
  assert.ok(out.files.includes(`${VIDEO}/raw.revid1.mp4`));
  assert.match(r.motion.record!, /^Hook: glitch\nHook timing: strobe\nHook SFX: glitch-strobe.wav/);
});

test('words that do not fit are refused and nothing is written', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  const before = await read(q);
  const res = await kit.tools.set!.run(ctx, { path: 'words/text', value: `${NEW_COPY} TOO LONG` });
  assert.equal(res.ok, false);
  assert.deepEqual(await read(q), before);
});

test('a locked reel is not changed', async () => {
  const q = await seed({ lock: true });
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  const before = await read(q);
  const res = await kit.tools.set!.run(ctx, { path: 'caption/text', value: 'x' });
  assert.equal(res.ok, false);
  assert.match(res.ok ? '' : res.note, /locked/);
  assert.deepEqual(await read(q), before);
});

test('snapshot → changes → render → restore gives the original back', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  const snap = await kit.snapshot(q, REFS);
  ok(await kit.tools.set!.run(ctx, { path: 'words/text', value: NEW_COPY }));
  ok(await kit.tools.set!.run(ctx, { path: 'hook/type', value: 'vhs' }));
  ok(await kit.tools.score!.run(ctx, { op: 'music', pick: 'song-b' }));
  ok(await kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1200 } }));
  ok(await kit.tools.set!.run(ctx, { path: 'hashtags/list', value: ['#x', '#y', '#z'] }));
  await kit.render(ctx, []);
  assert.notEqual(recipeKey(await read(q)), recipeKey(snap.recipe as Reel));
  await kit.restore(q, REFS, snap);
  assert.equal(recipeKey(await read(q)), recipeKey(snap.recipe as Reel));
  assert.deepEqual((await kit.snapshot(q, REFS)).files, snap.files);
});

test('set grade never calls a model; its estimate prices the new still and clip; render makes them', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  assert.ok(kit.tools.set!.estimateUsd({ path: 'look/grade', value: 'paper' }, ctx.post) > 0.6);
  assert.equal(kit.tools.set!.estimateUsd({ path: 'caption/text', value: 'x' }, ctx.post), 0);
  ok(await kit.tools.set!.run(ctx, { path: 'look/grade', value: 'paper' }));
  assert.equal(calls.image + calls.kling.length, 0);
  await kit.render(ctx, [{ element: 'look', what: 'look' }]);
  assert.equal(calls.image, 1);
  assert.equal(calls.kling.length, 1);
  const r = await read(q);
  assert.equal(r.still.grade, 'paper');
  assert.match(r.motion.record!, /Motion: .*paper/);
  assert.ok(ctx.meter.spent > 0.6);
});

test('generate clip runs the motion writer with the brief and the video model, then render commits it', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const res = ok(await kit.tools.generate!.run(ctx, { target: { element: 'motion' }, kind: 'clip', brief: 'slower, calmer' }));
  assert.deepEqual(calls.motion, ['slower, calmer']);
  assert.equal(calls.kling.length, 1);
  assert.ok(res.spentUsd > 0.4);
  await kit.render(ctx, res.touched);
  const r = await read(q);
  assert.equal(r.video.higgsfieldJobId, 'fal-2');
  assert.match(r.motion.kling, /slow dolly out/);
});

test('score: song choice and volume; song timing and later sounds are outside limits', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  ok(await kit.tools.score!.run(ctx, { op: 'music', query: 'Second', level_db: -6 }));
  let r = await read(q);
  assert.equal(r.music.audioId, 'song-b');
  assert.equal(r.mix.song, volumeOfDb(-6));
  const late = await kit.tools.score!.run(ctx, { op: 'music', pick: 'song-a', target: { at_ms: 4000 } });
  assert.equal(late.ok ? '' : late.error, 'not_for_this_type');
  const timed = await kit.tools.time!.run(ctx, { op: 'place', what: 'music', at_ms: 3000 });
  assert.equal(timed.ok ? '' : timed.error, 'not_for_this_type');
  ok(await kit.tools.score!.run(ctx, { op: 'sfx', pick: 'none' }));
  await kit.render(ctx, []);
  r = await read(q);
  assert.equal(r.hookSound, 'none');
  assert.match(r.motion.record!, /Hook SFX: none/);
});

test('hook: time sets the pattern, another effect’s sound is muxed', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  ok(await kit.tools.time!.run(ctx, { op: 'place', what: 'hook', at_ms: 0, end_ms: 600 }));
  const off = await kit.tools.time!.run(ctx, { op: 'move', what: 'hook', at_ms: 2000 });
  assert.equal(off.ok ? '' : off.error, 'bad_args');
  ok(await kit.tools.score!.run(ctx, { op: 'sfx', pick: 'vhs' }));
  await kit.render(ctx, []);
  assert.deepEqual(calls.sfx, ['vhs-tail.wav']);
  assert.equal((await read(q)).motion.timing, 'tail');
});

test('design (G6): a custom text plate is drawn by the text engine; bad briefs and off-band plates are reported', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  const badBrief = await kit.tools.design!.run(ctx, { target: { element: 'words' }, brief: 'make it bigger' });
  assert.equal(badBrief.ok ? '' : badBrief.error, 'bad_args');
  const res = ok(await kit.tools.design!.run(ctx, { target: { element: 'words' }, brief: '{"center_y":0.8,"font_px":80}' }));
  assert.deepEqual(res.setAside?.map((s) => s.where), ['plate']);
  await kit.render(ctx, res.touched);
  assert.deepEqual(calls.custom, [{ center_y: 0.8, font_px: 80 }]);
  assert.deepEqual((await read(q)).plate, { center_y: 0.8, font_px: 80 });
  const checks = await kit.typeChecks(ctx);
  assert.ok(checks.soft.some((s) => s.where === 'plate'));
});

test('cover (G7): arrange cover and set cover/url store the fields', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  ok(await kit.tools.set!.run(ctx, { path: 'cover/url', value: 'https://img.test/c.png' }));
  ok(await kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 900 } }));
  const row = (await q(`SELECT cover_at_ms, cover_url FROM reels.video_jobs WHERE id = $1`, [VIDEO])).rows[0];
  assert.deepEqual({ ...row }, { cover_at_ms: 900, cover_url: null });
  const add = await kit.tools.arrange!.run(ctx, { op: 'add', target: { element: 'words' } });
  assert.equal(add.ok ? '' : add.error, 'not_for_this_type');
});

test('checks: a number or quote not in the sources is hard; house rules are soft', async () => {
  const q = await seed();
  const { kit } = setup();
  const ctx = await ctxFor(kit, q);
  ok(await kit.tools.set!.run(ctx, { path: 'caption/text', value: 'Over 40 teams tried it and "nobody noticed for a week".' }));
  assert.deepEqual((await kit.factCheck(ctx)).hard, []);
  ok(await kit.tools.set!.run(ctx, { path: 'caption/text', value: 'Over 90 teams tried it and "everyone loved it right away".' }));
  const fc = await kit.factCheck(ctx, [{ element: 'caption' }]);
  assert.equal(fc.hard.length, 2);
  ok(await kit.tools.set!.run(ctx, { path: 'hashtags/list', value: ['#one'] }));
  const tc = await kit.typeChecks(ctx);
  assert.deepEqual(tc.hard, []);
  assert.ok(tc.soft.some((s) => s.where === 'hashtags'));
});

test('find (G1): a supplied image becomes the background with a new clip; no link is outside this type', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q, [{ id: 'att1', kind: 'image', url: 'https://up.test/a.jpg' }]);
  const none = await kit.tools.find!.run(ctx, { target: { element: 'scene' } });
  assert.equal(none.ok ? '' : none.error, 'not_for_this_type');
  // Search words go to the photo route; its hit is the background.
  ok(await kit.tools.find!.run(ctx, { target: { element: 'scene' }, query: 'a server room' }));
  assert.deepEqual(calls.routes, ['a server room']);
  assert.equal(calls.vertical, 1);
  calls.vertical = 0;
  calls.kling.length = 0;
  const { kit: k2, calls: c2 } = setup({ route: null });
  const miss = await k2.tools.find!.run(await ctxFor(k2, q), { target: { element: 'scene' }, query: 'zzz' });
  assert.equal(miss.ok, false);
  assert.match(miss.ok ? '' : miss.note, /No photo found for "zzz"/);
  assert.equal(c2.vertical, 0);
  ok(await kit.tools.find!.run(ctx, { target: { element: 'scene' }, attachment_id: 'att1' }));
  assert.equal(calls.vertical, 1);
  assert.equal(calls.image, 0);
  assert.equal(calls.kling.length, 1);
  await kit.render(ctx, []);
  const r = await read(q);
  assert.match(r.still.scene, /supplied image/);
  assert.equal(r.still.render.suppliedFrom, 'https://up.test/a.jpg');
});

test('write: the copy writer gets the brief; the in-range copy is kept', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  ok(await kit.tools.write!.run(ctx, { target: { element: 'words' }, brief: 'say nobody noticed' }));
  assert.deepEqual(calls.rewrite, ['say nobody noticed']);
  assert.equal((await read(q)).draft.onScreenCopy, NEW_COPY);
  ok(await kit.tools.write!.run(ctx, { target: { path: 'caption/call_to_action' }, brief: 'shorter' }));
  const r = await read(q);
  assert.equal(r.caption.callToAction, 'Follow.');
  assert.equal(r.caption.text, 'OpenAI shipped it quietly.', 'only the addressed caption field changed');
});

test('stale write: a reel changed after the agent read it is not overwritten (item 8)', async () => {
  const q = await seed();
  const { kit } = setup();
  const mine = await ctxFor(kit, q);
  const theirs = await ctxFor(kit, q);
  ok(await kit.tools.set!.run(theirs, { path: 'caption/call_to_action', value: 'Save this.' }));
  const r = await kit.tools.set!.run(mine, { path: 'caption/text', value: 'Changed from an old read.' });
  assert.ok(!r.ok && r.error === 'failed' && r.note === STALE_NOTE, JSON.stringify(r));
  const after = await read(q);
  assert.equal(after.caption.text, 'OpenAI shipped it quietly.', 'nothing was saved');
  assert.equal(after.caption.callToAction, 'Save this.', 'the other change stays');
});

test('item 4: write and design take a default target; generate and design need no brief; time remove needs no at_ms', async () => {
  const q = await seed();
  const { kit, calls } = setup();
  const ctx = await ctxFor(kit, q);
  ok(await kit.tools.write!.run(ctx, { target: {}, brief: 'say nobody noticed' }));
  assert.equal((await read(q)).draft.onScreenCopy, NEW_COPY, 'write with no target rewrites the words');
  const d = ok(await kit.tools.design!.run(await ctxFor(kit, q), { target: {}, brief: '{"font_px":80}' }));
  assert.deepEqual(d.touched, [{ element: 'plate', what: 'look' }]);
  assert.deepEqual((await read(q)).draft.plate, { font_px: 80 });
  ok(await kit.tools.design!.run(await ctxFor(kit, q), { target: {} } as never));
  assert.equal((await read(q)).draft.plate ?? null, null, 'design with no brief is the house plate');
  ok(await kit.tools.generate!.run(await ctxFor(kit, q), { target: {}, kind: 'clip' } as never));
  assert.deepEqual(calls.motion, [null], 'generate with no brief re-draws the same scene');
  const off = ok(await kit.tools.time!.run(await ctxFor(kit, q), { op: 'remove', what: 'hook' } as never));
  assert.match(off.summary, /No opening effect/);
});
