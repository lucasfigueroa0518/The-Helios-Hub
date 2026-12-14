/**
 * Revisions that do anything: the Explainers kit (AI 101 reels). Contract: planning/Social Hub/2026-12-10-revisions-do-anything/
 * CONTRACT.md §4; leaves: coverage.ts TYPE_LEAVES.explainers.
 *
 * The recipe (kits/explainers/video-core.ts) is the whole reel: its frames (the eight beats as planned, each with
 * its spoken line, on-screen words, what it shows, picture beats, length, hold, transition, look, camera, motion),
 * the voice (id, speed, pronunciations), burned-in captions, the music bed and its changes over time, the sound
 * events, the mix, word-pinned syncs and the Instagram caption. It is read from the job's working folder
 * (kits/explainers/files.ts) and the job's artifact rows.
 *
 *   set / arrange / time / score levels   never call a model; they write the folder at once.
 *   write                                 the type's script writer (the job's orchestrator model) for new words.
 *   voice                                 HeyGen TTS for the changed lines only (audio.mjs --missing-only).
 *   score (a new track / sound)           the HeyGen music search (placeMusic) and the local sound library.
 *   design                                the scene designer writes the frame's module (custom_html), mounted as it is
 *                                         at render: never the paid scene rebuild.
 *   edit_html                             the frame's module itself (kits/explainers/html-store.ts), by hand or by the
 *                                         scene designer; a hand-edited frame is mounted from its code, never rebuilt.
 *   swap_item                             a new render of another pool topic for the same slot.
 *   render                                the build's own steps after a change (G3): voice → sync-durations → pace →
 *                                         rebuilt frames → music → sound → captions → mix → assemble → render, the
 *                                         new video and contact sheet stored under NEW keys, the job pointed at them.
 *
 * Explainers are drawn: `find` and `generate` say so (not_for_this_type), and so does a cover (Instagram shows the
 * first frame). Without the working folder only the caption can change; every scene tool fails with a plain note.
 */
import { EXPLAINERS_FOLDER_GONE_NOTE, EXPLAINERS_SCENE_REDO_SHARE, EXPLAINERS_STAGE_TAGS } from '../descriptions/explainers';
import type { ExplainersDb } from '@/lib/explainers/db';
import { CAPTION_MAX_CHARS } from '@/lib/explainers/publish/config';
import { DEFAULT_SETTINGS } from '@/lib/explainers/settings';
import type { ActionTarget } from '@/lib/publishing/actions/types';

import type { BrowsePool, CheckResult, RevisionKit, SetAside, Snapshot, Target } from '../kit';
import type { HtmlDesignInput } from '../toolbox';
import { readSceneModule } from './explainers/html-store';

import { clone, lazyKit, moduleText, type LazyKit } from '../toolbox';
import { createVideoKit, videoShape, type StoredPost, type VideoSpec } from './explainers/video-kit';
import { allLines, numbersIn, type Scene, type VideoRecipe, type VideoRules } from './explainers/video-core';
import {
  asSnapshot,
  captionTo,
  copyBack,
  copyOut,
  dropSheetsAfter,
  EXPLAINER_BEATS,
  jobIdOf,
  joinCaption,
  latestOf,
  pointAt,
  pruneCopies,
  readFolder,
  readJob,
  runSteps,
  sheetSeqOf,
  splitCaption,
  VOICE_USD_PER_LINE,
  statusOf,
  writeFolder,
  type ExplainersSnapshot,
  type JobInfo,
  type PipelineDeps,
  type Pointer,
} from './explainers/files';
import path from 'node:path';
import fs from 'node:fs';

export const EXPLAINERS_KIT_STAGE_TAGS = [...EXPLAINERS_STAGE_TAGS, 'voice', 'music', 'sound', 'timing'] as const;

export const EXPLAINERS_RULES: VideoRules = {
  vertical: 'explainers',
  transitions: ['cut', 'fade', 'dissolve', 'push', 'wipe', 'zoom', 'whip'],
  houseTransitions: ['cut'],
  cameras: ['hold', 'push', 'pull', 'drift', 'pan', 'track'],
  looks: ['world', 'mechanism'],
  captionLooks: ['skin', 'pill'],
  sfxKinds: ['impact', 'sting', 'whoosh', 'pop', 'tick', 'click', 'foley', 'sustain'],
  fixedBeats: EXPLAINER_BEATS,
  lineLabels: false,
  cover: false,
  media: false,
  rebuildOnSpoken: false,
  captionMax: CAPTION_MAX_CHARS,
  hashtagsHouse: { min: 3, max: 5 },
  lengthHouse: { min: 25_000, max: 60_000 },
};

const GUIDE: RevisionKit['guide'] = {
  steps: [
    'An Explainer teaches one AI or software idea in a short vertical video. It is made in this order:',
    '1. Plan: the story is laid out as eight frames (opener, the idea, the hand-off, the parts, the close), each with one spoken line, what it shows and its picture beats. The opener, the hand-off and the close are built by code from their banks; the others by a frame worker.',
    '2. Voice: each frame’s line is read by the HeyGen voice. Respellings in the pronounce map go to the voice only; captions keep the written spelling.',
    '3. Pace: the voice’s word times set each frame’s length; silences are tightened; a hold adds stillness after a frame.',
    '4. Build: each frame is built from its plan in the world look or the mechanism look; the camera and motion follow the spoken words.',
    '5. Sound: a music bed is chosen and fitted to the length, sound events land on words, captions are grouped from the voice’s words, then everything is assembled and rendered.',
    'A change re-runs only what depends on it: new words need their line voiced again, which re-paces the reel and moves the captions, music fit and sound with it. A frame’s look rebuilds that frame only. The Instagram caption needs nothing re-made.',
  ].join('\n'),
  design: [
    'Frames follow the faceless-explainer visual system: a world look (a scene that lives and moves) or a mechanism look (the idea’s parts, labelled, working), in the brand palette and type, nothing decorative that does not teach.',
    'Motion and camera land on spoken words; one idea is on screen at a time; on-screen words are few and name what the voice names.',
    'Captions sit in their keep-out band in the project’s caption skin, grouped by phrase. Frames cut to each other.',
  ].join('\n'),
  rules: [
    'House rules (a revision may set them aside, and the review shows it): the eight beats in their order, cut transitions only, 25–60 seconds, 3–5 hashtags.',
    'Words come from the topic and its source; a new number or name must be in them.',
    'The opener, hand-off and close are code-built: a change to their look is a design brief for the frame worker instead.',
  ].join('\n'),
  fields: [
    'scenes/<frame id>/name, on_screen, shows, shots, duration_ms, hold_ms, transition, camera, look, motion',
    'scenes/<frame id>/lines/v-<frame id>/text (the spoken line), pause_ms, speed',
    'voice/voice_id, voice/speed, voice/pronounce/<word>',
    'captions/on, captions/look, captions/overrides/<line id>',
    'music/on, music/track, music/mood, music/level_db, music/changes/<id>/at_ms|action|style|level_db|dur_ms',
    'sfx/on, sfx/events/<id>/at_ms|kind|what|dur_ms|level_db',
    'mix/voice_db, mix/music_db, mix/sfx_db, mix/loudness_lufs; syncs/<id>/what; caption/text, caption/hashtags',
  ].join('\n'),
};

// ── Deps ───────────────────────────────────────────────────────────────────

export type ExplainersKitDeps = {
  db(): Promise<ExplainersDb>;
  jobsRoot(): string;
  /** The steps' commands, the scene rebuild, the render and the store (kits/explainers/files.ts). */
  steps: Omit<PipelineDeps, 'redoScene'> & { redoScene(input: { job: JobInfo; projectDir: string; frameId: string; frameNumber: number; note: string }, spend: (usd: number) => void): Promise<{ ok: boolean; error?: string }> };
  /**
   * The scene designer: a frame's whole module from a brief (and the module as it is, unless fresh). One model call
   * (kits/explainers/module-designer-live.ts); `code` is '' when none came back.
   */
  designModule(input: HtmlDesignInput & { job: JobInfo }): Promise<{ code: string; usd: number }>;
  /** The script writer: new words for the target (field values), from the job's own model. */
  write(input: { job: JobInfo; recipe: VideoRecipe; target: Target; brief: string }): Promise<{ patch: { path: string; value: unknown }[]; usd: number; note?: string }>;
  /** Record these frames' lines (audio.mjs --missing-only) with the recipe's voice. */
  voice(input: { projectDir: string; recipe: VideoRecipe; frames: number[] }): Promise<{ usd: number; notes: string[] }>;
  music(input: { projectDir: string; pick?: string; query?: string }): Promise<{ track: string; mood: string | null; usd: number }>;
  sfx(input: { projectDir: string; pick?: string; query?: string }): Promise<{ kind: string; what: string } | null>;
  /** A new render of another pool topic for the same slot (idea-swap design). */
  swap(input: { job: JobInfo; topic?: string; url?: string }): Promise<{ summary: string; data?: unknown }>;
  browse(input: { pool: BrowsePool; query?: string; limit: number; projectDir: string | null }): Promise<unknown[]>;
  /** Pictures of the reel for the agent: the contact sheet, or a frame at a time. */
  frames(input: { projectDir: string | null; video: Pointer | null; sheet: Pointer | null; atMs?: number }): Promise<string[]>;
  unscheduleJob(db: ExplainersDb, jobId: string): Promise<{ ok: boolean; note: string }>;
  /** The per-reel cap a new render gets now (Settings `per_reel_cap_usd`): what a swap's new job may spend. */
  perReelCapUsd?(): Promise<number>;
  now?: () => Date;
};

/**
 * Estimates (USD). The voice is HeyGen's per-line price as the cost page carries it; HeyGen reports none per call.
 * `design`: one scene designer call writing a whole module (about 20k tokens in and out); render mounts it for free.
 */
export const EXPLAINERS_ESTIMATES = { voicePerLine: VOICE_USD_PER_LINE, write: 0.08, music: 0, design: 0.25, sceneShareOfCap: EXPLAINERS_SCENE_REDO_SHARE };

/** What the scene designer follows: the type's design guide and the module's shape (html-store.ts SCENE_MODULE_CONTRACT). */
export const EXPLAINERS_MODULE_DESIGN = [
  'EXPLAINERS DESIGN SYSTEM',
  'Frames follow the faceless-explainer visual system: a world look (a scene that lives and moves) or a mechanism look (the idea’s parts, labelled, working), in the brand palette and type, nothing decorative that does not teach.',
  'Motion and camera land on spoken words; one idea is on screen at a time; on-screen words are few and name what the voice names.',
  'Captions sit in their keep-out band (y 250–570): nothing important is drawn there. Draw with the kit (../kit/core.js and its neighbours) the way the module already does.',
].join('\n');

/**
 * What a new Explainer production costs (M2), at its real cost (Tommy, 2026-12-13: "Always the real cost"): what
 * making this reel really cost (its recorded spend without later revisions). Only a reel with no recorded spend falls
 * back to the cap a new render runs under (live setting, this job's cap, the shipped default: the largest).
 */
export const explainersProductionUsd = (liveCapUsd: number | null | undefined, jobCapUsd: number | null | undefined, productionUsd?: number | null): number =>
  productionUsd != null && productionUsd > 0 ? Math.round(productionUsd * 100) / 100 : Math.max(liveCapUsd ?? 0, jobCapUsd ?? 0, DEFAULT_SETTINGS.per_reel_cap_usd);

/**
 * One scene rebuilt at render, at its real cost (Tommy, 2026-12-13: "Always the real cost"): what making this
 * Explainer really cost, shared over its scenes. Pass the
 * production spend, not the running total: a revision's rebuilds would push the next quote up each time. Only a job
 * with no recorded spend falls back to the rebuild share of its cap.
 * (Live 2026-12-13: a $23.30 Explainer was quoted $13.50 a scene, 25% of its $54 cap.)
 */
export const explainersSceneUsd = (jobCapUsd: number | null | undefined, spentUsd?: number | null, sceneCount?: number): number => {
  const real = spentUsd != null && spentUsd > 0 && sceneCount && sceneCount > 0 ? spentUsd / sceneCount : null;
  return Math.round((real ?? (jobCapUsd ?? DEFAULT_SETTINGS.per_reel_cap_usd) * EXPLAINERS_SCENE_REDO_SHARE) * 100) / 100;
};

const projectDirOf = (root: string, jobId: string) => path.join(root, jobId, 'project');
const hasFolder = (dir: string) => fs.existsSync(path.join(dir, 'STORYBOARD.md')) && fs.existsSync(path.join(dir, 'SCRIPT.md'));

export function createExplainersKit(deps: ExplainersKitDeps): RevisionKit {
  const jobs = new Map<string, JobInfo>();
  /** The live per-reel cap, read with the post (estimates are synchronous). */
  let liveCap: number | null = null;

  async function job(refs: ActionTarget): Promise<JobInfo | null> {
    const j = await readJob(await deps.db(), refs);
    if (j) jobs.set(j.id, j);
    return j;
  }
  const dirFor = (jobId: string) => projectDirOf(deps.jobsRoot(), jobId);

  async function read(refs: ActionTarget): Promise<(StoredPost & { job: JobInfo; latest: Awaited<ReturnType<typeof latestOf>> }) | null> {
    const db = await deps.db();
    const j = await job(refs);
    if (!j) return null;
    const latest = await latestOf(db, j.id);
    const dir = dirFor(j.id);
    const folder = hasFolder(dir);
    const got = readFolder(folder ? dir : null, latest.storyboard, null, Boolean(j.opener));
    const status = await statusOf(db, j, latest);
    if (deps.perReelCapUsd) liveCap = await deps.perReelCapUsd().catch(() => liveCap);
    const cap = splitCaption(latest.caption ?? '');
    const side = got?.sidecar;
    const recipe: VideoRecipe = {
      version: 1,
      job_id: j.id,
      folder,
      scenes: got?.scenes ?? [],
      voice: side?.voice ?? { voice_id: null, speed: 1, pronounce: [] },
      captions: side?.captions ?? { on: true, look: 'skin', overrides: [] },
      music: { on: got?.music.on ?? false, track: got?.music.track ?? null, mood: got?.music.mood ?? null, level_db: side?.music.level_db ?? 0, changes: side?.music.changes ?? [] },
      sfx: { on: side?.sfx_on ?? true, events: got?.sfx ?? [] },
      mix: side?.mix ?? { voice_db: 0, music_db: 0, sfx_db: 0, loudness_lufs: -14 },
      caption: { text: cap.text, hashtags: cap.hashtags, locked: false },
      cover: null,
      syncs: side?.syncs ?? [],
      clock: got?.clock ?? null,
      item: { id: j.topic_id, topic: j.topic, source: j.source },
    };
    const files = [latest.video?.path, latest.sheet?.path].filter((x): x is string => Boolean(x));
    return { status, recipe, files, job: j, latest };
  }

  const spec: VideoSpec = {
    rules: EXPLAINERS_RULES,
    label: 'Explainers',
    stageTags: EXPLAINERS_KIT_STAGE_TAGS,
    guide: GUIDE,
    folderGoneNote: EXPLAINERS_FOLDER_GONE_NOTE,

    store: {
      async read(_q, refs) {
        const got = await read(refs);
        return got && { status: got.status, recipe: got.recipe, files: got.files };
      },
      async write(_q, refs, next, prev) {
        const db = await deps.db();
        const id = jobIdOf(refs);
        if (!id) throw new Error('this Explainer could not be found');
        const was = joinCaption(prev.caption);
        const now = joinCaption(next.caption);
        if (was !== now) {
          const latest = await latestOf(db, id);
          if (!(await captionTo(db, id, latest.caption, now))) throw new Error('the reel changed or started posting just now');
        }
        const sameButCaption = JSON.stringify({ ...next, caption: null }) === JSON.stringify({ ...prev, caption: null });
        if (sameButCaption) return;
        const dir = dirFor(id);
        if (!hasFolder(dir)) throw new Error(EXPLAINERS_FOLDER_GONE_NOTE);
        writeFolder(dir, next, prev);
      },
      async snapshot(q, refs, post) {
        const db = await deps.db();
        const id = jobIdOf(refs)!;
        const latest = await latestOf(db, id);
        const dir = dirFor(id);
        const jobDir = path.join(deps.jobsRoot(), id);
        const copy = hasFolder(dir) ? copyOut(dir, jobDir) : null;
        // Copies no Undo can need any more go now (files.ts pruneCopies says which are kept).
        await pruneCopies(q, jobDir, copy);
        const snap: ExplainersSnapshot = { recipe: clone(post.recipe), caption: latest.caption, video: latest.video, sheet: latest.sheet, copy, sheetSeq: await sheetSeqOf(db, id) };
        return asSnapshot(snap);
      },
      async restore(_q, refs, snap: Snapshot) {
        const s = snap.recipe as ExplainersSnapshot;
        const db = await deps.db();
        const id = jobIdOf(refs);
        if (!id) throw new Error('this Explainer could not be found');
        if (s.copy) {
          const dir = dirFor(id);
          if (!fs.existsSync(s.copy)) throw new Error('the copy of the working files is gone, so the reel could not be put back');
          copyBack(dir, s.copy);
        }
        const latest = await latestOf(db, id);
        if ((latest.caption ?? '') !== (s.caption ?? '') && !(await captionTo(db, id, latest.caption, s.caption ?? ''))) throw new Error('the reel changed or is posting, so its caption was not put back');
        if (s.video && latest.video?.path !== s.video.path && !(await pointAt(db, id, s.video, s.sheet))) throw new Error('the reel is posting, so its video was not put back');
        // The post had no contact sheet: the revision's sheets come off, so it is back exactly as it was.
        if (!s.sheet && s.sheetSeq != null && (await latestOf(db, id)).sheet && !(await dropSheetsAfter(db, id, s.sheetSeq))) throw new Error('the reel is posting, so its contact sheet was not put back');
      },
    },

    makers: {
      async write(ctx, recipe, target, brief) {
        const j = jobs.get(recipe.job_id) ?? (await job(ctx.refs));
        if (!j) throw new Error('the job is gone');
        const out = await deps.write({ job: j, recipe, target, brief });
        return { patch: out.patch, spentUsd: out.usd, note: out.note };
      },
      async voice(_ctx, recipe, lineIds) {
        const frames = [...new Set(lineIds.map((id) => recipe.scenes.find((s) => s.lines.some((l) => l.id === id))?.number).filter((n): n is number => n != null))];
        const dir = dirFor(recipe.job_id);
        // The folder holds the new words already (set/write saved them); the voice reads SCRIPT.md.
        const out = await deps.voice({ projectDir: dir, recipe, frames });
        return { spentUsd: out.usd, notes: out.notes };
      },
      async music(_ctx, recipe, want) {
        const out = await deps.music({ projectDir: dirFor(recipe.job_id), ...want });
        return { track: out.track, mood: out.mood, spentUsd: out.usd };
      },
      sfx: (_ctx, recipe, want) => deps.sfx({ projectDir: dirFor(recipe.job_id), ...want }),
      async design(ctx, recipe, sceneId, brief) {
        // The scene designer writes the frame's module now; render mounts it, so no paid scene rebuild follows.
        const j = jobs.get(recipe.job_id) ?? (await job(ctx.refs));
        if (!j) throw new Error('the job is gone');
        const s = recipe.scenes.find((x) => x.id === sceneId);
        const current = s?.custom_html ?? readSceneModule(dirFor(j.id), sceneId) ?? undefined;
        const out = await deps.designModule({ job: j, designSystem: EXPLAINERS_MODULE_DESIGN, brief, ...(current ? { current } : {}), placeholders: [], language: 'scene-module', element: `scene:${sceneId}`, ctx });
        if (!out.code.trim()) return { html: null, brief, spentUsd: out.usd, refused: 'the scene designer returned no code, so the frame was not changed' };
        return { html: out.code, brief, spentUsd: out.usd };
      },
      async swap(ctx, recipe, want) {
        const j = jobs.get(recipe.job_id) ?? (await job(ctx.refs));
        if (!j) throw new Error('the job is gone');
        const out = await deps.swap({ job: j, ...want });
        return { summary: out.summary, spentUsd: 0, data: out.data };
      },
      browse: (_ctx, recipe, pool, query, limit) => deps.browse({ pool, query, limit, projectDir: recipe.folder ? dirFor(recipe.job_id) : null }),
    },

    pipeline: {
      async run(ctx, recipe, plan) {
        const db = await deps.db();
        const j = jobs.get(recipe.job_id) ?? (await job(ctx.refs));
        if (!j) throw new Error('this Explainer could not be found');
        if (plan.metadataOnly || plan.steps.every((s) => s === 'store')) {
          const latest = await latestOf(db, j.id);
          return { files: [latest.video?.path, latest.sheet?.path].filter((x): x is string => Boolean(x)), images: [], notes: [], spentUsd: 0, ran: [] };
        }
        const dir = dirFor(j.id);
        if (!hasFolder(dir)) throw new Error(EXPLAINERS_FOLDER_GONE_NOTE);
        const steps: PipelineDeps = {
          ...deps.steps,
          redoScene: (input, spend) => deps.steps.redoScene({ ...input, job: j }, spend),
          // Lines left unvoiced are recorded by the voice maker (the Settings voice when the reel has none), and its
          // price reaches the meter (S1).
          recordVoice: (input) => deps.voice(input),
        };
        // The scene rebuild and the voice charge as they go (the rebuild's session aborts at the cap), on the meter.
        const out = await runSteps(steps, j, dir, recipe, plan, (usd) => ctx.meter.spend(usd));
        if (out.video && !(await pointAt(db, j.id, out.video, out.sheet))) throw new Error('the reel started posting while it was being made again, so the new video was kept aside and not used');
        const latest = await latestOf(db, j.id);
        const files = [latest.video?.path, latest.sheet?.path].filter((x): x is string => Boolean(x));
        const images = await deps.frames({ projectDir: dir, video: latest.video, sheet: latest.sheet }).catch(() => []);
        return { files, images, notes: out.notes, spentUsd: 0, ran: out.ran };
      },
      async view(ctx, recipe, target, atMs) {
        const latest = await latestOf(await deps.db(), recipe.job_id);
        const at = atMs ?? target?.at_ms ?? (target?.element?.startsWith('scene:') ? recipe.clock?.scenes.find((s) => `scene:${s.id}` === target.element)?.start_ms : undefined);
        return deps.frames({ projectDir: recipe.folder ? dirFor(recipe.job_id) : null, video: latest.video, sheet: latest.sheet, atMs: at == null ? undefined : at + 200 });
      },
    },

    checks: {
      async facts(_ctx, recipe, targets) {
        return explainersFacts(recipe, targets);
      },
      type: (_ctx, recipe) => explainersTypeChecks(recipe),
    },

    async unschedule(_q, refs) {
      const id = jobIdOf(refs);
      if (!id) return { ok: false, note: 'This Explainer could not be found.' };
      return deps.unscheduleJob(await deps.db(), id);
    },

    estimates: {
      voicePerLine: EXPLAINERS_ESTIMATES.voicePerLine,
      write: EXPLAINERS_ESTIMATES.write,
      music: EXPLAINERS_ESTIMATES.music,
      // The scene designer's call; render mounts the module it writes, so no rebuild is added.
      design: () => EXPLAINERS_ESTIMATES.design,
      find: 0,
      generate: { image: 0, clip: 0 },
      // A whole new render of another topic (M2): what making this one really cost.
      swap: (recipe) => {
        const j = jobs.get(recipe.job_id);
        return explainersProductionUsd(liveCap, j?.spend_cap_usd, j?.production_usd ?? j?.spend_usd);
      },
      // Every scene a change leaves to rebuild (M1): what one scene of this job really cost.
      sceneUsd: (recipe) => {
        const j = jobs.get(recipe.job_id);
        return explainersSceneUsd(j?.spend_cap_usd, j?.production_usd ?? j?.spend_usd, recipe.scenes.length);
      },
    },

    // edit_html: a frame's module, assets/frames/<frame id>.js; its custom code is always a whole module.
    html: {
      dirOf: (_ctx, recipe) => {
        const dir = dirFor(recipe.job_id);
        return hasFolder(dir) ? dir : null;
      },
      moduleIdOf: (_dir, scene) => scene.id,
      customIsModule: () => true,
      designSystem: EXPLAINERS_MODULE_DESIGN,
      designUsd: EXPLAINERS_ESTIMATES.design,
      designer: async (input, m, ctx) => {
        const j = await job(ctx.refs);
        if (!j) throw new Error('the job is gone');
        const out = await deps.designModule({ ...input, job: j });
        m.spend(out.usd);
        return { html: out.code };
      },
    },
  };
  return createVideoKit(spec);
}

// ── Checks ─────────────────────────────────────────────────────────────────

/** Hard: numbers spoken, shown or captioned that are not in the topic, its source line or the words first planned. */
export function explainersFacts(recipe: VideoRecipe, targets?: Target[]): CheckResult {
  const known = new Set<string>([...numbersIn(recipe.item.topic), ...numbersIn(recipe.item.source ?? '')]);
  const hard: string[] = [];
  const scoped = (id: string) => !targets?.length || targets.some((t) => t.element === `scene:${id}` || (t.path ?? '').startsWith(`scenes/${id}/`));
  for (const s of recipe.scenes) {
    if (!scoped(s.id)) continue;
    for (const l of s.lines) {
      const plan = numbersIn(`${s.shows} ${s.shots}`);
      for (const n of numbersIn(`${l.text} ${l.on_screen ?? ''} ${s.on_screen}`)) if (!known.has(n) && !plan.has(n)) hard.push(`frame ${s.number} says "${n}", which is not in the topic or the frame's plan`);
    }
    // The frame's own code (designed or hand-edited) draws words of its own: its numbers come from the same places.
    if (s.custom_html) {
      const ok = numbersIn(`${s.shows} ${s.shots} ${s.on_screen} ${s.lines.map((l) => `${l.text} ${l.on_screen ?? ''}`).join(' ')}`);
      for (const n of numbersIn(moduleText(s.custom_html))) if (!known.has(n) && !ok.has(n)) hard.push(`frame ${s.number}'s code shows "${n}", which is not in the topic, the frame's plan or its words`);
    }
  }
  return { hard, soft: [] };
}

/** The type's own house rules (soft) and breakages (hard). */
export function explainersTypeChecks(recipe: VideoRecipe): CheckResult {
  const hard: string[] = [];
  const soft: SetAside[] = [];
  const last = recipe.scenes.at(-1);
  if (last && !last.code_owned) soft.push({ rule: 'the close is the last frame', where: `scene:${last.id}` });
  const spoken = allLines(recipe).filter((x) => x.line.text.trim());
  if (!spoken.length) hard.push('the reel has no spoken line');
  for (const s of recipe.scenes as Scene[]) if (s.lines.some((l) => l.text.split(/\s+/).length > 45)) soft.push({ rule: 'one short spoken line per frame', where: `scene:${s.id}` });
  return { hard, soft };
}

// ── The live kit ───────────────────────────────────────────────────────────

/**
 * The live kit. Every service import is lazy, so importing this file opens no database and loads no client:
 * each member forwards to the kit built on first use.
 */
export const explainersKit: LazyKit = lazyKit(EXPLAINERS_RULES.vertical, 'Explainers', EXPLAINERS_KIT_STAGE_TAGS, GUIDE, videoShape('Explainers', EXPLAINERS_RULES), async () =>
  createExplainersKit((await import('./explainers/live')).liveExplainersKitDeps()),
);
