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

const TTL_S = 3600;

export const isAbsoluteFile = (f: string) => /^(?:https?:|data:|blob:)/i.test(f) || f.startsWith('/');

type One = (key: string) => Promise<string>;

async function signerFor(vertical: Vertical): Promise<{ one?: One; many?: (keys: string[]) => Promise<Array<string | null>> }> {
  switch (vertical) {
    case 'carousels':
    case 'last_few_days':
    case 'ai_events':
    case 'field_notes': {
      const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
      const bucket = mediaBucket(SLIDE_BUCKET);
      return { one: (k) => bucket.sign(k, TTL_S) };
    }
    case 'stories':
    case 'ai_trivia':
    case 'real_or_ai': {
      const { createStoriesStorage } = await import('@/lib/stories/storage');
      const storage = createStoriesStorage();
      return { many: (keys) => storage.signMany(keys, TTL_S) };
    }
    case 'reels': {
      const { signFrameObject } = await import('@/lib/reels/visual/storage');
      return { one: (k) => signFrameObject(k, TTL_S) };
    }
    case 'explainers':
    case 'reel_ai_drama': {
      const { signArtifact } = await import('@/lib/explainers/storage');
      return { one: (k) => signArtifact(k, TTL_S) };
    }
    default:
      return {};
  }
}

/** The live signer: each type's own bucket. Never throws; a key that fails is left out. */
export const liveSignFiles: SignFiles = async (vertical, keys) => {
  const out = new Map<string, string>();
  if (!keys.length) return out;
  try {
    const s = await signerFor(vertical);
    if (s.many) {
      const urls = await s.many(keys);
      keys.forEach((k, i) => {
        if (urls[i]) out.set(k, urls[i]!);
      });
    } else if (s.one) {
      const got = await Promise.allSettled(keys.map((k) => s.one!(k)));
      got.forEach((g, i) => {
        if (g.status === 'fulfilled') out.set(keys[i]!, g.value);
      });
    }
  } catch (e) {
    console.error('[revisions] could not sign Before | After files:', e instanceof Error ? e.message : String(e));
  }
  return out;
};

/**
 * Signs the files of the row the box shows (the newest that is not a change row). One URL per key, so the
 * same file on both sides stays the same link (Before | After marks changes by comparing them). A key that
 * could not be signed is dropped rather than drawn broken.
 */
export async function signShownFiles(rows: BoxRow[], vertical: Vertical, sign: SignFiles): Promise<BoxRow[]> {
  const shown = [...rows].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1)).find((r) => r.kind !== 'change');
  if (!shown || (!shown.beforeFiles?.length && !shown.afterFiles?.length)) return rows;
  const keys = [...new Set([...(shown.beforeFiles ?? []), ...(shown.afterFiles ?? [])].filter((f) => f && !isAbsoluteFile(f)))];
  const urls = keys.length ? await sign(vertical, keys) : new Map<string, string>();
  const map = (files: string[] | null | undefined) =>
    files == null ? files : files.flatMap((f) => (isAbsoluteFile(f) ? [f] : urls.has(f) ? [urls.get(f)!] : []));
  return rows.map((r) => (r.id === shown.id ? { ...r, beforeFiles: map(r.beforeFiles), afterFiles: map(r.afterFiles) } : r));
}
