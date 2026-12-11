/**
 * Saves a post's media into the run folder and makes the images the judge sees.
 *
 * Layout: `<runDir>/media/<postId>/` (the id's ':' becomes '_'): the original files as downloaded
 * (`0.mp4`, `3.jpg`…) plus JPEGs for the judge (`img-0.jpg`, `frame-2.jpg`…), every one with its
 * longest side ≤ 1568 px (sharp). Reels give 5 evenly spaced frames (ffmpeg); carousels are capped
 * at 10 slides (a video slide gives its middle frame). Video lengths are read with ffprobe.
 *
 * Source media URLs expire (Meta's and Instagram's CDN links are signed), so the runner calls this
 * right after collecting. `durationProbe` is the downloader that `walkDurations` (rules.ts) uses.
 */
import { execFile } from 'node:child_process';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import sharp from 'sharp';

import type { DurationProbe } from './rules';
import type { Post, PostImages, PostMedia } from './types';

const run = promisify(execFile);

export const MAX_SIDE = 1568;
export const MAX_SLIDES = 10;
export const REEL_FRAMES = 5;

export interface MediaOptions {
  runDir: string;
  fetchImpl?: typeof fetch;
  ffmpeg?: string;
  ffprobe?: string;
  maxSlides?: number;
  frames?: number;
  maxSide?: number;
  log?: (msg: string) => void;
}

/** Whether ffmpeg and ffprobe can be run. */
export async function checkTools(ffmpeg = 'ffmpeg', ffprobe = 'ffprobe'): Promise<{ ffmpeg: boolean; ffprobe: boolean }> {
  const ok = async (bin: string) => {
    try {
      await run(bin, ['-version'], { timeout: 10_000 });
      return true;
    } catch {
      return false;
    }
  };
  return { ffmpeg: await ok(ffmpeg), ffprobe: await ok(ffprobe) };
}

export function mediaDir(runDir: string, postId: string): string {
  return path.join(runDir, 'media', postId.replace(/[^A-Za-z0-9_.-]/g, '_'));
}

const EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
};

/** Downloads `url` to `<dir>/<base><ext>` (ext from the content type). Returns the path. */
export async function downloadTo(url: string, dir: string, base: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`download HTTP ${res.status}`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const ext = EXT[type] ?? (type.startsWith('video/') ? '.mp4' : '.jpg');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('download: empty body');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${base}${ext}`);
  await writeFile(file, buf);
  return file;
}

/** Container duration in seconds, or null when ffprobe can't read one. */
export async function probeDuration(file: string, ffprobe = 'ffprobe'): Promise<number | null> {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], {
    timeout: 60_000,
  });
  const d = Number.parseFloat(stdout.trim());
  return Number.isFinite(d) && d > 0 ? d : null;
}

/** Any image → JPEG with its longest side ≤ maxSide. */
export async function toJpeg(src: string, dest: string, maxSide = MAX_SIDE): Promise<string> {
  await sharp(src)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toFile(dest);
  return dest;
}

/** `count` frames at evenly spaced times ((i + ½) ÷ count of the length), as JPEGs. */
export async function extractFrames(
  video: string,
  outDir: string,
  opts: { count?: number; durationS?: number | null; prefix?: string; ffmpeg?: string; maxSide?: number } = {},
): Promise<string[]> {
  const count = opts.count ?? REEL_FRAMES;
  const d = opts.durationS ?? null;
  const prefix = opts.prefix ?? 'frame';
  await mkdir(outDir, { recursive: true });
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = d ? (d * (i + 0.5)) / count : i * 0.5;
    const png = path.join(outDir, `${prefix}-${i}.png`);
    await run(opts.ffmpeg ?? 'ffmpeg', ['-y', '-v', 'error', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', png], { timeout: 60_000 });
    try {
      await stat(png);
    } catch {
      continue; // past the end: ffmpeg writes nothing
    }
    const jpg = path.join(outDir, `${prefix}-${i}.jpg`);
    await toJpeg(png, jpg, opts.maxSide ?? MAX_SIDE);
    await unlink(png).catch(() => {});
    out.push(jpg);
  }
  return out;
}

async function saveVideo(m: PostMedia, dir: string, index: number, opts: MediaOptions): Promise<PostMedia> {
  if (m.file && m.durationS != null) return m;
  let file = m.file;
  if (!file) {
    if (!m.url) return m;
    file = await downloadTo(m.url, dir, String(index), opts.fetchImpl);
  }
  const durationS = m.durationS ?? (await probeDuration(file, opts.ffprobe));
  return { ...m, file, durationS };
}

/**
 * Downloads every video in the post (the reel, or a carousel's video slides) and reads its length.
 * The `DurationProbe` for `walkDurations`.
 */
export async function saveVideos(post: Post, opts: MediaOptions): Promise<Post> {
  const dir = mediaDir(opts.runDir, post.id);
  const media: PostMedia[] = [];
  for (const [i, m] of post.media.entries()) {
    media.push(m.kind === 'video' && (post.format !== 'carousel' || i < (opts.maxSlides ?? MAX_SLIDES)) ? await saveVideo(m, dir, i, opts) : m);
  }
  const durationS = post.format === 'reel' ? (post.durationS ?? media[0]?.durationS ?? null) : post.durationS;
  return { ...post, media, durationS };
}

export function durationProbe(opts: MediaOptions): DurationProbe {
  return (post) => saveVideos(post, opts);
}

export interface SavedPost {
  post: Post;
  images: PostImages;
  /** Per-slide problems (a slide that failed is skipped; no images at all is the caller's call). */
  errors: string[];
}

/** Saves the post's media and returns the judge's images: photo, slides (≤ 10), or 5 reel frames. */
export async function savePostImages(post: Post, opts: MediaOptions): Promise<SavedPost> {
  const dir = mediaDir(opts.runDir, post.id);
  await mkdir(dir, { recursive: true });
  const maxSide = opts.maxSide ?? MAX_SIDE;
  const errors: string[] = [];
  const files: string[] = [];
  const media = [...post.media];

  const imageAt = async (i: number, m: PostMedia) => {
    const src = m.file ?? (m.url ? await downloadTo(m.url, dir, String(i), opts.fetchImpl) : null);
    if (!src) throw new Error('no url');
    media[i] = { ...m, file: src };
    files.push(await toJpeg(src, path.join(dir, `img-${i}.jpg`), maxSide));
  };

  if (post.format === 'reel') {
    try {
      const v = await saveVideo(media[0], dir, 0, opts);
      media[0] = v;
      if (!v.file) throw new Error('no video file');
      files.push(...(await extractFrames(v.file, dir, { count: opts.frames ?? REEL_FRAMES, durationS: v.durationS, ffmpeg: opts.ffmpeg, maxSide })));
    } catch (e) {
      errors.push(`reel: ${(e as Error).message}`);
      if (post.thumbnailUrl) {
        try {
          const thumb = await downloadTo(post.thumbnailUrl, dir, 'thumb', opts.fetchImpl);
          files.push(await toJpeg(thumb, path.join(dir, 'img-thumb.jpg'), maxSide));
        } catch (e2) {
          errors.push(`thumbnail: ${(e2 as Error).message}`);
        }
      }
    }
  } else {
    const limit = post.format === 'carousel' ? (opts.maxSlides ?? MAX_SLIDES) : 1;
    for (let i = 0; i < Math.min(limit, media.length); i++) {
      const m = media[i];
      try {
        if (m.kind === 'video') {
          const v = await saveVideo(m, dir, i, opts);
          media[i] = v;
          if (!v.file) throw new Error('no video file');
          files.push(...(await extractFrames(v.file, dir, { count: 1, durationS: v.durationS, prefix: `slide-${i}`, ffmpeg: opts.ffmpeg, maxSide })));
        } else await imageAt(i, m);
      } catch (e) {
        errors.push(`slide ${i + 1}: ${(e as Error).message}`);
      }
    }
  }
  if (errors.length) opts.log?.(`media: ${post.id}: ${errors.join('; ')}`);
  const durationS = post.format === 'reel' ? (post.durationS ?? media[0]?.durationS ?? null) : post.durationS;
  return { post: { ...post, media, durationS }, images: { postId: post.id, files }, errors };
}
