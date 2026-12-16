import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ArtifactStore } from '@/lib/explainers/storage';

/**
 * Every Explainers reel plays at 1.15× (Lucas, 2026-12-16): picture and voice together, the voice's pitch
 * kept (atempo). The project folder keeps the 1× render (revisions re-render from it); only the copy that is
 * stored, reviewed and posted is sped up, so a reel is sped up exactly once.
 */
export const REEL_SPEED = 1.15;

/** The reel video keys the Explainers store writes: `video.mp4` and a revision's `video.rev<id>.mp4`. */
export function isReelVideoKey(key: string): boolean {
  return /^video(\.rev[\w-]+)?\.mp4$/.test(path.posix.basename(key));
}

export type Run = (cmd: string, args: string[]) => { status: number | null; stdout: string; stderr: string };
const run: Run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20 * 60_000, maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr || (r.error ? String(r.error) : '') };
};

/** The source's frame rate (kept, so the output is constant-rate) and whether it has sound. */
export function probeReel(file: string, exec: Run = run): { fps: string; audio: boolean } {
  const r = exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,r_frame_rate', '-of', 'json', file]);
  if (r.status !== 0) throw new Error(`ffprobe could not read the reel: ${r.stderr.trim().slice(-300)}`);
  const streams = (JSON.parse(r.stdout || '{}').streams ?? []) as { codec_type?: string; r_frame_rate?: string }[];
  const video = streams.find((s) => s.codec_type === 'video');
  if (!video) throw new Error('the reel has no video stream');
  const fps = video.r_frame_rate && /^\d+(\/\d+)?$/.test(video.r_frame_rate) && !video.r_frame_rate.startsWith('0') ? video.r_frame_rate : '30';
  return { fps, audio: streams.some((s) => s.codec_type === 'audio') };
}

export function speedArgs(src: string, out: string, probe: { fps: string; audio: boolean }, speed = REEL_SPEED): string[] {
  const graph = [`[0:v]setpts=PTS/${speed},fps=${probe.fps}[v]`, ...(probe.audio ? [`[0:a]atempo=${speed}[a]`] : [])].join(';');
  return [
    '-v', 'error', '-y', '-i', src, '-filter_complex', graph,
    '-map', '[v]', ...(probe.audio ? ['-map', '[a]'] : []),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    ...(probe.audio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : []),
    '-movflags', '+faststart', out,
  ];
}

/** Writes `<name>.speed.mp4` beside the source at REEL_SPEED and returns its path. Throws when ffmpeg fails. */
export function speedUpReel(src: string, exec: Run = run, speed = REEL_SPEED): string {
  const out = path.join(path.dirname(src), `${path.basename(src, '.mp4')}.speed.mp4`);
  const r = exec('ffmpeg', speedArgs(src, out, probeReel(src, exec), speed));
  if (r.status !== 0 || !fs.existsSync(out) || fs.statSync(out).size === 0) {
    throw new Error(`the reel could not be sped up to ${speed}×: ${r.stderr.trim().slice(-300)}`);
  }
  return out;
}

export type ReelSpeedOptions = {
  /** Playback speed; Explainers default REEL_SPEED (1.15), AI Drama 1.1 (lib/reel-ai-drama/reel-speed.ts). */
  speed?: number;
  /** Swappable for tests; defaults to speedUpReel at `speed`. */
  speedUp?: (file: string) => string;
  /** Runs on the sped file before it is stored (AI Drama re-fits it under its upload cap). */
  after?: (file: string) => void;
};

/**
 * A store with the speed rule: a reel video is sped up before it is stored (new renders and revision renders
 * alike); every other file goes through untouched. When ffmpeg fails the reel is stored at 1× (never blocked)
 * and `reel_speed_failed` is logged. Explainers (1.15×) and AI Drama (1.1×) both store through it.
 */
export function withReelSpeed(store: ArtifactStore, opts: ReelSpeedOptions = {}): ArtifactStore {
  const speed = opts.speed ?? REEL_SPEED;
  const speedUp = opts.speedUp ?? ((f: string) => speedUpReel(f, run, speed));
  return {
    ...store,
    put: (key, sourcePath) => {
      if (!isReelVideoKey(key)) return store.put(key, sourcePath);
      let file = sourcePath;
      try {
        file = speedUp(sourcePath);
        opts.after?.(file);
      } catch (error) {
        // Never block a reel: it is stored at 1× and the failure is loud in the worker's journal.
        console.error(JSON.stringify({ event: 'reel_speed_failed', key, speed, error: error instanceof Error ? error.message : String(error) }));
      }
      return store.put(key, file);
    },
  };
}
