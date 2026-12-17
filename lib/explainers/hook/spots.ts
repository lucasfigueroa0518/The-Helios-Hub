/**
 * Where on screen each hook moment happens (Explainers 5.0, iteration 5): code measures it from the
 * builder's own render of frame 2 (without the hook layer), so the builder never reports positions and
 * any scene works. For each moment: the motion between just after its time and 0.35 s later, as the
 * centroid and spread of the pixels that changed. No clear motion: the middle of the picture.
 */
import { spawnSync } from 'node:child_process';

import { CENTER } from '../../../explainers/world-kit/hook-plan.mjs';

export type Spot = { x: number; y: number; r: number };

/** The scan size (a tenth of the frame) and the change that counts as motion (0–255). */
export const SCAN = { w: 108, h: 192 } as const;
export const MOTION = 14;
/** Fewer changed scan pixels than this is no clear motion. */
export const MIN_PIXELS = 24;

/** The spot from two grey scan frames: where they differ, in frame pixels, kept inside the picture area. */
export function spotFromDiff(a: Uint8Array, b: Uint8Array, w: number = SCAN.w, h: number = SCAN.h): Spot {
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < w * h; i++) {
    if (Math.abs(a[i]! - b[i]!) < MOTION) continue;
    n++;
    sx += i % w;
    sy += Math.floor(i / w);
  }
  if (n < MIN_PIXELS) return { ...CENTER };
  const k = 1080 / w;
  const x = Math.max(140, Math.min(940, (sx / n + 0.5) * k));
  const y = Math.max(320, Math.min(1600, (sy / n + 0.5) * k));
  const r = Math.max(120, Math.min(420, Math.sqrt(n / Math.PI) * k * 1.1));
  return { x: Math.round(x), y: Math.round(y), r: Math.round(r) };
}

function greyAt(video: string, t: number): Uint8Array | null {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${SCAN.w}:${SCAN.h},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 22 });
  const buf = r.stdout as Buffer | undefined;
  return r.status === 0 && buf && buf.length >= SCAN.w * SCAN.h ? new Uint8Array(buf.buffer, buf.byteOffset, SCAN.w * SCAN.h) : null;
}

/** One spot per moment time, from the builder's render (`video`, the frame alone, from 0). */
export function measureSpots(video: string, times: readonly number[], dur: number): Spot[] {
  return times.map((t) => {
    const a = greyAt(video, Math.min(dur - 0.12, t + 0.04));
    const b = greyAt(video, Math.min(dur - 0.04, t + 0.38));
    return a && b ? spotFromDiff(a, b) : { ...CENTER };
  });
}
