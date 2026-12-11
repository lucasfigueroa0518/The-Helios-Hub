import assert from 'node:assert/strict';
import test from 'node:test';

import { judgeTopDrop, nextSlotOf, planBookingSwaps, type NextSlot } from '@/lib/content-type/pool-binding';
import { parseQueueAction } from '@/lib/content-type/idea-queue';

// 2026-12-10 15:00 UTC = 10:00 AM New York.
const now = new Date('2026-12-10T15:00:00Z');
const slot = (over: Partial<NextSlot> = {}): NextSlot => ({ nyDate: '2026-12-12', slot: 't1140', at: '2026-12-13T00:00:00Z', label: 'Sat 7:00 PM', posting: false, heldBy: null, ...over });
const judge = (over: Partial<Parameters<typeof judgeTopDrop>[0]> = {}) => judgeTopDrop({ evergreen: true, landsOnTop: true, hasContent: false, next: slot(), leadDays: 2, now, ...over });

test('non-evergreen, not on top, made, or no slot: ok', () => {
  assert.equal(judge({ evergreen: false }).kind, 'ok');
  assert.equal(judge({ landsOnTop: false }).kind, 'ok');
  assert.equal(judge({ hasContent: true, next: slot({ nyDate: '2026-12-10', at: '2026-12-10T16:00:00Z' }) }).kind, 'ok');
  assert.equal(judge({ next: null }).kind, 'ok');
});

test('slot whose night run has passed asks; a later one does not', () => {
  assert.equal(judge().kind, 'ask'); // run day 12-10 = today
  assert.equal(judge({ next: slot({ nyDate: '2026-12-11', at: '2026-12-12T00:00:00Z' }) }).kind, 'ask');
  assert.equal(judge({ next: slot({ nyDate: '2026-12-13', at: '2026-12-14T00:00:00Z' }) }).kind, 'ok'); // makes tonight
  assert.equal(judge({ leadDays: 0, next: slot({ nyDate: '2026-12-11', at: '2026-12-12T00:00:00Z' }) }).kind, 'ok');
});

test('within 2 hours or posting: refused when not made', () => {
  assert.equal(judge({ next: slot({ nyDate: '2026-12-10', at: '2026-12-10T16:59:00Z' }) }).kind, 'refuse');
  assert.equal(judge({ next: slot({ nyDate: '2026-12-10', at: '2026-12-10T17:00:00Z' }) }).kind, 'refuse');
  assert.equal(judge({ next: slot({ nyDate: '2026-12-10', at: '2026-12-10T17:01:00Z' }) }).kind, 'ask');
  assert.equal(judge({ next: slot({ posting: true, at: '2026-12-10T14:00:00Z' }) }).kind, 'refuse');
  assert.equal(judge({ hasContent: true, next: slot({ posting: true }) }).kind, 'ok');
});

test('nextSlotOf skips past slots, keeps a posting one, reads the held idea', () => {
  const s = (id: string, date: string, startMinute: number, past: boolean, post: { status: string; publishAt?: string; idea?: { id: string } } | null = null) =>
    ({ id, date, startMinute, label: id, past, kind: post ? 'post' : 'open', post });
  const days = [
    { date: '2026-12-11', slots: [s('a', '2026-12-11', 600, false)] },
    { date: '2026-12-10', slots: [s('p', '2026-12-10', 540, true, { status: 'published' }), s('q', '2026-12-10', 720, false, { status: 'scheduled', publishAt: '2026-12-10T17:00:00Z', idea: { id: 'x' } })] },
  ];
  const n = nextSlotOf(days, now)!;
  assert.equal(n.slot, 'q');
  assert.equal(n.heldBy, 'x');
  days[1]!.slots[0] = s('p', '2026-12-10', 540, true, { status: 'publishing' });
  assert.equal(nextSlotOf(days, now)!.posting, true);
  assert.equal(nextSlotOf([], now), null);
});

test('bookings follow the pool order; frozen and unlisted ones stay', () => {
  const b = (ideaId: string, at: string, slot = 's') => ({ ideaId, scheduleId: `sch-${ideaId}`, nyDate: at.slice(0, 10), slot: `${slot}${ideaId}`, publishAt: at });
  const bookings = [b('A', '2026-12-11T17:00:00Z'), b('B', '2026-12-12T17:00:00Z'), b('C', '2026-12-13T17:00:00Z'), b('Z', '2026-12-10T16:00:00Z'), b('U', '2026-12-11T20:00:00Z')];
  const moves = planBookingSwaps(['C', 'A', 'B', 'Z'], bookings, now);
  assert.deepEqual(moves.map((m) => [m.ideaId, m.publishAt]), [['C', '2026-12-11T17:00:00Z'], ['A', '2026-12-12T17:00:00Z'], ['B', '2026-12-13T17:00:00Z']]);
  assert.deepEqual(planBookingSwaps(['A', 'B', 'C'], bookings, now), []);
});

test('the queue route takes an optional poolOrder and next slot', () => {
  const id = (n: number) => `explainers:topic:0000000${n}-0000-4000-8000-000000000000`;
  const move = parseQueueAction({ vertical: 'explainers', action: 'place', ideaId: id(1), aboveId: null, belowId: id(2), up: true, poolOrder: [id(1), id(2)], nextSlot: { nyDate: '2026-12-12', slot: 'afternoon' } });
  assert.deepEqual(move.action === 'place' && [move.poolOrder, move.nextSlot], [[id(1), id(2)], { nyDate: '2026-12-12', slot: 'afternoon' }]);
  const old = parseQueueAction({ vertical: 'explainers', action: 'place', ideaId: id(1), aboveId: null, belowId: null, up: false });
  assert.equal(old.action === 'place' && old.poolOrder, undefined);
  assert.throws(() => parseQueueAction({ vertical: 'explainers', action: 'place', ideaId: id(1), aboveId: null, belowId: null, up: false, poolOrder: ['nope'] }));
});
