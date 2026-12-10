import assert from 'node:assert/strict';
import test from 'node:test';

import { TYPE_CONFIG } from '@/lib/content-type/config';
import { poolFreshness } from '@/lib/content-type/pool-rules';
import { leadDaysFor } from '@/lib/social-hub/lead';
import { groupScore, ringRule } from '@/lib/social-hub/ring';
import type { Vertical } from '@/lib/social-hub/types';

const types = Object.keys(TYPE_CONFIG) as Vertical[];

test('every type carries an explicit freshness tag', () => {
  for (const v of types) assert.ok(['evergreen', 'time_sensitive'].includes(TYPE_CONFIG[v].freshness), v);
});

test('evergreen exactly when the type is made ahead (lead days > 0)', () => {
  for (const v of types) assert.equal(TYPE_CONFIG[v].freshness === 'evergreen', leadDaysFor(v) > 0, v);
});

test('poolFreshness and ringRule read the tag', () => {
  for (const v of types) {
    assert.equal(poolFreshness(v), TYPE_CONFIG[v].freshness, v);
    assert.equal(ringRule(v).freshness, TYPE_CONFIG[v].freshness, v);
  }
});

test('legacy Stories series resolve to their own type', () => {
  assert.equal(poolFreshness('stories', 'ai_trivia'), 'evergreen');
  assert.equal(poolFreshness('stories', 'morning_download'), 'time_sensitive');
  assert.equal(poolFreshness('stories'), 'time_sensitive');
});

test('groupScore is the mean of known scores, null when none', () => {
  assert.ok(Math.abs(groupScore([0.2, 0.4, null])! - 0.3) < 1e-9);
  assert.equal(groupScore([null, undefined]), null);
  assert.equal(groupScore([]), null);
});
