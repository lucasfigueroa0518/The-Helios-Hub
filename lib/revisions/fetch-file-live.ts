/**
 * The live fetcher for the checker's before images (stills.ts FetchFile): a stored file, given as a storage key or a
 * link, downloaded to a temp file. Keys are signed with the same per-type signer as the box's Before | After view.
 * Downloads only; never renders. Only the worker scripts wire this (tests inject their own).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { Vertical } from '@/lib/social-hub/types';

import { liveSignFiles } from './file-urls-live';

const FETCH_TIMEOUT_MS = 60_000;

/** A file's bytes streamed to disk, never held whole in memory (a video can be large on a small worker). */
export async function downloadTo(url: string, file: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  let out: string | null = null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok || !res.body) return null;
    const ext = path.extname(new URL(url).pathname) || path.extname(file.split(/[?#]/)[0] ?? '') || '.bin';
    out = path.join(os.tmpdir(), `check-before-${randomUUID()}${ext}`);
    await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), fs.createWriteStream(out));
    return out;
  } catch {
    // A part-written file is not left behind.
    if (out) fs.rmSync(out, { force: true });
    return null;
  }
}

/** The caller deletes the returned temp file when done with it (the agent does when its message finishes). */
export async function liveFetchFile(vertical: Vertical, file: string): Promise<string | null> {
  try {
    const url = /^https?:\/\//i.test(file) ? file : ((await liveSignFiles(vertical, [file])).get(file) ?? null);
    if (!url) return null;
    return await downloadTo(url, file);
  } catch {
    return null;
  }
}
