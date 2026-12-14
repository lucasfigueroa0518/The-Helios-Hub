import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

/** Grabs one frame of a video at `ms` into `out`; true when the picture was written. */
export type GrabFrame = (video: string, ms: number, out: string) => boolean;

const grabWithFfmpeg: GrabFrame = (video, ms, out) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', (ms / 1000).toFixed(3), '-i', video, '-frames:v', '1', out], { encoding: 'utf8', timeout: 30_000 });
  return r.status === 0 && fs.existsSync(out);
};

/**
 * Pictures the checker can look at. Images come back as they are; an .mp4 gives one still per time in `atMs`
 * (1000 ms when none are given). A file that isn't there, or a frame that can't be grabbed, is skipped.
 */
export async function stillsOf(files: readonly string[], atMs?: readonly number[], grab: GrabFrame = grabWithFfmpeg): Promise<string[]> {
  const out: string[] = [];
  for (const f of files) {
    if (!/\.mp4$/i.test(f)) {
      if (fs.existsSync(f)) out.push(f);
      continue;
    }
    if (!fs.existsSync(f)) continue;
    for (const ms of atMs && atMs.length ? atMs : [1000]) {
      const still = path.join(os.tmpdir(), `check-still-${randomUUID()}.png`);
      if (grab(f, ms, still)) out.push(still);
    }
  }
  return out;
}
