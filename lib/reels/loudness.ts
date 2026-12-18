/**
 * The finished reel's loudness, shared by every reel type (Explainers, Reel AI Drama). Instagram and TikTok turn
 * reels to about -14 LUFS; ours came out quieter (Explainers about -17, AI Drama -14.3 to -15.2 from a one-pass
 * dynamic loudnorm), so Lucas asked for louder reels (2026-12-17). Target -13 LUFS integrated with the true peak at
 * -1.5 dBTP: the extra half dB of peak room absorbs the later speed pass's AAC re-encode and the platform's transcode.
 *
 * Two passes: measure the integrated loudness, then apply the exact gain to the target and a peak limiter at the
 * ceiling (TP - 0.5 dB sample peak, room for inter-sample peaks). loudnorm's own linear mode cannot do this: when the
 * gain would push peaks past TP it falls back to its dynamic mode and undershoots (the token reel measured -13.9 for a
 * -13 target). A first pass that measures nothing falls back to one dynamic loudnorm pass. Fails open: the video stays as
 * it was if ffmpeg is missing or fails. The video stream is copied; only the audio is re-encoded.
 */
import fs from 'node:fs';
import path from 'node:path';

import { RUN_HANG_BACKSTOP_MS } from '@/lib/content-runs/hang-guard';
import { appendStepLog, spawnRunner, type Runner } from '@/lib/reel-ai-drama/render/runner';

export const REEL_LOUDNESS = { I: -13, TP: -1.5, LRA: 11 } as const;

export type LoudnessTarget = { I: number; TP: number; LRA: number };
export type Measured = { input_i: string; input_tp: string; input_lra: string; input_thresh: string; target_offset: string };

const base = (t: LoudnessTarget) => `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}`;

/** The first pass: loudnorm prints its measurement as JSON on stderr. */
export function measureArgs(video: string, t: LoudnessTarget = REEL_LOUDNESS): string[] {
  return ['-hide_banner', '-nostats', '-i', video, '-vn', '-af', `${base(t)}:print_format=json`, '-f', 'null', '-'];
}

/** The measurement from the first pass's output, or null when there is none. */
export function parseMeasured(output: string): Measured | null {
  const m = /\{[^{}]*"input_i"[^{}]*\}/.exec(output);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as Record<string, string>;
    const keys = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'] as const;
    if (!keys.every((k) => typeof j[k] === 'string' && Number.isFinite(Number(j[k])))) return null;
    return Object.fromEntries(keys.map((k) => [k, j[k]])) as Measured;
  } catch {
    return null;
  }
}

/** The audio filter of the second pass: gain to the target then a limiter at the ceiling, or one dynamic pass with no measurement. */
export function applyFilter(measured: Measured | null, t: LoudnessTarget = REEL_LOUDNESS, extraDb = 0): string {
  const input = measured ? Number(measured.input_i) : NaN;
  if (!Number.isFinite(input) || input < -70) return base(t);
  const gain = t.I - input + extraDb;
  const ceiling = Math.pow(10, (t.TP - 0.5) / 20);
  return `volume=${gain.toFixed(2)}dB,alimiter=limit=${ceiling.toFixed(4)}:attack=1:release=50:level=false`;
}

/** Tries at the gain: the limiter takes some loudness off dense speech, so the shortfall is added back and redone. */
export const MASTER_TRIES = 3;
/** Close enough to the target (LU). */
export const MASTER_TOLERANCE = 0.3;

/** Master `video`'s audio to `target` in place. True when the mastered file replaced it. */
export function masterLoudness(video: string, { run = spawnRunner, target = REEL_LOUDNESS }: { run?: Runner; target?: LoudnessTarget } = {}): boolean {
  const cwd = path.dirname(video);
  const opts = { cwd, env: process.env, timeoutMs: RUN_HANG_BACKSTOP_MS };
  const measure = (file: string) => {
    const r = run('ffmpeg', measureArgs(file, target), opts);
    return r.status === 0 ? parseMeasured(`${r.stderr}\n${r.stdout}`) : null;
  };
  const measured = measure(video);
  const tmp = video.replace(/\.mp4$/, '.master.mp4');
  let extra = 0;
  for (let i = 0; i < MASTER_TRIES; i += 1) {
    const res = run('ffmpeg', ['-y', '-v', 'error', '-i', video, '-c:v', 'copy', '-af', applyFilter(measured, target, extra), '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmp], opts);
    if (res.status !== 0 || !fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
      appendStepLog(path.dirname(cwd), 'loudness master', res);
      fs.rmSync(tmp, { force: true });
      return false;
    }
    if (!measured) break;
    const got = Number(measure(tmp)?.input_i);
    if (!Number.isFinite(got) || Math.abs(target.I - got) <= MASTER_TOLERANCE) break;
    extra += target.I - got;
  }
  fs.renameSync(tmp, video);
  return true;
}
