/**
 * Revisions that do anything: the Explainers kit, on PGlite (the real explainers and social hub schemas) and a tiny
 * three-frame working folder in a temp dir. Offline: the writer, HeyGen voice, music search, scene rebuild, render,
 * contact sheet, storage and every command (node scripts, ffmpeg) are stubs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { ExplainersDb } from '@/lib/explainers/db';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { OK_LINE_USD } from '@/lib/revisions/agent';
import { createExplainersKit, EXPLAINERS_ESTIMATES, explainersKit, explainersProductionUsd, explainersSceneUsd, type ExplainersKitDeps } from '@/lib/revisions/kits/explainers';
import { musicFilter, scriptByFrame, type Exec } from '@/lib/revisions/kits/explainers/files';
import { planRender, type VideoRecipe } from '@/lib/revisions/kits/explainers/video-core';
import { STALE_NOTE } from '@/lib/revisions/toolbox';
import type { Query } from '@/lib/social/store/pg';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const TOPIC = '72000000-0000-4000-8000-000000000001';
const JOB = '72000000-0000-4000-8000-000000000002';
const REFS = { jobId: JOB, topicId: TOPIC };

const STORYBOARD = `---
term: webhook
---

## Frame 1 — Series opener

- duration: 3.5s
- src: compositions/frames/01-opener.html
- voiceover: "In the next 30 seconds, a mailbox teaches you an AI idea."
- scene: The carrier sprints up the drive

## Frame 2 — The gap

- duration: 5s
- src: compositions/frames/02-gap.html
- voiceover: "How do you know a letter came without checking?"
- scene: A critter peeks at an empty mailbox
- transition_in: cut

## Frame 3 — Dictionary

- duration: 4s
- src: compositions/frames/03-dictionary.html
- voiceover: "A webhook rings your app the moment something happens."
- scene: A dictionary card with the word webhook
`;
const SCRIPT = `# SCRIPT

## Line 1 — Opener (Frame 1)

    In the next 30 seconds, a mailbox teaches you an AI idea.

## Line 2 — The gap (Frame 2)

    How do you know a letter came without checking?

## Line 3 — Dictionary (Frame 3)

    A webhook rings your app the moment something happens.
`;
const words = (text: string) => text.split(' ').map((w, i) => ({ text: w, start: i * 0.3, end: i * 0.3 + 0.25 }));
const META = {
  bgm: { path: 'assets/bgm/track.mp3', volume: 0.16 },
  voices: [
    { frame: 1, path: 'assets/voice/01.wav', duration_s: 3, words: words('In the next 30 seconds, a mailbox teaches you an AI idea.') },
    { frame: 2, path: 'assets/voice/02.wav', duration_s: 3, words: words('How do you know a letter came without checking?') },
    { frame: 3, path: 'assets/voice/03.wav', duration_s: 3, words: words('A webhook rings your app the moment something happens.') },
  ],
};
const CAPTION = 'A webhook is the mailbox flag of software.\n\n#webhooks #ai #automation';
const OLD_VIDEO = `jobs/${JOB}/video.mp4`;

/** Test hooks on the stub voice: run something while it records, or make it fail. */
type VoiceHooks = { during?: () => Promise<void>; fail?: (projectDir: string) => void };
type Fx = { kit: RevisionKit; db: ExplainersDb; q: Query; jobsRoot: string; dir: string; storage: string; calls: string[]; voiced: number[][]; rebuilt: string[]; hooks: VoiceHooks };

async function fixture(o: { folder?: boolean; perReelCapUsd?: number } = {}): Promise<Fx> {
  const { pg } = await openHubTestDb();
  const db: ExplainersDb = {
    query: async (t, p) => (await pg.query(t, p)) as never,
    transaction: async (fn) => fn(db),
  };
  const q: Query = (t, p) => db.query(t, p) as never;
  await db.query(`INSERT INTO explainers.topics (id, title, origin, status) VALUES ($1, 'What is a webhook? 30 seconds', 'manual', 'rendered')`, [TOPIC]);
  await db.query(
    `INSERT INTO explainers.jobs (id, topic_id, status, stage, trigger, mode, spend_usd, spend_cap_usd, orchestrator_model, frame_worker_model, opener, requested_at, finished_at)
     VALUES ($1, $2, 'ok', 'caption', 'click', 'development', 2, 8, 'm', 'm', 'paper-rip', now(), now())`,
    [JOB, TOPIC],
  );
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, content) VALUES ($1, 'storyboard', $2)`, [JOB, STORYBOARD]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 9, 'bucket')`, [JOB, OLD_VIDEO]);
  await db.query(`INSERT INTO explainers.artifacts (job_id, kind, content) VALUES ($1, 'post_caption', $2)`, [JOB, CAPTION]);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-explainers-'));
  const jobsRoot = path.join(root, 'jobs');
  const dir = path.join(jobsRoot, JOB, 'project');
  const storage = path.join(root, 'storage');
  if (o.folder !== false) {
    fs.mkdirSync(path.join(dir, 'assets', 'frames'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'assets', 'bgm'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), STORYBOARD);
    fs.writeFileSync(path.join(dir, 'SCRIPT.md'), SCRIPT);
    fs.writeFileSync(path.join(dir, 'audio_meta.json'), JSON.stringify(META, null, 2));
    fs.writeFileSync(path.join(dir, 'assets', 'bgm', 'track.mp3'), 'bed');
    fs.writeFileSync(path.join(dir, 'assets', 'bgm', 'choice.json'), JSON.stringify({ name: 'Marching Band', style: 'brass' }));
    fs.writeFileSync(path.join(dir, 'assets', 'frames', '02-gap.events.json'), JSON.stringify([{ t: 0.5, kind: 'pop', what: 'pop' }]));
  }
  const calls: string[] = [];
  const voiced: number[][] = [];
  const rebuilt: string[] = [];
  const hooks: VoiceHooks = {};
  const exec: Exec = (program, args, cwd) => {
    calls.push(`${program} ${args.map((a) => path.basename(a)).join(' ')}`);
    if (program === 'node' && args.includes('--missing-only')) {
      // The stub voice: every SCRIPT.md line missing from audio_meta.json gets a voice.
      const meta = JSON.parse(fs.readFileSync(path.join(cwd, 'audio_meta.json'), 'utf8'));
      const script = scriptByFrame(fs.readFileSync(path.join(cwd, 'SCRIPT.md'), 'utf8'));
      for (const [n, text] of script) if (!meta.voices.some((v: { frame: number }) => v.frame === n)) meta.voices.push({ frame: n, path: `assets/voice/0${n}.wav`, duration_s: 3, words: words(text) });
      fs.writeFileSync(path.join(cwd, 'audio_meta.json'), JSON.stringify(meta, null, 2));
    }
    if (program === 'ffmpeg') fs.writeFileSync(args.at(-1)!, 'leveled');
    return { status: 0, stdout: '', stderr: '' };
  };
  const deps: ExplainersKitDeps = {
    db: async () => db,
    jobsRoot: () => jobsRoot,
    steps: {
      exec,
      async redoScene(input, spend) {
        rebuilt.push(input.frameId);
        spend(0.5);
        return { ok: true };
      },
      async renderVideo(projectDir) {
        const out = path.join(projectDir, 'renders', 'video.mp4');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, `video ${calls.length}`);
        return out;
      },
      async contactSheet(projectDir) {
        const out = path.join(projectDir, 'renders', 'sheet.jpg');
        fs.writeFileSync(out, 'sheet');
        return out;
      },
      async store(key, local) {
        const to = path.join(storage, key);
        assert.ok(!fs.existsSync(to), `never written over: ${key}`);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(local, to);
        return { storagePath: key, bytes: fs.statSync(to).size, location: 'bucket' };
      },
      newId: (() => {
        let n = 0;
        return () => `r${++n}`;
      })(),
    },
    async write({ brief }) {
      return { patch: [{ path: 'scenes/02-gap/lines/v-02-gap/text', value: `How do you hear a letter came? (${brief.length})` }], usd: 0.01 };
    },
    async voice({ frames, projectDir, recipe }) {
      if (hooks.fail) {
        hooks.fail(projectDir);
        throw new Error('no HeyGen voice id is set');
      }
      await hooks.during?.();
      voiced.push(frames);
      const { recordFrames } = await import('@/lib/revisions/kits/explainers/files');
      recordFrames(projectDir, frames, recipe, exec);
      return { usd: frames.length * 0.05, notes: [] };
    },
    music: async ({ query }) => ({ track: `Track for ${query}`, mood: query ?? null, usd: 0 }),
    sfx: async ({ query }) => (query ? { kind: 'impact', what: `${query}-1` } : null),
    swap: async ({ topic }) => ({ summary: `new render on ${topic}`, data: { topic } }),
    browse: async () => [{ id: 'x' }],
    frames: async ({ sheet, video }) => [(sheet ?? video)?.path ?? 'none'],
    unscheduleJob: async () => ({ ok: true, note: 'unscheduled' }),
    ...(o.perReelCapUsd != null ? { perReelCapUsd: async () => o.perReelCapUsd! } : {}),
    now: () => new Date('2026-12-10T12:00:00Z'),
  };
  return { kit: createExplainersKit(deps), db, q, jobsRoot, dir, storage, calls, voiced, rebuilt, hooks };
}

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

test('a frame’s look rebuilds that frame only, at the scene rebuild’s cost', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.set!.estimateUsd({ path: 'scenes/02-gap/shows', value: 'x' }, ctx.post), 2, 'a quarter of the per-reel cap');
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

test('M1: every change that leaves a scene to rebuild is priced per scene rebuilt (design, name, design_brief, add, split, pin)', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const scene = explainersSceneUsd(8); // the job's $8 cap × the rebuild share: what the render meter may charge a scene
  assert.equal(scene, 2);
  const t = fx.kit.tools;
  // design on a code-built scene: its brief sends it to the scene builder at render.
  assert.equal(t.design!.estimateUsd({ target: { element: 'scene:01-opener' }, brief: 'a custom opener' }, ctx.post), scene);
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
  // time pinning a scene field to a word.
  assert.equal(t.time!.estimateUsd({ op: 'place', what: 'scenes/02-gap/shows', at_ms: 4000 }, ctx.post), scene);

  // What was priced is what render spends: the designed opener goes to the scene builder.
  okOf(await t.design!.run(ctx, { target: { element: 'scene:01-opener' }, brief: 'a custom opener' }));
  await fx.kit.render(ctx, [{ element: 'scene:01-opener', what: 'look' }]);
  assert.deepEqual(fx.rebuilt, ['01-opener']);
});

test('M2: swap_item queues a whole new Explainer, so it is priced at one production and needs the $2 OK', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const est = fx.kit.tools.swap_item!.estimateUsd({ target: {}, topic: 'RAG' }, ctx.post);
  assert.equal(est, explainersProductionUsd(null, 8));
  assert.ok(est >= 8 && est > OK_LINE_USD, `priced ${est}`);
  // The live per-reel cap a new render would get is read with the post.
  const live = await fixture({ perReelCapUsd: 12 });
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
