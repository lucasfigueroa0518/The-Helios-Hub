/**
 * The Explainers reel's finish (Lucas, 2026-12-17): after the render, and before the reel is stored,
 *
 *   1. the AI 101 card goes: frame CARD_FRAME (the hand-off, "today's AI Lesson: <term>") is cut out where the
 *      paced storyboard puts it, so the reel opens on the quick definition and goes straight into the scene;
 *   2. a hook sound lands on the definition's first frame: one of the approved hook library (explainers/design/sfx/hooks.json,
 *      Lucas picks which sounds belong in it), in strict rotation by the job's seq, and kept for the job in
 *      assets/hook.json so a re-render keeps it; mandatory once the library has a sound;
 *   3. the audio is mastered to the shared reel loudness (lib/reels/loudness.ts, -13 LUFS).
 *
 * The card is still made and paced; only its picture and sound are cut, with 20 ms fades on each side of the
 * splice so the music has no click. A storyboard with no card frame is not cut (hook and loudness still apply). Fails open, as every finishing step does ("never block a
 * reel"): a cut or mix that fails leaves the rendered video as it was, with a warning. Idempotent: renders/finish.json
 * records the finished file's size, so a finished video is never cut twice. Code only, no model.
 */
import fs from 'node:fs';
import path from 'node:path';

import { RUN_HANG_BACKSTOP_MS } from '@/lib/content-runs/hang-guard';
import { masterLoudness } from '@/lib/reels/loudness';
import { appendStepLog, spawnRunner, type Runner } from '@/lib/reel-ai-drama/render/runner';

import { SFX_DIR } from '../../../explainers/design/sfx/library.mjs';

/** The AI 101 card: the hand-off frame, cut out of every reel (Lucas, 2026-12-17). */
export const CARD_FRAME = 3;
/** The approved hook library, beside the SFX bank. */
export const HOOK_LIBRARY = path.join(SFX_DIR, 'hooks.json');
/** Where a job keeps its hook, so a re-render reuses it. */
export const HOOK_CHOICE = path.join('assets', 'hook.json');
export const FINISH_RECORD = path.join('renders', 'finish.json');
/** The hook's peak before the mix (dBFS); the limiter catches any overlap with the voice. */
export const HOOK_PEAK_DB = -1;

export type Hook = { id: string; files: string[] };
export type Cut = { from: number; to: number };
export type FinishResult = { finished: boolean; cut: Cut | null; hook: string | null; mastered: boolean; warnings: string[] };

/**
 * Seconds before frame `first` in a paced storyboard: the sum of the `- duration:` of every earlier frame. Null
 * when the storyboard has no frame `first` or an earlier frame has no duration.
 */
export function secondsBefore(storyboard: string, first: number): number | null {
  const durations = new Map<number, number | null>();
  let frame: number | null = null;
  for (const line of storyboard.split('\n')) {
    const h = /^##\s+Frame\s+(\d+)/i.exec(line);
    if (h) {
      frame = Number(h[1]);
      durations.set(frame, null);
      continue;
    }
    if (/^##\s+/.test(line)) frame = null;
    const d = frame != null ? /^\s*-\s+duration\s*:\s*([\d.]+)\s*s?\s*$/i.exec(line) : null;
    if (d && frame != null) durations.set(frame, Number(d[1]));
  }
  if (!durations.has(first)) return null;
  let sum = 0;
  for (const [n, d] of durations) {
    if (n >= first) continue;
    if (d == null || !Number.isFinite(d)) return null;
    sum += d;
  }
  return sum;
}

/** Where the card sits in a paced storyboard (seconds), or null when there is no card frame or no frame after it. */
export function cardWindow(storyboard: string, card = CARD_FRAME): Cut | null {
  const from = secondsBefore(storyboard, card);
  const to = secondsBefore(storyboard, card + 1);
  return from != null && to != null && to > from ? { from, to } : null;
}

/** `seconds` snapped down to the frame grid, so the cut never shows a frame of the hand-off. */
export function snapToFrame(seconds: number, fps: number): number {
  const f = fps > 0 ? fps : 30;
  return Math.floor(seconds * f + 1e-6) / f;
}

/** The approved hook sounds, files relative to the SFX folder, kept only when every file is there. */
export function readHookLibrary(file = HOOK_LIBRARY): Hook[] {
  if (!fs.existsSync(file)) return [];
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { hooks?: Array<{ id?: unknown; files?: unknown }> };
    const dir = path.dirname(file);
    return (j.hooks ?? [])
      .filter((h): h is Hook => typeof h.id === 'string' && Array.isArray(h.files) && h.files.length > 0 && h.files.every((f) => typeof f === 'string'))
      .map((h) => ({ id: h.id, files: h.files.map((f) => path.join(dir, f)) }))
      .filter((h) => h.files.every((f) => fs.existsSync(f)));
  } catch {
    return [];
  }
}

/** Strict rotation: the job's seq picks the hook, so consecutive reels never share one while the library has two. */
export function pickHook(library: readonly Hook[], seq: number | null, key = ''): Hook | null {
  if (!library.length) return null;
  const n = seq != null && Number.isFinite(seq) ? Math.abs(Math.trunc(seq)) : [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return library[n % library.length]!;
}

/**
 * ffmpeg arguments: `raw` without [cut.from, cut.to) (no cut: whole), 20 ms fades either side of the splice, and the
 * hook's files (each at its own gain, dB) laid on the first frame under a limiter.
 */
export function finishArgs(o: { raw: string; out: string; cut: Cut | null; hook?: { files: string[]; gainsDb: number[] } | null }): string[] {
  const hook = o.hook?.files.length ? o.hook : null;
  const ins = hook ? hook.files.flatMap((f) => ['-i', f]) : [];
  const norm = 'aresample=48000,aformat=channel_layouts=stereo';
  let filter: string;
  if (o.cut) {
    const a = o.cut.from.toFixed(4);
    const b = o.cut.to.toFixed(4);
    const fadeOut = Math.max(0, o.cut.from - 0.02).toFixed(4);
    filter =
      `[0:v]trim=end=${a},setpts=PTS-STARTPTS[v0];[0:v]trim=start=${b},setpts=PTS-STARTPTS[v1];` +
      `[0:a]atrim=end=${a},asetpts=PTS-STARTPTS,${norm},afade=t=out:st=${fadeOut}:d=0.02[a0];` +
      `[0:a]atrim=start=${b},asetpts=PTS-STARTPTS,${norm},afade=t=in:d=0.02[a1];` +
      `[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][bed]`;
  } else {
    filter = `[0:v]null[v];[0:a]${norm}[bed]`;
  }
  if (hook) {
    filter += ';' + hook.files.map((_, i) => `[${i + 1}:a]${norm},volume=${(hook.gainsDb[i] ?? 0).toFixed(2)}dB[h${i}]`).join(';');
    filter += `;[bed]${hook.files.map((_, i) => `[h${i}]`).join('')}amix=inputs=${hook.files.length + 1}:normalize=0:duration=first,alimiter=limit=0.95[a]`;
  } else {
    filter += ';[bed]anull[a]';
  }
  return ['-y', '-v', 'error', '-i', o.raw, ...ins, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', o.out];
}

const opts = (cwd: string) => ({ cwd, env: process.env, timeoutMs: RUN_HANG_BACKSTOP_MS });

/** The video's frame rate (ffprobe), 30 when it cannot be read. */
export function probeFps(video: string, run: Runner = spawnRunner): number {
  const r = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', video], opts(path.dirname(video)));
  const m = /^(\d+)(?:\/(\d+))?/.exec((r.stdout ?? '').trim());
  const fps = m ? Number(m[1]) / Number(m[2] ?? 1) : NaN;
  return r.status === 0 && Number.isFinite(fps) && fps > 0 ? fps : 30;
}

/** The gain (dB) that brings `file`'s peak to HOOK_PEAK_DB; 0 when it cannot be measured. */
export function hookGainDb(file: string, run: Runner = spawnRunner): number {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], opts(path.dirname(file)));
  const m = /max_volume:\s*(-?[\d.]+)\s*dB/.exec(`${r.stderr}\n${r.stdout}`);
  return m ? HOOK_PEAK_DB - Number(m[1]) : 0;
}

/** The job's hook: the one it already has (assets/hook.json), else the rotation's, written down. */
export function jobHook(projectDir: string, library: readonly Hook[], seq: number | null): Hook | null {
  const file = path.join(projectDir, HOOK_CHOICE);
  try {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')) as { id?: string };
    const found = library.find((h) => h.id === kept.id);
    if (found) return found;
  } catch {
    // none yet
  }
  const hook = pickHook(library, seq, projectDir);
  if (hook) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ id: hook.id, seq }, null, 1)}\n`);
  }
  return hook;
}

/** Finish renders/video.mp4 in place (see the header). */
export function finishExplainerVideo(projectDir: string, o: { seq: number | null; run?: Runner; library?: Hook[] }): FinishResult {
  const run = o.run ?? spawnRunner;
  const video = path.join(projectDir, 'renders', 'video.mp4');
  const record = path.join(projectDir, FINISH_RECORD);
  const none: FinishResult = { finished: false, cut: null, hook: null, mastered: false, warnings: [] };
  if (!fs.existsSync(video) || fs.statSync(video).size === 0) return { ...none, warnings: ['finish: no rendered video'] };
  try {
    const done = JSON.parse(fs.readFileSync(record, 'utf8')) as { bytes?: number; cut?: Cut | null; hook?: string | null };
    if (done.bytes === fs.statSync(video).size) return { finished: true, cut: done.cut ?? null, hook: done.hook ?? null, mastered: true, warnings: [] };
  } catch {
    // not finished yet
  }
  const storyboard = path.join(projectDir, 'STORYBOARD.md');
  const card = fs.existsSync(storyboard) ? cardWindow(fs.readFileSync(storyboard, 'utf8')) : null;
  const fps = card ? probeFps(video, run) : 30;
  const cut = card ? { from: snapToFrame(card.from, fps), to: snapToFrame(card.to, fps) } : null;
  const library = o.library ?? readHookLibrary();
  const hook = jobHook(projectDir, library, o.seq);
  const warnings: string[] = [];
  if (!card) warnings.push(`finish: no AI 101 card (frame ${CARD_FRAME}) in the paced storyboard; nothing is cut`);
  if (!hook) warnings.push('finish: the hook library has no approved sound yet; the reel opens without a hook sound');
  if (!card && !hook) {
    const mastered = masterLoudness(video, { run });
    if (mastered) fs.writeFileSync(record, `${JSON.stringify({ bytes: fs.statSync(video).size, cut: null, hook: null, mastered }, null, 1)}\n`);
    return { finished: mastered, cut: null, hook: null, mastered, warnings };
  }
  const raw = path.join(projectDir, 'renders', 'video.raw.mp4');
  const out = path.join(projectDir, 'renders', 'video.finish.mp4');
  fs.renameSync(video, raw);
  const res = run('ffmpeg', finishArgs({ raw, out, cut, hook: hook ? { files: hook.files, gainsDb: hook.files.map((f) => hookGainDb(f, run)) } : null }), opts(projectDir));
  if (res.status !== 0 || !fs.existsSync(out) || fs.statSync(out).size === 0) {
    appendStepLog(projectDir, 'finish (cut + hook)', res);
    fs.rmSync(out, { force: true });
    fs.renameSync(raw, video);
    return { ...none, warnings: [...warnings, `finish: the cut and hook failed; the reel is as rendered (${(res.stderr || '').trim().slice(-200)})`] };
  }
  fs.renameSync(out, video);
  const mastered = masterLoudness(video, { run });
  if (!mastered) warnings.push('finish: the loudness master failed; the reel keeps its mix level');
  fs.writeFileSync(record, `${JSON.stringify({ bytes: fs.statSync(video).size, cut, hook: hook?.id ?? null, mastered }, null, 1)}\n`);
  return { finished: true, cut, hook: hook?.id ?? null, mastered, warnings };
}
