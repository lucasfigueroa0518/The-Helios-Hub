/**
 * Stories repository (plan §4). The app inserts and reads rows; the worker
 * claims and advances them. Every status change names the status it expects
 * and fails loudly when the row is elsewhere, so two workers (or a click and
 * a worker) can never both move a set.
 *
 *   requested → building → ready → approved → scheduled → publishing → published
 *                   ↘ failed / skipped     ↘ rejected            ↘ failed
 */
import { RUN_HANG_BACKSTOP_MINUTES } from '@/lib/content-runs/hang-guard';
import { itemGoneSql } from '@/lib/social-hub/reopen';
import { hasColumn } from '@/lib/social-hub/slots/columns';
import type { SetBy } from '@/lib/social-hub/slots/types';
import { SERIES_OF_VERTICAL, SETLESS_COMPONENT_PREFIX, STORY_VERTICALS, type StoryVertical } from '@/lib/social-hub/story-types';
import type { Queryable, StoriesDb } from '@/lib/stories/db';
import type { Backdrop, FrameData, FrameRole, Photo, Series, Style } from '@/lib/stories/render/types';
import { projectSet } from '@/lib/stories/spine';

export type SetStatus = 'requested' | 'building' | 'ready' | 'approved' | 'scheduled' | 'publishing' | 'published' | 'rejected' | 'failed' | 'skipped';

export type StorySet = {
  id: string;
  series: Series;
  ny_date: string;
  status: SetStatus;
  trigger: 'click' | 'auto';
  style: Style;
  payload: Record<string, unknown>;
  publish_at: string | null;
  /** Template mode: the Stories slot (minute of the New York day) this set fills; null for a legacy or hand-made set. */
  slot_minute: number | null;
  /** Who set its day and minute: 'person' once a person moved it (stories.sets.slot_by), else 'system'. */
  slotBy: SetBy;
  flagged: boolean;
  error: string | null;
  spend_usd: number;
  created_at: string;
  updated_at: string;
};

export type FrameRow = {
  id: string;
  set_id: string;
  seq: number;
  role: FrameRole;
  template: string | null;
  backdrop: Backdrop;
  copy: FrameData;
  photo: Photo | null;
  storage_path: string | null;
  jpeg_bytes: number | null;
  /** 'video' for AI Trivia's MP4 frames (storage_path is the MP4, poster_path its JPEG); 'image' everywhere else. */
  media: 'image' | 'video';
  poster_path: string | null;
  media_bytes: number | null;
  review: Record<string, unknown> | null;
  flagged: boolean;
  ig_container_id: string | null;
  ig_media_id: string | null;
  published_at: string | null;
};

export type NewFrame = { seq: number; role: FrameRole; template?: string | null; backdrop: Backdrop; copy: FrameData; photo?: Photo | null };
export type NewCandidate = {
  origin: 'reels' | 'carousel' | 'catalog' | 'github' | 'generated' | 'model';
  ref: string;
  payload?: Record<string, unknown>;
  jev?: Record<string, unknown> | null;
  score?: number | null;
  chosen?: boolean;
  reason?: string | null;
};

/**
 * `stories.sets.slot_minute` read through the row's JSON, so every query
 * still runs on a database where db/stories_schema.sql has not added the
 * column yet (ruling R12: code may deploy first); there it reads null.
 */
export const SLOT_MINUTE_SQL = `(to_jsonb(sets)->>'slot_minute')::smallint`;

/** `stories.sets.slot_by` the same way (R12): 'system' where the column is missing or empty. */
export const SET_SLOT_BY_SQL = `CASE WHEN to_jsonb(sets)->>'slot_by' = 'person' THEN 'person' ELSE 'system' END`;

const SET_COLS = `id, series, to_char(ny_date, 'YYYY-MM-DD') AS ny_date, status, trigger, style, payload, publish_at, ${SLOT_MINUTE_SQL} AS slot_minute, ${SET_SLOT_BY_SQL} AS "slotBy", flagged, error,
  spend_usd::float8 AS spend_usd, created_at, updated_at`;
/**
 * The video columns (db/stories_ai_trivia.sql) read through the row's JSON, like SLOT_MINUTE_SQL (R12): before that
 * file is applied every frame reads as an image.
 */
const FRAME_MEDIA_COLS = `COALESCE(to_jsonb(frames)->>'media', 'image') AS media, to_jsonb(frames)->>'poster_path' AS poster_path,
  (to_jsonb(frames)->>'media_bytes')::int AS media_bytes`;
const FRAME_COLS = `id, set_id, seq, role, template, backdrop, copy, photo, storage_path, jpeg_bytes, ${FRAME_MEDIA_COLS}, review, flagged,
  ig_container_id, ig_media_id, published_at`;

/** The New York calendar date of an instant (posting windows are New York time, S-20). */
export function nyDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

export class StaleStatusError extends Error {
  constructor(setId: string, expected: SetStatus[], to: SetStatus) {
    super(`set ${setId} is not ${expected.join(' or ')}; cannot move it to ${to}`);
    this.name = 'StaleStatusError';
  }
}

async function move(db: Queryable, setId: string, from: SetStatus[], to: SetStatus, extra = '', params: unknown[] = []): Promise<StorySet> {
  const { rows } = await db.query<StorySet>(
    `UPDATE stories.sets SET status = $2, updated_at = now()${extra ? `, ${extra}` : ''}
      WHERE id = $1 AND status = ANY($3::text[]) RETURNING ${SET_COLS}`,
    [setId, to, from, ...params],
  );
  if (!rows[0]) throw new StaleStatusError(setId, from, to);
  // Every transition re-projects the set onto the lifecycle spine (D44), in the same transaction when there is one.
  await projectSet(db, setId);
  return rows[0];
}

/** Re-project a frame's set after a frame or capture changes (D44). */
async function projectFrameSet(db: Queryable, frameId: string): Promise<void> {
  const { rows } = await db.query<{ set_id: string }>(`SELECT set_id::text AS set_id FROM stories.frames WHERE id = $1`, [frameId]);
  if (rows[0]) await projectSet(db, rows[0].set_id);
}

/* ── Sets ─────────────────────────────────────────────────────────── */

/** Local test runs set HELIOS_RUN_MODE=development; the VM leaves it unset, so production is the safe default. */
const runMode = process.env.HELIOS_RUN_MODE === 'development' ? 'development' : 'production';

/**
 * Ask for a set (Generate, or the scheduler for an auto series). One live set
 * per series per day and slot (`slotMinute`, template mode; null is the
 * series' one set of the day): a second request returns the existing one,
 * `created: false`. Before db/stories_multi_slot.sql runs, the one-a-day index
 * refuses a second slot's set: the day's live set comes back, `created: false`.
 */
export async function requestSet(
  db: Queryable,
  input: { series: Series; nyDate: string; trigger: 'click' | 'auto'; style: Style; requestedBy?: string; slotMinute?: number | null },
): Promise<{ set: StorySet; created: boolean }> {
  const slotMinute = input.slotMinute ?? null;
  // The column is named only for a slot set (template mode), so a legacy request runs before the schema has it (R12).
  const params: unknown[] = [input.series, input.nyDate, input.trigger, input.style, input.requestedBy ?? null, runMode];
  const { rows } = await db.query<StorySet>(
    slotMinute === null
      ? `INSERT INTO stories.sets (series, ny_date, trigger, style, requested_by, mode)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING
         RETURNING ${SET_COLS}`
      : `INSERT INTO stories.sets (series, ny_date, trigger, style, requested_by, mode, slot_minute)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING
         RETURNING ${SET_COLS}`,
    slotMinute === null ? params : [...params, slotMinute],
  );
  if (rows[0]) return { set: rows[0], created: true };
  const existing = await db.query<StorySet>(
    `SELECT ${SET_COLS} FROM stories.sets WHERE series = $1 AND ny_date = $2 AND coalesce(${SLOT_MINUTE_SQL}, -1) = coalesce($3::smallint, -1)
        AND status NOT IN ('rejected', 'failed', 'skipped')`,
    [input.series, input.nyDate, slotMinute],
  );
  if (existing.rows[0]) return { set: existing.rows[0], created: false };
  // Until db/stories_multi_slot.sql drops the one-a-day index (R25), the day's live set holds every slot back.
  const day = await db.query<StorySet>(
    `SELECT ${SET_COLS} FROM stories.sets WHERE series = $1 AND ny_date = $2 AND status NOT IN ('rejected', 'failed', 'skipped')
      ORDER BY created_at LIMIT 1`,
    [input.series, input.nyDate],
  );
  if (!day.rows[0]) throw new Error(`stories.sets refused a ${input.series} set for ${input.nyDate} with no live set in the way`);
  return { set: day.rows[0], created: false };
}

/** The worker takes the oldest requested set (skipping any another worker holds). */
export async function claimNextRequested(db: StoriesDb): Promise<StorySet | null> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `SELECT id FROM stories.sets WHERE status = 'requested' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    if (!rows[0]) return null;
    return move(tx, rows[0].id, ['requested'], 'building', 'claimed_at = now()');
  });
}

/** A build that died mid-way stays `building` and blocks the day. Hand it back so the next pass tries again. */
export async function releaseStaleBuilds(db: StoriesDb, olderThanMinutes = RUN_HANG_BACKSTOP_MINUTES /* hang guard only; long builds are normal */): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE stories.sets
        SET status = 'requested', error = 'the previous build stopped before it finished; trying again', updated_at = now()
      WHERE status = 'building' AND claimed_at < now() - ($1::int * interval '1 minute')
      RETURNING id`,
    [olderThanMinutes],
  );
  return rows.map((r) => r.id);
}

/**
 * Called once when helios-stories boots, before it claims anything: builds run only inside that one daemon, so a set
 * still `building` at boot died with the previous process (deploy restart). Handed back now, not after the 12 h
 * backstop, so the set is rebuilt the same day. Returns the released ids.
 */
export async function releaseBuildsAtStartup(db: StoriesDb): Promise<string[]> {
  return releaseStaleBuilds(db, 0);
}

export async function getSet(db: Queryable, setId: string): Promise<{ set: StorySet; frames: FrameRow[] } | null> {
  const { rows } = await db.query<StorySet>(`SELECT ${SET_COLS} FROM stories.sets WHERE id = $1`, [setId]);
  if (!rows[0]) return null;
  const frames = await db.query<FrameRow>(`SELECT ${FRAME_COLS} FROM stories.frames WHERE set_id = $1 ORDER BY seq`, [setId]);
  return { set: rows[0], frames: frames.rows };
}

/** `series`: one series, or a type's series (SS-1: Morning Download's list holds the retired series' history too). */
export async function listSets(db: Queryable, opts: { series?: Series | readonly Series[]; statuses?: SetStatus[]; since?: string; limit?: number } = {}): Promise<StorySet[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (typeof opts.series === 'string') where.push(`series = $${params.push(opts.series)}`);
  else if (opts.series) where.push(`series = ANY($${params.push([...opts.series])}::text[])`);
  if (opts.statuses?.length) where.push(`status = ANY($${params.push(opts.statuses)}::text[])`);
  if (opts.since) where.push(`ny_date >= $${params.push(opts.since)}`);
  const { rows } = await db.query<StorySet>(
    `SELECT ${SET_COLS} FROM stories.sets ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ny_date DESC, created_at DESC LIMIT $${params.push(opts.limit ?? 50)}`,
    params,
  );
  return rows;
}

/** A finished build: its payload, frames and every candidate considered, in one transaction. */
export async function saveBuild(
  db: StoriesDb,
  setId: string,
  build: { payload: Record<string, unknown>; frames: NewFrame[]; candidates: NewCandidate[] },
): Promise<FrameRow[]> {
  if (!build.frames.length) throw new Error('a set needs at least one frame');
  return db.transaction(async (tx) => {
    const { rows: current } = await tx.query<{ status: SetStatus }>(`SELECT status FROM stories.sets WHERE id = $1 FOR UPDATE`, [setId]);
    if (current[0]?.status !== 'building') throw new StaleStatusError(setId, ['building'], 'building');
    await tx.query(`DELETE FROM stories.frames WHERE set_id = $1`, [setId]);
    await tx.query(`DELETE FROM stories.candidates WHERE set_id = $1`, [setId]);
    const frames: FrameRow[] = [];
    for (const f of build.frames) {
      const { rows } = await tx.query<FrameRow>(
        `INSERT INTO stories.frames (set_id, seq, role, template, backdrop, copy, photo)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb) RETURNING ${FRAME_COLS}`,
        [setId, f.seq, f.role, f.template ?? null, f.backdrop, JSON.stringify(f.copy), f.photo ? JSON.stringify(f.photo) : null],
      );
      frames.push(rows[0]!);
    }
    for (const c of build.candidates) {
      await tx.query(
        `INSERT INTO stories.candidates (set_id, origin, ref, payload, jev, score, chosen, reason)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)`,
        [setId, c.origin, c.ref, JSON.stringify(c.payload ?? {}), c.jev ? JSON.stringify(c.jev) : null, c.score ?? null, c.chosen ?? false, c.reason ?? null],
      );
    }
    await tx.query(`UPDATE stories.sets SET payload = $2::jsonb, updated_at = now() WHERE id = $1`, [setId, JSON.stringify(build.payload)]);
    return frames;
  });
}

/**
 * After render and review: the stored JPEG, the review's verdict, and the
 * frame as rendered. The review may move settings that live inside the frame
 * data (layout family, photo focus, whether the photo shows); the caller
 * checks the words are unchanged (render-stage.ts) before saving.
 */
export async function saveFrameRender(
  db: Queryable,
  frameId: string,
  r: {
    storagePath: string;
    jpegBytes: number;
    review?: Record<string, unknown> | null;
    flagged?: boolean;
    backdrop?: Backdrop;
    template?: string | null;
    copy?: FrameData;
    photo?: Photo | null;
    /** A video frame (AI Trivia): storagePath is the MP4, posterPath its JPEG, jpegBytes the poster's size. */
    media?: 'image' | 'video';
    posterPath?: string | null;
    mediaBytes?: number | null;
  },
): Promise<void> {
  await db.query(
    `UPDATE stories.frames SET storage_path = $2, jpeg_bytes = $3, review = $4::jsonb, flagged = $5,
            backdrop = COALESCE($6, backdrop), template = COALESCE($7, template), copy = COALESCE($8::jsonb, copy),
            photo = CASE WHEN $10 THEN $9::jsonb ELSE photo END
      WHERE id = $1`,
    [frameId, r.storagePath, r.jpegBytes, r.review ? JSON.stringify(r.review) : null, r.flagged ?? false, r.backdrop ?? null, r.template ?? null,
      r.copy ? JSON.stringify(r.copy) : null, r.photo ? JSON.stringify(r.photo) : null, r.photo !== undefined],
  );
  // Only a frame that says its media touches the video columns, so image sets keep saving before they exist.
  if (r.media) {
    await db.query(`UPDATE stories.frames SET media = $2, poster_path = $3, media_bytes = $4 WHERE id = $1`, [frameId, r.media, r.posterPath ?? null, r.mediaBytes ?? null]);
  }
}

/** One frame's settings and render, as a Targeted Revision reads and writes them. */
/**
 * A frame as a revision reads and writes it. A video frame (media 'video': an AI Trivia clip or a Morning Download
 * story with a band clip) has its MP4 at `storagePath` and its poster JPEG at `posterPath`; `jpegBytes` is the
 * poster's size and `mediaBytes` the MP4's.
 */
export type FrameRevisionState = {
  copy: FrameData;
  photo: Photo | null;
  backdrop: Backdrop;
  template: string | null;
  storagePath: string | null;
  jpegBytes: number | null;
  media: 'image' | 'video';
  posterPath: string | null;
  mediaBytes: number | null;
};

/**
 * A Targeted Revision of ONE frame (lib/revisions/descriptions/stories.ts), and the set payload
 * derived from its frames, in one statement. Written only while the frame is still `expect`, unposted,
 * and its set is still in `statuses` with payload `expectPayload`; false when anything moved (nothing
 * is written then). `storagePath` is the revision's own JPEG (or, for a video frame, MP4) key and `posterPath` its
 * own poster key: an old file is never overwritten.
 * The review columns stay as the render stage left them.
 */
export async function saveFrameRevision(
  db: Queryable,
  frameId: string,
  r: { expect: FrameRevisionState; next: FrameRevisionState; expectPayload: Record<string, unknown>; payload: Record<string, unknown>; statuses: SetStatus[] },
): Promise<boolean> {
  const j = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
  const { rows } = await db.query<{ id: string }>(
    `WITH f AS (
       UPDATE stories.frames fr
          SET copy = $2::jsonb, photo = $3::jsonb, backdrop = $4, template = $5, storage_path = $6, jpeg_bytes = $7,
              media = $16, poster_path = $17, media_bytes = $18
        WHERE fr.id = $1 AND fr.ig_container_id IS NULL AND fr.ig_media_id IS NULL
          AND fr.copy = $8::jsonb AND fr.photo IS NOT DISTINCT FROM $9::jsonb AND fr.backdrop = $10
          AND fr.template IS NOT DISTINCT FROM $11 AND fr.storage_path IS NOT DISTINCT FROM $12
          AND COALESCE(fr.media, 'image') = $19 AND fr.poster_path IS NOT DISTINCT FROM $20
          AND EXISTS (SELECT 1 FROM stories.sets s WHERE s.id = fr.set_id AND s.status = ANY($13::text[]) AND s.payload = $14::jsonb)
        RETURNING fr.set_id)
     UPDATE stories.sets s SET payload = $15::jsonb, updated_at = now() FROM f WHERE s.id = f.set_id RETURNING s.id::text AS id`,
    [
      frameId,
      j(r.next.copy), j(r.next.photo), r.next.backdrop, r.next.template, r.next.storagePath, r.next.jpegBytes,
      j(r.expect.copy), j(r.expect.photo), r.expect.backdrop, r.expect.template, r.expect.storagePath,
      r.statuses, j(r.expectPayload), j(r.payload),
      r.next.media, r.next.posterPath, r.next.mediaBytes, r.expect.media, r.expect.posterPath,
    ],
  );
  return rows.length === 1;
}

export const markReady = (db: Queryable, setId: string, flagged: boolean) => move(db, setId, ['building'], 'ready', 'built_at = now(), flagged = $4', [flagged]);
export const markSkipped = (db: Queryable, setId: string, reason: string) => move(db, setId, ['requested', 'building'], 'skipped', 'error = $4', [reason]);
export const failSet = (db: Queryable, setId: string, error: string) =>
  move(db, setId, ['requested', 'building', 'ready', 'approved', 'scheduled', 'publishing'], 'failed', 'error = $4', [error.slice(0, 4000)]);

/** Lucas approves a built set (or an auto series approves itself). */
export const approveSet = (db: Queryable, setId: string) => move(db, setId, ['ready'], 'approved', 'approved_at = now()');

/** Lucas rejects a set; the reason is kept as feedback (plan §8). */
export async function rejectSet(db: StoriesDb, setId: string, fb: { tags?: string[]; note?: string; by?: string }): Promise<StorySet> {
  return db.transaction(async (tx) => {
    const set = await move(tx, setId, ['ready', 'approved', 'scheduled'], 'rejected');
    await tx.query(`INSERT INTO stories.feedback (set_id, verdict, tags, note, created_by) VALUES ($1, 'reject', $2::text[], $3, $4)`, [setId, fb.tags ?? [], fb.note ?? null, fb.by ?? null]);
    return set;
  });
}

/**
 * Sets whose spine item was deleted or rejected outside the Stories verbs (the hub's delete, a purge: 2026-11-29) are
 * rejected here too, as rejectSet would, so every Stories reader (the day's live set, the made-set ring, booking,
 * posting) treats them as gone and the series' day opens for a new set (lib/social-hub/reopen.ts). Only sets that have
 * not started posting. Returns the ids rejected.
 */
export async function rejectSetsGoneOnSpine(db: StoriesDb): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT s.id::text AS id FROM stories.sets s
      WHERE s.status IN ('ready', 'approved', 'scheduled') AND ${itemGoneSql(null, 's.id::text')}`,
  );
  const done: string[] = [];
  for (const { id } of rows) {
    try {
      await rejectSet(db, id, { note: 'Deleted or archived in the Social Hub.', by: 'spine' });
      done.push(id);
    } catch (err) {
      if (!(err instanceof StaleStatusError)) throw err;
    }
  }
  return done;
}

/** The minute it posts (S-20). Publish now is a schedule at now(). */
/** Book a set's minute. `unreviewed` (a Live type: no approval needed) also books a built set nobody approved yet. */
export const scheduleSet = (db: Queryable, setId: string, publishAt: Date, o: { unreviewed?: boolean } = {}) =>
  move(db, setId, o.unreviewed ? ['ready', 'approved', 'scheduled'] : ['approved', 'scheduled'], 'scheduled', 'publish_at = $4', [publishAt.toISOString()]);

/**
 * A person puts an approved set on another day or minute (Social Hub
 * Schedule here / move, D50). Its day moves with it, so the series' one
 * live set per day still holds (a clash is the unique index's 23505).
 * Never a set that is posting or posted. Re-projected like every move.
 * `slotMinute` (template mode, R15): the calendar slot it now sits in, so
 * the set's slot stays its time's; the column is named only then (R12).
 * `slotBy`: who moved it ('person' from the hub's place / move), so a
 * schedule save leaves a person's set alone; written only where
 * stories.sets.slot_by exists (R3), and omitted the mark stays.
 */
export async function rescheduleSet(db: Queryable, setId: string, nyDate: string, publishAt: Date, slotMinute: number | null = null, slotBy?: SetBy): Promise<StorySet> {
  const sets = ['ny_date = $4::date', 'publish_at = $5'];
  const params: unknown[] = [nyDate, publishAt.toISOString()];
  if (slotMinute !== null) {
    params.push(slotMinute);
    sets.push(`slot_minute = $${params.length + 3}`);
  }
  if (slotBy && (await hasColumn(db, 'stories', 'sets', 'slot_by'))) {
    params.push(slotBy);
    sets.push(`slot_by = $${params.length + 3}`);
  }
  return move(db, setId, ['approved', 'scheduled'], 'scheduled', sets.join(', '), params);
}

/**
 * The made-set ring (slotting 2026-11-29 R3): an evergreen made set (approved, or built and waiting for its Approve) that
 * won a day's slot from the set the night would make moves onto that day, never rebuilt. Its day and slot minute move
 * together (the uq_stories_sets_live_slot key; the minute is written only when either side has one, R12); status,
 * approval and frames stay, so the worker's step 3 books an approved one into the slot as usual. An unapproved one
 * records the passes it has had (`payload.rejoinPasses`, capped by REJOIN_MAX_UNAPPROVED). Re-projected like every move.
 */
export async function moveMadeSet(
  db: Queryable,
  setId: string,
  to: { nyDate: string; slotMinute: number | null; fromSlotMinute: number | null; unapprovedPasses?: number },
): Promise<StorySet> {
  const params: unknown[] = [setId, to.nyDate];
  const sets = ['ny_date = $2::date', 'publish_at = NULL', 'updated_at = now()'];
  if (to.slotMinute !== null || to.fromSlotMinute !== null) sets.push(`slot_minute = $${params.push(to.slotMinute)}::smallint`);
  if (to.unapprovedPasses != null) sets.push(`payload = payload || jsonb_build_object('rejoinPasses', $${params.push(to.unapprovedPasses)}::int)`);
  const { rows } = await db.query<StorySet>(
    `UPDATE stories.sets SET ${sets.join(', ')} WHERE id = $1 AND status IN ('approved', 'ready') RETURNING ${SET_COLS}`,
    params,
  );
  if (!rows[0]) throw new StaleStatusError(setId, ['approved', 'ready'], 'approved');
  await projectSet(db, setId);
  return rows[0];
}

/**
 * A set booked while its type was Live (no approval needed) whose minute came after the type went back to Approval:
 * nobody approved it, so it does not post (requiresApproval, D1). It goes back to `ready` to wait for a person and
 * its slot on the spine is cancelled, so the slot is free. False when the set was approved or is no longer booked.
 */
export async function returnUnapprovedSet(db: Queryable, setId: string): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE stories.sets SET status = 'ready', publish_at = NULL, updated_at = now()
      WHERE id = $1 AND status = 'scheduled' AND approved_at IS NULL RETURNING id`,
    [setId],
  );
  if (!rows[0]) return false;
  await db.query(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE legacy_id = $1::uuid AND status = 'scheduled'`,
    [setId, 'Booked while the type was Live; the type is in Approval now and nobody approved it, so it waits for a person.'],
  );
  await projectSet(db, setId);
  return true;
}

/** Scheduled sets whose minute has come, oldest first. `approved` says whether a person approved it (approved_at set). */
export async function dueSets(db: Queryable, now: Date = new Date()): Promise<Array<StorySet & { approved: boolean }>> {
  const { rows } = await db.query<StorySet & { approved: boolean }>(
    `SELECT ${SET_COLS}, approved_at IS NOT NULL AS approved FROM stories.sets WHERE status = 'scheduled' AND publish_at <= $1 ORDER BY publish_at`,
    [now.toISOString()],
  );
  return rows;
}

export const markPublishing = (db: Queryable, setId: string) => move(db, setId, ['scheduled'], 'publishing');
export const markPublished = (db: Queryable, setId: string) => move(db, setId, ['publishing'], 'published', 'published_at = now()');

export async function recordFrameContainer(db: Queryable, frameId: string, containerId: string): Promise<void> {
  await db.query(`UPDATE stories.frames SET ig_container_id = $2 WHERE id = $1`, [frameId, containerId]);
  await projectFrameSet(db, frameId);
}

export async function recordFramePublished(db: Queryable, frameId: string, mediaId: string, at: Date = new Date()): Promise<void> {
  await db.query(`UPDATE stories.frames SET ig_media_id = $2, published_at = $3 WHERE id = $1`, [frameId, mediaId, at.toISOString()]);
  await projectFrameSet(db, frameId);
}

/**
 * A published frame's permalink onto the set's hub attempt (it carries the first live frame's media id), so the
 * calendar opens the Story on Instagram. Only fills an empty one; a later frame's id matches no attempt and no-ops.
 */
export async function recordStoryPermalink(db: Queryable, mediaId: string, permalink: string): Promise<void> {
  await db.query(`UPDATE social_hub.publish_attempts SET permalink = $2 WHERE media_id = $1 AND permalink IS NULL`, [mediaId, permalink]);
}

/* ── History (repeat checks) ──────────────────────────────────────── */

export async function recordHistory(db: Queryable, series: Series, keys: string[], setId: string | null): Promise<void> {
  for (const key of new Set(keys.map((k) => k.trim()).filter(Boolean))) {
    await db.query(`INSERT INTO stories.history (series, key, set_id) VALUES ($1, $2, $3)`, [series, key, setId]);
  }
  if (series === 'morning_download' && setId) await recordWhatWeSaid(db, setId);
}

/**
 * Morning Download remembers what it said (Bald-Eagle 2026-11-12, D2): each history row of a published set gets the
 * headline its story frame ran (the set's own headline when the frame has none) and its intake story id, which
 * lib/stories/md-development.ts compares new coverage against. Only once db/bald_eagle_2026_11_12_md.sql has added
 * the columns; never fails the publish.
 */
async function recordWhatWeSaid(db: Queryable, setId: string): Promise<void> {
  try {
    if (!(await hasColumn(db, 'stories', 'history', 'headline')) || !(await hasColumn(db, 'stories', 'history', 'intake_story_id'))) return;
    await db.query(
      `UPDATE stories.history h
          SET headline = COALESCE(
                (SELECT f.copy->>'headline' FROM stories.frames f WHERE f.set_id = s.id AND f.role = 'story' ORDER BY f.seq OFFSET st.ord - 1 LIMIT 1),
                st.v->>'headline'),
              intake_story_id = st.v->>'storyId'
         FROM stories.sets s,
              LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.payload->'stories') = 'array' THEN s.payload->'stories' ELSE '[]'::jsonb END) WITH ORDINALITY AS st(v, ord)
        WHERE s.id = $1::uuid AND h.set_id = s.id AND h.series = 'morning_download' AND st.v->>'key' = h.key AND h.headline IS NULL`,
      [setId],
    );
  } catch {
    // The headline is a later set's comparison aid; the publish already happened.
  }
}

/** Keys shown in the last `days` days for a series (3 Morning Download, 90 Free vs. Paid; AI Trivia keys by cell, trivia:<cellId>). */
export async function recentKeys(db: Queryable, series: Series, days: number, now: Date = new Date()): Promise<Set<string>> {
  const { rows } = await db.query<{ key: string }>(
    `SELECT DISTINCT key FROM stories.history WHERE series = $1 AND shown_at > $2::timestamptz - make_interval(days => $3)`,
    [series, now.toISOString(), days],
  );
  return new Set(rows.map((r) => r.key));
}

/**
 * Keys other live sets of this series hold on the same New York date (their
 * build's `payload.historyKeys`), so two sets of one day never repeat a story
 * before either has posted (ruling R13). Rejected, failed and skipped sets
 * free their keys.
 */
export async function sameDayKeys(db: Queryable, series: Series, nyDate: string, exceptSetId: string): Promise<Set<string>> {
  const { rows } = await db.query<{ key: string }>(
    `SELECT DISTINCT k.key FROM stories.sets s
       CROSS JOIN LATERAL jsonb_array_elements_text(
         CASE WHEN jsonb_typeof(s.payload->'historyKeys') = 'array' THEN s.payload->'historyKeys' ELSE '[]'::jsonb END) AS k(key)
      WHERE s.series = $1 AND s.ny_date = $2::date AND s.id <> $3::uuid AND s.status NOT IN ('rejected', 'failed', 'skipped')`,
    [series, nyDate, exceptSetId],
  );
  return new Set(rows.map((r) => r.key));
}

/* ── Costs and Jev logs ───────────────────────────────────────────── */

export type CostEvent = {
  setId?: string | null;
  vendor: 'anthropic' | 'jev' | 'web_search' | 'openai' | 'fal' | 'hf';
  component: string;
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  usd: number;
};

/** One cost event; the set's running spend moves with it. */
export async function recordCost(db: StoriesDb, e: CostEvent): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO stories.cost_events (set_id, vendor, component, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, usd)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [e.setId ?? null, e.vendor, e.component, e.model ?? null, e.inputTokens ?? 0, e.outputTokens ?? 0, e.cacheReadTokens ?? 0, e.cacheWriteTokens ?? 0, e.usd],
    );
    if (e.setId) await tx.query(`UPDATE stories.sets SET spend_usd = spend_usd + $2, updated_at = now() WHERE id = $1`, [e.setId, e.usd]);
  });
}

/** Set-less cost events by component: story-types.SETLESS_COMPONENT_PREFIX (SS-1). */
const SETLESS_PREFIX = SETLESS_COMPONENT_PREFIX;

/**
 * SQL for the Stories-format type a cost event belongs to (SS-1): its set's type (the series' vertical; retired
 * series are Morning Download's), or, for an event tied to no set, its component's. `c` is stories.cost_events,
 * `s` the LEFT JOINed stories.sets.
 */
export function costTypeSql(c = 'c', s = 's'): string {
  const others = STORY_VERTICALS.filter((v) => v !== 'stories');
  const bySeries = others.map((v) => `WHEN '${SERIES_OF_VERTICAL[v]}' THEN '${v}'`).join(' ');
  const byComponent = others.flatMap((v) => (SETLESS_PREFIX[v] ? [`WHEN ${c}.component LIKE '${SETLESS_PREFIX[v]}%' THEN '${v}'`] : [])).join(' ');
  return `(CASE WHEN ${s}.id IS NOT NULL THEN (CASE ${s}.series ${bySeries} ELSE 'stories' END) ${byComponent} ELSE 'stories' END)`;
}

/** One type's spend on one New York day (SS-1: each type's daily cap counts only its own sets and set-less work). */
export async function typeDaySpendUsd(db: Queryable, vertical: StoryVertical, now: Date = new Date()): Promise<number> {
  const { rows } = await db.query<{ usd: number }>(
    `SELECT COALESCE(sum(c.usd), 0)::float8 AS usd FROM stories.cost_events c LEFT JOIN stories.sets s ON s.id = c.set_id
      WHERE (c.created_at AT TIME ZONE 'America/New_York')::date = $1::date AND ${costTypeSql()} = $2`,
    [nyDate(now), vertical],
  );
  return rows[0]?.usd ?? 0;
}

/** Engine-wide spend on one New York day (every type together). */
export async function daySpendUsd(db: Queryable, now: Date = new Date()): Promise<number> {
  const { rows } = await db.query<{ usd: number }>(
    `SELECT COALESCE(sum(usd), 0)::float8 AS usd FROM stories.cost_events
      WHERE (created_at AT TIME ZONE 'America/New_York')::date = $1::date`,
    [nyDate(now)],
  );
  return rows[0]?.usd ?? 0;
}

/** Spend this New York calendar month, for the engine-wide monthly watch (plan §9). */
export async function monthSpendUsd(db: Queryable, now: Date = new Date()): Promise<number> {
  const month = nyDate(now).slice(0, 7);
  const { rows } = await db.query<{ usd: number }>(
    `SELECT COALESCE(sum(usd), 0)::float8 AS usd FROM stories.cost_events
      WHERE to_char(created_at AT TIME ZONE 'America/New_York', 'YYYY-MM') = $1`,
    [month],
  );
  return rows[0]?.usd ?? 0;
}

export async function recordJevLog(
  db: Queryable,
  log: { setId?: string | null; component: string; questionSetId: string; questionSetVersion: string; resolvedModel?: string | null; state: unknown; answers: unknown; inputTokens?: number },
): Promise<void> {
  await db.query(
    `INSERT INTO stories.jev_logs (set_id, component, question_set_id, question_set_version, resolved_model, state, answers, input_tokens)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [log.setId ?? null, log.component, log.questionSetId, log.questionSetVersion, log.resolvedModel ?? null, JSON.stringify(log.state), JSON.stringify(log.answers), log.inputTokens ?? 0],
  );
}

/* ── Insights (plan §7) ───────────────────────────────────────────── */

export type FrameMetrics = {
  reach?: number | null;
  views?: number | null;
  replies?: number | null;
  shares?: number | null;
  follows?: number | null;
  profile_visits?: number | null;
  total_interactions?: number | null;
  taps_forward?: number | null;
  taps_back?: number | null;
  exits?: number | null;
  swipe_forward?: number | null;
};

const METRIC_COLS: Array<keyof FrameMetrics> = ['reach', 'views', 'replies', 'shares', 'follows', 'profile_visits', 'total_interactions', 'taps_forward', 'taps_back', 'exits', 'swipe_forward'];

export async function recordInsights(db: Queryable, frameId: string, m: FrameMetrics, raw: unknown, final: boolean, at: Date = new Date()): Promise<void> {
  await db.query(
    `INSERT INTO stories.insights (frame_id, captured_at, final, ${METRIC_COLS.join(', ')}, raw)
     VALUES ($1, $2, $3, ${METRIC_COLS.map((_, i) => `$${i + 4}`).join(', ')}, $${METRIC_COLS.length + 4}::jsonb)`,
    [frameId, at.toISOString(), final, ...METRIC_COLS.map((c) => m[c] ?? null), JSON.stringify(raw ?? {})],
  );
  await projectFrameSet(db, frameId);
}

/**
 * Published frames still worth polling: live (under 24 hours), no final
 * capture yet, and either never captured or not captured in `everyMinutes`.
 */
export async function framesDueForInsights(db: Queryable, opts: { now?: Date; everyMinutes?: number } = {}): Promise<Array<{ id: string; ig_media_id: string; published_at: string }>> {
  const now = (opts.now ?? new Date()).toISOString();
  const { rows } = await db.query<{ id: string; ig_media_id: string; published_at: string }>(
    `SELECT f.id, f.ig_media_id, f.published_at FROM stories.frames f
      WHERE f.ig_media_id IS NOT NULL
        AND f.published_at > $1::timestamptz - interval '24 hours'
        AND NOT EXISTS (SELECT 1 FROM stories.insights i WHERE i.frame_id = f.id AND i.final)
        -- Due every everyMinutes, and once more as soon as it is 23 hours old: the final
        -- capture must land before the 24-hour cutoff above drops the frame.
        AND (
          NOT EXISTS (SELECT 1 FROM stories.insights i WHERE i.frame_id = f.id AND i.captured_at > $1::timestamptz - make_interval(mins => $2))
          OR f.published_at <= $1::timestamptz - interval '23 hours'
        )
      ORDER BY f.published_at`,
    [now, opts.everyMinutes ?? 120],
  );
  return rows;
}

/**
 * Take a set off the calendar (the hub's Unschedule): approved or scheduled
 * goes back to ready, unapproved and with no minute, and its slot on the spine
 * is cancelled. A set that is posting or has posted can't be unscheduled.
 */
export async function unscheduleSet(db: Queryable, setId: string): Promise<{ ok: boolean; note: string }> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE stories.sets SET status = 'ready', approved_at = NULL, publish_at = NULL, updated_at = now()
      WHERE id = $1 AND status IN ('approved', 'scheduled') RETURNING id`,
    [setId],
  );
  if (!rows[0]) return { ok: false, note: 'It isn’t approved or scheduled, or it is posting or has posted, so there is nothing to unschedule.' };
  await db.query(
    `UPDATE social_hub.schedule SET status = 'cancelled', error = $2 WHERE legacy_id = $1::uuid AND status = 'scheduled'`,
    [setId, 'Taken off the calendar by a person (unscheduled). It is not approved any more.'],
  );
  await projectSet(db, setId);
  return { ok: true, note: 'Unscheduled. It is not approved any more; approve it again when you want it to post.' };
}
