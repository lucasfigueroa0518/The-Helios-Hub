// tests/social-health-verdict.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

import { cycleBounds, nightsEnding, reportNightFor, weekdayIndex } from '@/lib/social-hub/health/time';
import type { NightReport } from '@/lib/social-hub/health/types';
import { checksFor, nightVerdict, typeVerdict, worst } from '@/lib/social-hub/health/verdict';

const base = (over: Partial<NightReport> = {}): NightReport => ({
  vertical: 'carousels', night: '2026-10-13', due: true, ran: true, target: 1, made: 1, needed: 1, ready: 1,
  scheduledYesterday: 1, postedYesterday: 1, retriedOk: 0, funnel: [], failures: [], spendUsd: 1.2,
  unknownCostCalls: 0, feedsStale: [], nearCap: false, reportError: null, ...over,
});

test('a clean night is green on every check', () => {
  assert.deepEqual(checksFor(base(), 'worked').map((c) => c.tone), ['worked', 'worked', 'worked', 'worked']);
  assert.equal(typeVerdict(base(), 'worked').tone, 'worked');
});

test('made fewer than the target is red, even by one', () => {
  const v = typeVerdict(base({ target: 3, made: 2, ready: 2, needed: 3 }), 'worked');
  assert.equal(v.checks[0]!.tone, 'failed');
  assert.equal(v.tone, 'failed');
});

test('a type that is switched off is grey, never red', () => {
  const v = typeVerdict(base({ due: false, ran: false, made: 0, target: 0, needed: 0, ready: 0 }), 'worked');
  assert.equal(v.tone, 'none');
});

test('a scheduled post that never went out is red; one that needed a retry is yellow', () => {
  assert.equal(checksFor(base({ scheduledYesterday: 2, postedYesterday: 1 }), 'worked')[2]!.tone, 'failed');
  assert.equal(checksFor(base({ retriedOk: 1 }), 'worked')[2]!.tone, 'short');
});

test('ready: none waiting is red, fewer than needed is yellow', () => {
  assert.equal(checksFor(base({ ready: 0, needed: 2 }), 'worked')[1]!.tone, 'failed');
  assert.equal(checksFor(base({ ready: 1, needed: 2 }), 'worked')[1]!.tone, 'short');
});

test('plumbing: dead publisher red, stale feed or near cap yellow, reporter error yellow with grey checks', () => {
  assert.equal(checksFor(base(), 'failed')[3]!.tone, 'failed');
  assert.equal(checksFor(base({ feedsStale: ['TechCrunch AI'] }), 'worked')[3]!.tone, 'short');
  assert.equal(checksFor(base({ nearCap: true }), 'worked')[3]!.tone, 'short');
  const err = checksFor(base({ reportError: 'boom' }), 'worked');
  assert.deepEqual(err.map((c) => c.tone), ['none', 'none', 'none', 'short']);
});

test('night verdict counts non-red types out of types that were due', () => {
  const v = nightVerdict('2026-10-13', [
    base({ vertical: 'reels' }),
    base({ vertical: 'explainers', retriedOk: 1 }),
    base({ vertical: 'carousels', made: 0, ready: 0 }),
    base({ vertical: 'stories', due: false, ran: false, made: 0, target: 0, needed: 0, ready: 0 }),
  ], 'worked');
  assert.equal(v.total, 3);
  assert.equal(v.worked, 2);
});

test('worst picks the most severe tone and ignores none', () => {
  assert.equal(worst(['worked', 'short', 'none']), 'short');
  assert.equal(worst(['none', 'none']), 'none');
});

test('cycle bounds: 08:00 the day before to 07:30, New York time, across DST', () => {
  const oct = cycleBounds('2026-10-13');
  assert.equal(oct.start.toISOString(), '2026-10-12T12:00:00.000Z');
  assert.equal(oct.end.toISOString(), '2026-10-13T11:30:00.000Z');
  const nov = cycleBounds('2026-11-02');
  assert.equal(nov.start.toISOString(), '2026-11-01T13:00:00.000Z');
  assert.equal(nov.end.toISOString(), '2026-11-02T12:30:00.000Z');
});

test('reportNightFor: before 07:30 the latest report is yesterday', () => {
  assert.equal(reportNightFor(new Date('2026-10-13T11:00:00Z')), '2026-10-12');
  assert.equal(reportNightFor(new Date('2026-10-13T11:31:00Z')), '2026-10-13');
});

test('nightsEnding is ascending and weekdayIndex is 0 = Sunday', () => {
  assert.deepEqual(nightsEnding('2026-10-13', 3), ['2026-10-11', '2026-10-12', '2026-10-13']);
  assert.equal(weekdayIndex('2026-10-11'), 0);
});

test('a run blocked on a person (photos short) leaves an empty slot yellow, not red, and the cause says what to do', () => {
  const blocked = base({ vertical: 'field_notes', target: 1, made: 0, ready: 0, needed: 1, scheduledYesterday: 0, postedYesterday: 0, failures: [
    { vertical: 'field_notes', night: '2026-10-13', at: '2026-10-13T06:00:00.000Z', stage: 'run', reason: 'photos_short', severity: 'warning', rawError: 'photos-short: 3 photo(s) are ready and a post needs 5. Upload more.' },
  ] });
  const v = typeVerdict(blocked, 'worked');
  assert.deepEqual(v.checks.slice(0, 2).map((c) => c.tone), ['short', 'short']);
  assert.equal(v.tone, 'short');
  assert.equal(v.cause, 'Run: not enough photos were ready, so there was no post (3 photo(s) are ready and a post needs 5. Upload more.)');
  // Any other skip that leaves the slot empty is a bad night.
  const noTip = { ...blocked, failures: [{ ...blocked.failures[0]!, reason: 'no_tip', rawError: 'insufficient_source: nothing usable' }] };
  assert.equal(typeVerdict(noTip, 'worked').tone, 'failed');
});

test('Field Notes health judges the slot its run actually filled (the run ny_date), not night + 2', async () => {
  const { reportFieldNotes } = await import('@/lib/social-hub/health/reporters/field-notes');
  const run = (status: string, stop: string | null, nyDate: string) => ({ id: 'r1', status, stop_reason: stop, error: null, total_usd: 0, cap_usd: 0.5, at: '2026-11-27T07:00:02.000Z', ny_date: nyDate });
  const fakeQ = (runs: unknown[], booked: unknown[] = []) => (async (sql: string) => ({
    rows: sql.includes('FROM field_notes.runs') ? runs : sql.includes('GROUP BY source') ? booked : [],
  })) as never;
  // Tuesday and Friday are Field Notes days; night 2026-11-27 (Fri) + 2 is Sunday, but the run aimed at Friday 11-27.
  const posting = { type: 'field_notes', generate: true, days: [2, 5], cap: 1 } as never;
  const ctx = { night: '2026-11-27', posting, now: new Date('2026-11-27T12:30:00Z') };
  const skipped = await reportFieldNotes(fakeQ([run('skipped', 'photos-short: 3 photo(s) are ready and a post needs 5. Upload more.', '2026-11-27')]), ctx);
  assert.deepEqual([skipped.needed, skipped.target, skipped.made, skipped.ready], [1, 1, 0, 0]);
  assert.equal(typeVerdict(skipped, 'worked').tone, 'short', 'blocked on photos: yellow');
  const made = await reportFieldNotes(fakeQ([run('ok', null, '2026-11-27')]), ctx);
  assert.equal(typeVerdict(made, 'worked').tone, 'worked');
  const empty = await reportFieldNotes(fakeQ([run('skipped', 'insufficient_source: no usable tip', '2026-11-27')]), ctx);
  assert.equal(typeVerdict(empty, 'worked').tone, 'failed', 'the slot it could fill stayed empty');
  // No run that night: the steady-state night + 2 (Sunday) owes nothing.
  const none = await reportFieldNotes(fakeQ([]), ctx);
  assert.equal(none.needed, 0);
});
