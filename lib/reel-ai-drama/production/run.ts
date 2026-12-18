import { garbledAssetIds, reanchor } from '@/lib/reel-ai-drama/harvest/anchors';
import { BALANCE_WINDOW } from '@/lib/reel-ai-drama/hooks/eligibility';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { Queryable } from '@/lib/explainers/db';
import { SpendMeter } from '@/lib/explainers/render/meter';
import type { ArtifactStore } from '@/lib/explainers/storage';
import { recordCost, spendFor } from '@/lib/reel-ai-drama/cost';
import type { DramaJevRunner } from '@/lib/reel-ai-drama/jev';
import { CLOSE } from '@/explainers/reel-ai-drama/kit/close-timing.js';
import { CUES_FILE } from '@/explainers/reel-ai-drama/kit/sound.mjs';
import {
  assetKey,
  captionsText,
  changedLineIds,
  clearFrameWords,
  closeVoiceSeconds,
  cutLines,
  draftProblems,
  mergeFrames,
  reconcilePlan,
  usedAssets,
  withBlueprintAssets,
} from '@/lib/reel-ai-drama/production/draft';
import {
  addArtifact,
  addFlag,
  finishJob,
  getPitch,
  KILL_REASONS,
  setStage,
  type ArtifactKind,
  type Job,
  type KillReason,
} from '@/lib/reel-ai-drama/production/jobs';
import { varietyFindings } from '@/lib/reel-ai-drama/checks/variety';
import { designFindingText, type DesignReview } from '@/lib/reel-ai-drama/checks/design';
import { applyTouches, type CreativeResult } from '@/lib/reel-ai-drama/production/creative';
import { NO_TOUCHES, TOUCHES_FILE, type CompiledRead, type CompileInput, type CompileResult, type SafeFix } from '@/lib/reel-ai-drama/render/compile';
import { checkPlanCarried, planMissText, type PlanMiss } from '@/lib/reel-ai-drama/render/plan-carried';
import type { Sheet } from '@/lib/reel-ai-drama/render/sheets';
import { readStepLog } from '@/lib/reel-ai-drama/render/runner';
import { errorFull, errorReason, failureClass, resilientDb, withRetry, type FailureClass } from '@/lib/reel-ai-drama/retry';
import { planWithoutFailedMakes } from '@/lib/reel-ai-drama/render/make';
import { applyWishes } from '@/lib/reel-ai-drama/render/wishes';
import { centralCutoutRequests, cutoutSwaps, stageCutoutRequests, useCutouts, wishCutoutRequests, type CutoutRequest } from '@/lib/reel-ai-drama/harvest/cutouts';
import { emptyTrace, noOpFlags } from '@/lib/reel-ai-drama/production/noop';
import type { SoundCues } from '@/lib/reel-ai-drama/render/sound-design';
import { frameVoices, sameVoices, type VoiceInput, type VoiceResult } from '@/lib/reel-ai-drama/render/voice';
import { loadSettings, type ReelAiDramaSettings } from '@/lib/reel-ai-drama/settings';
import type {
  Asset,
  DeliveryReport,
  DirectorPlan,
  FactSheet,
  JobFlag,
  JobStage,
  Mode,
  Pitch,
  PitchRow,
  PostText,
  ShotWish,
  StoryNotes,
  Touches,
  VisualsInventory,
  WriterDraft,
  SourceRef,
} from '@/lib/reel-ai-drama/types';
import { hookSources, type DirectorFix, type FixProblem } from '@/lib/reel-ai-drama/writing/director';
import type { StoryEditInput } from '@/lib/reel-ai-drama/writing/story-editor';
import { directorNotes, namesForWriting, storyEditorNotes, type RevisionNote } from '@/lib/reel-ai-drama/writing/writer';
import { hookLimit } from '@/lib/reel-ai-drama/checks/first-viewer';
import { isLogo, planWarnings, scriptWarnings, standInsFrom, type StandIn } from '@/lib/reel-ai-drama/writing/validate';

/**
 * One Reel AI Drama production run (PROCESS.md P1–P9, CONTRACT.md § B5):
 *   pick → reporting ‖ harvest → writer → blind story editor → (notes: one writer rewrite) → cutouts →
 *   director → wish search → (lines back: one revise) → lock → facts check (one fix, then cut) → workspace + project files → voice → integrity (one fix
 *   via the director, then warn) → sound design → compile → assemble and measure (breakage or a missed plan item: one
 *   recompile on a new layout, then a flag) → creative pass → touches (a failing one is removed) → render → contact sheet
 *   → first viewer ‖ design review (picture findings: one director re-plan of the named frames, recompile, re-render,
 *   then warn) → post text → reuse record → deliver. No model writes frame code (ITERATION-10).
 * Every builder's module is reached through ProductionDeps, so the whole run can be stubbed; the live
 * modules are wired in production/live.ts only.
 *
 * Spend: one SpendMeter on the job's cap (MD-07). Builders record their own calls with recordCost under
 * this job id; after every step the ledger's new spend is settled into the meter. Passing the cap fails the job as capped.
 */

/** What every builder call is told about the run. */
export type StepCtx = { jobId: string; pitchId: string; mode: Mode; settings: ReelAiDramaSettings };

export type Workspace = { jobDir: string; projectDir: string; homeDir: string; tmpDir: string };

export type ProductionDeps = {
  db: Queryable;
  store: ArtifactStore;
  jobsRoot: string;
  /** The free check before any spend (production/preflight.ts). Problems fail the job at no cost; warnings ship as flags. */
  preflight?(): Promise<{ ok: boolean; problems: string[]; warnings: string[] }>;
  secrets: { anthropicApiKey: string; heygenApiKey: string };
  /** HeyGen voice; default: the Explainer setting voice_id (read only). */
  voiceId?: string | null;
  now?: () => Date;
  log?: (event: string, fields?: Record<string, unknown>) => void;
  /** The Jev runner for this job (RecordingDramaJevRunner live: logged and priced under the job). */
  jev: (ctx: StepCtx) => DramaJevRunner;
  pool: { nextForProduction(db: Queryable, settings: ReelAiDramaSettings, now: Date): Promise<PitchRow | null> };
  reporting: { reportStory(pitch: Pitch, ctx: StepCtx): Promise<FactSheet> };
  harvest: {
    /** `facts` may be the reporting promise: the harvest awaits it before its cast searches (everyone the facts name gets portraits). */
    harvestVisuals(input: { pitch: Pitch; facts: FactSheet | null | PromiseLike<FactSheet | null>; jobDir: string; jobId: string; mode: Mode; settings: ReelAiDramaSettings }): Promise<VisualsInventory>;
    recordUses(db: Queryable, jobId: string, uses: { assetKey: string; purpose: string; characterImage: boolean }[]): Promise<void>;
    /**
     * MD-68: the targeted search for the director's wishes (builder B). New assets are numbered after the
     * inventory's last V id and copied into the job media; it records its own cost; fails open per wish.
     * Missing: every wish takes its fallback.
     */
    searchWishes?(input: {
      wishes: ShotWish[];
      pitch: Pitch;
      facts: FactSheet;
      jobDir: string;
      jobId: string;
      mode: Mode;
      settings: ReelAiDramaSettings;
    }): Promise<{ found: { wish_id: string; asset: Asset }[]; problems: string[]; usd: number }>;
    /**
     * MD-81: transparent cutouts (rembg, local, free) made after the writer and after the wish search; new
     * assets are numbered after the inventory's last V id. Fails open per person. Missing: no cutouts.
     */
    cutPeople?(input: { inventory: VisualsInventory; requests: CutoutRequest[]; jobDir: string; jobId: string; mode: Mode }): Promise<{ assets: Asset[]; problems: string[] }>;
  };
  writing: {
    /** MD-100: the writer owns the whole story (the brief, the fact timeline, the inventory, the length). */
    writeScript(input: { pitch: Pitch; facts: FactSheet; inventory: VisualsInventory; settings: ReelAiDramaSettings }, ctx: StepCtx): Promise<WriterDraft>;
    /** MD-102: the blind story editor reads the script only and sends notes; it never edits. */
    editStory(input: StoryEditInput, ctx: StepCtx): Promise<StoryNotes>;
    /**
     * One rewrite on labelled notes (story editor, director, facts check). The inventory goes with every
     * revision so the writer can rewrite to the material and `must_show` is checked.
     */
    reviseScript(input: { draft: WriterDraft; notes: RevisionNote[]; facts: FactSheet; inventory: VisualsInventory; retelling?: string }, ctx: StepCtx): Promise<WriterDraft>;
    /** `fix` re-asks for named frames: the integrity check's findings (C2's one fix) or lines the facts fix rewrote. */
    directReel(
      input: { draft: WriterDraft; inventory: VisualsInventory; facts: FactSheet; kitGuide: string; recentHooks?: readonly (string | null)[]; fix?: DirectorFix },
      ctx: StepCtx,
    ): Promise<DirectorPlan>;
    writePost(input: { draft: WriterDraft; facts: FactSheet; inventory: VisualsInventory; usedAssetIds: string[] }, ctx: StepCtx): Promise<PostText>;
    /** The creative pass (ITERATION-10 §X): proposes touches on the compiled reel; fails open. Missing: the reel ships as compiled. */
    creativePass?(input: { draft: WriterDraft; plan: DirectorPlan; projectDir: string; sources?: SourceRef[]; recentHooks?: readonly (string | null)[]; names?: { known: string[]; new: string[] } }, ctx: StepCtx): Promise<CreativeResult>;
  };
  checks: {
    checkFacts(jev: DramaJevRunner, input: { draft: WriterDraft; facts: FactSheet }): Promise<{ unsupported: { line_id: string; why: string }[] }>;
    checkIntegrity(input: { plan: DirectorPlan; inventory: VisualsInventory; draft: WriterDraft; facts: FactSheet }, ctx: StepCtx): Promise<{ problems: IntegrityProblem[] }>;
    checkFirstViewer(input: { sheets: Sheet[]; captions: string; draft: WriterDraft; facts: FactSheet; pitchId?: string | null; openingSeconds?: number | null }, ctx: StepCtx): Promise<FirstViewerResult>;
    /** MD-129: the design reviewer on sheets of every story frame's moments, beside the first viewer; fails open. Missing: no design review. */
    checkDesign?(input: { sheets: Sheet[]; plan: DirectorPlan; draft: WriterDraft }, ctx: StepCtx): Promise<DesignReview>;
  };
  render: {
    kitGuide: string;
    prepareWorkspace(input: { jobsRoot: string; jobId: string }): Promise<Workspace>;
    /** A resumed job's workspace as the last run left it, without wiping it; null when there is none. Missing: never reused. */
    reuseWorkspace?(input: { jobsRoot: string; jobId: string }): Workspace | null;
    writeProjectFiles(projectDir: string, input: { draft: WriterDraft; plan: DirectorPlan; inventory: VisualsInventory }): unknown;
    /** Iter 9: what each picture holds, from its real pixels (keys logos too). Optional so stubbed runs needn't. */
    measurePictures?(inventory: VisualsInventory, root: string): Promise<unknown>;
    /** MD-93: one take, sped up by `tempo`, split per frame; a result whose take is `per_frame` fell back (flagged). */
    runVoice(projectDir: string, input: VoiceInput): Promise<VoiceResult | void>;
    /** MD-59: make the plan's requested assets into `jobDir`/media (drawn, traced or code-built); fails open per make. */
    makeAssets?(input: { plan: DirectorPlan; inventory: VisualsInventory; jobDir: string; draft: WriterDraft }, ctx: StepCtx): Promise<{ assets: Asset[]; usd: number; problems: string[] }>;
    /** MD-61: the sound designer, once the voice timing is final; writes sound_cues.json, fails open. */
    designSound?(input: { projectDir: string; draft: WriterDraft; plan: DirectorPlan }, ctx: StepCtx): Promise<{ usd: number; problems: string[]; cues?: SoundCues | null }>;
    /** Every story frame compiled from its blueprint (render/compile.ts); never throws for one frame. */
    compileReel(input: CompileInput): Promise<CompileResult>;
    /** What the compiled frames really did, from the browser: the plan check reads it. Missing: no plan check. */
    readCompiled?(projectDir: string): Promise<CompiledRead> | CompiledRead;
    /** The measured checks on one frame, for the touch removal rule. Missing: no touch is tried. */
    frameFindings?(projectDir: string, frameId: string): Promise<string[]> | string[];
    assembleProject(projectDir: string): Promise<{ ok: boolean; problems: string[] }>;
    renderVideo(projectDir: string): Promise<string>;
    /** Shrink the reel in place when it is over the upload limit (render/video.ts fitForDelivery). Missing: uploaded as rendered. */
    fitForDelivery?(videoPath: string): { changed: boolean; fits: boolean; beforeBytes: number; afterBytes: number };
    contactSheet(projectDir: string, videoPath: string): Promise<string>;
    /** The rendered reel's moments on sheets: unlabelled for the first viewer, labelled for the design reviewer. `findings` are the measured checks' lines. */
    reviewSheets?(projectDir: string, videoPath: string, findings: string[]): Promise<{ viewer: Sheet[]; design: Sheet[] }>;
    videoSeconds?(videoPath: string): Promise<number | null>;
  };
};

export type IntegrityProblem = { frame: number; asset_id: string; why: string };
/** `problems` get the one fix (hook time, muted read, the story understood); `warnings` ship as flags only. */
export type FirstViewerResult = { hookSeconds: number | null; understood: boolean; problems: string[]; warnings?: string[] };

export type RunOutcome =
  | { status: 'ok' }
  | { status: 'failed'; error: string; capped: boolean; failureClass: FailureClass }
  | { status: 'killed'; killReason: KillReason; nextJobId: string | null };

/** MD-65: the per-reel cap warns; only spend past this multiple of it stops a job (a runaway guard). */
export const CAP_BACKSTOP = 2;

/**
 * A resumed job's fact sheet (the latest kept), with its inventory when that was kept too and the harvest's
 * media is still on disk; a kept fact sheet alone means the harvest runs again on it.
 */
async function priorReporting(db: Queryable, jobId: string, harvestDir: string): Promise<{ facts: FactSheet; inventory: VisualsInventory | null } | null> {
  const { rows } = await db.query<{ kind: string; content: string }>(
    `SELECT DISTINCT ON (kind) kind, content FROM reel_ai_drama.artifacts
      WHERE job_id = $1 AND kind IN ('fact_sheet', 'inventory') AND content IS NOT NULL ORDER BY kind, created_at DESC`,
    [jobId],
  );
  const by = new Map(rows.map((r) => [r.kind, r.content]));
  if (!by.has('fact_sheet')) return null;
  const media = path.join(harvestDir, 'media');
  const harvested = by.has('inventory') && fs.existsSync(media) && fs.readdirSync(media).length > 0;
  return { facts: JSON.parse(by.get('fact_sheet')!) as FactSheet, inventory: harvested ? (JSON.parse(by.get('inventory')!) as VisualsInventory) : null };
}

/**
 * A resumed job's story (MD-102): the latest script and the editor's notes, when the editor finished.
 * `rewritten` says a script was kept after the notes (the rewrite ran); when there are notes and it didn't,
 * the job runs only the rewrite. A job with no notes artifact (or one from before iteration 5) writes afresh.
 */
async function priorStory(db: Queryable, jobId: string): Promise<{ draft: WriterDraft; notes: StoryNotes; rewritten: boolean } | null> {
  const { rows } = await db.query<{ kind: string; content: string; created_at: string | Date }>(
    `SELECT DISTINCT ON (kind) kind, content, created_at FROM reel_ai_drama.artifacts
      WHERE job_id = $1 AND kind IN ('writer_draft', 'story_notes') AND content IS NOT NULL ORDER BY kind, created_at DESC`,
    [jobId],
  );
  const by = new Map(rows.map((r) => [r.kind, r]));
  const draft = by.get('writer_draft');
  const notes = by.get('story_notes');
  if (!draft || !notes) return null;
  const rewritten = new Date(draft.created_at).getTime() > new Date(notes.created_at).getTime();
  return { draft: JSON.parse(draft.content) as WriterDraft, notes: JSON.parse(notes.content) as StoryNotes, rewritten };
}
/**
 * A resumed job's plan: the latest one, when it was made for the current script (nothing rewrote the script after it). What the
 * director cost isn't paid twice; a plan older than the script is stale, and the director runs.
 */
async function priorPlan(db: Queryable, jobId: string): Promise<{ plan: DirectorPlan; at: Date; checked: boolean } | null> {
  const { rows } = await db.query<{ kind: string; content: string; created_at: string | Date }>(
    `SELECT DISTINCT ON (kind) kind, content, created_at FROM reel_ai_drama.artifacts
      WHERE job_id = $1 AND kind IN ('writer_draft', 'director_plan', 'integrity_check') AND content IS NOT NULL ORDER BY kind, created_at DESC`,
    [jobId],
  );
  const by = new Map(rows.map((r) => [r.kind, r]));
  const plan = by.get('director_plan');
  const draft = by.get('writer_draft');
  if (!plan || !draft || new Date(plan.created_at).getTime() < new Date(draft.created_at).getTime()) return null;
  const at = new Date(plan.created_at);
  // The image check read this plan when its latest result came after it (its fix keeps the plan before the re-check).
  const integrity = by.get('integrity_check');
  const checked = Boolean(integrity && new Date(integrity.created_at).getTime() >= at.getTime());
  return { plan: JSON.parse(plan.content) as DirectorPlan, at, checked };
}

/** The last measured breakage a job kept (what the review sheets mark); none kept reads as clean. */
/**
 * The opening hooks of the latest other reels, newest first: what HOOK_REST reads so one hook can't open every reel. Read-only;
 * an error reads as no history, so a reel is never blocked by it.
 */
export async function latestHooks(db: Queryable, jobId: string, limit = BALANCE_WINDOW): Promise<(string | null)[]> {
  try {
    const { rows } = await db.query<{ hook: string | null }>(
      `SELECT hook FROM (
         SELECT DISTINCT ON (job_id) job_id, created_at, substring(content from '"hook":\\s*\\{[^{}]*?"id":\\s*"([a-z_]+)"') AS hook
           FROM reel_ai_drama.artifacts WHERE kind = 'director_plan' AND job_id <> $1 AND content IS NOT NULL ORDER BY job_id, created_at DESC
       ) p ORDER BY created_at DESC LIMIT $2`,
      [jobId, limit],
    );
    return rows.map((r) => r.hook ?? null);
  } catch {
    return [];
  }
}

async function priorBreakage(db: Queryable, jobId: string): Promise<{ ok: boolean; problems: string[] }> {
  const { rows } = await db.query<{ content: string }>(
    `SELECT content FROM reel_ai_drama.artifacts WHERE job_id = $1 AND kind = 'breakage' AND content IS NOT NULL ORDER BY created_at DESC LIMIT 10`,
    [jobId],
  );
  for (const r of rows) {
    try {
      const b = JSON.parse(r.content) as { ok?: boolean; problems?: unknown };
      if (Array.isArray(b.problems)) return { ok: b.ok !== false, problems: b.problems.map(String) };
    } catch {
      // not a measure round
    }
  }
  return { ok: true, problems: [] };
}

/** A problem's frame, by the frame ids the compile wrote; null when it names none. Pure. */
export const problemFrame = (problem: string, frames: readonly { n: number; id: string }[]): number | null => frames.find((f) => problem.includes(f.id))?.n ?? null;
/** A frame that won't build or draw at all: a new layout didn't help, so it ships plain. */
export const DEAD_FRAME = /build failed|failed to build|render threw|is not deterministic|is not a function|does not provide an export/i;

/** What the safe layout fixes, by the screen finding a recompile left: words or a piece off the frame → `still`; a mark on nothing → `unmarked`. */
export const SAFE_FIXES: readonly (readonly [RegExp, SafeFix])[] = [[/\[(?:off_frame|text_cut_off)\]/, 'still'], [/\[mark_on_nothing\]/, 'unmarked']];

/** The safe fixes each frame's remaining findings call for (never words left off the screen). Pure. */
export function safeFixes(problems: readonly string[], frames: readonly { n: number; id: string }[]): Record<number, SafeFix[]> {
  const out: Record<number, SafeFix[]> = {};
  for (const p of problems) {
    const n = problemFrame(p, frames);
    if (n === null) continue;
    for (const [re, fix] of SAFE_FIXES) if (re.test(p) && !(out[n] ??= []).includes(fix)) out[n].push(fix);
  }
  for (const n of Object.keys(out)) if (!out[+n].length) delete out[+n];
  return out;
}

class ProductionFailure extends Error {
  constructor(message: string, readonly capped = false) {
    super(message);
  }
}

class Killed extends Error {
  constructor(readonly reason: KillReason, readonly detail: string) {
    super(detail);
  }
}

/** First viewer verdict: the hook lands in time and the story is understood (MD-34, MD-39). */
export function firstViewerFindings(r: FirstViewerResult, hookSeconds: number): string[] {
  const out = [...r.problems];
  if (r.hookSeconds === null) out.push('The first viewer found no hook.');
  else if (r.hookSeconds > hookSeconds) out.push(`The hook lands at ${r.hookSeconds}s, after ${hookSeconds}s.`);
  if (!r.understood) out.push('The first viewer did not understand the story.');
  return out;
}

/**
 * What the one director re-plan is asked to fix (MD-129): the design reviewer's problems, each on its frame, and the first
 * viewer's picture findings, on the frame they name, or else the opening that carries the hook. The reviewer's warnings never
 * reach it. Pure.
 */
export function pictureFixProblems(picture: readonly string[], design: DesignReview | null): FixProblem[] {
  return [
    ...picture.map((why) => ({ frame: Number(/\bframe (\d+)/i.exec(why)?.[1] ?? 1), asset_id: null, why: `The first viewer: ${why}` })),
    ...(design?.problems ?? []).map((p) => ({ frame: p.frame, asset_id: null, why: `The design review: ${designFindingText(p)}` })),
  ];
}

/** A finding that starts in the words: the story told back wrong or not understood (checks/first-viewer.ts wording). */
const WORDS_FINDING = /^The viewer told the story as|did not understand the story/i;
/** A finding the picture can act on: the hook's time (the opening frame carries it) and the muted read. */
const PICTURE_FINDING = /hook|on mute|what the story was asking|never worked out what the story was about/i;

/**
 * M11: the first viewer's findings split by who can act on them. `picture` goes to the picture-only fix;
 * `words` (the story not understood) ships as flags, since the script is locked and voiced by then (the
 * story editor's blind read is the words' check, MD-97). Anything unrecognised counts as words.
 */
export function firstViewerRouting(r: FirstViewerResult, hookSeconds: number, hooked = false): { picture: string[]; words: string[] } {
  const picture: string[] = [];
  const words: string[] = [];
  for (const f of new Set(firstViewerFindings(r, hookSeconds))) (!WORDS_FINDING.test(f) && PICTURE_FINDING.test(f) && !(hooked && /hook/i.test(f)) ? picture : words).push(f);
  return { picture, words };
}

/** The harvest's kill, mapped onto the contract's reasons (MD-33). */
export function harvestKill(inventory: VisualsInventory, minVisuals: number): KillReason | null {
  if (inventory.kill) {
    const r = inventory.kill.reason as KillReason;
    if (KILL_REASONS.includes(r)) return r;
    return /key/i.test(inventory.kill.reason) ? 'no_key_moment_image' : 'too_few_visuals';
  }
  return inventory.usable_count < minVisuals ? 'too_few_visuals' : null;
}

export async function runJob(deps: ProductionDeps, job: Job): Promise<RunOutcome> {
  const { store } = deps;
  // An outage mid-query waits; it doesn't fail a job that has already paid for its steps.
  const db = resilientDb(deps.db);
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => undefined);
  const settings = await loadSettings(db);
  const prefix = `reel-ai-drama/jobs/${job.id}`;

  // MD-65: the per-reel cap is a warning, not a stop; only a runaway (CAP_BACKSTOP × the cap) stops a job.
  const meter = new SpendMeter(job.spend_cap_usd * CAP_BACKSTOP, job.spend_usd);
  let accounted = job.spend_usd;
  let capWarned = false;

  const stage = async (name: JobStage) => {
    log('stage', { jobId: job.id, stage: name });
    await setStage(db, job.id, name);
  };
  const keepText = async (kind: ArtifactKind, content: unknown) => {
    if (content === null || content === undefined) return;
    await addArtifact(db, { jobId: job.id, kind, content: typeof content === 'string' ? content : JSON.stringify(content, null, 2) });
  };
  /** Compile and measure rounds repeat what they find; a flag says it once. */
  const flagged = new Set<string>();
  const keepFile = async (kind: ArtifactKind, file: string, name: string): Promise<string | null> => {
    if (!file || !fs.existsSync(file)) return null;
    // A second try before a paid-for file is lost to a passing storage error.
    const { storagePath, bytes, location } = await store.put(`${prefix}/${name}`, file).catch(() => withRetry(() => store.put(`${prefix}/${name}`, file), undefined));
    await addArtifact(db, { jobId: job.id, kind, storagePath, bytes, location: location ?? 'local' });
    return storagePath;
  };
  const flag = async (check: JobFlag['check'], detail: string) => {
    log('flag', { jobId: job.id, check, detail });
    await addFlag(db, job.id, { check, detail, at: now().toISOString() });
  };
  /** Settle what the ledger gained since the last step into the meter; stop at the cap. */
  const settle = async (step: string) => {
    const spent = await spendFor(db, { jobId: job.id });
    if (spent > accounted) {
      meter.charge(spent - accounted);
      accounted = spent;
    }
    if (!capWarned && meter.totalUsd >= job.spend_cap_usd) {
      capWarned = true;
      await flag('cost', `The reel passed its $${job.spend_cap_usd.toFixed(2)} cap after ${step} ($${meter.totalUsd.toFixed(2)}) and kept going (MD-65).`);
    }
    if (meter.overCap) throw new ProductionFailure(`Runaway spend: $${meter.totalUsd.toFixed(2)} after ${step}, ${CAP_BACKSTOP}× the $${job.spend_cap_usd.toFixed(2)} cap.`, true);
  };

  let ws: Workspace | null = null;
  /** A step's whole output, kept with the job: the flags carry the reason, this carries everything. Never throws. */
  const keepStepLog = async (extra: Record<string, unknown> = {}) => {
    const steps = ws ? readStepLog(ws.projectDir) : null;
    if (!steps && !Object.keys(extra).length) return;
    await addArtifact(db, { jobId: job.id, kind: 'transcript_log', content: JSON.stringify({ ...extra, steps }, null, 1) }).catch((e) => log('step_log_not_kept', { jobId: job.id, error: errorText(e) }));
  };
  try {
    // Before any spend: a run that can't finish finds out now, for free.
    if (deps.preflight) {
      const checked = await deps.preflight();
      for (const w of checked.warnings) await flag('voice', `Preflight: ${w}`);
      if (!checked.ok) throw new ProductionFailure(`Preflight: ${checked.problems.join(' ')}`);
    }
    const voiceId = deps.voiceId !== undefined ? deps.voiceId : (await (await import('@/lib/explainers/settings')).loadSettings(db as never)).voice_id;
    if (!voiceId) throw new ProductionFailure('No HeyGen voice id is set (Explainers Settings → HeyGen voice ID).');

    // P1: the pick (the job names its pitch).
    await stage('pick');
    const row = await getPitch(db, job.pitch_id);
    if (!row) throw new ProductionFailure('The pitch is gone.');
    const pitch = row.pitch;
    const ctx: StepCtx = { jobId: job.id, pitchId: row.id, mode: job.mode, settings };
    let inventory: VisualsInventory;
    let facts: FactSheet;
    const harvestDir = path.join(deps.jobsRoot, '_harvest', job.id);
    /** What each fail-open step actually did, for the no-op detector before delivery (MD-81). */
    const trace = emptyTrace();
    /** What each picture holds (contract §7b): after the harvest, then after the cut and wish steps. Free, and only what's new. */
    const measureNew = async (step: string) => {
      if (!deps.render.measurePictures) return;
      try {
        await deps.render.measurePictures(inventory, harvestDir);
        await keepText('inventory', inventory);
      } catch (error) {
        await flag('harvest', `Measuring the pictures after the ${step} failed (${errorText(error)}); they fall back on their boxes.`);
      }
    };

    /** MD-81: cut people out (rembg) and add the cutouts to the inventory; fails open. */
    const cutPeople = async (requests: CutoutRequest[], step: string): Promise<Asset[]> => {
      if (!requests.length) return [];
      if (!deps.harvest.cutPeople) {
        log('cutouts_skipped', { jobId: job.id, step, people: requests.map((r) => r.name) });
        return [];
      }
      try {
        const made = await deps.harvest.cutPeople({ inventory, requests, jobDir: harvestDir, jobId: job.id, mode: job.mode });
        const known = new Set(inventory.assets.map((a) => a.id));
        const added = made.assets.filter((a) => !known.has(a.id));
        if (added.length) {
          inventory = { ...inventory, assets: [...inventory.assets, ...added] };
          await keepText('inventory', inventory);
        }
        for (const p of made.problems) await flag('harvest', `Cutout (${step}): ${p}`);
        log('cutouts', { jobId: job.id, step, made: added.map((a) => `${a.people[0] ?? a.shows ?? a.kind} → ${a.id}`) });
        return added;
      } catch (error) {
        await flag('harvest', `The cutouts after the ${step} failed (${errorText(error)}); ${requests.map((r) => r.name).join(', ')} keep their photos.`);
        return [];
      }
    };

    /** Wishes the search didn't find: they leave the plan when resolved, so they're kept for the plan checks (decision 4). */
    const standIns: StandIn[] = [];
    /** A plan with no search wired, or one sent back before the search, takes its wishes' fallbacks (logged). */
    const withFallbacks = (p: DirectorPlan, step: string): DirectorPlan => {
      if (!p.wishes?.length) return p;
      log('wishes_fallback', { jobId: job.id, step, wishes: p.wishes.map((w) => w.id) });
      standIns.push(...standInsFrom(p, new Map()));
      return applyWishes(p, new Map());
    };
    /** What each wish found: a fix round asking for the same shot gets the same answer, with no second search. */
    const searched = new Map<string, string[]>();
    const wishKey = (w: ShotWish) => `${w.person ?? ''}|${w.want}`.toLowerCase().replace(/\s+/g, ' ').trim();
    /** MD-68: search for the director's wishes, add what is found to the inventory, then resolve every wish. */
    const searchWishes = async (p: DirectorPlan): Promise<DirectorPlan> => {
      const wishes = p.wishes ?? [];
      if (!wishes.length) return p;
      trace.wishes = { planned: wishes.length, notSearched: null };
      if (!deps.harvest.searchWishes) {
        trace.wishes.notSearched = 'no wish search is wired';
        return withFallbacks(p, 'no wish search wired');
      }
      await stage('wish_search');
      const found = new Map<string, string[]>();
      for (const w of wishes) if (searched.get(wishKey(w))?.length) found.set(w.id, searched.get(wishKey(w))!);
      const fresh = wishes.filter((w) => !searched.has(wishKey(w)));
      try {
        const result = fresh.length ? await deps.harvest.searchWishes({ wishes: fresh, pitch, facts, jobDir: harvestDir, jobId: job.id, mode: job.mode, settings }) : { found: [], problems: [], usd: 0 };
        const stopped = result.problems.find((x) => /^wish search stopped/i.test(x));
        if (stopped && !result.found.length) trace.wishes.notSearched = stopped;
        const known = new Set(inventory.assets.map((a) => a.id));
        const added = result.found.filter((f) => !known.has(f.asset.id));
        inventory = { ...inventory, assets: [...inventory.assets, ...added.map((f) => f.asset)] };
        for (const f of result.found) if (inventory.assets.some((a) => a.id === f.asset.id)) found.set(f.wish_id, [...(found.get(f.wish_id) ?? []), f.asset.id]);
        for (const problem of result.problems) await flag('harvest', `Wish search: ${problem}`);
        log('wish_search', { jobId: job.id, wishes: wishes.length, found: found.size, usd: result.usd });
        if (added.length) await keepText('inventory', inventory);
      } catch (error) {
        trace.wishes.notSearched = `the search failed: ${errorText(error)}`;
        await flag('harvest', `The wish search failed (${errorText(error)}); every wished shot uses its fallback.`);
      }
      for (const w of fresh) searched.set(wishKey(w), found.get(w.id) ?? []);
      const missed = wishes.filter((w) => !found.has(w.id));
      if (missed.length) log('wishes_missed', { jobId: job.id, wishes: missed.map((w) => `${w.id} → ${w.fallback}`) });
      standIns.push(...standInsFrom(p, found));
      let resolved = applyWishes(p, found);
      // MD-81: a found photo of a person in a frame that lifts people out gets a cutout, and those frames use it.
      const lifted = wishCutoutRequests(
        resolved,
        wishes.filter((w) => found.has(w.id)).flatMap((w) => found.get(w.id)!.map((asset_id) => ({ wish: w, asset_id }))),
        inventory,
      );
      if (lifted.length) resolved = useCutouts(resolved, cutoutSwaps(lifted, await cutPeople(lifted, 'wish search')));
      await keepText('director_plan', resolved);
      await settle('wish search');
      return resolved;
    };

    /**
     * A plan arriving from the director, first or fix: the same for all. What it wished for is searched (never the same shot twice),
     * everyone on a stage is a real cutout (local rembg, no spend), new pictures are measured, and what code repaired is flagged.
     */
    const arrive = async (given: DirectorPlan, step: string): Promise<DirectorPlan> => {
      const { repairs, ...p } = given;
      for (const r of repairs ?? []) await flag('integrity', `Director plan, ${r}`);
      let next = withBlueprintAssets(await searchWishes(p));
      const staged = stageCutoutRequests(next, inventory);
      const cut = staged.requests.length ? cutoutSwaps(staged.requests, await cutPeople(staged.requests, 'stage')) : [];
      if (staged.swaps.length || cut.length) next = useCutouts(next, [...staged.swaps, ...cut]);
      await measureNew(step);
      return next;
    };

    // P2 ‖ P3: reporting and the harvest run side by side. Neither stops the reel (MD-65): what they find
    // wrong ships as a warning. A resumed job reuses the fact sheet and harvest it already paid for.
    fs.mkdirSync(harvestDir, { recursive: true });
    const prior = await priorReporting(db, job.id, harvestDir);
    if (prior) log('resumed', { jobId: job.id, from: prior.inventory ? 'fact_sheet + inventory' : 'fact_sheet' });
    await stage('reporting');
    let harvestDone = false;
    const reporting = prior ? Promise.resolve(prior.facts) : deps.reporting.reportStory(pitch, ctx);
    const [reported, harvested] = prior?.inventory ? [{ status: 'fulfilled' as const, value: prior.facts }, { status: 'fulfilled' as const, value: prior.inventory }] : await Promise.allSettled([
      reporting.then(async (f) => {
        if (!harvestDone) await stage('harvest');
        return f;
      }),
      deps.harvest
        .harvestVisuals({ pitch, facts: prior ? prior.facts : reporting.catch(() => null), jobDir: harvestDir, jobId: job.id, mode: job.mode, settings })
        .finally(() => {
          harvestDone = true;
        }),
    ]);
    if (reported.status === 'rejected') throw new ProductionFailure(`Reporting failed: ${errorText(reported.reason)}`);
    if (harvested.status === 'rejected') throw new ProductionFailure(`The harvest failed: ${errorText(harvested.reason)}`);
    facts = reported.value;
    inventory = harvested.value;
    if (!prior) await keepText('fact_sheet', facts);
    if (!prior?.inventory) await keepText('inventory', inventory);
    await measureNew('harvest');
    await settle('reporting and harvest');
    // MD-65: nothing a check finds stops the reel. The writer tells a shaky claim at the strength the sheet
    // gives it (attributed, or both sides); thin visuals go to the director and the makes.
    if (!facts.verdict.holds) await flag('reporting', `The reporter doubts the story as pitched: ${facts.verdict.reason} The reel went ahead; the writer attributes what isn't confirmed.`);
    const visualsKill = harvestKill(inventory, settings.min_visuals);
    if (visualsKill) await flag('harvest', `${visualsKill}: ${inventory.kill?.reason ?? `${inventory.usable_count} usable visuals, under ${settings.min_visuals}.`} The reel went ahead with what exists and what can be made.`);
    if (!inventory.assets.some((a) => a.flags.includes('key_moment'))) {
      await addFlag(db, job.id, { check: 'harvest', detail: 'No photo of the key moment exists; the director tells it with the visuals that do.', at: now().toISOString() });
    }

    let draft: WriterDraft;
    // MD-102: every note the blind editor sends ships as a story flag, answered by the rewrite or not.
    const noteFlags = async (notes: StoryNotes) => {
      for (const n of notes.notes) await flag('story', `Story editor: ${n.note}${n.lines.length ? ` (${n.lines.join(', ')})` : ''}`);
    };
    /** One writer rewrite on the editor's notes (MD-102); it fails open: the first draft stands. */
    const rewriteOnNotes = async (notes: StoryNotes) => {
      const asked = storyEditorNotes(notes.notes);
      if (!asked.length) return;
      await stage('story_rewrite');
      try {
        draft = await deps.writing.reviseScript({ draft, notes: asked, facts, inventory, retelling: notes.tell_back }, ctx);
        await keepText('writer_draft', draft);
      } catch (error) {
        trace.rewriteFailed = errorText(error);
        await flag('story', `The rewrite on the story editor's notes failed (${errorText(error)}); the first draft stands.`);
      }
      await settle('story rewrite');
    };
    // A resumed job reuses the story it already wrote and read; the notes still ship as flags.
    const keptStory = await priorStory(db, job.id);
    if (keptStory) {
      log('resumed', { jobId: job.id, from: keptStory.rewritten ? 'script + notes + rewrite' : 'script + notes' });
      draft = keptStory.draft;
      await noteFlags(keptStory.notes);
      if (!keptStory.rewritten) await rewriteOnNotes(keptStory.notes);
    } else {
      // P4 (MD-100): the writer owns the whole story.
      await stage('writer');
      draft = await deps.writing.writeScript({ pitch, facts, inventory, settings }, ctx);
      await keepText('writer_draft', draft);
      for (const w of scriptWarnings(draft, facts)) await flag('story', w);
      await settle('writer');

      // MD-102: the blind story editor reads the script only and sends notes; the writer rewrites once when
      // there are any. Both fail open (MD-65).
      await stage('story_notes');
      let notes: StoryNotes | null = null;
      try {
        notes = await deps.writing.editStory({ draft, settings, cast: facts.cast }, ctx);
        await keepText('story_notes', notes);
      } catch (error) {
        trace.editorFailed = errorText(error);
        await flag('story', `The story editor failed (${errorText(error)}); the writer's draft stands unread.`);
      }
      await settle('story notes');
      if (notes) {
        await noteFlags(notes);
        await rewriteOnNotes(notes);
      }
    }

    // MD-81, MD-100: cutouts after the writer. Everyone the writer names central with a verified portrait and
    // no cutout gets one (rembg, local); it is their character image when they have no anchor yet.
    const cast = [...facts.cast, ...pitch.cast];
    const central = draft.central ?? [];
    if (central.length) {
      const wanted = centralCutoutRequests(central, cast, inventory);
      for (const p of wanted.problems) await flag('harvest', `Cutout (central): ${p}`);
      await cutPeople(wanted.requests, 'writer');
      await measureNew('cutouts');
    }

    // P5: the director shoots first (MD-68), then the targeted search for its wishes; lines back once
    // (MD-38), then the script locks.
    await stage('director');
    // What opened the latest reels: a hook still resting isn't offered (HOOK_REST).
    const recentHooks = await latestHooks(db, job.id);
    // A resumed job with a plan for this script reuses it: the director is the run's most expensive retry.
    const keptPlan = keptStory ? await priorPlan(db, job.id) : null;
    let firstPlan: DirectorPlan;
    if (keptPlan) {
      firstPlan = keptPlan.plan;
      log('resumed', { jobId: job.id, from: 'director plan' });
    } else {
      firstPlan = await deps.writing.directReel({ draft, inventory, facts, kitGuide: deps.render.kitGuide, recentHooks }, ctx);
      await keepText('director_plan', firstPlan);
      await settle('director');
    }
    let plan = await arrive(firstPlan, 'wish search');
    if (plan.lines_back.length > 0) {
      await stage('writer_revise');
      let revised = false;
      try {
        draft = await deps.writing.reviseScript({ draft, notes: directorNotes(plan.lines_back), facts, inventory }, ctx);
        await keepText('writer_draft', draft);
        revised = true;
      } catch (error) {
        await flag('story', `The rewrite of the lines the director sent back failed (${errorText(error)}); the script stands.`);
      }
      await settle('writer revise');
      if (revised) {
        await stage('director');
        try {
          plan = await arrive(await deps.writing.directReel({ draft, inventory, facts, kitGuide: deps.render.kitGuide, recentHooks }, ctx), 're-plan after lines back');
          if (plan.lines_back.length) log('lines_back_ignored', { jobId: job.id, count: plan.lines_back.length });
        } catch (error) {
          await flag('integrity', `The re-plan after the rewrite failed (${errorText(error)}); the first plan follows the new script.`);
        }
        await settle('director');
      }
      plan = { ...plan, lines_back: [] };
      await keepText('director_plan', plan);
    }

    // C1: the facts check (loose Jev, MD-39): one fix through the writer, then the line is cut.
    await stage('facts_check');
    const jev = deps.jev(ctx);
    const factsCheck = async (): Promise<{ unsupported: { line_id: string; why: string }[] }> => {
      try {
        return await deps.checks.checkFacts(jev, { draft, facts });
      } catch (error) {
        await flag('facts', `The facts check failed (${errorText(error)}); this script ships unchecked.`);
        return { unsupported: [] };
      }
    };
    let check = await factsCheck();
    await keepText('facts_check', { round: 0, unsupported: check.unsupported });
    await settle('facts check');
    /** Lines the facts fix rewrote after the director planned them: their frames are re-planned below. */
    let rewritten: string[] = [];
    if (check.unsupported.length > 0) {
      const beforeFix = draft;
      let revised = true;
      try {
        draft = await deps.writing.reviseScript(
          { draft, notes: check.unsupported.map((u) => ({ source: 'Facts check' as const, lines: [u.line_id], note: u.why })), facts, inventory },
          ctx,
        );
      } catch (error) {
        // Nothing was rewritten, so what the check found still stands and its lines are cut below.
        revised = false;
        await flag('facts', `The rewrite on the facts check failed (${errorText(error)}).`);
      }
      rewritten = changedLineIds(beforeFix, draft);
      await keepText('writer_draft', draft);
      if (revised) check = await factsCheck();
      await keepText('facts_check', { round: 1, unsupported: check.unsupported });
      await settle('facts fix');
      if (check.unsupported.length > 0) {
        const text = new Map(draft.rungs.flatMap((r) => r.lines.map((l) => [l.id, l.text] as const)));
        const cut = new Set(check.unsupported.map((u) => u.line_id));
        const hookWords = draft.hook.on_screen;
        const hookCut = cut.has(draft.hook.line_id);
        draft = cutLines(draft, [...cut]);
        rewritten = rewritten.filter((id) => !cut.has(id));
        for (const u of check.unsupported) await flag('facts', `Cut line ${u.line_id} ("${text.get(u.line_id) ?? ''}"): ${u.why}`);
        if (hookCut && hookWords?.trim()) {
          // The hook's words promised the cut claim; they go with it (the reel opens on the next line, flagged).
          plan = clearFrameWords(plan, hookWords);
          await flag('facts', `The hook line was cut, so its on-screen words ("${hookWords}") were removed; the reel opens on ${draft.hook.line_id} without hook words.`);
        }
        await keepText('facts_check', { round: 'cut', cut: check.unsupported });
        await keepText('writer_draft', draft);
      }
    }
    const invalid = draftProblems(draft);
    if (invalid.length) throw new ProductionFailure(`The checked script is unusable: ${invalid.join(' ')}`);
    plan = reconcilePlan(draft, plan);
    if (rewritten.length) {
      // The facts fix changed words the picture was timed to: re-plan only those frames (directReel's fix mode).
      const lineText = new Map(draft.rungs.flatMap((r) => r.lines.map((l) => [l.id, l] as const)));
      const affected = plan.frames.filter((f) => f.line_ids.some((id) => rewritten.includes(id)));
      if (affected.length) {
        await stage('director');
        const problems = affected.map((f) => ({
          frame: f.n,
          asset_id: null,
          why: `Rewritten after your plan: ${f.line_ids
            .filter((id) => rewritten.includes(id))
            .map((id) => `${id} now reads "${lineText.get(id)?.text ?? ''}"${lineText.get(id)?.on_screen ? ` (label "${lineText.get(id)?.on_screen}")` : ''}`)
            .join('; ')}. Re-time the blueprint and on_screen to the new words; keep the frame's job.`,
        }));
        try {
          const fixed = await arrive(await deps.writing.directReel({ draft, inventory, facts, kitGuide: deps.render.kitGuide, recentHooks, fix: { kind: 'script_revised', plan, problems } }, ctx), 'script-revision fix');
          plan = reconcilePlan(draft, mergeFrames(plan, fixed, affected.map((f) => f.n)));
          await keepText('director_plan', plan);
        } catch (error) {
          await flag('facts', `Frames ${affected.map((f) => f.n).join(', ')} keep the picture planned for the earlier wording: the re-plan failed (${errorText(error)}).`);
        }
        await settle('director re-plan');
      }
    }

    // MD-59/60: variety (no one shown the same way > 2 in a row; every main character on screen when named;
    // no staging type twice running): one director fix round, then warn.
    const varietyOf = () => {
      try {
        return varietyFindings(plan, { draft, inventory, facts, standIns });
      } catch (error) {
        log('variety_check_failed', { jobId: job.id, error: errorText(error) });
        return [];
      }
    };
    const variety = varietyOf();
    if (variety.length) {
      await stage('director');
      const flagged = [...new Set(variety.map((v) => v.frame))];
      try {
        const fixed = await arrive(await deps.writing.directReel({ draft, inventory, facts, kitGuide: deps.render.kitGuide, recentHooks, fix: { kind: 'plan_check', plan, problems: variety } }, ctx), 'variety fix');
        plan = reconcilePlan(draft, mergeFrames(plan, fixed, flagged));
        await keepText('director_plan', plan);
      } catch (error) {
        await flag('integrity', `The variety re-plan failed (${errorText(error)}); frames ${flagged.join(', ')} keep their plan.`);
      }
      await settle('variety fix');
      for (const v of varietyOf()) await flag('integrity', `Variety, frame ${v.frame}: ${v.why}`);
    }
    // The script is locked and this plan matches it: where a resumed job picks up.
    await keepText('director_plan', plan);

    // MD-59: the assets the director asked to be made for exact moments; a failed make falls back (fail open).
    const runMakes = async () => {
      const pending = (plan.makes ?? []).filter((m) => !inventory.assets.some((a) => a.id === m.id));
      if (!pending.length || !deps.render.makeAssets) return;
      await stage('make');
      const made = await deps.render.makeAssets({ plan: { ...plan, makes: pending }, inventory, jobDir: harvestDir, draft }, ctx).catch((error) => ({ assets: [] as Asset[], usd: 0, problems: [`the makes failed (${errorText(error)}); their frames use their fallbacks`] }));
      inventory = { ...inventory, assets: [...inventory.assets, ...made.assets] };
      const fallback = planWithoutFailedMakes(plan, inventory.assets.map((a) => a.id), inventory);
      plan = fallback.plan;
      for (const p of [...made.problems, ...fallback.notes]) await flag('harvest', `Make: ${p}`);
      await keepText('inventory', inventory);
      await settle('makes');
    };
    if (deps.render.makeAssets) await runMakes();

    // A resumed job whose plan is the one it left off with keeps the project it already built: each step below is skipped
    // only while what it made is provably current, and a stale step makes everything after it run again.
    const samePlan = keptPlan !== null && JSON.stringify(plan) === JSON.stringify(keptPlan.plan);

    // Workspace and the project files the kit reads.
    await stage('workspace');
    const kept = samePlan && deps.render.reuseWorkspace ? deps.render.reuseWorkspace({ jobsRoot: deps.jobsRoot, jobId: job.id }) : null;
    if (kept) log('resumed', { jobId: job.id, from: 'workspace' });
    ws = kept ?? (await deps.render.prepareWorkspace({ jobsRoot: deps.jobsRoot, jobId: job.id }));
    const projectDir = ws.projectDir;
    const jobDir = ws.jobDir;
    // What the last run left: the voiced (duration-synced) script and storyboard the rewrite below replaces.
    const before = kept ? { storyboard: readText(path.join(projectDir, 'STORYBOARD.md')), script: readText(path.join(projectDir, 'SCRIPT.md')) } : null;
    // Asset files are relative to the job dir; the Explainer workspace wipes it, so the harvest wrote beside it.
    fs.cpSync(harvestDir, ws.jobDir, { recursive: true });
    const writeProject = async () => {
      // Measured from the real pixels: what the kit composes from. Fails open: unmeasured pictures fall back on their boxes.
      if (deps.render.measurePictures) await deps.render.measurePictures(inventory, jobDir).catch(async (error) => flag('render', `Measuring the pictures: ${errorText(error)}`));
      await deps.render.writeProjectFiles(projectDir, { draft, plan, inventory });
      await keepFile('script_md', path.join(projectDir, 'SCRIPT.md'), 'SCRIPT.md');
      await keepFile('storyboard_md', path.join(projectDir, 'STORYBOARD.md'), 'STORYBOARD.md');
    };
    await writeProject();
    // Voice is current when every frame speaks the same words and each voiced frame's audio is on disk: the synced files go back.
    const keptVoice = Boolean(before?.storyboard && before.script && sameVoices(before.storyboard, readText(path.join(projectDir, 'STORYBOARD.md')) ?? '') && voicedOnDisk(projectDir, before.storyboard));
    if (keptVoice && before) {
      fs.writeFileSync(path.join(projectDir, 'STORYBOARD.md'), before.storyboard!);
      fs.writeFileSync(path.join(projectDir, 'SCRIPT.md'), before.script!);
    }

    // P6: voice (HeyGen; it reports no price).
    await stage('voice');
    const voiceInput: VoiceInput = {
      voiceId,
      heygenApiKey: deps.secrets.heygenApiKey,
      // No respellings (Lucas, 2026-11-24): the voice reads names as written; hand-made respellings made them worse.
      tempo: settings.voice_tempo,
      silentBeatMax: settings.silent_beat_max,
    };
    const voice = async () => {
      const made = await deps.render.runVoice(projectDir, voiceInput);
      for (const note of made?.notes ?? []) await flag('voice', note);
    };
    if (keptVoice) log('resumed', { jobId: job.id, from: 'voice' });
    else {
      await voice();
      await recordCost(db, { jobId: job.id, pitchId: row.id, mode: job.mode, vendor: 'heygen', component: 'voice', usd: null });
    }
    // The close stretches to its question's voice (pace.mjs closeLength), so a long question is logged, not flagged.
    const question = closeVoiceSeconds(projectDir);
    if (question !== null && question > CLOSE.maxQuestion) log('close_stretched', { jobId: job.id, questionSeconds: question, closeSeconds: CLOSE.duration });

    // C2: integrity (each image shows what its line claims): one fix via the director, then warn. A kept plan the check already
    // read isn't checked again: its findings are on the job's flags from that run.
    const keptIntegrity = keptVoice && Boolean(keptPlan?.checked);
    if (keptIntegrity) log('resumed', { jobId: job.id, from: 'integrity check' });
    else {
      await stage('integrity_check');
      const integrityCheck = async (): Promise<Awaited<ReturnType<ProductionDeps['checks']['checkIntegrity']>>> => {
        try {
          return await deps.checks.checkIntegrity({ plan, inventory, draft, facts }, ctx);
        } catch (error) {
          await flag('integrity', `The image check failed (${errorText(error)}); the pictures ship unchecked.`);
          return { problems: [] };
        }
      };
      const integrity = await integrityCheck();
      await keepText('integrity_check', { round: 0, problems: integrity.problems });
      await settle('integrity check');
      if (integrity.problems.length > 0) {
        // A garbled image never stays an anchor: its person's next best portrait takes over before the fix.
        const reanchored = reanchor(inventory, garbledAssetIds(integrity.problems));
        if (reanchored.moved.length) {
          inventory = reanchored.inventory;
          await keepText('inventory', inventory);
          for (const m of reanchored.moved) log('reanchored', { jobId: job.id, ...m });
        }
        const flagged = [...new Set(integrity.problems.map((p) => p.frame))];
        let still = integrity.problems;
        try {
          const fixed = await arrive(
            await deps.writing.directReel({ draft, inventory, facts, kitGuide: deps.render.kitGuide, recentHooks, fix: { kind: 'image_check', plan, problems: integrity.problems } }, ctx),
            'image-check fix',
          );
          plan = reconcilePlan(draft, mergeFrames(plan, fixed, flagged));
          await keepText('director_plan', plan);
          // Makes the fix asked for exist before the re-check looks at them (they were "not in the inventory").
          if (deps.render.makeAssets) await runMakes();
          fs.cpSync(harvestDir, ws.jobDir, { recursive: true });
          await stage('integrity_check');
          still = (await integrityCheck()).problems;
          await keepText('integrity_check', { round: 1, problems: still });
        } catch (error) {
          await flag('integrity', `The re-plan on the image check failed (${errorText(error)}); frames ${flagged.join(', ')} keep their plan.`);
        }
        await settle('integrity fix');
        for (const p of still) await flag('integrity', `Frame ${p.frame} (${p.asset_id}): ${p.why}`);
        // The rewrite must not lose the voice: same lines → assemble re-paces from the voice already made;
        // different lines → voice them again (MD-58: a frame shorter than its voice cuts the line off).
        const voiced = fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8');
        await writeProject();
        if (!sameVoices(voiced, fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8'))) {
          await stage('voice');
          await voice();
        }
      }
    }
    // Nothing since the last run touched the voice or the plan: what was built on them may still stand.
    const keptBase = keptVoice && JSON.stringify(plan) === JSON.stringify(keptPlan?.plan);

    try {
      for (const w of planWarnings(plan, { draft, inventory })) await flag('integrity', `Plan: ${w}`);
    } catch (error) {
      log('plan_warnings_failed', { jobId: job.id, error: errorText(error) });
    }

    // MD-61: the sound designer plans the cues on the final voice timing (cues are word-anchored, so later
    // re-paces keep them in place). It fails open: its problems ship as warnings.
    const keptSound = keptBase && fs.existsSync(path.join(projectDir, CUES_FILE));
    if (deps.render.designSound && keptSound) {
      trace.soundCues = cueCount(readCues(projectDir));
      log('resumed', { jobId: job.id, from: 'sound design' });
    } else if (deps.render.designSound) {
      await stage('sound_design');
      const sound = await deps.render.designSound({ projectDir, draft, plan }, ctx).catch((error) => ({ usd: 0, problems: [`the sound designer failed (${errorText(error)}); the kit keeps its default sound`], cues: null }));
      trace.soundCues = sound.cues !== undefined ? cueCount(sound.cues) : cueCount(readCues(projectDir));
      await settle('sound design');
      for (const p of sound.problems.filter((x) => !x.startsWith('warning:'))) await flag('render', `Sound design: ${p}`);
    }

    // P7: code compiles every frame from its blueprint. No model writes a frame.
    let accepted: Touches = NO_TOUCHES;
    const seeds: Record<number, number> = {};
    const plainFrames: number[] = [];
    const safeFrames: Record<number, SafeFix[]> = {};
    let compiledFrames: CompileResult['frames'] = [];
    const flagOnce = async (check: JobFlag['check'], detail: string) => {
      if (flagged.has(detail)) return;
      flagged.add(detail);
      await flag(check, detail);
    };
    const compile = async (only?: number[]) => {
      await stage('compile');
      const done = await deps.render.compileReel({ plan, inventory, projectDir, sources: hookSources(facts), touches: accepted, seeds, plain: plainFrames, safe: safeFrames, ...(only ? { only } : {}) });
      compiledFrames = done.frames;
      for (const p of done.problems) await flagOnce('render', `Compile: ${p}`);
    };
    const measure = async (label: string | number) => {
      await stage('assemble');
      const result = await deps.render.assembleProject(projectDir);
      await keepText('breakage', { round: label, ...result });
      return result;
    };
    /** The plan check on the render: every planned thing, on its word. Without a browser it can't run, and that's flagged. */
    const carried = async (): Promise<PlanMiss[]> => {
      if (!deps.render.readCompiled) return [];
      let read: CompiledRead;
      try {
        read = await deps.render.readCompiled(projectDir);
      } catch (error) {
        read = { ok: false, frames: {}, stills: [], skipped: errorText(error) };
      }
      if (!read.ok) {
        await flagOnce('breakage', `The plan check could not run: ${read.skipped ?? 'no reading came back'}.`);
        return [];
      }
      for (const [n, f] of Object.entries(read.frames)) for (const r of f.reports ?? []) await flagOnce('render', `Frame ${n}: ${r}`);
      return checkPlanCarried(plan, read.frames);
    };
    /**
     * Measured breakage or a missed plan item gets one recompile on a new layout, then a flag. A frame that still won't build
     * or draw ships as a plain picture, flagged; one whose words still leave the screen, or whose mark still marks nothing, ships
     * made safe (safeFixes), flagged: nothing here blocks the reel.
     */
    const measureAndRepair = async (label: string) => {
      let result = await measure(label);
      let misses = await carried();
      const named = () => [...new Set([...result.problems.map((p) => problemFrame(p, compiledFrames)), ...misses.map((m) => m.frame)])].filter((n): n is number => n !== null);
      const first = named();
      if (first.length) {
        for (const n of first) seeds[n] = (seeds[n] ?? n * 1000) + 1;
        await compile(first);
        result = await measure(`${label}_recompile`);
        misses = await carried();
        const dead = [...new Set([...result.problems.filter((p) => DEAD_FRAME.test(p)).map((p) => problemFrame(p, compiledFrames)), ...misses.filter((m) => m.kind === 'frame').map((m) => m.frame)])].filter((n): n is number => n !== null && !plainFrames.includes(n));
        // Words still off the screen or a mark still on nothing: the frame is made safe (camera held on the whole stage, or no
        // marks), never shipped with its words unseen. Code only, no model.
        const lost = Object.entries(safeFixes(result.problems, compiledFrames))
          .map(([n, fixes]) => [Number(n), fixes.filter((x) => !(safeFrames[Number(n)] ?? []).includes(x))] as const)
          .filter(([n, fixes]) => fixes.length && !dead.includes(n) && !plainFrames.includes(n));
        if (dead.length || lost.length) {
          plainFrames.push(...dead);
          for (const [n, fixes] of lost) safeFrames[n] = [...(safeFrames[n] ?? []), ...fixes];
          await compile([...dead, ...lost.map(([n]) => n)]);
          result = await measure(`${label}_${dead.length ? 'plain' : 'safe'}`);
          misses = await carried();
        }
      }
      for (const p of result.problems) await flagOnce('breakage', p);
      if (!result.ok && result.problems.length === 0) await flagOnce('breakage', 'Assembly still reports a failure after its recompile.');
      for (const m of misses) await flagOnce('breakage', planMissText(m));
      return result;
    };
    // The compiled project is current when the last compile left a fingerprint of these inputs, or, from before fingerprints,
    // when its frames were all compiled after the plan was kept.
    const compileKey = () => fingerprint(projectDir, plan);
    const keptCompile = (keptSound || (keptBase && !deps.render.designSound)) && compiledCurrent(projectDir, compileKey(), keptPlan?.at ?? null);
    let assembled: { ok: boolean; problems: string[] };
    if (keptCompile) {
      log('resumed', { jobId: job.id, from: 'compile' });
      accepted = readTouches(projectDir);
      assembled = await priorBreakage(db, job.id);
    } else {
      await compile();
      assembled = await measureAndRepair('compiled');

      // The creative pass watches the compiled reel and may add; each touch is compiled and measured against its frame's clean
      // baseline, and any new finding removes it. It fails open: an error means no touches and a flag.
      if (deps.writing.creativePass) {
        try {
          await stage('creative_pass');
          const creative = await deps.writing.creativePass({ draft, plan, projectDir, sources: hookSources(facts), recentHooks, names: namesForWriting(facts.cast) }, ctx);
          for (const p of creative.problems) await flagOnce('render', `Creative pass: ${p}`);
          await settle('creative pass');
          const offered = creative.touches.touches.length + creative.touches.custom.length + (creative.touches.hook_swap ? 1 : 0);
          if (offered && deps.render.frameFindings) {
            const findings = deps.render.frameFindings;
            const idOf = (n: number) => compiledFrames.find((f) => f.n === n)?.id ?? '';
            const applied = await applyTouches({
              proposed: creative.touches,
              compile: async (touches, frame) => {
                accepted = touches;
                await compile([frame]);
              },
              findings: async (frame) => {
                const misses = deps.render.readCompiled ? checkPlanCarried({ ...plan, frames: plan.frames.filter((f) => f.n === frame) }, (await deps.render.readCompiled(projectDir)).frames) : [];
                return [...(await findings(projectDir, idOf(frame))), ...misses.map(planMissText)];
              },
            });
            accepted = applied.accepted;
            for (const r of applied.removed) await flagOnce('render', `Touch ${r.id} on frame ${r.frame} was removed; the frame stays as compiled: ${r.why}`);
            fs.mkdirSync(path.dirname(path.join(projectDir, TOUCHES_FILE)), { recursive: true });
            fs.writeFileSync(path.join(projectDir, TOUCHES_FILE), `${JSON.stringify(accepted, null, 1)}\n`);
            await keepText('breakage', { round: 'touches', accepted, removed: applied.removed });
            // Sounds, caption tones and the kit's cues are measured over the whole reel, with what stayed.
            if (accepted.touches.length + accepted.custom.length || accepted.hook_swap) assembled = await measureAndRepair('with_touches');
          }
        } catch (error) {
          // Only a runaway stops a job: the reel ships as compiled, with whatever touches already passed.
          if (error instanceof ProductionFailure) throw error;
          await flagOnce('render', `The creative pass failed (${errorText(error)}); the reel ships without its touches.`);
        }
      }
      writeFingerprint(projectDir, compileKey());
    }

    // P8: render, then the contact sheet the first viewer looks at.
    const renderAndSheet = async (retry: boolean) => {
      await stage('render');
      let video: string;
      try {
        video = await deps.render.renderVideo(projectDir);
      } catch (first) {
        await flag('render', `The render failed: ${errorText(first)}`);
        if (!retry) throw new ProductionFailure(`The render failed: ${errorText(first)}`);
        // A render costs nothing and everything before it was paid for: one more try before the reel is lost.
        try {
          video = await deps.render.renderVideo(projectDir);
        } catch (error) {
          await flag('render', `The second render failed too: ${errorText(error)}`);
          throw new ProductionFailure(`The render failed: ${errorText(error)}`);
        }
      }
      // The video exists now: nothing after this point may lose it.
      return sheetFor(video);
    };
    async function sheetFor(video: string, resumed = false) {
      if (resumed) log('resumed', { jobId: job.id, from: 'render' });
      let sheet = '';
      try {
        sheet = await deps.render.contactSheet(projectDir, video);
      } catch (error) {
        await flag('render', `The contact sheet failed (${errorText(error)}); the reel ships without it or the first viewer's read.`);
      }
      return { video, sheet };
    }
    // The render is current when it is newer than everything it was rendered from.
    const keptVideo = keptCompile ? renderedCurrent(projectDir) : null;
    let { video, sheet } = keptVideo ? await sheetFor(keptVideo, true) : await renderAndSheet(true);

    // C3: the first-time viewer, and beside it the design reviewer on a still of every story frame (MD-129). Their picture
    // findings get one director re-plan of the frames they name, a recompile and a re-render, then warn. Findings that start in
    // the words never reach it (M11): they ship as flags. The design review fails open.
    await stage('first_viewer');
    // The hook lands on the opening line's payoff (Lucas, 2026-12-17), so its time is held to the end of that line.
    const openingSeconds = openingLineSeconds(projectDir, draft);
    const hookAllowed = hookLimit(settings.hook_seconds, openingSeconds);
    const designRead = async (sheets: Sheet[], sheetsFailed: string | null): Promise<DesignReview | null> => {
      if (!deps.checks.checkDesign) return null;
      if (sheetsFailed) return { problems: [], warnings: [], errors: [sheetsFailed], usd: 0 };
      try {
        return await deps.checks.checkDesign({ sheets, plan: { ...plan, hook: accepted.hook_swap ?? plan.hook }, draft }, ctx);
      } catch (error) {
        return { problems: [], warnings: [], errors: [errorText(error)], usd: 0 };
      }
    };
    const viewerRead = async (sheets: Sheet[], sheetsFailed: string | null): Promise<Awaited<ReturnType<ProductionDeps['checks']['checkFirstViewer']>>> => {
      const unread = { hookSeconds: null, understood: true, problems: [], warnings: [] };
      if (!sheet) return unread;
      if (sheetsFailed) {
        await flag('first_viewer', `The first viewer's sheets failed (${sheetsFailed}); shipped without its read.`);
        return unread;
      }
      try {
        return await deps.checks.checkFirstViewer({ sheets, captions: captionsFor(sheet, draft, plan), draft, facts, pitchId: row.id, openingSeconds }, ctx);
      } catch (error) {
        await flag('first_viewer', `The first viewer failed (${errorText(error)}); shipped without its read.`);
        return unread;
      }
    };
    const readPicture = async () => {
      let sheets: { viewer: Sheet[]; design: Sheet[] } = { viewer: [], design: [] };
      let sheetsFailed: string | null = null;
      if (deps.render.reviewSheets) {
        try {
          sheets = await deps.render.reviewSheets(projectDir, video, assembled.problems);
        } catch (error) {
          sheetsFailed = errorText(error);
        }
      }
      return Promise.all([viewerRead(sheets.viewer, sheetsFailed), designRead(sheets.design, sheetsFailed)]);
    };
    const flagDesignErrors = async (d: DesignReview | null) => {
      for (const e of d?.errors ?? []) await flag('first_viewer', `Design review failed; shipped without it: ${e}`);
    };
    let [viewer, design] = await readPicture();
    let routed = firstViewerRouting(viewer, hookAllowed, Boolean(accepted.hook_swap ?? plan.hook));
    let findings = routed.picture;
    await keepText('first_viewer', { round: 0, ...viewer, findings, script_findings: routed.words, design });
    await settle('first viewer and design review');
    await flagDesignErrors(design);
    if (findings.length > 0 || (design?.problems.length ?? 0) > 0) {
      const problems = pictureFixProblems(findings, design);
      const named = [...new Set(problems.map((p) => p.frame))].filter((n) => plan.frames.some((f) => f.n === n && f.treatment !== 'close'));
      let replanned = false;
      const hookBefore = plan.hook;
      await stage('director');
      try {
        const fixed = await arrive(await deps.writing.directReel({ draft, inventory, facts, kitGuide: deps.render.kitGuide, recentHooks, fix: { kind: 'picture_review', plan, problems } }, ctx), 'picture-review fix');
        plan = reconcilePlan(draft, mergeFrames(plan, fixed, named));
        await keepText('director_plan', plan);
        replanned = true;
      } catch (error) {
        await flag('first_viewer', `The re-plan of frames ${named.join(', ')} failed (${errorText(error)}); the reel ships as it was rendered.`);
      }
      await settle('director re-plan');
      if (replanned) try {
        if (deps.render.makeAssets) await runMakes();
        fs.cpSync(harvestDir, ws.jobDir, { recursive: true });
        const voiced = fs.existsSync(path.join(projectDir, 'STORYBOARD.md')) ? fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8') : '';
        await writeProject();
        if (voiced && !sameVoices(voiced, fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8'))) {
          await stage('voice');
          await voice();
        }
        // A touch was made for the frame as it was: a re-planned frame goes back to its plan.
        const dropped = [...accepted.touches, ...accepted.custom].filter((t) => named.includes(t.frame));
        accepted = { touches: accepted.touches.filter((t) => !named.includes(t.frame)), custom: accepted.custom.filter((c) => !named.includes(c.frame)), ...(accepted.hook_swap && (!named.includes(1) || plan.hook === hookBefore) ? { hook_swap: accepted.hook_swap } : {}) };
        for (const t of dropped) await flagOnce('render', `Touch ${t.id} on frame ${t.frame} went with the re-plan of that frame.`);
        await compile(named);
        assembled = await measureAndRepair('after_replan');
        // Never block a reel: a re-plan that breaks the render ships the version before it, flagged.
        const saved = { video: `${video}.before-fix${path.extname(video)}`, sheet: sheet ? `${sheet}.before-fix${path.extname(sheet)}` : '' };
        fs.copyFileSync(video, saved.video);
        if (sheet) fs.copyFileSync(sheet, saved.sheet);
        let rerendered = true;
        try {
          ({ video, sheet } = await renderAndSheet(false));
        } catch {
          rerendered = false;
          ({ video, sheet } = saved);
          await flag('render', 'The fix broke the render, so the reel ships the version from before the fix.');
        }
        if (rerendered) {
          await stage('first_viewer');
          [viewer, design] = await readPicture();
          routed = firstViewerRouting(viewer, hookAllowed, Boolean(accepted.hook_swap ?? plan.hook));
          findings = routed.picture;
          await keepText('first_viewer', { round: 1, ...viewer, findings, script_findings: routed.words, design });
          await settle('first viewer fix');
          await flagDesignErrors(design);
        }
      } catch (error) {
        // Only a runaway stops a job; anything else here leaves the render already made.
        if (error instanceof ProductionFailure) throw error;
        await flag('render', `The rebuild after the re-plan failed (${errorText(error)}); the reel ships as first rendered.`);
      }
      for (const f of findings) await flag('first_viewer', f);
      for (const p of design?.problems ?? []) await flag('first_viewer', `Design: ${designFindingText(p)}`);
    }
    // The last read's word findings: what the viewer still didn't get, after any picture fix.
    for (const f of routed.words) await flag('first_viewer', `Script: ${f}`);
    for (const w of viewer.warnings ?? []) await flag('first_viewer', w);
    for (const w of design?.warnings ?? []) await flag('first_viewer', `Design (taste): ${designFindingText(w)}`);

    // What code changed or lowered in the opening ships as a flag (ITERATION-12 contract): the plan's hook and any swap kept after it.
    for (const f of [...(plan.hook?.flags ?? []), ...(accepted.hook_swap?.flags ?? [])]) await flag('integrity', `Hook: ${f}`);

    // MD-81: a step that quietly did nothing gets one loud flag before delivery.
    try {
      for (const f of noOpFlags(trace, { central, cast, inventory })) await flag(f.check, f.detail);
    } catch (error) {
      log('noop_flags_failed', { jobId: job.id, error: errorText(error) });
    }

    // P9: deliver — the files, the post text (MD-50), the reuse record (MD-45), the report.
    await stage('deliver');
    // Storage refuses a file over its limit: a reel that big is re-encoded smaller first, also for a job resumed with an old render.
    const fit = deps.render.fitForDelivery?.(video);
    if (fit?.changed) log('video_fit', { jobId: job.id, beforeBytes: fit.beforeBytes, afterBytes: fit.afterBytes });
    if (fit && !fit.fits) await flag('render', `The video is ${(fit.beforeBytes / 1e6).toFixed(1)} MB and could not be re-encoded under the upload limit.`);
    const videoKey = await keepFile('video', video, 'video.mp4');
    if (!videoKey) throw new ProductionFailure('The render produced no video file.');
    const sheetKey = await keepFile('contact_sheet', sheet, `contact-sheet${path.extname(sheet) || '.png'}`);
    const used = usedAssets(plan, inventory);
    let post: PostText | null = null;
    try {
      post = await deps.writing.writePost({ draft, facts, inventory, usedAssetIds: used.map((u) => u.asset.id) }, ctx);
      await keepText('post_text', post);
    } catch (error) {
      await flag('story', `The post text failed (${errorText(error)}); the reel is delivered without it.`);
    }
    await settle('post text');
    try {
      await deps.harvest.recordUses(
        db,
        job.id,
        used.map((u) => ({ assetKey: assetKey(u.asset, job.id), purpose: `frame ${u.frame.n}: ${u.frame.purpose}`, characterImage: u.asset.character_image || isLogo(u.asset) })),
      );
    } catch (error) {
      await flag('harvest', `Recording which pictures this reel used failed (${errorText(error)}); the 20-day rule won't see them.`);
    }
    const { rows: unknownParts } = await db.query<{ component: string }>(
      'SELECT DISTINCT component FROM reel_ai_drama.cost_events WHERE job_id = $1 AND usd_known = false ORDER BY component',
      [job.id],
    );
    const { rows: flagRows } = await db.query<{ flags: unknown }>('SELECT flags FROM reel_ai_drama.jobs WHERE id = $1', [job.id]);
    const report: DeliveryReport = {
      job_id: job.id,
      video: videoKey,
      contact_sheet: sheetKey,
      seconds: deps.render.videoSeconds ? await deps.render.videoSeconds(video).catch(() => null) : null,
      usd: await spendFor(db, { jobId: job.id }),
      usd_unknown_parts: unknownParts.map((r) => r.component),
      flags: (typeof flagRows[0]?.flags === 'string' ? JSON.parse(flagRows[0].flags as string) : flagRows[0]?.flags ?? []) as JobFlag[],
      post,
    };
    await keepText('delivery_report', report);
    await keepStepLog();
    await finishJob(db, job.id, { status: 'ok' });
    log('job_ok', { jobId: job.id, usd: report.usd, flags: report.flags.length });
    return { status: 'ok' };
  } catch (error) {
    if (error instanceof Killed) {
      // MD-31: the story dies before production spend; the next story in the pool takes its slot.
      await finishJob(db, job.id, { status: 'killed', killReason: error.reason, error: error.detail });
      log('job_killed', { jobId: job.id, reason: error.reason, detail: error.detail });
      let nextJobId: string | null = null;
      // Only the automatic schedule refills its slot; a click was a request for that one story.
      if (job.trigger === 'auto') try {
        const next = await deps.pool.nextForProduction(db, settings, now());
        if (next) {
          // The night's replacement obeys the day's render and spend caps like any request (HUB-WIRING-CONTRACT.md §4.3).
          const { requestDramaJob, nyDateOf } = await import('@/lib/reel-ai-drama/requests');
          const req = await requestDramaJob(db, { pitchId: next.id, by: 'night', trigger: 'auto', nightDate: nyDateOf(now()), now: now() });
          if (req.ok) nextJobId = req.jobId;
          log('next_pitch', { jobId: job.id, pitchId: next.id, request: req });
        }
      } catch (e) {
        log('next_pitch_failed', { jobId: job.id, error: errorText(e) });
      }
      return { status: 'killed', killReason: error.reason, nextJobId };
    }
    const capped = error instanceof ProductionFailure && error.capped;
    const message = errorText(error);
    const kind = capped ? 'story' : failureClass(message);
    // However bad things are, the job's end gets recorded as far as it can be, and the caller gets the reason.
    try {
      if (capped) await addFlag(db, job.id, { check: 'cost', detail: message, at: now().toISOString() });
      await keepStepLog({ failure: { class: kind, error: message, full: errorFull(error) } });
      await finishJob(db, job.id, { status: 'failed', error: message, capped });
    } catch (recording) {
      log('job_failure_not_recorded', { jobId: job.id, error: errorText(recording) });
    }
    log('job_failed', { jobId: job.id, error: message, capped, failureClass: kind });
    return { status: 'failed', error: message, capped, failureClass: kind };
  }
}

const errorText = errorReason;

/** The sound designer's cues written to the project (CUES_FILE), or null when there is none. */
function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Every frame the storyboard voices has its audio in audio_meta.json, with a duration and a non-empty file. */
function voicedOnDisk(projectDir: string, storyboard: string): boolean {
  let voices: { frame: number; path?: string; duration_s?: number }[];
  try {
    voices = (JSON.parse(fs.readFileSync(path.join(projectDir, 'audio_meta.json'), 'utf8')) as { voices?: typeof voices }).voices ?? [];
  } catch {
    return false;
  }
  const spoken = [...frameVoices(storyboard)].filter(([, text]) => text);
  if (!spoken.length) return false;
  return spoken.every(([n]) => {
    const v = voices.find((x) => Number(x.frame) === n);
    const file = v?.path ? path.join(projectDir, v.path) : null;
    return Boolean(v && (v.duration_s ?? 0) > 0 && file && fs.existsSync(file) && fs.statSync(file).size > 0);
  });
}

/** Where a compile records what it was built from (plan, inventory, voice timing, storyboard, sound cues). */
export const COMPILE_FINGERPRINT = 'compiled-from.json';
function fingerprint(projectDir: string, plan: DirectorPlan): string {
  const h = createHash('sha256');
  for (const part of [JSON.stringify(plan), readText(path.join(projectDir, 'audio_meta.json')) ?? '', readText(path.join(projectDir, 'STORYBOARD.md')) ?? '', readText(path.join(projectDir, CUES_FILE)) ?? '']) h.update(part).update('\0');
  return h.digest('hex');
}
function writeFingerprint(projectDir: string, key: string): void {
  fs.writeFileSync(path.join(projectDir, COMPILE_FINGERPRINT), `${JSON.stringify({ key })}\n`);
}
function compiledCurrent(projectDir: string, key: string, planAt: Date | null): boolean {
  const frames = path.join(projectDir, 'assets', 'frames');
  const files = fs.existsSync(frames) ? fs.readdirSync(frames).filter((f) => f.endsWith('.js')) : [];
  if (!files.length || !fs.existsSync(path.join(projectDir, 'index.html'))) return false;
  const kept = readText(path.join(projectDir, COMPILE_FINGERPRINT));
  if (kept !== null) {
    try {
      return (JSON.parse(kept) as { key?: string }).key === key;
    } catch {
      return false;
    }
  }
  // Before fingerprints: every frame compiled after the plan it shows was kept.
  return planAt !== null && files.every((f) => fs.statSync(path.join(frames, f)).mtimeMs >= planAt.getTime());
}

/** The newest file's time under these paths (recursive); 0 when none exist. */
function newestMtime(paths: string[]): number {
  let newest = 0;
  const walk = (p: string) => {
    if (!fs.existsSync(p)) return;
    const st = fs.statSync(p);
    if (st.isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e));
    else newest = Math.max(newest, st.mtimeMs);
  };
  for (const p of paths) walk(p);
  return newest;
}
/** The rendered reel, when it exists, isn't empty, and is newer than every compiled input it was rendered from; else null. */
function renderedCurrent(projectDir: string): string | null {
  const video = path.join(projectDir, 'renders', 'video.mp4');
  if (!fs.existsSync(video) || fs.statSync(video).size === 0) return null;
  const inputs = ['index.html', 'compositions', path.join('assets', 'frames'), path.join('assets', 'custom'), path.join('assets', 'voice'), 'audio_meta.json', CUES_FILE, TOUCHES_FILE, COMPILE_FINGERPRINT].map((p) => path.join(projectDir, p));
  return fs.statSync(video).mtimeMs > newestMtime(inputs) ? video : null;
}

function readTouches(projectDir: string): Touches {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, TOUCHES_FILE), 'utf8')) as Touches;
  } catch {
    return NO_TOUCHES;
  }
}

function readCues(projectDir: string): SoundCues | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, CUES_FILE), 'utf8')) as SoundCues;
  } catch {
    return null;
  }
}
const cueCount = (c: SoundCues | null | undefined) => (c ? (c.music?.length ?? 0) + (c.stingers?.length ?? 0) + (c.ambience?.length ?? 0) : 0);

/** The kit's caption transcript beside the contact sheet when it wrote one, else the script's words. */
/** How long the opening line is voiced, from its timing file; null when there is none. */
function openingLineSeconds(projectDir: string, draft: WriterDraft): number | null {
  try {
    const t = JSON.parse(fs.readFileSync(path.join(projectDir, 'assets', 'timing', `${draft.hook.line_id}.json`), 'utf8')) as { duration?: unknown };
    return typeof t.duration === 'number' && Number.isFinite(t.duration) ? t.duration : null;
  } catch {
    return null;
  }
}

function captionsFor(sheet: string, draft: WriterDraft, plan: DirectorPlan): string {
  for (const file of [sheet.replace(/\.[a-z0-9]+$/i, '.txt'), path.join(path.dirname(sheet), 'captions.txt')]) {
    if (file !== sheet && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  }
  return captionsText(draft, plan);
}
