/**
 * A made post's frames into the bucket (hub-contract.md §Names "Bucket prefix"): each PNG the
 * composer rendered becomes a JPEG (the publisher path takes JPEG only) at
 * `wild-card/posts/<postId>/frame-<n>.jpg`. A revise stores its new frames under a fresh name
 * (`frame-<n>.<tag>.jpg`), so the version before it stays in the bucket for Undo.
 *
 * The upload is injectable: tests pass a stand-in and never reach a bucket. The default is the
 * private social-slides bucket the other feed types sign for Meta (lib/social/overnight/config.ts).
 */
import { readFile } from 'node:fs/promises';

import type { FrameRef } from '@/lib/wild-card/db/types';

export type UploadObject = (objectPath: string, body: Buffer, contentType: string) => Promise<void>;
export type DownloadObject = (objectPath: string) => Promise<Buffer>;

export const FRAME_JPEG_QUALITY = 92;

/** The bucket path of frame n (1-based) of a post; a tag names a revised frame. */
export function framePath(postId: string, n: number, tag?: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(postId)) throw new Error(`storePostFrames: "${postId}" is not a post id`);
  return `wild-card/posts/${postId}/frame-${n}${tag ? `.${tag.replace(/[^A-Za-z0-9_-]+/g, '-')}` : ''}.jpg`;
}

/** The bucket every Wild Card frame and seed image lives in (the feed slides bucket). */
async function defaultBucket() {
  const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
  return mediaBucket(SLIDE_BUCKET);
}

export const liveUpload: UploadObject = async (objectPath, body, contentType) => (await defaultBucket()).upload(objectPath, body, contentType);
export const liveDownload: DownloadObject = async (objectPath) => (await defaultBucket()).download(objectPath);

/** One PNG as a JPEG: flattened on white (no alpha in a feed post), upright, its own size. */
export async function frameJpeg(png: Buffer): Promise<{ body: Buffer; width: number; height: number }> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(png).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: FRAME_JPEG_QUALITY, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  return { body: data, width: info.width, height: info.height };
}

/**
 * Converts each PNG to JPEG and uploads it, in order. `numbers` gives each file's frame number
 * (default 1, 2, 3…, in order); `tag` names a revision. Throws on the first file that can't be read
 * or uploaded (nothing is half-recorded: the caller writes the returned refs only on success).
 */
export async function storePostFrames(
  postId: string,
  pngPaths: string[],
  o: { upload?: UploadObject; numbers?: number[]; tag?: string } = {},
): Promise<FrameRef[]> {
  const upload = o.upload ?? liveUpload;
  if (o.numbers && o.numbers.length !== pngPaths.length) throw new Error('storePostFrames: numbers must match the files');
  const out: FrameRef[] = [];
  for (const [i, file] of pngPaths.entries()) {
    const jpeg = await frameJpeg(await readFile(file));
    const objectPath = framePath(postId, o.numbers?.[i] ?? i + 1, o.tag);
    await upload(objectPath, jpeg.body, 'image/jpeg');
    out.push({ path: objectPath, width: jpeg.width, height: jpeg.height });
  }
  return out;
}
