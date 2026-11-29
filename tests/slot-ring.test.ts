import assert from 'node:assert/strict';
import test from 'node:test';

import { EMPTY_NIGHT } from '@/lib/social-hub/queue';
import { ringEligible, ringForNight, ringOrder, ringRule, type RingEntry } from '@/lib/social-hub/ring';
import type { IdeaAdjustment } from '@/lib/social-hub/views/moves';

const DAY = '2026-11-29';
const e = (id: string, over: Partial<RingEntry> = {}): RingEntry => ({ id, score: 1, made: false, madeFor: null, enteredAt: null, ...over });
const ids = (xs: Array<{ item: RingEntry } | RingEntry>) => xs.map((x) => ('item' in x ? x.item.id : x.id));
const move = (ideaId: string, kind: IdeaAdjustment['kind'], i: number, sortKey: number | null = null): IdeaAdjustment =>
  ({ id: `m${i}`, vertical: 'explainers', ideaId, nyDate: DAY, kind, createdAt: `2026-11-28T0${i}:00:00Z`, sortKey, skipReason: null }) as IdeaAdjustment;

test('rule: lead-time split decides the class; only time-sensitive types get a window', () => {
  assert.deepEqual(ringRule('explainers'), { freshness: 'evergreen', windowDays: null });
  assert.deepEqual(ringRule('reels'), { freshness: 'evergreen', windowDays: null });
  assert.deepEqual(ringRule('stories'), { freshness: 'time_sensitive', windowDays: 3 });
  assert.deepEqual(ringRule('carousels'), { freshness: 'time_sensitive', windowDays: 2 });
  assert.deepEqual(ringRule('last_few_days'), { freshness: 'time_sensitive', windowDays: null });
});

test('evergreen: score decides between made and unmade; a made post never wins on being made', () => {
  const out = ringOrder([e('made', { made: true, score: 3 }), e('best', { score: 9 }), e('mid', { score: 5 })], [], ringRule('explainers'), DAY);
  assert.deepEqual(ids(out), ['best', 'mid', 'made']);
});

test('evergreen: a tie goes to the made one', () => {
  const out = ringOrder([e('idea', { score: 5 }), e('made', { made: true, score: 5 })], [], ringRule('reel_ai_drama'), DAY);
  assert.deepEqual(ids(out), ['made', 'idea']);
});

test('evergreen: a made post for a past day still competes (slot passed, S6)', () => {
  assert.equal(ringEligible(e('x', { made: true, madeFor: '2026-11-20' }), ringRule('explainers'), DAY), true);
});

test('time-sensitive: a made post competes only for the day it was made for', () => {
  const rule = ringRule('stories');
  assert.equal(ringEligible(e('x', { made: true, madeFor: DAY }), rule, DAY), true);
  assert.equal(ringEligible(e('x', { made: true, madeFor: '2026-11-28' }), rule, DAY), false);
  assert.equal(ringEligible(e('x', { made: true, madeFor: null }), rule, DAY), false);
});

test('time-sensitive: unmade ideas only inside the window (today and yesterday for 2 days)', () => {
  const rule = ringRule('carousels');
  assert.equal(ringEligible(e('today', { enteredAt: '2026-11-29T09:00:00Z' }), rule, DAY), true);
  assert.equal(ringEligible(e('yday', { enteredAt: '2026-11-28T20:00:00Z' }), rule, DAY), true);
  assert.equal(ringEligible(e('old', { enteredAt: '2026-11-27T12:00:00Z' }), rule, DAY), false);
  assert.equal(ringEligible(e('unknown'), rule, DAY), true);
});

test('Last Few Days keeps reuse: no window', () => {
  assert.equal(ringEligible(e('old', { enteredAt: '2026-10-01T12:00:00Z' }), ringRule('last_few_days'), DAY), true);
});

test('pins lead, drags sit at their key, archived ones are gone', () => {
  const entries = [e('a', { score: 9 }), e('b', { score: 5 }), e('c', { score: 1, made: true }), e('gone', { score: 99 })];
  const moves = [move('c', 'pin', 1), move('b', 'place', 2, 10), move('gone', 'archive', 3)];
  assert.deepEqual(ids(ringOrder(entries, moves, ringRule('explainers'), DAY)), ['c', 'b', 'a']);
});

test('night: the same order over a worker list', () => {
  const list = [e('a', { score: 2 }), e('made', { score: 7, made: true, madeFor: DAY }), e('b', { score: 7 }), e('stale', { made: true, madeFor: '2026-11-27', score: 50 })];
  assert.deepEqual(ids(ringForNight(list, (x) => x, EMPTY_NIGHT, ringRule('stories'), DAY)), ['made', 'b', 'a']);
  assert.deepEqual(ids(ringForNight(list, (x) => x, { ...EMPTY_NIGHT, pins: ['a'] }, ringRule('explainers'), DAY)), ['a', 'stale', 'made', 'b']);
});

test('pins and drags skip the freshness filter (P7)', () => {
  const stale = e('old', { enteredAt: '2026-11-20T12:00:00Z', score: 1 });
  assert.deepEqual(ids(ringOrder([stale, e('a', { score: 5 })], [], ringRule('carousels'), DAY)), ['a']);
  assert.deepEqual(ids(ringOrder([stale, e('a', { score: 5 })], [move('old', 'pin', 1)], ringRule('carousels'), DAY)), ['old', 'a']);
  assert.deepEqual(ids(ringForNight([stale], (x) => x, { ...EMPTY_NIGHT, placed: new Map([['old', 3]]) }, ringRule('carousels'), DAY)), ['old']);
});
