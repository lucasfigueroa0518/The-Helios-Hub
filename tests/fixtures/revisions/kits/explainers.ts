/**
 * Explainers fixture: one three-frame Explainer (opener, gap, dictionary) on PGlite with its working folder in a temp
 * dir, and stubs for every live dependency of the kit (commands, scene rebuild, render, contact sheet, storage, writer,
 * HeyGen voice, music, sound, swap, browse, frames). Lifted from tests/revisions-kit-explainers.test.ts, which imports
 * it; also the all-types battery's harness. Offline: nothing leaves the process.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

import type { ExplainersDb } from '@/lib/explainers/db';
import { unscheduleJob } from '@/lib/explainers/publish/schedule';
import { syncExplainerApproval } from '@/lib/explainers/publish/items';
import type { RevisionKit } from '@/lib/revisions/kit';
import { createExplainersKit, type ExplainersKitDeps } from '@/lib/revisions/kits/explainers';
import { scriptByFrame, type Exec } from '@/lib/revisions/kits/explainers/files';
import type { Query } from '@/lib/social/store/pg';

import { contentItem, openKitDb, setSpineStatus, editHtmlCases, type KitHarness } from './harness';

export const TOPIC = '72000000-0000-4000-8000-000000000001';
export const JOB = '72000000-0000-4000-8000-000000000002';
export const REFS = { jobId: JOB, topicId: TOPIC };

export const STORYBOARD = `---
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
export const SCRIPT = `# SCRIPT

## Line 1 — Opener (Frame 1)

    In the next 30 seconds, a mailbox teaches you an AI idea.

## Line 2 — The gap (Frame 2)

    How do you know a letter came without checking?

## Line 3 — Dictionary (Frame 3)

    A webhook rings your app the moment something happens.
`;
export const words = (text: string) => text.split(' ').map((w, i) => ({ text: w, start: i * 0.3, end: i * 0.3 + 0.25 }));
export const META = {
  bgm: { path: 'assets/bgm/track.mp3', volume: 0.16 },
  voices: [
    { frame: 1, path: 'assets/voice/01.wav', duration_s: 3, words: words('In the next 30 seconds, a mailbox teaches you an AI idea.') },
    { frame: 2, path: 'assets/voice/02.wav', duration_s: 3, words: words('How do you know a letter came without checking?') },
    { frame: 3, path: 'assets/voice/03.wav', duration_s: 3, words: words('A webhook rings your app the moment something happens.') },
  ],
};
export const CAPTION = 'A webhook is the mailbox flag of software.\n\n#webhooks #ai #automation';
export const OLD_VIDEO = `jobs/${JOB}/video.mp4`;

/** Test hooks on the stub voice: run something while it records, or make it fail. */
export type VoiceHooks = { during?: () => Promise<void>; fail?: (projectDir: string) => void };
/** The stub scene designer: what it was asked, and what it answers (a module drawing the brief). */
export type Designed = { asks: { brief: string; current?: string }[]; code?: (brief: string) => string };
export const designedModule = (brief: string) => `import { ground } from '../kit/core.js';\nexport default { ground: 'paper', draw: (t) => \`<svg><text x="10">${brief}</text></svg>\` };\n`;
export type Fx = { designed: Designed; swaps: string[]; kit: RevisionKit; db: ExplainersDb; q: Query; pg: PGlite; root: string; jobsRoot: string; dir: string; storage: string; calls: string[]; voiced: number[][]; rebuilt: string[]; hooks: VoiceHooks };

export async function fixture(o: { folder?: boolean; perReelCapUsd?: number; spendUsd?: number; unscheduleJob?: ExplainersKitDeps['unscheduleJob'] } = {}): Promise<Fx> {
  const { pg } = await openKitDb();
  const db: ExplainersDb = {
    query: async (t, p) => (await pg.query(t, p)) as never,
    transaction: async (fn) => fn(db),
  };
  const q: Query = (t, p) => db.query(t, p) as never;
  await db.query(`INSERT INTO explainers.topics (id, title, origin, status) VALUES ($1, 'What is a webhook? 30 seconds', 'manual', 'rendered')`, [TOPIC]);
  await db.query(
    `INSERT INTO explainers.jobs (id, topic_id, status, stage, trigger, mode, spend_usd, spend_cap_usd, orchestrator_model, frame_worker_model, opener, requested_at, finished_at)
     VALUES ($1, $2, 'ok', 'caption', 'click', 'development', $3, 8, 'm', 'm', 'paper-rip', now(), now())`,
    [JOB, TOPIC, o.spendUsd ?? 2],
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
  const swaps: string[] = [];
  const designed: Designed = { asks: [] };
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
    async designModule({ brief, current }) {
      designed.asks.push({ brief, ...(current ? { current } : {}) });
      return { code: (designed.code ?? designedModule)(brief), usd: 0.12 };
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
    swap: async ({ topic, url }) => (swaps.push(topic ?? url ?? ''), { summary: `new render on ${topic}`, data: { topic } }),
    browse: async () => [{ id: 'x' }],
    frames: async ({ sheet, video }) => [(sheet ?? video)?.path ?? 'none'],
    unscheduleJob: o.unscheduleJob ?? (async () => ({ ok: true, note: 'unscheduled' })),
    ...(o.perReelCapUsd != null ? { perReelCapUsd: async () => o.perReelCapUsd! } : {}),
    now: () => new Date('2026-12-10T12:00:00Z'),
  };
  return { designed, swaps, kit: createExplainersKit(deps), db, q, pg, root, jobsRoot, dir, storage, calls, voiced, rebuilt, hooks };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

/** A storage key moved on by the pipeline (a re-render outside the revision), shaped like the type's own keys. */
export const PIPELINE_VIDEO = `jobs/${JOB}/video.pipeline.mp4`;

export const harness: KitHarness = {
  vertical: 'explainers',
  async setup() {
    // The type's own un-approve (lib/explainers/publish/schedule.ts unscheduleJob): cancels the slot, withdraws the
    // approved verdict and syncs the spine. Pure SQL, so the fixture runs the real one.
    const fx = await fixture({ unscheduleJob: (db, jobId) => unscheduleJob(db, jobId) });
    const { q, db } = fx;
    const itemId = await contentItem(q, 'explainers', JOB, 'reel');
    const verdict = async (v: 'approved' | 'rejected' | null) => {
      await q(`DELETE FROM explainers.feedback WHERE job_id = $1`, [JOB]);
      if (v) await q(`INSERT INTO explainers.feedback (job_id, verdict) VALUES ($1, $2)`, [JOB, v]);
      await syncExplainerApproval(db, JOB);
    };
    return {
      q,
      kit: fx.kit,
      refs: REFS,
      itemId,
      calls: fx as unknown as Record<string, unknown>,
      // Where kit.load reads it (lib/revisions/kits/explainers/files.ts statusOf): the review verdict and its spine
      // copy, the spine schedule (slots 'afternoon'/'late'), and publish attempts.
      async setStatus(s) {
        await q(`DELETE FROM social_hub.publish_attempts WHERE content_item_id = $1`, [itemId]);
        await setSpineStatus(q, itemId, 'explainers', 'review', 'afternoon');
        if (s === 'approved' || s === 'scheduled') {
          await verdict('approved');
          if (s === 'scheduled') await setSpineStatus(q, itemId, 'explainers', 'scheduled', 'afternoon');
        } else if (s === 'rejected') await verdict('rejected');
        else if (s === 'published') {
          await verdict('approved');
          await q(`INSERT INTO social_hub.publish_attempts (content_item_id, vertical, trigger, status, caption) VALUES ($1, 'explainers', 'approve', 'published', $2)`, [itemId, CAPTION]);
        } else if (s === 'preview') {
          await verdict(null);
          await q(`UPDATE explainers.jobs SET status = 'running' WHERE id = $1`, [JOB]);
        } else await verdict(null);
      },
      remove: async () => void (await q(`DELETE FROM explainers.jobs WHERE id = $1`, [JOB])),
      changeFilesOutside: async () =>
        void (await q(`INSERT INTO explainers.artifacts (job_id, kind, storage_path, bytes, storage_location) VALUES ($1, 'video', $2, 9, 'bucket')`, [JOB, PIPELINE_VIDEO])),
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
      happy: { args: { path: 'caption/text', value: 'A webhook is the flag on your mailbox.' } },
      badTarget: { args: { path: 'scenes/09-nope/shows', value: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { path: 'caption/text' }, errors: ['bad_args'] },
      // lib/revisions/kits/explainers/video-core.ts READ_ONLY: ids and derived values are locked.
      lockedField: { args: { path: 'scenes/02-gap/number', value: 7 } },
    },
    arrange: {
      happy: { args: { op: 'move', target: { element: 'scene:03-dictionary' }, to: 2 } },
      badTarget: { args: { op: 'remove', target: { element: 'scene:09-nope' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene:02-gap' } }, errors: ['bad_args'] },
      lockedField: { na: 'no Explainer scene is locked in place: the eight fixed beats are a house rule a revision may set aside (EXPLAINERS_RULES.fixedBeats, GUIDE rules)' },
    },
    time: {
      happy: { args: { op: 'place', what: 'music:drop', at_ms: 4000, end_ms: 5000 } },
      badTarget: { args: { op: 'place', what: 'scenes/09-nope/shows', at_ms: 4000 }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'place', what: 'music:drop' }, errors: ['bad_args'] },
      lockedField: { args: { op: 'place', what: 'scenes/02-gap/number', at_ms: 4000 } },
    },
    write: {
      happy: { args: { target: { element: 'scene:02-gap' }, brief: 'warmer' } },
      badTarget: { args: { target: { element: 'scene:09-nope' }, brief: 'warmer' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene:02-gap' } }, errors: ['bad_args'] },
      lockedField: { args: { target: { path: 'scenes/02-gap/number' }, brief: 'warmer' } },
    },
    voice: {
      happy: { args: { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' } },
      badTarget: { args: { target: { path: 'scenes/09-nope/lines/v-09-nope' }, text: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'voice targets a line or scene, never a field: it writes only words, pause, speed, the voice and pronunciations (video-kit.ts voice)' },
    },
    score: {
      happy: { args: { op: 'mix', target: { element: 'music' }, level_db: -6 } },
      badTarget: { args: { op: 'sfx', target: { path: 'sfx/events/nope' }, query: 'door' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'score sets levels and picks sounds; the mix and music fields are all settable (video-kit.ts score)' },
    },
    design: {
      happy: { args: { target: { element: 'scene:02-gap' }, brief: 'the critter opens the mailbox' } },
      badTarget: { args: { target: { element: 'scene:09-nope' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'scene:02-gap' } }, errors: ['bad_args'] },
      lockedField: { na: 'a code-built scene is set aside with a design brief, not locked (video-kit.ts designer setAside)' },
    },
    swap_item: {
      happy: { args: { target: {}, topic: 'RAG' }, unchanged: 'an Explainer swap queues a NEW render for the same slot (deps.swap); this post stays' },
      badTarget: { na: 'the video swap has no item to miss: pools.pickItem answers {} and the type\'s own lookup (deps.swap) picks the topic (video-kit.ts pools)' },
      missingField: { na: 'swap_item needs no topic or link: with neither it takes the best idea in the pool (toolbox/tools/swap_item.ts)' },
      lockedField: { na: 'nothing on the post is touched by a swap' },
    },
    // The scene module is written by the render, so the fixture puts one in the working folder first (kit test: withModule).
    edit_html: {
      ...editHtmlCases(),
      happy: {
        args: async (env) => {
          const fx = env.calls as unknown as Fx;
          const module = `import { scope, label } from '../kit/core.js';\n// the gap: a critter at the mailbox\nexport default { ground: 'paper', draw: (t) => \`<svg>\${scope('gap')}<text x="40" fill="#1a1a1a">Is the flag up?</text></svg>\` };\n`;
          fs.writeFileSync(path.join(fx.dir, 'assets', 'frames', '02-gap.js'), module);
          return { target: { element: 'scene:02-gap' }, html: `${module}// hand edit\n` };
        },
      },
    },
  },
  // A free text field that still renders new files: a sound event's name (the sound and mix steps run again). A spoken
  // line is not free (its voice, $0.05) and the caption alone renders nothing new (metadata only).
  freeSet: { path: 'sfx/events/02-gap.1/what', values: ['pop-2', 'pop-3'] },
  notes: {
    // New spoken words go through voice (words saved, then that line recorded), as the guide says.
    wording: { instruction: 'Frame 2: ask how you would know a letter came', stageTag: 'plan', calls: [{ tool: 'voice', input: { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' } }] },
    visual: {
      instruction: 'Frame 2 should show the critter opening the mailbox',
      stageTag: 'build',
      calls: [{ tool: 'set', input: { path: 'scenes/02-gap/shows', value: 'The critter opens the mailbox' } }],
      expect(env) {
        const rebuilt = (env.calls as unknown as Fx).rebuilt;
        if (rebuilt.join() !== '02-gap') throw new Error(`expected frame 02-gap rebuilt, got ${JSON.stringify(rebuilt)}`);
      },
    },
    remake: {
      instruction: 'Make this one about RAG instead',
      stageTag: 'plan',
      calls: [{ tool: 'swap_item', input: { target: {}, topic: 'RAG' } }],
      expect(env) {
        const swaps = (env.calls as unknown as Fx).swaps;
        if (swaps.join() !== 'RAG') throw new Error(`expected one new render on RAG, got ${JSON.stringify(swaps)}`);
      },
    },
  },
  paid: { tool: 'voice', input: { target: { path: 'scenes/02-gap/lines/v-02-gap' }, text: 'How would you know a letter came?' } },
  // lib/explainers/storage.ts: ARTIFACT_BUCKET = 'explainers' (line 12); bucketArtifactStore uploads there (line 56)
  // and signArtifact signs there (line 73). The kit's live store is liveExplainersDeps.store (kits/explainers/live.ts:135).
  signBucket: 'explainers',
  sampleKey: OLD_VIDEO,
  worker: 'explainers',
};
