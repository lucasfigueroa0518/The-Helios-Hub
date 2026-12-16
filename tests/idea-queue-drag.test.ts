/**
 * The pool list's drag rules (PoolQueue dropPlan, D3/D7, Tommy 2026-12-15): a drag never pins or unpins; a pinned card
 * moves only among the pins (reorder-pins, the pins in their new order even with other rows among them, F5); an unpinned
 * card, a made post's own row included, is placed between its nearest unpinned neighbours. Pure; no browser.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { dropPlan, sameRun } from '@/components/content-type/PoolQueue';

const rows = new Map([
  ['p1', { pinned: true }], ['p2', { pinned: true }], ['p3', { pinned: true }],
  ['a', { pinned: false }], ['post', { pinned: false }], ['b', { pinned: false }], ['c', { pinned: false }],
]);
const live = ['p1', 'p2', 'p3', 'a', 'post', 'b', 'c'];

test('pins reorder only among the pins; no hierarchy beyond the order dragged into', () => {
  const plan = dropPlan(live, rows, 'p3', 'p1')!;
  assert.deepEqual(plan.next.slice(0, 3), ['p3', 'p1', 'p2']);
  assert.deepEqual(plan.write, { action: 'reorder-pins', order: ['p3', 'p1', 'p2'] });
  // The pins' order is read off the pins themselves, so a non-pin row among them never shifts it (F5).
  const mixed = dropPlan(['p1', 'post', 'p2'], rows, 'p2', 'p1')!;
  assert.deepEqual(mixed.write, { action: 'reorder-pins', order: ['p2', 'p1'] });
});

test('a drag never pins or unpins: a pin cannot land among the rest, nor a card among the pins', () => {
  assert.equal(sameRun(rows, 'p1', 'a'), false);
  assert.equal(sameRun(rows, 'a', 'p2'), false);
  assert.equal(dropPlan(live, rows, 'p1', 'c'), null);
  assert.equal(dropPlan(live, rows, 'c', 'p1'), null);
});

test('an unpinned card (a made post row too) is placed between its unpinned neighbours; the first under the pins has none above', () => {
  const up = dropPlan(live, rows, 'c', 'a')!;
  assert.deepEqual(up.next, ['p1', 'p2', 'p3', 'c', 'a', 'post', 'b']);
  assert.deepEqual(up.write, { action: 'place', aboveId: null, belowId: 'a', up: true });
  const post = dropPlan(live, rows, 'post', 'c')!;
  assert.deepEqual(post.write, { action: 'place', aboveId: 'c', belowId: null, up: false });
  const between = dropPlan(live, rows, 'c', 'post')!;
  assert.deepEqual(between.write, { action: 'place', aboveId: 'a', belowId: 'post', up: true });
  assert.equal(between.to, 4);
});
