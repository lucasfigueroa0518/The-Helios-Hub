// tests/social-health-vocabulary.test.ts: the Health tab has a rule for every status and reason the workers write
// (planning/Social Hub/2026-12-08-health-tab-move-audit.md, root cause F and step 7, the guard test).
//
// Two halves:
//  1. The catalog: every value the code writes today (and the older texts still in rows), with the line it must make.
//  2. The guard: reads the workers' own code, pulls out every reason code, skip text and cancel note they write, and
//     fails when the Health rules have no entry for one. A new kind of skip or move then breaks the build instead of
//     showing up as a wrong square.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  CANCEL_NOTES, cancelNote, dramaNightEvent, renderEvent, RENDER_STATUSES, RUN_CODES, runEvent, SCHEDULE_STATUSES, scheduleEvent, stopCode,
  storyBuildEvent, storySkip, storySlotEvent, STORY_STATUSES, type DayEvent, type DayOutcome,
} from '@/lib/social-hub/health/day/rules';
import { REASON_LABEL } from '@/lib/social-hub/health/reasons';
import type { Vertical } from '@/lib/social-hub/types';

const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const DAY = '2026-12-01';
const AT = '2026-12-01T07:00:00.000Z';
const NOW = new Date('2026-12-02T12:00:00Z');
/** A template literal as it would read with sample values: `only ${n} stories` → `only 2 stories`. */
const sample = (t: string) => t.replace(/\$\{[^}]*\}/g, '2');

const run = (vertical: Vertical, status: string, stopReason: string | null, error: string | null = null) =>
  runEvent({ vertical, day: DAY, at: AT, label: 'Run', status, stopReason, error }, NOW)!;

/** Every event must carry a reason the page can label, and never "unknown". */
function known(e: DayEvent | null, what: string): DayEvent {
  assert.ok(e, `${what}: no line at all`);
  assert.notEqual(e.reason, 'unknown_reason', `${what}: ${e.text}`);
  if (e.outcome === 'failed') assert.ok(REASON_LABEL[e.reason] ?? e.reason, `${what}: no label for ${e.reason}`);
  return e;
}

// ---------- 1. the catalog ----------

test('catalog: every run status and stop reason the run workers write reads as what it is', () => {
  const cases: Array<[Vertical, string, string | null, string | null, DayOutcome]> = [
    // Field Notes (lib/field-notes/run.ts skipped()/failed(), worker.ts, store.ts)
    ['field_notes', 'ok', null, null, 'ok'],
    ['field_notes', 'skipped', 'made-booked: the made post b9dcbc8a outranks the post tonight would make, so it is booked for 2026-12-04 (2026-12-04T15:12:00.000Z) and nothing new is made.', null, 'ok'],
    ['field_notes', 'skipped', 'refill-only: the night refilled the tip pool and made no post.', null, 'ok'],
    ['field_notes', 'skipped', 'refill-only: nothing was refilled: the scoring questions are not approved yet, so no found tip can be saved.', null, 'ok'],
    ['field_notes', 'skipped', "refill-total-capped: Tonight's refill total is used up; the tip pool refills next time.", null, 'ok'],
    ['field_notes', 'skipped', 'rebuild-unsupported: Field Notes has no rebuild yet; nothing was changed.', null, 'ok'],
    ['field_notes', 'skipped', 'photos-short: 3 photo(s) are ready and a post needs 5 (resting ones come back after 8 posts). Upload more.', null, 'failed'],
    ['field_notes', 'skipped', 'scoring-not-approved: there is no seeded tip and the scoring questions are not approved yet', null, 'failed'],
    ['field_notes', 'skipped', 'no-tip: a post needs at least 3 tips with different subjects and 2 are available', null, 'failed'],
    ['field_notes', 'skipped', 'seed-unavailable: the seeded tip abc is missing or already used.', null, 'failed'],
    ['field_notes', 'skipped', 'insufficient_source: only 2 tip(s) were supported by their sources; a post needs 3.', null, 'failed'],
    ['field_notes', 'skipped', 'pending-drafts: 3 Field Notes posts are waiting for review (the limit is 3)', null, 'failed'],
    ['field_notes', 'failed', 'cap', 'the run cap stopped the writing: over', 'failed'],
    ['field_notes', 'failed', 'gate', 'the draft failed a hard gate: slides: 2', 'failed'],
    ['field_notes', 'failed', 'write-failed', 'writing failed: refused', 'failed'],
    ['field_notes', 'failed', 'abandoned', null, 'failed'],
    ['field_notes', 'failed', null, 'no progress for 45 minutes (hung)', 'failed'],
    ['field_notes', 'failed', null, 'field_notes.settings.run_cap_usd is not a positive number (got null); refusing to run', 'failed'],
    // Last Few Days
    ['last_few_days', 'ok', null, null, 'ok'],
    ['last_few_days', 'partial', 'short post: only 4 stories', null, 'ok'],
    ['last_few_days', 'skipped', 'paused: Last Few Days is paused: the scheduled run makes no post (its pool still refills through the intake).', null, 'planned'],
    ['last_few_days', 'skipped', "quota-filled: Daily fill: people placed 1 Last Few Days post for 2026-12-01, which covers the day's quota of 1.", null, 'ok'],
    ['last_few_days', 'failed', null, 'timed out after 45 minutes', 'failed'],
    ['last_few_days', 'failed', null, 'still running after the 12 h hang backstop', 'failed'],
    ['last_few_days', 'failed', null, 'no stories survived', 'failed'],
    // AI Events (worker.ts `why`, run.ts city notes)
    ['ai_events', 'ok', null, null, 'ok'],
    ['ai_events', 'skipped', 'post-exists: The 2026-W49 posts already exist; the scheduled run made nothing new and ranked the pool (refill).', null, 'ok'],
    ['ai_events', 'skipped', 'paused: AI Events is paused; the scheduled run ranked the 2026-W49 pool (refill) and made no post.', null, 'planned'],
    ['ai_events', 'skipped', 'bad-cap: ai_events.settings.run_cap_usd is not a positive number (got null); the scheduled run only ranked the 2026-W49 pool (refill).', null, 'failed'],
    ['ai_events', 'skipped', 'refill-total-capped: post-exists: The 2026-W49 posts already exist; … Tonight\'s refill total is used up, so the pool was not ranked; it refills next time.', null, 'ok'],
    ['ai_events', 'skipped', 'refill-total-capped: paused: AI Events is paused; … it refills next time.', null, 'planned'],
    ['ai_events', 'skipped', "The week's posts are already past review; nothing was changed.", null, 'ok'],
    ['ai_events', 'skipped', 'Miami has fewer than 2 ranked events this week, so there is no post.', null, 'planned'],
    ['ai_events', 'skipped', 'No city post was made.', null, 'planned'],
    ['ai_events', 'failed', null, 'ranking failed: Jev spend cap $1 reached ($1.2 spent)', 'failed'],
    // Carousels (orchestrator StopReason, social_worker refill-only / refill-total-capped, overnight/runs.ts)
    ['carousels', 'ok', 'target-reached', null, 'ok'],
    ['carousels', 'ok', 'out-of-stories', null, 'ok'],
    ['carousels', 'ok', 'cost-cap', null, 'ok'],
    ['carousels', 'partial', 'out-of-stories', null, 'failed'],
    ['carousels', 'partial', 'cost-cap', null, 'failed'],
    ['carousels', 'partial', 'scoring-failed', null, 'failed'],
    ['carousels', 'partial', 'target-reached', null, 'ok'],
    ['carousels', 'partial', 'refill-only: auto_run is off', null, 'ok'],
    ['carousels', 'partial', 'refill-only: a Last Few Days day', null, 'ok'],
    ['carousels', 'skipped', 'refill-total-capped: auto_run is off', null, 'ok'],
    ['carousels', 'skipped', 'quota-filled', "Daily fill: people placed 2 carousels for 2026-12-01, which covers the day's quota of 2.", 'ok'],
    ['carousels', 'failed', null, 'The daily script exited (1) before finishing the run. boom', 'failed'],
    ['carousels', 'failed', null, 'The worker never claimed this run.', 'failed'],
    ['carousels', 'failed', null, 'The worker stopped while this run was in progress.', 'failed'],
    // Text on Screen (reels.runs.note, read as stop_reason)
    ['reels', 'ok', null, null, 'ok'],
    ['reels', 'ok', "Daily fill: 2 reels already booked for 2026-12-01, which covers the day's quota of 2. No reel was written or rendered; the ideas carry to tomorrow.", null, 'ok'],
    ['reels', 'partial', '1 source(s) failed: Awesome lists.', null, 'ok'],
    ['reels', 'partial', 'No new stories kept from NBC News in their watch window; check the feed.', null, 'ok'],
    ['reels', 'partial', 'Filled 1 of 2 reels.', null, 'ok'],
    ['reels', 'partial', 'Copy failed for 1 idea(s): x: could not ship the best line', null, 'ok'],
    ['reels', 'partial', 'Copy failed: boom', null, 'failed'],
    ['reels', 'partial', '1 source(s) failed: GitHub Trending. Scoring failed: boom', null, 'failed'],
    ['reels', 'partial', 'Text on Screen is paused, so no reel was written or rendered; the ideas carry to tomorrow', null, 'planned'],
    ['reels', 'partial', 'No posting window is open on 2026-12-03, so no reel was rendered. The ideas carry to the next slate.', null, 'planned'],
    ['reels', 'skipped', 'Skipped: month-to-date spend is $101, at or over the $100 watch. Raise the watch deliberately before running again.', null, 'failed'],
    ['reels', 'failed', 'Run did not report a result; released as stale.', null, 'failed'],
    ['reels', 'failed', 'unsupported Unicode escape sequence', null, 'failed'],
  ];
  for (const [v, status, stop, error, outcome] of cases) {
    const what = `${v} ${status} ${stop ?? ''} ${error ?? ''}`;
    // A reels failure carries its text in the note (stop_reason), like the page reads it.
    const e = known(run(v, status, stop, error), what);
    assert.equal(e.outcome, outcome, `${what}: ${e.text}`);
    if (e.outcome === 'failed') assert.notEqual(e.reason, 'other', `${what}: "unrecognized error"`);
  }
});

test('catalog: Explainer idea cycles, AI Drama nights and both render queues', () => {
  // A skipped idea cycle stores no reason (read.ts passes quota-filled).
  known(run('explainers', 'skipped', 'quota-filled'), 'idea cycle skipped');
  const night = (status: string, skipReason: string | null, error: string | null = null) =>
    dramaNightEvent({ vertical: 'reel_ai_drama', day: DAY, at: AT, status, skipReason, error }, NOW)!;
  assert.equal(known(night('skipped', 'quota_filled'), 'quota_filled').outcome, 'ok');
  assert.equal(known(night('skipped', 'daily_spend_cap'), 'daily_spend_cap').reason, 'cap_hit');
  assert.equal(known(night('skipped', 'pool_empty'), 'pool_empty').reason, 'pool_empty');
  assert.equal(known(night('ok', 'daily_cap'), 'ok daily_cap').outcome, 'ok');
  assert.equal(known(night('ok', null), 'ok').outcome, 'ok');
  // No reaper ends a night or an idea cycle: one left running past the backstop is a miss, not "running" forever.
  assert.equal(known(night('running', null), 'stuck night').reason, 'stuck');
  assert.equal(dramaNightEvent({ vertical: 'reel_ai_drama', day: DAY, at: '2026-12-02T11:00:00.000Z', status: 'running', skipReason: null, error: null }, NOW)!.outcome, 'pending');

  const render = (status: string, error: string | null, capped = false) =>
    renderEvent({ vertical: 'explainers', day: DAY, at: AT, label: 'Render', status, capped, error }, NOW)!;
  const fails: Array<[string, string]> = [
    ['Worker restarted while this render was running.', 'abandoned'],
    ['Worker restarted while this job was running.', 'abandoned'],
    ['Session A ended without a plan (incomplete: Claude Code process exited with code 1.)', 'write_failed'],
    ['Session B ended without a video (success). Missing frames 1, 2.', 'render_failed'],
    ['Preflight: Only 3 GB free on the jobs disk; a reel needs 20 GB.', 'preflight'],
    ['No HeyGen voice id is set (Settings → HeyGen voice ID).', 'bad_setting'],
    ['The analogy writer returned no usable analogy in three calls. The topic stays in the pool; the next render tries again.', 'write_failed'],
    ['The render failed: boom', 'render_failed'],
    ['The render produced no video file.', 'render_failed'],
    ['The checked script is unusable: boom', 'write_failed'],
    ['Runaway spend: $9 after render, 2× the $4 cap.', 'cap_hit'],
  ];
  for (const [error, reason] of fails) assert.equal(known(render('failed', error), error).reason, reason, error);
  assert.equal(known(render('failed', 'Spend cap $4 reached in session B.', true), 'capped').reason, 'cap_hit');
  assert.equal(known(render('failed', 'Cancelled by a person'), 'cancelled').outcome, 'planned');
  assert.equal(known(render('killed', null), 'killed').outcome, 'planned');
  assert.equal(known(render('queued', null), 'stuck queued').reason, 'stuck');
  for (const s of RENDER_STATUSES) known(render(s, s === 'failed' ? 'The render produced no video file.' : null), `render status ${s}`);
});

test('catalog: every Stories set status and skip text reads as what it is', () => {
  const build = (status: string, error: string | null) =>
    storyBuildEvent({ vertical: 'stories', day: DAY, at: AT, label: 'Set', status, error })!;
  const skips: Array<[string, DayOutcome]> = [
    ['the ring gave this slot to made set e0e101f8-b3c0-4de8-9236-72a0373f5504 (made for 2026-12-03)', 'ok'],
    ['ai_trivia is retired: no new sets are built', 'planned'],
    ['daily cap reached ($2.10 of $2)', 'failed'],
    ['monthly watch reached ($25.55 of $25)', 'failed'],
    ['only 3 new stories in the pool', 'failed'],
    ['the news chain is not wired (no news deps)', 'failed'],
    ['only 4 story(ies) to post after the rerank', 'failed'],
    ['only 4 story(ies) passed the fact check', 'failed'],
    ['no AI Trivia question passed its fact-check (a: fail | pool empty)', 'failed'],
    ['Real or AI? needs 2 usable pool images, has 1', 'failed'],
    ['no pair cleared the bar and its checks', 'failed'],
    ['no candidate passed the gates (2: unreadable, 3: want_to_guess)', 'failed'],
    ['only 1 headline(s) passed grounding', 'failed'],
  ];
  for (const [error, outcome] of skips) assert.equal(known(build('skipped', error), error).outcome, outcome, error);
  // A publish failure is not a build failure: the set was built.
  assert.equal(known(build('failed', 'quota: The Instagram account has 0 of 25 posts left in its 24-hour quota. 5 frames to post. (nothing went live)'), 'publish fail').outcome, 'ok');
  assert.equal(known(build('failed', 'frame 2: the review changed its words'), 'build fail').outcome, 'failed');
  assert.equal(known(build('requested', 'the previous build stopped before it finished; trying again'), 'retry').outcome, 'pending');
  for (const s of STORY_STATUSES) known(build(s, s === 'skipped' ? 'daily cap reached ($2 of $2)' : null), `build status ${s}`);

  const slot = (status: string, error: string | null) =>
    storySlotEvent({ vertical: 'stories', day: DAY, at: AT, label: 'Set', status, error, publishedAt: null, live: true }, NOW)!;
  const pub = known(slot('failed', 'container: 2 container(s) not ready after 10 checks (nothing went live)'), 'slot publish fail');
  assert.equal(pub.reason, 'publish_failed');
  assert.match(pub.text, /didn't go out/);
  assert.equal(known(slot('skipped', 'ai_trivia is retired: no new sets are built'), 'retired slot').outcome, 'planned');
  for (const s of [...STORY_STATUSES, 'moved'].filter((x) => x !== 'moved')) known(slot(s, s === 'skipped' ? 'daily cap reached ($2 of $2)' : null), `slot status ${s}`);
});

test('catalog: every calendar booking status and cancel note reads as what it is', () => {
  const book = (vertical: Vertical, status: string, error: string | null, approvedBySlot = false) =>
    scheduleEvent({ vertical, day: DAY, at: AT, label: 'post', status, error, publishedAt: null, approvedBySlot }, NOW)!;
  const cancels: Array<[Vertical, string, DayOutcome]> = [
    ['carousels', 'Nobody approved this carousel before its slot, so it was not posted.', 'failed'],
    ['field_notes', 'slot-passed', 'failed'],
    ['last_few_days', 'paused', 'planned'],
    ['last_few_days', 'paused-passed', 'planned'],
    ['reels', 'paused-hold', 'planned'],
    ['explainers', 'Taken off the calendar by a person (unscheduled). It is not approved any more.', 'planned'],
    ['explainers', 'Deleted from the Social Hub.', 'failed'],
    ['explainers', 'This reel was rejected, so it was not posted.', 'failed'],
    ['reel_ai_drama', 'This AI Drama reel was rejected, so it was not posted.', 'failed'],
    ['field_notes', 'Missed its window; place it again to post.', 'failed'],
    ['carousels', 'Hard published from the Social Hub (posted now, outside its slot).', 'ok'],
    ['explainers', 'Hard published from the Social Hub', 'ok'],
  ];
  for (const [v, error, outcome] of cancels) assert.equal(known(book(v, 'cancelled', error), error).outcome, outcome, error);
  assert.equal(known(book('field_notes', 'cancelled', 'slot-passed', true), 'held').outcome, 'ok');
  assert.equal(known(book('reels', 'cancelled', null), 'force post').outcome, 'ok');
  const late = known(book('reels', 'scheduled', 'Song pending: this reel has no song yet (D-170).'), 'queue note');
  assert.equal(late.outcome, 'failed');
  assert.match(late.text, /Song pending/);
  assert.equal(known(book('carousels', 'failed', 'The Instagram account has 0 of 25 posts left in its 24-hour quota.'), 'quota').reason, 'ig_quota');
  for (const s of SCHEDULE_STATUSES) known(book('carousels', s, s === 'cancelled' ? 'paused' : null), `booking status ${s}`);
});

// ---------- 2. the guard: what the code writes today ----------

const files = (dir: string, re: RegExp) =>
  (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).filter((f) => re.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(dir, f));
const all = (src: string, re: RegExp) => [...src.matchAll(re)].map((m) => m[1]!);

test('guard: every stop-reason code a run worker writes has a rule (RUN_CODES)', () => {
  const codes = new Set<string>();
  const writers = [
    'lib/field-notes/run.ts', 'lib/field-notes/worker.ts', 'lib/field-notes/store.ts',
    'lib/lfd/run.ts', 'lib/lfd/worker.ts', 'lib/lfd/store.ts',
    'lib/ai-events/run.ts', 'lib/ai-events/worker.ts', 'lib/ai-events/store.ts',
    'scripts/social_worker.ts', 'lib/social/overnight/runs.ts', 'lib/reel-ai-drama/night.ts',
  ];
  for (const f of writers) {
    const src = read(f);
    for (const c of all(src, /\bskipped\(\s*'([a-z_-]+)'/g)) codes.add(c); // Field Notes skipped('code', note)
    for (const c of all(src, /\bfailed\([^)]*?,\s*'([a-z_-]+)'\)/g)) codes.add(c); // Field Notes failed(error, 'code')
    for (const c of all(src, /stopReason: `([a-z_-]+): /g)) codes.add(c);
    for (const c of all(src, /stop_reason = '([a-z_-]+)'/g)) codes.add(c);
    for (const c of all(src, /stop_reason = \$2[^\n]*?`([a-z_-]+): /g)) codes.add(c);
    for (const c of all(src, /^\s*(?:const why = [^\n]*\n\s*)?[?:]\s*`([a-z_-]+): /gm)) codes.add(c); // AI Events' `why`
    for (const c of all(src, /writeSkipped\(\w+, \w+, '([a-z_]+)'/g)) codes.add(c); // AI Drama nights
    for (const c of all(src, /THEN '([a-z_]+)' ELSE NULL END/g)) codes.add(c);
  }
  // The carousels' orchestrator union.
  const union = /export type StopReason = ([^;]+);/.exec(read('lib/social/pipeline/orchestrator.ts'))![1]!;
  for (const c of all(union, /'([a-z-]+)'/g)) codes.add(c);
  // A scan that finds nothing has broken, not passed.
  for (const c of ['made-booked', 'photos-short', 'abandoned', 'refill-total-capped', 'paused', 'post-exists', 'cost-cap', 'pool_empty', 'daily_cap']) assert.ok(codes.has(c), `the scan no longer finds ${c}`);
  const missing = [...codes].filter((c) => !(c in RUN_CODES));
  assert.deepEqual(missing, [], `run workers write codes the Health tab has no rule for: ${missing.join(', ')} (add them to RUN_CODES in lib/social-hub/health/day/rules.ts)`);
  // And each code resolves to a real line through stopCode.
  for (const c of Object.keys(RUN_CODES)) assert.equal(stopCode(`${c}: note`), c);
});

test('guard: every skip text a Stories build writes has a rule (STORY_SKIPS)', () => {
  const texts: string[] = [];
  for (const f of files('lib/stories/build', /\.ts$/)) {
    const src = read(f);
    for (const m of src.matchAll(/\bskip: (?:'([^']+)'|`([^`]+)`)/g)) texts.push(m[1] ?? m[2]!);
    for (const m of src.matchAll(/markSkipped\([^`'\n]*?(?:'([^']+)'|`([^`]+)`)\)/g)) texts.push(m[1] ?? m[2]!);
  }
  const unique = [...new Set(texts.map(sample))];
  assert.ok(unique.length >= 8, `the scan found only ${unique.length} skip texts`);
  const missing = unique.filter((t) => !storySkip(t));
  assert.deepEqual(missing, [], `Stories builds write skip texts the Health tab has no rule for (add them to STORY_SKIPS): ${missing.join(' | ')}`);
});

test('guard: every note a writer leaves on a cancelled booking has a rule (CANCEL_NOTES)', () => {
  const notes: string[] = [];
  const writers = [
    ...files('lib', /(^|\/)(schedule|unslot|spine|publish|repository)\.ts$/).filter((f) => !/publishing\/actions\//.test(f)),
  ];
  for (const f of writers) {
    const src = read(f);
    notes.push(...all(src, /\b[A-Z_]*(?:NOT_APPROVED|REJECTED|REJECTED_SLOT|HARD_PUBLISH|UNSCHEDULED|MISSED|DELETED)_NOTE = '([^']+)'/g));
    notes.push(...all(src, /\b[A-Z_]*(?:PAUSED|PASSED)_REASON = '([^']+)'/g));
    notes.push(...all(src, /status = 'cancelled',\s*error = '([^']+)'/g));
  }
  notes.push(...all(/export type UnslotReason = ([^;]+);/.exec(read('lib/content-type/state.ts'))![1]!, /'([^']+)'/g));
  const unique = [...new Set(notes)];
  for (const n of ['slot-passed', 'paused-hold', 'Deleted from the Social Hub.', 'Missed its window; place it again to post.']) assert.ok(unique.includes(n), `the scan no longer finds "${n}"`);
  const missing = unique.filter((n) => !cancelNote(n));
  assert.deepEqual(missing, [], `writers cancel bookings with notes the Health tab has no rule for (add them to CANCEL_NOTES): ${missing.join(' | ')}`);
  assert.ok(CANCEL_NOTES.length >= 7);
});

test('guard: the statuses the Health rules list match the code\'s own unions', () => {
  const setStatus = /export type SetStatus =([^;]+);/.exec(read('lib/stories/repository.ts'))![1]!;
  assert.deepEqual(all(setStatus, /'([a-z]+)'/g).sort(), [...STORY_STATUSES].sort());
  const sched = /export type ScheduleStatus =([^;]+);/.exec(read('lib/reels/publish/schedule.ts'))![1]!;
  assert.deepEqual(all(sched, /'([a-z]+)'/g).sort(), [...SCHEDULE_STATUSES].sort());
  const drama = /export type JobStatus =([^;]+);/.exec(read('lib/reel-ai-drama/production/jobs.ts'))![1]!;
  for (const s of all(drama, /'([a-z]+)'/g)) assert.ok((RENDER_STATUSES as readonly string[]).includes(s), `AI Drama job status ${s}`);
});

test("guard: a person's click render is not the night's run: renders are read auto only (root cause D)", () => {
  const src = read('lib/social-hub/health/day/read.ts');
  for (const table of ['explainers.jobs', 'reel_ai_drama.jobs', 'explainers.idea_cycles']) {
    const q = new RegExp(`FROM ${table.replace('.', '\\.')}(?: [a-z])?\\s+WHERE ([^\`]*)`).exec(src)?.[1] ?? '';
    assert.match(q, /trigger = 'auto'/, `${table} is read without its auto-only filter`);
  }
  // A forced idea cycle's renders are stamped 'auto' too: the render read leaves out those a 'click' cycle requested.
  assert.match(src, /c\.trigger = 'click'/, 'the render read no longer leaves out forced-cycle renders');
  assert.match(read('lib/explainers/ideas/cycle.ts'), /force \? 'click' : 'auto'/);
  // The trigger values the filter relies on (lib/explainers/types.ts, lib/reel-ai-drama/production/jobs.ts).
  assert.match(read('lib/explainers/types.ts'), /JobTrigger = 'click' \| 'auto'/);
  assert.match(read('lib/reel-ai-drama/production/jobs.ts'), /JobTrigger = 'auto' \| 'click'/);
});
