import { dbQuery } from '@/lib/db';
import { usualSeconds } from '@/lib/content-type/pool-rules';
import type { ProgressItem } from '@/lib/content-type/progress';
import type { Vertical } from '@/lib/social-hub/types';

/**
 * Regenerates the run poll (lib/content-type/progress.ts readProgress) does not see yet (D6, 2026-12-15), as run-poll
 * items named by the post's idea (`topicId`), so the pool's own-run match (bits.tsx ownPostRun) marks the post
 * Regenerating with the time so far and the usual time. Read only.
 * - Carousels: a one-story rerun (social.rerun_requests) waits as `requested` before the worker opens its run, and the
 *   run it opens names no story; the request names the story. Usual time: past reruns, start to finish.
 * - Text on Screen: the idea's rebuild (reels.finish_requests, active) has no run row the poll reads. Usual time: past
 *   finished rebuilds, request to done.
 * Every other type's regenerate is already in the poll (Explainers and AI Drama by topic or pitch; AI Events' Rebuild
 * post as the type's run).
 */
export async function readRegenerateProgress(type: Vertical): Promise<ProgressItem[]> {
  if (type === 'carousels') {
    const { rows } = await dbQuery(
      `SELECT id::text, story_id, status, requested_at::text AS requested_at, started_at::text AS started_at
         FROM social.rerun_requests WHERE status IN ('requested', 'running') ORDER BY requested_at`,
    );
    if (!rows.length) return [];
    const past = await dbQuery(
      `SELECT extract(epoch FROM finished_at - started_at) AS secs FROM social.rerun_requests
        WHERE status = 'ok' AND started_at IS NOT NULL AND finished_at IS NOT NULL ORDER BY requested_at DESC LIMIT 15`,
    );
    const typical = usualSeconds(past.rows.map((r) => Number(r.secs)));
    return rows.map((r) => ({
      id: `rerun:${r.id}`, label: 'Carousel rerun', state: r.status === 'running' ? 'running' : 'queued', stage: null, error: null,
      topicId: String(r.story_id), requestedAt: r.requested_at, startedAt: r.started_at, typicalSeconds: typical,
    }));
  }
  if (type === 'reels') {
    const { rows } = await dbQuery(
      `SELECT post_idea_id::text AS post_idea_id, requested_at::text AS requested_at
         FROM reels.finish_requests WHERE status = 'active' ORDER BY requested_at`,
    );
    if (!rows.length) return [];
    const past = await dbQuery(
      `SELECT extract(epoch FROM updated_at - requested_at) AS secs FROM reels.finish_requests
        WHERE status = 'done' ORDER BY requested_at DESC LIMIT 15`,
    );
    const typical = usualSeconds(past.rows.map((r) => Number(r.secs)));
    return rows.map((r) => ({
      id: `finish:${r.post_idea_id}`, label: 'Text on Screen rebuild', state: 'running', stage: null, error: null,
      topicId: String(r.post_idea_id), requestedAt: r.requested_at, startedAt: r.requested_at, typicalSeconds: typical,
    }));
  }
  return [];
}
