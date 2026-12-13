import assert from 'node:assert/strict';
import test from 'node:test';

import { homeSlots } from '@/lib/social-hub/house';
import type { HubPost } from '@/lib/social-hub/types';

const post = (id: string, nyDate: string | null, publishAt: string | null, status: string, approved = true) =>
  ({ id, nyDate, publishAt, postedAt: null, status, approval: { required: true, approvedAt: approved ? 'x' : null } }) as unknown as HubPost;

test('home shows only today and tomorrow (New York), soonest first, no limit', () => {
  const now = new Date('2026-12-14T03:00:00Z'); // 22:00 Dec 13 in New York
  const posts = [
    post('tomorrow-late', '2026-12-14', '2026-12-14T23:00:00Z', 'scheduled'),
    post('today', '2026-12-13', '2026-12-13T14:00:00Z', 'published'),
    post('after', '2026-12-15', '2026-12-15T14:00:00Z', 'scheduled', false),
    post('tomorrow-needs', '2026-12-14', '2026-12-14T14:00:00Z', 'scheduled', false),
    post('yesterday', '2026-12-12', '2026-12-12T14:00:00Z', 'published'),
    post('unslotted-ready', null, null, 'ready', false),
  ];
  const r = homeSlots(posts, now);
  assert.equal(r.today, '2026-12-13');
  assert.equal(r.tomorrow, '2026-12-14');
  assert.deepEqual(r.posts.map((p) => p.id), ['today', 'tomorrow-needs', 'tomorrow-late']);
});
