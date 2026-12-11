import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followPoolOrder } from '@/lib/content-type/pool-follow';

test('a Wild Card pool drag never moves bookings: its own fill books approved posts', async () => {
  assert.deepEqual(await followPoolOrder('wild_card', ['idea-1', 'idea-2'], { nyDate: '2026-12-12', slot: 'a' }, 'test'), { moved: 0 });
});
