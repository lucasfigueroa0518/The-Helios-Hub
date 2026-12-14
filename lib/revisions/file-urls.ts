/**
 * Before | After needs links the browser can load. A kit message's `snapshot.files` and `after_files` are
 * storage keys (posts/<slug>/slide-01.jpg, lfd/…, jobs/<id>/video.mp4) in each type's own private bucket, so
 * the revisions read route signs them here with the helper that type already uses for its media. Absolute
 * URLs (and hub paths starting with `/`) are left alone. Only the row the box shows is signed, so a poll
 * costs at most one row's files.
 */
import type { Vertical } from '@/lib/social-hub/types';

import type { BoxRow } from './box-state';

/** key -> signed URL; a key that could not be signed is left out. */
export type SignFiles = (vertical: Vertical, keys: string[]) => Promise<Map<string, string>>;

export const isAbsoluteFile = (f: string) => /^(?:https?:|data:|blob:)/i.test(f) || f.startsWith('/');

/**
 * Signs the files of the row the box shows (the newest that is not a change or gap row). One URL per key, so the
 * same file on both sides stays the same link (Before | After marks changes by comparing them). A key that
 * could not be signed is dropped rather than drawn broken.
 */
export async function signShownFiles(rows: BoxRow[], vertical: Vertical, sign: SignFiles): Promise<BoxRow[]> {
  const shown = [...rows].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1)).find((r) => r.kind !== 'change' && r.kind !== 'gap');
  if (!shown || (!shown.beforeFiles?.length && !shown.afterFiles?.length)) return rows;
  const keys = [...new Set([...(shown.beforeFiles ?? []), ...(shown.afterFiles ?? [])].filter((f) => f && !isAbsoluteFile(f)))];
  const urls = keys.length ? await sign(vertical, keys) : new Map<string, string>();
  const map = (files: string[] | null | undefined) =>
    files == null ? files : files.flatMap((f) => (isAbsoluteFile(f) ? [f] : urls.has(f) ? [urls.get(f)!] : []));
  return rows.map((r) => (r.id === shown.id ? { ...r, beforeFiles: map(r.beforeFiles), afterFiles: map(r.afterFiles) } : r));
}
