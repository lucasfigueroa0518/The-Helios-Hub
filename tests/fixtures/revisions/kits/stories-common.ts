/**
 * The Stories family's shared fixture parts (Morning Download `stories`, `ai_trivia`, `real_or_ai`): one database with
 * the Stories schemas (openLocalStoriesDb, which the kit tests always used: stories, multi-slot, pool archive, the
 * social_hub spine, AI Trivia, Real or AI?, the split) plus the revisions schema, and the Env every Stories harness
 * hands the all-types battery. Status lives on stories.sets (lib/revisions/kits/stories/recipe.ts statusOf); the
 * stub unschedule runs the type's real un-approve (lib/stories/repository.ts unscheduleSet), which is DB-only.
 */
import path from 'node:path';

import type { StoriesKitDeps } from '@/lib/revisions/kits/stories/deps';
import type { RevisionKit } from '@/lib/revisions/kit';
import type { PostSnapshot, Vertical } from '@/lib/revisions/types';
import type { Query } from '@/lib/social/store/pg';
import { openLocalStoriesDb, schemaSql } from '@/lib/stories/local-db';
import { unscheduleSet } from '@/lib/stories/repository';

import { contentItem, type Env } from './harness';

/** The Stories test database plus the revisions schema (so a revision message can hang on the set). */
export async function openStoriesKitDb() {
  const { db, pg } = await openLocalStoriesDb();
  await pg.exec(schemaSql(path.join(process.cwd(), 'db', 'revisions_schema.sql')));
  const q: Query = async (text, params) => ({ rows: (await db.query(text, params)).rows as never[] });
  return { db, pg, q };
}

/** The type's real unschedule (DB only), for a stub deps' `unschedule`. */
export const realUnschedule: StoriesKitDeps['unschedule'] = (q, setId) => unscheduleSet({ query: async (t: string, p?: unknown[]) => ({ rows: (await q(t, p)).rows }) } as never, setId);

const SET_STATUS: Record<PostSnapshot['status'], string> = { review: 'ready', preview: 'building', approved: 'approved', scheduled: 'scheduled', published: 'published', rejected: 'rejected' };

/** The Env of a seeded Stories set. */
export async function storiesEnv(o: { vertical: Vertical; pg: { close(): Promise<void> }; q: Query; setId: string; kit: RevisionKit; calls: Record<string, unknown> }): Promise<Env> {
  const { q, setId } = o;
  const itemId = await contentItem(q, o.vertical, setId, 'story');
  return {
    q,
    kit: o.kit,
    refs: { setId },
    itemId,
    calls: o.calls,
    async setStatus(s) {
      await q(`UPDATE stories.sets SET status = $2, approved_at = CASE WHEN $2 IN ('approved', 'scheduled') THEN now() ELSE approved_at END WHERE id = $1::uuid`, [setId, SET_STATUS[s]]);
    },
    remove: async () => void (await q(`DELETE FROM stories.sets WHERE id = $1::uuid`, [setId])),
    changeFilesOutside: async () =>
      void (await q(`UPDATE stories.frames SET storage_path = storage_path || '.pipeline.jpg' WHERE set_id = $1::uuid AND seq = 1`, [setId])),
    close: () => o.pg.close(),
  };
}

/** A Stories-family recipe without the set's live status (it rides in the recipe; Undo and put-back restore content). */
export function withoutSetStatus(r: unknown): unknown {
  const x = JSON.parse(JSON.stringify(r)) as { set?: { status?: unknown } };
  if (x.set) delete x.set.status;
  return x;
}
