/** Calendar plan 2026-11-29 (D6, D7, D10): every made post stays on the slot it filled, posted or not. Pure, offline. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveDay } from '@/lib/social-hub/slots/resolve';
import { DEFAULT_SEED_INPUTS } from '@/lib/social-hub/slots/seed';
import { DEFAULT_CAPS } from '@/lib/social-hub/slots/times';
import type { SlotKey } from '@/lib/social-hub/slots/types';
import { addDays, weekdayOf } from '@/lib/social-hub/time';
import type { HubPost } from '@/lib/social-hub/types';
import { cancelNote } from '@/lib/social-hub/adapters/common';
import { boardModel, lastMissedBooking, missedText, pastCount } from '@/lib/social-hub/views/week';
import { seedWithCarousels } from './helpers/seed-with-carousels';

const tpl = seedWithCarousels(DEFAULT_SEED_INPUTS);
const NOW = new Date('2026-10-20T14:00:00Z'); // Tue Oct 20, 10:00 AM New York
const MON = '2026-10-19';
const TUE = '2026-10-20';
const week = () => Array.from({ length: 7 }, (_, i) => {
  const nyDate = addDays(MON, i);
  return { nyDate, weekday: weekdayOf(nyDate), slots: resolveDay(tpl, [], nyDate), personKeys: [] as SlotKey[] };
});
const post = (o: Partial<HubPost> & { slotId?: string | null }): HubPost => ({
  id: 'p', vertical: 'explainers', nyDate: MON, status: 'scheduled', statusNote: null, publishAt: null, postedAt: null,
  slot: o.slotId === null ? null : { id: o.slotId ?? 't0780', label: '' },
  approval: { required: true, approvedAt: '2026-10-18T00:00:00Z', note: null }, ...o,
}) as unknown as HubPost;
const model = (posts: HubPost[], now = NOW) => boardModel({ days: week(), posts, now, caps: DEFAULT_CAPS });
const monExplainer = (m: ReturnType<typeof model>) => m.cards.filter((c) => c.day === 0 && c.vertical === 'explainers');

test('a past slot keeps its made post when it failed, with the reason, and counts it as didn’t post', () => {
  const m = model([post({ status: 'failed', statusNote: 'quota reached' })]);
  const c = monExplainer(m).find((x) => x.startMinute === 780)!;
  assert.equal(c.status, 'missed');
  assert.equal(c.booked?.id, 'p');
  assert.equal(c.statusText, 'Didn’t post · failed: quota reached');
  assert.equal(c.locked, true);
  assert.deepEqual({ count: m.columns[0]!.count, posted: m.columns[0]!.posted, missed: m.columns[0]!.missed }, { count: 1, posted: 0, missed: 1 });
  assert.equal(pastCount(m.columns[0]!), '0 posted · 1 didn’t');
});

test('a past slot whose post was still scheduled or ready after its day reads as never went out', () => {
  for (const status of ['scheduled', 'ready'] as const) {
    const c = monExplainer(model([post({ status })])).find((x) => x.startMinute === 780)!;
    assert.equal(c.status, 'missed', status);
    assert.equal(c.statusText, 'Didn’t post · never went out');
  }
  assert.equal(missedText({ status: 'skipped', statusNote: null }), 'Didn’t post · skipped');
});

test('posted wins over a failed try on the same slot; a cancelled post stays off (D7)', () => {
  const both = model([post({ id: 'f', status: 'failed' }), post({ id: 'ok', status: 'published' })]);
  const c = monExplainer(both).find((x) => x.startMinute === 780)!;
  assert.equal(c.status, 'posted');
  assert.equal(c.booked?.id, 'ok');
  const cancelled = model([post({ status: 'cancelled' })]);
  assert.equal(monExplainer(cancelled).find((x) => x.startMinute === 780)!.booked, null);
  assert.equal(cancelled.columns[0]!.count, 0);
});

test('a past made post whose slot is gone still shows on its day at its booked time; a never-booked one does not', () => {
  const moved = post({ id: 'm', status: 'failed', slotId: null, publishAt: '2026-10-19T19:10:00Z' }); // 3:10 PM NY
  const loose = post({ id: 'l', status: 'ready', slotId: null, publishAt: null });
  const m = model([moved, loose]);
  const c = m.cards.find((x) => x.booked?.id === 'm')!;
  assert.equal(c.day, 0);
  assert.equal(c.startMinute, 900);
  assert.equal(c.status, 'missed');
  assert.equal(m.cards.some((x) => x.booked?.id === 'l'), false, 'stays in Ready to place');
});

test('a failed post on a future slot is not booked there (only once its time passed)', () => {
  const thu = post({ status: 'failed', nyDate: '2026-10-22' });
  const c = model([thu]).cards.find((x) => x.day === 3 && x.vertical === 'explainers' && x.startMinute === 780)!;
  assert.equal(c.status, 'empty');
  assert.equal(c.booked, null);
});

test('today: a booked slot past its time + drift that did not post is missed; inside the drift or still publishing it is not (D10)', () => {
  const tueSlot = week()[1]!.slots.find((s) => s.startMinute < 9 * 60 + 45)!;
  const id = tueSlot.series ? `t${String(tueSlot.startMinute).padStart(4, '0')}:${tueSlot.series}` : `t${String(tueSlot.startMinute).padStart(4, '0')}`;
  const on = (o: Partial<HubPost>) => post({ vertical: tueSlot.vertical, nyDate: TUE, slotId: id, ...o });
  const find = (m: ReturnType<typeof model>) => m.cards.find((x) => x.day === 1 && x.vertical === tueSlot.vertical && x.startMinute === tueSlot.startMinute)!;
  assert.equal(find(model([on({ status: 'scheduled' })])).status, 'missed');
  assert.equal(find(model([on({ status: 'failed' })])).status, 'missed');
  assert.notEqual(find(model([on({ status: 'publishing' })])).status, 'missed');
  // Booked later than the slot (feed spacing): not missed until that later time plus drift.
  const later = new Date(NOW.getTime() + 10 * 60_000).toISOString();
  assert.notEqual(find(model([on({ status: 'scheduled', publishAt: later })])).status, 'missed');
});

test('a slot that passed unapproved (the sweep cancels it) shows as didn’t post; a person’s unschedule stays off', () => {
  const swept = post({ status: 'cancelled', statusNote: cancelNote('Nobody approved this explainer before its slot, so it was not posted.') });
  const c = monExplainer(model([swept])).find((x) => x.startMinute === 780)!;
  assert.equal(c.status, 'missed');
  assert.equal(c.statusText, 'Didn’t post · not approved before its slot');
  for (const error of ['Taken off the calendar by a person (unscheduled). It is not approved any more.', 'This reel was rejected, so it was not posted.', 'Deleted from the Social Hub.', 'paused']) {
    const off = model([post({ status: 'cancelled', statusNote: cancelNote(error) })]);
    assert.equal(monExplainer(off).find((x) => x.startMinute === 780)!.booked, null, error);
  }
  assert.equal(missedText({ status: 'cancelled', statusNote: cancelNote('slot-passed') }), 'Didn’t post · its slot passed');
});

test('a post back in Ready to place after missing its slot still shows on that slot (D6); a pulled one does not', () => {
  const tries = (note: string) => [{ status: 'cancelled' as const, at: '2026-10-19T17:07:00Z', note: cancelNote(note), slot: 't0780', nyDate: MON }];
  const waiting = post({ id: 'w', status: 'ready', slotId: null, nyDate: null, tries: tries('Nobody approved this explainer before its slot, so it was not posted.') });
  const back = lastMissedBooking(waiting)!;
  assert.equal(back.id, 'w');
  const c = monExplainer(model([back])).find((x) => x.startMinute === 780)!;
  assert.equal(c.status, 'missed');
  assert.equal(c.booked?.id, 'w');
  assert.equal(lastMissedBooking(post({ status: 'ready', slotId: null, nyDate: null, tries: tries('Taken off the calendar by a person (unscheduled). It is not approved any more.') })), null);
  assert.equal(lastMissedBooking(post({ status: 'scheduled', tries: tries('Nobody approved this explainer before its slot, so it was not posted.') })), null, 'has its own slot');
});
