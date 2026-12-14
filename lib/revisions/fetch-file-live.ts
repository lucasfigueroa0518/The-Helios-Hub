/**
 * The live fetcher for the checker's before images (stills.ts FetchFile): a stored file, given as a storage key or a
 * link, downloaded to a temp file. Keys are signed with the same per-type signer as the box's Before | After view.
 * Downloads only; never renders. Only the worker scripts wire this (tests inject their own).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import type { Vertical } from '@/lib/social-hub/types';

import { liveSignFiles } from './file-urls-live';

const FETCH_TIMEOUT_MS = 60_000;

export async function liveFetchFile(vertical: Vertical, file: string): Promise<string | null> {
  try {
    const url = /^https?:\/\//i.test(file) ? file : ((await liveSignFiles(vertical, [file])).get(file) ?? null);
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const ext = path.extname(new URL(url).pathname) || path.extname(file.split(/[?#]/)[0] ?? '') || '.bin';
    const out = path.join(os.tmpdir(), `check-before-${randomUUID()}${ext}`);
    fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    return out;
  } catch {
    return null;
  }
}
