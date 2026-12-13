import { shortRunError } from '@/lib/content-type/run-status';
import { REASON_LABEL, reasonFor } from '@/lib/social-hub/health/reasons';
import type { Vertical } from '@/lib/social-hub/types';

/**
 * The Health tab, one content type × one New York day (planning/Social Hub/2026-11-29-health-tab/plan.md H1–H9).
 * A day is healthy when every run that started that day worked and every slot that day went out. Pure: rows in,
 * events and tones out, so every rule is tested offline.
 */

export type DayOutcome = 'ok' | 'failed' | 'planned' | 'pending';
export type DayEvent = {
  vertical: Vertical;
  day: string;
  kind: 'run' | 'slot';
  at: string;
  outcome: DayOutcome;
  /** Plain words for the hover card, without the time. */
  text: string;
  stage: string;
  reason: string;
  raw: string | null;
};
/** green / red / grey, and "in progress" for today until it is decided. */
export type DayTone = 'worked' | 'failed' | 'none' | 'live';

/** A slot that should have posted is a miss this long after its time (the publisher's own late rule is 60 min). */
export const LATE_MINUTES = 60;
/** An empty calendar slot counts as missed this long after its time (the booking window is slot + 15 min). */
export const EMPTY_GRACE_MINUTES = 15;
/** Empty-slot detection starts here: the calendar's template only describes days from this date on. */
export const EMPTY_SLOTS_FROM = '2026-11-29';

export function dayTone(events: readonly DayEvent[], isToday: boolean): DayTone {
  if (events.some((e) => e.outcome === 'failed')) return 'failed';
  if (isToday && events.some((e) => e.outcome === 'pending')) return 'live';
  if (events.some((e) => e.outcome === 'ok')) return 'worked';
  return 'none';
}

/** Green days in a row, newest first; grey and in-progress days neither count nor break it. */
export function dayStreak(tones: readonly DayTone[]): number {
  let n = 0;
  for (let i = tones.length - 1; i >= 0; i--) {
    const t = tones[i];
    if (t === 'none' || t === 'live') continue;
    if (t === 'failed') break;
    n++;
  }
  return n;
}

/** "ran out of API credits", or the first clause of the error when no label fits. */
export function whyText(stage: string, raw: string | null | undefined): string {
  const code = reasonFor(stage, raw);
  if (code !== 'other') return REASON_LABEL[code] ?? code;
  const s = shortRunError(raw);
  return s || 'no reason was recorded';
}

const at = (iso: string) => new Date(iso).toISOString();
type Base = { vertical: Vertical; day: string; at: string };
const ev = (b: Base, kind: DayEvent['kind'], outcome: DayOutcome, text: string, stage: string, raw: string | null, reason?: string): DayEvent => ({
  ...b, at: at(b.at), kind, outcome, text, stage, raw, reason: reason ?? (outcome === 'failed' ? reasonFor(stage, raw) : outcome),
});

// ---------- runs ----------

/** A generic run row: reels, carousels, Last Few Days, AI Events, Field Notes. */
export type RunRow = Base & { label: string; status: string; stopReason: string | null; error: string | null };

const RUNNING = ['queued', 'requested', 'running', 'claimed', 'building', 'started'];

/** A run still running this long after it started is dead: every worker's hang backstop is 12 h (lib/content-runs/hang-guard.ts). */
export const STUCK_HOURS = 12;

/**
 * The code a run's stop reason starts with: `photos-short: 3 photo(s) …` → `photos-short`, `abandoned` → `abandoned`.
 * Null for free text (AI Events' city notes, reels' night notes).
 */
export function stopCode(stop: string | null | undefined): string | null {
  const m = /^([a-z][a-z_-]*(?: post)?)(?::|$)/.exec(stop ?? '');
  return m ? m[1]! : null;
}

/**
 * Every stop-reason code the run workers write, and what it means (the 2026-12-08 audit, root cause F). The guard test
 * (tests/social-health-vocabulary.test.ts) reads the workers' code and fails when one writes a code missing here.
 *  - nothing:  nothing new was needed (the day is covered, or the night only refills its pool).
 *  - planned:  the type chose to make no post (paused).
 *  - blocked:  a person has to act first; the day is still a miss.
 *  - miss:     the night should have made a post and didn't.
 *  - note:     the run made its post(s); the code is a note on how it went.
 *  - nested:   a prefix on another reason (refill-total-capped: <the reason it would have had>).
 */
export const RUN_CODES = {
  'post-exists': 'nothing', 'quota-filled': 'nothing', quota_filled: 'nothing', 'refill-only': 'nothing', 'made-booked': 'nothing',
  'rebuild-unsupported': 'nothing', 'target-reached': 'note', 'refill-total-capped': 'nested',
  paused: 'planned',
  'photos-short': 'blocked', 'scoring-not-approved': 'blocked', 'pending-drafts': 'blocked', 'draft-cap': 'blocked', pending: 'blocked',
  'no-tip': 'miss', 'seed-unavailable': 'miss', insufficient_source: 'miss', 'bad-cap': 'miss', 'out-of-stories': 'miss', 'scoring-failed': 'miss',
  'cost-cap': 'miss', daily_spend_cap: 'miss', pool_empty: 'miss', abandoned: 'miss', cap: 'miss', gate: 'miss', 'write-failed': 'miss',
  daily_cap: 'note', 'short post': 'note',
} as const satisfies Record<string, 'nothing' | 'planned' | 'blocked' | 'miss' | 'note' | 'nested'>;

/** Plain words for each miss or blocked code, after "<label> skipped: ". */
const CODE_TEXT: Record<string, [text: string, reason: string]> = {
  'photos-short': ['not enough photos are ready', 'photos_short'],
  'scoring-not-approved': ['the scoring questions are not approved yet', 'scoring_not_approved'],
  'pending-drafts': ['too many posts were waiting for review', 'review_backlog'],
  'draft-cap': ['too many posts were waiting for review', 'review_backlog'],
  pending: ['too many posts were waiting for review', 'review_backlog'],
  'no-tip': ['not enough usable tips', 'no_tip'],
  'seed-unavailable': ['the seeded tip was missing or already used', 'seed_unavailable'],
  insufficient_source: ["the sources didn't support enough tips", 'insufficient_source'],
  'bad-cap': ['its run cap setting is not a positive number', 'bad_setting'],
  'out-of-stories': ['no story was usable, so it made no post', 'out_of_stories'],
  'scoring-failed': ['story scoring failed, so it made no post', 'scoring_failed'],
  'cost-cap': ['it hit its spend cap before making a post', 'cap_hit'],
  daily_spend_cap: ["the day's spend cap was already reached", 'cap_hit'],
  pool_empty: ['no pitch in the pool could be picked', 'pool_empty'],
};

/** AI Events' own skip notes carry no code (lib/ai-events/run.ts). */
const AI_EVENTS_DONE = /^The week's posts are already past review/;
const AI_EVENTS_NO_PICKS = /has fewer than \d+ ranked events|^No city post was made/;
/** Text on Screen's notes (lib/reels/run.ts): a night that made no reel says so in one of these. */
const REELS_PAUSED = /Text on Screen is paused, so no reel was written/;
const REELS_NO_WINDOW = /No posting window is (still open today|open on)/;
const REELS_NOTHING_MADE = /(?:^|\. |: )(?:Copy failed: |Scoring failed: )/;
const REELS_BUDGET = /^Skipped: month-to-date spend/;

/**
 * Which runs worked. A skip that means "nothing was needed" worked; a skip that left nothing to post is a miss unless it
 * is a planned no-post (paused, AI Events with no event above the bar, H2). `now` turns a run left running past
 * STUCK_HOURS into a miss (no reaper ends some of them: explainers idea cycles, AI Drama nights).
 */
export function runEvent(r: RunRow, now?: Date): DayEvent | null {
  const why = r.error ?? r.stopReason;
  const stop = r.stopReason ?? '';
  const code = stopCode(stop);
  const note = (t: string | null) => (t ? ` (note: ${shortRunError(t)})` : '');
  if (RUNNING.includes(r.status)) {
    if (now && now.getTime() - Date.parse(r.at) > STUCK_HOURS * 3_600_000) {
      return ev(r, 'run', 'failed', `${r.label} was still running ${STUCK_HOURS} hours after it started: the worker stopped without ending it`, 'run', why, 'stuck');
    }
    return ev(r, 'run', 'pending', `${r.label} is running`, 'run', null);
  }
  if (r.status === 'failed') {
    if (code === 'abandoned' || /abandoned/.test(r.error ?? '')) return ev(r, 'run', 'failed', `${r.label} was cut off when the worker restarted`, 'run', why, 'abandoned');
    return ev(r, 'run', 'failed', `${r.label} failed: ${whyText('run', why)}`, 'run', why);
  }
  if (r.status === 'ok') {
    // Carousels: shipped at least one, then stopped short of the target (lib/social/pipeline/orchestrator.ts).
    if (code === 'cost-cap') return ev(r, 'run', 'ok', `${r.label} worked, then stopped at its spend cap`, 'run', null);
    if (code === 'out-of-stories') return ev(r, 'run', 'ok', `${r.label} worked, then ran out of usable stories`, 'run', null);
    if (code === 'daily_cap') return ev(r, 'run', 'ok', `${r.label} worked (a render was refused at the daily cap; made reels filled the rest)`, 'run', null);
    return ev(r, 'run', 'ok', `${r.label} worked`, 'run', null);
  }
  if (r.status === 'partial') {
    if (code === 'refill-only' || code === 'target-reached') return ev(r, 'run', 'ok', `${r.label} had nothing new to make`, 'run', null);
    if (code && CODE_TEXT[code] && RUN_CODES[code as keyof typeof RUN_CODES] === 'miss') {
      const [text, reason] = CODE_TEXT[code]!;
      return ev(r, 'run', 'failed', `${r.label} made no post: ${text}`, 'run', why, reason);
    }
    if (r.vertical === 'reels') {
      if (REELS_PAUSED.test(stop)) return ev(r, 'run', 'planned', `${r.label}: Text on Screen is paused, so no reel was made (planned)`, 'run', why, 'paused');
      if (REELS_NOTHING_MADE.test(stop)) return ev(r, 'run', 'failed', `${r.label} made no reel: ${shortRunError(stop)}`, 'run', why, 'write_failed');
      if (REELS_NO_WINDOW.test(stop)) return ev(r, 'run', 'planned', `${r.label}: no posting window was open, so no reel was made (planned)`, 'run', why, 'no_window');
    }
    return ev(r, 'run', 'ok', `${r.label} worked${note(stop || r.error)}`, 'run', null);
  }
  if (r.status === 'skipped') {
    if (code === 'refill-total-capped') {
      // A refill-only night with no refill room left. AI Events nests the reason it would have had: judge by that.
      const inner = stop.replace(/^refill-total-capped:\s*/, '');
      if (stopCode(inner) && stopCode(inner) !== 'refill-total-capped' && inner !== stop) return runEvent({ ...r, stopReason: inner }, now);
      return ev(r, 'run', 'ok', `${r.label} had nothing new to make (tonight's refill total was used up)`, 'run', null);
    }
    if (code === 'made-booked') return ev(r, 'run', 'ok', `${r.label} had nothing new to make: a post made earlier was booked for its day`, 'run', null);
    if (code && RUN_CODES[code as keyof typeof RUN_CODES] === 'nothing') return ev(r, 'run', 'ok', `${r.label} had nothing new to make`, 'run', null);
    if (code === 'paused') return ev(r, 'run', 'planned', `${r.label}: the type is paused, so it made no post (planned)`, 'run', why, 'paused');
    if (r.vertical === 'ai_events') {
      if (AI_EVENTS_DONE.test(stop)) return ev(r, 'run', 'ok', `${r.label} had nothing new to make`, 'run', null);
      if (!code && AI_EVENTS_NO_PICKS.test(stop)) return ev(r, 'run', 'planned', `${r.label}: no event cleared the bar, so no post (planned)`, 'run', why, 'no_picks');
    }
    if (r.vertical === 'reels' && REELS_BUDGET.test(stop)) return ev(r, 'run', 'failed', `${r.label} skipped: month-to-date spend reached its watch`, 'run', why, 'cap_hit');
    if (code && CODE_TEXT[code]) {
      const [text, reason] = CODE_TEXT[code]!;
      // A person has to act first (Lucas's BLOCKED_REASONS): still a miss on this page (H4); the run's own words say what to do.
      const todo = RUN_CODES[code as keyof typeof RUN_CODES] === 'blocked' ? stop.replace(/^[a-z_-]+:\s*/, '') : '';
      return ev(r, 'run', 'failed', `${r.label} skipped: ${text}${todo ? ` (${todo})` : ''}`, 'run', why, reason);
    }
    return ev(r, 'run', 'failed', `${r.label} skipped for a reason the Health tab doesn't know yet: ${shortRunError(why) || 'none was recorded'}`, 'run', why, 'unknown_reason');
  }
  return ev(r, 'run', 'failed', `${r.label} ended in a state the Health tab doesn't know yet ("${r.status}")`, 'run', why, 'unknown_reason');
}

/** An AI Drama night (its 12:00 AM fill). */
export function dramaNightEvent(r: Base & { status: string; skipReason: string | null; error: string | null }, now?: Date): DayEvent | null {
  return runEvent({ ...r, label: 'Night fill', stopReason: r.skipReason }, now);
}

/**
 * A render job (Explainers, AI Drama). Statuses: lib/explainers/types.ts JOB_STATUSES and
 * lib/reel-ai-drama/production/jobs.ts JobStatus ('killed': a person cancelled it before it ran).
 */
export const RENDER_STATUSES = ['requested', 'queued', 'running', 'ok', 'failed', 'killed'] as const;
export function renderEvent(r: Base & { label: string; status: string; capped: boolean; error: string | null }, now?: Date): DayEvent | null {
  if (r.capped) return ev(r, 'run', 'failed', `${r.label} stopped at its spend cap`, 'render', r.error, 'cap_hit');
  if (r.status === 'failed') {
    if (/^Cancelled by a person/i.test(r.error ?? '')) return ev(r, 'run', 'planned', `${r.label} was cancelled by a person`, 'render', r.error, 'cancelled');
    return ev(r, 'run', 'failed', `${r.label} failed: ${whyText('render', r.error)}`, 'render', r.error);
  }
  if (r.status === 'ok') return ev(r, 'run', 'ok', `${r.label} worked`, 'render', null);
  if (r.status === 'killed') return ev(r, 'run', 'planned', `${r.label} was cancelled by a person`, 'render', r.error, 'cancelled');
  if (RUNNING.includes(r.status)) {
    if (now && now.getTime() - Date.parse(r.at) > STUCK_HOURS * 3_600_000) {
      return ev(r, 'run', 'failed', `${r.label} was still ${r.status === 'running' ? 'running' : 'waiting to start'} ${STUCK_HOURS} hours later: the worker never finished it`, 'render', r.error, 'stuck');
    }
    return ev(r, 'run', 'pending', `${r.label} is running`, 'render', null);
  }
  return ev(r, 'run', 'failed', `${r.label} ended in a state the Health tab doesn't know yet ("${r.status}")`, 'render', r.error, 'unknown_reason');
}

/**
 * Every skip text a Stories build writes (lib/stories/build/index.ts markSkipped and the builders' `skip:` returns), and
 * what it means. The guard test reads the builders' code and fails when one writes a text no entry matches. Old texts
 * no builder writes any more stay here so past days still read right.
 */
export const STORY_SKIPS: ReadonlyArray<{ match: RegExp; kind: 'nothing' | 'planned' | 'cap' | 'material'; text: string }> = [
  { match: /^the ring gave this slot to made set/, kind: 'nothing', text: 'a set made earlier already holds this slot' },
  { match: /^\S+ is retired: no new sets are built/, kind: 'planned', text: 'the series is retired, so no set is built (planned)' },
  { match: /^daily cap reached|^monthly watch reached/, kind: 'cap', text: 'hit its spend cap' },
  { match: /^only \d+ new stories in the pool|^only \d+ story\(ies\) (to post after the rerank|passed the fact check)|^only \d+ headline\(s\) passed grounding/, kind: 'material', text: 'not enough usable stories' },
  { match: /^the news chain is not wired/, kind: 'material', text: 'the news chain is not set up on the worker' },
  { match: /^no AI Trivia question passed its fact-check|^no written question cleared the bar/, kind: 'material', text: 'no question passed its checks' },
  { match: /^Real or AI\? needs \d+ usable pool images/, kind: 'material', text: 'not enough usable pool images' },
  { match: /^no pair cleared the bar|^no candidate passed the gates|^no new numbers this week|^no free-tool leads/, kind: 'material', text: 'nothing cleared the bar' },
];
export const storySkip = (error: string | null | undefined) => STORY_SKIPS.find((x) => x.match.test(error ?? ''));

/** A Stories publish failure (lib/stories/spine.ts PUBLISH_FAILURE): the set was built; posting it failed. */
const STORY_PUBLISH_FAILURE = /^(quota|container|publish|frames without)/;

/** A Stories set's build (auto only: a person's Generate is not the night's run). */
export function storyBuildEvent(r: Base & { label: string; status: string; error: string | null }): DayEvent | null {
  if (r.status === 'skipped') {
    const k = storySkip(r.error);
    if (!k) return ev(r, 'run', 'failed', `${r.label} was skipped for a reason the Health tab doesn't know yet: ${shortRunError(r.error) || 'none was recorded'}`, 'build', r.error, 'unknown_reason');
    if (k.kind === 'nothing') return ev(r, 'run', 'ok', `${r.label} had nothing new to make: ${k.text}`, 'build', null);
    if (k.kind === 'planned') return ev(r, 'run', 'planned', `${r.label}: ${k.text}`, 'build', r.error, 'retired');
    if (k.kind === 'cap') return ev(r, 'run', 'failed', `${r.label} was skipped: it hit its spend cap`, 'build', r.error, 'cap_hit');
    return ev(r, 'run', 'failed', `${r.label} was skipped: ${k.text} (${shortRunError(r.error)})`, 'build', r.error, 'not_enough_material');
  }
  if (r.status === 'failed' && STORY_PUBLISH_FAILURE.test(r.error ?? '')) return ev(r, 'run', 'ok', `${r.label} was built`, 'build', null);
  if (r.status === 'failed') return ev(r, 'run', 'failed', `${r.label} build failed: ${whyText('build', r.error)}`, 'build', r.error);
  if (r.status === 'requested' || r.status === 'building') return ev(r, 'run', 'pending', `${r.label} is being built`, 'build', null);
  if (STORY_STATUSES.includes(r.status)) return ev(r, 'run', 'ok', `${r.label} was built`, 'build', null);
  return ev(r, 'run', 'failed', `${r.label} is in a state the Health tab doesn't know yet ("${r.status}")`, 'build', r.error, 'unknown_reason');
}

/** stories.sets statuses (lib/stories/repository.ts SetStatus), plus 'moved' for a ring-moved set read back onto its old day. */
export const STORY_STATUSES: readonly string[] = ['requested', 'building', 'ready', 'approved', 'scheduled', 'publishing', 'published', 'rejected', 'failed', 'skipped'];

// ---------- slots ----------

/**
 * Every note a cancelled booking can carry (social_hub.schedule.error; the 2026-12-08 audit's catalog of every writer).
 * The guard test reads the writers' note constants and fails when one has no entry here. Order matters: first match wins.
 *  - person:   a person or a pause took it off the calendar (planned, not a miss).
 *  - ok:       it posted another way (Hard publish, Force post).
 *  - the rest have their own rule in scheduleEvent.
 */
export const CANCEL_NOTES: ReadonlyArray<{ match: RegExp; kind: 'not_approved' | 'slot_passed' | 'person' | 'deleted' | 'rejected' | 'missed_window' | 'hard_published' }> = [
  { match: /^Nobody approved this .* before its slot/, kind: 'not_approved' },
  { match: /^slot-passed$/, kind: 'slot_passed' },
  { match: /^(paused|paused-hold|paused-passed)$|^Taken off the calendar by a person/, kind: 'person' },
  { match: /^Deleted from the Social Hub/, kind: 'deleted' },
  { match: /was rejected, so it was not posted/, kind: 'rejected' },
  { match: /^Missed its window; place it again to post/, kind: 'missed_window' },
  { match: /^Hard published from the Social Hub/, kind: 'hard_published' },
];
export const cancelNote = (error: string | null | undefined) => CANCEL_NOTES.find((x) => x.match.test(error ?? ''));
/** social_hub.schedule statuses (lib/reels/publish/schedule.ts ScheduleStatus; db CHECK). */
export const SCHEDULE_STATUSES: readonly string[] = ['scheduled', 'publishing', 'published', 'cancelled', 'failed'];

/**
 * Reasons a made post is gone on the spine (deleted in the hub, or rejected by a person). A gone post never covers its
 * slot: the slot is missing, with this reason, unless another booking replaced it (model.ts dropReplaced).
 */
export const GONE_REASONS: ReadonlySet<string> = new Set(['deleted_in_hub', 'rejected_in_hub']);
const GONE_TEXT = { deleted: 'was deleted in the Social Hub', rejected: 'was rejected by a person' } as const;
const goneReason = (g: 'deleted' | 'rejected') => (g === 'deleted' ? 'deleted_in_hub' : 'rejected_in_hub');

/**
 * A booking on social_hub.schedule, any status. `slotAt` is its publish time. `approvedBySlot`: an approval was decided
 * at or before the slot (social_hub.approvals). The publisher's sweep writes `slot-passed` on every due booking of a
 * type that isn't Live, approved or not (content-type/unslot.ts cancelPassedSlots), so only this says whether it held.
 */
export function scheduleEvent(r: Base & { label: string; status: string; error: string | null; publishedAt: string | null; approvedBySlot?: boolean }, now: Date): DayEvent | null {
  const time = clock(r.at);
  const late = now.getTime() > Date.parse(r.at) + LATE_MINUTES * 60_000;
  const e = r.error ?? '';
  switch (r.status) {
    case 'published':
      return ev(r, 'slot', 'ok', `${time} ${r.label} posted${r.publishedAt ? ` at ${clock(r.publishedAt)}` : ''}`, 'publish', null);
    case 'failed':
      return ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: ${whyText('publish', r.error)}`, 'publish', r.error);
    case 'cancelled': {
      const note = cancelNote(e);
      // A reels Force post cancels its booking without a note (lib/reels/publish/schedule.ts cancelScheduledPost).
      if (!r.error && r.vertical === 'reels') return ev(r, 'slot', 'ok', `${time} ${r.label} was posted by hand outside its slot (Force post)`, 'publish', null);
      switch (note?.kind) {
        case 'not_approved':
          return ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: nobody approved it before its slot`, 'publish', r.error, 'not_approved');
        case 'slot_passed':
          return r.approvedBySlot === false
            ? ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: nobody approved it before its slot`, 'publish', r.error, 'not_approved')
            : ev(r, 'slot', 'ok', `${time} ${r.label} was approved and held its slot (Approval mode, not posted to Instagram)`, 'publish', null);
        // A gone post leaves its slot empty: a miss with the reason, not a planned no-post (the end state: every slot filled or honestly empty).
        case 'deleted':
          return ev(r, 'slot', 'failed', `${time} ${r.label} ${GONE_TEXT.deleted}, so the slot had nothing to post`, 'publish', r.error, 'deleted_in_hub');
        case 'rejected':
          return ev(r, 'slot', 'failed', `${time} ${r.label} ${GONE_TEXT.rejected}, so the slot had nothing to post`, 'publish', r.error, 'rejected_in_hub');
        case 'person':
          return ev(r, 'slot', 'planned', `${time} ${r.label} was taken off by a person or a pause`, 'publish', r.error);
        case 'missed_window':
          return ev(r, 'slot', 'failed', `${time} ${r.label} was approved but missed its posting window`, 'publish', r.error, 'missed_window');
        case 'hard_published':
          return ev(r, 'slot', 'ok', `${time} ${r.label} was posted by hand outside its slot (Hard publish)`, 'publish', null);
        default:
          return ev(r, 'slot', 'failed', `${time} ${r.label} was cancelled for a reason the Health tab doesn't know yet: ${shortRunError(r.error) || 'none was recorded'}`, 'publish', r.error, 'unknown_reason');
      }
    }
    case 'scheduled':
    case 'publishing':
      // A release the queue refused for now writes its note back on the booking (Song pending, no finished video).
      return late
        ? ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out${r.error ? `: ${whyText('publish', r.error)}` : ''}`, 'publish', r.error, 'not_posted')
        : ev(r, 'slot', 'pending', `${time} ${r.label} is booked`, 'publish', null);
    default:
      return ev(r, 'slot', 'failed', `${time} ${r.label} is in a state the Health tab doesn't know yet ("${r.status}")`, 'publish', r.error, 'unknown_reason');
  }
}

/**
 * A Stories set's state at its slot, from its state now (root cause A of the 2026-12-08 audit). A set rejected or
 * deleted after its slot passed was, at the slot, only waiting (or approved, if approved by then); a set approved after
 * its slot was not approved at it. `endedAt`: when it was rejected or deleted. Anything else is returned as it is.
 */
export function storyStateAtSlot(
  r: { status: string; gone: 'deleted' | 'rejected' | null; approvedAt: string | null; endedAt: string | null },
  slotAt: string,
): { status: string; gone: 'deleted' | 'rejected' | null } {
  const slot = Date.parse(slotAt);
  const approvedBy = r.approvedAt != null && Date.parse(r.approvedAt) <= slot;
  const ended = r.status === 'rejected' || r.gone != null;
  if (ended && r.endedAt != null && Date.parse(r.endedAt) > slot) return { status: approvedBy ? 'approved' : 'ready', gone: null };
  if (r.status === 'approved' && r.approvedAt != null && !approvedBy) return { status: 'ready', gone: r.gone };
  return { status: r.status, gone: r.gone };
}

/** A Stories set that was made and has not posted yet: what a deletion or rejection in the hub takes away. */
const MADE_SET = ['ready', 'approved', 'scheduled', 'publishing'];

/** A Stories set's slot (they post themselves). `slotAt`: its booked minute, else its calendar slot. */
export function storySlotEvent(
  r: Base & { label: string; status: string; error: string | null; publishedAt: string | null; live: boolean; gone?: 'deleted' | 'rejected' | null },
  now: Date,
): DayEvent | null {
  const time = clock(r.at);
  const passed = now.getTime() > Date.parse(r.at) + EMPTY_GRACE_MINUTES * 60_000;
  const late = now.getTime() > Date.parse(r.at) + LATE_MINUTES * 60_000;
  // Deleted or rejected on the spine (social_hub.content_items / approvals): the set can't post, whatever its own status says.
  // Only a made set (built, waiting or approved) can be gone; a skipped or failed set already says why its slot is empty.
  const gone = r.status === 'rejected' ? (r.gone === 'deleted' ? 'deleted' : 'rejected') : MADE_SET.includes(r.status) ? r.gone ?? null : null;
  if (gone) {
    return passed
      ? ev(r, 'slot', 'failed', `${time} ${r.label} ${GONE_TEXT[gone]}, so the slot had nothing to post`, 'publish', r.error, goneReason(gone))
      : ev(r, 'slot', 'pending', `${time} ${r.label} ${GONE_TEXT[gone]}; nothing is ready for this slot yet`, 'publish', null);
  }
  switch (r.status) {
    case 'published':
      return ev(r, 'slot', 'ok', `${time} ${r.label} posted${r.publishedAt ? ` at ${clock(r.publishedAt)}` : ''}`, 'publish', null);
    case 'ready':
      return passed
        ? ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: nobody approved it before its slot`, 'publish', null, 'not_approved')
        : ev(r, 'slot', 'pending', `${time} ${r.label} is built and waiting for approval`, 'publish', null);
    case 'approved':
    case 'scheduled':
    case 'publishing':
      if (!late) return ev(r, 'slot', 'pending', `${time} ${r.label} is approved`, 'publish', null);
      return r.live
        ? ev(r, 'slot', 'failed', `${time} ${r.label} was approved but didn't go out`, 'publish', r.error, 'not_posted')
        : ev(r, 'slot', 'ok', `${time} ${r.label} was approved and held its slot (Approval mode, not posted to Instagram)`, 'publish', null);
    case 'requested':
    case 'building':
      return passed
        ? ev(r, 'slot', 'failed', `${time} ${r.label} was still being built at its slot`, 'publish', null, 'empty_slot')
        : ev(r, 'slot', 'pending', `${time} ${r.label} is being built`, 'publish', null);
    case 'failed':
      if (STORY_PUBLISH_FAILURE.test(r.error ?? '')) return ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: ${whyText('publish', r.error)}`, 'publish', r.error, 'publish_failed');
    // falls through: a build failure
    case 'skipped':
      if (r.status === 'skipped' && storySkip(r.error)?.kind === 'planned') return ev(r, 'slot', 'planned', `${time} ${r.label}: the series is retired (planned)`, 'publish', r.error, 'retired');
      // The build already says why (its run line); the slot line only says the slot went empty.
      return ev(r, 'slot', 'failed', `${time} slot had nothing to post: the ${r.label} was ${r.status === 'skipped' ? 'skipped' : 'not built'}`, 'publish', r.error, 'empty_slot');
    default:
      return ev(r, 'slot', 'failed', `${time} ${r.label} is in a state the Health tab doesn't know yet ("${r.status}")`, 'publish', r.error, 'unknown_reason');
  }
}

/**
 * The made-set ring (lib/stories/build/made-ring.ts) moves a made set whose day has passed onto a later night's day and
 * skips that night's new set, writing "the ring gave this slot to made set <id> (made for <day>)". The moved set no
 * longer carries <day>, so without this its old slot would read as empty. Returns each move whose old day is in
 * from..to: that slot had the moved set, not nothing.
 */
const RING_GAVE = /^the ring gave this slot to made set (\S+) \(made for (\d{4}-\d{2}-\d{2})\)/;
export function ringMoves(rows: ReadonlyArray<{ status?: unknown; error?: unknown }>, from: string, to: string): Array<{ setId: string; madeFor: string }> {
  const out: Array<{ setId: string; madeFor: string }> = [];
  for (const r of rows) {
    const m = r.status === 'skipped' ? RING_GAVE.exec(String(r.error ?? '')) : null;
    if (m && m[2]! >= from && m[2]! <= to) out.push({ setId: m[1]!, madeFor: m[2]! });
  }
  return out;
}

/** A moved set's state at its old slot: approved only when it was approved by then (an approval after it moved came too late). */
export function movedSetStatus(approvedAt: string | null, slotAt: string): 'approved' | 'ready' {
  return approvedAt && Date.parse(approvedAt) <= Date.parse(slotAt) ? 'approved' : 'ready';
}

/**
 * A made post with no booking on its day (root cause B of the 2026-12-08 audit). Field Notes books a slot only when a
 * person approves the post, so an unapproved post leaves its slot unbooked: at the slot it was made and waiting, not
 * missing. `gone`: deleted or rejected in the hub before the slot (read.ts judges that at slot time).
 */
export function unbookedPostEvent(r: Base & { label: string; gone: 'deleted' | 'rejected' | null }, now: Date): DayEvent {
  const time = clock(r.at);
  const passed = now.getTime() > Date.parse(r.at) + EMPTY_GRACE_MINUTES * 60_000;
  if (r.gone) {
    return passed
      ? ev(r, 'slot', 'failed', `${time} ${r.label} ${GONE_TEXT[r.gone]}, so the slot had nothing to post`, 'publish', null, goneReason(r.gone))
      : ev(r, 'slot', 'pending', `${time} ${r.label} ${GONE_TEXT[r.gone]}; nothing is ready for this slot yet`, 'publish', null);
  }
  return passed
    ? ev(r, 'slot', 'failed', `${time} ${r.label} was made but nobody approved it before its slot`, 'publish', null, 'not_approved')
    : ev(r, 'slot', 'pending', `${time} ${r.label} is made and waiting for approval`, 'publish', null);
}

/** A calendar slot nothing was booked into. `planned`: the type chose not to post that day (H2). */
export function emptySlotEvent(r: Base & { label: string; planned: boolean }, now: Date): DayEvent {
  const time = clock(r.at);
  if (r.planned) return ev(r, 'slot', 'planned', `${time} ${r.label}: nothing to post (planned)`, 'publish', null);
  return now.getTime() > Date.parse(r.at) + EMPTY_GRACE_MINUTES * 60_000
    ? ev(r, 'slot', 'failed', `${time} ${r.label}: nothing was ready for this slot`, 'publish', null, 'empty_slot')
    : ev(r, 'slot', 'pending', `${time} ${r.label}: coming up`, 'publish', null);
}

/** "8:00 AM" in New York. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
}

/** Events in time order, runs before slots at the same minute. */
export function sortEvents(events: readonly DayEvent[]): DayEvent[] {
  return events.slice().sort((a, b) => a.at.localeCompare(b.at) || (a.kind === b.kind ? 0 : a.kind === 'run' ? -1 : 1));
}
