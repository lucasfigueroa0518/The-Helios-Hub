import type { Vertical } from '@/lib/social-hub/types';

/**
 * Never posts mid-regenerate (D6, 2026-12-15). A due slot whose post is being regenerated is kept waiting: it stays
 * `scheduled`, untouched, and the next publisher tick after the regenerate ends releases it under the type's usual
 * rules. Holding (rather than cancelling) keeps the slot; a type that rebuilds the same post in place (AI Events) then
 * posts the new render in that slot, and a type that makes a new version (the rest) already took the old version off
 * the calendar and out of approval when the regenerate was accepted, so a slot still on it here was booked again by
 * hand.
 *
 * What marks "being regenerated" is read from each type's own records (no new table). Each query returns the
 * `native_ref` (Text on Screen: the post idea) of the made posts whose new render is queued or running:
 * - Carousels: an open one-story rerun (social.rerun_requests, requested or running) names the post it replaces.
 * - AI Events: a Rebuild post run (ai_events.runs, kind rebuild, requested or running) for the post's week.
 * - Explainers: a newer job of the same topic is requested or running while this finished job waits.
 * - AI Drama Reels: a newer job of the same pitch is queued or running while this finished job waits.
 * - Text on Screen: the idea's rebuild (reels.finish_requests, active).
 * Stories-format types reject the old set on Regenerate (it never posts); Field Notes refuses a rebuild; Last Few Days
 * and Wild Card have no Regenerate. They read as none.
 */
/**
 * A regenerate request or job older than this is stuck (S1): it no longer holds its post's slot, so a forgotten request
 * never keeps a slot forever and a news post never posts hours late after a hang.
 */
export const REGENERATE_STALE_HOURS = 6;
const FRESH = (col: string) => `${col} > now() - interval '${REGENERATE_STALE_HOURS} hours'`;

export const REGENERATING_REFS_SQL: Partial<Record<Vertical, string>> = {
  carousels: `SELECT post_id::text AS ref FROM social.rerun_requests WHERE status IN ('requested', 'running') AND ${FRESH('requested_at')}`,
  ai_events: `SELECT p.id::text AS ref FROM ai_events.posts p
               WHERE p.status <> 'published'
                 AND EXISTS (SELECT 1 FROM ai_events.runs r
                              WHERE r.kind = 'rebuild' AND r.status IN ('requested', 'running') AND r.week_key = p.week_key
                                AND ${FRESH('r.requested_at')})`,
  explainers: `SELECT j.id::text AS ref FROM explainers.jobs j
                WHERE j.status = 'ok'
                  AND EXISTS (SELECT 1 FROM explainers.jobs n
                               WHERE n.topic_id = j.topic_id AND n.id <> j.id AND n.status IN ('requested', 'running')
                                 AND n.requested_at > j.requested_at AND ${FRESH('n.requested_at')})`,
  reel_ai_drama: `SELECT j.id::text AS ref FROM reel_ai_drama.jobs j
                   WHERE j.status = 'ok'
                     AND EXISTS (SELECT 1 FROM reel_ai_drama.jobs n
                                  WHERE n.pitch_id = j.pitch_id AND n.id <> j.id AND n.status IN ('queued', 'running')
                                    AND n.requested_at > j.requested_at AND ${FRESH('n.requested_at')})`,
  reels: `SELECT post_idea_id::text AS ref FROM reels.finish_requests WHERE status = 'active' AND ${FRESH('requested_at')}`,
};

/**
 * Superseded (review M3): a made version that a newer version of the same post replaced (Regenerate, or any newer
 * render of the same story / topic / pitch / idea) never posts, in any state. In Live approval does not gate, so the
 * regenerate's unschedule alone is not enough: the night ring or a Live booking could put the old version back on the
 * calendar. A newer version in progress or made counts; a newer one that failed does not (the old one stays the post).
 * Each entry is a SQL condition on `ref`, the version's native ref as the slot names it (Text on Screen: the slot's
 * video job, since its slot names the idea and posts the idea's newest video unless it was pinned to one).
 * Stories-format types reject the old set on Regenerate; AI Events rebuilds in place; the rest have no versions.
 */
export const SUPERSEDED_SQL: Partial<Record<Vertical, (ref: string) => string>> = {
  carousels: (ref) => `EXISTS (SELECT 1 FROM social.rerun_requests sr WHERE sr.post_id::text = ${ref}
                        AND (sr.status IN ('requested', 'running') OR (sr.status = 'ok' AND sr.new_post_id IS NOT NULL)))`,
  explainers: (ref) => `EXISTS (SELECT 1 FROM explainers.jobs so JOIN explainers.jobs sn
                          ON sn.topic_id = so.topic_id AND sn.id <> so.id AND sn.requested_at > so.requested_at
                         WHERE so.id::text = ${ref} AND sn.status IN ('requested', 'running', 'ok'))`,
  reel_ai_drama: (ref) => `EXISTS (SELECT 1 FROM reel_ai_drama.jobs so JOIN reel_ai_drama.jobs sn
                             ON sn.pitch_id = so.pitch_id AND sn.id <> so.id AND sn.requested_at > so.requested_at
                            WHERE so.id::text = ${ref} AND sn.status IN ('queued', 'running', 'ok'))`,
  reels: (ref) => `EXISTS (SELECT 1 FROM reels.video_jobs so JOIN reels.video_jobs sn
                     ON sn.post_idea_id = so.post_idea_id AND sn.id <> so.id AND sn.requested_at > so.requested_at
                    WHERE so.id::text = ${ref} AND sn.status IN ('requested', 'running', 'ok'))`,
};

/** The note on a slot cancelled because its version was superseded. Not a person's rejection. */
export const SUPERSEDED_NOTE = 'A newer version of this post was made (Regenerate), so this older version was not posted.';

export type RefQuery = (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;

const warnRead = (what: string, vertical: Vertical, err: unknown) =>
  console.warn(`[regenerating] ${what} read failed for ${vertical}; reading as none: ${err instanceof Error ? err.message : String(err)}`);

/**
 * The refs of this type's posts being regenerated now. Read once per release pass. A type with no Regenerate reads as
 * none. A read that fails (a database without the type's schema) also reads as none, logged, so it can never stop the
 * type's other slots from posting; the regenerate's own unschedule stays the first guard.
 */
export async function regeneratingRefs(query: RefQuery, vertical: Vertical): Promise<ReadonlySet<string>> {
  const sql = REGENERATING_REFS_SQL[vertical];
  if (!sql) return new Set();
  try {
    const { rows } = await query(sql);
    return new Set(rows.map((r) => String(r.ref)));
  } catch (err) {
    warnRead('regenerating', vertical, err);
    return new Set();
  }
}

/** Which of `refs` are superseded (SUPERSEDED_SQL). A type with no versions, or a failed read (logged), reads as none. */
export async function supersededRefs(query: RefQuery, vertical: Vertical, refs: ReadonlyArray<string | null | undefined>): Promise<ReadonlySet<string>> {
  const cond = SUPERSEDED_SQL[vertical];
  const list = [...new Set(refs.filter((r): r is string => r != null).map(String))];
  if (!cond || !list.length) return new Set();
  try {
    const { rows } = await query(`SELECT r AS ref FROM unnest($1::text[]) AS r WHERE ${cond('r')}`, [list]);
    return new Set(rows.map((r) => String(r.ref)));
  } catch (err) {
    warnRead('superseded', vertical, err);
    return new Set();
  }
}

/** The one rule: a due slot whose post is regenerating waits (kept scheduled, not released, not cancelled). */
export function waitsForRegenerate(ref: string | null | undefined, regenerating: ReadonlySet<string>): boolean {
  return ref != null && regenerating.has(String(ref));
}

/** The one rule for a superseded version: its due slot is cancelled (SUPERSEDED_NOTE), never released. */
export function isSuperseded(ref: string | null | undefined, superseded: ReadonlySet<string>): boolean {
  return ref != null && superseded.has(String(ref));
}

/** The note a Post now / Hard publish gets while its post regenerates (S2). */
export const REGENERATING_PUBLISH_NOTE = 'This post is regenerating; it can post once the new version is ready.';

/**
 * The server side of the Regenerate lock (S2): Hard publish / Publish now / Force post call this first and refuse with
 * 409 REGENERATING_PUBLISH_NOTE while it is true. `ref` is the ref REGENERATING_REFS_SQL returns for the type.
 */
export async function isRegenerating(query: RefQuery, vertical: Vertical, ref: string | null | undefined): Promise<boolean> {
  if (ref == null || !REGENERATING_REFS_SQL[vertical]) return false;
  return waitsForRegenerate(ref, await regeneratingRefs(query, vertical));
}
