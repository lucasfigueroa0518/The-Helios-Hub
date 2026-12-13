/**
 * The hub never shows a cached read older than a few minutes (Tommy 2026-12-04): the first visit after a quiet
 * night got the evening's posts, without the Morning Download and Last Few Days the worker made by 3:19 AM.
 * Offline, no model calls.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { MAX_SERVED_AGE_MS, oldestRead, tooOldToServe } from '@/lib/social-hub/views/dataset-age';

const AT_10AM = Date.parse('2026-12-04T15:00:00Z');

test('a read from the evening before is too old to show; one from a minute ago is not', () => {
  assert.equal(tooOldToServe(Date.parse('2026-12-03T23:40:00Z') /* 6:40 PM the day before */, AT_10AM), true);
  assert.equal(tooOldToServe(AT_10AM - 60_000, AT_10AM), false);
  assert.equal(tooOldToServe(AT_10AM - MAX_SERVED_AGE_MS, AT_10AM), false, 'exactly the limit still serves');
  assert.equal(tooOldToServe(AT_10AM - MAX_SERVED_AGE_MS - 1, AT_10AM), true);
});

test('a read with no time (an entry cached before reads were stamped) counts as too old', () => {
  assert.equal(tooOldToServe(undefined, AT_10AM), true);
  assert.equal(tooOldToServe(null, AT_10AM), true);
  assert.equal(tooOldToServe(Number.NaN, AT_10AM), true);
});

test('a dataset is as old as its oldest part', () => {
  assert.equal(oldestRead([AT_10AM, AT_10AM - 120_000, AT_10AM - 30_000]), AT_10AM - 120_000);
  assert.equal(oldestRead([]), null);
});

test('the cache checks the age: both cache keys moved past their unstamped versions, and old hits are read again', () => {
  const src = readFileSync(path.join(process.cwd(), 'lib/social-hub/views/cached-dataset.ts'), 'utf8');
  assert.match(src, /'social-hub-vertical', vertical, deployment, 'v2'/);
  assert.match(src, /'social-hub-dataset', deployment, 'v6-stamped'/);
  assert.match(src, /if \(tooOldToServe\(hit\.at\)\) \{[\s\S]*?freshDataset\(\)/);
  assert.match(src, /if \(!tooOldToServe\(hit\.at\)\) \{[\s\S]*?readOne\(liveHubQuery, vertical\)/);
});
