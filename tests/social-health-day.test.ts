// tests/social-health-day.test.ts: the live day-by-day Health tab (planning/Social Hub/2026-11-29-health-tab/plan.md).
import assert from 'node:assert/strict';
import test from 'node:test';

import { dayHealthModel, dropReplaced, withEmptySlots, type ExpectedSlot } from '@/lib/social-hub/health/day/model';
import {
  dayStreak, dayTone, dramaNightEvent, movedSetStatus, renderEvent, ringMoves, runEvent, scheduleEvent, storyBuildEvent, storySlotEvent, storyStateAtSlot, unbookedPostEvent, type DayEvent,
} from '@/lib/social-hub/health/day/rules';

import { DAY_FIXTURE_TODAY, previewDayHealth } from './fixtures/social-hub/health-day-fixture';

const DAY = '2026-11-29';
const NOW = new Date('2026-11-29T23:00:00Z'); // 6:00 PM New York
const at = (hhmmUtc: string) => `${DAY}T${hhmmUtc}:00.000Z`;
const run = (over: Partial<Parameters<typeof runEvent>[0]>) =>
  runEvent({ vertical: 'field_notes', day: DAY, at: at('07:00'), label: 'Field Notes run', status: 'ok', stopReason: null, error: null, ...over })!;
const slot = (over: Partial<Parameters<typeof scheduleEvent>[0]>) =>
  scheduleEvent({ vertical: 'ai_events', day: DAY, at: at('17:00'), label: 'post', status: 'published', error: null, publishedAt: null, ...over }, NOW) as DayEvent; // null only for a person's cancel, asserted below

test('tone: any miss is red; today with something pending is in progress; otherwise green or grey', () => {
  const ok = run({});
  const bad = run({ status: 'failed', error: 'boom' });
  const pend = slot({ status: 'scheduled', at: at('23:30') });
  assert.equal(dayTone([ok], false), 'worked');
  assert.equal(dayTone([ok, bad], false), 'failed');
  assert.equal(dayTone([ok, pend], true), 'live');
  assert.equal(dayTone([bad, pend], true), 'failed');
  assert.equal(dayTone([], false), 'none');
  assert.equal(dayTone([run({ vertical: 'ai_events', status: 'skipped', stopReason: 'Miami has fewer than 2 ranked events this week, so there is no post.' })], false), 'none');
});

test('streak counts green days back from today; grey and in-progress days are skipped', () => {
  assert.equal(dayStreak(['failed', 'worked', 'none', 'worked', 'live']), 2);
  assert.equal(dayStreak(['worked', 'failed']), 0);
});

test('runs: the postmortem failure kinds read as misses in plain words', () => {
  const photos = run({ status: 'skipped', stopReason: 'photos-short: 3 photo(s) are ready and a post needs 5' });
  assert.equal(photos.outcome, 'failed');
  assert.match(photos.text, /not enough photos/);
  const abandoned = run({ vertical: 'last_few_days', label: 'Last Few Days run', status: 'failed', stopReason: 'abandoned' });
  assert.equal(abandoned.outcome, 'failed');
  assert.match(abandoned.text, /worker restarted/);
  const cap = storyBuildEvent({ vertical: 'stories', day: DAY, at: at('08:00'), label: 'Morning Download set', status: 'skipped', error: 'monthly watch reached ($25.55 of $25)' })!;
  assert.equal(cap.outcome, 'failed');
  assert.match(cap.text, /spend cap/);
  // A set made earlier already holds the slot: nothing was needed, so the skip worked (12-05 AI Trivia false alarm).
  const ring = storyBuildEvent({ vertical: 'ai_trivia', day: DAY, at: at('08:07'), label: 'Are you smarter than AI? set', status: 'skipped', error: 'the ring gave this slot to made set e0e101f8-b3c0-4de8-9236-72a0373f5504 (made for 2026-12-03)' })!;
  assert.equal(ring.outcome, 'ok');
  assert.match(ring.text, /already holds this slot/);
  assert.equal(storyBuildEvent({ vertical: 'ai_trivia', day: DAY, at: at('08:07'), label: 'Are you smarter than AI? set', status: 'skipped', error: 'ai_trivia is retired: no new sets are built' })!.outcome, 'planned'); // a retired series makes no set by design
  assert.equal(run({ status: 'skipped', stopReason: 'post-exists: already made' }).outcome, 'ok');
  assert.equal(run({ status: 'partial', stopReason: '1 source(s) failed: Awesome lists.' }).outcome, 'ok');
  assert.equal(dramaNightEvent({ vertical: 'reel_ai_drama', day: DAY, at: at('05:00'), status: 'skipped', skipReason: 'quota_filled', error: null })!.outcome, 'ok');
  assert.equal(dramaNightEvent({ vertical: 'reel_ai_drama', day: DAY, at: at('05:00'), status: 'skipped', skipReason: 'pool_empty', error: null })!.outcome, 'failed');
  assert.equal(renderEvent({ vertical: 'explainers', day: DAY, at: at('07:00'), label: 'Explainer render', status: 'ok', capped: true, error: null })!.outcome, 'failed');
});

test('a made set the ring moved on after its slot passed is that slot set: not approved, not "nothing to post" (12-07)', () => {
  // 12-08 3 AM: the 12-10 night set was skipped because made set e0e101f8 (on 12-07, unapproved) won the ring.
  const rows = [
    { status: 'skipped', error: 'the ring gave this slot to made set e0e101f8-b3c0-4de8-9236-72a0373f5504 (made for 2026-12-07)' },
    { status: 'skipped', error: 'the ring gave this slot to made set e0e101f8-b3c0-4de8-9236-72a0373f5504 (made for 2026-12-03)' },
    { status: 'skipped', error: 'ai_trivia is retired: no new sets are built' },
    { status: 'ready', error: null },
  ];
  assert.deepEqual(ringMoves(rows, '2026-12-05', '2026-12-08'), [{ setId: 'e0e101f8-b3c0-4de8-9236-72a0373f5504', madeFor: '2026-12-07' }]);
  assert.equal(ringMoves(rows, '2026-12-01', '2026-12-08').length, 2);
  const slotAt = '2026-12-07T13:30:00.000Z';
  assert.equal(movedSetStatus(null, slotAt), 'ready');
  assert.equal(movedSetStatus('2026-12-08T01:00:00.000Z', slotAt), 'ready'); // approved after its slot: it was not approved at it
  assert.equal(movedSetStatus('2026-12-07T12:00:00.000Z', slotAt), 'approved');
  const e = storySlotEvent({ vertical: 'ai_trivia', day: '2026-12-07', at: slotAt, label: 'Are you smarter than AI? set', status: movedSetStatus(null, slotAt), error: null, publishedAt: null, live: false }, new Date('2026-12-08T12:00:00Z'))!;
  assert.equal(e.outcome, 'failed');
  assert.equal(e.reason, 'not_approved');
});

test('slot-passed is judged at slot time: a booking nobody approved by its slot is red, not "held" (12-08 LFD)', () => {
  const unapproved = slot({ vertical: 'last_few_days', status: 'cancelled', error: 'slot-passed', approvedBySlot: false });
  assert.equal(unapproved.outcome, 'failed');
  assert.equal(unapproved.reason, 'not_approved');
  assert.match(unapproved.text, /nobody approved it before its slot/);
  const held = slot({ vertical: 'last_few_days', status: 'cancelled', error: 'slot-passed', approvedBySlot: true });
  assert.equal(held.outcome, 'ok');
  assert.match(held.text, /approved and held its slot/);
});

test('a Stories set is judged by its state at slot time', () => {
  const slotAt = '2026-11-25T13:30:00.000Z';
  const after = '2026-11-29T14:47:00.000Z';
  const before = '2026-11-24T12:00:00.000Z';
  // Deleted or rejected after its slot passed unapproved: at the slot it was simply not approved (11-29 bulk delete).
  assert.deepEqual(storyStateAtSlot({ status: 'rejected', gone: 'deleted', approvedAt: null, endedAt: after }, slotAt), { status: 'ready', gone: null });
  assert.deepEqual(storyStateAtSlot({ status: 'ready', gone: 'rejected', approvedAt: null, endedAt: after }, slotAt), { status: 'ready', gone: null });
  assert.deepEqual(storyStateAtSlot({ status: 'rejected', gone: 'rejected', approvedAt: before, endedAt: after }, slotAt), { status: 'approved', gone: null });
  // Rejected or deleted before its slot: the person emptied it.
  assert.deepEqual(storyStateAtSlot({ status: 'rejected', gone: 'deleted', approvedAt: null, endedAt: before }, slotAt), { status: 'rejected', gone: 'deleted' });
  // Approved after its slot: it was not approved at it.
  assert.deepEqual(storyStateAtSlot({ status: 'approved', gone: null, approvedAt: after, endedAt: null }, slotAt), { status: 'ready', gone: null });
  assert.deepEqual(storyStateAtSlot({ status: 'approved', gone: null, approvedAt: before, endedAt: null }, slotAt), { status: 'approved', gone: null });
  assert.deepEqual(storyStateAtSlot({ status: 'published', gone: null, approvedAt: after, endedAt: null }, slotAt), { status: 'published', gone: null });
  // A hub delete reads as deleted, not as a person's reject.
  const now = new Date('2026-12-01T12:00:00Z');
  const del = storySlotEvent({ vertical: 'stories', day: '2026-11-25', at: slotAt, label: 'Morning Download set', status: 'rejected', error: null, publishedAt: null, live: false, gone: 'deleted' }, now)!;
  assert.equal(del.reason, 'deleted_in_hub');
  assert.match(del.text, /deleted in the Social Hub/);
});

test('AI Events with no event above the bar is a planned no-post (grey), never a miss', () => {
  const e = run({ vertical: 'ai_events', label: 'AI Events run', status: 'skipped', stopReason: 'Miami has fewer than 2 ranked events this week, so there is no post.' });
  assert.equal(e.outcome, 'planned');
});

test('slots: cancelled because nobody approved is red; slot-passed in Approval mode counts as filled (H1)', () => {
  const nobody = slot({ status: 'cancelled', error: 'Nobody approved this AI Events post before its slot, so it was not posted.' });
  assert.equal(nobody.outcome, 'failed');
  assert.match(nobody.text, /nobody approved/);
  assert.equal(nobody.reason, 'not_approved');
  assert.equal(slot({ status: 'cancelled', error: 'slot-passed', approvedBySlot: true }).outcome, 'ok');
  assert.equal(slot({ status: 'cancelled', error: 'paused' }).outcome, 'planned');
  // No writer cancels a feed booking without a note: an empty one is named, never dropped.
  assert.equal(slot({ status: 'cancelled', error: null }).reason, 'unknown_reason');
  assert.equal(slot({ vertical: 'reels', status: 'cancelled', error: null }).outcome, 'ok'); // reels Force post
  assert.equal(slot({ status: 'scheduled', at: at('20:00') }).outcome, 'failed'); // 3 PM slot, 6 PM now
  assert.equal(slot({ status: 'scheduled', at: at('23:30') }).outcome, 'pending');
  assert.equal(slot({}).outcome, 'ok');
});

test('Stories slots: built but never approved by its slot is red; skipped says the slot went empty', () => {
  const base = { vertical: 'stories' as const, day: DAY, at: at('13:00'), label: 'Morning Download set', error: null, publishedAt: null, live: true };
  const ready = storySlotEvent({ ...base, status: 'ready' }, NOW)!;
  assert.equal(ready.outcome, 'failed');
  assert.match(ready.text, /^8:00 AM .*nobody approved/);
  assert.equal(storySlotEvent({ ...base, status: 'ready', at: at('23:45') }, NOW)!.outcome, 'pending');
  const skipped = storySlotEvent({ ...base, status: 'skipped', error: 'monthly watch reached' }, NOW)!;
  assert.equal(skipped.reason, 'empty_slot');
  assert.equal(storySlotEvent({ ...base, status: 'approved', live: false }, NOW)!.outcome, 'ok');
  assert.equal(storySlotEvent({ ...base, status: 'approved', live: true }, NOW)!.outcome, 'failed');
});

test('a made Field Notes post with no booking fills its slot: nobody approved it, not "nothing was ready" (12-01, 12-08)', () => {
  // Field Notes books a slot only on approval (root cause B of the 12-08 audit). Post b9dcbc8a was made for 12-01 and never approved.
  const slotAt = '2026-12-01T15:00:00.000Z';
  const post = (gone: 'deleted' | 'rejected' | null, now: Date) =>
    unbookedPostEvent({ vertical: 'field_notes', day: '2026-12-01', at: slotAt, label: 'Field Notes post', gone }, now);
  const after = new Date('2026-12-02T12:00:00Z');
  const missed = post(null, after);
  assert.equal(missed.kind, 'slot');
  assert.equal(missed.outcome, 'failed');
  assert.equal(missed.reason, 'not_approved');
  assert.match(missed.text, /was made but nobody approved it before its slot/);
  assert.equal(post(null, new Date('2026-12-01T12:00:00Z')).outcome, 'pending');
  assert.equal(post('deleted', after).reason, 'deleted_in_hub');
  assert.equal(post('rejected', after).reason, 'rejected_in_hub');
  // It covers its slot, so no "nothing was ready" line is added beside it.
  const expected: ExpectedSlot[] = [{ vertical: 'field_notes', day: '2026-12-01', at: slotAt, label: 'Field Notes slot', planned: false }];
  const out = withEmptySlots([missed], expected, '2026-12-02', after);
  assert.equal(out.length, 1);
});

test('empty calendar slots: a booking covers its nearest slot; the rest are missed, pending or planned', () => {
  const expected: ExpectedSlot[] = [
    { vertical: 'ai_events', day: DAY, at: at('17:00'), label: 'Events slot', planned: false },
    { vertical: 'ai_events', day: DAY, at: at('19:30'), label: 'Events slot', planned: false },
    { vertical: 'explainers', day: DAY, at: at('23:45'), label: 'Explainer slot', planned: false },
    { vertical: 'explainers', day: '2026-11-20', at: '2026-11-20T18:00:00.000Z', label: 'Explainer slot', planned: false },
  ];
  const booked = slot({ at: at('17:07') });
  const out = withEmptySlots([booked], expected, DAY, NOW);
  const empties = out.filter((e) => e !== booked);
  assert.equal(empties.length, 2); // 2:30 PM AI Events, and the 6:45 PM explainer still to come; 11-20 is before tracking starts
  assert.equal(empties.find((e) => e.vertical === 'ai_events')!.outcome, 'failed');
  assert.equal(empties.find((e) => e.vertical === 'explainers')!.outcome, 'pending');
  const planned = withEmptySlots([], [{ ...expected[0]!, planned: true }], DAY, NOW);
  assert.equal(planned[0]!.outcome, 'planned');
});

test('model: the headline says in words what broke today; rows stand alone with their own streak', () => {
  const m = dayHealthModel({ ...previewDayHealth(), windowDays: 14 });
  assert.equal(m.today, DAY_FIXTURE_TODAY);
  assert.ok(m.rows.every((r) => r.blocks.length === 14));
  const reels = m.rows.find((r) => r.id === 'reels')!;
  assert.match(reels.sub, /🔥 14 clean days in a row/);
  const md = m.rows.find((r) => r.id === 'stories')!;
  assert.equal(md.blocks.at(-3)!.tone, 'failed');
  assert.match(md.sub, /🔥 2 clean days/);
  const events = m.rows.find((r) => r.id === 'ai_events')!;
  assert.equal(events.blocks.at(-1)!.tone, 'live');
  assert.equal(m.headline, 'Today is clean so far.');
  assert.match(m.lede[0]!, /AI Events/);
  assert.ok(m.problems.some((p) => p.vertical === 'stories' && p.reason === 'not_approved'));
  assert.ok(!m.rows.some((r) => r.blocks.some((b) => b.lines.some((l) => /made \d+ of \d+/.test(l.text)))));
});

test('model: a red day today names the type and the miss', () => {
  const events: DayEvent[] = [slot({ status: 'cancelled', error: 'Nobody approved this AI Events post before its slot.' })];
  const m = dayHealthModel({ events, expected: [], readiness: [], now: NOW, today: DAY, windowDays: 14, publisher: 'worked' });
  assert.equal(m.headline, "Today isn't clean.");
  assert.equal(m.emphasis, 'AI Events This Week missed.');
  assert.match(m.lede[0]!, /nobody approved it before its slot/);
});

test('gone posts: deleted or rejected in the hub is a missed slot with its reason, never covered or planned', () => {
  const deleted = slot({ status: 'cancelled', error: 'Deleted from the Social Hub.' });
  assert.equal(deleted.outcome, 'failed');
  assert.equal(deleted.reason, 'deleted_in_hub');
  assert.match(deleted.text, /deleted in the Social Hub/);
  const rejected = slot({ status: 'cancelled', error: 'This reel was rejected, so it was not posted.' });
  assert.equal(rejected.reason, 'rejected_in_hub');
  assert.equal(slot({ status: 'cancelled', error: 'Taken off the calendar by a person (unscheduled).' }).outcome, 'planned', 'unscheduling stays a person\'s plan');

  const base = { vertical: 'ai_trivia' as const, day: DAY, at: at('13:30'), label: 'Trivia set', error: null, publishedAt: null, live: false };
  const goneSet = storySlotEvent({ ...base, status: 'ready', gone: 'deleted' }, NOW)!;
  assert.equal(goneSet.outcome, 'failed');
  assert.equal(goneSet.reason, 'deleted_in_hub');
  // Approved but then deleted: not "held its slot".
  assert.equal(storySlotEvent({ ...base, status: 'approved', gone: 'rejected' }, NOW)!.reason, 'rejected_in_hub');
  assert.equal(storySlotEvent({ ...base, status: 'ready', gone: 'deleted', at: at('23:45') }, NOW)!.outcome, 'pending');
  // A skipped set's deletion changes nothing: the slot is empty because it was skipped.
  assert.equal(storySlotEvent({ ...base, status: 'skipped', gone: 'deleted' }, NOW)!.reason, 'empty_slot');
  assert.equal(storySlotEvent({ ...base, status: 'rejected' }, NOW)!.outcome, 'failed');
});

test('gone posts: a remake or replacement booked into the same slot drops the gone line', () => {
  const gone = slot({ status: 'cancelled', error: 'Deleted from the Social Hub.', at: at('17:00') });
  const remade = slot({ status: 'published', at: at('17:10') });
  assert.deepEqual(dropReplaced([gone, remade]), [remade]);
  assert.deepEqual(dropReplaced([gone]), [gone]);
  const otherDay = slot({ status: 'published', day: '2026-11-28', at: '2026-11-28T17:00:00.000Z' });
  assert.equal(dropReplaced([gone, otherDay]).length, 2);
  // The gone booking still occupies its calendar slot: no extra "nothing was ready" line on top of it.
  const out = withEmptySlots([gone], [{ vertical: 'ai_events', day: DAY, at: at('17:00'), label: 'Events slot', planned: false }], DAY, NOW);
  assert.equal(out.length, 1);
  const m = dayHealthModel({ events: [gone], expected: [], readiness: [], now: NOW, today: DAY, windowDays: 14, publisher: 'worked' });
  assert.equal(m.rows.find((r) => r.id === 'ai_events')!.blocks.at(-1)!.tone, 'failed');
});
