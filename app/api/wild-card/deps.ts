import { randomUUID } from 'node:crypto';

import { dbQuery } from '@/lib/db';
import type { Q } from '@/lib/wild-card/db/types';
import { nyDateOf } from '@/lib/social-hub/time';

import type { MakeDeps, ReviewDeps, SeedDeps } from './handlers';

/** The live deps of the Wild Card routes: the app database (wild_card schema) and the slides bucket. Server only. */
export const liveQ: Q = (text, params) => dbQuery(text, params) as Promise<{ rows: any[] }>;

export async function seedDeps(): Promise<SeedDeps> {
  const [{ insertSeed }, { mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([
    import('@/lib/wild-card/db/seeds'),
    import('@/lib/media-bucket'),
    import('@/lib/social/overnight/config'),
  ]);
  const bucket = mediaBucket(SLIDE_BUCKET);
  return { q: liveQ, newId: randomUUID, upload: (path, body, type) => bucket.upload(path, body, type), insertSeed };
}

export async function makeDeps(): Promise<MakeDeps> {
  const [{ getIdea, moveIdeaState }, { insertRun }] = await Promise.all([import('@/lib/wild-card/db/ideas'), import('@/lib/wild-card/db/runs')]);
  return { q: liveQ, getIdea, moveIdeaState, insertRun };
}

export async function reviewDeps(): Promise<ReviewDeps> {
  const [{ getPost, setReviewState }, { liveContentActions }] = await Promise.all([import('@/lib/wild-card/db/posts'), import('@/lib/publishing/actions/live')]);
  return { q: liveQ, actions: async () => (await liveContentActions()).wild_card, getPost, setReviewState, today: () => nyDateOf(new Date())! };
}
