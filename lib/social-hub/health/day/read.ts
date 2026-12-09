import { zonedTime } from '@/lib/instagram/clock';
import { seriesLabel } from '@/lib/content-type/story-series';
import { explainersHubQuery, liveHubQuery, type HubQuery } from '@/lib/social-hub/db';
import type { ExpectedSlot } from '@/lib/social-hub/health/day/model';
import {
  dramaNightEvent, movedSetStatus, renderEvent, ringMoves, runEvent, scheduleEvent, storyBuildEvent, storySlotEvent, storyStateAtSlot, unbookedPostEvent, type DayEvent,
} from '@/lib/social-hub/health/day/rules';
import { loadSlots } from '@/lib/social-hub/slots/load';
import { addDays, nyDateOf, nyDayStart } from '@/lib/social-hub/time';
import { itemGoneSql } from '@/lib/social-hub/reopen';
import { isStoryVertical, STORY_VERTICALS, verticalOfSeries } from '@/lib/social-hub/story-types';
import type { Vertical } from '@/lib/social-hub/types';
import { verticalInfo } from '@/lib/social-hub/verticals';

/**
 * Reads every run and slot record for the New York days `from`..`to` (plan.md build contract). Read only, live on
 * every page load: nothing is stored. A source that can't be read is left out and named in `unread`, so the page
 * says which data is missing instead of colouring it.
 */

/** The publisher's heartbeat is stale past this (lib/publishing/publisher.ts HEARTBEAT_STALE_MS; copied so read code stays off that module). */
export const PUBLISHER_STALE_MS = 5 * 60_000;

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? null : String(v));
const iso = (v: unknown) => new Date(String(v)).toISOString();

/**
 * A made item's spine state: 'deleted' (content_items.deleted_at), 'rejected' (an approval said no), else null. The
 * same test as lib/social-hub/reopen.ts itemGoneSql, split so the slot line can say which.
 */
const goneSql = (verticals: readonly Vertical[], ref: string) => `CASE WHEN ${itemGoneSql(verticals, ref)} THEN
    CASE WHEN EXISTS (SELECT 1 FROM social_hub.content_items ci WHERE ci.vertical IN (${verticals.map((v) => `'${v}'`).join(', ')})
                         AND ci.native_ref = ${ref} AND ci.deleted_at IS NOT NULL) THEN 'deleted' ELSE 'rejected' END END`;

/**
 * When a made item was deleted or rejected: the earlier of the hub delete and the reject decision; a reject made in
 * the type's own table without a spine decision falls back to `ownRejectedAt`. So the slot is judged as it was at its time.
 */
const endedSql = (verticals: readonly Vertical[], ref: string, ownRejectedAt: string) => {
  const item = `ci.vertical IN (${verticals.map((v) => `'${v}'`).join(', ')}) AND ci.native_ref = ${ref}`;
  return `COALESCE(LEAST(
    (SELECT max(ci.deleted_at) FROM social_hub.content_items ci WHERE ${item}),
    (SELECT max(a.decided_at) FROM social_hub.approvals a JOIN social_hub.content_items ci ON ci.id = a.content_item_id WHERE ${item} AND a.decision = 'rejected')),
  ${ownRejectedAt})::text`;
};
const GONE_SET_SQL = goneSql(STORY_VERTICALS, 'stories.sets.id::text');
const ENDED_SET_SQL = endedSql(STORY_VERTICALS, 'stories.sets.id::text', `CASE WHEN stories.sets.status = 'rejected' THEN stories.sets.updated_at END`);

export type DayRead = { events: DayEvent[]; expected: ExpectedSlot[]; unread: string[]; publisher: 'worked' | 'failed' | 'none' };

/** Explainers and AI Drama live on the explainers' handle (D19); tests pass one handle for everything. */
function explainersHandle(q: HubQuery): Promise<HubQuery> {
  // Sharing the main database (EXPLAINERS_DB=supabase, no own URL): read through the same pool, not a second one.
  const shared = process.env.EXPLAINERS_DB === 'supabase' && !process.env.EXPLAINERS_DATABASE_URL?.trim();
  return q === liveHubQuery && !shared ? explainersHubQuery() : Promise.resolve(q);
}

/** At most this many reads at once: the pooler gives one page a handful of connections, and a burst of 14 times out. */
export const READ_CONCURRENCY = 4;
let active = 0;
const waiting: Array<() => void> = [];
function limit<T>(work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      active++;
      work().then(resolve, reject).finally(() => {
        active--;
        waiting.shift()?.();
      });
    };
    if (active < READ_CONCURRENCY) start();
    else waiting.push(start);
  });
}

export async function readDays(q: HubQuery, from: string, to: string, now: Date): Promise<DayRead> {
  const start = nyDayStart(from).toISOString();
  const end = nyDayStart(addDays(to, 1)).toISOString();
  const unread: string[] = [];
  const read = (label: string, handle: Promise<HubQuery> | HubQuery, text: string, params: unknown[]): Promise<Row[]> => limit(async () => {
    try {
      const h = await handle;
      // One retry: a cold pooler connection is sometimes reset on the first query of a burst.
      return ((await h(text, params).catch(() => h(text, params))).rows) as Row[];
    } catch (error) {
      unread.push(label);
      console.warn(JSON.stringify({ component: 'health', event: 'day_read_failed', source: label, error: error instanceof Error ? error.message : String(error) }));
      return [];
    }
  });
  const eq = explainersHandle(q);
  eq.catch(() => undefined);
  const w = [start, end];

  const [reels, carousels, lfd, aiEvents, fieldNotes, fnPosts, cycles, jobs, dramaNights, dramaJobs, sets, schedule, storyTypes, beat, slots] = await Promise.all([
    read('Text on Screen runs', q, `SELECT status, note AS stop_reason, NULL::text AS error, requested_at::text AS at FROM reels.runs WHERE trigger = 'scheduled' AND requested_at >= $1 AND requested_at < $2`, w),
    read('Carousel runs', q, `SELECT status, stop_reason, error, COALESCE(started_at, requested_at)::text AS at FROM social.runs WHERE kind = 'daily' AND trigger = 'scheduled' AND COALESCE(started_at, requested_at) >= $1 AND COALESCE(started_at, requested_at) < $2`, w),
    read('Last Few Days runs', q, `SELECT status, stop_reason, error, COALESCE(started_at, requested_at)::text AS at FROM lfd.runs WHERE trigger = 'scheduled' AND COALESCE(started_at, requested_at) >= $1 AND COALESCE(started_at, requested_at) < $2`, w),
    read('AI Events runs', q, `SELECT status, stop_reason, error, COALESCE(started_at, requested_at)::text AS at FROM ai_events.runs WHERE trigger = 'scheduled' AND kind = 'build' AND COALESCE(started_at, requested_at) >= $1 AND COALESCE(started_at, requested_at) < $2`, w),
    read('Field Notes runs', q, `SELECT status, stop_reason, error, COALESCE(started_at, requested_at)::text AS at FROM field_notes.runs WHERE trigger = 'scheduled' AND kind = 'build' AND COALESCE(started_at, requested_at) >= $1 AND COALESCE(started_at, requested_at) < $2`, w),
    // Field Notes books a slot only on approval: a made post with no booking on its own day is read here (root cause B).
    read('Field Notes posts', q,
      `SELECT p.ny_date::text AS ny_date, p.created_at::text AS created_at, ${goneSql(['field_notes'], 'p.id::text')} AS gone,
              ${endedSql(['field_notes'], 'p.id::text', `CASE WHEN p.status = 'rejected' THEN p.updated_at END`)} AS ended_at
         FROM field_notes.posts p
        WHERE p.ny_date >= $1::date AND p.ny_date <= $2::date
          AND NOT EXISTS (SELECT 1 FROM social_hub.schedule s JOIN social_hub.content_items ci ON ci.id = s.content_item_id
                           WHERE ci.vertical = 'field_notes' AND ci.native_ref = p.id::text AND s.ny_date = p.ny_date)`, [from, to]),
    // Nightly cycles only: a person's "Run the idea cycle now" is stamped trigger 'click' (db/idea_cycle_trigger_2026_12_08.sql).
    read('Explainer idea cycles', eq, `SELECT status, error, started_at::text AS at FROM explainers.idea_cycles WHERE trigger = 'auto' AND started_at >= $1 AND started_at < $2`, w),
    // Auto renders only (root cause D of the 12-08 audit): a person's click render is not the night's run, as Stories
    // counts only auto builds. trigger: 'auto' from the idea cycle / night fill, 'click' from a person (both CHECKs).
    // A render a person's forced cycle requested is stamped 'auto' too (the night's caps count it), so it is left out
    // by the cycle it ran under: requested between that 'click' cycle's start and finish (lib/explainers/lead.ts).
    read('Explainer renders', eq,
      `SELECT j.status, j.error, j.capped, j.requested_at::text AS at FROM explainers.jobs j
        WHERE j.trigger = 'auto' AND j.requested_at >= $1 AND j.requested_at < $2
          AND NOT EXISTS (SELECT 1 FROM explainers.idea_cycles c WHERE c.trigger = 'click' AND c.started_at <= j.requested_at
                           AND (c.finished_at IS NULL OR c.finished_at >= j.requested_at))`, w),
    read('AI Drama nights', eq, `SELECT status, skip_reason, error, started_at::text AS at FROM reel_ai_drama.nights WHERE started_at >= $1 AND started_at < $2`, w),
    read('AI Drama renders', eq, `SELECT status, error, capped, requested_at::text AS at FROM reel_ai_drama.jobs WHERE trigger = 'auto' AND requested_at >= $1 AND requested_at < $2`, w),
    read('Stories sets', q,
      `SELECT series, status, trigger, error, ny_date::text AS ny_date, publish_at::text AS publish_at, published_at::text AS published_at, created_at::text AS created_at,
              approved_at::text AS approved_at, ${GONE_SET_SQL} AS gone, ${ENDED_SET_SQL} AS ended_at
         FROM stories.sets WHERE mode = 'production' AND ((ny_date >= $3::date AND ny_date <= $4::date) OR (created_at >= $1 AND created_at < $2))
        ORDER BY created_at`, [start, end, from, to]),
    read('Calendar bookings', q,
      `SELECT s.vertical, s.status, s.error, s.ny_date::text AS ny_date, s.publish_at::text AS publish_at,
              EXISTS (SELECT 1 FROM social_hub.approvals ap WHERE ap.content_item_id = s.content_item_id AND ap.decision = 'approved' AND ap.decided_at <= s.publish_at) AS approved_by_slot,
              (SELECT max(a.finished_at)::text FROM social_hub.publish_attempts a WHERE a.content_item_id = s.content_item_id AND a.status = 'published') AS published_at
         FROM social_hub.schedule s WHERE s.ny_date >= $1::date AND s.ny_date <= $2::date`, [from, to]),
    read('Stories settings', q, `SELECT value FROM stories.settings WHERE key = 'types'`, []),
    read('Publisher heartbeat', q, `SELECT value FROM social_hub.settings WHERE key = 'publisher_heartbeat'`, []),
    limit(() => loadSlots(q, from, to)).catch(() => limit(() => loadSlots(q, from, to))).catch((error: unknown) => {
      unread.push('Calendar slots');
      console.warn(JSON.stringify({ component: 'health', event: 'day_read_failed', source: 'Calendar slots', error: error instanceof Error ? error.message : String(error) }));
      return new Map();
    }),
  ]);

  const events: DayEvent[] = [];
  const push = (e: DayEvent | null) => { if (e && e.day >= from && e.day <= to) events.push(e); };
  const base = (vertical: Vertical, at: unknown) => ({ vertical, at: iso(at), day: nyDateOf(String(at))! });

  for (const r of reels) push(runEvent({ ...base('reels', r.at), label: 'Night run', status: String(r.status), stopReason: s(r.stop_reason), error: s(r.error) }, now));
  for (const r of carousels) push(runEvent({ ...base('carousels', r.at), label: 'Carousel run', status: String(r.status), stopReason: s(r.stop_reason), error: s(r.error) }, now));
  for (const r of lfd) push(runEvent({ ...base('last_few_days', r.at), label: 'Last Few Days run', status: String(r.status), stopReason: s(r.stop_reason), error: s(r.error) }, now));
  for (const r of aiEvents) push(runEvent({ ...base('ai_events', r.at), label: 'AI Events run', status: String(r.status), stopReason: s(r.stop_reason), error: s(r.error) }, now));
  for (const r of fieldNotes) push(runEvent({ ...base('field_notes', r.at), label: 'Field Notes run', status: String(r.status), stopReason: s(r.stop_reason), error: s(r.error) }, now));
  // A skipped cycle stores no reason (lib/explainers/ideas/cycle.ts); nearly all are "the day is already filled", so it reads as nothing to make.
  for (const r of cycles) push(runEvent({ ...base('explainers', r.at), label: 'Idea cycle', status: String(r.status), stopReason: r.status === 'skipped' && !r.error ? 'quota-filled' : null, error: s(r.error) }, now));
  for (const r of jobs) push(renderEvent({ ...base('explainers', r.at), label: 'Explainer render', status: String(r.status), capped: Boolean(r.capped), error: s(r.error) }, now));
  for (const r of dramaNights) push(dramaNightEvent({ ...base('reel_ai_drama', r.at), status: String(r.status), skipReason: s(r.skip_reason), error: s(r.error) }, now));
  for (const r of dramaJobs) push(renderEvent({ ...base('reel_ai_drama', r.at), label: 'AI Drama render', status: String(r.status), capped: Boolean(r.capped), error: s(r.error) }, now));

  // Calendar slots for each day: when they are, for the empty-slot check and the Stories slot times.
  const expected: ExpectedSlot[] = [];
  const slotAt = (day: string, minute: number) => {
    const [y, m, d] = day.split('-').map(Number) as [number, number, number];
    return zonedTime(y, m, d, Math.floor(minute / 60), minute % 60).toISOString();
  };
  for (const [day, list] of slots as Map<string, Array<{ vertical: Vertical; startMinute: number; series: string | null }>>) {
    for (const sl of list) expected.push({ vertical: sl.vertical, day, at: slotAt(day, sl.startMinute), label: sl.series ? `${seriesLabel(sl.series)} slot` : 'slot', planned: false });
  }

  // Stories types post themselves: each auto build is a run, and each series' latest set for a day is its slot.
  const live = (storyTypes[0]?.value ?? {}) as Record<string, { publishingLive?: boolean }>;
  // A made set the ring moved on (rules.ts ringMoves) still filled its old day's slot: read it back onto that day,
  // ahead of that day's own rows, so a later usable set still wins and the night's skipped set doesn't read as empty.
  const moves = ringMoves(sets, from, to);
  const movedRows = moves.length
    ? await read('Moved Stories sets', q,
        `SELECT id::text AS id, series, status, approved_at::text AS approved_at, ${GONE_SET_SQL} AS gone
           FROM stories.sets WHERE id::text = ANY($1::text[])`, [[...new Set(moves.map((m) => m.setId))]])
    : [];
  const byId = new Map(movedRows.map((r) => [String(r.id), r]));
  const moved: Row[] = moves.flatMap((m) => {
    const r = byId.get(m.setId);
    // At its old slot it was waiting (or approved by then), whatever happened to it after it moved (a later reject or delete).
    if (!r || ['failed', 'skipped'].includes(String(r.status))) return [];
    return [{ series: r.series, status: 'moved', approved_at: r.approved_at, trigger: 'moved', error: null, ny_date: m.madeFor, publish_at: null, published_at: null, gone: null, ended_at: null }];
  });
  // Each set's slot time, and its state at that time (rules.ts storyStateAtSlot): a delete, reject or approval after the
  // slot doesn't rewrite what the slot had.
  const atOf = (r: Row) => {
    const day = String(r.ny_date);
    const cal = expected.find((x) => x.vertical === verticalOfSeries(String(r.series)) && x.day === day);
    return r.publish_at ? iso(r.publish_at) : cal?.at ?? slotAt(day, 8 * 60);
  };
  const stateOf = (r: Row) => {
    const at = atOf(r);
    if (r.status === 'moved') return { at, status: movedSetStatus(s(r.approved_at), at), gone: null };
    const gone = r.gone === 'deleted' || r.gone === 'rejected' ? r.gone : null;
    return { at, ...storyStateAtSlot({ status: String(r.status), gone, approvedAt: s(r.approved_at), endedAt: s(r.ended_at) }, at) };
  };
  const latest = new Map<string, { r: Row; st: ReturnType<typeof stateOf> }>();
  for (const r of [...moved, ...sets]) {
    const vertical = verticalOfSeries(String(r.series));
    if (r.trigger === 'auto') push(storyBuildEvent({ ...base(vertical, r.created_at), label: `${seriesLabel(String(r.series))} set`, status: String(r.status), error: s(r.error) }));
    // ORDER BY created_at: the last one wins, except that a later set deleted or rejected in the hub never hides an
    // earlier one still alive and made at the slot (that one is what could fill it).
    const k = `${r.series}|${r.ny_date}`;
    const prev = latest.get(k);
    const st = stateOf(r);
    const usable = (x: ReturnType<typeof stateOf>) => !x.gone && ['ready', 'approved', 'scheduled', 'publishing', 'published'].includes(x.status);
    if (!prev || usable(st) || !usable(prev.st)) latest.set(k, { r, st });
  }
  for (const { r, st } of latest.values()) {
    const vertical = verticalOfSeries(String(r.series));
    push(storySlotEvent({
      vertical, day: String(r.ny_date), at: st.at, label: `${seriesLabel(String(r.series))} set`, status: st.status, error: s(r.error),
      publishedAt: r.published_at ? iso(r.published_at) : null, live: live[vertical]?.publishingLive !== false, gone: st.gone,
    }, now));
  }

  for (const r of schedule) {
    const vertical = String(r.vertical) as Vertical;
    if (isStoryVertical(vertical)) continue;
    push(scheduleEvent({ vertical, day: String(r.ny_date), at: iso(r.publish_at), label: 'post', status: String(r.status), error: s(r.error), publishedAt: r.published_at ? iso(r.published_at) : null, approvedBySlot: r.approved_by_slot === true }, now));
  }

  // A made Field Notes post with no booking: at its day's slot it was made and waiting (or already gone), not missing.
  for (const r of fnPosts) {
    const day = String(r.ny_date);
    const cal = expected.filter((x) => x.vertical === 'field_notes' && x.day === day).sort((a, b) => a.at.localeCompare(b.at))[0];
    if (!cal || Date.parse(iso(r.created_at)) > Date.parse(cal.at)) continue; // no slot that day, or made after it
    const ended = r.ended_at != null && Date.parse(iso(r.ended_at)) <= Date.parse(cal.at);
    const gone = ended && (r.gone === 'deleted' || r.gone === 'rejected') ? r.gone : ended ? 'rejected' : null;
    push(unbookedPostEvent({ vertical: 'field_notes', day, at: cal.at, label: 'Field Notes post', gone }, now));
  }

  // AI Events: an empty slot on a day its run decided (made what it could, or found no event above the bar) is planned (H2).
  for (const x of expected) {
    if (x.vertical === 'ai_events' && events.some((e) => e.vertical === 'ai_events' && e.day === x.day && e.kind === 'run' && (e.outcome === 'ok' || e.outcome === 'planned'))) x.planned = true;
    if (x.label === 'slot') x.label = `${verticalInfo(x.vertical).short} slot`;
  }

  const beatAt = (beat[0]?.value as { at?: string } | undefined)?.at;
  const publisher = !beatAt ? 'none' : now.getTime() - Date.parse(beatAt) > PUBLISHER_STALE_MS ? 'failed' : 'worked';
  return { events, expected, unread, publisher };
}
