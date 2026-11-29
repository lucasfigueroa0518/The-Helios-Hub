import assert from 'node:assert/strict';
import test from 'node:test';

import { cancelPassedSlots, HOLD_REASONS, PAUSED_PASSED_REASON, REJOIN_MAX_UNAPPROVED, REJOIN_SINCE, unslottedSql } from '@/lib/content-type/unslot';
import { makeItStep, planFrom, stepsFor, type RunInputs } from '@/lib/social-hub/run-today';

/**
 * Slot ring, Make it and the hold rule (planning/Social Hub/2026-11-28-slotting/plan.md S3, S6, S10, S12, S16). Offline:
 * pure planning and SQL text only, no database, no model.
 */

const TODAY = '2026-11-29';
const base: RunInputs = {
  today: TODAY,
  reels: { quota: 1, held: 1, missing: [], slateToday: true },
  carousels: { quota: 0, held: 0, missing: [] },
  explainers: { quota: 1, held: 1, missing: [] },
  // Morning Download's slots have passed: no series is due, the day's plan has nothing for it.
  series: [],
  inFlight: { reelsRun: false, reelsBuilding: ['busy'], carouselRun: false, explainerTopics: ['rendering'], dramaPitches: [] },
  cost: { reelsNight: 2.5, reelBuild: 1, carouselCap: 2, explainerCap: 5, storySet: 0.45, dramaCap: 8 },
  reelAiDrama: { quota: 1, held: 1, missing: [] },
};

test('Make it on Morning Download makes the set even when no set is due today (the 2026-11-28 refusal)', () => {
  const plan = planFrom(base);
  assert.equal(plan.steps.find((s) => s.vertical === 'stories')!.note, 'No set is due today.');
  const step = makeItStep(plan, 'stories', 't0510:morning_download');
  assert.equal(step.action, 'story_sets');
  assert.deepEqual(step.targets, ['morning_download']);
  assert.equal(step.estimateUsd, 0.45);
});

test('Make it makes one card of a type whose quota is full, for one card’s cost', () => {
  const plan = planFrom(base);
  assert.deepEqual([makeItStep(plan, 'explainers', 't9').action, makeItStep(plan, 'explainers', 't9').targets, makeItStep(plan, 'explainers', 't9').estimateUsd], ['explainer_renders', ['t9'], 5]);
  assert.deepEqual([makeItStep(plan, 'reels', 'r9').action, makeItStep(plan, 'reels', 'r9').estimateUsd], ['reels_build', 1]);
  assert.deepEqual([makeItStep(plan, 'reel_ai_drama', 'p9').action, makeItStep(plan, 'reel_ai_drama', 'p9').estimateUsd], ['drama_jobs', 8]);
  assert.deepEqual(stepsFor(plan, 'explainers', 't9').map((s) => s.targets), [['t9']], 'stepsFor with a target is that one card');
});

test('Make it never spends twice: a card already being made starts nothing', () => {
  const plan = planFrom(base);
  assert.equal(makeItStep(plan, 'explainers', 'rendering').action, 'none');
  assert.equal(makeItStep(plan, 'reels', 'busy').action, 'none');
  assert.equal(makeItStep(planFrom({ ...base, inFlight: { ...base.inFlight, carouselRun: true } }), 'carousels', 'c1').action, 'none');
});

test('Make it on a card the plan already names is that card only (as before)', () => {
  const plan = planFrom({ ...base, explainers: { quota: 2, held: 0, missing: [{ ideaId: 'explainers:topic:a', ref: 'a', title: 'A' }, { ideaId: 'explainers:topic:b', ref: 'b', title: 'B' }] } });
  const step = makeItStep(plan, 'explainers', 'b');
  assert.deepEqual([step.targets, step.estimateUsd], [['b'], 5]);
});

test('hold rule: a pass while Paused is its own reason and always holds (S10)', () => {
  assert.ok(HOLD_REASONS.includes(PAUSED_PASSED_REASON));
  assert.match(unslottedSql('ci.id', { rejoin: true }), /u\.error IN \('paused', 'paused-hold', 'paused-passed'\)/);
});

test('hold rule: evergreen rejoin lets a pass in Approval or Live compete again, within the limits (S6, S16)', () => {
  const sql = unslottedSql('ci.id', { rejoin: true });
  assert.ok(sql.includes(`u.error = 'slot-passed' AND u.created_at < '${REJOIN_SINCE}'::timestamptz`), 'passes on bookings from before the change still hold');
  assert.match(sql, new RegExp(`a\\.decision = 'approved'.*u\\.error = 'slot-passed' OR u\\.error LIKE 'Nobody approved this %'\\)\\) > ${REJOIN_MAX_UNAPPROVED}`, 's'), 'unapproved: at most two rejoins, counting Live misses nobody approved');
  assert.doesNotMatch(sql, /IN \([^)]*'slot-passed'/, 'slot-passed is not a plain hold when rejoining');
});

test('hold rule: time-sensitive callers keep every pass held (S12)', () => {
  assert.match(unslottedSql('ci.id'), /u\.error IN \('paused', 'slot-passed', 'paused-hold', 'paused-passed'\)/);
});

test('publisher sweep: a Paused type’s due slot is marked paused-passed, the rest slot-passed (S10)', async () => {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async (text: string, params?: unknown[]) => { calls.push({ text, params }); return { rows: [] }; };
  await cancelPassedSlots(query, ['carousels', 'explainers'], ['carousels']);
  assert.match(calls[0]!.text, /error = CASE WHEN vertical = ANY\(\$3::text\[\]\) THEN \$4 ELSE \$1 END/);
  assert.deepEqual(calls[0]!.params, ['slot-passed', ['carousels', 'explainers'], ['carousels'], 'paused-passed']);
});
