import { TYPE_CONFIG } from '@/lib/content-type/config';
import { POOL_CAP } from '@/lib/social-hub/queue';
import { isStoryVertical, verticalOfSeries } from '@/lib/social-hub/story-types';
import { SERIES_NAME } from '@/lib/social-hub/slots/times';
import type { StorySeries } from '@/lib/social-hub/slots/types';
import type { HubIdea, HubPost, Vertical } from '@/lib/social-hub/types';
import type { ActionMenu, OfferedAction } from '@/lib/social-hub/views/actions';
import { needsPerson } from '@/lib/social-hub/views/state';

/**
 * The pool screen's row rules (pool UI contract 2026-11-15 §2–3): what state a row is in, the one word each state
 * shows, and whether a pool's unmade ideas are evergreen. Pure, no server imports, so the screen, the page and the
 * tests read the same rules.
 */

export type PoolRowState = 'idea' | 'making' | 'regenerating' | 'failed' | 'ready' | 'scheduled' | 'needs_you' | 'posted';

/** The words a row shows for its state. The only place these are written. */
export const POOL_STATE_WORDS: Readonly<Record<PoolRowState, string>> = Object.freeze({
  idea: 'Idea',
  making: 'Making',
  regenerating: 'Regenerating',
  failed: 'Failed, try again',
  ready: 'Ready',
  scheduled: 'Scheduled',
  needs_you: 'Needs you',
  posted: 'Published',
});

/**
 * An Ideas-tab row's state. A render that is queued or running is Making; one whose latest try failed is Failed.
 * Otherwise the idea's own state: an unmade idea is an Idea. (Made, booked and posted ideas carry a made mark in the pool;
 * their states are given here so nothing reads as an Idea by accident.)
 * The run's error never becomes row text: it shows only in the panel, under "The last try stopped."
 */
export function poolRowState(idea: HubIdea): PoolRowState {
  const run = idea.run?.state;
  // A made idea (content ready or booked) with a new render in flight is being regenerated, not made (D6).
  if ((run === 'queued' || run === 'running') && idea.hasContent && (idea.state === 'content_ready' || idea.state === 'on_deck')) return 'regenerating';
  if (run === 'queued' || run === 'running') return 'making';
  if (run === 'failed') return 'failed';
  switch (idea.state) {
    case 'content_ready':
      return 'ready';
    case 'on_deck':
      return 'scheduled';
    case 'published':
      return 'posted';
    default:
      return 'idea';
  }
}

// ── Regenerate (D6, 2026-12-15) ──
// A post regenerates when a person clicked Regenerate on it: the made version stays on screen, a new render of the same
// idea is queued or running. Read from the type's own run (the idea's run, or the run poll matched on the idea); no
// new table. The rules below are the only place "regenerating" is decided, for every type.

/** A run as the rules read it: the run poll's item or an idea's run. */
export type RunLike = { state: 'queued' | 'running' | 'failed' } | null | undefined;

export function runInFlight(run: RunLike): boolean {
  return run?.state === 'queued' || run?.state === 'running';
}

/** Statuses of a post that can be regenerating: made, not being made, not posting or posted, not failed. */
const REGENERATES = new Set<string>(['ready', 'scheduled', 'cancelled', 'skipped']);

/** True while this made post's own render is being made again (its own run: never a whole-type run). */
export function isRegenerating(post: Pick<HubPost, 'status'>, ownRun: RunLike): boolean {
  return REGENERATES.has(post.status) && runInFlight(ownRun);
}

/** Why Approve, Publish now and Regenerate are off while a post regenerates. */
export const REGENERATING_LOCK = 'Regenerating. This post is unavailable until the new version is ready.';

/** The actions a regenerate locks (D6). Drag, pin, reschedule and the rest stay as they are. */
const LOCKED_WHILE_REGENERATING = new Set<OfferedAction['plan']['action']>(['approveCarousel', 'approveTrialReel', 'approveContent', 'hardPublish', 'hardRegenerate']);

/** The post's menu with Approve, Publish now and Regenerate turned off, each saying why. Unchanged when not regenerating. */
export function lockWhileRegenerating(menu: ActionMenu, regenerating: boolean): ActionMenu {
  if (!regenerating) return menu;
  const lock = (a: OfferedAction): OfferedAction => (LOCKED_WHILE_REGENERATING.has(a.plan.action) ? { ...a, disabled: REGENERATING_LOCK } : a);
  return { ...menu, primary: menu.primary ? lock(menu.primary) : null, secondary: menu.secondary.map(lock), more: menu.more.map(lock) };
}

/**
 * The usual time from past runs: the median of recorded durations in seconds (non-positive and non-finite ones left
 * out). Null with fewer than two, so one odd run never sets the expectation.
 */
export function usualSeconds(durations: readonly number[]): number | null {
  const s = durations.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  return s.length >= 2 ? Math.round(s[Math.floor(s.length / 2)]!) : null;
}

/** "usually about 4 min" (under an hour), "usually about 2 h" (an hour or more); null when there is no usual time. */
export function usualText(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `usually about ${min} min`;
  const h = Math.round((seconds / 3600) * 2) / 2;
  return `usually about ${h} h`;
}

/** Time so far as m:ss (h:mm:ss past an hour). */
export function elapsedText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The regenerate bar's line: "Regenerating · this post is unavailable until the new version is ready", then the time so far and the usual time. */
export function regeneratingLine(elapsed: number | null, usual: number | null | undefined): { head: string; time: string | null } {
  const parts = [elapsed != null ? `${elapsedText(elapsed)} so far` : null, usualText(usual)].filter((p): p is string => Boolean(p));
  return { head: 'Regenerating · this post is unavailable until the new version is ready', time: parts.length ? parts.join(' · ') : null };
}

/**
 * A made post's state (the pool's made mark and the board). Still being made → Making; regenerating (its own render in
 * flight, `ownRun`) → Regenerating; posted → Published; publish failed → Failed; waiting on a person's approval → Needs
 * you; booked or posting → Scheduled; anything else made → Ready.
 * With `now`, approval follows the hub's own rule (views/state.ts needsPerson, so counts agree with the Content
 * House); without it, a booked or made post with a required approval not yet given reads as Needs you.
 */
export function madeRowState(post: HubPost, now?: Date, ownRun?: RunLike): PoolRowState {
  if (isRegenerating(post, ownRun)) return 'regenerating';
  switch (post.status) {
    case 'generating':
      return 'making';
    case 'published':
      return 'posted';
    case 'failed':
      return 'failed';
  }
  const waiting = now
    ? needsPerson(post, now)
    : (post.status === 'scheduled' || post.status === 'ready') && post.approval.required && !post.approval.approvedAt;
  if (waiting) return 'needs_you';
  if (post.status === 'scheduled' || post.status === 'publishing') return 'scheduled';
  return 'ready';
}

/** A Stories series id from its id or its name ("Guess the Number" → guess_the_number); null for anything else. */
export function storySeriesOf(group: string | null | undefined): StorySeries | null {
  if (!group) return null;
  for (const id of Object.keys(SERIES_NAME) as StorySeries[]) {
    if (group === id || group === SERIES_NAME[id].one) return id;
  }
  return null;
}

export type PoolFreshness = 'evergreen' | 'time_sensitive';

/**
 * A content type's freshness tag (slotting 2026-11-29): evergreen (made ahead; ideas and made posts keep) or
 * time-sensitive (made the day it posts; a made post is stale after its day, unmade ideas archive 30 days after they
 * entered). Read from TYPE_CONFIG[type].freshness, the one place it is written; the slot ring, the pool and the
 * Calendar all read it here. Legacy Stories callers may pass a series (id or name): it names the type it belongs to
 * (SS-1). Field Notes is evergreen but keeps its own tip expiry (expireOldTips).
 */
export function poolFreshness(type: Vertical, series?: StorySeries | string | null): PoolFreshness {
  const id = isStoryVertical(type) ? storySeriesOf(series) : null;
  const key = id ? verticalOfSeries(id) : type;
  return (TYPE_CONFIG[key as Vertical] ?? TYPE_CONFIG[type]).freshness;
}

/**
 * The types whose Seed switches off at the pool cap: their worker trims the pool to POOL_CAP open ideas and a seed would
 * be cut (Explainers: lib/explainers/ideas/evaluate.ts; Morning Download: lib/stories/pool.ts). Every other type's list
 * is a view capped at 30 over a longer pool. Trivia and Real or AI? are trimmed too, but to their own aims (50 and 40
 * unused) and seeded rows are exempt from those caps, so their Seed is never off.
 */
export const SEED_CAPPED: ReadonlySet<Vertical> = new Set<Vertical>(['explainers', 'stories']);

/**
 * True when the pool screen's Seed is off because the pool is full. Explainers: the whole pool (`poolOpen`, uncapped),
 * less what was just archived on screen (`hidden`). Morning Download: per series (`openIn`); with no series picked it is
 * off only when every series is full.
 */
export function seedPoolFull(i: {
  vertical: Vertical;
  poolOpen: number;
  hidden: number;
  group: string | null;
  groups: readonly string[];
  openIn: (group: string) => number;
  cap?: number;
}): boolean {
  const cap = i.cap ?? POOL_CAP;
  if (!SEED_CAPPED.has(i.vertical)) return false;
  if (isStoryVertical(i.vertical)) {
    const full = (name: string) => i.openIn(name) >= cap;
    return i.group ? full(i.group) : i.groups.length > 0 && i.groups.every(full);
  }
  return i.poolOpen - i.hidden >= cap;
}
