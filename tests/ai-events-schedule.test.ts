/**
 * AI Events on the calendar (AE-08, AE-29): Miami's Sunday 6:00–7:00 PM and Boston's 7:00–8:00 PM, 30 minutes from every
 * other feed post; approve, reject, unschedule, Hard publish and the due-slot release with the
 * missed-window rule. Offline (PGlite).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { AI_EVENTS_IG_LOCATION_ID, AI_EVENTS_SPINE_VERTICAL, igLocationIdFor } from '@/lib/ai-events/config';
import { queueAiEventsPublish } from '@/lib/ai-events/publish';
import { aiEventsItemId } from '@/lib/ai-events/items';
import {
  AI_EVENTS_APPROVED_OFF_NOTE,
  AI_EVENTS_DAY_PASSED_NOTE,
  AI_EVENTS_MISSED_NOTE,
  AI_EVENTS_NOT_APPROVED_NOTE,
  AI_EVENTS_PUBLISHING_OFF_NOTE,
  AI_EVENTS_REJECTED_NOTE,
  approveAiEventsPost,
  cityOwnSlots,
  hardPublishAiEventsPost,
  rejectAiEventsPost,
  releaseDueAiEvents,
  scheduleAiEventsPost,
  unscheduleAiEventsPost,
} from '@/lib/ai-events/schedule';
import { busyFeedTimes } from '@/lib/instagram/feed-spacing';
import { setSlotSource } from '@/lib/social-hub/slots/write';
import { approveItem, bookSlot, ensureContentItem, rejectItem } from '@/lib/social-hub/spine';
import type { Query } from '@/lib/social/store/pg';

import { openAiEventsDb, seedAiEventsPost } from './fixtures/ai-events/seed';

/** Sunday 2026-10-25, 12:30 PM New York (after the noon run). */
const SUN_1230 = new Date('2026-10-25T16:30:00Z');
/** Monday 2026-10-26, 9:00 AM New York. */
const MON_9 = new Date('2026-10-26T13:00:00Z');

/** The type's state (D16), written as both keys; `mismatch` is Generate off + Live on (reads as paused). Default Live. */
async function db(o: { state?: 'paused' | 'approval' | 'live' | 'mismatch' } = {}) {
  const state = o.state ?? 'live';
  const { query } = await openAiEventsDb(state === 'mismatch' ? { publishingLive: true } : { state });
  return { query, q: query as unknown as Query };
}

test('the run books its own Sunday 6–7 PM, 30 minutes from another feed post', async () => {
  const { query, q } = await db();
  const carousel = await ensureContentItem(q, { vertical: 'carousels', format: 'feed', nativeRef: 'c1', ideaRef: null });
  await bookSlot(q, { vertical: 'carousels', itemId: carousel, nyDate: '2026-10-25', slot: 'afternoon', publishAt: new Date('2026-10-25T22:10:00Z'), source: 'auto' });
  const id = await seedAiEventsPost(query);
  const out = await scheduleAiEventsPost(q, id, 'auto', SUN_1230, '2026-10-25', () => 0);
  assert.equal(out.scheduled, true);
  assert.equal(out.scheduled ? out.publishAt : '', '2026-10-25T22:40:00.000Z', '6:40 PM EDT: the first minute 30 minutes after 6:10');
  const row = (await q(`SELECT vertical, slot, ny_date::text AS d, source FROM social_hub.schedule WHERE content_item_id = $1`, [await aiEventsItemId(q, id)])).rows[0];
  assert.deepEqual([row.vertical, row.slot, row.d, row.source], ['ai_events', 'evening', '2026-10-25', 'auto']);
  assert.equal((await q(`SELECT count(*)::int AS n FROM social_hub.approvals`)).rows[0].n, 0, 'an auto slot is not approved');
  assert.ok((await busyFeedTimes(q, SUN_1230)).some((b) => b.toISOString() === '2026-10-25T22:40:00.000Z'), 'other types now space against it');
  const again = await scheduleAiEventsPost(q, id, 'auto', SUN_1230, '2026-10-25', () => 0);
  assert.equal(again.scheduled ? again.id : '', out.scheduled ? out.id : 'x', 'a post already booked keeps its slot');
});

test('no window on any other day; without a limit the next free Sunday is taken', async () => {
  const { query, q } = await db();
  const id = await seedAiEventsPost(query);
  assert.deepEqual(await scheduleAiEventsPost(q, id, 'auto', MON_9, '2026-10-26', () => 0), {
    scheduled: false,
    note: 'No AI Events window is open on that day (this post goes out on Sundays only, 6:00–7:00 PM).',
  });
  const next = await scheduleAiEventsPost(q, id, 'auto', MON_9, undefined, () => 0);
  assert.equal(next.scheduled ? next.publishAt : '', '2026-11-01T23:00:00.000Z', 'Sunday Nov 1, 6:00 PM EST');
});

test('one AI Events post per Sunday: a second waits for the next Sunday', async () => {
  const { query, q } = await db();
  const first = await seedAiEventsPost(query);
  const second = await seedAiEventsPost(query, { weekKey: '2026-W45', slug: 'ai-events-2026-w45', nyDate: '2026-11-01' });
  assert.equal((await scheduleAiEventsPost(q, first, 'auto', SUN_1230, '2026-10-25', () => 0)).scheduled, true);
  assert.equal((await scheduleAiEventsPost(q, second, 'auto', SUN_1230, '2026-10-25', () => 0)).scheduled, false);
  const later = await scheduleAiEventsPost(q, second, 'auto', SUN_1230, undefined, () => 0);
  assert.equal(later.scheduled ? later.publishAt.slice(0, 10) : '', '2026-11-01');
});

test('two city posts on one Sunday: Miami 6–7 PM, Boston 7–8 PM; a second Miami post waits a week', async () => {
  const { query, q } = await db();
  const miami = await seedAiEventsPost(query, { metro: 'miami' });
  const boston = await seedAiEventsPost(query, { metro: 'boston' });
  const b = await scheduleAiEventsPost(q, boston, 'auto', SUN_1230, '2026-10-25', () => 0);
  const m = await scheduleAiEventsPost(q, miami, 'auto', SUN_1230, '2026-10-25', () => 0);
  assert.equal(m.scheduled ? m.publishAt : '', '2026-10-25T22:00:00.000Z', 'Miami 6:00 PM EDT');
  assert.equal(b.scheduled ? b.publishAt : '', '2026-10-25T23:00:00.000Z', 'Boston 7:00 PM EDT');
  const slots = (await q(`SELECT slot FROM social_hub.schedule ORDER BY publish_at`)).rows.map((r) => r.slot);
  assert.deepEqual(slots, ['evening', 'night']);
  const nextMiami = await seedAiEventsPost(query, { metro: 'miami', weekKey: '2026-W45', nyDate: '2026-11-01' });
  assert.equal((await scheduleAiEventsPost(q, nextMiami, 'auto', SUN_1230, '2026-10-25', () => 0)).scheduled, false, 'Miami’s window is taken');
  const boston2 = await seedAiEventsPost(query, { metro: 'boston', weekKey: '2026-W45', nyDate: '2026-11-01' });
  const late = await scheduleAiEventsPost(q, boston2, 'auto', MON_9, undefined, () => 0);
  assert.equal(late.scheduled ? late.publishAt : '', '2026-11-02T00:00:00.000Z', 'next Sunday, 7:00 PM EST');
  assert.deepEqual(await scheduleAiEventsPost(q, boston2, 'auto', MON_9, '2026-10-26', () => 0).then((o) => o.scheduled), true, 'already booked keeps its slot');
});

test('approve: Paused (or a mismatch) approves only; Approval and Live book its own Sunday; after that Sunday it approves without a slot', async () => {
  for (const state of ['paused', 'mismatch'] as const) {
    const off = await db({ state });
    const a = await seedAiEventsPost(off.query);
    assert.deepEqual(await approveAiEventsPost(off.q, a, SUN_1230), { scheduled: false, approved: true, note: AI_EVENTS_APPROVED_OFF_NOTE }, state);
    assert.equal((await off.q(`SELECT count(*)::int AS n FROM social_hub.schedule`)).rows[0].n, 0, state);
    assert.equal((await off.q(`SELECT decision FROM social_hub.approvals`)).rows[0].decision, 'approved', state);
  }

  // Approval and Live hold slots (contract §4.3); only Live posts.
  for (const state of ['approval', 'live'] as const) {
    const on = await db({ state });
    const b = await seedAiEventsPost(on.query);
    const booked = await approveAiEventsPost(on.q, b, SUN_1230);
    assert.equal(booked.scheduled, true, state);
    assert.equal((await on.q(`SELECT ny_date::text AS d FROM social_hub.schedule`)).rows[0].d, '2026-10-25', state);
  }

  const late = await db();
  const c = await seedAiEventsPost(late.query);
  assert.deepEqual(await approveAiEventsPost(late.q, c, MON_9), { scheduled: false, approved: true, note: AI_EVENTS_DAY_PASSED_NOTE });
  assert.equal((await late.q(`SELECT count(*)::int AS n FROM social_hub.schedule`)).rows[0].n, 0, 'never books the next Sunday by itself');
});

test('reject cancels the slot and marks the post; unschedule frees it', async () => {
  const { query, q } = await db();
  const id = await seedAiEventsPost(query);
  await scheduleAiEventsPost(q, id, 'auto', SUN_1230, '2026-10-25', () => 0);
  assert.equal((await unscheduleAiEventsPost(q, id)).ok, true);
  assert.equal((await q(`SELECT status FROM social_hub.schedule`)).rows[0].status, 'cancelled');
  await scheduleAiEventsPost(q, id, 'auto', SUN_1230, '2026-10-25', () => 0);
  assert.equal(await rejectAiEventsPost(q, id, 'editor@example.com'), true);
  const slots = (await q(`SELECT status, error FROM social_hub.schedule ORDER BY created_at`)).rows;
  assert.deepEqual(slots.map((s) => s.status), ['cancelled', 'cancelled']);
  assert.equal(slots[1].error, AI_EVENTS_REJECTED_NOTE);
  assert.equal((await q(`SELECT status FROM ai_events.posts WHERE id = $1`, [id])).rows[0].status, 'rejected');
});

test('Hard publish: refused only when Paused (or the mismatch); Approval and Live approve and queue a force attempt (D1)', async () => {
  for (const state of ['paused', 'mismatch'] as const) {
    const off = await db({ state });
    const a = await seedAiEventsPost(off.query);
    assert.deepEqual(await hardPublishAiEventsPost(off.q, a), { queued: false, note: AI_EVENTS_PUBLISHING_OFF_NOTE, terminal: true }, state);
    assert.equal((await off.q(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0].n, 0, state);
  }
  assert.equal(AI_EVENTS_PUBLISHING_OFF_NOTE, 'AI Events is Paused, so nothing posts to Instagram. Set it to Approval or Live in its Settings tab first.');

  const approval = await db({ state: 'approval' });
  const c = await seedAiEventsPost(approval.query);
  assert.equal((await hardPublishAiEventsPost(approval.q, c)).queued, true, 'Approval: Hard publish works');
  assert.deepEqual((await approval.q(`SELECT trigger FROM social_hub.publish_attempts`)).rows.map((r) => r.trigger), ['force']);
  assert.deepEqual((await approval.q(`SELECT decision, via FROM social_hub.approvals`)).rows.map((r) => [r.decision, r.via]), [['approved', 'force']]);

  const live = await db();
  const b = await seedAiEventsPost(live.query);
  const out = await hardPublishAiEventsPost(live.q, b);
  assert.equal(out.queued, true);
  const attempt = (await live.q(`SELECT vertical, trigger, caption, payload FROM social_hub.publish_attempts`)).rows[0];
  assert.deepEqual([attempt.vertical, attempt.trigger, attempt.caption, attempt.payload.image_objects.length], ['ai_events', 'force', 'Caption', 2]);
  assert.equal(attempt.payload.location_id, undefined, 'a seed with no metro is not geotagged');

  const miami = await seedAiEventsPost(live.query, { metro: 'miami', slug: 'miami-geo', weekKey: '2026-W45', nyDate: '2026-11-01' });
  const boston = await seedAiEventsPost(live.query, { metro: 'boston', slug: 'boston-geo', weekKey: '2026-W45', nyDate: '2026-11-01' });
  assert.equal((await queueAiEventsPublish(live.q, miami, 'force')).queued, true);
  assert.equal((await queueAiEventsPublish(live.q, boston, 'force')).queued, true);
  const geos = (await live.q(
    `SELECT p.metro, a.payload->>'location_id' AS location_id
       FROM social_hub.publish_attempts a
       JOIN social_hub.content_items ci ON ci.id = a.content_item_id
       JOIN ai_events.posts p ON p.id::text = ci.native_ref
      WHERE p.metro IN ('miami', 'boston')
      ORDER BY p.metro`,
  )).rows as { metro: string; location_id: string }[];
  assert.deepEqual(geos, [
    { metro: 'boston', location_id: AI_EVENTS_IG_LOCATION_ID.boston },
    { metro: 'miami', location_id: AI_EVENTS_IG_LOCATION_ID.miami },
  ]);
  assert.equal(igLocationIdFor('nyc'), undefined);
  assert.equal(igLocationIdFor(null), undefined);
  assert.deepEqual((await live.q(`SELECT decision, via FROM social_hub.approvals`)).rows.map((r) => [r.decision, r.via]), [['approved', 'force']]);
});

test('release: an approved due slot is queued; unapproved and missed ones are cancelled with the reason', async () => {
  const { query, q } = await db();
  const approved = await seedAiEventsPost(query);
  const unapproved = await seedAiEventsPost(query, { weekKey: '2026-W45', slug: 'w45', nyDate: '2026-11-01' });
  const missed = await seedAiEventsPost(query, { weekKey: '2026-W46', slug: 'w46', nyDate: '2026-11-08' });
  const now = Date.now();
  const book = async (postId: string, minutesAgo: number, nyDate: string) => {
    const itemId = (await aiEventsItemId(q, postId))!;
    await bookSlot(q, { vertical: AI_EVENTS_SPINE_VERTICAL, itemId, nyDate, slot: 'evening', publishAt: new Date(now - minutesAgo * 60_000), source: 'auto' });
    return itemId;
  };
  await approveItem(q, await book(approved, 5, '2026-10-25'), 'user');
  await book(unapproved, 5, '2026-11-01');
  await approveItem(q, await book(missed, 90, '2026-11-08'), 'user');
  assert.equal(await releaseDueAiEvents(q, { requireApproval: true }), 1);
  const rows = (await q(`SELECT ny_date::text AS d, status, error, publish_attempt_id FROM social_hub.schedule ORDER BY ny_date`)).rows;
  assert.deepEqual(rows.map((r) => [r.d, r.status, r.error]), [
    ['2026-10-25', 'publishing', null],
    ['2026-11-01', 'cancelled', AI_EVENTS_NOT_APPROVED_NOTE],
    ['2026-11-08', 'cancelled', AI_EVENTS_MISSED_NOTE],
  ]);
  assert.ok(rows[0].publish_attempt_id);
  assert.equal((await q(`SELECT trigger FROM social_hub.publish_attempts`)).rows[0].trigger, 'auto');
});

test('release in Live (requireApproval false): an unapproved due slot is queued; a rejected one is still cancelled (D1)', async () => {
  const { query, q } = await db();
  const waiting = await seedAiEventsPost(query);
  const rejected = await seedAiEventsPost(query, { weekKey: '2026-W45', slug: 'w45', nyDate: '2026-11-01' });
  const now = Date.now();
  const book = async (postId: string, nyDate: string) => {
    const itemId = (await aiEventsItemId(q, postId))!;
    await bookSlot(q, { vertical: AI_EVENTS_SPINE_VERTICAL, itemId, nyDate, slot: 'evening', publishAt: new Date(now - 5 * 60_000), source: 'auto' });
    return itemId;
  };
  await book(waiting, '2026-10-25');
  await rejectItem(q, await book(rejected, '2026-11-01'));
  assert.equal(await releaseDueAiEvents(q, { requireApproval: false }), 1);
  const rows = (await q(`SELECT ny_date::text AS d, status, error FROM social_hub.schedule ORDER BY ny_date`)).rows;
  assert.deepEqual(rows.map((r) => [r.d, r.status, r.error]), [
    ['2026-10-25', 'publishing', null],
    ['2026-11-01', 'cancelled', AI_EVENTS_REJECTED_NOTE],
  ]);
});

test('release in Approval (requireApproval true): the same unapproved slot is cancelled, and a rejected one too (D1)', async () => {
  const { query, q } = await db({ state: 'approval' });
  const waiting = await seedAiEventsPost(query);
  const rejected = await seedAiEventsPost(query, { weekKey: '2026-W45', slug: 'w45', nyDate: '2026-11-01' });
  const now = Date.now();
  const book = async (postId: string, nyDate: string) => {
    const itemId = (await aiEventsItemId(q, postId))!;
    await bookSlot(q, { vertical: AI_EVENTS_SPINE_VERTICAL, itemId, nyDate, slot: 'evening', publishAt: new Date(now - 5 * 60_000), source: 'auto' });
    return itemId;
  };
  await book(waiting, '2026-10-25');
  await rejectItem(q, await book(rejected, '2026-11-01'));
  assert.equal(await releaseDueAiEvents(q, { requireApproval: true }), 0);
  const rows = (await q(`SELECT ny_date::text AS d, status, error FROM social_hub.schedule ORDER BY ny_date`)).rows;
  assert.deepEqual(rows.map((r) => [r.d, r.status, r.error]), [
    ['2026-10-25', 'cancelled', AI_EVENTS_NOT_APPROVED_NOTE],
    ['2026-11-01', 'cancelled', AI_EVENTS_REJECTED_NOTE],
  ]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM social_hub.publish_attempts`)).rows[0].n, 0);
});

/** Sunday 2026-10-25, 9:31 AM New York (just after the 9:30 run). */
const SUN_0931 = new Date('2026-10-25T13:31:00Z');

/** Template mode with Sunday's AI Events slots at `minutes` (meeting 2026-11-28: 10:00 AM Miami, 12:30 PM Boston). */
async function templateDb(minutes: readonly number[] = [600, 750]) {
  const { query, q } = await db();
  await setSlotSource(q as never, 'template', 't');
  await q(`DELETE FROM social_hub.slot_template WHERE vertical = 'ai_events'`);
  for (const m of minutes) await q(`INSERT INTO social_hub.slot_template (weekday, vertical, start_minute) VALUES (0, 'ai_events', $1)`, [m]);
  return { query, q };
}

const bookedSlot = async (q: Query, postId: string) =>
  (await q(`SELECT slot FROM social_hub.schedule WHERE content_item_id = $1 AND status = 'scheduled'`, [await aiEventsItemId(q, postId)])).rows[0]?.slot ?? null;

test('template: Miami takes the earlier AI Events slot and Boston the later, whichever books first', async () => {
  const { query, q } = await templateDb();
  const miami = await seedAiEventsPost(query, { metro: 'miami' });
  const boston = await seedAiEventsPost(query, { metro: 'boston' });
  const b = await scheduleAiEventsPost(q, boston, 'auto', SUN_0931, '2026-10-25', () => 0);
  const m = await scheduleAiEventsPost(q, miami, 'auto', SUN_0931, '2026-10-25', () => 0);
  assert.equal(b.scheduled ? b.publishAt : '', '2026-10-25T16:30:00.000Z', 'Boston 12:30 PM EDT');
  assert.equal(m.scheduled ? m.publishAt : '', '2026-10-25T14:00:00.000Z', 'Miami 10:00 AM EDT');
  assert.deepEqual([await bookedSlot(q, miami), await bookedSlot(q, boston)], ['t0600', 't0750']);
});

test('template: with no Miami post that week, Boston still waits for its own (later) slot', async () => {
  const { query, q } = await templateDb();
  const boston = await seedAiEventsPost(query, { metro: 'boston' });
  assert.ok((await scheduleAiEventsPost(q, boston, 'auto', SUN_0931, '2026-10-25', () => 0)).scheduled);
  assert.equal(await bookedSlot(q, boston), 't0750');
});

test('template: a day with one AI Events slot is Miami’s; Boston is refused, and a second Miami post too', async () => {
  const { query, q } = await templateDb([600]);
  const boston = await seedAiEventsPost(query, { metro: 'boston' });
  assert.deepEqual(await scheduleAiEventsPost(q, boston, 'auto', SUN_0931, '2026-10-25', () => 0), { scheduled: false, note: 'No AI Events Boston slot is open on that day.' });
  const miami = await seedAiEventsPost(query, { metro: 'miami' });
  assert.ok((await scheduleAiEventsPost(q, miami, 'auto', SUN_0931, '2026-10-25', () => 0)).scheduled);
  assert.equal(await bookedSlot(q, miami), 't0600');
  const again = await seedAiEventsPost(query, { metro: 'miami', weekKey: '2026-W45', slug: 'x' });
  assert.equal((await scheduleAiEventsPost(q, again, 'auto', SUN_0931, '2026-10-25', () => 0)).scheduled, false, 'Miami’s slot is taken');
});

test('cityOwnSlots: the earlier slot of each day is Miami’s, the later Boston’s, whatever order they are listed in', () => {
  const s = (startMinute: number) => ({ vertical: 'ai_events' as const, startMinute, series: null, feedMode: null, origin: 'template' as const });
  const byDate = new Map([['2026-10-25', [s(750), s(600)]], ['2026-11-01', [s(1080)]]]);
  assert.deepEqual([...cityOwnSlots(byDate, 'miami')].map(([d, xs]) => [d, xs.map((x) => x.startMinute)]), [['2026-10-25', [600]], ['2026-11-01', [1080]]]);
  assert.deepEqual([...cityOwnSlots(byDate, 'boston')].map(([d, xs]) => [d, xs.map((x) => x.startMinute)]), [['2026-10-25', [750]]]);
});
