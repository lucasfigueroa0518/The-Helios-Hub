// Undo for a Wild Card revise, kept apart from the post maker: the hub's revisions registry imports it, so it must
// not pull the generator (and react-dom/server) into the web app's bundle.
import type { FrameRef } from '@/lib/wild-card/db/types';
import type { Post } from '@/lib/wild-card/generator/post-types';
import type { HubDb, JobBase } from './deps';

type UndoDb = Pick<HubDb, 'getRun' | 'updatePost' | 'logReview' | 'updateRun'>;

/** The four calls Undo makes, straight on the Wild Card tables (dbHub would pull in the live engine). */
function undoDb(q: JobBase['q']): UndoDb {
  const posts = () => import('@/lib/wild-card/db/posts');
  const runs = () => import('@/lib/wild-card/db/runs');
  return {
    getRun: async (id) => (await runs()).getRun(q, id),
    updatePost: async (id, patch) => (await posts()).updatePost(q, id, patch),
    logReview: async (postId, action, reason, by) => (await posts()).logReview(q, postId, action, reason ?? null, by ?? null),
    updateRun: async (id, patch) => (await runs()).updateRun(q, id, patch),
  };
}

/** The version a revise replaced, kept in its run's payload for Undo. */
export interface PreviousVersion {
  caption: string;
  frames: FrameRef[];
  post: Post | null;
}

/** Puts back the version a revise run replaced (its payload's `previous`); its cost stays spent. */
export async function undoRevise(o: { q: JobBase['q']; runId: string; db?: UndoDb; by?: string | null }): Promise<void> {
  const db = o.db ?? undoDb(o.q);
  const run = await db.getRun(o.runId);
  const previous = run?.payload.previous as PreviousVersion | undefined;
  if (!run?.ref || !previous) throw new Error(`revise run ${o.runId} has no version to undo`);
  if (run.payload.undoneAt) throw new Error(`revise run ${o.runId} was already undone`);
  await db.updatePost(run.ref, { post: previous.post, caption: previous.caption, frames: previous.frames });
  await db.logReview(run.ref, 'revise', `undo: ${String(run.payload.instruction ?? '').slice(0, 900)}`, o.by ?? null);
  await db.updateRun(run.id, { payload: { ...run.payload, undoneAt: new Date().toISOString() } });
}
