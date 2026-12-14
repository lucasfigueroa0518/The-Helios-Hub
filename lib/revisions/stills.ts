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
 * Fetches a stored file (a storage key or a link) to a local temp file and returns its path, or null. Downloads only:
 * it never renders anything.
 */
export type FetchFile = (file: string) => Promise<string | null>;

export const isVideo = (f: string) => /\.mp4$/i.test(f.split(/[?#]/)[0] ?? f);

/**
 * Pictures the checker can look at. Images come back as they are; an .mp4 gives one still per time in `atMs`
 * (1000 ms when none are given). A file not on this disk is fetched first when `fetch` is given (a storage key or a
 * link); a file that can't be had, or a frame that can't be grabbed, is skipped.
 *
 * `temps`, when given, collects every file this call made (fetched downloads and grabbed stills, never a file that was
 * already on this disk), so the caller can delete them when it is done with them.
 */
export async function stillsOf(files: readonly string[], atMs?: readonly number[], grab: GrabFrame = grabWithFfmpeg, fetch?: FetchFile, temps?: string[]): Promise<string[]> {
  const out: string[] = [];
  const made = (p: string) => {
    if (temps && !temps.includes(p)) temps.push(p);
  };
  for (const f of files) {
    let local: string | null = fs.existsSync(f) ? f : null;
    if (!local && fetch) {
      local = await fetch(f).catch(() => null);
      if (local) made(local);
    }
    if (!local || !fs.existsSync(local)) continue;
    if (!isVideo(f) && !isVideo(local)) {
      out.push(local);
      continue;
    }
    for (const ms of atMs && atMs.length ? atMs : [1000]) {
      const still = path.join(os.tmpdir(), `check-still-${randomUUID()}.png`);
      if (grab(local, ms, still)) {
        out.push(still);
        made(still);
      } else if (fs.existsSync(still)) made(still);
    }
  }
  return out;
}

/** Just past a scene's start, so the still shows the scene and not the cut into it. */
const SCENE_STILL_OFFSET_MS = 200;

/**
 * When to take the before stills of a video: the touched scenes' start times where the recipe's clock knows them
 * (Explainers and Drama: `clock.scenes[].start_ms`, elements `scene:<id>`), else the moments the changes named.
 * Empty means stillsOf's default.
 */
export function atMsOf(touched: readonly string[], recipe: unknown, named: readonly number[] = []): number[] {
  const clock = (recipe as { clock?: { scenes?: unknown } } | null)?.clock;
  const scenes = Array.isArray(clock?.scenes) ? (clock.scenes as { id?: unknown; start_ms?: unknown }[]) : [];
  const out: number[] = [];
  for (const el of touched) {
    const m = /^scene:(.+)$/.exec(el);
    const start = m ? scenes.find((s) => String(s.id) === m[1])?.start_ms : undefined;
    if (typeof start === 'number' && Number.isFinite(start) && !out.includes(start + SCENE_STILL_OFFSET_MS)) out.push(start + SCENE_STILL_OFFSET_MS);
  }
  return out.length ? out : [...new Set(named)];
}
