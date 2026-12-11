/**
 * Revisions that do anything: the AI Drama kit, on PGlite (the real reel_ai_drama and social hub schemas) and a tiny
 * three-frame working folder in a temp dir. Offline: the writer-revise, HeyGen, the picture finder and maker, the
 * custom-piece designer, the facts check, compile, assemble, render, the contact sheet and storage are stubs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { Queryable } from '@/lib/explainers/db';
import { FINISHED_KEEP_DAYS } from '@/lib/reel-ai-drama/production/disk';
import type { DirectorPlan, VisualsInventory, WriterDraft } from '@/lib/reel-ai-drama/types';
import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { DEFAULT_SETTINGS as DRAMA_DEFAULT_SETTINGS } from '@/lib/reel-ai-drama/settings';
import { OK_LINE_USD } from '@/lib/revisions/agent';
import { createReelAiDramaKit, DRAMA_MAKE_CAP_USD, dramaProductionUsd, reelAiDramaKit, type DramaKitDeps } from '@/lib/revisions/kits/reel-ai-drama';
import type { VideoRecipe } from '@/lib/revisions/kits/explainers/video-core';
import { addText } from '@/lib/revisions/kits/reel-ai-drama/files';
import type { Query } from '@/lib/social/store/pg';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const PITCH = '73000000-0000-4000-8000-000000000001';
const JOB = '73000000-0000-4000-8000-000000000002';
const REFS = { jobId: JOB };
const OLD_VIDEO = `reel-ai-drama/jobs/${JOB}/video.mp4`;

const DRAFT: WriterDraft = {
  title: 'The chatbot that sold a car for a dollar',
  hook: { line_id: 'L1' },
  rungs: [
    { id: 'R1', purpose: 'setup', lines: [{ id: 'L1', text: 'In 2023 a dealer put a chatbot on its site.', on_screen: '2023', fact_ids: ['F1'], must_show: null }, { id: 'L2', text: 'A customer asked it for a deal.', on_screen: null, fact_ids: ['F2'], must_show: null }] },
    { id: 'R2', purpose: 'peak', lines: [{ id: 'L3', text: 'It agreed to sell a car for one dollar.', on_screen: '$1', fact_ids: ['F3'], must_show: null }] },
  ],
  peak_rung_id: 'R2',
  landing_rung_id: 'R2',
  close_question: 'Would you trust it?',
  word_count: 24,
  central: [],
};
const bp = (asset: string) => ({ ground: 'charcoal', style: 'paper' as const, arrangement: 'solo' as const, pieces: [{ id: 'p1', asset, on: '' }], labels: [], speech: [], marks: [], arrows: [], camera: { move: 'hold' as const, stops: [] }, sounds: [] });
const PLAN: DirectorPlan = {
  frames: [
    { n: 1, name: 'The dealer', line_ids: ['L1', 'L2'], treatment: 'photo', asset_ids: ['V1'], purpose: 'The dealership and its chatbot', music: 'start', on_screen: null, blueprint: bp('V1') },
    { n: 2, name: 'The deal', line_ids: ['L3'], treatment: 'photo', asset_ids: ['V1'], purpose: 'The chat on screen', music: 'change', on_screen: null, blueprint: bp('V1') },
    { n: 3, name: 'Close', line_ids: [], treatment: 'close', asset_ids: [], purpose: 'The close', music: 'end', on_screen: null, blueprint: null },
  ],
  lines_back: [],
};
const asset = (id: string, url: string, made = false) => ({ id, kind: 'photo', file: `media/${id}.jpg`, url, source_page: url, credit: 'Wikimedia', license: null, shows: 'a car dealership', people: [], qids: [], place: null, date_taken: null, date_confidence: 'unknown', width: 800, height: 600, phash: null, character_image: false, made, upscaled: false, flags: [] });
const INVENTORY = { assets: [asset('V1', 'https://img.test/dealer.jpg')], usable_count: 1, counts: {}, kill: null, usd: 0 } as unknown as VisualsInventory;
const CUES = { music: [{ t: 0, action: 'start', style: 'tension', gain: 1 }], stingers: [{ t: 3.2, kind: 'hit', dur: 0.4, gain: 1 }], ambience: [] };
const CAPTION = 'A chatbot sold a car for a dollar.\n\n#ai #chatbots #cars';

type Fx = { kit: RevisionKit; db: Queryable; q: Query; dir: string; storage: string; steps: string[]; voiced: number[][]; checked: string[][] };

async function fixture(o: { folder?: boolean; unsupported?: boolean } = {}): Promise<Fx> {
  const { pg } = await openHubTestDb();
  await pg.exec(fs.readFileSync(path.join(process.cwd(), 'db', 'reel_ai_drama_schema.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('\\')).join('\n'));
  const db: Queryable = { query: async (t, p) => (await pg.query(t, p)) as never };
  const q: Query = (t, p) => db.query(t, p) as never;
  await db.query(`INSERT INTO reel_ai_drama.pitches (id, title, pitch, event_key, status) VALUES ($1, 'The one-dollar car', '{}'::jsonb, 'k1', 'made')`, [PITCH]);
  await db.query(`INSERT INTO reel_ai_drama.jobs (id, pitch_id, status, mode, spend_cap_usd) VALUES ($1, $2, 'ok', 'production', 6)`, [JOB, PITCH]);
  for (const [kind, content] of [['writer_draft', DRAFT], ['director_plan', PLAN], ['inventory', INVENTORY], ['post_caption', CAPTION]] as const) {
    await db.query(`INSERT INTO reel_ai_drama.artifacts (job_id, kind, content) VALUES ($1, $2, $3)`, [JOB, kind, typeof content === 'string' ? content : JSON.stringify(content)]);
  }
  await db.query(`INSERT INTO reel_ai_drama.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 9, 'bucket')`, [JOB, OLD_VIDEO]);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-drama-'));
  const jobDir = path.join(root, 'jobs', JOB);
  const dir = path.join(jobDir, 'render', 'project');
  const storage = path.join(root, 'storage');
  if (o.folder !== false) {
    fs.mkdirSync(path.join(dir, 'assets', 'voice'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'STORYBOARD.md'), '## Frame 1 — The dealer\n\n- duration: 4s\n\n## Frame 2 — The deal\n\n- duration: 3s\n\n## Frame 3 — Close\n\n- duration: 2s\n');
    fs.writeFileSync(path.join(dir, 'sound_cues.json'), JSON.stringify(CUES));
    fs.writeFileSync(path.join(dir, 'audio_meta.json'), JSON.stringify({ voices: [{ frame: 1, words: [{ text: 'In', start: 0, end: 0.2 }] }] }));
  }
  const steps: string[] = [];
  const voiced: number[][] = [];
  const checked: string[][] = [];
  let n = 0;
  const deps: DramaKitDeps = {
    db: async () => db,
    projectDir: () => (fs.existsSync(dir) ? dir : null),
    jobDir: () => (fs.existsSync(jobDir) ? jobDir : null),
    steps: {
      writeProjectFiles: () => steps.push('project files'),
      voice: async ({ frames }) => {
        voiced.push(frames);
        steps.push('voice');
        return { usd: frames.length * 0.05, notes: [] };
      },
      repace: async () => void steps.push('pace'),
      compileReel: async () => steps.push('compile'),
      assembleProject: async () => (steps.push('assemble'), { ok: true, problems: [] }),
      renderVideo: async (d) => {
        steps.push('render');
        const out = path.join(d, 'renders', `video-${++n}.mp4`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, 'v');
        return out;
      },
      contactSheet: async (d) => {
        const out = path.join(d, 'renders', 'sheet.jpg');
        fs.writeFileSync(out, 's');
        return out;
      },
      store: async (key, local) => {
        const to = path.join(storage, key);
        assert.ok(!fs.existsSync(to), `never written over: ${key}`);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(local, to);
        return { storagePath: key, bytes: 1, location: 'bucket' };
      },
      newId: () => `r${++n}`,
    },
    dramaCaption: async () => CAPTION,
    reviseLines: async ({ rows, lineIds }) => {
      const draft = structuredClone(rows.draft!);
      for (const l of draft.rungs.flatMap((g) => g.lines)) if (lineIds.includes(l.id)) l.text = `${l.text} Then it went viral.`;
      return { draft, usd: 0.2 };
    },
    findPicture: async ({ job, rows, url }) => {
      const a = asset('V2', url!) as never;
      await addText(db, job.id, 'inventory', JSON.stringify({ ...rows.inventory, assets: [...rows.inventory!.assets, a] }));
      return { asset: a, usd: 0 };
    },
    makePicture: async ({ job, rows }) => {
      const a = { ...asset('M1', null as never, true), url: null } as never;
      await addText(db, job.id, 'inventory', JSON.stringify({ ...rows.inventory, assets: [...rows.inventory!.assets, a] }));
      return { asset: a, usd: 0.08 };
    },
    designPiece: async ({ brief }) => ({ code: `// ${brief}\nexport default {};`, usd: 0.1 }),
    musicStyles: async () => ['tension', 'pulse', 'hope'],
    sfxFor: async (qq) => (qq.includes('hit') ? { kind: 'hit', what: 'hit' } : null),
    swap: async ({ topic }) => ({ summary: `a new reel on ${topic}` }),
    browse: async () => [],
    checkLines: async ({ lineIds }) => {
      checked.push(lineIds);
      return o.unsupported ? lineIds.map((id) => ({ line_id: id, why: 'not in the facts' })) : [];
    },
    frames: async ({ sheet, video }) => [(sheet ?? video)?.path ?? 'none'],
    unscheduleJob: async () => ({ ok: true, note: 'ok' }),
    now: () => new Date('2026-12-10T12:00:00Z'),
  };
  return { kit: createReelAiDramaKit(deps), db, q, dir, storage, steps, voiced, checked };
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
const latest = async (db: Queryable, kind: string) =>
  (await db.query<{ content: string | null; storage_path: string | null }>(`SELECT content, storage_path FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = $2 ORDER BY seq DESC LIMIT 1`, [JOB, kind])).rows[0];

test('every AI Drama leaf has a tool; folders are kept 7 days (G5)', () => {
  for (const leaf of TYPE_LEAVES.reel_ai_drama) assert.ok(LEAF_TOOLS[leaf]!.some((t) => t in reelAiDramaKit.tools), `leaf ${leaf} has none of ${LEAF_TOOLS[leaf]!.join(', ')}`);
  assert.equal(FINISHED_KEEP_DAYS, 7);
});

test('load: frames from the plan, lines from the script, pictures with credit, cues over time, caption', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const r = recipe(ctx);
  assert.deepEqual(r.scenes.map((s) => [s.id, s.lines.map((l) => l.id)]), [['f1', ['L1', 'L2']], ['f2', ['L3']], ['f3', []]]);
  assert.equal(r.scenes[2]!.code_owned, true, 'the close is code-built');
  assert.equal(r.scenes[0]!.media[0]!.credit, 'Wikimedia');
  assert.equal(r.music.changes[0]!.style, 'tension');
  assert.equal(r.sfx.events[0]!.at_ms, 3200);
  assert.equal(r.scenes[0]!.duration_ms, 4000);
  assert.deepEqual(r.caption.hashtags, ['#ai', '#chatbots', '#cars']);
});

test('set on a line adds a new script row, marks the line and its frame for voice and rebuild', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'It agreed to sell a car for a dollar.' }));
  const d = JSON.parse((await latest(fx.db, 'writer_draft'))!.content!) as WriterDraft;
  assert.equal(d.rungs[1]!.lines[0]!.text, 'It agreed to sell a car for a dollar.');
  assert.equal(d.rungs[0]!.lines[0]!.text, DRAFT.rungs[0]!.lines[0]!.text, 'other lines kept');
  assert.equal(recipe(ctx).scenes[1]!.stale, true, 'labels sit on words: the frame compiles again');
  const side = JSON.parse((await latest(fx.db, 'revision_recipe'))!.content!);
  assert.deepEqual(side.unvoiced, ['L3']);
  assert.ok((await fx.kit.typeChecks(ctx)).hard.some((h) => /not re-recorded/.test(h)));
});

test('G4: voice then render rebuilds the reel with the production steps into NEW files', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/f2/lines/L3' }, text: 'It sold a car for one dollar.' }));
  assert.deepEqual(fx.voiced, [[2]], 'HeyGen for frame 2 only');
  fx.steps.length = 0;
  const out = await fx.kit.render(ctx, v.touched);
  assert.deepEqual(fx.steps, ['project files', 'pace', 'compile', 'assemble', 'render']);
  const fresh = out.files.find((f) => /\/video\.rev\w+\.mp4$/.test(f));
  assert.ok(fresh && fresh !== OLD_VIDEO, 'a new name, never the old one');
  assert.equal((await latest(fx.db, 'video'))!.storage_path, fresh);
  assert.ok(out.files.some((f) => /contact-sheet\.rev\w+\.jpg$/.test(f)));
});

test('G7: the cover is chosen by arrange and set, saved as a cover row, and renders nothing', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const a = okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 2500 } }));
  assert.deepEqual(JSON.parse((await latest(fx.db, 'cover'))!.content!), { cover_at_ms: 2500, cover_url: null });
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'cover/url', value: 'https://img.test/cover.jpg' }));
  assert.deepEqual(JSON.parse((await latest(fx.db, 'cover'))!.content!), { cover_at_ms: 2500, cover_url: 'https://img.test/cover.jpg' });
  fx.steps.length = 0;
  await fx.kit.render(ctx, a.touched);
  assert.deepEqual(fx.steps, [], 'a cover change re-makes nothing');
});

test('find (G1: a link) and generate put a picture in the piece; the plan points at the new asset', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.find!.run(ctx, { target: { path: 'scenes/f1/media/p1' }, url: 'https://img.test/chat.png' }));
  let plan = JSON.parse((await latest(fx.db, 'director_plan'))!.content!) as DirectorPlan;
  assert.equal(plan.frames[0]!.blueprint!.pieces[0]!.asset, 'V2');
  assert.equal(plan.frames[1]!.blueprint!.pieces[0]!.asset, 'V1', 'the other frame keeps its picture');
  const g = okOf(await fx.kit.tools.generate!.run(ctx, { target: { path: 'scenes/f2/media/p1' }, kind: 'image', brief: 'a drawn price tag reading one dollar' }));
  assert.equal(g.spentUsd, 0.08);
  plan = JSON.parse((await latest(fx.db, 'director_plan'))!.content!) as DirectorPlan;
  assert.equal(plan.frames[1]!.blueprint!.pieces[0]!.asset, 'M1');
  assert.equal(recipe(ctx).scenes[1]!.media[0]!.prompt, 'a drawn price tag reading one dollar');
});

test('time and score: music cues and stingers over time land in sound_cues.json', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'music:drop', at_ms: 5000, end_ms: 6000 }));
  okOf(await fx.kit.tools.score!.run(ctx, { op: 'music', query: 'pulse' }));
  const cues = JSON.parse(fs.readFileSync(path.join(fx.dir, 'sound_cues.json'), 'utf8'));
  assert.deepEqual(cues.music.map((m: { action: string; style: string | null }) => m.action), ['start', 'drop']);
  assert.equal(cues.music[0].style, 'pulse');
  assert.equal(cues.stingers.length, 1, 'the stinger kept');
  const bad = await fx.kit.tools.score!.run(ctx, { op: 'music', query: 'polka' });
  assert.ok(!bad.ok, 'an unknown style is refused, the music stays');
});

test('design writes a custom piece; write uses the type’s writer and asks for voice next', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const d = okOf(await fx.kit.tools.design!.run(ctx, { target: { element: 'scene:f2' }, brief: 'a receipt printing $1' }));
  assert.equal(d.spentUsd, 0.1);
  assert.match(recipe(ctx).scenes[1]!.custom_html!, /receipt/);
  const w = okOf(await fx.kit.tools.write!.run(ctx, { target: { element: 'scene:f1' }, brief: 'add the twist' }));
  assert.equal(w.spentUsd, 0.2);
  assert.match(w.summary, /run voice on L1, L2/);
});

test('facts are hard: changed lines go to the fact check; new numbers are flagged', async () => {
  const fx = await fixture({ unsupported: true });
  const ctx = await ctxOf(fx);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'It agreed to sell 40 cars for one dollar.' }));
  const f = await fx.kit.factCheck(ctx);
  assert.deepEqual(fx.checked, [['L3']], 'only the changed line is checked');
  assert.ok(f.hard.some((h) => /L3 is not in the fact sheet/.test(h)));
  assert.ok(f.hard.some((h) => h.includes('"40"')));
});

test('snapshot, change, restore gives back the original exactly', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  const original = structuredClone(ctx.post.recipe);
  const cues = fs.readFileSync(path.join(fx.dir, 'sound_cues.json'), 'utf8');
  const snap = await fx.kit.snapshot(fx.q, REFS);
  const v = okOf(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/f2/lines/L3' }, text: 'Changed words.' }));
  okOf(await fx.kit.tools.time!.run(ctx, { op: 'place', what: 'music:drop', at_ms: 5000 }));
  okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } }));
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'New caption.' }));
  await fx.kit.render(ctx, v.touched);
  await fx.kit.restore(fx.q, REFS, snap);
  const back = await fx.kit.load(fx.q, REFS);
  assert.deepEqual(back!.recipe, original);
  assert.equal(fs.readFileSync(path.join(fx.dir, 'sound_cues.json'), 'utf8'), cues);
  assert.ok(back!.files.includes(OLD_VIDEO));
});

test('without the working folder: frame tools fail plainly; caption and cover still change', async () => {
  const fx = await fixture({ folder: false });
  const ctx = await ctxOf(fx);
  const r = await fx.kit.tools.set!.run(ctx, { path: 'scenes/f2/lines/L3/text', value: 'x' });
  assert.ok(!r.ok && r.error === 'failed' && /working files/.test(r.note));
  assert.ok(!(await fx.kit.tools.voice!.run(ctx, { target: { path: 'scenes/f2/lines/L3' }, text: 'x' })).ok);
  okOf(await fx.kit.tools.set!.run(ctx, { path: 'caption/text', value: 'Still works.' }));
  okOf(await fx.kit.tools.arrange!.run(ctx, { op: 'cover', target: { at_ms: 1000 } }));
});

test('M2: swap_item queues a whole new production, so it is priced at one production and needs the $2 OK', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  // This reel's cap is $6; a new reel runs under the per-reel cap (the shipped default is $10).
  const est = fx.kit.tools.swap_item!.estimateUsd({ target: {}, topic: 'chatbot' }, ctx.post);
  assert.equal(est, dramaProductionUsd(null, 6));
  assert.equal(est, DRAMA_DEFAULT_SETTINGS.per_reel_cap_usd);
  assert.ok(est > OK_LINE_USD, 'over the $2 line: the agent waits for the OK');
  // A live per-reel cap above the default is what the new reel may spend.
  assert.equal(dramaProductionUsd(14, 6), 14);
});

test('S6: generate is priced at the make step’s cap, the most one made picture can spend', async () => {
  const fx = await fixture();
  const ctx = await ctxOf(fx);
  assert.equal(fx.kit.tools.generate!.estimateUsd({ target: { element: 'scene:f1' }, kind: 'image', brief: 'a dealer' }, ctx.post), DRAMA_MAKE_CAP_USD);
  assert.equal(fx.kit.tools.generate!.estimateUsd({ target: { element: 'scene:f1' }, kind: 'clip', brief: 'a dealer' }, ctx.post), DRAMA_MAKE_CAP_USD);
  assert.equal(DRAMA_MAKE_CAP_USD, 0.4);
});
