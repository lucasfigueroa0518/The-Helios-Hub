/**
 * Revisions that do anything: the Explainers kit, on PGlite (the real explainers and social hub schemas) and a tiny
 * three-frame working folder in a temp dir. Offline: the writer, HeyGen voice, music search, scene rebuild, render,
 * contact sheet, storage and every command (node scripts, ffmpeg) are stubs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, ToolResult } from '@/lib/revisions/kit';
import { OK_LINE_VIDEO_USD } from '@/lib/revisions/agent';
import { EXPLAINERS_ESTIMATES, explainersKit, explainersProductionUsd, explainersSceneUsd } from '@/lib/revisions/kits/explainers';
import { musicFilter, scriptByFrame } from '@/lib/revisions/kits/explainers/files';
import { planRender, type VideoRecipe } from '@/lib/revisions/kits/explainers/video-core';
import { createRequest, saveSnapshot } from '@/lib/revisions/store';
import { STALE_NOTE } from '@/lib/revisions/toolbox';
import type { Query } from '@/lib/social/store/pg';

import { designedModule, fixture, JOB, OLD_VIDEO, REFS, type Fx } from './fixtures/revisions/kits/explainers';
import { contentItem } from './fixtures/revisions/kits/harness';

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

test('every Explainers leaf has a tool, and the live kit imports without opening anything', () => {
  for (const leaf of TYPE_LEAVES.explainers) assert.ok(LEAF_TOOLS[leaf]!.some((t) => t in explainersKit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf]!.join(', ')}`);
  assert.equal(explainersKit.vertical, 'explainers');
});

test('load reads the folder: frames, spoken lines, sound events, the bed and the caption', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const r = recipe(ctx);
  assert.deepEqual(r.scenes.map((s) => s.id), ['01-opener', '02-gap', '03-dictionary']);
  assert.equal(r.scenes[1]!.lines[0]!.text, 'How do you know a letter came without checking?');
  assert.equal(r.scenes[0]!.code_owned, true, 'the opener is code-built');
  assert.equal(r.music.track, 'Marching Band');
  assert.equal(r.sfx.events.length, 1);
  assert.equal(r.sfx.events[0]!.at_ms, 3500 + 500, 'events are in reel time');
  assert.deepEqual(r.caption.hashtags, ['#webhooks', '#ai', '#automation']);
  assert.equal(r.clock?.total_ms, 12_500);
  assert.ok(ctx.post.view.elements.some((e) => e.id === 'scene:02-gap'));
});

test('set changes only the addressed field; a voice change waits for voice; the caption is a new row', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const before = fs.readFileSync(path.join(fx.dir, 'STORYBOARD.md'), 'utf8');
  const r1 = okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/lines/v-02-gap/text', value: 'How would you know a letter came?' }));
  assert.ok(r1.touched.some((t) => t.element === 'scene:02-gap' && t.what === 'words'));
  const script = fs.readFileSync(path.join(fx.dir, 'SCRIPT.md'), 'utf8');
  assert.match(script, /How would you know a letter came\?/);
  assert.match(script, /A webhook rings your app/, 'other lines kept');
  const after = fs.readFileSync(path.join(fx.dir, 'STORYBOARD.md'), 'utf8');
  const block = (s: string, n: number) => s.split(/^## /m).find((b) => b.startsWith(`Frame ${n}`));
  assert.equal(block(after, 1), block(before, 1), 'frame 1 untouched');
  assert.equal(block(after, 3), block(before, 3), 'frame 3 untouched');
  assert.equal(recipe(ctx).scenes[1]!.lines[0]!.voiced, false, 'the line waits for its voice');
  const checks = await fx.kit.typeChecks(ctx);
  assert.ok(checks.hard.some((h) => /not re-recorded/.test(h)), 'an unvoiced line is a hard check');

  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'A webhook is the flag on your mailbox.' }));
  const { rows } = await fx.db.query<{ content: string }>(`SELECT content FROM explainers.artifacts WHERE job_id = $1 AND kind = 'post_caption' ORDER BY seq DESC LIMIT 1`, [JOB]);
  assert.equal(rows[0]!.content, 'A webhook is the flag on your mailbox.\n\n#webhooks #ai #automation');
});

test('house rules bend (soft) and say so; facts never bend (hard)', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const r = okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/transition', value: 'fade' }));
  assert.ok(r.setAside?.length, 'a non-cut transition is set aside, not refused');
  const soft = await fx.kit.typeChecks(ctx);
  assert.ok(soft.soft.some((s) => /transition|cut/i.test(s.rule)));
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/03-dictionary/lines/v-03-dictionary/text', value: 'A webhook rings 47 apps the moment something happens.' }));
  const facts = await fx.kit.factCheck(ctx);
  assert.ok(facts.hard.some((h) => h.includes('"47"')), 'a new number is a hard fact failure');
  assert.ok(!facts.hard.some((h) => h.includes('"30"')), 'a number in the topic passes');
});

test('voice re-records only the changed line, and render runs the chain downstream of it into NEW files (G3)', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' }));
  assert.deepEqual(fx.voiced, [[2]], 'only frame 2 is voiced');
  assert.equal(v.spentUsd, 0.05);
  assert.equal(recipe(ctx).scenes[1]!.lines[0]!.voiced, true);
  const meta = JSON.parse(fs.readFileSync(path.join(fx.dir, 'audio_meta.json'), 'utf8'));
  assert.equal(meta.voices.find((x: { frame: number }) => x.frame === 1).words[0].text, 'In', 'other voices kept');
  const plan = planRender(recipe(ctx), v.touched);
  assert.deepEqual(plan.steps, ['pace', 'music', 'sfx', 'captions', 'mix', 'assemble', 'video', 'store']);

  fx.calls.length = 0;
  const out = await fx.kit.render(ctx, v.touched);
  const order = fx.calls.map((c) => c.split(' ').slice(0, 3).join(' '));
  const at = (s: string) => order.findIndex((c) => c.includes(s));
  assert.ok(at('sync-durations') >= 0 && at('sync-durations') < at('pace.mjs') && at('pace.mjs') < at('captions.mjs') && at('captions.mjs') < at('assemble-index.mjs'), `order: ${order.join(' | ')}`);
  assert.ok(out.files.some((f) => /video\.rev\w+\.mp4$/.test(f)), 'the new video has a new name');
  assert.ok(!out.files.includes(OLD_VIDEO));
  const fresh = out.files.find((f) => /video\.rev\w+\.mp4$/.test(f))!;
  assert.ok(fs.existsSync(path.join(fx.storage, fresh)));
  const { rows } = await fx.db.query<{ storage_path: string }>(`SELECT storage_path FROM explainers.artifacts WHERE job_id = $1 AND kind = 'video' ORDER BY seq`, [JOB]);
  assert.deepEqual(rows.map((r) => r.storage_path), [OLD_VIDEO, fresh], 'the old pointer stays; a new one is added');
});

test('a scene is priced at its real cost: the job’s spend over its scenes; only a job with no spend uses the cap share (live 2026-12-13)', () => {
  assert.equal(explainersSceneUsd(54, 23.3, 7), 3.33, 'a $23.30 Explainer of 7 scenes: $3.33 a scene, not $13.50');
  assert.equal(explainersSceneUsd(8, 0, 3), 2, 'no recorded spend: a quarter of the cap');
  assert.equal(explainersSceneUsd(null, null, 0), 2, 'nothing known: a quarter of the default cap');
});

test('one cost plan prices a scene once, however many of its fields it changes (live 2026-12-13: $81 for 3 scenes)', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const set = fx.kit.tools.set!;
  const scene = set.estimateUsd({ path: 'scenes/02-gap/shows', value: 'x' }, ctx.post);
  assert.ok(scene > 0);
  const plan = {};
  const steps = [
    set.estimateUsd({ path: 'scenes/02-gap/shows', value: 'x' }, ctx.post, plan),
    set.estimateUsd({ path: 'scenes/02-gap/shots', value: 'x' }, ctx.post, plan),
    fx.kit.tools.arrange!.estimateUsd({ op: 'add', target: {}, to: 3 }, ctx.post, plan),
  ];
  assert.deepEqual(steps, [scene, 0, scene], 'the second field of a scene already rebuilt adds nothing; another scene still counts');
  // Without a plan each step is still priced alone (the per-step check before a paid step runs).
  assert.equal(set.estimateUsd({ path: 'scenes/02-gap/shots', value: 'x' }, ctx.post), scene);
});

test('a frame’s look rebuilds that frame only, at the scene rebuild’s cost', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.set!.estimateUsd({ path: 'scenes/02-gap/shows', value: 'x' }, ctx.post), explainersSceneUsd(8, 2, 3), 'the job’s real $2 spend over its 3 scenes');
  const r = okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/shows', value: 'The critter opens the mailbox' }));
  await fx.kit.render(ctx, r.touched);
  assert.deepEqual(fx.rebuilt, ['02-gap']);
  assert.ok(ctx.meter.spent >= 0.5, 'the rebuild charged the meter');
  assert.equal(recipe(ctx).scenes[1]!.stale, false, 'nothing is stale after render');
  assert.match(fs.readFileSync(path.join(fx.dir, 'STORYBOARD.md'), 'utf8'), /- scene: The critter opens the mailbox/);
});

test('time and score: music changes over time and sound effects are B tools', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'music:drop', at_ms: 4000, end_ms: 5000 }));
  assert.equal(recipe(ctx).music.changes[0]!.action, 'drop');
  assert.match(musicFilter(recipe(ctx)), /between\(t,4\.000,5\.000\)\*0\.0000/, 'the bed drops from 4 s to 5 s');
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'sfx:impact:door', at_ms: 9000 }));
  const ev = JSON.parse(fs.readFileSync(path.join(fx.dir, 'assets', 'frames', '03-dictionary.events.json'), 'utf8'));
  assert.equal(ev[0].t, 0.5, 'saved in its frame’s time');
  okOf(await fx.kit.tools.score!.run(ctx, { op: 'mix', target: { element: 'music' }, level_db: -6 }));
  assert.equal(recipe(ctx).mix.music_db, -6);
  const m = okOf(await fx.kit.tools.score!.run(ctx, { op: 'music', query: 'upbeat brass' }));
  assert.equal(recipe(ctx).music.track, 'Track for upbeat brass');
  assert.ok(m.touched.some((t) => t.element === 'music'));
});

test('snapshot, change, restore gives back the original exactly', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const original = structuredClone(ctx.post.recipe);
  const files = () => ['STORYBOARD.md', 'SCRIPT.md', 'audio_meta.json'].map((f) => fs.readFileSync(path.join(fx.dir, f), 'utf8'));
  const before = files();
  const snap = await fx.kit.snapshot(fx.q, REFS);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'A new question?' }));
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'Changed.' }));
  await fx.kit.render(ctx, v.touched);
  await fx.kit.restore(fx.q, REFS, snap);
  assert.deepEqual(files(), before);
  const back = await fx.kit.load(fx.q, REFS);
  assert.deepEqual(back!.recipe, original);
  assert.ok(back!.files.includes(OLD_VIDEO), 'the old video is pointed at again');
});

test('without the working folder: scene tools fail plainly, the caption still changes', async () => {
  const fx = await fixture({ folder: false });
  const ctx = await ctxOf(fx);
  assert.equal(recipe(ctx).folder, false);
  const r = await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/shows', value: 'x' });
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.error === 'failed' && /working files/i.test(r.note), !r.ok ? r.note : '');
  const v = await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'x' });
  assert.equal(v.ok, false);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'Still works.' }));
});

test('drawn type: find, generate and a cover say not for this type; swap asks for a new render', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  // A drawn type has no find or generate: both say so in the type's words (and are not counted as coverage).
  for (const r of [await fx.kit.tools.find!.run(ctx, { target: {}, url: 'https://x.test/a.jpg' }), await fx.kit.tools.generate!.run(ctx, { target: {}, kind: 'image', brief: 'x' })]) {
    assert.ok(!r.ok && r.error === 'not_for_this_type' && /Explainers are drawn/.test(r.note), JSON.stringify(r));
  }
  assert.ok(fx.kit.tools.find!.notForThisType && fx.kit.tools.generate!.notForThisType);
  const cover = await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } });
  assert.ok(!cover.ok && cover.error === 'not_for_this_type');
  const s = okOf(await fx.kit.tools.swap_item!.run(ctx, { target: {}, topic: 'RAG' }));
  assert.match(s.summary, /RAG/);
  const w = okOf(await fx.kit.tools.write!.run(ctx, { target: { element: 'scene:02-gap' }, brief: 'warmer' }));
  assert.equal(w.spentUsd, 0.01);
  assert.match(w.summary, /run voice/);
});

test('stale write: a reel changed after the agent read it is not overwritten (item 8)', async () => {
  const fx = await fixture();
  const mine = await ctxOf(fx);
  const theirs = await ctxOf(fx);
  okOf(await fx.kit.tools.set!.run(theirs, { path: 'caption/text', value: 'Changed by someone else.' }));
  const script = fs.readFileSync(path.join(fx.dir, 'SCRIPT.md'), 'utf8');
  const r = await fx.kit.tools.set!.run(mine, { path: 'scenes/02-gap/lines/v-02-gap/text', value: 'From an old read.' });
  assert.ok(!r.ok && r.error === 'failed' && r.note === STALE_NOTE, JSON.stringify(r));
  assert.equal(fs.readFileSync(path.join(fx.dir, 'SCRIPT.md'), 'utf8'), script, 'nothing was saved');
});

// ── Toolbox review fixes (build-reports/review-toolbox.md) ─────────────────

test('M1: every change that leaves a scene to rebuild is priced per scene rebuilt (design, name, design_brief, add, split; a pin is refused)', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const scene = explainersSceneUsd(8, 2, 3); // the job's real $2 spend over its 3 scenes
  assert.equal(scene, 0.67);
  const t = fx.kit.tools;
  // design on a code-built scene: the scene designer writes its module, mounted at render (no rebuild to price).
  assert.equal(t.design!.estimateUsd({ target: { element: 'scene:01-opener' }, brief: 'a custom opener' }, ctx.post), EXPLAINERS_ESTIMATES.design);
  // set on paths the old path list missed.
  assert.equal(t.set!.estimateUsd({ path: 'scenes/02-gap/name', value: 'The question' }, ctx.post), scene);
  assert.equal(t.set!.estimateUsd({ path: 'scenes/02-gap/design_brief', value: 'warmer' }, ctx.post), scene);
  // A code-built scene's look without a brief only re-mounts its bank: free, as render does it.
  assert.equal(t.set!.estimateUsd({ path: 'scenes/01-opener/look', value: 'mechanism' }, ctx.post), 0);
  // arrange add with no target element.
  assert.equal(t.arrange!.estimateUsd({ op: 'add', target: {}, to: 3 }, ctx.post), scene);
  // split: both halves are rebuilt.
  const two = structuredClone(ctx.post);
  const gap = (two.recipe as VideoRecipe).scenes[1]!;
  gap.lines.push({ ...gap.lines[0]!, id: 'v-02-gap-2', text: 'Then the flag goes up.' });
  assert.equal(t.arrange!.estimateUsd({ op: 'split', target: { element: 'scene:02-gap' } }, two), 2 * scene);
  // time pinning a scene field to a word is refused (no render applies a pin; 2026-12-11), so it costs nothing.
  assert.equal(t.time!.estimateUsd({ op: 'place', what: 'scenes/02-gap/shows', at_ms: 4000 }, ctx.post), 0);

  // What was priced is what render spends: the designed opener is mounted from its code, no scene builder.
  okOf(await t.design!.run(ctx, { target: { element: 'scene:01-opener' }, brief: 'a custom opener' }));
  await fx.kit.render(ctx, [{ element: 'scene:01-opener', what: 'look' }]);
  assert.deepEqual(fx.rebuilt, []);
});

test('M2: swap_item queues a whole new Explainer, priced at what making this one really cost', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const est = fx.kit.tools.swap_item!.estimateUsd({ target: {}, topic: 'RAG' }, ctx.post);
  assert.equal(est, 2, 'the job’s real $2 spend, not its $8 cap (Tommy 2026-12-13: always the real cost)');
  // Only a reel with no recorded spend falls back to the cap a new render runs under.
  assert.equal(explainersProductionUsd(null, 8), 8);
  assert.equal(explainersProductionUsd(12, 8, 0), 12);
  assert.ok(explainersProductionUsd(null, 8) > OK_LINE_VIDEO_USD);
  // A reel with no recorded spend: the live per-reel cap a new render would get, read with the post.
  const live = await fixture({ perReelCapUsd: 12, spendUsd: 0 });
  const ctx2 = await ctxOf(live);
  assert.equal(live.kit.tools.swap_item!.estimateUsd({ target: {}, topic: 'RAG' }, ctx2.post), 12);
});

test('M3: a voice that fails after the words were saved puts the words back and says so', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const script = fs.readFileSync(path.join(fx.dir, 'SCRIPT.md'), 'utf8');
  const was = recipe(ctx).scenes[1]!.lines[0]!.text;
  fx.hooks.fail = () => {};
  const r = await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' });
  assert.ok(!r.ok && r.error === 'failed' && /put back/.test(r.note), JSON.stringify(r));
  assert.deepEqual(scriptByFrame(fs.readFileSync(path.join(fx.dir, 'SCRIPT.md'), 'utf8')), scriptByFrame(script), 'the words are back');
  assert.equal(recipe(ctx).scenes[1]!.lines[0]!.text, was);
  assert.equal(recipe(ctx).scenes[1]!.lines[0]!.voiced, true);
});

test('M3: when the words can not be put back, the voice returns the change (touched), never "nothing was changed"', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  // The recording took frame 2's old voice out before it failed (as recordFrames does): the folder moved.
  fx.hooks.fail = (dir) => {
    const file = path.join(dir, 'audio_meta.json');
    const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
    meta.voices = meta.voices.filter((v: { frame: number }) => v.frame !== 2);
    fs.writeFileSync(file, JSON.stringify(meta, null, 2));
  };
  const r = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' }));
  assert.match(r.summary, /could not be recorded/);
  assert.ok(r.touched.some((x) => x.element === 'scene:02-gap'), 'render, the checks and undo apply to the saved words');
  assert.equal(r.factsChanged, true);
  assert.match(fs.readFileSync(path.join(fx.dir, 'SCRIPT.md'), 'utf8'), /How would you know a letter came\?/);
  assert.equal(recipe(ctx).scenes[1]!.lines[0]!.voiced, false, 'render records it');
});

test('S1: render records the lines a change left unvoiced through the voice maker and charges the meter', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.set!.estimateUsd({ path: 'scenes/02-gap/lines/v-02-gap/text', value: 'x' }, ctx.post), EXPLAINERS_ESTIMATES.voicePerLine, 'a new line is priced at its voice');
  const r = okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/lines/v-02-gap/text', value: 'How would you know a letter came?' }));
  const before = ctx.meter.spent;
  await fx.kit.render(ctx, r.touched);
  assert.deepEqual(fx.voiced, [[2]], 'the voice maker recorded frame 2 (with its Settings voice default)');
  assert.ok(ctx.meter.spent - before >= 0.05 - 1e-9, `metered ${ctx.meter.spent - before}`);
});

test('S2: someone else’s edit during the recording is never overwritten by the voice’s second save', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const theirEdit = async () => {
    const theirs = await ctxOf(fx);
    okOf(await fx.kit.tools.set!.run(theirs, { path: 'mix/music_db', value: -9 }));
  };
  fx.hooks.during = theirEdit;
  // New words: they were saved first, so the result keeps that change and says the recording was not saved.
  const r = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' }));
  assert.match(r.summary, /changed while it was being recorded/);
  assert.equal(((await fx.kit.load(fx.q, REFS))!.recipe as VideoRecipe).mix.music_db, -9, 'their edit stands');

  // No new words: nothing of this message was saved, and the stale note says so.
  const fy = await fixture();
  const cty = await ctxOf(fy);
  fy.hooks.during = async () => {
    const theirs = await ctxOf(fy);
    okOf(await fy.kit.tools.set!.run(theirs, { path: 'mix/music_db', value: -9 }));
  };
  const s = await fy.kit.tools.voice!.run(cty, { target: { path: 'scenes/02-gap/lines/v-02-gap' } });
  assert.ok(!s.ok && s.note === STALE_NOTE, JSON.stringify(s));
  assert.equal(((await fy.kit.load(fy.q, REFS))!.recipe as VideoRecipe).mix.music_db, -9, 'their edit stands');
});

test('N3: voice is priced for the target and every line a change left unvoiced', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/03-dictionary/lines/v-03-dictionary/text', value: 'A webhook rings your app at once.' }));
  assert.equal(fx.kit.tools.voice!.estimateUsd({ target: { path: 'scenes/02-gap/lines/v-02-gap' } }, ctx.post), 2 * EXPLAINERS_ESTIMATES.voicePerLine);
});

// ── Fixes from the all-types battery (2026-12-11) ─────────────────────────────────────────────────────────────────

test('render records the lines a change left unvoiced and leaves them voiced, so type_checks passes', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const r = okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/lines/v-02-gap/text', value: 'How would you know a letter came?' }));
  assert.ok((await fx.kit.typeChecks(ctx)).hard.some((h) => /not re-recorded/.test(h)), 'unvoiced before render');
  await fx.kit.render(ctx, r.touched);
  assert.deepEqual(fx.voiced, [[2]]);
  const after = await ctxOf(fx);
  assert.equal(recipe(after).scenes[1]!.lines[0]!.voiced, true, 'render voiced it');
  assert.ok(!(await fx.kit.typeChecks(after)).hard.some((h) => /not re-recorded/.test(h)), 'type_checks no longer asks for the voice');
  assert.equal(fx.kit.tools.voice!.estimateUsd({ target: { path: 'scenes/01-opener/lines/v-01-opener' }, text: 'x' }, after.post), EXPLAINERS_ESTIMATES.voicePerLine, 'a later voice pays for its own line only');
});

test('time: a read-only field is refused; a pin no render applies is refused plainly; timing that works still works', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const locked = await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'scenes/02-gap/number', at_ms: 4000 });
  assert.equal(locked.ok, false, 'the frame number is an id');
  if (!locked.ok) assert.equal(locked.error, 'bad_args');
  const pin = await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'scenes/02-gap/shows', at_ms: 4000 });
  assert.equal(pin.ok, false, 'never says something moved when nothing will');
  if (!pin.ok) {
    assert.equal(pin.error, 'not_for_this_type');
    assert.match(pin.note, /Explainers can't pin/);
  }
  assert.deepEqual((await ctxOf(fx)).post.recipe, ctx.post.recipe, 'the refusals changed nothing');
  assert.equal(fx.kit.tools.time!.estimateUsd({ op: 'place', what: 'scenes/02-gap/shows', at_ms: 4000 }, ctx.post), 0);
  // Timing that a render applies still works: a music change (the bed filter) and a frame's length.
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'music:drop', at_ms: 4000, end_ms: 5000 }));
  okOf(await fx.kit.tools.time!.run(await ctxOf(fx), { op: 'place', what: 'scene/02-gap', at_ms: 3500, end_ms: 9000 }));
  assert.equal(recipe(await ctxOf(fx)).scenes[1]!.duration_ms, 5500);
});

test('Undo of a reel that had no contact sheet takes the revision’s sheet off again', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const snap = await fx.kit.snapshot(fx.q, REFS);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'A new question?' }));
  const out = await fx.kit.render(ctx, v.touched);
  assert.ok(out.files.some((f) => /contact-sheet/.test(f)), 'the render added a sheet');
  await fx.kit.restore(fx.q, REFS, snap);
  const back = await fx.kit.load(fx.q, REFS);
  assert.deepEqual(back!.files, [OLD_VIDEO], 'back exactly as it was: the old video and no sheet');
  const { rows } = await fx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM explainers.artifacts WHERE job_id = $1 AND kind = 'contact_sheet'`, [JOB]);
  assert.equal(rows[0]!.n, 0);
});

test('snapshot copies: named by content, and cleaned up once no Undo can need them', async () => {
  const fx = await fixture();
  const itemId = await contentItem(fx.q, 'explainers', JOB, 'reel');
  const snapsDir = path.join(fx.jobsRoot, JOB, 'revision-snapshots');
  const copies = () => fs.readdirSync(snapsDir).sort();
  const copyOf = (s: unknown) => path.basename((s as { recipe: { copy: string } }).recipe.copy);
  const message = async (at: string, snap: unknown) => {
    const m = await createRequest(fx.q, { vertical: 'explainers', refs: REFS, itemId, by: 'tommy', instruction: 'x', kind: 'message' });
    await fx.q(`UPDATE revisions.requests SET status = 'applied', created_at = $2 WHERE id = $1`, [m.id, at]);
    await saveSnapshot(fx.q, m.id, snap as never);
    return m.id;
  };
  const change = async (value: string) => okOf(await fx.kit.tools.set!.run(await ctxOf(fx), { path: 'sfx/events/02-gap.1/what', value }));

  // Message 1: its first snapshot is the one its Undo uses.
  const s1 = await fx.kit.snapshot(fx.q, REFS);
  assert.deepEqual(await fx.kit.snapshot(fx.q, REFS), s1, 'the same files give the same snapshot (one copy)');
  await message('2026-12-10T10:00:00Z', s1);
  await change('pop-2');
  const s2 = await fx.kit.snapshot(fx.q, REFS); // a step snapshot inside message 1
  assert.deepEqual(copies(), [copyOf(s1), copyOf(s2)].sort());
  await change('pop-3');
  const s3 = await fx.kit.snapshot(fx.q, REFS);
  assert.deepEqual(copies(), [copyOf(s1), copyOf(s3)].sort(), 'the earlier step copy is gone; message 1’s stays');

  // Message 2 supersedes message 1: its first snapshot is the same files as the last step's (one copy).
  const s4 = await fx.kit.snapshot(fx.q, REFS);
  assert.equal(copyOf(s4), copyOf(s3));
  assert.deepEqual(copies(), [copyOf(s1), copyOf(s4)].sort(), 'message 1’s copy stays until message 2 is saved');
  await message('2026-12-10T11:00:00Z', s4);
  await change('pop-4');
  const s5 = await fx.kit.snapshot(fx.q, REFS);
  assert.deepEqual(copies(), [copyOf(s4), copyOf(s5)].sort(), 'message 1 is superseded: its copy is gone');

  // Message 2's Undo still works.
  await fx.kit.restore(fx.q, REFS, s4 as never);
  assert.equal(recipe(await ctxOf(fx)).sfx.events[0]!.what, 'pop-3');
  // Message 1 can no longer be put back (superseded): it says so, and changes nothing.
  await assert.rejects(fx.kit.restore(fx.q, REFS, s1 as never), /copy of the working files is gone/);
  assert.equal(recipe(await ctxOf(fx)).sfx.events[0]!.what, 'pop-3');
});

// ── edit_html: a frame's scene module (agentic revision loop, Task 11) ─────────────────────────────────────────

const GAP_MODULE = `import { scope, label } from '../kit/core.js';\n// the gap: a critter at the mailbox\nexport default { ground: 'paper', draw: (t) => \`<svg>\${scope('gap')}<text x="40" fill="#1a1a1a">Is the flag up?</text></svg>\` };\n`;
const withModule = (fx: Fx, id = '02-gap', code = GAP_MODULE) => fs.writeFileSync(path.join(fx.dir, 'assets', 'frames', `${id}.js`), code);

test('htmlOf returns the scene module', async () => {
  const fx = await fixture();
  withModule(fx);
  const ctx = await ctxOf(fx);
  const store = fx.kit.html!;
  assert.ok(store, 'the Explainers kit has an HTML store');
  assert.ok(store.elements(ctx.post).includes('scene:02-gap'));
  const got = await store.htmlOf(ctx, 'scene:02-gap');
  assert.ok(!('ok' in got));
  assert.equal(got.html, GAP_MODULE);
  assert.equal(got.language, 'scene-module');
  assert.deepEqual(got.placeholders, []);
  // A frame with no module in the folder yet is a plain miss.
  const none = await store.htmlOf(ctx, 'scene:03-dictionary');
  assert.ok('ok' in none && none.error === 'failed' && /no scene module/.test(none.note));
});

test('edit_html scene skips redoScene: the hand-edited module is mounted, the frame worker never runs', async () => {
  const fx = await fixture();
  withModule(fx);
  const ctx = await ctxOf(fx);
  const snap = await fx.kit.snapshot(fx.q, REFS);
  const next = GAP_MODULE.replace('fill="#1a1a1a"', 'fill="#f26722"');
  const r = okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, html: next }));
  assert.equal(r.spentUsd, 0, 'html as is is free');
  assert.ok(!r.factsChanged, 'a colour change is not a change of fact');
  assert.equal(recipe(ctx).scenes[1]!.custom_html, next);
  assert.deepEqual([...fx.kit.html!.handEdited(ctx.post)], ['scene:02-gap']);
  assert.equal(fx.kit.tools.set!.estimateUsd({ path: 'scenes/02-gap/custom_html', value: 'x' }, ctx.post), 0, 'a scene with its own code costs no rebuild');

  fx.calls.length = 0;
  await fx.kit.render(ctx, r.touched);
  assert.deepEqual(fx.rebuilt, [], 'the paid scene rebuild never ran');
  assert.ok(fx.calls.includes('node mount.mjs 02-gap'), `mount ran with the id: ${fx.calls.join(' | ')}`);
  assert.equal(fs.readFileSync(path.join(fx.dir, 'assets', 'frames', '02-gap.js'), 'utf8'), next);
  // The mark is kept in the working folder, so a fresh load still has it, and Undo takes it off.
  assert.ok((await fx.kit.load(fx.q, REFS))!.recipe && fx.kit.html!.handEdited((await fx.kit.load(fx.q, REFS))!).has('scene:02-gap'));
  await fx.kit.restore(fx.q, REFS, snap);
  const back = await fx.kit.load(fx.q, REFS);
  assert.equal(fx.kit.html!.handEdited(back!).size, 0, 'Undo restores the template');
  assert.equal(fs.readFileSync(path.join(fx.dir, 'assets', 'frames', '02-gap.js'), 'utf8'), GAP_MODULE);
});

test('edit_html on a scene: new words are a change of fact; a module is refused only for reaching outside its folder', async () => {
  const fx = await fixture();
  withModule(fx);
  const ctx = await ctxOf(fx);
  const words = okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, html: GAP_MODULE.replace('Is the flag up?', 'Is the flag up 47 times?') }));
  assert.equal(words.factsChanged, true);
  // The fact check reads the module's words: a number only the code shows is caught.
  assert.ok((await fx.kit.factCheck(ctx)).hard.some((h) => h.includes('code shows "47"')), 'a false number in the edited code is a hard fact failure');
  // A tag name inside one of its strings loads nothing.
  const tags = GAP_MODULE.replace('Is the flag up?', 'a <link> between apps');
  okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, html: tags }));
  for (const bad of [`import x from 'https://cdn.test/x.js';\n${GAP_MODULE}`, GAP_MODULE.replace("draw: (t) =>", "draw: (t) => fetch('/x') &&")]) {
    const r = await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, html: bad });
    assert.ok(!r.ok && r.error === 'bad_args', !r.ok ? r.note : 'should be refused');
  }
  // A hand-edited scene refuses its picture fields through set (they no longer draw it) but keeps its spoken line.
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/lines/v-02-gap/text', value: 'How would you know a letter came?' }));
  assert.equal(fx.kit.html!.stillOpen('scenes/02-gap/shows', 'x'), false);
  assert.equal(fx.kit.html!.stillOpen('scenes/02-gap/custom_html', null), true);
  // Clearing its code gives it back to the template: no longer hand-edited.
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/02-gap/custom_html', value: null }));
  assert.equal(fx.kit.html!.handEdited(ctx.post).size, 0);
});

test('edit_html with a brief: the scene designer edits the module as it is, and it is metered', async () => {
  const fx = await fixture();
  withModule(fx);
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.edit_html!.estimateUsd({ target: { element: 'scene:02-gap' }, brief: 'make the flag orange' }, ctx.post), EXPLAINERS_ESTIMATES.design);
  const r = okOf(await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, brief: 'make the flag orange' }));
  assert.equal(fx.designed.asks[0]!.current, GAP_MODULE, 'the designer starts from the module as it is');
  assert.equal(r.spentUsd, 0.12);
  assert.equal(recipe(ctx).scenes[1]!.custom_html, designedModule('make the flag orange').trim(), 'the designer’s module, trimmed');
});

test('explainers design no longer queues a paid rebuild: the designer writes custom_html, render mounts it', async () => {
  const fx = await fixture();
  withModule(fx);
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.design!.estimateUsd({ target: { element: 'scene:02-gap' }, brief: 'a warmer mailbox' }, ctx.post), EXPLAINERS_ESTIMATES.design, 'the designer’s call only, no scene rebuild');
  const d = okOf(await fx.kit.tools.design!.run(ctx, { target: { element: 'scene:02-gap' }, brief: 'a warmer mailbox' }));
  assert.equal(d.spentUsd, 0.12);
  const gap = recipe(ctx).scenes[1]!;
  assert.equal(gap.custom_html, designedModule('a warmer mailbox'));
  assert.ok(!gap.design_brief, 'no brief left for the scene builder');
  assert.ok(!gap.hand_edited, 'design is not a hand edit');
  assert.equal(fx.designed.asks[0]!.current, GAP_MODULE);
  fx.calls.length = 0;
  await fx.kit.render(ctx, d.touched);
  assert.deepEqual(fx.rebuilt, [], 'no paid scene rebuild');
  assert.ok(fx.calls.includes('node mount.mjs 02-gap'));
  // A designed module that reaches outside the folder is refused, and says what it cost.
  fx.designed.code = () => `import x from 'https://cdn.test/x.js';\nexport default {};`;
  const bad = await fx.kit.tools.design!.run(ctx, { target: { element: 'scene:03-dictionary' }, brief: 'x' });
  assert.ok(!bad.ok && /refused/.test(bad.note) && bad.spentUsd === 0.12, !bad.ok ? bad.note : '');
});

test('missing folder is a failed tool result: edit_html is a miss, never a crash', async () => {
  const fx = await fixture({ folder: false });
  const ctx = await ctxOf(fx);
  const r = await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, html: GAP_MODULE });
  assert.ok(!r.ok && r.error === 'failed', 'a failed step');
  assert.ok(!r.ok && r.note.includes('its working files are gone, so take another route'), !r.ok ? r.note : '');
  const b = await fx.kit.tools.edit_html!.run(ctx, { target: { element: 'scene:02-gap' }, brief: 'x' });
  assert.ok(!b.ok && b.error === 'failed' && b.spentUsd === 0, 'nothing is spent on a folder that is gone');
  assert.equal(fx.designed.asks.length, 0);
});
