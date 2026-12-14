/**
 * AI Drama fixture: one three-frame AI Drama reel (the dealer, the deal, the close) on PGlite (the real reel_ai_drama
 * and social hub schemas) with its working folder in a temp dir, and stubs for every live dependency of the kit
 * (writer-revise, HeyGen, picture finder and maker, custom-piece designer, facts check, compile, assemble, render,
 * contact sheet, storage). Lifted from tests/revisions-kit-reel-ai-drama.test.ts, which imports it; also the all-types
 * battery's harness. Offline: nothing leaves the process.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

import type { Queryable } from '@/lib/explainers/db';
import { syncDramaApproval } from '@/lib/reel-ai-drama/publish/items';
import { unscheduleDramaJob } from '@/lib/reel-ai-drama/publish/schedule';
import type { DirectorPlan, VisualsInventory, WriterDraft } from '@/lib/reel-ai-drama/types';
import type { RevisionKit } from '@/lib/revisions/kit';
import { createReelAiDramaKit, type DramaKitDeps } from '@/lib/revisions/kits/reel-ai-drama';
import { addText } from '@/lib/revisions/kits/reel-ai-drama/files';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, editHtmlCases, type KitHarness } from './harness';

export const PITCH = '73000000-0000-4000-8000-000000000001';
export const JOB = '73000000-0000-4000-8000-000000000002';
export const REFS = { jobId: JOB };
export const OLD_VIDEO = `reel-ai-drama/jobs/${JOB}/video.mp4`;

export const DRAFT: WriterDraft = {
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
export const bp = (asset: string) => ({ ground: 'charcoal', style: 'paper' as const, arrangement: 'solo' as const, pieces: [{ id: 'p1', asset, on: '' }], labels: [], speech: [], marks: [], arrows: [], camera: { move: 'hold' as const, stops: [] }, sounds: [] });
export const PLAN: DirectorPlan = {
  frames: [
    { n: 1, name: 'The dealer', line_ids: ['L1', 'L2'], treatment: 'photo', asset_ids: ['V1'], purpose: 'The dealership and its chatbot', music: 'start', on_screen: null, blueprint: bp('V1') },
    { n: 2, name: 'The deal', line_ids: ['L3'], treatment: 'photo', asset_ids: ['V1'], purpose: 'The chat on screen', music: 'change', on_screen: null, blueprint: bp('V1') },
    { n: 3, name: 'Close', line_ids: [], treatment: 'close', asset_ids: [], purpose: 'The close', music: 'end', on_screen: null, blueprint: null },
  ],
  lines_back: [],
};
export const asset = (id: string, url: string, made = false) => ({ id, kind: 'photo', file: `media/${id}.jpg`, url, source_page: url, credit: 'Wikimedia', license: null, shows: 'a car dealership', people: [], qids: [], place: null, date_taken: null, date_confidence: 'unknown', width: 800, height: 600, phash: null, character_image: false, made, upscaled: false, flags: [] });
export const INVENTORY = { assets: [asset('V1', 'https://img.test/dealer.jpg')], usable_count: 1, counts: {}, kill: null, usd: 0 } as unknown as VisualsInventory;
export const CUES = { music: [{ t: 0, action: 'start', style: 'tension', gain: 1 }], stingers: [{ t: 3.2, kind: 'hit', dur: 0.4, gain: 1 }], ambience: [] };
export const CAPTION = 'A chatbot sold a car for a dollar.\n\n#ai #chatbots #cars';

export type Fx = { kit: RevisionKit; db: Queryable; q: Query; pg: PGlite; root: string; swaps: string[]; dir: string; storage: string; steps: string[]; voiced: number[][]; checked: string[][]; checkedFrames: { id: string; text: string }[][]; routes: string[]; found: Array<{ url: string; credit: string }> };

export async function fixture(o: { noPhotoRoute?: boolean; folder?: boolean; unsupported?: boolean; unscheduleJob?: DramaKitDeps['unscheduleJob'] } = {}): Promise<Fx> {
  const { pg } = await openKitDb();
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
  const checkedFrames: { id: string; text: string }[][] = [];
  const swaps: string[] = [];
  const routes: string[] = [];
  const found: Array<{ url: string; credit: string }> = [];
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
    photoRoute: async (i) => (routes.push(i.query ?? ''), o.noPhotoRoute ? null : { url: 'https://found.test/route.jpg', credit: 'A. Person / Wikimedia Commons', source: 'commons' as const }),
    findPicture: async ({ job, rows, url, file, credit }) => {
      if (credit) found.push({ url: url ?? '', credit });
      // As the live finder (kits/reel-ai-drama/live.ts findPicture): a link or an upload, never a web search.
      if (!url && !file) throw new Error('find needs a link or an uploaded picture (AI Drama does not search the web from a revision)');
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
    designModule: async ({ brief, current }) => ({ code: `${current ?? ''}\n// ${brief}\n`, usd: 0.2 }),
    musicStyles: async () => ['tension', 'pulse', 'hope'],
    sfxFor: async (qq) => (qq.includes('hit') ? { kind: 'hit', what: 'hit' } : null),
    swap: async ({ topic, url }) => (swaps.push(topic ?? url ?? ''), { summary: `a new reel on ${topic}` }),
    browse: async () => [],
    checkLines: async ({ lineIds, frames = [] }) => {
      checked.push(lineIds);
      if (frames.length) checkedFrames.push(frames.map((f) => ({ id: f.id, text: f.text })));
      return o.unsupported ? [...lineIds, ...frames.map((f) => f.id)].map((id) => ({ line_id: id, why: 'not in the facts' })) : [];
    },
    frames: async ({ sheet, video }) => [(sheet ?? video)?.path ?? 'none'],
    unscheduleJob: o.unscheduleJob ?? (async () => ({ ok: true, note: 'ok' })),
    now: () => new Date('2026-12-10T12:00:00Z'),
  };
  return { kit: createReelAiDramaKit(deps), db, q, pg, root, swaps, dir, storage, steps, voiced, checked, checkedFrames, routes, found };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

/** A storage key moved on by the pipeline (a re-render outside the revision), shaped like the type's own keys. */
export const PIPELINE_VIDEO = `reel-ai-drama/jobs/${JOB}/video.pipeline.mp4`;

export const harness: KitHarness = {
  vertical: 'reel_ai_drama',
  async setup() {
    // The type's own un-approve (lib/reel-ai-drama/publish/schedule.ts unscheduleDramaJob): cancels the slot,
    // withdraws the approved verdict and syncs the spine. Pure SQL, so the fixture runs the real one.
    const fx = await fixture({ unscheduleJob: (db, jobId) => unscheduleDramaJob(db, jobId) });
    const { q, db } = fx;
    const itemId = await contentItem(q, 'reel_ai_drama', JOB, 'reel');
    const verdict = async (v: 'approved' | 'rejected' | null) => {
      await q(`DELETE FROM reel_ai_drama.feedback WHERE job_id = $1`, [JOB]);
      if (v) await q(`INSERT INTO reel_ai_drama.feedback (job_id, verdict) VALUES ($1, $2)`, [JOB, v]);
      await syncDramaApproval(db, JOB);
    };
    return {
      q,
      kit: fx.kit,
      refs: REFS,
      itemId,
      calls: fx as unknown as Record<string, unknown>,
      // Where kit.load reads it (lib/revisions/kits/reel-ai-drama/files.ts dramaStatus): the review verdict and its
      // spine copy, the spine schedule (slot 'evening' only, db/social_hub_schema.sql), and publish attempts.
      async setStatus(s) {
        await q(`DELETE FROM social_hub.publish_attempts WHERE content_item_id = $1`, [itemId]);
        await setSpineStatus(q, itemId, 'reel_ai_drama', 'review', 'evening');
        if (s === 'approved' || s === 'scheduled') {
          await verdict('approved');
          if (s === 'scheduled') await setSpineStatus(q, itemId, 'reel_ai_drama', 'scheduled', 'evening');
        } else if (s === 'rejected') await verdict('rejected');
        else if (s === 'published') {
          await verdict('approved');
          await q(`INSERT INTO social_hub.publish_attempts (content_item_id, vertical, trigger, status, caption) VALUES ($1, 'reel_ai_drama', 'approve', 'published', $2)`, [itemId, CAPTION]);
        } else if (s === 'preview') {
          await verdict(null);
          await q(`UPDATE reel_ai_drama.jobs SET status = 'running' WHERE id = $1`, [JOB]);
        } else await verdict(null);
      },
      remove: async () => void (await q(`DELETE FROM reel_ai_drama.jobs WHERE id = $1`, [JOB])),
      changeFilesOutside: async () =>
        void (await q(`INSERT INTO reel_ai_drama.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 9, 'bucket')`, [JOB, PIPELINE_VIDEO])),
      async close() {
        await fx.pg.close();
        fs.rmSync(fx.root, { recursive: true, force: true });
      },
    };
  },
  tools: {
    browse: {
      happy: { args: { pool: 'music' } },
      badTarget: { args: { pool: 'nope' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool; nothing is locked' },
    },
    set: {
      happy: { args: { path: 'caption/text', value: 'A chatbot agreed to sell a car for one dollar.' } },
      badTarget: { args: { path: 'scenes/f9/name', value: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { path: 'caption/text' }, errors: ['bad_args'] },
      // lib/revisions/kits/explainers/video-core.ts READ_ONLY: ids and derived values are locked.
      lockedField: { args: { path: 'scenes/f2/number', value: 7 } },
    },
    arrange: {
      happy: { args: { op: 'cover', target: { at_ms: 2500 } } },
      badTarget: { args: { op: 'remove', target: { element: 'scene:f9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene:f2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no AI Drama frame is locked in place (DRAMA_RULES.fixedBeats is empty)' },
    },
    time: {
      happy: { args: { op: 'place', what: 'music:drop', at_ms: 5000, end_ms: 6000 } },
      badTarget: { args: { op: 'place', what: 'scenes/f9/name', at_ms: 4000 }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'place', what: 'music:drop' }, errors: ['bad_args'] },
      lockedField: { args: { op: 'place', what: 'scenes/f2/number', at_ms: 2000 } },
    },
    write: {
      happy: { args: { target: { element: 'scene:f1' }, brief: 'add the twist' } },
      badTarget: { args: { target: { element: 'scene:f9' }, brief: 'add the twist' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene:f1' } }, errors: ['bad_args'] },
      lockedField: { args: { target: { path: 'scenes/f2/number' }, brief: 'add the twist' } },
    },
    find: {
      happy: { args: { target: { path: 'scenes/f1/media/p1' }, url: 'https://img.test/chat.png' } },
      badTarget: { args: { target: { path: 'scenes/f9/media/p1' }, url: 'https://img.test/chat.png' }, errors: ['not_found', 'bad_args'] },
      // The live finder refuses a find with no link or upload by throwing (live.ts:171), which the toolbox reports as failed.
      missingField: { args: { target: { path: 'scenes/f1/media/p1' } }, errors: ['bad_args', 'failed'] },
      lockedField: { na: 'find targets a picture piece; its derived fields (asset, license, made) come from the new picture, so a piece has no locked part to refuse' },
    },
    generate: {
      happy: { args: { target: { path: 'scenes/f2/media/p1' }, kind: 'image', brief: 'a drawn price tag reading one dollar' } },
      badTarget: { args: { target: { path: 'scenes/f9/media/p1' }, kind: 'image', brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'scenes/f2/media/p1' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'generate targets a picture piece; its derived fields (asset, license, made) come from the made picture, so a piece has no locked part to refuse' },
    },
    voice: {
      happy: { args: { target: { path: 'scenes/f2/lines/L3' }, text: 'It sold a car for one dollar.' } },
      badTarget: { args: { target: { path: 'scenes/f9/lines/L9' }, text: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'voice targets a line or frame, never a field: it writes only words, pause, speed, the voice and pronunciations (video-kit.ts voice)' },
    },
    score: {
      happy: { args: { op: 'music', query: 'pulse' } },
      badTarget: { args: { op: 'music', query: 'polka' }, errors: ['not_found', 'bad_args', 'failed'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'score sets levels and picks sounds; the mix and music fields are all settable (video-kit.ts score)' },
    },
    design: {
      happy: { args: { target: { element: 'scene:f2' }, brief: 'a receipt printing $1' } },
      badTarget: { args: { target: { element: 'scene:f9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene:f2' } }, errors: ['bad_args'] },
      lockedField: { na: 'a code-built frame is set aside with a design brief, not locked (video-kit.ts designer setAside)' },
    },
    swap_item: {
      happy: { args: { target: {}, topic: 'chatbot' }, unchanged: 'an AI Drama swap queues a NEW production (deps.swap); this reel stays' },
      badTarget: { na: 'the video swap has no item to miss: pools.pickItem answers {} and the type\'s own lookup (deps.swap) picks the story (video-kit.ts pools)' },
      missingField: { na: 'swap_item needs no topic or link: with neither it takes the best idea in the pool (toolbox/tools/swap_item.ts)' },
      lockedField: { na: 'nothing on the reel is touched by a swap' },
    },
    // The frame's compiled module is written by the render, so the fixture puts one in the working folder first (kit test).
    edit_html: {
      ...editHtmlCases(),
      happy: {
        args: async (env) => {
          const fx = env.calls as unknown as Fx;
          const file = path.join(fx.dir, 'assets', 'frames', '01-the-dealer.js');
          const module = "// Compiled from the director's plan.\nimport { compiledFrame } from '../kit/components/compiled.js';\nexport default compiledFrame({ \"treatment\": \"collision\", \"labels\": [\"The dealer\"] });\n";
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, module);
          return { target: { element: 'scene:f1' }, html: `${module}// hand edit\n` };
        },
      },
    },
  },
  // A free text field that renders new files: a stinger's name (the sound and mix steps run again). A spoken line is
  // not free (its voice) and the caption alone renders nothing new (metadata only).
  freeSet: { path: 'sfx/events/s1/what', values: ['hit-2', 'hit-3'] },
  notes: {
    // New spoken words go through voice (words saved, then that line recorded).
    wording: { instruction: 'Frame 2: say it sold a car for one dollar', stageTag: 'script', calls: [{ tool: 'voice', input: { target: { path: 'scenes/f2/lines/L3' }, text: 'It sold a car for one dollar.' } }] },
    visual: {
      instruction: 'Use the screenshot of the chat in the first frame',
      stageTag: 'pictures',
      calls: [{ tool: 'find', input: { target: { path: 'scenes/f1/media/p1' }, url: 'https://img.test/chat.png' } }],
      expect(_env, _row, now) {
        const media = (now.recipe as { scenes: { media: { url?: string | null }[] }[] }).scenes[0]!.media;
        if (media[0]?.url !== 'https://img.test/chat.png') throw new Error(`frame 1 picture is ${JSON.stringify(media[0])}`);
      },
    },
    remake: {
      instruction: 'Make this one about another chatbot story instead',
      stageTag: 'script',
      calls: [{ tool: 'swap_item', input: { target: {}, topic: 'chatbot' } }],
      expect(env) {
        const swaps = (env.calls as unknown as Fx).swaps;
        if (swaps.join() !== 'chatbot') throw new Error(`expected one new production on chatbot, got ${JSON.stringify(swaps)}`);
      },
    },
  },
  paid: { tool: 'write', input: { target: { element: 'scene:f1' }, brief: 'add the twist' } },
  // AI Drama stores and signs its files in the Explainers bucket: its worker's store is lib/explainers/storage.ts
  // artifactStoreFromEnv (scripts/reel_ai_drama_worker.ts:83,109; the revision kit's store, kits/reel-ai-drama/live.ts:140)
  // and its review route signs with signArtifact (lib/reel-ai-drama/artifacts-route.ts:51): ARTIFACT_BUCKET = 'explainers'.
  signBucket: 'explainers',
  sampleKey: `reel-ai-drama/jobs/${JOB}/video.mp4`,
  worker: 'drama',
};
