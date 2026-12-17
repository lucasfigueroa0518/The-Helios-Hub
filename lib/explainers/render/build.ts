/**
 * The build, run by code (cost fix 1, 2026-10-28; settings.build_runner 'code', the default).
 *
 * Session B used to be a Sonnet orchestrator that ran the faceless-explainer workflow's Steps 3.1, 5
 * and 6 (explainers/skill-overrides/faceless-explainer/SKILL.md) as an agent: about 40% of a reel's
 * spend, for work that is all mechanical. This runs the same commands in the same order, dispatches
 * the same builders (each its own agent session, as the main thread: SCENE_BUILDER_AGENT,
 * frame-worker-scene, frame-worker-tech) with the same messages, and gives every check the same one
 * fix round. Everything fails open: what is left is in `notes` (session B's "last message"), and the
 * job's collect pass turns every check's leftovers into the same reel warnings as before.
 *
 * The only differences from the orchestrator: a builder's role file and packet are inlined in its
 * message (identical content, no Read), and the builders' world requests come back as a fixed line
 * (`WORLD REQUEST: …`, frame-worker.md § Acting) that code parses.
 */
import { RUN_HANG_BACKSTOP_MS } from '@/lib/content-runs/hang-guard';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  frameWorkerForLook,
  SCENE_BUILDER_AGENT,
  SCENE_FRAME_WORKER_AGENT,
  storyboardLooks,
  TECH_FRAME_WORKER_AGENT,
  type SessionResult,
} from '@/lib/explainers/render/agent';
import { BUILDER_COMMANDS_LINE } from '@/lib/explainers/render/policy';
import { HYPERFRAMES_BIN } from '@/lib/explainers/render/workspace';
import type { LintViolation } from '@/lib/explainers/types';
import { blockingFor } from '../../../explainers/world-kit/blocking.js';
import { resolveScore, scoreMarkdown } from '../../../explainers/world-kit/hook-plan.mjs';
import type { HookFacts, RawHookScore } from '@/lib/explainers/hook/planner';
import { projectFrames, writeCloseLine } from '../../../explainers/world-kit/frames.mjs';

export type BuilderAgent = typeof SCENE_BUILDER_AGENT | typeof SCENE_FRAME_WORKER_AGENT | typeof TECH_FRAME_WORKER_AGENT;
export type CmdResult = { status: number | null; stdout: string; stderr: string };
/** Runs one command from the project root: `node <script> …args` or `hyperframes …args`. */
export type Exec = (program: 'node' | 'hyperframes', args: string[], timeoutMs?: number) => CmdResult;

export type BuildDeps = {
  projectDir: string;
  /** The voice the narration must use ($HELIOS_VOICE_ID); empty stops the build, as the workflow says. */
  voiceId: string;
  /** One builder session (the caller picks its model and records its cost); null when it threw. `label` names the round (`frame:checks:05-payoff`, `scene-builder:fix`, `repair:05-payoff`) for session B telemetry. */
  /** `head` (dispatchHead) goes first in the builder's message, before anything the caller adds in front of `prompt`. */
  dispatch: (agent: BuilderAgent, prompt: string, label?: string, head?: string) => Promise<SessionResult | null>;
  /** True once the job's spend cap is reached: no more dispatches. */
  overCap: () => boolean;
  log: (event: string, data?: Record<string, unknown>) => void;
  exec?: Exec;
  /** A resumed build (RESUME_PROMPT): keep what is on disk, do only what is missing. */
  resume?: { note?: string };
  /** The hook director (lib/explainers/hook/planner.ts): frame 2's score, before its builder runs
   *  (the caller picks the model and records the cost). Absent or null: frame 2 is scored from its
   *  own events, as every other frame is. */
  planHook?: (facts: HookFacts) => Promise<RawHookScore | null>;
};

/** The frame that opens on the definition: the hook director scores it. */
export const HOOK_FRAME = 2;

/**
 * What the hook director reads about frame 2: the term, the definition line, its paced words
 * (assets/timing/<id>.json, frame-relative seconds) and the frame's storyboard block. Null when the
 * frame has no timing yet.
 */
export function hookFacts(projectDir: string, id: string): HookFacts | null {
  const timingFile = path.join(projectDir, 'assets', 'timing', `${id}.json`);
  if (!fs.existsSync(timingFile)) return null;
  const timing = JSON.parse(fs.readFileSync(timingFile, 'utf8')) as { duration?: number; words?: { text: string; start: number; end: number }[] };
  const words = (timing.words ?? []).map((w) => ({ text: w.text, start: w.start, end: w.end }));
  if (!words.length || !Number.isFinite(timing.duration)) return null;
  const board = fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8');
  const block = new RegExp(`## Frame ${HOOK_FRAME}\\b[\\s\\S]*?(?=\\n## Frame |$)`).exec(board)?.[0] ?? '';
  const term = (/^term:\s*(.+)$/m.exec(board)?.[1] ?? '').trim();
  const line = /voiceover:\s*"([^"]+)"/.exec(block)?.[1] ?? words.map((w) => w.text).join(' ');
  const frameBrief = block.split('\n').filter((l) => /^\s*-\s*(scene|shots|ground|look)|^\s{2,}-/.test(l)).join('\n');
  return { term, line, words, frameBrief, dur: timing.duration! };
}

/** Frame 2's score from the director, resolved by code's hard rules and written where the builder
 *  (<id>.score.md, builderMessage) and the layer (<id>.score.json, layer.mjs) read it. */
export function writeHookScore(projectDir: string, id: string, raw: RawHookScore, facts: HookFacts): string[] {
  const { score, problems } = resolveScore(raw, { words: facts.words, dur: facts.dur });
  const frames = path.join(projectDir, 'assets', 'frames');
  fs.mkdirSync(frames, { recursive: true });
  fs.writeFileSync(path.join(frames, `${id}.score.json`), `${JSON.stringify(score, null, 1)}\n`);
  fs.writeFileSync(path.join(frames, `${id}.score.md`), `${scoreMarkdown(score)}\n`);
  return problems;
}

export type BuildOutcome = { capped: boolean; stopped: boolean; notes: string[]; dispatches: number };

const SKILL_SCRIPTS = path.join('.claude', 'skills', 'faceless-explainer', 'scripts');
const PACKETS = path.join('.hyperframes', 'frame-packets');
/** Frames code builds itself (the opener on its AI 101 card, frame 1, hx-6; the hand-off, frame 3;
 *  the close, frame 8): never dispatched. */
const CODE_FRAMES = new Set([1, 3, 8]);
/** The frames a builder writes. */
export const BUILDER_FRAMES = [2, 4, 5, 6, 7] as const;
/** "When a frame has several dropped events": two or more (what the orchestrator acted on). */
export const DROPPED_EVENTS_THRESHOLD = 2;

export const SCENE_BUILDER_MESSAGE = "Build the reel's world. Read .claude/skills/helios-explainer-director/scene-builder.md and follow it. Final report: 10 lines max.";
const SCENE_BUILDER_ROLE = path.join('.claude', 'skills', 'helios-explainer-director', 'scene-builder.md');
const SCENE_REPORT = 'Final report: 10 lines max.';

const readOrNull = (projectDir: string, rel: string): string | null => {
  try {
    return fs.readFileSync(path.join(projectDir, rel), 'utf8').trim();
  } catch {
    return null;
  }
};

/**
 * The scene builder's message: its role file inline (it always read it first, render cost lever 3), then
 * the task. Without the role file, SCENE_BUILDER_MESSAGE by path (fail open).
 */
export function sceneBuilderMessage(projectDir: string, task = ''): string {
  const role = readOrNull(projectDir, SCENE_BUILDER_ROLE);
  if (role === null) return task ? `${SCENE_BUILDER_MESSAGE.replace(` ${SCENE_REPORT}`, '')} ${task}\n${SCENE_REPORT}` : SCENE_BUILDER_MESSAGE;
  return [
    `Build the reel's world. Your role file (${SCENE_BUILDER_ROLE}) is below, complete: never Read it. Follow it.`,
    '',
    `<role_file path="${SCENE_BUILDER_ROLE}">`,
    role,
    '</role_file>',
    '',
    ...(task ? [task] : []),
    SCENE_REPORT,
  ].join('\n');
}

/** The script that writes the builders' card from the kit's source (and world.js), in the job's kit. */
const CARD_SCRIPT = path.join('assets', 'kit', 'kit-card.mjs');
const WORLD_FILE = path.join('assets', 'world', 'world.js');
const cards = new Map<string, string>();

/**
 * The builders' card (render cost lever 1, render-cost-study.md § 5): kit-card.mjs's signature lines
 * for the kit names builders looked up most, the check limits, and, with `world`, a digest of
 * world.js's exports. Generated from source at dispatch time and kept until world.js changes; '' when
 * the job's kit has no card script or it fails (fail open).
 */
export function builderCard(projectDir: string, world: boolean): string {
  if (!fs.existsSync(path.join(projectDir, CARD_SCRIPT))) return '';
  let stamp = 'kit';
  if (world) {
    try {
      stamp = String(fs.statSync(path.join(projectDir, WORLD_FILE)).mtimeMs);
    } catch {
      world = false;
    }
  }
  const key = `${path.resolve(projectDir)}|${stamp}`;
  const hit = cards.get(key);
  if (hit !== undefined) return hit;
  const res = spawnSync(process.execPath, [CARD_SCRIPT, ...(world ? ['--world', WORLD_FILE] : [])], { cwd: projectDir, encoding: 'utf8', timeout: 60_000 });
  const card = res.status === 0 ? (res.stdout ?? '').trim() : '';
  cards.set(key, card);
  return card;
}

/**
 * What goes first in every builder dispatch: the commands its Bash may run (policy.ts, lever 3), then
 * the card (lever 1). Frame builders' card carries the world digest; the scene builder writes the world.
 */
export function dispatchHead(projectDir: string, agent: BuilderAgent): string {
  const card = builderCard(projectDir, agent !== SCENE_BUILDER_AGENT);
  const parts = [BUILDER_COMMANDS_LINE, ''];
  if (card) {
    parts.push(
      '<card>',
      'Generated from source: the answers builders looked up most. Use it before you Grep or Read; when you still need to look something up, make every Read and Grep that lookup takes in one turn.',
      '',
      card,
      '</card>',
      '',
    );
  }
  return `${parts.join('\n')}\n`;
}
const FRAME_REPORT = 'Final report: 8 lines max, including anything you could not fix.';
/** The fixed line a builder ends its report with to ask for a pose, a state or a view (frame-worker.md § Acting). */
export const WORLD_REQUEST = /^\s*[-*]?\s*`?WORLD REQUEST:\s*(.+?)`?\s*$/gim;

/** The default command runner: node scripts with this Node, hyperframes from the pinned CLI. */
export function defaultExec(projectDir: string, env: Record<string, string>): Exec {
  return (program, args, timeoutMs = RUN_HANG_BACKSTOP_MS) => {
    const bin = program === 'node' ? process.execPath : HYPERFRAMES_BIN;
    const res = spawnSync(bin, args, { cwd: projectDir, env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
    return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? (res.error ? String(res.error) : '') };
  };
}

/** The JSON a kit script printed (its last JSON object), or null. */
export function jsonOut(stdout: string): Record<string, unknown> | null {
  const text = stdout.trim();
  if (!text) return null;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    const start = text.indexOf('{');
    if (start < 0) return null;
    try {
      return JSON.parse(text.slice(start)) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}
const okOf = (r: CmdResult) => r.status === 0 && jsonOut(r.stdout)?.ok !== false;
const tail = (r: CmdResult) => (r.stderr || r.stdout || '').trim().slice(-600);
const errorsOf = (r: CmdResult): string[] => {
  const j = jsonOut(r.stdout);
  if (j && Array.isArray(j.errors)) return j.errors.map(String);
  return r.status === 0 ? [] : [tail(r) || `exited ${r.status}`];
};

/** The number a frame id, file or message starts with (`05-payoff`, `compositions/frames/05-payoff.html`), or null. */
/**
 * The SCRIPT.md lines (by frame) with no voice in audio_meta.json. A line the voice engine omitted
 * (a failed TTS call) once shipped its frame silent and caption-less (2026-11-28); the build fills
 * these once and stops if any is still missing.
 */
export function unvoicedFrames(projectDir: string): number[] {
  const read = (f: string) => (fs.existsSync(path.join(projectDir, f)) ? fs.readFileSync(path.join(projectDir, f), 'utf8') : '');
  const lines = new Set<number>();
  let frame: number | null = null;
  for (const line of read('SCRIPT.md').split('\n')) {
    const h = /^#{2,3}\s+.*?\(frame\s+(\d+)\)/i.exec(line);
    if (h) {
      frame = Number(h[1]);
      continue;
    }
    if (/^#/.test(line)) frame = null;
    else if (frame != null && line.trim() && !/^\s*\*\*/.test(line)) lines.add(frame);
  }
  let voiced = new Set<number>();
  try {
    const meta = JSON.parse(read('audio_meta.json') || '{}') as { voices?: { frame?: number; duration_s?: number }[] };
    voiced = new Set((meta.voices ?? []).filter((v) => Number(v.duration_s) > 0).map((v) => Number(v.frame)));
  } catch {
    // An unreadable audio_meta.json voices nothing.
  }
  return [...lines].filter((n) => !voiced.has(n)).sort((a, b) => a - b);
}

export function frameNumberOf(text: string): number | null {
  const m = /(?:^|[\s/"'(#])f?0?(\d)-[a-z]/i.exec(text) ?? /^0?(\d)-/.exec(text);
  return m ? Number(m[1]) : null;
}

/** Errors grouped by frame number (an error naming no frame is under 0). */
export function byFrame(errors: string[]): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const e of errors) {
    const n = frameNumberOf(e) ?? 0;
    out.set(n, [...(out.get(n) ?? []), e]);
  }
  return out;
}

/** A build-check message without its numbers: times and places shift when a frame is edited. */
const errorKey = (e: string) => e.replace(/-?\d+(?:\.\d+)?/g, '#');

/** The errors in `after` that `before` did not have (by errorKey, counted). */
export function addedErrors(before: readonly string[], after: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const e of before) left.set(errorKey(e), (left.get(errorKey(e)) ?? 0) + 1);
  return after.filter((e) => {
    const k = errorKey(e);
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    return n === 0;
  });
}

/** A composition error (bounds.mjs overlay): something laid over a camera picture, its subject or a face. */
const COMPOSITION = /of the shot's subject .*: set the camera picture and the flat side in panes|nothing is laid over a face|drawn in screen space over the lens picture/;
/** A glitch error a fix may never add: a cut, continuity across a cut, a thing vanishing, a layer flicker. */
const GLITCH = /(?:^|: )(?:cut|continuity): |\bvanishes at\b|their layer flickers/;
export const isCompositionError = (e: string) => COMPOSITION.test(e);
export const isGlitchError = (e: string) => GLITCH.test(e);

/** A fix that recomposes the frame (Lucas, 2026-12-02, "Keep composition fixes"): it clears at least
 *  half of the frame's composition errors and adds no composition error and no glitch. It may add
 *  craft errors (fill, framing, crowding); the next round fixes those and what composition is left. */
export function compositionFixed(before: readonly string[], after: readonly string[]): boolean {
  const had = before.filter(isCompositionError).length;
  const left = after.filter(isCompositionError).length;
  if (!had || left * 2 > had) return false;
  const added = addedErrors(before, after);
  return !added.some(isCompositionError) && !added.some(isGlitchError);
}

/** Keep a builder's fix only when it clears at least one error and adds none (2026-12-02), or when it
 *  recomposes the frame (compositionFixed). */
export function fixKept(before: readonly string[], after: readonly string[]): boolean {
  return (addedErrors(before, after).length === 0 && after.length < before.length) || compositionFixed(before, after);
}

/** Tries a builder gets to fix its build-check errors: the first, and one more told what it broke. */
export const FIX_ATTEMPTS = 2;

/** A frame's own files (module, events, props) as they are now; restoreFrame puts them back. */
export function snapshotFrame(projectDir: string, id: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const ext of ['.js', '.events.json', '.props.js']) {
    const file = path.join(projectDir, 'assets', 'frames', `${id}${ext}`);
    out.set(file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
  }
  return out;
}

export function restoreFrame(projectDir: string, snapshot: Map<string, string | null>): void {
  for (const [file, text] of snapshot) {
    if (text === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, text);
  }
}

/** try.mjs's errors as lines (its problems when it printed them, else its errors). */
export function tryErrors(r: CmdResult): string[] {
  const j = jsonOut(r.stdout);
  if (j && Array.isArray(j.problems) && j.problems.length) {
    return j.problems.map((p) => {
      const x = (p ?? {}) as { frame?: unknown; message?: unknown };
      return `${x.frame ? `${String(x.frame)}: ` : ''}${String(x.message ?? '')}`;
    });
  }
  return errorsOf(r);
}

/** The world requests in a builder's report (WORLD_REQUEST lines). */
export function worldRequests(report: string): string[] {
  return [...report.matchAll(WORLD_REQUEST)].map((m) => m[1].trim()).filter(Boolean);
}

/** The frame ids by number, from the packets frame-packets.mjs wrote (`02-define.md` → 2: '02-define'). */
export function packetIds(projectDir: string): Map<number, string> {
  const dir = path.join(projectDir, PACKETS);
  const ids = new Map<number, string>();
  if (!fs.existsSync(dir)) return ids;
  for (const f of fs.readdirSync(dir).sort()) {
    const m = /^(\d+)-[^.]+\.md$/.exec(f);
    if (m && !ids.has(Number(m[1]))) ids.set(Number(m[1]), f.replace(/\.md$/, ''));
  }
  return ids;
}

/** A frame's own module id: frame 1's builder writes the hook (01-hook.js); code owns 01-opener.js. */
export const moduleId = (n: number, id: string) => (n === 1 ? '01-hook' : id);

/** A frame's slice of assets/world/blocking.json (the scene builder's), as JSON text; null when there is none. */
export function blockingSlice(projectDir: string, id: string): string | null {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(projectDir, 'assets', 'world', 'blocking.json'), 'utf8'));
    const slice = blockingFor(all, id);
    return Object.keys(slice).length ? JSON.stringify(slice, null, 1) : null;
  } catch {
    return null;
  }
}

/** A `## <heading>` block of STORYBOARD.md (heading line included), or null. */
export function storyboardSection(storyboard: string, heading: string): string | null {
  const lines = storyboard.split('\n');
  const at = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\s*$`, 'i').test(l));
  if (at < 0) return null;
  let end = lines.findIndex((l, i) => i > at && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(at, end).join('\n').trim();
}

/**
 * The message a frame builder gets: its role file and packet inline (identical content, no Read), the
 * files its role file has it read first (STORYBOARD.md's ## Visual arc and ## Anchor scene, its timing
 * file, identity.js: render cost levers 1 and 3), its blocking, then the task. What is missing is left to
 * the role file's own reading list.
 */
export function builderMessage(projectDir: string, id: string, task = ''): string {
  const role = readOrNull(projectDir, path.join(PACKETS, '_role.md'));
  const packet = readOrNull(projectDir, path.join(PACKETS, `${id}.md`));
  const blocking = blockingSlice(projectDir, id);
  if (role === null || packet === null) {
    // fail open: the orchestrator's message, by path
    return [`Read .hyperframes/frame-packets/_role.md and your packet .hyperframes/frame-packets/${id}.md, and follow them.`, task, FRAME_REPORT].filter(Boolean).join(' ');
  }
  const board = readOrNull(projectDir, 'STORYBOARD.md') ?? '';
  const arc = [storyboardSection(board, 'Visual arc'), storyboardSection(board, 'Anchor scene')].filter((x): x is string => Boolean(x));
  const timingRel = `assets/timing/${id}.json`;
  const timing = readOrNull(projectDir, timingRel);
  const identity = readOrNull(projectDir, 'assets/world/identity.js');
  // the definition hook's score (hook-plan.mjs), when code scored this frame (frame.md § The hook score)
  const scoreRel = `assets/frames/${id}.score.md`;
  const score = readOrNull(projectDir, scoreRel);
  const inline = [
    `your role file (.hyperframes/frame-packets/_role.md)`,
    `your packet (.hyperframes/frame-packets/${id}.md)`,
    ...(arc.length ? [`STORYBOARD.md's ${arc.map((a) => a.split('\n')[0].replace(/^##\s+/, '## ')).join(' and ')}`] : []),
    ...(timing !== null ? [`your timing file (${timingRel})`] : []),
    ...(identity !== null ? ['assets/world/identity.js'] : []),
    ...(score !== null ? [`your hook score (${scoreRel})`] : []),
  ];
  const named = inline.length > 2 ? `${inline.slice(0, -1).join(', ')} and ${inline[inline.length - 1]}` : inline.join(' and ');
  return [
    `${named[0].toUpperCase()}${named.slice(1)} are below, complete: never Read them. Follow them.`,
    '',
    '<role_file path=".hyperframes/frame-packets/_role.md">',
    role,
    '</role_file>',
    '',
    `<packet path=".hyperframes/frame-packets/${id}.md">`,
    packet,
    '</packet>',
    '',
    ...(arc.length ? ['<storyboard path="STORYBOARD.md">', arc.join('\n\n'), '</storyboard>', ''] : []),
    ...(timing !== null ? [`<timing path="${timingRel}">`, timing, '</timing>', ''] : []),
    ...(identity !== null ? ['<identity path="assets/world/identity.js">', identity, '</identity>', ''] : []),
    ...(blocking ? [`<blocking path="assets/world/blocking.json" frame="${id}">`, blocking, '</blocking>', ''] : []),
    ...(score !== null ? [`<hook_score path="${scoreRel}">`, score, '</hook_score>', ''] : []),
    [task, FRAME_REPORT].filter(Boolean).join(' '),
  ].join('\n');
}

const list = (errors: string[]) => errors.map((e) => `- ${e}`).join('\n');

/** Every frame number whose module and events file exist. */
function moduleReady(projectDir: string, n: number, id: string): boolean {
  const base = path.join(projectDir, 'assets', 'frames', moduleId(n, id));
  return fs.existsSync(`${base}.js`) && fs.existsSync(`${base}.events.json`);
}

/** Frames named stale in a resume note: ids (`05-payoff`) or `frame 5`. */
export function staleFrames(note: string | undefined): Set<number> {
  const out = new Set<number>();
  for (const m of (note ?? '').matchAll(/\b0?([1-8])-[a-z][a-z0-9-]*/gi)) out.add(Number(m[1]));
  for (const m of (note ?? '').matchAll(/\bframes?\s+((?:\d\s*(?:,|and|&)?\s*)+)/gi)) for (const d of m[1].match(/\d/g) ?? []) out.add(Number(d));
  return out;
}

/** Mark each mounted frame `animated` in STORYBOARD.md (its `- status:` line). */
export function markAnimated(projectDir: string, ids: Map<number, string>): number[] {
  const file = path.join(projectDir, 'STORYBOARD.md');
  if (!fs.existsSync(file)) return [];
  const mounted = new Set([...ids].filter(([, id]) => fs.existsSync(path.join(projectDir, 'compositions', 'frames', `${id}.html`))).map(([n]) => n));
  let frame: number | null = null;
  const marked: number[] = [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').map((line) => {
    const head = /^##\s+Frame\s+(\d+)\b/i.exec(line);
    if (head) frame = Number(head[1]);
    else if (/^##\s/.test(line)) frame = null;
    if (frame !== null && mounted.has(frame) && /^\s*-\s*status:\s*(?!animated\b)\S/.test(line)) {
      marked.push(frame);
      return line.replace(/status:\s*\S+/, 'status: animated');
    }
    return line;
  });
  fs.writeFileSync(file, lines.join('\n'));
  return marked;
}

/**
 * The finalize checks' failures that name a frame element, by frame number: `hyperframes lint --json`
 * findings and `hyperframes check --json` issues with severity error. A caption word's
 * text_box_overflow (#caption-word-*) is the known false positive and is never acted on.
 */
export function finalizeFailures(lintOut: string, checkOut: string): Map<number, string[]> {
  const found: string[] = [];
  const walk = (v: unknown, depth = 0) => {
    if (!v || typeof v !== 'object' || depth > 8) return;
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    if (o.severity === 'error' && (o.message || o.code || o.rule)) {
      const text = JSON.stringify(o);
      if (/caption-word-/.test(text) && /text_box_overflow/.test(text)) return;
      found.push(`${String(o.code ?? o.rule ?? 'error')}: ${String(o.message ?? '')}${o.selector ? ` (${String(o.selector)})` : ''}${o.file ? ` [${String(o.file)}]` : ''}`);
      return;
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(jsonOut(lintOut));
  walk(jsonOut(checkOut));
  const out = byFrame(found);
  out.delete(0);
  return out;
}

/** Run Steps 3.1–6 (audio through finalize) as code. Never throws on a check; only the caller's cap stops dispatches. */
export async function runBuild(deps: BuildDeps): Promise<BuildOutcome> {
  const { projectDir, log } = deps;
  const exec = deps.exec ?? defaultExec(projectDir, process.env as Record<string, string>);
  const notes: string[] = [];
  const outcome: BuildOutcome = { capped: false, stopped: false, notes, dispatches: 0 };
  const node = (script: string, args: string[] = [], timeoutMs?: number) => {
    const r = exec('node', [script, ...args], timeoutMs);
    log('build_step', { step: [path.basename(script), ...args.filter((a) => !a.startsWith('./') && !a.startsWith('--'))].join(' '), status: r.status });
    return r;
  };
  const skill = (name: string) => path.join(SKILL_SCRIPTS, name);
  const kit = (name: string) => path.join('assets', 'kit', name);
  const resuming = Boolean(deps.resume);

  const dispatch = async (agent: BuilderAgent, prompt: string, label: string): Promise<SessionResult | null> => {
    if (deps.overCap()) {
      outcome.capped = true;
      log('build_dispatch_skipped', { label, reason: 'spend cap' });
      return null;
    }
    outcome.dispatches++;
    log('build_dispatch', { agent, label });
    try {
      const r = await deps.dispatch(agent, prompt, label, dispatchHead(projectDir, agent));
      if (r?.capped) outcome.capped = true;
      return r;
    } catch (error) {
      log('build_dispatch_failed', { label, error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  };

  // ── Step 3.1: audio ───────────────────────────────────────────────────────────────────────────
  const metaFile = path.join(projectDir, 'audio_meta.json');
  if (!(resuming && fs.existsSync(metaFile))) {
    if (!deps.voiceId.trim()) {
      notes.push('HELIOS_VOICE_ID is empty: the voice was not generated and the build stopped (never another voice).');
      log('build_stopped', { reason: 'no voice id' });
      outcome.stopped = true;
      return outcome;
    }
    // The close's call to action is code's line (assets/close.json): it is in SCRIPT.md before the
    // voice is made, so audio.mjs says it like any other line (job.ts assignCta wrote it already).
    const cta = writeCloseLine(projectDir);
    if (cta) log('build_close_line', { cta });
    const audio = node(skill('audio.mjs'), ['--script', './SCRIPT.md', '--storyboard', './STORYBOARD.md', '--hyperframes', '.', '--out', './audio_meta.json', '--voice', deps.voiceId], RUN_HANG_BACKSTOP_MS);
    if (audio.status !== 0 || !fs.existsSync(metaFile)) {
      notes.push(`audio.mjs failed, so nothing could be built: ${tail(audio)}`);
      log('build_stopped', { reason: 'audio failed' });
      outcome.stopped = true;
      return outcome;
    }
  }

  // Every SCRIPT.md line has its voice, resumed or not: a missing one is voiced once (--missing-only keeps
  // the rest), and the build stops if it is still missing, so a reel never ships a silent frame.
  let unvoiced = unvoicedFrames(projectDir);
  if (unvoiced.length && deps.voiceId.trim()) {
    log('voice_missing', { frames: unvoiced });
    const fill = node(skill('audio.mjs'), ['--missing-only', '--script', './SCRIPT.md', '--storyboard', './STORYBOARD.md', '--hyperframes', '.', '--out', './audio_meta.json', '--voice', deps.voiceId], RUN_HANG_BACKSTOP_MS);
    if (fill.status !== 0) notes.push(`audio.mjs --missing-only: ${tail(fill)}`);
    unvoiced = unvoicedFrames(projectDir);
  }
  if (unvoiced.length) {
    notes.push(`No voice for frame(s) ${unvoiced.join(', ')} after a second try: the build stopped, so the reel never ships a silent frame.`);
    log('build_stopped', { reason: 'voice missing', frames: unvoiced });
    outcome.stopped = true;
    return outcome;
  }

  // ── Step 5.1: durations, pacing, music, the opener's sound ───────────────────────────────────
  const storyboardNow = () => fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8');
  const needsSync = !resuming || storyboardNow().split(/^##\s+Frame\s+\d+/im).slice(1).some((block) => !/voice_end/.test(block));
  if (needsSync) {
    const sync = node(skill('audio.mjs'), ['sync-durations', '--audio-meta', './audio_meta.json', '--storyboard', './STORYBOARD.md']);
    if (sync.status !== 0) notes.push(`audio.mjs sync-durations: ${tail(sync)}`);
  }
  const pace = node(kit('pace.mjs'));
  if (!okOf(pace)) notes.push(`pace.mjs did not print "ok": true: ${errorsOf(pace).join('; ') || tail(pace)}`);
  if (!(resuming && fs.existsSync(path.join(projectDir, 'assets', 'bgm', 'track.mp3')))) {
    let music = node(kit('music.mjs'));
    if (!okOf(music)) music = node(kit('music.mjs'));
    if (!okOf(music)) notes.push(`No music: music.mjs failed twice (${errorsOf(music).join('; ') || tail(music)}); the reel continues without it.`);
  }
  const opener = node(kit('opener-sfx.mjs'));
  if (!okOf(opener)) notes.push(`opener-sfx.mjs: ${errorsOf(opener).join('; ') || tail(opener)}`);

  // ── Step 5.2: packets ────────────────────────────────────────────────────────────────────────
  const packets = node(skill('frame-packets.mjs'), ['--project', '.', '--storyboard', './STORYBOARD.md']);
  if (packets.status !== 0) notes.push(`frame-packets.mjs: ${tail(packets)}`);
  const ids = packetIds(projectDir);

  // ── Step 5.3: the world first ────────────────────────────────────────────────────────────────
  const worldChecks = () => [...tryErrors(node(kit('try.mjs'), ['world'])), ...tryErrors(node(kit('try.mjs'), ['props']))];
  const keepWorld = resuming && fs.existsSync(path.join(projectDir, 'assets', 'world', 'world.js')) && worldChecks().length === 0;
  if (!keepWorld) {
    await dispatch(SCENE_BUILDER_AGENT, sceneBuilderMessage(projectDir), 'scene-builder');
    let left = worldChecks();
    if (left.length) {
      await dispatch(SCENE_BUILDER_AGENT, sceneBuilderMessage(projectDir, `The world checks (node assets/kit/try.mjs world, then props) still report these errors; fix each with the smallest edit in assets/world/, then hand back:\n${list(left)}`), 'scene-builder:fix');
      left = worldChecks();
      if (left.length) notes.push(`World checks left after the fix round:\n${list(left)}`);
    }
  }

  // ── Step 5.35: the hook director scores frame 2 (Explainers 5.0, 2026-12-17) ─────────────────
  const hookId = ids.get(HOOK_FRAME);
  if (deps.planHook && hookId && !(resuming && fs.existsSync(path.join(projectDir, 'assets', 'frames', `${hookId}.score.json`)))) {
    const facts = hookFacts(projectDir, hookId);
    if (!facts) notes.push(`Hook director: frame ${hookId} has no paced words yet; scored from its own events instead.`);
    else {
      try {
        const raw = await deps.planHook(facts);
        if (raw) {
          const problems = writeHookScore(projectDir, hookId, raw, facts);
          log('hook_score', { frame: hookId, problems });
          if (problems.length) notes.push(`Hook score problems code kept after the director's fix: ${problems.join('; ')}`);
        }
      } catch (e) {
        notes.push(`Hook director failed (${e instanceof Error ? e.message : String(e)}); frame ${hookId} is scored from its own events.`);
      }
    }
  }

  // ── Step 5.4: the frames, by look, in parallel ───────────────────────────────────────────────
  const looks = storyboardLooks(storyboardNow());
  const agentOf = (n: number): BuilderAgent => {
    const look = looks.get(n);
    return look ? frameWorkerForLook(look) : SCENE_FRAME_WORKER_AGENT;
  };
  const stale = staleFrames(deps.resume?.note);
  const frames = BUILDER_FRAMES.filter((n) => ids.has(n) && !CODE_FRAMES.has(n)).filter((n) => !resuming || stale.has(n) || !moduleReady(projectDir, n, ids.get(n)!));
  const reports = new Map<number, string>();
  const build = async (n: number, task = '', label = 'frame') => {
    const id = ids.get(n)!;
    const r = await dispatch(agentOf(n), builderMessage(projectDir, id, task), `${label}:${id}`);
    if (r?.lastText) reports.set(n, r.lastText);
    return r;
  };
  await Promise.all(frames.map((n) => build(n)));
  // a missing module or events file: that frame once more
  const missing = frames.filter((n) => !moduleReady(projectDir, n, ids.get(n)!));
  await Promise.all(missing.map((n) => build(n, `Your module assets/frames/${moduleId(n, ids.get(n)!)}.js or its events file is missing: write both.`, 'frame:missing')));
  for (const n of missing) if (!moduleReady(projectDir, n, ids.get(n)!)) notes.push(`Frame ${ids.get(n)}: its module or events file is still missing.`);

  // world requests: the scene builder once with all of them, the world check, then those builders again
  const requests = new Map<number, string[]>();
  for (const [n, report] of reports) {
    const asks = worldRequests(report);
    if (asks.length) requests.set(n, asks);
  }
  if (requests.size) {
    log('build_world_requests', { frames: [...requests.keys()] });
    const asked = [...requests].flatMap(([n, asks]) => asks.map((a) => `- ${ids.get(n)}: ${a}`)).join('\n');
    await dispatch(SCENE_BUILDER_AGENT, `The frame builders need these in the reel's world. Add each to assets/world/world.js (a pose, a state or a view), keeping everything that is there; read .claude/skills/helios-explainer-director/scene-builder.md only for what you need. Run your self-check, then hand back.\n${asked}\nFinal report: 10 lines max.`, 'scene-builder:requests');
    const left = tryErrors(node(kit('try.mjs'), ['world']));
    if (left.length) notes.push(`World check after the builders' requests:\n${list(left)}`);
    await Promise.all([...requests].map(([n, asks]) => build(n, `The scene builder added what you asked for to the world:\n${list(asks)}\nUse it in your frame, run your self-check, and hand back.`, 'frame:requests')));
  }

  // frame 3 (code's hand-off) again, now that frame 4 exists: its backdrop is frame 4's first shot
  const handoff = node(kit('pace.mjs'), ['handoff']);
  if (!okOf(handoff)) notes.push(`pace.mjs handoff: ${errorsOf(handoff).join('; ') || tail(handoff)}`);

  // ── Step 5.5: mount, try and bounds, one fix round ───────────────────────────────────────────
  const mountAll = () => {
    const m = node(kit('mount.mjs'));
    if (m.status !== 0) notes.push(`mount.mjs: ${errorsOf(m).join('; ') || tail(m)}`);
  };
  const buildChecks = () => ({ tried: byFrame(tryErrors(node(kit('try.mjs'), ['all']))), bounds: byFrame(errorsOf(node(kit('bounds.mjs'), ['all'], RUN_HANG_BACKSTOP_MS))) });
  mountAll();
  let checks = buildChecks();
  const failing = (c: typeof checks) => [...new Set([...c.tried.keys(), ...c.bounds.keys()])].filter((n) => n > 0);
  const fixable = failing(checks).filter((n) => ids.has(n) && !CODE_FRAMES.has(n));
  if (fixable.length) {
    // A fix is kept only when it clears an error and adds none (fixKept, 2026-12-02; before, only a
    // fix with more errors was undone, so a fix that traded one error for another shipped). An undone
    // fix gets one more try, told what it broke; that one is held to the same rule. A fix that recomposes
    // the frame (compositionFixed) is kept with the craft errors it added and gets one more round from there.
    const errs = (c: typeof checks, n: number) => [...(c.tried.get(n) ?? []), ...(c.bounds.get(n) ?? [])];
    const kept = new Map(fixable.map((n) => [n, snapshotFrame(projectDir, moduleId(n, ids.get(n)!))]));
    let todo = fixable;
    let broke = new Map<number, string[]>();
    const tries = new Map<number, number>();
    const recomposed = new Set<number>();
    for (let attempt = 1; todo.length; attempt += 1) {
      const before = checks;
      await Promise.all(
        todo.map((n) => {
          const t = before.tried.get(n) ?? [];
          const b = before.bounds.get(n) ?? [];
          const undone = broke.get(n);
          const retry = undone ? `\nYour last fix was undone and the frame is back as it was: it added these errors:\n${list(undone)}\nFind what causes each error below and change that, without adding these.` : '';
          return build(n, `Your module assets/frames/${moduleId(n, ids.get(n)!)}.js has these build-check errors left. Fix each with the smallest edit that removes its cause, run your self-check until these are gone and nothing new appears, and hand back.\ntry.mjs:\n${t.length ? list(t) : '- none'}\nbounds.mjs:\n${b.length ? list(b) : '- none'}${retry}`, 'frame:checks');
        }),
      );
      for (const n of todo) node(kit('mount.mjs'), [ids.get(n)!]);
      checks = buildChecks();
      for (const n of todo) tries.set(n, (tries.get(n) ?? 0) + 1);
      const undone = todo.filter((n) => !fixKept(errs(before, n), errs(checks, n)));
      const again = todo.filter((n) => !undone.includes(n) && !recomposed.has(n) && errs(checks, n).length > 0 && compositionFixed(errs(before, n), errs(checks, n)));
      for (const n of again) {
        recomposed.add(n);
        kept.set(n, snapshotFrame(projectDir, moduleId(n, ids.get(n)!)));
      }
      if (again.length) log('build_fix_recomposed', { attempt, frames: again.map((n) => ids.get(n)), before: again.map((n) => errs(before, n).length), after: again.map((n) => errs(checks, n).length) });
      broke = new Map(undone.map((n) => [n, addedErrors(errs(before, n), errs(checks, n))]));
      if (undone.length) {
        for (const n of undone) {
          restoreFrame(projectDir, kept.get(n)!);
          node(kit('mount.mjs'), [ids.get(n)!]);
        }
        log('build_fix_undone', { attempt, frames: undone.map((n) => ids.get(n)), before: undone.map((n) => errs(before, n).length), after: undone.map((n) => errs(checks, n).length), added: undone.map((n) => broke.get(n)!.length) });
        checks = buildChecks();
      }
      todo = [...undone, ...again].filter((n) => tries.get(n)! < FIX_ATTEMPTS + (recomposed.has(n) ? 1 : 0));
    }
  }
  for (const n of failing(checks)) notes.push(`Frame ${ids.get(n) ?? n}: build checks left:\n${list([...(checks.tried.get(n) ?? []), ...(checks.bounds.get(n) ?? [])])}`);
  for (const e of [...(checks.tried.get(0) ?? []), ...(checks.bounds.get(0) ?? [])]) notes.push(`Build check: ${e}`);

  // ── Step 5.6: sound, and the dropped-events round ────────────────────────────────────────────
  const sound = () => {
    const r = node(kit('sound.mjs'));
    const j = jsonOut(r.stdout);
    const dropped = Array.isArray(j?.dropped) ? (j!.dropped as { frame?: unknown; event?: { what?: unknown; kind?: unknown }; why?: unknown }[]) : [];
    const per = new Map<number, string[]>();
    for (const d of dropped) {
      const n = frameNumberOf(String(d.frame ?? ''));
      if (n) per.set(n, [...(per.get(n) ?? []), `${String(d.event?.what ?? d.event?.kind ?? 'event')} (${String(d.why ?? 'dropped')})`]);
    }
    if (!okOf(r)) notes.push(`sound.mjs did not print "ok": true: ${errorsOf(r).join('; ') || tail(r)}`);
    return per;
  };
  // the energy layer on every frame but the close (layer.mjs): the pictures' motion measured, each
  // frame's score and sounds written, the compositions mounted again with it. Before every sound pass:
  // the layer's sounds are mixed with the frames' own, and a rewritten events file moves its moments.
  const layer = () => {
    const m = node(kit('sync.mjs'));
    if (m.status !== 0) notes.push(`sync.mjs: ${errorsOf(m).join('; ') || tail(m)}`);
    const l = node(kit('layer.mjs'));
    if (l.status !== 0) notes.push(`layer.mjs: ${errorsOf(l).join('; ') || tail(l)}`);
    mountAll();
  };
  layer();
  let dropped = sound();
  const resound = [...dropped].filter(([n, ev]) => ev.length >= DROPPED_EVENTS_THRESHOLD && ids.has(n) && !CODE_FRAMES.has(n)).map(([n]) => n);
  if (resound.length) {
    await Promise.all(resound.map((n) => build(n, `Rewrite your events file assets/frames/${moduleId(n, ids.get(n)!)}.events.json: these events matched no sound:\n${list(dropped.get(n)!)}\nUse frame.md's foley words. Change nothing else.`, 'frame:sound')));
    layer();
    dropped = sound();
  }
  for (const [n, ev] of dropped) if (ev.length >= DROPPED_EVENTS_THRESHOLD) notes.push(`Frame ${ids.get(n) ?? n}: sound events still dropped: ${ev.join('; ')}`);

  // ── Step 5.7–5.8: captions, assemble; mark the frames animated ───────────────────────────────
  // The white gradient behind the captions, only where the picture clashes with them (Lucas 2026-11-17).
  const scrim = node(kit('caption-scrim.mjs'));
  if (scrim.status !== 0) notes.push(`caption-scrim.mjs: ${errorsOf(scrim).join('; ') || tail(scrim)}`);
  const captions = node(skill('captions.mjs'), ['build', '--storyboard', './STORYBOARD.md', '--audio-meta', './audio_meta.json', '--hyperframes', '.', '--out', './caption_groups.json']);
  if (captions.status !== 0) notes.push(`captions.mjs: ${tail(captions)}`);
  const assemble = () => {
    const a = node(skill('assemble-index.mjs'), ['--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
    if (a.status !== 0) notes.push(`assemble-index.mjs: ${tail(a)}`);
  };
  assemble();
  markAnimated(projectDir, ids);

  // ── Step 6: finalize ─────────────────────────────────────────────────────────────────────────
  const inject = node(skill('transitions.mjs'), ['inject', '--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
  if (inject.status !== 0) notes.push(`transitions.mjs inject: ${tail(inject)}`);
  const verify = node(skill('transitions.mjs'), ['verify', '--storyboard', './STORYBOARD.md', '--index', './index.html']);
  if (verify.status !== 0) notes.push(`transitions.mjs verify: ${tail(verify)}`);
  const finalize = () => {
    const lint = exec('hyperframes', ['lint', '--json']);
    const check = exec('hyperframes', ['check', '--json'], RUN_HANG_BACKSTOP_MS);
    log('build_step', { step: 'hyperframes lint+check', lint: lint.status, check: check.status });
    return finalizeFailures(lint.stdout, check.stdout);
  };
  let final = finalize();
  const refix = [...final.keys()].filter((n) => ids.has(n) && !CODE_FRAMES.has(n));
  if (refix.length) {
    await Promise.all(refix.map((n) => build(n, `HyperFrames' finalize checks report these failures on your frame's elements. Fix each with the smallest edit to assets/frames/${moduleId(n, ids.get(n)!)}.js, run your self-check, and hand back.\n${list(final.get(n)!)}`, 'frame:finalize')));
    layer();
    final = finalize();
  }
  for (const [n, errs] of final) notes.push(`Frame ${ids.get(n) ?? n}: finalize checks left:\n${list(errs)}`);
  log('build_done', { dispatches: outcome.dispatches, capped: outcome.capped, notes: notes.length });
  return outcome;
}

// ── Post-render net: 1–3 frame transients (2026-11-29, render review 3) ─────────────────────────
/** The scan's picture: the rendered video at this size, in grey levels (one byte a pixel). */
export const TRANSIENT_SCAN = { width: 108, height: 192, fps: 30 } as const;
/** A pixel changed when its grey level moves by more than this. */
const TRANSIENT_LEVEL = 24;
/** A jump: more than this share of the pixels changed from one frame to the next. */
const TRANSIENT_JUMP = 0.004;
/** The frames either side of a transient match: their change is under this share of the jump. */
const TRANSIENT_BRIDGE = 0.35;

export type Transient = { t: number; frame: number; len: number; jump: number; bridge: number };

/**
 * The 1–3 frame transients of a grey video (`frames` × `size` bytes): a run of frames that differs
 * from both neighbours while the neighbours match each other (a thing popping for a frame, a blank
 * frame, a one-frame state flash). Pure. Overlapping hits within 3 frames keep the biggest jump.
 */
export function findTransients(gray: Uint8Array, size: number, fps: number = TRANSIENT_SCAN.fps): Transient[] {
  const count = size > 0 ? Math.floor(gray.length / size) : 0;
  const at = (i: number) => gray.subarray(i * size, (i + 1) * size);
  const diff = (a: number, b: number) => {
    const A = at(a);
    const B = at(b);
    let c = 0;
    for (let k = 0; k < size; k++) if (Math.abs(A[k] - B[k]) > TRANSIENT_LEVEL) c++;
    return c / size;
  };
  const hits: Transient[] = [];
  for (let len = 1; len <= 3; len++) {
    for (let i = 1; i + len < count; i++) {
      const jumpIn = diff(i - 1, i);
      if (jumpIn <= TRANSIENT_JUMP) continue;
      const jumpOut = diff(i + len - 1, i + len);
      if (jumpOut <= TRANSIENT_JUMP) continue;
      const bridge = diff(i - 1, i + len);
      if (bridge < Math.min(jumpIn, jumpOut) * TRANSIENT_BRIDGE) hits.push({ t: Math.round((i / fps) * 1000) / 1000, frame: i, len, jump: Math.round(jumpIn * 1e4) / 1e4, bridge: Math.round(bridge * 1e4) / 1e4 });
    }
  }
  hits.sort((a, b) => a.frame - b.frame);
  const keep: Transient[] = [];
  for (const h of hits) {
    const last = keep[keep.length - 1];
    if (last && h.frame - last.frame <= 3) {
      if (h.jump > last.jump) keep[keep.length - 1] = h;
    } else keep.push(h);
  }
  return keep;
}

/** The rendered video's transients, or null when ffmpeg is missing or fails (never throws). */
export function scanTransients(video: string): Transient[] | null {
  try {
    const { width, height } = TRANSIENT_SCAN;
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=${TRANSIENT_SCAN.fps},scale=${width}:${height}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30, timeout: 120_000 });
    if (r.status !== 0 || !r.stdout?.length) return null;
    return findTransients(new Uint8Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length), width * height);
  } catch {
    return null;
  }
}

/** Where reel time t falls: the storyboard frame (number, id) and the time into it. */
export function frameAtTime(projectDir: string, t: number): { number: number | null; id: string; local: number } {
  let from = 0;
  for (const f of projectFrames(projectDir) as { number: number | null; id: string; duration: number }[]) {
    const d = f.duration > 0 ? f.duration : 0;
    if (t < from + d) return { number: f.number, id: f.id, local: Math.round((t - from) * 100) / 100 };
    from += d;
  }
  return { number: null, id: '', local: t };
}

/**
 * The post-render transient net: scans renders/video.mp4 (or `video`) at 30 fps for 1–3 frame
 * transients and returns them as reel warnings (rule `breakage:transient`, one per hit, with the
 * frame, the time into it and the reel time), writing the scan to .hyperframes/transients.json for
 * telemetry. Call it after the render (job.ts, once the video is kept); it never throws, never
 * blocks, and returns [] when there is no video or no ffmpeg.
 */
export function transientNet(projectDir: string, log?: (event: string, data?: Record<string, unknown>) => void, video = path.join(projectDir, 'renders', 'video.mp4')): LintViolation[] {
  try {
    if (!fs.existsSync(video)) return [];
    const hits = scanTransients(video);
    if (!hits) {
      log?.('transient_scan_skipped', { reason: 'ffmpeg missing or failed' });
      return [];
    }
    const found = hits.map((h) => ({ ...h, ...frameAtTime(projectDir, h.t) }));
    try {
      fs.mkdirSync(path.join(projectDir, '.hyperframes'), { recursive: true });
      fs.writeFileSync(path.join(projectDir, '.hyperframes', 'transients.json'), `${JSON.stringify({ blips: found }, null, 1)}\n`);
    } catch {
      // telemetry only
    }
    log?.('transient_scan', { count: found.length, blips: found.map((b) => ({ frame: b.id, local: b.local, t: b.t, len: b.len })) });
    return found.map((b) => ({
      source: 'hyperframes',
      rule: 'breakage:transient',
      frame: b.number,
      severity: 'warning',
      detail: `${b.id || 'reel'}: the picture changes for ${b.len} frame${b.len > 1 ? 's' : ''} and back at ${b.local.toFixed(2)}s (reel ${b.t.toFixed(2)}s): a pop, gap or flash too short to be motion`,
    }));
  } catch (error) {
    log?.('transient_scan_failed', { error: error instanceof Error ? error.message : String(error) });
    return [];
  }
}

/**
 * A code build that left frames unmounted (the repair session's job under the agent runner): each
 * missing builder frame's builder once more, then mount, sound, captions, assemble and transitions.
 */
export async function repairBuild(deps: BuildDeps, missing: readonly number[]): Promise<BuildOutcome> {
  const { projectDir, log } = deps;
  const exec = deps.exec ?? defaultExec(projectDir, process.env as Record<string, string>);
  const outcome: BuildOutcome = { capped: false, stopped: false, notes: [], dispatches: 0 };
  const ids = packetIds(projectDir);
  const looks = storyboardLooks(fs.existsSync(path.join(projectDir, 'STORYBOARD.md')) ? fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8') : '');
  const frames = missing.filter((n) => ids.has(n) && !CODE_FRAMES.has(n));
  await Promise.all(
    frames.map(async (n) => {
      if (deps.overCap()) {
        outcome.capped = true;
        return;
      }
      outcome.dispatches++;
      const look = looks.get(n);
      try {
        const agent = look ? frameWorkerForLook(look) : SCENE_FRAME_WORKER_AGENT;
        const r = await deps.dispatch(agent, builderMessage(projectDir, ids.get(n)!, `Frame ${ids.get(n)} is missing from compositions/frames/: write your module and its events file.`), `repair:${ids.get(n)}`, dispatchHead(projectDir, agent));
        if (r?.capped) outcome.capped = true;
      } catch (error) {
        log('build_dispatch_failed', { label: `repair:${ids.get(n)}`, error: error instanceof Error ? error.message : String(error) });
      }
    }),
  );
  const run = (args: string[]) => exec('node', args);
  run([path.join('assets', 'kit', 'mount.mjs')]);
  run([path.join('assets', 'kit', 'sound.mjs')]);
  run([path.join('assets', 'kit', 'caption-scrim.mjs')]);
  run([path.join(SKILL_SCRIPTS, 'captions.mjs'), 'build', '--storyboard', './STORYBOARD.md', '--audio-meta', './audio_meta.json', '--hyperframes', '.', '--out', './caption_groups.json']);
  run([path.join(SKILL_SCRIPTS, 'assemble-index.mjs'), '--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
  run([path.join(SKILL_SCRIPTS, 'transitions.mjs'), 'inject', '--storyboard', './STORYBOARD.md', '--hyperframes', '.']);
  markAnimated(projectDir, ids);
  log('build_repaired', { frames, dispatches: outcome.dispatches });
  return outcome;
}
