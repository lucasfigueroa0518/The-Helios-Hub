/**
 * The live Before | After signer (lib/revisions/file-urls.ts): each type's own private bucket. Kept apart so the
 * revisions read handler stays pure and gets the signer from its route (tests/social-hub-scope.test.ts).
 */
import type { Vertical } from '@/lib/social-hub/types';

import type { SignFiles } from './file-urls';

const TTL_S = 3600;

type One = (key: string) => Promise<string>;

async function signerFor(vertical: Vertical): Promise<{ one?: One; many?: (keys: string[]) => Promise<Array<string | null>> }> {
  switch (vertical) {
    case 'carousels':
    case 'last_few_days':
    case 'ai_events':
    case 'field_notes':
    // Wild Card frames live in the same slides bucket (app/api/wild-card/frames/[postId]/[n]/route.ts signs them so).
    case 'wild_card': {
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
