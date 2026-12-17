import { RUN_HANG_BACKSTOP_MS } from '@/lib/content-runs/hang-guard';
import { spawnSync } from 'node:child_process';

import { runSettled } from '@/lib/content-runs/render-settle';
import fs from 'node:fs';
import path from 'node:path';

import type { ExplainersDb } from '@/lib/explainers/db';
import { analogyBelowBar, chooseAnalogy, leastBadAnalogy, NO_ANALOGY_REASON, topicAnalogy, topicScene } from '@/lib/explainers/ideas/analogy';
import { harvestNewProps, type HarvestResult } from '@/lib/explainers/render/bank';
import type { IdeaModel } from '@/lib/explainers/ideas/generator';
import { RecordingExplainersJevRunner } from '@/lib/explainers/jev/runner';
import { frontForTopic, leastBadCandidate, pricedCall } from '@/lib/explainers/ideas/front/intake';
import { InjectionRun } from '@/lib/explainers/injection/recorder';
import { catalogMissWatcher, CATALOG_MISS, PLANNER_LOOK, PLANNER_ROLE, restoreCatalog, trimCatalog } from '@/lib/explainers/injection/catalog';
import { defaultExec, frameNumberOf, repairBuild, runBuild, type BuildDeps, type BuildOutcome, type Exec } from '@/lib/explainers/render/build';
import { finishSessionBTelemetry, rewriteSessionBTelemetry, SessionBTelemetry } from '@/lib/explainers/render/telemetry';
import { CacheWarmGate, frameWorkerForLook, PICTURE_CHECK_FILE, runAgentSession, SCENE_BUILDER_AGENT, scrubbedEnv, storyboardLooks, TECH_FRAME_WORKER_AGENT, type AgentQuery, type FrameLook, type MainAgent, type SessionResult } from '@/lib/explainers/render/agent';
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import {
  CODE_OWNED_FRAMES,
  gridFrames,
  gridLayout,
  netFrames,
  netPass,
  netViolations,
  pictureFixExtras,
  pictureFixNeeded,
  pictureGridParams,
  renderGrids,
  type FrameVisionJev,
  type GrayVideo,
  type NetStill,
  type PictureVision,
} from '@/lib/explainers/render/picture';
import { CONFUSING_PIECE_MAX, READS_AS_ROLE_MIN, WEAR_QUESTIONS, wearPasses } from '@/lib/explainers/jev/questions/wear-check';
import { SpendMeter } from '@/lib/explainers/render/meter';
import {
  ANSWER_KEY_FILE,
  applyDiagnosis,
  FINDINGS_FILE,
  findingsJson,
  FIX_PROMPT,
  ANALOGY_FIX_PROMPT,
  judgeReader,
  mergeFindings,
  parseAnswerKey,
  READER_PERSONAS,
  reelTestMarkdown,
  REEL_TEST_FILE,
  REEL_TEST_NEWCOMER_FILE,
  standInWord,
  storyboardTerm,
  agentUnderstandingModel,
  isRefusal,
  jsonInText,
  understandingUsd,
  unStandIn,
  type ReaderAnswers,
  type ReaderPersona,
  type SeriousFinding,
  type UnderstandingFindings,
  type UnderstandingModel,
} from '@/lib/explainers/render/understanding';
import { asReelWarning, groupWarnings, SERIOUS_LABELS, warningsSummary, type WarningsSummary } from '@/lib/explainers/warnings';
import { resolveSource, type FetchLike } from '@/lib/explainers/render/source';
import { HYPERFRAMES_BIN, HYPERFRAMES_ENV, isExplainers41, prepareWorkspace, recordMusicChoice, workspacePaths, type Workspace } from '@/lib/explainers/render/workspace';
import {
  addArtifact,
  addLintViolations,
  finishJob,
  getJob,
  getJobCta,
  getTopic,
  listLintViolations,
  jobSeq,
  recentHandoffs,
  recentOpeners,
  recordCost,
  setJobCta,
  setJobHandoff,
  setJobOpener,
  setJobStage,
  loadFirstTryLog,
  saveFirstTryLog,
} from '@/lib/explainers/repository';
import { loadSettings, loadThemeBrief, type ExplainersSettings, type OpenerVoice } from '@/lib/explainers/settings';
import type { ArtifactStore } from '@/lib/explainers/storage';
import type { ArtifactKind, JobRow, LintViolation, Mode, TopicRow } from '@/lib/explainers/types';
import { CaptionError, composeExplainerCaption, writeExplainerCaption, type CaptionDraft, type CaptionFacts, type CaptionOptions } from '@/lib/explainers/caption';
import type { JevTransport } from '@/lib/reels/jev/runner';
import { briefOpenerVoice, critterLooks, eventsFromDir, lintStoryboard, section, wearKit, wearReady } from '../../../explainers/lint/lint-storyboard.mjs';
import { mountFrames } from '../../../explainers/world-kit/mount.mjs';
import { CTA_CHOICE, HOOK_ID, lessonModule, writeCloseLine } from '../../../explainers/world-kit/frames.mjs';
import { ctaLine, pickCta } from '../../../explainers/world-kit/cta-bank.js';
import { hasOpenerSfx, placeOpenerSfx } from '../../../explainers/world-kit/opener-sfx.mjs';
import { HISTORY as OPENER_HISTORY, openerByKey, pickOpener } from '../../../explainers/world-kit/openers/bank.js';
import { FALLBACK_HANDOFF, HANDOFF_FRAME, HANDOFF_HISTORY, handoffByKey, listField, pickHandoff } from '../../../explainers/world-kit/handoff-bank.js';
import { pace } from '../../../explainers/world-kit/pace.mjs';
import { finishExplainerVideo, type FinishResult } from './finish';
import { planHook as directHook } from '@/lib/explainers/hook/planner';
import { priceAnthropicMessages } from '@/lib/anthropic-pricing';
import { OUT as EVENTS_TRACK, placeSound } from '../../../explainers/world-kit/sound.mjs';

export const PLAN_PROMPT =
  'Use the helios-explainer-director skill to run this reel. PHASE: plan. Do only the plan phase, then stop.';
export const BUILD_PROMPT =
  'Use the helios-explainer-director skill to run this reel. PHASE: build. STORYBOARD.md and SCRIPT.md are final; do only the build phase, through Finalize, then stop. Do not run the picture check and do not render: the worker does both.';

/** Session B for a resumed job (RenderDeps.resume): the build continues from what is on disk. */
export const RESUME_PROMPT = [
  'Use the helios-explainer-director skill to run this reel. PHASE: build. STORYBOARD.md and SCRIPT.md are final.',
  'This build was interrupted and is resuming in the same project: keep everything already on disk and do only what is missing.',
  'Do not generate the voice again (audio_meta.json and assets/voice/ exist); run audio.mjs sync-durations only if a frame has no voice_end.',
  'Run node assets/kit/pace.mjs, node assets/kit/music.mjs only if assets/bgm/track.mp3 is missing, and node assets/kit/opener-sfx.mjs; then write the frame packets.',
  'Keep assets/world/world.js if node assets/kit/try.mjs world passes. Dispatch frame workers only for frames whose module is missing or listed below as stale, then mount, try, bounds, sound, captions, assemble and finalize. Do not run the picture check and do not render: the worker does both.',
].join(' ');

/** One follow-up when session B stops successful but leaves beats unwritten. */
export function repairPrompt(missing: readonly number[]): string {
  return [
    'Use the helios-explainer-director skill to run this reel. PHASE: build.',
    `Frames ${missing.join(', ')} are missing from compositions/frames/.`,
    'Write each missing frame, then finish the build: assemble and check. Do not run the picture check and do not render: the worker does both.',
    'A tool result that says to stop and wait is a denied call, not a person. Retry it. Do not ask.',
  ].join(' ');
}

export type RenderDeps = {
  db: ExplainersDb;
  query: AgentQuery;
  store: ArtifactStore;
  jobsRoot: string;
  secrets: { anthropicApiKey: string; heygenApiKey: string };
  fetchSource?: FetchLike;
  /** Swappable for tests; the real one runs `hyperframes init` and build-frame. */
  prepare?: typeof prepareWorkspace;
  /** Swappable for tests; the real one runs the pinned `hyperframes lint --json`. */
  hyperframesLint?: (projectDir: string) => LintViolation[];
  /** Swappable for tests: the kit's text-bounds check (EX3-92), run on the built frames. */
  boundsCheck?: (projectDir: string) => LintViolation[];
  /** Swappable for tests: the kit's breakage checks (try.mjs, Explainers 4.2) once more after session B. */
  tryCheck?: (projectDir: string) => LintViolation[];
  /**
   * The A/B harness (.explainers-local/runs/ab-scene-builder.ts): settings that win over the stored
   * ones for this run only (e.g. scene_builder_model), and a stop right before session B, so one plan
   * can be built twice from identical copies (with `resume`, which starts at session B).
   */
  settingsOverride?: Partial<ExplainersSettings>;
  stopAt?: 'session_b';
  /** Swappable for tests: snap.mjs sequences for the picture check the worker runs (null: no stills). */
  snapSequences?: (projectDir: string) => SequenceManifest | null;
  /**
   * The cheap picture check (cost fix 2026-10-28): one vision call over contact grids on
   * picture_check_model. Without it, or when it fails, the legacy picture-checker session runs.
   */
  pictureVision?: PictureVision;
  /**
   * The wear check (VISUAL_SYSTEM_6.md § 4, § 6): one vision call per reel on picture_check_model, on a
   * contact sheet of the cast in their roles. Defaults to pictureVision; with neither it does not run.
   */
  wearVision?: PictureVision;
  /**
   * The picture net's Jev (visual audit 2026-12-01): the frame-vision questions on stills of the rendered reel.
   * Undefined: the live client when the worker runs live Jev (`analogy.jevTransport` is the live transport); null:
   * no Jev (the net then only scans the video for blips). Tests pass a stub.
   */
  frameVision?: FrameVisionJev | null;
  /** Swappable for tests: the picture net's grey decode of the video and its still extraction (ffmpeg otherwise). */
  netVideo?: { decode?: (video: string) => GrayVideo | null; extract?: (video: string, stills: NetStill[], dir: string) => Promise<NetStill[]> };
  /** Swappable for tests: the wear check's contact sheet (renderWearSheet otherwise). */
  wearSheet?: WearSheet;
  /**
   * The understanding test's readers and diagnosis (Explainers 4.2): direct Messages API calls on
   * reader_model. Without it the test does not run and the reel says so (`understanding:not_run`).
   */
  understanding?: UnderstandingModel | 'agent';
  /**
   * Swappable for tests. When session B stops without `renders/video.mp4` but
   * `index.html` is assembled, the worker renders it. No extra model call.
   */
  renderVideo?: (projectDir: string) => void | Promise<void>;
  /** Swappable for tests: the finish (cut to the scene, hook sound, loudness; finish.ts). */
  finishVideo?: (projectDir: string, o: { seq: number | null }) => FinishResult;
  /** The hook director (lib/explainers/hook/planner.ts planHook): the worker passes the live call;
   *  without it frame 2 is scored from its own events. The job prices and records each reply. */
  hookDirector?: typeof directHook;
  /** Adds the reel's verified new drawings to the asset bank (EX3-114); tests stub it. */
  harvest?: (input: { projectDir: string; jobId: string; topic: string }) => HarvestResult;
  /** Swappable for tests. The real one calls Sonnet. A finished video always gets one. */
  writeCaption?: (facts: CaptionFacts, opts: CaptionOptions) => Promise<CaptionDraft>;
  /**
   * The analogy pass for a topic that has no picked analogy (EX3-31): the analogy writer and
   * Jev. Without it, such a topic fails with that reason.
   */
  analogy?: { ideaModel: IdeaModel; jevTransport: JevTransport };
  /** Swappable for tests: the deterministic assembly repair before the worker render (EX3-52, EX3-53). */
  repairAssembly?: (projectDir: string) => string[];
  /**
   * Resume an interrupted job in its existing workspace: no workspace preparation and, when the
   * plan (STORYBOARD.md, SCRIPT.md) is already there, no session A. Session B continues from the
   * build steps already done (RESUME_PROMPT). Spend carries on from the job's recorded spend.
   */
  resume?: boolean;
  /** Tests: the code build runner's command runner (build.ts defaultExec otherwise). */
  buildExec?: Exec;
  /** Extra resume instructions (e.g. frames to rebuild), appended to RESUME_PROMPT. */
  resumeNote?: string;
  /** Swappable for tests: the random draw of the opener (Math.random's shape). */
  random?: () => number;
  log?: (event: string, fields?: Record<string, unknown>) => void;
};

/** Where a job's workspace names its opener (openers/sound.mjs CHOICE). */
export const OPENER_CHOICE = path.join('assets', 'opener.json');

/**
 * The hero's kind from STORYBOARD.md's `## Anchor scene` (`hero: <entity id> — critter | object`):
 * the director stages the analogy and picks the hero (EX3-128). A storyboard without one: critter.
 */
export function storyboardHero(storyboard: string): 'critter' | 'object' {
  const m = /^\s*-?\s*hero:.*?\b(critter|object)\b[^\n]*$/im.exec(storyboard);
  return m?.[1]?.toLowerCase() === 'object' ? 'object' : 'critter';
}

/**
 * Frame 1's opener for this job (EX3-102): the one it already drew, or a random one of the bank
 * that none of the last HISTORY reels used, recorded on the job and written to assets/opener.json
 * for pace, the frame and the sound. A job resumed from before the bank (its worker's own frame 1
 * built, no choice file) keeps that frame and draws none: null. An object-led reel (the storyboard's
 * hero is an object, EX3-111, EX3-128) draws only from the openers that never touch the hero, and the
 * choice file says `"hero": "object"`. Drawn after the plan, which names the hero; pace.mjs reads the
 * choice in the build.
 */
export async function assignOpener(
  db: ExplainersDb,
  jobId: string,
  projectDir: string,
  { resuming = false, random = Math.random, hero = 'critter', voice = 'silent' }: { resuming?: boolean; random?: () => number; hero?: 'critter' | 'object'; voice?: OpenerVoice } = {},
): Promise<string | null> {
  // hx-6: the openers no longer touch the reel's hero (their critter is the house scholar), so an
  // object-led reel draws from the whole bank too; `hero` stays on the choice file for the sound
  const file = path.join(projectDir, OPENER_CHOICE);
  const onFile = (): string | null => {
    try {
      const k = JSON.parse(fs.readFileSync(file, 'utf8'))?.key;
      return openerByKey(k) ? k : null;
    } catch {
      return null;
    }
  };
  let key = (await getJob(db, jobId))?.opener ?? (resuming ? onFile() : null);
  if (!key || !openerByKey(key)) {
    const legacy = resuming && !fs.existsSync(file) && fs.existsSync(path.join(projectDir, 'assets', 'frames', '01-opener.js'));
    if (legacy) return null;
    try {
      key = pickOpener(await recentOpeners(db, jobId, OPENER_HISTORY), { rand: random }) as string;
      await setJobOpener(db, jobId, key);
    } catch (error) {
      // A database without the `opener` column yet (db/explainers_schema.sql, EX3-102): the reel
      // still gets an opener, drawn without the history, and the render goes on.
      if ((error as { code?: string })?.code !== '42703') throw error;
      key = pickOpener([], { rand: random }) as string;
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ key, name: openerByKey(key)?.name ?? key, hero, voice }, null, 1)}\n`);
  // hx-6: frame 1 lands on code's AI 101 card (no teaser scene), written now so frame 1 is whole
  // from the start; mount.mjs writes the same module again with the opener.
  const frames = path.join(projectDir, 'assets', 'frames');
  fs.mkdirSync(frames, { recursive: true });
  fs.writeFileSync(path.join(frames, `${HOOK_ID}.js`), lessonModule(key));
  return key;
}

/**
 * Frame 1's voice for the job in `projectDir` (EX6-14): its BRIEF.md's, the plan having been written
 * from it (a job resumed after the setting changed keeps the brief it planned with), else `fallback`
 * (the opener_voice setting).
 */
export function openerVoiceOf(projectDir: string, fallback: OpenerVoice): OpenerVoice {
  try {
    return briefOpenerVoice(fs.readFileSync(path.join(projectDir, 'BRIEF.md'), 'utf8')) as OpenerVoice;
  } catch {
    return fallback;
  }
}

/** Where a job's workspace names its hand-off (world-kit/frames.mjs HANDOFF_CHOICE). */
export const HANDOFF_CHOICE = path.join('assets', 'handoff.json');

/**
 * What frame 3's hand-off can draw from the plan (4.3): the anchor scene's hero `{ id, kind }`, the
 * mapped parts frame 3 names (`handoff_parts:`, entity ids) and its world sounds (`world_sounds:`,
 * foley words). Missing fields are empty: the pick then takes a template that needs none of them.
 */
export function handoffPlan(storyboard: string): { hero: { id: string; kind: 'critter' | 'object' } | null; parts: string[]; sounds: string[] } {
  const heroLine = /^\s*-?\s*hero:\s*([^\s—–-][^—–\n]*?)\s*[—–-]+\s*(critter|object)\b/im.exec(storyboard);
  const hero = heroLine ? { id: heroLine[1].trim().replace(/[`"]/g, ''), kind: heroLine[2].toLowerCase() as 'critter' | 'object' } : null;
  const heads = [...storyboard.matchAll(/^##\s+Frame\s+(\d+)\b.*$/gm)];
  const i = heads.findIndex((m) => Number(m[1]) === HANDOFF_FRAME);
  const block = i < 0 ? '' : storyboard.slice(heads[i].index! + heads[i][0].length, i + 1 < heads.length ? heads[i + 1].index : undefined);
  const field = (name: string) => new RegExp(`^\\s*-\\s*${name}:\\s*(.*)$`, 'im').exec(block)?.[1] ?? '';
  return { hero, parts: listField(field('handoff_parts'), 3), sounds: listField(field('world_sounds'), 2) };
}

/**
 * Frame 3's hand-off for this job (4.3): the one it already drew, or a random template that fits
 * the plan and that none of the last HANDOFF_HISTORY reels used, recorded on the job and written to
 * assets/handoff.json for pace, mount and the frame. Fail open: a database without the `handoff`
 * column draws without the history, and anything else wrong still writes FALLBACK_HANDOFF.
 */
export async function assignHandoff(
  db: ExplainersDb,
  jobId: string,
  projectDir: string,
  storyboard: string,
  { resuming = false, random = Math.random }: { resuming?: boolean; random?: () => number } = {},
): Promise<string> {
  const plan = handoffPlan(storyboard);
  const reel = { critterHero: plan.hero?.kind === 'critter', parts: plan.parts, sounds: plan.sounds };
  const file = path.join(projectDir, HANDOFF_CHOICE);
  let key: string | null = null;
  if (resuming) {
    try {
      const k = JSON.parse(fs.readFileSync(file, 'utf8'))?.key;
      key = handoffByKey(k) ? k : null;
    } catch {
      key = null;
    }
  }
  if (!key) {
    try {
      key = pickHandoff(await recentHandoffs(db, jobId, HANDOFF_HISTORY), reel, { rand: random });
      await setJobHandoff(db, jobId, key);
    } catch (error) {
      if ((error as { code?: string })?.code !== '42703') log42(error);
      key = key ?? pickHandoff([], reel, { rand: random });
    }
  }
  const pick = key ?? FALLBACK_HANDOFF;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ key: pick, name: handoffByKey(pick)?.name ?? pick, hero: plan.hero, parts: plan.parts, sounds: plan.sounds }, null, 1)}\n`);
  return pick;
}

/**
 * The close's call to action for this job (Lucas, 2026-11-28): the line it already drew (its choice
 * file, else the job's row), or the bank's next line in turn (by the job's seq; Lucas 2026-11-29: "Those closes need to rotate"), recorded on the job and written to assets/close.json. Then code writes it into SCRIPT.md as
 * frame 8's line, so the voice says it and the captions show it; the director never writes it. Fail
 * open: without the `cta` column or a seq, the pick hashed from the job id (the same for the same job).
 */
export async function assignCta(db: ExplainersDb, jobId: string, projectDir: string): Promise<string> {
  const file = path.join(projectDir, CTA_CHOICE);
  let line: string | null = null;
  try {
    line = ctaLine(JSON.parse(fs.readFileSync(file, 'utf8'))?.line);
  } catch {
    line = null;
  }
  if (!line) {
    try {
      line = ctaLine(await getJobCta(db, jobId)) ?? (pickCta((await jobSeq(db, jobId)) ?? jobId) as string);
      await setJobCta(db, jobId, line);
    } catch (error) {
      if ((error as { code?: string })?.code !== '42703') console.warn(JSON.stringify({ event: 'cta_history_failed', error: error instanceof Error ? error.message : String(error) }));
      line = line ?? (pickCta(jobId) as string);
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ line }, null, 1)}\n`);
  writeCloseLine(projectDir);
  return line;
}

/** A hand-off history error that is not the missing column: logged, never thrown (fail open). */
function log42(error: unknown): void {
  console.warn(JSON.stringify({ event: 'handoff_history_failed', error: error instanceof Error ? error.message : String(error) }));
}

/**
 * How a render ended. A finished reel always carries its warnings' count and the first two in plain
 * words (Explainers 4.2: the reel's notice); only a real crash or the spend cap fails a run.
 */
export type RenderOutcome = { status: 'ok'; warnings: WarningsSummary } | { status: 'failed'; error: string; capped: boolean };

class RenderFailure extends Error {
  constructor(message: string, readonly capped = false) {
    super(message);
  }
}

function recordCaptionCost(db: ExplainersDb, jobId: string, mode: Mode, draft: CaptionDraft): Promise<void> {
  return recordCost(db, {
    jobId,
    mode,
    vendor: 'anthropic',
    component: `post_caption:${draft.model}`,
    inputTokens: draft.inputTokens,
    outputTokens: draft.outputTokens,
    cacheReadTokens: draft.cacheReadTokens,
    cacheWriteTokens: draft.cacheWriteTokens,
    usd: draft.usd,
  });
}

function read(file: string): string | null {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function fileReady(file: string): boolean {
  return fs.existsSync(file) && fs.statSync(file).size > 0;
}

const BEAT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Frame numbers 1–8 that have no composition file yet. */
export function missingFrameNumbers(projectDir: string): number[] {
  const dir = path.join(projectDir, 'compositions', 'frames');
  const present = new Set<number>();
  if (fs.existsSync(dir)) {
    for (const file of fs.readdirSync(dir)) {
      const n = /^(\d+).+\.html$/.exec(file)?.[1];
      if (n) present.add(Number(n));
    }
  }
  // The opener off (BRIEF.md says Off, settings opener_on, 2026-11-28): there is no frame 1 to wait for.
  const off = (openerVoiceOf(projectDir, 'silent') as string) === 'off';
  return BEAT_NUMBERS.filter((n) => !present.has(n) && !(off && n === 1));
}

/** True when every voiced frame (1–7) has its scene module in assets/frames, so the worker can mount and render them. */
export function frameModulesWritten(projectDir: string): boolean {
  const dir = path.join(projectDir, 'assets', 'frames');
  if (!fs.existsSync(dir)) return false;
  // A frame's own module: NN-<name>.js. Not code's opener (01-opener.js) and not a frame's new props (*.props.js).
  // hx-6: frame 1 is all code's (the opener on its AI 101 card), so it is not a worker's to salvage.
  const own = fs.readdirSync(dir).filter((f) => /^\d+-[^.]+\.js$/.test(f) && f !== '01-opener.js');
  const have = new Set(own.map((f) => Number(/^(\d+)/.exec(f)?.[1])));
  return [2, 3, 4, 5, 6, 7].every((n) => have.has(n));
}

/** Init writes a placeholder index.html. A reel is assembled only once all eight frames exist. */
/**
 * Where a resumed job picks up, from what is on disk (2026-11-24: a deploy restart killed a finished reel in its
 * render step). 'plan': no plan on disk, start over. 'build': the plan is there, session B runs again with
 * RESUME_PROMPT (keep what is built, do only what is missing). 'finish': session B already finished (its telemetry
 * summary is written and every frame is assembled), so the job goes straight to the picture check (unless it has
 * its file), the render (unless the MP4 is there) and the caption, with no build session.
 */
export function resumePoint(ws: { jobDir: string; projectDir: string }): 'plan' | 'build' | 'finish' {
  if (!fs.existsSync(path.join(ws.projectDir, 'STORYBOARD.md')) || !fs.existsSync(path.join(ws.projectDir, 'SCRIPT.md'))) return 'plan';
  return fs.existsSync(path.join(ws.jobDir, 'telemetry', 'session-b-summary.json')) && projectAssembled(ws.projectDir) ? 'finish' : 'build';
}

function projectAssembled(projectDir: string): boolean {
  return fileReady(path.join(projectDir, 'index.html')) && missingFrameNumbers(projectDir).length === 0;
}

/**
 * Render an assembled project. Session B is supposed to do this; the first
 * three live runs stopped after a sandboxed `hyperframes check` could not
 * bind 127.0.0.1 and left no MP4. This runs the pinned CLI in the worker,
 * outside the agent sandbox. Throws when no video is written.
 */
/** Hang guard only; long renders are normal (CI decision 2026-11-10): the 12 h backstop, never a length limit. */
export const RENDER_TIMEOUT_MS = RUN_HANG_BACKSTOP_MS;

export async function renderProjectVideo(projectDir: string): Promise<void> {
  const out = path.join(projectDir, 'renders', 'video.mp4');
  if (fileReady(out)) return;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  // Returns when the video is finished even if the render's Chrome children linger (render-settle.ts, 2026-11-24).
  const res = await runSettled(HYPERFRAMES_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', 'renders/video.mp4'], {
    cwd: projectDir, env: { ...process.env, ...HYPERFRAMES_ENV }, output: out, timeoutMs: RENDER_TIMEOUT_MS,
  });
  if (res.error && res.status == null && !res.signal) throw new Error(`hyperframes render failed to start: ${res.error}`);
  if (res.status !== 0 || !fileReady(out)) {
    const tail = (res.stderr || res.stdout || '').trim().slice(-800);
    throw new Error(`hyperframes render exited ${res.status ?? 'with no status'}${tail ? `: ${tail}` : ''}`);
  }
}

function runNode(projectDir: string, script: string, args: string[]): string | null {
  const res = spawnSync(process.execPath, [script, ...args], {
    cwd: projectDir,
    env: { ...process.env, ...HYPERFRAMES_ENV },
    encoding: 'utf8',
    timeout: RUN_HANG_BACKSTOP_MS,
  });
  if (res.status === 0) return null;
  return `${path.basename(script)} exited ${res.status ?? 'with no status'}: ${(res.stderr || res.stdout || '').trim().slice(-300)}`;
}

/**
 * Session B is supposed to mount the frames, place the opener's sounds, build the captions, and
 * assemble. When it stops short with the scene modules written, finish those deterministic steps
 * here (no model) so the worker render below can run. Returns what it did, for the log.
 */
export function repairProjectAssembly(
  projectDir: string,
  { placeMusic = (dir: string) => runNode(dir, path.join(dir, 'assets', 'kit', 'music.mjs'), []) }: { placeMusic?: (dir: string) => string | null } = {},
): string[] {
  const done: string[] = [];
  const scripts = path.join(projectDir, '.claude', 'skills', 'faceless-explainer', 'scripts');
  const frameModules = path.join(projectDir, 'assets', 'frames');
  const modules = fs.existsSync(frameModules) ? fs.readdirSync(frameModules).filter((f) => f.endsWith('.js')) : [];
  if (modules.length === 0) return done;

  let changed = false;
  const metaFile = path.join(projectDir, 'audio_meta.json');
  // Unpaced frames (no timing files) are voice-length with no hold: pace them (EX3-60), then
  // re-mount every frame and re-place the opener sounds on frame 1's new length.
  let paced = false;
  if (fs.existsSync(metaFile) && !fs.existsSync(path.join(projectDir, 'assets', 'timing'))) {
    const result = pace(projectDir);
    done.push(result.ok ? `paced the frames (${result.total}s)` : `pacing failed: ${result.errors.join('; ')}`);
    if (result.ok) {
      const mounted = mountFrames(projectDir);
      done.push(`re-mounted ${mounted.mounted.join(', ')}`);
      const opener = placeOpenerSfx(projectDir);
      done.push(opener.ok ? 'placed the opener sounds' : `opener sounds failed: ${opener.errors.join('; ')}`);
      paced = true;
      changed = true;
    }
  }
  const unmounted = modules.filter((f) => !fs.existsSync(path.join(projectDir, 'compositions', 'frames', f.replace(/\.js$/, '.html'))));
  if (unmounted.length > 0) {
    const mounted = mountFrames(projectDir);
    if (mounted.mounted.length) {
      done.push(`mounted ${mounted.mounted.join(', ')}`);
      changed = true;
    }
  }
  if (fs.existsSync(metaFile) && !hasOpenerSfx(JSON.parse(fs.readFileSync(metaFile, 'utf8')))) {
    const placed = placeOpenerSfx(projectDir);
    done.push(placed.ok ? 'placed the opener sounds' : `opener sounds failed: ${placed.errors.join('; ')}`);
    changed ||= placed.ok;
  }
  // The music bed, when the session never placed it (EX3-82).
  if (fs.existsSync(metaFile) && !(JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { bgm?: unknown }).bgm) {
    const error = placeMusic(projectDir);
    done.push(error ?? 'placed the music');
    changed ||= !error;
  }
  // The frames' sound events, when the session never mixed them (EX3-63).
  const hasEvents = fs.readdirSync(frameModules).some((f) => f.endsWith('.events.json'));
  if (fs.existsSync(metaFile) && hasEvents && (paced || !fs.existsSync(path.join(projectDir, EVENTS_TRACK)))) {
    const sound = placeSound(projectDir);
    done.push(sound.placed > 0 ? `placed ${sound.placed} sound effects` : `sound design failed: ${sound.errors.join('; ') || 'nothing placed'}`);
    changed ||= sound.placed > 0;
  }
  if (!changed) return done;

  if (fs.existsSync(metaFile) && (paced || !fs.existsSync(path.join(projectDir, 'compositions', 'captions.html')))) {
    const error = runNode(projectDir, path.join(scripts, 'captions.mjs'), ['build', '--storyboard', './STORYBOARD.md', '--audio-meta', './audio_meta.json', '--hyperframes', '.', '--out', './caption_groups.json']);
    const built = fs.existsSync(path.join(projectDir, 'compositions', 'captions.html'));
    done.push(error ?? (built ? 'built the captions' : 'no captions (no narration)'));
  }
  const assembled = runNode(projectDir, path.join(scripts, 'assemble-index.mjs'), ['--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
  done.push(assembled ?? 'assembled index.html');
  if (!assembled) {
    const injected = runNode(projectDir, path.join(scripts, 'transitions.mjs'), ['inject', '--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
    done.push(injected ?? 'injected the transitions');
  }
  return done;
}

/** HyperFrames' own lint findings, as lint_violations rows. */
export function runHyperframesLint(projectDir: string): LintViolation[] {
  const res = spawnSync(HYPERFRAMES_BIN, ['lint', '--json'], {
    cwd: projectDir,
    env: { ...process.env, ...HYPERFRAMES_ENV },
    encoding: 'utf8',
  });
  try {
    const parsed = JSON.parse(res.stdout) as { findings?: Record<string, unknown>[] };
    return (parsed.findings ?? []).map((f) => {
      const file = String(f.file ?? f.path ?? '');
      const frame = /(?:^|\/)(\d+)-[^/]*\.html$/.exec(file)?.[1];
      return {
        source: 'hyperframes',
        rule: String(f.code ?? f.rule ?? 'unknown'),
        frame: frame ? Number(frame) : null,
        severity: f.severity === 'error' ? 'error' : 'warning',
        detail: String(f.message ?? ''),
      };
    });
  } catch {
    return [{ source: 'hyperframes', rule: 'lint_unavailable', frame: null, severity: 'warning', detail: (res.stderr || res.stdout).slice(-400) }];
  }
}

/**
 * The kit's text-bounds check (EX3-92) on the built frames, as lint violations: text cut off by
 * the frame edge, outside its textBox, or in a keep-out. Recorded under the browser checks'
 * source (`hyperframes`, the table's other source) with rule `text_bounds`. A check that cannot
 * run (no script, no browser) records nothing.
 */
export function runBoundsCheck(projectDir: string): LintViolation[] {
  const script = path.join(projectDir, 'assets', 'kit', 'bounds.mjs');
  if (!fs.existsSync(script)) return [];
  const res = spawnSync(process.execPath, [script, 'all'], { cwd: projectDir, env: { ...process.env, ...HYPERFRAMES_ENV }, encoding: 'utf8', timeout: RUN_HANG_BACKSTOP_MS });
  try {
    const parsed = JSON.parse(res.stdout) as { errors?: string[] };
    return (parsed.errors ?? []).map((e) => ({
      source: 'hyperframes',
      rule: 'text_bounds',
      frame: Number(/^(\d+)-/.exec(e)?.[1]) || null,
      severity: 'error',
      detail: `bounds.mjs: ${e}`,
    }));
  } catch {
    return [];
  }
}

/** The scene modules (assets/frames/NN-*.js) by frame number: where 3.0 frames keep their on-screen text. */
function frameModulesByNumber(projectDir: string): Map<number, string> {
  const dir = path.join(projectDir, 'assets', 'frames');
  const map = new Map<number, string>();
  if (!fs.existsSync(dir)) return map;
  for (const file of fs.readdirSync(dir).sort()) {
    const n = /^(\d+)/.exec(file)?.[1];
    // frame 1 has two: the worker's hook (01-hook.js) and the bank's opener over it (EX3-102)
    if (n && file.endsWith('.js')) map.set(Number(n), `${map.get(Number(n)) ?? ''}${fs.readFileSync(path.join(dir, file), 'utf8')}`);
  }
  return map;
}

function readJson(file: string): unknown {
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

async function recordSessionCost(db: ExplainersDb, job: JobRow, mode: Mode, phase: string, session: SessionResult): Promise<void> {
  const models = Object.entries(session.modelUsage);
  if (models.length === 0) {
    // Aborted before a result: the streamed estimate is what we know.
    if (session.totalCostUsd > 0) {
      await recordCost(db, { jobId: job.id, mode, vendor: 'anthropic', component: `${phase}:estimate`, usd: session.totalCostUsd });
    }
    return;
  }
  for (const [model, usage] of models) {
    await recordCost(db, {
      jobId: job.id,
      mode,
      vendor: 'anthropic',
      component: `${phase}:${model}`,
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
      cacheReadTokens: usage.cacheReadInputTokens ?? 0,
      cacheWriteTokens: usage.cacheCreationInputTokens ?? 0,
      usd: Number(usage.costUSD ?? 0),
    });
  }
}

/**
 * What the picture check (EX3-84; required since Explainers 4.1) leaves on the reel, as warnings
 * (Explainers 4.2: it fails open, and it is the viewer's read only). A job prepared as 4.1 or later with
 * no readable .hyperframes/picture-check.json gets `picture:missing` (nobody looked at the shot
 * sequences before render; the reel still renders). Each frame where the stranger could not follow gets
 * one row per kind of problem, `picture:<kind>`: `line` (the picture does not show what the line says),
 * `jump_cut` (a cut the stranger felt as a jump), `floating` (held by nothing, resting on nothing: code
 * cannot see it in general), `who` (it cannot tell what the line is about) and `mechanism` (it could
 * not follow how the real thing works). The reel's answer adds `one_film` (it did
 * not feel like one film) and `changed_look` (a thing looked like a different thing later; minimum 6).
 * `frame` is the storyboard number when the id starts with it. A file from before 4.2 (named_character,
 * tech_moves) is read the same way; its faceless and cut-off lists are code's now and ignored.
 */
export function pictureCheckViolations(check: unknown, { required }: { required: boolean }): LintViolation[] {
  const entries = Array.isArray(check) ? check : Array.isArray((check as { frames?: unknown })?.frames) ? (check as { frames: unknown[] }).frames : null;
  if (!entries) {
    return required
      ? [{ source: 'storyboard', rule: 'picture:missing', frame: null, severity: 'warning', detail: `No readable ${PICTURE_CHECK_FILE}: the picture check did not run, so nobody looked at the shot sequences before render.` }]
      : [];
  }
  const out: LintViolation[] = [];
  const frameOf = (id: string) => {
    const n = Number(/^0*(\d+)/.exec(id)?.[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    const id = String(e.frame ?? e.tile ?? '?');
    const add = (kind: string, said: string) => out.push({ source: 'storyboard', rule: `picture:${kind}`, frame: frameOf(id), severity: 'warning', detail: `${id}: ${said}` });
    if (e.matches_line === 'no') add('line', `the picture does not show what the line says${e.why ? ` (${String(e.why)})` : ''}`);
    // visual audit 2026-12-01: a "partly" is a failure too, and what is left of it is flagged
    if (e.matches_line === 'partly') add('line', `the picture only partly shows what the line says${e.why ? ` (${String(e.why)})` : ''}`);
    const jumps = Array.isArray(e.jump_cuts) ? e.jump_cuts : [];
    for (const j of jumps) {
      const jj = j as { between?: unknown; why?: unknown };
      add('jump_cut', `a cut felt like a jump${Array.isArray(jj.between) ? ` between ${jj.between.join(' and ')}` : ''}${jj.why ? ` (${String(jj.why)})` : ''}`);
    }
    const floating = Array.isArray(e.floating) ? e.floating.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean) : [];
    if (floating.length) add('floating', `floating (held by nothing, resting on nothing): ${floating.join('; ')}`);
    const listOf = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean) : []);
    if (listOf(e.disconnected).length) add('disconnected', `not connected or not joined: ${listOf(e.disconnected).join('; ')}`);
    if (listOf(e.vanished).length) add('vanished', `appears or vanishes between shots of the same place: ${listOf(e.vanished).join('; ')}`);
    if (listOf(e.overlaps).length) add('overlap', `overlaps or cut off: ${listOf(e.overlaps).join('; ')}`);
    if (listOf(e.unclear).length) add('unclear', `shapes a viewer cannot name: ${listOf(e.unclear).join('; ')}`);
    const subject = typeof e.subject === 'string' ? e.subject : typeof e.named_character === 'string' ? e.named_character : '';
    if (/^cannot tell/i.test(subject.trim())) add('who', 'a stranger cannot tell what the line is about');
    if (e.mechanism === 'unclear' || e.tech_moves === 'only_labels') {
      add('mechanism', `a stranger could not follow how it works${typeof e.mechanism_seen === 'string' && e.mechanism_seen.trim() ? ` (they saw: ${e.mechanism_seen.trim()})` : ''}`);
    }
  }
  const reel = (check as { reel?: unknown } | null)?.reel;
  if (reel && typeof reel === 'object') {
    const r = reel as { one_film?: unknown; why?: unknown; changed_look?: unknown };
    if (r.one_film === 'no' || r.one_film === 'partly') {
      out.push({ source: 'storyboard', rule: 'picture:one_film', frame: null, severity: 'warning', detail: `The reel ${r.one_film === 'no' ? 'does not feel' : 'only partly feels'} like one film${r.why ? ` (${String(r.why)})` : ''}.` });
    }
    for (const c of Array.isArray(r.changed_look) ? r.changed_look : []) {
      const x = (c ?? {}) as { thing?: unknown; frames?: unknown };
      const frames = Array.isArray(x.frames) ? x.frames.map(String) : [];
      out.push({ source: 'storyboard', rule: 'picture:changed_look', frame: frames.length ? frameOf(frames.at(-1)!) : null, severity: 'warning', detail: `${String(x.thing ?? 'something')} looks like a different thing${frames.length ? ` in ${frames.join(' and ')}` : ''}.` });
    }
  }
  return out;
}

/** snap.mjs sequences' manifest (one entry per voiced frame), or null when the stills could not be made. */
export type SequenceManifest = { frames: { id: string; number: number; look?: string; voiceover?: string; stills: { t: number; file: string }[] }[] };

export function runSnapSequences(projectDir: string): SequenceManifest | null {
  const script = path.join(projectDir, 'assets', 'kit', 'snap.mjs');
  if (!fs.existsSync(script)) return null;
  spawnSync(process.execPath, [script, 'sequences'], { cwd: projectDir, env: { ...process.env, ...HYPERFRAMES_ENV }, encoding: 'utf8', timeout: RUN_HANG_BACKSTOP_MS });
  const m = readJson(path.join(projectDir, '.hyperframes', 'sequences', 'manifest.json')) as SequenceManifest | null;
  return m && Array.isArray(m.frames) && m.frames.length ? m : null;
}

/** The checker's dispatch: per frame, only its stills in order and the line heard over them. */
export function pictureCheckPrompt(manifest: SequenceManifest): string {
  return [
    'Look at these stills as a first-time viewer and answer as your instructions say. Per frame, in play order:',
    ...manifest.frames.map((f) => `- ${f.id}: stills ${f.stills.map((s) => `${s.file} (${s.t.toFixed(2)}s)`).join(', ')}; the line heard: "${f.voiceover ?? ''}"`),
  ].join('\n');
}

/** A frame entry the one fix round should take: what a viewer could not follow in it. */
export function pictureFailures(entry: Record<string, unknown>, look?: string): string[] {
  const out: string[] = [];
  if (entry.matches_line === 'no') out.push(`the picture does not show what the line says${entry.why ? ` (${String(entry.why)})` : ''}`);
  // visual audit 2026-12-01: "partly" and "unclear" count as failures (they were dropped, and 53 seen errors shipped)
  if (entry.matches_line === 'partly') out.push(`the picture only partly shows what the line says${entry.why ? ` (${String(entry.why)})` : ''}`);
  // Jump cuts are code's (try.mjs jump_cut, which knows the planned cuts, carries and look changes):
  // the viewer's felt jumps stay warnings and never send a frame to the fix (job b5488742: every
  // frame was flagged on its intended cuts).
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean) : []);
  if (list(entry.floating).length) out.push(`floating: ${list(entry.floating).join('; ')}`);
  if (list(entry.disconnected).length) out.push(`not connected or not joined: ${list(entry.disconnected).join('; ')}`);
  if (list(entry.vanished).length) out.push(`appears or vanishes between shots of the same place: ${list(entry.vanished).join('; ')}`);
  if (list(entry.overlaps).length) out.push(`overlaps or cut off: ${list(entry.overlaps).join('; ')}`);
  if (list(entry.unclear).length) out.push(`unclear shapes a viewer cannot name: ${list(entry.unclear).join('; ')}`);
  if (typeof entry.subject === 'string' && /^cannot tell/i.test(entry.subject)) out.push('a viewer cannot tell what the line is about');
  if (entry.mechanism === 'unclear' && look !== 'world') out.push(`a viewer could not follow the mechanism${entry.mechanism_seen ? ` (saw: ${String(entry.mechanism_seen)})` : ''}`);
  return out;
}

/**
 * The one fix for one frame the picture check failed (cost fix 2026-10-28): its builder, directly, as
 * the session's main agent, with only that frame's problems; no director, no orchestrator.
 */
export function pictureFixPrompt(f: { id: string; problems: string[] }): string {
  return [
    `Read .hyperframes/frame-packets/_role.md and your packet .hyperframes/frame-packets/${f.id}.md. Your frame ${f.id} is already built (assets/frames/${f.id}.js). The picture check (run by the worker) found what a first-time viewer could not follow in it:`,
    ...f.problems.map((p) => `- ${f.id}: ${p}`),
    'Fix only that, in your own files, then look and self-check as your instructions say. Do not run the picture check and do not render: the worker does both.',
  ].join('\n');
}

/** The builder agent for a picture fix: by the frame's look (scene for world/blend or none). */
/** The model a code-dispatched builder runs on: the scene builder and the mechanism builders by their settings; every other builder on the job's frame_worker_model. */
export function builderModel(settings: Partial<Pick<ExplainersSettings, 'scene_builder_model' | 'tech_frame_worker_model'>>, frameWorkerModel: string, agent: string): string {
  if (agent === SCENE_BUILDER_AGENT) return settings.scene_builder_model ?? frameWorkerModel;
  if (agent === TECH_FRAME_WORKER_AGENT) return settings.tech_frame_worker_model ?? frameWorkerModel;
  return frameWorkerModel;
}

export function pictureFixAgent(look?: string): MainAgent {
  return frameWorkerForLook((look === 'mechanism' ? 'mechanism' : 'world') as FrameLook);
}

/** NEW_PROPS names a reel drew (world and frames), for the asset bank rows. */
function newPropNames(projectDir: string): { name: string; file: string }[] {
  const files = [path.join('assets', 'world', 'new-props.js'), ...(fs.existsSync(path.join(projectDir, 'assets', 'frames')) ? fs.readdirSync(path.join(projectDir, 'assets', 'frames')).filter((f) => f.endsWith('.props.js')).map((f) => path.join('assets', 'frames', f)) : [])];
  return files.flatMap((file) => {
    const text = read(path.join(projectDir, file)) ?? '';
    return [...text.matchAll(/\bname:\s*['"`]([^'"`]+)['"`]/g)].map((m) => ({ name: m[1], file }));
  });
}

/** An asset row passes when an object the checker named carries most of the drawing's words. */
export function assetRows(props: { name: string; file: string }[], objects: string[]): { name: string; file: string; meant: string; seen: string; pass: boolean }[] {
  const words = (v: string) => v.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  return props.map((p) => {
    const want = words(p.name);
    let best = '';
    let score = 0;
    for (const o of objects) {
      const have = new Set(words(o));
      const hit = want.filter((w) => have.has(w)).length / Math.max(1, want.length);
      if (hit > score) [best, score] = [o, hit];
    }
    return { name: p.name, file: p.file, meant: p.name, seen: best, pass: score >= 0.6 };
  });
}

/**
 * The picture check, run by code after session B and before the render: snap.mjs sequences, the
 * `picture-checker` agent (picture_check_model) on every frame, one fix round for the frames a viewer
 * could not follow (their builders, once), the checker again on those frames, and
 * .hyperframes/picture-check.json written. Every failure here fails open: collect turns what is left,
 * or a missing file, into warnings.
 */
async function runPictureCheck(ctx: {
  deps: RenderDeps;
  job: JobRow;
  projectDir: string;
  settings: ExplainersSettings;
  session: (prompt: string, model?: string, agent?: MainAgent) => Promise<SessionResult>;
  meter: SpendMeter;
  log: (event: string, fields?: Record<string, unknown>) => void;
  recordCheck: (r: SessionResult) => Promise<void>;
  recordFix: (r: SessionResult) => Promise<void>;
  recordVision: (r: { model: string; usage: unknown; usd: number }) => Promise<void>;
}): Promise<void> {
  const { deps, job, projectDir, settings, session, log } = ctx;
  const snap = deps.snapSequences ?? runSnapSequences;
  const parse = (text: string) => {
    const reply = jsonInText(text, 'picture checker') as { frames?: Record<string, unknown>[]; reel?: unknown };
    if (!Array.isArray(reply?.frames)) throw new Error('the picture checker replied with no frames');
    return reply as { frames: Record<string, unknown>[]; reel?: unknown };
  };
  const viaAgent = async (manifest: SequenceManifest) => {
    const r = await session(pictureCheckPrompt(manifest), settings.picture_check_model, 'picture-checker');
    await ctx.recordCheck(r);
    if (r.capped) throw new Error('the spend cap was reached in the picture check');
    return parse(r.lastText);
  };
  let breakage: LintViolation[] | null = null;
  const breakageNow = () => (breakage ??= (deps.tryCheck ?? runTryCheck)(projectDir));
  const check = async (manifest: SequenceManifest) => {
    if (deps.pictureVision) {
      try {
        // Risk from what code already knows: the breakage try.mjs still reports, per frame.
        const breakage = breakageNow();
        const jpegs = await renderGrids(projectDir, gridLayout(gridFrames(manifest.frames, breakage)));
        const reply = await deps.pictureVision(pictureGridParams(settings.picture_check_model, manifest.frames, jpegs));
        ctx.meter.charge(reply.usd);
        await ctx.recordVision(reply);
        return parse(reply.text);
      } catch (error) {
        log('picture_grid_failed', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return viaAgent(manifest);
  };
  const manifest = snap(projectDir);
  if (!manifest) {
    log('picture_check_no_stills', { jobId: job.id });
    return;
  }
  const first = await check(manifest);
  const looks = new Map(manifest.frames.map((f) => [f.id, f.look]));
  // Code-owned frames (the opener, the hand-off, the close) are never sent to a builder: their notes ship as warnings.
  const codeOwned = new Set(manifest.frames.filter((f) => CODE_OWNED_FRAMES.includes(f.number)).map((f) => f.id));
  const flagged = first.frames.map((e) => ({ id: String(e.frame ?? ''), problems: pictureFailures(e, looks.get(String(e.frame ?? ''))) })).filter((f) => f.id && looks.has(f.id) && !codeOwned.has(f.id) && f.problems.length);
  // A frame that passes every code check and is low risk skips the fix round (its notes still ship).
  const byId = new Map(manifest.frames.map((f) => [f.id, f]));
  const gated = flagged.filter((f) => pictureFixNeeded(byId.get(f.id)!, breakageNow()));
  // Plus the picture check's own trigger: up to 2 skipped frames with something vanishing or 2+ kinds of problem.
  const extras = pictureFixExtras(flagged.filter((f) => !gated.includes(f)));
  const failing = flagged.filter((f) => gated.includes(f) || extras.includes(f));
  if (extras.length) log('picture_fix_extra', { jobId: job.id, frames: extras.map((f) => f.id) });
  if (failing.length < flagged.length) log('picture_fix_skipped', { jobId: job.id, frames: flagged.filter((f) => !failing.includes(f)).map((f) => f.id) });
  const result = first;
  const write = () => {
    const objects = result.frames.flatMap((e) => (Array.isArray(e.objects) ? e.objects.map(String) : []));
    fs.mkdirSync(path.join(projectDir, '.hyperframes'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, PICTURE_CHECK_FILE), `${JSON.stringify({ ...result, assets: assetRows(newPropNames(projectDir), objects) }, null, 1)}\n`);
  };
  write();
  // No fix round (2026-12-02): a vision checker's finding sent a builder to change a frame with nothing to
  // verify the change against, and the change shipped unchecked (the audit: 0 of 111 errors fixed). Its
  // notes ship as warnings; builders fix only what a build check can verify (build.ts fixKept).
  if (failing.length) log('picture_fix_off', { jobId: job.id, frames: failing.map((f) => f.id) });
}

// ── The wear check (VISUAL_SYSTEM_6.md § 4, § 6; D89) ──────────────────────────────────────────────

/** A critter the wear check looks at: its entity id, body and role (lint-storyboard.mjs critterLooks). */
export type WearCritter = { id: string; body: string; role: string };
/** The wear check's contact sheet: each critter alone on paper, numbered from 1; null when it cannot be drawn. */
export type WearSheet = (projectDir: string, critters: WearCritter[]) => Promise<Buffer | null>;

const WEAR_CELL = { w: 480, h: 440, scale: 1.6, perRow: 3 };

/**
 * The real contact sheet: the job's kit (assets/kit/cast.js critter) draws each critter in its role,
 * neutral, on paper (a node child, as the kit's other checks run), and sharp turns the sheet into a
 * JPEG. Null when the kit cannot draw them (the check is then skipped).
 */
export async function renderWearSheet(projectDir: string, critters: WearCritter[]): Promise<Buffer | null> {
  const cast = path.join(projectDir, 'assets', 'kit', 'cast.js');
  if (!fs.existsSync(cast) || !critters.length) return null;
  const script = "import { pathToFileURL } from 'node:url'; const K = await import(pathToFileURL(process.argv[1]).href); const list = JSON.parse(process.argv[2]); process.stdout.write(JSON.stringify(list.map((c) => String(K.critter(0, 0, { body: c.body, mood: 'neutral', role: c.role })))));";
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script, cast, JSON.stringify(critters)], { cwd: projectDir, encoding: 'utf8', timeout: 60_000 });
  let svgs: string[];
  try {
    svgs = JSON.parse(res.stdout) as string[];
  } catch {
    return null;
  }
  const perRow = Math.min(WEAR_CELL.perRow, critters.length);
  const rows = Math.ceil(critters.length / perRow);
  const cells = svgs.map((svg, i) => {
    const x = (i % perRow) * WEAR_CELL.w;
    const y = Math.floor(i / perRow) * WEAR_CELL.h;
    return `<text x="${x + 18}" y="${y + 44}" font-size="34" font-family="sans-serif" font-weight="700" fill="#171717">${i + 1}</text><g transform="translate(${x + WEAR_CELL.w / 2} ${y + WEAR_CELL.h - 40}) scale(${WEAR_CELL.scale})">${svg}</g>`;
  });
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${perRow * WEAR_CELL.w}" height="${rows * WEAR_CELL.h}"><rect width="100%" height="100%" fill="#F3F0EA"/>${cells.join('')}</svg>`;
  const sharp = (await import('sharp')).default;
  return sharp(Buffer.from(sheet)).jpeg({ quality: 85 }).toBuffer();
}

/** The wear check's instructions: the cached prefix (stable for every reel; the roles come after). */
export const WEAR_CHECK_INSTRUCTIONS = [
  'You check how cartoon characters read in a short explainer video. The image is a contact sheet: each character stands alone on paper under its number. A character is a simple rounded body with two eyes and two mitten hands; by design it has no mouth, no eyebrows and no clothes, so its role shows only in what it wears on its head and holds in its hands (and at most a bow tie).',
  'For each character, answer two yes/no questions, each as the probability from 0 to 1 that the answer is yes. {role} is the role listed for that character.',
  `reads_as_role: ${WEAR_QUESTIONS.reads_as_role.question} ${WEAR_QUESTIONS.reads_as_role.judge}`,
  `confusing_piece: ${WEAR_QUESTIONS.confusing_piece.question} ${WEAR_QUESTIONS.confusing_piece.judge}`,
  'Reply with JSON only: {"critters": [{"n": <its number>, "reads_as_role": <0 to 1>, "confusing_piece": <0 to 1>, "why": "<one short line: what a viewer would call it, and any confusing piece>"}]}, one entry per character.',
].join('\n\n');

/** The wear check's one vision call: the instructions are the cached prefix; the sheet and the roles follow. */
export function wearCheckParams(model: string, critters: WearCritter[], jpeg: Buffer): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: 800,
    system: cachedSystemText(WEAR_CHECK_INSTRUCTIONS, '5m'), // one call per reel: the 5m TTL
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
          { type: 'text', text: ['The roles, by number:', ...critters.map((c, i) => `${i + 1}: ${c.role}`)].join('\n') },
        ],
      },
    ],
  };
}

/**
 * A storyboard whose critter `id` is drawn bare: in its entity line, the role named in its look (the
 * parts after "stands for") becomes `bare`; a look that names no role gets `bare` added before its
 * beats. Every other line is kept.
 */
export function bareCritter(storyboard: string, id: string, role: string): string {
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s_-]+');
  const lineRe = new RegExp(`^(\\s+-\\s+\`?${esc(id)}\`?\\s+[—–]\\s+.*)$`, 'im');
  return storyboard.replace(lineRe, (line) => {
    const k = line.search(/stands for/i);
    if (k < 0) return line;
    const head = line.slice(0, k);
    const tail = line.slice(k);
    const roleRe = new RegExp(`(^|[^\\p{L}\\p{N}])${esc(role)}(?![\\p{L}\\p{N}])`, 'giu');
    const parts = tail.split(/(\s+[—–]\s+)/);
    // the "stands for" part keeps its words (it names the real thing); the look after it goes bare
    let changed = false;
    for (let i = 2; i < parts.length; i += 2) {
      if (/^beats?\b/i.test(parts[i].trim())) continue;
      if (roleRe.test(parts[i])) {
        parts[i] = parts[i].replace(roleRe, '$1bare');
        changed = true;
      }
      roleRe.lastIndex = 0;
    }
    if (changed) return head + parts.join('');
    const beats = tail.search(/\s+[—–]\s+beats?\b/i);
    const note = ' — bare (its role did not read in the wear check)';
    return beats < 0 ? line + note : head + tail.slice(0, beats) + note + tail.slice(beats);
  });
}

export type WearCheckResult = {
  storyboard: string;
  bare: { id: string; role: string; reason: string }[];
  ran: boolean;
  vision?: { model: string; usage: unknown; usd: number };
};

/**
 * The wear check (VISUAL_SYSTEM_6.md § 4, § 6; D89): after the plan names the cast and before anything is
 * built, the cast's critters that wear a role are drawn on one contact sheet and judged in ONE vision
 * call (WEAR_CHECK's two questions per critter, on `model`, the picture check's). A critter that reads
 * as its role under READS_AS_ROLE_MIN, or carries a confusing piece at CONFUSING_PIECE_MAX or more, or
 * that the reply leaves out, is drawn bare for the whole reel: its look line in the storyboard says
 * `bare`, and the reason comes back for the job's log. It runs only inside runRenderJob, the render a
 * human started (CLAUDE.md Rule 1); tests pass a stubbed `vision`. Throws on a failed call or an
 * unreadable reply; the caller fails open.
 */
export async function runWearCheck(ctx: {
  projectDir: string;
  storyboard: string;
  model: string;
  vision: PictureVision;
  sheet?: WearSheet;
  roles: string[];
}): Promise<WearCheckResult> {
  const cast = critterLooks(section(ctx.storyboard, 'Anchor scene'), ctx.roles) as { id: string; body: string | null; role: string | null }[];
  const critters: WearCritter[] = cast.filter((c) => c.body && c.role && c.role !== 'bare').map((c) => ({ id: c.id, body: c.body!, role: c.role! }));
  if (!critters.length) return { storyboard: ctx.storyboard, bare: [], ran: false };
  const jpeg = await (ctx.sheet ?? renderWearSheet)(ctx.projectDir, critters);
  if (!jpeg) return { storyboard: ctx.storyboard, bare: [], ran: false };
  const reply = await ctx.vision(wearCheckParams(ctx.model, critters, jpeg));
  const parsed = jsonInText(reply.text, 'wear check') as { critters?: { n?: unknown; reads_as_role?: unknown; confusing_piece?: unknown; why?: unknown }[] };
  if (!Array.isArray(parsed?.critters)) throw new Error('the wear check replied with no critters');
  const byN = new Map(parsed.critters.map((r) => [Number(r.n), r]));
  let storyboard = ctx.storyboard;
  const bare: WearCheckResult['bare'] = [];
  critters.forEach((c, i) => {
    const r = byN.get(i + 1);
    const answers = { reads_as_role: Number(r?.reads_as_role), confusing_piece: Number(r?.confusing_piece) };
    const read = Number.isFinite(answers.reads_as_role) && Number.isFinite(answers.confusing_piece);
    if (read && wearPasses(answers)) return;
    const why = typeof r?.why === 'string' && r.why.trim() ? ` (${r.why.trim()})` : '';
    const reason = !read
      ? 'the wear check gave no reading for it'
      : [
          answers.reads_as_role < READS_AS_ROLE_MIN ? `it reads as a ${c.role} at ${answers.reads_as_role.toFixed(2)} (needs ${READS_AS_ROLE_MIN})` : '',
          answers.confusing_piece >= CONFUSING_PIECE_MAX ? `a confusing piece at ${answers.confusing_piece.toFixed(2)} (under ${CONFUSING_PIECE_MAX})` : '',
        ].filter(Boolean).join('; ') + why;
    bare.push({ id: c.id, role: c.role, reason });
    storyboard = bareCritter(storyboard, c.id, c.role);
  });
  return { storyboard, bare, ran: true, vision: { model: reply.model, usage: reply.usage, usd: reply.usd } };
}

/**
 * The kit's breakage checks (try.mjs, Explainers 4.2: fail open) run once more after session B, on the
 * built frames: whatever the builders' one fix round left becomes a `breakage:<check>` warning, and the
 * reel still renders. try.mjs prints `problems: [{ frame, check, rule, message }]` beside its `errors`;
 * an error it printed without one is `breakage:try`. A try that cannot run records nothing.
 */
export function runTryCheck(projectDir: string): LintViolation[] {
  const script = path.join(projectDir, 'assets', 'kit', 'try.mjs');
  if (!fs.existsSync(script)) return [];
  const res = spawnSync(process.execPath, [script, 'all'], { cwd: projectDir, env: { ...process.env, ...HYPERFRAMES_ENV }, encoding: 'utf8', timeout: RUN_HANG_BACKSTOP_MS });
  try {
    return tryViolations(JSON.parse(res.stdout));
  } catch {
    return [];
  }
}

/** try.mjs's JSON as warnings (see runTryCheck). */
export function tryViolations(parsed: unknown): LintViolation[] {
  const p = (parsed ?? {}) as { errors?: unknown; problems?: unknown };
  const frameOf = (v: unknown) => Number(/^0*(\d+)/.exec(String(v ?? ''))?.[1]) || null;
  if (Array.isArray(p.problems) && p.problems.length) {
    return p.problems.map((raw) => {
      const x = (raw ?? {}) as { frame?: unknown; check?: unknown; rule?: unknown; message?: unknown };
      const check = String(x.check ?? '').replace(/[^\w-]+/g, '_') || 'try';
      const rule = typeof x.rule === 'string' && /^breakage:\S/.test(x.rule) ? x.rule : `breakage:${check}`;
      return { source: 'hyperframes' as const, rule, frame: frameOf(x.frame), severity: 'warning' as const, detail: `${x.frame ? `${String(x.frame)}: ` : ''}${String(x.message ?? '')}` };
    });
  }
  return (Array.isArray(p.errors) ? p.errors : []).map((e) => ({ source: 'hyperframes' as const, rule: 'breakage:try', frame: frameOf(e), severity: 'warning' as const, detail: String(e) }));
}

/** The most minor understanding notes kept as their own warnings; the rest are counted in one more. */
export const MINOR_WARNINGS_MAX = 12;

/** The understanding test's leftovers as reel warnings (Explainers 4.2). */
export function understandingWarnings(findings: UnderstandingFindings, extra: LintViolation[] = []): LintViolation[] {
  const rows: LintViolation[] = findings.serious.map((f) => ({
    source: 'storyboard',
    rule: `understanding:${f.type}`,
    frame: f.beat,
    severity: 'warning',
    detail: `${SERIOUS_LABELS[f.type] ?? f.type}. The ${f.reader} viewer: "${f.reader_quote}". The reel: "${f.script_quote}".${f.why ? ` ${f.why}` : ''} (cause: ${f.cause.replace('_', ' ')})`,
  }));
  for (const m of findings.minor.slice(0, MINOR_WARNINGS_MAX)) rows.push({ source: 'storyboard', rule: 'understanding:minor', frame: m.beat, severity: 'warning', detail: m.text });
  if (findings.minor.length > MINOR_WARNINGS_MAX) {
    rows.push({ source: 'storyboard', rule: 'understanding:minor', frame: null, severity: 'warning', detail: `${findings.minor.length - MINOR_WARNINGS_MAX} more minor notes are in the understanding report.` });
  }
  return [...extra, ...rows];
}

type UnderstandingRound = {
  ran: boolean;
  findings: UnderstandingFindings;
  readers: Partial<Record<ReaderPersona, ReaderAnswers>>;
  /** The curious reader's file (the real term), for the diagnosis. */
  reelTest: string;
  standIn: string;
  leakedScenes: number[];
  hasKey: boolean;
  problems: string[];
};

/**
 * The understanding test (Explainers 4.2, UNDERSTANDING.md, fail open), right after the plan. Code builds
 * what a viewer meets, two readers read it in parallel, Jev judges each against the director's answer
 * key, and code sorts serious from minor. Something serious: one diagnosis, the director's one fix
 * session, one re-test of the whole reel, and the version with fewer serious findings goes ahead (a tie
 * keeps the fix). Whatever remains is attached to the reel as warnings. Nothing here stops the reel but
 * the spend cap. Returns the plan that goes ahead.
 */
/**
 * The analogy check failed (`analogy:no_pass`): the director gets one fix pass on the analogy's
 * mapping (PHASE: fix, a findings file whose findings have cause `mapping`, one per check missed),
 * before the understanding test. Fail open: a pass that throws, errors or leaves no plan keeps the
 * plan as it was. Returns the plan that goes ahead.
 */
export async function analogyFixPass(ctx: {
  projectDir: string;
  analogy: string;
  misses: readonly string[];
  storyboard: string;
  script: string;
  model: string;
  session: (prompt: string, model: string) => Promise<SessionResult>;
  onSession?: (s: SessionResult) => Promise<void>;
  log?: (event: string, data: Record<string, unknown>) => void;
}): Promise<{ storyboard: string; script: string; ran: boolean }> {
  const file = (rel: string) => path.join(ctx.projectDir, rel);
  const keep = { storyboard: ctx.storyboard, script: ctx.script, ran: false };
  const misses = ctx.misses.length ? ctx.misses : ['the analogy did not pass the analogy checks'];
  const findings = {
    serious: misses.map((m) => ({ type: 'analogy_check', reader: 'analogy_check', reader_quote: m, script_quote: '', beat: null, cause: 'mapping', why: `The analogy "${ctx.analogy}" missed this check: ${m}` })),
    minor: [] as string[],
  };
  const restore = () => {
    fs.writeFileSync(file('STORYBOARD.md'), ctx.storyboard);
    fs.writeFileSync(file('SCRIPT.md'), ctx.script);
  };
  try {
    fs.mkdirSync(path.dirname(file(FINDINGS_FILE)), { recursive: true });
    fs.writeFileSync(file(FINDINGS_FILE), `${JSON.stringify(findings, null, 2)}\n`);
    const fix = await ctx.session(ANALOGY_FIX_PROMPT, ctx.model);
    await ctx.onSession?.(fix);
    if (fix.capped) throw new RenderFailure('Spend cap reached in the analogy fix session.', true);
    const board = fs.existsSync(file('STORYBOARD.md')) ? fs.readFileSync(file('STORYBOARD.md'), 'utf8') : '';
    const words = fs.existsSync(file('SCRIPT.md')) ? fs.readFileSync(file('SCRIPT.md'), 'utf8') : '';
    if (fix.isError || !board.trim() || !words.trim()) {
      ctx.log?.('analogy_fix_kept_plan', { error: fix.isError, subtype: fix.subtype });
      restore();
      return keep;
    }
    ctx.log?.('analogy_fix_done', { changed: board !== ctx.storyboard || words !== ctx.script });
    return { storyboard: board, script: words, ran: true };
  } catch (error) {
    if (error instanceof RenderFailure) throw error;
    ctx.log?.('analogy_fix_failed', { error: error instanceof Error ? error.message : String(error) });
    restore();
    return keep;
  } finally {
    // the understanding test writes its own findings; none of these linger for it
    fs.rmSync(file(FINDINGS_FILE), { force: true });
  }
}

async function understandingTest(ctx: {
  deps: RenderDeps;
  job: JobRow;
  topic: TopicRow;
  settings: ExplainersSettings;
  projectDir: string;
  storyboard: string;
  script: string;
  meter: SpendMeter;
  session: (prompt: string, model: string, agent?: 'reader' | 'diagnoser') => Promise<SessionResult>;
  keepText: (kind: ArtifactKind, content: string | null) => Promise<void>;
  stage: (name: string) => Promise<void>;
  log: (event: string, fields?: Record<string, unknown>) => void;
}): Promise<{ storyboard: string; script: string }> {
  const { deps, job, topic, settings, projectDir, meter, keepText, stage, log } = ctx;
  const model =
    deps.understanding === 'agent'
      ? agentUnderstandingModel(
          ({ prompt, agent, model: m }) => ctx.session(prompt, m, agent),
          (rel, text) => {
            fs.mkdirSync(path.dirname(path.join(projectDir, rel)), { recursive: true });
            fs.writeFileSync(path.join(projectDir, rel), text);
          },
        )
      : deps.understanding;
  const notRun = (detail: string): LintViolation => ({ source: 'storyboard', rule: 'understanding:not_run', frame: null, severity: 'warning', detail });
  if (!model) {
    log('understanding_skipped', { jobId: job.id, reason: 'no reader model' });
    await addLintViolations(deps.db, job.id, [notRun('The understanding test did not run: this worker has no reader model.')]);
    return { storyboard: ctx.storyboard, script: ctx.script };
  }
  const jev = deps.analogy ? new RecordingExplainersJevRunner(deps.analogy.jevTransport, deps.db, { mode: job.mode, jobId: job.id }) : null;
  const term = topic.term?.trim() || storyboardTerm(ctx.storyboard) || topic.title;
  const file = (rel: string) => path.join(projectDir, rel);
  const spend = async (component: string, reply: { usage: unknown; model: string; usd?: number }) => {
    // the agent path's sessions are already on the meter
    const usd = reply.usd ?? understandingUsd(reply as never);
    if (reply.usd === undefined) meter.charge(usd);
    const u = (reply.usage ?? {}) as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
    await recordCost(deps.db, {
      jobId: job.id,
      mode: job.mode,
      vendor: 'anthropic',
      component: `${component}:${reply.model}`,
      inputTokens: u.input_tokens ?? 0,
      outputTokens: u.output_tokens ?? 0,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      usd,
    });
  };

  const round = async (storyboard: string, script: string): Promise<UnderstandingRound> => {
    const key = parseAnswerKey(readJson(file(ANSWER_KEY_FILE)));
    const curious = reelTestMarkdown({ storyboard, script, term });
    const standIn = standInWord(`${curious.text}\n${term}`);
    const newcomer = reelTestMarkdown({ storyboard, script, term, standIn });
    fs.mkdirSync(path.dirname(file(REEL_TEST_FILE)), { recursive: true });
    fs.writeFileSync(file(REEL_TEST_FILE), curious.text);
    fs.writeFileSync(file(REEL_TEST_NEWCOMER_FILE), newcomer.text);
    const tests: Record<ReaderPersona, { text: string; word: string }> = { newcomer: { text: newcomer.text, word: standIn }, curious: { text: curious.text, word: term } };
    const problems: string[] = [];
    const settled = await Promise.allSettled(
      READER_PERSONAS.map(async (persona) => {
        const request = { model: settings.reader_model, persona, term: tests[persona].word, reelTest: tests[persona].text, file: persona === 'newcomer' ? REEL_TEST_NEWCOMER_FILE : REEL_TEST_FILE };
        try {
          return await model.read(request);
        } catch (error) {
          // A refusal gets one retry in the plainest wording on the director's model (live runs: the
          // reader model's safeguards flagged every wording of some topics), then fails open.
          if (!isRefusal(error)) throw error;
          log('understanding_reader_refused', { jobId: job.id, persona, retry_model: settings.director_model });
          return await model.read({ ...request, plain: true, model: settings.director_model });
        }
      }),
    );
    const readers: Partial<Record<ReaderPersona, ReaderAnswers>> = {};
    const parts: UnderstandingFindings[] = [];
    for (const [i, result] of settled.entries()) {
      const persona = READER_PERSONAS[i];
      if (result.status === 'rejected') {
        problems.push(`the ${persona} reader failed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        continue;
      }
      await spend(`understanding_reader_${persona}`, result.value);
      readers[persona] = result.value.value;
      let judged: UnderstandingFindings;
      try {
        judged = await judgeReader({ jev, topicId: topic.id, key, reader: persona, answers: result.value.value, reelTest: tests[persona].text });
      } catch (error) {
        // Jev failed: judge what code can read on its own, and say so.
        problems.push(`Jev could not judge the ${persona} reader: ${error instanceof Error ? error.message : String(error)}`);
        judged = await judgeReader({ jev: null, topicId: topic.id, key, reader: persona, answers: result.value.value, reelTest: tests[persona].text });
      }
      parts.push(persona === 'newcomer' ? unStandIn(judged, standIn, term) : judged);
    }
    if (!jev && key) problems.push('no Jev on this worker: only what code reads from the answers was judged');
    return { ran: parts.length > 0, findings: mergeFindings(parts), readers, reelTest: curious.text, standIn, leakedScenes: curious.leakedScenes, hasKey: Boolean(key), problems };
  };
  const report = (attempt: 'first' | 'after_fix', r: UnderstandingRound) =>
    keepText('lint_report', JSON.stringify({ phase: 'understanding', attempt, findings: findingsJson(r.findings), problems: r.problems, stand_in: r.standIn, readers: r.readers }, null, 2));
  const extras = (r: UnderstandingRound): LintViolation[] => [
    ...(r.leakedScenes.length
      ? [{ source: 'storyboard' as const, rule: 'understanding:scene_line', frame: r.leakedScenes.length === 1 ? r.leakedScenes[0] : null, severity: 'warning' as const, detail: `The scene line of frame ${r.leakedScenes.join(', ')} said what it means (parentheses or "="), not only what a viewer sees; the readers met it without that part.` }]
      : []),
    ...(r.hasKey ? [] : [{ source: 'storyboard' as const, rule: 'understanding:no_answer_key', frame: null, severity: 'warning' as const, detail: `The director wrote no readable ${ANSWER_KEY_FILE}, so the readers' answers were judged only on what code can read from them.` }]),
    ...r.problems.map(notRun),
  ];
  const capCheck = () => {
    if (meter.overCap) throw new RenderFailure(`Spend cap $${job.spend_cap_usd.toFixed(2)} reached in the understanding test.`, true);
  };

  await stage('understanding');
  const first = await round(ctx.storyboard, ctx.script);
  await report('first', first);
  capCheck();
  if (!first.ran || first.findings.serious.length === 0) {
    if (!first.ran) log('understanding_not_run', { jobId: job.id, problems: first.problems });
    await addLintViolations(deps.db, job.id, understandingWarnings(first.findings, extras(first)));
    return { storyboard: ctx.storyboard, script: ctx.script };
  }

  // Serious: one diagnosis (fail open: without it, each finding keeps its default cause).
  log('understanding_serious', { jobId: job.id, types: first.findings.serious.map((f) => f.type) });
  let serious: SeriousFinding[] = first.findings.serious;
  try {
    const d = await model.diagnose({ model: settings.reader_model, reelTest: first.reelTest, key: parseAnswerKey(readJson(file(ANSWER_KEY_FILE))), readers: first.readers, serious, standIn: first.standIn, term });
    await spend('understanding_diagnosis', d);
    serious = applyDiagnosis(serious, d.value);
  } catch (error) {
    log('understanding_diagnosis_failed', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
  }
  const firstFindings: UnderstandingFindings = { serious, minor: first.findings.minor };
  fs.writeFileSync(file(FINDINGS_FILE), `${JSON.stringify(findingsJson(firstFindings), null, 2)}\n`);
  capCheck();

  // The director's one fix session, with the plan as it was kept to fall back on.
  const before = { storyboard: ctx.storyboard, script: ctx.script, key: read(file(ANSWER_KEY_FILE)) };
  await stage('session_fix');
  const fix = await ctx.session(FIX_PROMPT, settings.director_model);
  await recordSessionCost(deps.db, job, job.mode, 'session_fix', fix);
  if (fix.capped) throw new RenderFailure(`Spend cap $${job.spend_cap_usd.toFixed(2)} reached in the fix session.`, true);
  const restore = () => {
    fs.writeFileSync(file('STORYBOARD.md'), before.storyboard);
    fs.writeFileSync(file('SCRIPT.md'), before.script);
    if (before.key !== null) fs.writeFileSync(file(ANSWER_KEY_FILE), before.key);
  };
  let board = read(file('STORYBOARD.md'));
  let words = read(file('SCRIPT.md'));
  if (!board?.trim() || !words?.trim()) {
    // A fix that left no plan behind is no fix: the plan as it was goes ahead.
    log('understanding_fix_lost_plan', { jobId: job.id });
    restore();
    board = before.storyboard;
    words = before.script;
  }
  if (board !== before.storyboard) await keepText('storyboard', board);
  if (words !== before.script) await keepText('script', words);
  if (fix.isError) log('understanding_fix_error', { jobId: job.id, subtype: fix.subtype, errors: fix.errors });

  // One re-test of the whole reel, both readers fresh; the better version goes ahead.
  await stage('understanding_retest');
  const second = await round(board, words);
  await report('after_fix', second);
  capCheck();
  let remaining: UnderstandingFindings;
  let extra: LintViolation[];
  if (!second.ran) {
    // No re-test to compare: the fix stays (a tie keeps the fix), carrying what the first test found.
    remaining = { serious: firstFindings.serious, minor: [...firstFindings.minor, { text: 'The re-test after the fix did not run, so these findings are from before the fix.', beat: null }] };
    extra = extras(second);
  } else if (second.findings.serious.length > firstFindings.serious.length) {
    log('understanding_reverted', { jobId: job.id, before: firstFindings.serious.length, after: second.findings.serious.length });
    restore();
    if (board !== before.storyboard) await keepText('storyboard', before.storyboard);
    if (words !== before.script) await keepText('script', before.script);
    board = before.storyboard;
    words = before.script;
    remaining = { serious: firstFindings.serious, minor: [...firstFindings.minor, { text: `The fix made it worse (${second.findings.serious.length} serious findings after it, ${firstFindings.serious.length} before), so the plan from before the fix went ahead.`, beat: null }] };
    extra = extras(first);
  } else {
    remaining = second.findings;
    extra = extras(second);
  }
  log('understanding_done', { jobId: job.id, serious: remaining.serious.length, minor: remaining.minor.length });
  await addLintViolations(deps.db, job.id, understandingWarnings(remaining, extra));
  return { storyboard: board, script: words };
}

/**
 * The resume note for a Targeted Revisions scene redo: names the one stale frame (its module was
 * removed) and carries the person's change for that frame's worker. Appended to RESUME_PROMPT.
 */
export function sceneResumeNote(frameId: string, change: string): string {
  const said = change.replace(/\s+/g, ' ').trim().replace(/"/g, "'");
  return [
    `Stale frame: ${frameId}. Its module assets/frames/${frameId}.js was removed so it is rebuilt; every other frame module is final, keep it exactly as it is.`,
    `Dispatch one frame worker, for ${frameId} only, and add this change to its packet, in the person's words: "${said}".`,
    'Keep STORYBOARD.md, SCRIPT.md, the voice, the music and assets/world/world.js as they are.',
  ].join(' ');
}

export type SceneRebuildDeps = Pick<RenderDeps, 'db' | 'query' | 'jobsRoot' | 'hyperframesLint' | 'boundsCheck' | 'renderVideo' | 'repairAssembly' | 'log'> & {
  /** The Anthropic key only: the session runs voice-locked (no HeyGen key, no HeyGen hosts). */
  secrets: { anthropicApiKey: string };
  /** The render meter: the job's per-reel cap (spend_cap_usd, carrying spend_usd). A ChargedSpendMeter also charges a revision. */
  meter: SpendMeter;
  voiceId: string;
};

export type SceneRebuild =
  | { ok: true; videoPath: string; contactSheetPath: string | null; violations: LintViolation[] }
  | { ok: false; capped: boolean; error: string };

/**
 * Targeted Revisions: rebuild ONE frame of a finished render in its kept workspace (the RenderDeps
 * `resume` path, scoped to a named frame). The caller has already removed that frame's module (and
 * kept its source), moved the old video and contact sheet aside, and holds the job's running slot.
 * One session B with RESUME_PROMPT + sceneResumeNote, then the deterministic assembly repair and the
 * worker render when needed, then the final checks the pipeline runs (built-frame storyboard lint,
 * HyperFrames lint, text bounds), returned for the caller to gate on.
 *
 * Writes nothing to Storage and no artifact or job row: the session's cost goes to the job's cost
 * ledger (explainers.cost_events, as every session's does), and the caller stores the new files under
 * new keys and points the job at them.
 */
export async function rebuildScene(
  deps: SceneRebuildDeps,
  job: JobRow,
  scene: { frameId: string; frameNumber: number; note: string },
): Promise<SceneRebuild> {
  const ws = workspacePaths(deps.jobsRoot, job.id);
  const storyboardFile = path.join(ws.projectDir, 'STORYBOARD.md');
  const scriptFile = path.join(ws.projectDir, 'SCRIPT.md');
  if (!fs.existsSync(storyboardFile) || !fs.existsSync(scriptFile)) return { ok: false, capped: false, error: 'the plan (STORYBOARD.md, SCRIPT.md) is not on disk' };
  fs.mkdirSync(ws.homeDir, { recursive: true });
  fs.mkdirSync(ws.tmpDir, { recursive: true });
  const transcriptLines: string[] = [];
  try {
    const b = await runAgentSession({
      query: deps.query,
      prompt: `${RESUME_PROMPT} ${sceneResumeNote(scene.frameId, scene.note)}`,
      projectDir: ws.projectDir,
      homeDir: ws.homeDir,
      tmpDir: ws.tmpDir,
      model: job.orchestrator_model,
      frameWorkerModel: job.frame_worker_model,
      meter: deps.meter,
      secrets: { anthropicApiKey: deps.secrets.anthropicApiKey, heygenApiKey: '', voiceId: deps.voiceId },
      log: (entry) => transcriptLines.push(JSON.stringify(entry)),
      // One scene changes; the voice, music and sound are final and cannot be made again.
      voiceLocked: true,
    });
    await recordSessionCost(deps.db, job, job.mode, 'revision', b);
    if (b.capped) return { ok: false, capped: true, error: `the spend cap was reached in the session (${b.subtype})` };
    if (!fs.existsSync(path.join(ws.projectDir, 'assets', 'frames', `${scene.frameId}.js`))) {
      return { ok: false, capped: false, error: `the frame worker did not write a new ${scene.frameId} scene (${b.subtype}${b.errors.length ? `: ${b.errors.join('; ')}` : ''})` };
    }
    const video = path.join(ws.projectDir, 'renders', 'video.mp4');
    if (!fileReady(video)) {
      const repaired = (deps.repairAssembly ?? repairProjectAssembly)(ws.projectDir);
      if (repaired.length) deps.log?.('assembly_repaired', { jobId: job.id, steps: repaired });
      if (projectAssembled(ws.projectDir) && !fileReady(video)) {
        try {
          await (deps.renderVideo ?? renderProjectVideo)(ws.projectDir);
        } catch (error) {
          return { ok: false, capped: false, error: error instanceof Error ? error.message : String(error) };
        }
      }
    }
    if (!fileReady(video)) return { ok: false, capped: false, error: `the session ended without a new video (${b.subtype})` };

    const final = lintStoryboard({
      storyboard: read(storyboardFile) ?? '',
      script: read(scriptFile) ?? '',
      // the brief says whether frame 1 speaks (EX6-14)
      brief: read(path.join(ws.projectDir, 'BRIEF.md')),
      frameSource: frameModulesByNumber(ws.projectDir),
      audioMeta: readJson(path.join(ws.projectDir, 'audio_meta.json')),
      frameEvents: eventsFromDir(path.join(ws.projectDir, 'assets', 'frames')),
      eventsTrack: fs.existsSync(path.join(ws.projectDir, EVENTS_TRACK)),
    });
    const builtOnly = new Set(['narration_on_screen', 'opener_sfx', 'sound_events', 'sound_track']);
    const onScreen = (final.violations as LintViolation[]).filter((v) => builtOnly.has(v.rule) || /on-screen text/.test(v.detail));
    const violations = [...onScreen, ...(deps.hyperframesLint ?? runHyperframesLint)(ws.projectDir), ...(deps.boundsCheck ?? runBoundsCheck)(ws.projectDir)];
    const sheet = path.join(ws.projectDir, 'snapshots', 'contact-sheet.jpg');
    return { ok: true, videoPath: video, contactSheetPath: fileReady(sheet) ? sheet : null, violations };
  } finally {
    if (transcriptLines.length) {
      fs.writeFileSync(path.join(ws.jobDir, `transcript.revision-${Date.now()}.jsonl`), `${transcriptLines.join('\n')}\n`);
    }
  }
}

/**
 * One render: source → analogy (only when the topic has none, EX3-31) →
 * workspace → session A (plan) → checkpoint (lint, no LLM) → session B (build
 * + render) → collect outputs. Every artifact a stage produced is kept, even
 * when a later stage fails. Retry is Lucas's click.
 */
export async function runRenderJob(deps: RenderDeps, job: JobRow): Promise<RenderOutcome> {
  const { db, store } = deps;
  const log = deps.log ?? (() => undefined);
  const settings = { ...(await loadSettings(db)), ...(deps.settingsOverride ?? {}) };
  let topic = (await getTopic(db, job.topic_id)) as TopicRow;
  const prefix = `jobs/${job.id}`;
  let ws: Workspace | null = null;
  const transcriptLines: string[] = [];
  const transcript = (entry: Record<string, unknown>) => transcriptLines.push(JSON.stringify(entry));

  const keep = async (kind: ArtifactKind, file: string, name: string) => {
    if (!fs.existsSync(file)) return false;
    const { storagePath, bytes, location } = await store.put(`${prefix}/${name}`, file);
    await addArtifact(db, { jobId: job.id, kind, storagePath, bytes, storageLocation: location ?? 'local' });
    return true;
  };
  const keepText = async (kind: ArtifactKind, content: string | null) => {
    if (content) await addArtifact(db, { jobId: job.id, kind, content });
  };
  const stage = async (name: string, sessions?: { sessionAId?: string; sessionBId?: string }) => {
    log('stage', { jobId: job.id, stage: name });
    await setJobStage(db, job.id, name, sessions);
  };

  try {
    if (!settings.voice_id) throw new RenderFailure('No HeyGen voice id is set (Settings → HeyGen voice ID).');

    await stage('source');
    const sourceText = await resolveSource(topic, deps.fetchSource).catch((error: unknown) => {
      throw new RenderFailure(`Source: ${error instanceof Error ? error.message : String(error)}`);
    });
    await keepText('source', sourceText);

    // The idea phase picks every pool topic's analogy (EX3-30). A topic from before 3.9, or one
    // whose pass failed or picked nothing, gets the same pass here, for this one topic, on this click
    // (EX3-31). Explainers 4.2, fail open: when nothing passes in three writer calls, the render goes
    // on with the least-bad candidate and an `analogy:no_pass` warning (supersedes EX3-125's failed
    // render); the topic keeps its below-bar note, so a later render writes again. Only a writer that
    // returned nothing usable at all fails the run.
    // The front half (2026-12-02) may have picked a real scene instead: it renders with no analogy. A topic with
    // neither (an older pool topic, or a front half that picked nothing) gets the v20 analogy pass below.
    let scene = topicScene(topic);
    let analogy = scene ? null : topicAnalogy(topic);
    let noPass: { analogy: string; misses: string[] } | null = null;
    if (!analogy && !scene && deps.analogy?.ideaModel.structured) {
      // A live model runs the front half here too (2026-12-02): the Lesson when the topic has no v5 one, both writers,
      // the checks and the pick, priced on this job. Fail open: with nothing alive, the least-bad candidate goes on
      // with an `analogy:no_pass` warning and the topic keeps no pick, so a later render writes again.
      await stage('analogy');
      const jev = new RecordingExplainersJevRunner(deps.analogy.jevTransport, db, { mode: job.mode, jobId: job.id });
      const call = pricedCall(db, deps.analogy.ideaModel, { mode: job.mode, jobId: job.id });
      const themeBrief = await loadThemeBrief(db, settings.theme_brief_version);
      const front = await frontForTopic({ db, call, jev, themeBrief }, topic).catch((error: unknown) => {
        throw new RenderFailure(`Analogy: ${error instanceof Error ? error.message : String(error)}`);
      });
      topic = (await getTopic(db, job.topic_id)) as TopicRow;
      scene = topicScene(topic);
      analogy = scene ? null : topicAnalogy(topic);
      if (!analogy && !scene) {
        const least = leastBadCandidate(front.candidates);
        if (!least) throw new RenderFailure(NO_ANALOGY_REASON);
        if (least.kind === 'scene') scene = { name: least.name, explanation: least.explanation, turn: least.turn, kind: 'scene' };
        else {
          const { id: _id, kind: _kind, truth_fails: _tf, alive: _alive, gates: _g, drift: _d, ...rest } = least;
          analogy = rest as never;
          noPass = { analogy: least.name, misses: least.truth_fails };
        }
        log('analogy_no_pass', { jobId: job.id, analogy: least.name, misses: least.truth_fails });
        await addLintViolations(db, job.id, [
          { source: 'storyboard', rule: 'analogy:no_pass', frame: null, severity: 'warning', detail: `No candidate passed the front half's checks, so the reel uses the least-bad one, "${least.name}"${least.truth_fails.length ? `: ${least.truth_fails.join('; ')}` : ''}.` },
        ]);
      }
    }
    if (!analogy && !scene) {
      await stage('analogy');
      if (!deps.analogy) throw new RenderFailure('This topic has no picked analogy, and this worker has no analogy writer.');
      const jev = new RecordingExplainersJevRunner(deps.analogy.jevTransport, db, { mode: job.mode, jobId: job.id });
      const note = await chooseAnalogy(
        { db, jev, ideaModel: deps.analogy.ideaModel, model: settings.analogy_model, mode: job.mode, jobId: job.id },
        topic,
      ).catch((error: unknown) => {
        throw new RenderFailure(`Analogy: ${error instanceof Error ? error.message : String(error)}`);
      });
      topic = (await getTopic(db, job.topic_id)) as TopicRow;
      analogy = topicAnalogy(topic);
      if (!analogy && analogyBelowBar(note)) {
        const least = leastBadAnalogy(note);
        if (!least) throw new RenderFailure(NO_ANALOGY_REASON);
        analogy = least.analogy;
        noPass = { analogy: analogy.name, misses: least.misses };
        log('analogy_no_pass', { jobId: job.id, analogy: analogy.name, misses: least.misses });
        await addLintViolations(db, job.id, [
          { source: 'storyboard', rule: 'analogy:no_pass', frame: null, severity: 'warning', detail: `No analogy passed the checks in three writer calls, so the reel uses the least-bad one, "${analogy.name}"${least.misses.length ? `: ${least.misses.join('; ')}` : ''}.` },
        ]);
      }
      if (!analogy) throw new RenderFailure(NO_ANALOGY_REASON);
    }
    const anchorName = scene?.name ?? analogy?.name ?? '';

    // Explainers 4.3: the reel has no curiosity-gap beat. The gap writer's code stays (the idea
    // phase no longer runs it either), but nothing writes, picks or waits for a gap line here, and
    // BRIEF.md carries none.

    await stage('workspace');
    const existing = workspacePaths(deps.jobsRoot, job.id);
    const point = deps.resume ? resumePoint(existing) : 'plan';
    const resuming = point !== 'plan';
    /** Session B already finished on disk: no build session runs again (resumePoint). */
    const built = point === 'finish';
    if (resuming) {
      ws = existing;
      log('resume', { jobId: job.id, from: point });
    } else {
      ws = (deps.prepare ?? prepareWorkspace)({ jobsRoot: deps.jobsRoot, jobId: job.id, topic, sourceText, analogy, scene, openerVoice: settings.opener_voice, openerOn: settings.opener_on });
      await keepText('brief', read(path.join(ws.projectDir, 'BRIEF.md')));
    }

    // The analogy pass, when it ran, is already on the job's spend.
    const meter = new SpendMeter(job.spend_cap_usd, (await getJob(db, job.id))?.spend_usd ?? job.spend_usd);
    // Explainers 4.2 models (settings): the director (session A and its fix) on director_model, session B
    // on the job's orchestrator model; the scene builder on scene_builder_model; every frame builder on
    // the job's frame_worker_model, except mechanism builders on tech_frame_worker_model; the picture check
    // on picture_check_model.
    const warmGate = new CacheWarmGate();
    type OnMessage = Parameters<typeof runAgentSession>[0]['onMessage'];
    const session = async (prompt: string, model: string = job.orchestrator_model, agent?: MainAgent, onMessage?: OnMessage) => {
      const gate = await warmGate.enter(`${model}|${agent ?? 'main'}`);
      try {
        return await runSession(prompt, model, agent, gate.onReply, onMessage);
      } finally {
        gate.onEnd();
      }
    };
    const runSession = (prompt: string, model: string, agent: MainAgent | undefined, onReply: () => void, onMessage?: OnMessage) =>
      runAgentSession({
        onReply,
        onMessage,
        mainAgent: agent,
        readerModel: settings.reader_model,
        query: deps.query,
        prompt,
        projectDir: ws!.projectDir,
        homeDir: ws!.homeDir,
        tmpDir: ws!.tmpDir,
        model,
        frameWorkerModel: job.frame_worker_model,
        sceneBuilderModel: settings.scene_builder_model,
        techFrameWorkerModel: settings.tech_frame_worker_model,
        pictureCheckModel: settings.picture_check_model,
        meter,
        secrets: { ...deps.secrets, voiceId: settings.voice_id! },
        log: transcript,
      });

    // Instruction injection (INJECTION-PLAN.md, approved 2026-11-16): one per render; the planner's
    // catalog trim below, the builders' sections in session B (code build only).
    const codeRunner = (settings.build_runner ?? 'code') === 'code';
    const injectionJev = deps.analogy ? new RecordingExplainersJevRunner(deps.analogy.jevTransport, db, { mode: job.mode, jobId: job.id }) : null;
    const injection = new InjectionRun({
      projectDir: ws.projectDir,
      jobId: job.id,
      telemetryDir: path.join(ws.jobDir, 'telemetry'),
      ledgerFile: path.join(deps.jobsRoot, 'injection-ledger.json'),
      jev: injectionJev,
      topicId: topic.id,
      log: (event, data) => log(event, { jobId: job.id, ...(data ?? {}) }),
      // every render's first-try log lives in the DB (prod too), and the ledger learns from it
      store: { load: () => loadFirstTryLog(db), save: (render) => saveFirstTryLog(db, render) },
    });

    // Session A: plan (a resumed job already has its plan).
    let storyboard: string;
    let script: string;
    if (resuming) {
      storyboard = read(path.join(ws.projectDir, 'STORYBOARD.md')) ?? '';
      script = read(path.join(ws.projectDir, 'SCRIPT.md')) ?? '';
    } else {
      await stage('session_a');
      // The planner sees only the catalog entries Jev says this reel could use (fails open: all).
      const trim = await trimCatalog({
        projectDir: ws.projectDir,
        jev: injectionJev,
        ledger: injection.ledgerNow,
        state: { topic: topic.title ?? '', analogy: anchorName, brief: (read(path.join(ws.projectDir, 'BRIEF.md')) ?? '').slice(0, 6000) },
        topicId: topic.id,
      }).catch((err: unknown) => ({ trimmed: false, kept: 0, total: 0, reason: (err as Error).message }));
      log('catalog_trim', { jobId: job.id, ...trim });
      const watch = catalogMissWatcher();
      const a = await session(PLAN_PROMPT, settings.director_model, undefined, watch.onMessage).finally(() => restoreCatalog(ws!.projectDir));
      if (trim.trimmed) injection.addContext({ label: 'session_a', role: PLANNER_ROLE, look: PLANNER_LOOK, frame: null, injected: ['catalog:picked'], scores: {}, misses: watch.missed() ? [CATALOG_MISS] : [], firstTry: null });
      await stage('session_a_done', { sessionAId: a.sessionId ?? undefined });
      await recordSessionCost(db, job, job.mode, 'session_a', a);
      if (a.capped) throw new RenderFailure(`Spend cap $${job.spend_cap_usd.toFixed(2)} reached in session A.`, true);
      const planned = read(path.join(ws.projectDir, 'STORYBOARD.md'));
      const written = read(path.join(ws.projectDir, 'SCRIPT.md'));
      await keepText('storyboard', planned);
      await keepText('script', written);
      if (a.isError || !planned || !written) {
        throw new RenderFailure(`Session A ended without a plan (${a.subtype}${a.errors.length ? `: ${a.errors.join('; ')}` : ''}).`);
      }
      storyboard = planned;
      script = written;
      // The analogy failed its checks: one director fix pass on its mapping (fail open).
      if (noPass) {
        await stage('session_analogy_fix');
        const fixed = await analogyFixPass({
          projectDir: ws.projectDir, analogy: noPass.analogy, misses: noPass.misses, storyboard, script, model: settings.director_model, session,
          onSession: (s) => recordSessionCost(db, job, job.mode, 'session_analogy_fix', s),
          log: (event, data) => log(event, { jobId: job.id, ...data }),
        });
        if (fixed.storyboard !== storyboard) await keepText('storyboard', fixed.storyboard);
        if (fixed.script !== script) await keepText('script', fixed.script);
        storyboard = fixed.storyboard;
        script = fixed.script;
      }
    }

    // The understanding test (Explainers 4.2, fail open): two readers, Jev's checklist against the
    // director's answer key, one fix and one re-test when something is serious, warnings for what is
    // left. A resumed job's plan was tested before it stopped.
    if (!resuming) {
      const fixed = await understandingTest({ deps, job, topic, settings, projectDir: ws.projectDir, storyboard, script, meter, session, keepText, stage, log });
      storyboard = fixed.storyboard;
      script = fixed.script;
    }

    // Frame 1's opener, drawn from the bank once the plan names the hero (EX3-102, EX3-128).
    // The opener off (BRIEF.md says Off, settings opener_on, 2026-11-28): no frame 1, so no opener is drawn.
    const openerVoice = openerVoiceOf(ws.projectDir, settings.opener_voice);
    const opener = (openerVoice as string) === 'off' ? null : await assignOpener(db, job.id, ws.projectDir, { resuming, random: deps.random, hero: storyboardHero(storyboard), voice: openerVoice });
    log('opener', { jobId: job.id, opener });

    // Frame 3's hand-off (4.3): a template from the bank that fits the plan (its hero, the mapped
    // parts and world sounds frame 3 names), never one of the last few reels'. Code builds frame 3.
    const handoff = await assignHandoff(db, job.id, ws.projectDir, storyboard, { resuming, random: deps.random });
    log('handoff', { jobId: job.id, handoff });

    // The close's call to action (2026-11-28): a line from the bank, never the previous reel's, put
    // into SCRIPT.md as frame 8's line by code (the voice says it, the close writes it).
    const cta = await assignCta(db, job.id, ws.projectDir);
    script = read(path.join(ws.projectDir, 'SCRIPT.md')) ?? script;
    log('cta', { jobId: job.id, cta });

    // Checkpoint: deterministic lint, recorded, never blocking (E-07). The director already ran it in
    // session A and fixed what it could (its one fix round); an error still left is a reel warning
    // (`lint:<rule>`, Explainers 4.2: fail open).
    await stage('checkpoint');
    const checkpoint = lintStoryboard({ storyboard, script, brief: read(path.join(ws.projectDir, 'BRIEF.md')) });
    await addLintViolations(db, job.id, (checkpoint.violations as LintViolation[]).map((v) => (v.severity === 'error' ? asReelWarning(v, 'lint') : v)));
    await keepText('lint_report', JSON.stringify({ phase: 'checkpoint', ...checkpoint }, null, 2));

    // The wear check (VISUAL_SYSTEM_6.md § 4, § 6; D89): once the plan names the cast, before anything is
    // built, one vision call on the cast in their roles; a critter whose wear does not read is drawn
    // bare for the whole reel (its look line says so before session B) and the reason is on the reel.
    // Only here, in the render a human started (CLAUDE.md Rule 1). Fails open.
    const wearVision = deps.wearVision ?? deps.pictureVision;
    if (!resuming && wearVision) {
      try {
        await stage('wear_check');
        await wearReady;
        const roles = Object.keys(((wearKit() as { ROLES?: Record<string, unknown> } | null)?.ROLES) ?? {});
        const wear = await runWearCheck({ projectDir: ws.projectDir, storyboard, model: settings.picture_check_model, vision: wearVision, sheet: deps.wearSheet, roles });
        if (wear.vision) {
          meter.charge(wear.vision.usd);
          const u = (wear.vision.usage ?? {}) as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
          await recordCost(db, { jobId: job.id, mode: job.mode, vendor: 'anthropic', component: `wear_check:${wear.vision.model}`, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, usd: wear.vision.usd });
        }
        log('wear_check', { jobId: job.id, ran: wear.ran, bare: wear.bare });
        if (wear.bare.length) {
          fs.writeFileSync(path.join(ws.projectDir, 'STORYBOARD.md'), wear.storyboard);
          storyboard = wear.storyboard;
          await keepText('storyboard', storyboard);
          await addLintViolations(db, job.id, wear.bare.map((b) => ({ source: 'storyboard' as const, rule: 'wear:bare', frame: null, severity: 'warning' as const, detail: `The ${b.role} critter "${b.id}" is drawn bare for the whole reel: ${b.reason}.` })));
        }
      } catch (error) {
        log('wear_check_failed', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
      }
    }

    if (deps.stopAt === 'session_b') {
      const error = 'Stopped before session B (stopAt: the plan is ready to build from a copy).';
      await finishJob(db, job.id, { status: 'failed', error, capped: false });
      log('job_stopped', { jobId: job.id, at: 'session_b' });
      return { status: 'failed', error, capped: false };
    }

    // Session B: build. By default code runs the workflow's build steps (cost fix 1, build.ts) and
    // dispatches each builder as its own session, each recorded as session_b:<model>; build_runner
    // 'agent' brings back the orchestrator session.
    await stage('session_b');
    // Session B cost telemetry (telemetry.ts): observe and write only, never spend.
    const telemetry = new SessionBTelemetry({ dir: path.join(ws.jobDir, 'telemetry'), jobId: job.id });
    // Telemetry fails open: a broken observer never stops a build (observe, onMessage, end).
    const observeSafe = (label: string, model: string): { onMessage: (m: Parameters<ReturnType<SessionBTelemetry['observe']>['onMessage']>[0]) => void; end: (r?: SessionResult | null) => void } => {
      let seen: ReturnType<SessionBTelemetry['observe']> | null = null;
      try {
        seen = telemetry.observe(label, model);
      } catch (err) {
        log('telemetry_failed', { jobId: job.id, step: 'observe', error: (err as Error).message });
      }
      return {
        onMessage: (m) => {
          try {
            seen?.onMessage(m);
          } catch {
            /* fail open */
          }
        },
        end: (r) => {
          try {
            seen?.end(r);
          } catch (err) {
            log('telemetry_failed', { jobId: job.id, step: 'end', error: (err as Error).message });
          }
        },
      };
    };
    // Instruction injection (INJECTION-PLAN.md, approved 2026-11-16): builders get the core sections in
    // their system prompt and Jev's picks (plus the ledger's promotions and first-try lessons) in each
    // dispatch message. Code build only; fails open to the full stack.
    if (codeRunner) {
      log('injection', { jobId: job.id, active: injection.prepare() });
      await injection.loadHistory();
    }
    const looks = storyboardLooks(storyboard);
    const lookOfLabel = (label: string): string => {
      const n = frameNumberOf(label.split(':').pop() ?? '');
      return n === null ? 'world' : (looks.get(n) ?? 'world');
    };
    const buildDeps = (): BuildDeps => {
      const env = scrubbedEnv({ projectDir: ws!.projectDir, homeDir: ws!.homeDir, tmpDir: ws!.tmpDir, secrets: { ...deps.secrets, voiceId: settings.voice_id ?? '' } });
      delete env.ANTHROPIC_API_KEY;
      delete env.ANTHROPIC_CUSTOM_HEADERS;
      return {
        projectDir: ws!.projectDir,
        voiceId: settings.voice_id ?? '',
        dispatch: async (agent, prompt, label, head = '') => {
          const model = builderModel(settings, job.frame_worker_model, agent);
          const inj = codeRunner ? await injection.dispatch(agent, prompt, label ?? agent, lookOfLabel(label ?? agent)) : null;
          const seen = observeSafe(label ?? agent, model);
          // the head (its commands, then the card) first, then the picked sections, then the task
          const r = await session(`${head}${inj?.prompt ?? prompt}`, model, agent, (m) => {
            seen.onMessage(m);
            inj?.onMessage(m);
          });
          seen.end(r);
          inj?.end();
          await recordSessionCost(db, job, job.mode, 'session_b', r);
          return r;
        },
        overCap: () => meter.overCap,
        // the hook director (Explainers 5.0): one cached call on the scene builder's model, a second
        // only when code finds a hard-rule problem; priced into the meter and the ledger
        planHook: deps.hookDirector && (async (facts) => {
          if (meter.overCap) return null;
          const model = settings.scene_builder_model;
          const { score, messages } = await deps.hookDirector!(facts, model);
          for (const m of messages) {
            const usd = Number(priceAnthropicMessages([m] as never, { modelId: model }).costUsd) || 0;
            meter.charge(usd);
            const u = m.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
            await recordCost(db, { jobId: job.id, mode: job.mode, vendor: 'anthropic', component: `hook_director:${model}`, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, usd });
          }
          return score;
        }),
        log: (event, data) => log(event, { jobId: job.id, ...(data ?? {}) }),
        exec: deps.buildExec ?? defaultExec(ws!.projectDir, env),
        ...(resuming ? { resume: { note: deps.resumeNote } } : {}),
      };
    };
    const asSession = (o: BuildOutcome): SessionResult => ({ sessionId: null, subtype: 'success', isError: false, totalCostUsd: 0, modelUsage: {}, capped: o.capped, denials: [], errors: [], lastText: o.notes.join('\n') });
    let b: SessionResult;
    if (built) {
      log('build_skipped', { jobId: job.id, reason: 'resumed after session B finished' });
      b = asSession({ capped: false, notes: ['Resumed after session B had finished: nothing rebuilt.'] } as BuildOutcome);
    } else if (codeRunner) {
      const done = await runBuild(buildDeps());
      log('build_notes', { jobId: job.id, notes: done.notes });
      b = asSession(done);
    } else {
      const seen = observeSafe('orchestrator', job.orchestrator_model);
      b = await session(resuming ? `${RESUME_PROMPT}${deps.resumeNote ? ` ${deps.resumeNote}` : ''}` : BUILD_PROMPT, undefined, undefined, seen.onMessage);
      seen.end(b);
    }
    await stage('session_b_done', { sessionBId: b.sessionId ?? undefined });
    if (!built) {
      if (!codeRunner) await recordSessionCost(db, job, job.mode, 'session_b', b);
      // A resumed finished build keeps the summary it wrote (an empty observer would overwrite it).
      await finishSessionBTelemetry(telemetry, db);
      log('injection_summary', { jobId: job.id, ...((await injection.finish()) ?? {}) });
    }
    // A cap in session B (or its repair) keeps the reel when it is already rendered, or when the frames
    // are written and the voice exists: the worker assembles and renders them with no model (hx-4
    // pre-mortem: a capped job used to throw away every finished frame). The cap and the salvage are
    // recorded on the reel; nothing else is spent. Only a cap with nothing to deliver fails the run.
    const videoPath = path.join(ws.projectDir, 'renders', 'video.mp4');
    const salvageable = () => fileReady(videoPath) || (frameModulesWritten(ws!.projectDir) && fileReady(path.join(ws!.projectDir, 'audio_meta.json')));
    let salvage = false;
    const capped = async (where: string) => {
      if (!salvageable()) throw new RenderFailure(`Spend cap $${job.spend_cap_usd.toFixed(2)} reached ${where}.`, true);
      salvage = true;
      log('capped_salvage', { jobId: job.id, where });
      await addLintViolations(db, job.id, [
        { source: 'storyboard', rule: 'spend_cap', frame: null, severity: 'warning', detail: `The $${job.spend_cap_usd.toFixed(2)} cap was reached ${where}, so nothing more was spent on this reel.` },
        { source: 'storyboard', rule: 'salvaged', frame: null, severity: 'warning', detail: 'The worker delivered what was already built, with no model: it assembled and rendered the frames already written, and whatever session B had not finished after them (checks, fixes, the picture check) did not run.' },
      ]);
    };
    if (b.capped) await capped('in session B');

    // A successful session can still stop with beats unwritten and no MP4 (the
    // server reel: the auto classifier refused frames 2 and 6, and the model
    // waited). One repair, then the worker render below. No third session.
    const missing = missingFrameNumbers(ws.projectDir);
    if (!salvage && !fileReady(videoPath) && missing.length > 0 && b.subtype === 'success' && !b.isError) {
      await stage('repair');
      log('repair_frames', { jobId: job.id, missing });
      if (codeRunner) {
        b = asSession(await repairBuild(buildDeps(), missing));
      } else {
        const seen = observeSafe('repair', job.orchestrator_model);
        b = await session(repairPrompt(missing), undefined, undefined, seen.onMessage);
        seen.end(b);
        await recordSessionCost(db, job, job.mode, 'repair', b);
      }
      // The summary again, now with the repair rounds; the breakdown rows are replaced, not added to.
      await rewriteSessionBTelemetry(telemetry, db, job.id);
      log('injection_summary', { jobId: job.id, ...((await injection.finish()) ?? {}) });
      if (b.capped) await capped('while repairing missing frames');
    }

    // The picture check, run by code (Lucas, 2026-10-28: the orchestrator skipped it on 2 of 3 reels
    // to save spend near the cap): stills, the checker, one fix round, the file. Fails open.
    if (!salvage && isExplainers41(ws.projectDir) && !fileReady(videoPath) && !(built && fileReady(path.join(ws.projectDir, PICTURE_CHECK_FILE)))) {
      try {
        await stage('picture_check');
        await runPictureCheck({
          deps,
          job,
          projectDir: ws.projectDir,
          session,
          settings,
          meter,
          log,
          recordFix: (r) => recordSessionCost(db, job, job.mode, 'picture_fix', r),
          recordCheck: (r) => recordSessionCost(db, job, job.mode, 'picture_check', r),
          recordVision: async (r) => {
            const u = (r.usage ?? {}) as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
            await recordCost(db, { jobId: job.id, mode: job.mode, vendor: 'anthropic', component: `picture_check:${r.model}`, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, usd: r.usd });
          },
        });
      } catch (error) {
        log('picture_check_failed', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
      }
    }

    // Collect: outputs, audio telemetry, post-build lint.
    await stage('collect');
    const audioMeta = read(path.join(ws.projectDir, 'audio_meta.json'));
    await keepText('audio_meta', audioMeta);
    if (audioMeta) {
      // HeyGen returns no price on these calls (E-17): recorded as unknown, never guessed.
      await recordCost(db, { jobId: job.id, mode: job.mode, vendor: 'heygen', component: 'tts+bgm+sfx', usd: null });
    }
    await keep('captions', path.join(ws.projectDir, 'caption_groups.json'), 'caption_groups.json');
    await keep('contact_sheet', path.join(ws.projectDir, 'snapshots', 'contact-sheet.jpg'), 'contact-sheet.jpg');
    const video = videoPath;
    if (!fileReady(video)) {
      const repaired = (deps.repairAssembly ?? repairProjectAssembly)(ws.projectDir);
      if (repaired.length) log('assembly_repaired', { jobId: job.id, steps: repaired });
    }
    const final = lintStoryboard({
      storyboard: read(path.join(ws.projectDir, 'STORYBOARD.md')) ?? storyboard,
      script: read(path.join(ws.projectDir, 'SCRIPT.md')) ?? script,
      brief: read(path.join(ws.projectDir, 'BRIEF.md')),
      frameSource: frameModulesByNumber(ws.projectDir),
      audioMeta: readJson(path.join(ws.projectDir, 'audio_meta.json')),
      frameEvents: eventsFromDir(path.join(ws.projectDir, 'assets', 'frames')),
      eventsTrack: fs.existsSync(path.join(ws.projectDir, EVENTS_TRACK)),
    });
    // The final pass records only what the checkpoint could not see: the built frames and sound.
    const builtOnly = new Set(['narration_on_screen', 'opener_sfx', 'sound_events', 'sound_track']);
    const onScreen = (final.violations as LintViolation[]).filter((v) => builtOnly.has(v.rule) || /on-screen text/.test(v.detail));
    // Explainers 4.2, fail open: session B's builders and orchestrator had their one fix round, so
    // every check's leftover error is a reel warning and the reel still renders.
    const hyperframes = (deps.hyperframesLint ?? runHyperframesLint)(ws.projectDir).map((v) =>
      v.severity === 'error' ? { ...v, rule: 'breakage:hyperframes_lint', severity: 'warning' as const, detail: `${v.rule}: ${v.detail}` } : v,
    );
    const bounds = (deps.boundsCheck ?? runBoundsCheck)(ws.projectDir).map((v) => ({ ...v, rule: 'breakage:bounds', severity: 'warning' as const }));
    const breakage = (deps.tryCheck ?? runTryCheck)(ws.projectDir).map((v) => asReelWarning(v, 'breakage'));
    await addLintViolations(db, job.id, groupWarnings([...onScreen.map((v) => (v.severity === 'error' ? asReelWarning(v, 'lint') : v)), ...hyperframes, ...bounds, ...breakage]));
    await keepText('lint_report', JSON.stringify({ phase: 'final', storyboard: final, hyperframes, bounds, breakage }, null, 2));
    // The blind picture check (EX3-84; required since Explainers 4.1, over each frame's shot stills).
    const pictureCheck = readJson(path.join(ws.projectDir, PICTURE_CHECK_FILE));
    await keepText('lint_report', JSON.stringify({ phase: 'picture_check', verdicts: pictureCheck ?? null }, null, 2));
    const pictureFindings = pictureCheckViolations(pictureCheck, { required: isExplainers41(ws.projectDir) });
    if (pictureFindings.length) {
      if (pictureFindings.some((v) => v.rule === 'picture:missing')) log('picture_check_missing', { jobId: job.id });
      await addLintViolations(db, job.id, groupWarnings(pictureFindings));
    }

    if (projectAssembled(ws.projectDir) && !fileReady(video)) {
      await stage('render');
      log('worker_render', { jobId: job.id });
      try {
        await (deps.renderVideo ?? renderProjectVideo)(ws.projectDir);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new RenderFailure(`Session B ended without a video (${b.subtype}). ${detail}`);
      }
    }
    // The rendered reel's blip scan (a thing flashing for a few frames), flagged on delivery, never sent to a
    // builder (2026-12-02). The Jev picture net and its fix rounds are off: they over-flagged, cost ~$5 a reel
    // and made frames worse. Glitches are kept out at build time instead (kit: a cut lands on its cue; try:
    // the cut checks; build.ts: a fix is kept only when it clears an error and adds none).
    let netWarnings: LintViolation[] = [];
    if (fileReady(video)) {
      try {
        netWarnings = netViolations((await netPass({ video, projectDir: ws.projectDir, frames: netFrames(ws.projectDir), jev: null, record: async () => {}, decode: deps.netVideo?.decode })).findings);
        if (netWarnings.length) log('picture_net', { jobId: job.id, blips: netWarnings.length });
      } catch (error) {
        log('picture_net_failed', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
      }
    }
    // The finish (2026-12-17): the reel opens on the scene (frames 2 and 3 cut), a hook sound on its first frame,
    // and the shared reel loudness. Fails open with warnings; never blocks the reel.
    if (fileReady(video)) {
      const seq = Number((job as JobRow & { seq?: number | string | null }).seq);
      const fin = (deps.finishVideo ?? finishExplainerVideo)(ws.projectDir, { seq: Number.isFinite(seq) ? seq : null });
      log('finish', { jobId: job.id, finished: fin.finished, cut: fin.cut, hook: fin.hook, mastered: fin.mastered, warnings: fin.warnings });
    }
    if (!(await keep('video', video, 'video.mp4'))) {
      const stillMissing = missingFrameNumbers(ws.projectDir);
      const gap = stillMissing.length ? ` Missing frames ${stillMissing.join(', ')}.` : '';
      throw new RenderFailure(
        `Session B ended without a video (${b.subtype}${b.errors.length ? `: ${b.errors.join('; ')}` : ''}).${gap}`,
      );
    }
    // the picture net's leftovers (its findings and the blips up to 8 frames) are delivery warnings, never a block
    await addLintViolations(db, job.id, groupWarnings(netWarnings));
    const track = recordMusicChoice(deps.jobsRoot, ws.projectDir);
    if (track) log('music', { jobId: job.id, track });

    // The asset bank grows (EX3-114): the reel's new drawings the picture check named exactly. Never blocks.
    try {
      const harvest = (deps.harvest ?? harvestNewProps)({ projectDir: ws.projectDir, jobId: job.id, topic: topic.title });
      if (harvest.added.length || harvest.skipped.length) log('bank_harvest', { jobId: job.id, ...harvest });
    } catch (error) {
      log('bank_harvest_failed', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
    }

    await stage('caption');
    const boardText = read(path.join(ws.projectDir, 'STORYBOARD.md')) ?? storyboard;
    const facts: CaptionFacts = {
      title: topic.title,
      scope: topic.scope,
      analogy: anchorName,
      storyboard: boardText,
      script: read(path.join(ws.projectDir, 'SCRIPT.md')) ?? script,
      source: topic.source_text,
    };
    const writer = deps.writeCaption ?? ((input, opts) => writeExplainerCaption(input, job.orchestrator_model, opts));
    let draft: CaptionDraft | null = null;
    let captionError: unknown = null;
    // The retry is told why the first caption was rejected (after the cache breakpoint).
    let retryReason: string | undefined;
    for (let attempt = 0; attempt < 2 && !draft; attempt += 1) {
      try {
        draft = await writer(facts, retryReason ? { retryReason } : {});
      } catch (error) {
        captionError = error;
        // Only a caption the model wrote and code rejected tells the retry why; an API or transport failure does not.
        retryReason = error instanceof CaptionError ? error.message : undefined;
        const spent = error instanceof CaptionError ? error.spent : undefined;
        if (spent) await recordCaptionCost(db, job.id, job.mode, spent);
        log('caption_failed', { jobId: job.id, attempt, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (draft) {
      await recordCaptionCost(db, job.id, job.mode, draft);
      // Code composes the caption around the writer's part, seeded by the job so a re-render keeps it (v15).
      await keepText('post_caption', composeExplainerCaption(draft.text, job.id));
    } else {
      // Fail open (Explainers 4.2): the reel is made; it waits for a caption before it can post.
      const detail = captionError instanceof Error ? captionError.message : String(captionError);
      log('caption_missing', { jobId: job.id, error: detail });
      await addLintViolations(db, job.id, [
        { source: 'storyboard', rule: 'caption:missing', frame: null, severity: 'warning', detail: `The post caption could not be written (${detail}), so this reel cannot post until it has one.` },
      ]);
    }

    await finishJob(db, job.id, { status: 'ok' });
    const warnings = warningsSummary(await listLintViolations(db, job.id));
    log('job_ok', { jobId: job.id, warnings: warnings.count, first: warnings.first });
    return { status: 'ok', warnings };
  } catch (error) {
    const capped = error instanceof RenderFailure && error.capped;
    const message = error instanceof Error ? error.message : String(error);
    await finishJob(db, job.id, { status: 'failed', error: message, capped });
    log('job_failed', { jobId: job.id, error: message, capped });
    return { status: 'failed', error: message, capped };
  } finally {
    if (transcriptLines.length) {
      const file = path.join(deps.jobsRoot, job.id, 'transcript.jsonl');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${transcriptLines.join('\n')}\n`);
      await keep('transcript_log', file, 'transcript.jsonl').catch(() => false);
    }
  }
}
