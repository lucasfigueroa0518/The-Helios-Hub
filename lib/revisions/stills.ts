import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

import sharp from 'sharp';

import { sniffImage } from './image-bytes';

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

/** The first bytes of a file, enough to tell what it is (sniffImage). */
function headOf(file: string): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * A local file as a picture the model can take, by its bytes (never its name): a PNG, JPEG, GIF or WebP that decodes
 * whole comes back as it is; a cut-off one, or a picture in a type the model does not take (AVIF, HEIC, TIFF), is
 * redrawn as a PNG next to the temp files; anything else (an empty or partial download, an error page, a video) is
 * null. One image the API can't read fails the whole request (live 2026-12-13, revision c1b53e9e-b8ed).
 */
async function pictureOf(file: string, made: (p: string) => void): Promise<string | null> {
  let buf: Buffer;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return null;
  }
  const s = sniffImage(buf);
  if (s.kind === 'video' || s.kind === 'unknown') return null;
  if (s.kind === 'image') {
    try {
      await sharp(buf).stats();
      return file;
    } catch {
      // cut off or damaged: redrawn below from what arrived
    }
  }
  try {
    const out = path.join(os.tmpdir(), `check-still-${randomUUID()}.png`);
    await sharp(buf, { failOn: 'none' }).png().toFile(out);
    made(out);
    return out;
  } catch {
    return null;
  }
}

/**
 * Pictures the checker can look at. Images come back as they are; a video (an .mp4 by name, or any file whose bytes
 * are a video) gives one still per time in `atMs` (1000 ms when none are given). A file not on this disk is fetched
 * first when `fetch` is given (a storage key or a link); a file that can't be had, a frame that can't be grabbed, or
 * a file whose bytes are not a picture (pictureOf) is skipped.
 *
 * `temps`, when given, collects every file this call made (fetched downloads, grabbed stills and redrawn pictures,
 * never a file that was already on this disk), so the caller can delete them when it is done with them.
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
    let video = isVideo(f) || isVideo(local);
    if (!video) {
      try {
        video = sniffImage(headOf(local)).kind === 'video';
      } catch {
        continue;
      }
    }
    if (!video) {
      const pic = await pictureOf(local, made);
      if (pic) out.push(pic);
      continue;
    }
    for (const ms of atMs && atMs.length ? atMs : [1000]) {
      const still = path.join(os.tmpdir(), `check-still-${randomUUID()}.png`);
      const grabbed = grab(local, ms, still);
      if (fs.existsSync(still)) made(still);
      const pic = grabbed && fs.existsSync(still) ? await pictureOf(still, made) : null;
      if (pic) out.push(pic);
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
