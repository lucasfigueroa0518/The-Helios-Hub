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

/**
 * Which skips are fine. A skip that means "nothing was needed" worked; a skip that left nothing to post is a miss
 * unless it is a planned no-post (AI Events with no event above the bar, H2).
 */
export function runEvent(r: RunRow): DayEvent | null {
  const why = r.error ?? r.stopReason;
  const stop = r.stopReason ?? '';
  if (RUNNING.includes(r.status)) return ev(r, 'run', 'pending', `${r.label} is running`, 'run', null);
  if (r.status === 'failed') {
    if (/^abandoned/.test(stop) || /abandoned/.test(r.error ?? '')) return ev(r, 'run', 'failed', `${r.label} was cut off when the worker restarted`, 'run', why, 'abandoned');
    return ev(r, 'run', 'failed', `${r.label} failed: ${whyText('run', why)}`, 'run', why);
  }
  if (stop === 'cost-cap') return ev(r, 'run', 'failed', `${r.label} stopped at its spend cap`, 'run', why, 'cap_hit');
  if (r.status === 'ok') return ev(r, 'run', 'ok', `${r.label} worked`, 'run', null);
  if (r.status === 'partial') {
    const note = stop || r.error;
    return ev(r, 'run', 'ok', `${r.label} worked${note ? ` (note: ${shortRunError(note)})` : ''}`, 'run', null);
  }
  if (r.status === 'skipped') {
    if (/^(post-exists|pending|draft-cap|quota-filled|quota_filled|refill-only)/.test(stop)) return ev(r, 'run', 'ok', `${r.label} had nothing new to make`, 'run', null);
    if (r.vertical === 'ai_events') return ev(r, 'run', 'planned', `${r.label}: no event cleared the bar, so no post (planned)`, 'run', why, 'no_picks');
    // A person has to act first (Lucas's BLOCKED_REASONS). Still a miss on this page (three colors, plan.md H4); the run's own words say what to do.
    const todo = stop.replace(/^[a-z-]+:\s*/, '');
    if (/^photos-short/.test(stop)) return ev(r, 'run', 'failed', `${r.label} skipped: not enough photos are ready${todo ? ` (${todo})` : ''}`, 'run', why, 'photos_short');
    if (/^scoring-not-approved/.test(stop)) return ev(r, 'run', 'failed', `${r.label} skipped: the scoring questions are not approved yet`, 'run', why, 'scoring_not_approved');
    return ev(r, 'run', 'failed', `${r.label} skipped: ${whyText('run', why)}`, 'run', why);
  }
  return null;
}

/** An AI Drama night (its 12:00 AM fill). */
export function dramaNightEvent(r: Base & { status: string; skipReason: string | null; error: string | null }): DayEvent | null {
  return runEvent({ ...r, label: 'Night fill', stopReason: r.skipReason });
}

/** A render job (Explainers, AI Drama). */
export function renderEvent(r: Base & { label: string; status: string; capped: boolean; error: string | null }): DayEvent | null {
  if (r.capped) return ev(r, 'run', 'failed', `${r.label} stopped at its spend cap`, 'render', r.error, 'cap_hit');
  if (r.status === 'failed') return ev(r, 'run', 'failed', `${r.label} failed: ${whyText('render', r.error)}`, 'render', r.error);
  if (r.status === 'ok') return ev(r, 'run', 'ok', `${r.label} worked`, 'render', null);
  if (RUNNING.includes(r.status) || r.status === 'queued') return ev(r, 'run', 'pending', `${r.label} is running`, 'render', null);
  return null;
}

/** A Stories set's build (auto only: a person's Generate is not the night's run). */
export function storyBuildEvent(r: Base & { label: string; status: string; error: string | null }): DayEvent | null {
  // A set made earlier already holds the slot (lib/stories/build markSkipped "the ring gave this slot to made set …"):
  // nothing was needed, like a run's post-exists. Every other skip (a cap, a retired series) left the slot empty.
  if (r.status === 'skipped' && /^the ring gave this slot to made set/.test(r.error ?? '')) return ev(r, 'run', 'ok', `${r.label} had nothing new to make: a set made earlier already holds this slot`, 'build', null);
  if (r.status === 'skipped') return ev(r, 'run', 'failed', `${r.label} was skipped: ${whyText('build', r.error)}`, 'build', r.error);
  if (r.status === 'failed') return ev(r, 'run', 'failed', `${r.label} build failed: ${whyText('build', r.error)}`, 'build', r.error);
  if (r.status === 'requested' || r.status === 'building') return ev(r, 'run', 'pending', `${r.label} is being built`, 'build', null);
  return ev(r, 'run', 'ok', `${r.label} was built`, 'build', null);
}

// ---------- slots ----------

const PERSON_REASONS = /^(paused|paused-hold|paused-passed)$|^Taken off the calendar by a person/;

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
    case 'cancelled':
      if (/^Nobody approved/.test(e)) return ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: nobody approved it before its slot`, 'publish', r.error, 'not_approved');
      if (e === 'slot-passed') {
        return r.approvedBySlot === false
          ? ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out: nobody approved it before its slot`, 'publish', r.error, 'not_approved')
          : ev(r, 'slot', 'ok', `${time} ${r.label} was approved and held its slot (Approval mode, not posted to Instagram)`, 'publish', null);
      }
      // A gone post leaves its slot empty: a miss with the reason, not a planned no-post (the end state: every slot filled or honestly empty).
      if (/^Deleted from the Social Hub/.test(e)) return ev(r, 'slot', 'failed', `${time} ${r.label} ${GONE_TEXT.deleted}, so the slot had nothing to post`, 'publish', r.error, 'deleted_in_hub');
      if (/was rejected, so it was not posted/.test(e)) return ev(r, 'slot', 'failed', `${time} ${r.label} ${GONE_TEXT.rejected}, so the slot had nothing to post`, 'publish', r.error, 'rejected_in_hub');
      if (PERSON_REASONS.test(e)) return ev(r, 'slot', 'planned', `${time} ${r.label} was taken off by a person or a pause`, 'publish', r.error);
      return null;
    case 'scheduled':
    case 'publishing':
      return late
        ? ev(r, 'slot', 'failed', `${time} ${r.label} didn't go out`, 'publish', r.error, 'not_posted')
        : ev(r, 'slot', 'pending', `${time} ${r.label} is booked`, 'publish', null);
    default:
      return null;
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
    case 'skipped':
    case 'failed':
      // The build already says why (its run line); the slot line only says the slot went empty.
      return ev(r, 'slot', 'failed', `${time} slot had nothing to post: the ${r.label} was ${r.status === 'skipped' ? 'skipped' : 'not built'}`, 'publish', r.error, 'empty_slot');
    default:
      return null;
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
