/**
 * Run now (the Content page): complete today's runs. Each type's day is
 * filled by its quota candidates (lib/social-hub/views/day-rank.ts): what
 * already holds a slot, then the top of today's ranking with Promote / Demote
 * applied. Run now makes the candidates that have no content yet, the way the
 * type's own buttons would (the person's click approves that spend, rule 1):
 *
 *   Text on Screen   each missing idea on today's slate is built (copy → frame → video);
 *                    with no slate today, a reels night is queued instead
 *   Carousels        a carousel run for the top of the ranked queue, in order (made
 *                    carousels are kept); with no ranked story it picks from fresh news.
 *                    Carousels are opt-in: a day with no carousel slot has quota 0, so this does nothing
 *   Explainers       a render for each missing topic
 *   Stories          today's set for each series due today that has none
 *   Last Few Days    today's post, on its days
 *   AI Events        the coming week's carousel, on its day (Sunday); no model but Jev
 *   Field Notes      a photo carousel from the next tip, on a day the calendar gives it a slot
 *   AI Drama Reels   a production job for each missing pitch (under its daily render and spend caps)
 *
 * `planFrom` decides from plain inputs (tested offline); the live layer
 * (lib/content-type/run-today-live.ts) reads them and re-plans on the server
 * when the person clicks, so a stale page can't run more than today needs.
 */
import { aiEventsDueOn, type AiEventsSettings } from '@/lib/ai-events/settings';
import { FIELD_NOTES_AUTO_DAYS } from '@/lib/field-notes/config';
import type { FieldNotesSettings } from '@/lib/field-notes/types';
import { lfdDueOn, type LfdSettings } from '@/lib/lfd/settings';
import { isStoryVertical, STORY_VERTICALS, verticalOfSeries } from '@/lib/social-hub/story-types';
import type { Vertical } from '@/lib/social-hub/types';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { quotaCandidates, type QuotaCandidate } from '@/lib/social-hub/views/day-rank';
import { ideaRef } from '@/lib/social-hub/views/moves';

/** One type's day: its quota and the candidates that still need content. */
export type TypeDay = { quota: number; held: number; missing: Array<{ ideaId: string; ref: string; title: string }> };

export type RunInputs = {
  today: string;
  reels: TypeDay & { slateToday: boolean };
  carousels: TypeDay;
  explainers: TypeDay;
  /** Series due today and whether each already has today's set; each makes its own type's step (SS-1). */
  series: Array<{ id: string; label: string; held: boolean }>;
  /** Last Few Days: due today (its days; any day from its own button) and whether today's post exists. Missing: no step. */
  lastFewDays?: { due: boolean; made: boolean };
  /** AI Events: due today (its day; any day from its own button) and whether the coming week's post exists. Missing: no step. */
  /** AI Events: `posts` is the day's city posts (its calendar slots, or both cities; default 1), `held` those already made. */
  aiEvents?: { due: boolean; made: boolean; posts?: number; held?: number };
  /** Field Notes: due today (a calendar slot; any day from its own button) and whether a post is already waiting. Missing: no step. */
  fieldNotes?: { due: boolean; made: boolean };
  /** AI Drama Reels' day, the Explainers shape (targets are pitch ids). Missing: no step. */
  reelAiDrama?: TypeDay;
  inFlight: { reelsRun: boolean; reelsBuilding: string[]; carouselRun: boolean; explainerTopics: string[]; lfdRun?: boolean; aiEventsRun?: boolean; fieldNotesRun?: boolean; dramaPitches?: string[] };
  /** Idea refs that already have content (made, being made or booked), per type: Make it never makes one again (P6). */
  made?: Partial<Record<Vertical, string[]>>;
  cost: { reelsNight: number; reelBuild: number; carouselCap: number; explainerCap: number; storySet: number; lfdCap?: number; aiEventsCap?: number; fieldNotesCap?: number; dramaCap?: number };
};

export type PlanStep = {
  vertical: Vertical;
  label: string;
  quota: number;
  held: number;
  needed: number;
  action: 'none' | 'reels_build' | 'reels_run' | 'carousel_run' | 'explainer_renders' | 'story_sets' | 'lfd_run' | 'ai_events_run' | 'field_notes_run' | 'drama_jobs';
  /** Idea refs (reel post ideas, explainer topics, AI Drama pitches) or Stories series ids to act on. */
  targets: string[];
  note: string;
  /** Rough ceiling for the spend this step starts. */
  estimateUsd: number;
};

export type RunPlan = {
  today: string;
  steps: PlanStep[];
  estimateUsd: number;
  anything: boolean;
  /** What is already being made and the per-card costs, so Make it can make one card the day's plan does not name (slot ring S3). */
  inFlight?: RunInputs['inFlight'];
  cost?: RunInputs['cost'];
  made?: RunInputs['made'];
  /** Stories series that today's plan lists (due, with an open slot), and whether each holds its set. */
  series?: RunInputs['series'];
};

/**
 * The Stories series due today, the way the 4 AM worker decides: enabled,
 * and on its own days, or (template mode, `dueOn` given) with its slot today.
 */
export function seriesDueToday(
  series: ReadonlyArray<{ id: string; label: string; enabled: boolean; days: readonly number[] }>,
  today: string,
  held: ReadonlySet<string>,
  dueOn: ((series: string, nyDate: string) => boolean) | null,
): RunInputs['series'] {
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  return series
    .filter((s) => s.enabled && (dueOn ? dueOn(s.id, today) : s.days.includes(weekday)))
    .map((s) => ({ id: s.id, label: s.label, held: held.has(s.id) }));
}

/**
 * Last Few Days for Run now: due on its days while its auto_run is on, or
 * (template mode, `lfdDay` not null) when today has its calendar slot and
 * auto_run is on. `anyDay`: its own button, any day.
 */
export function lfdDueToday(s: Pick<LfdSettings, 'autoRun' | 'days'>, today: string, anyDay: boolean, lfdDay: boolean | null): boolean {
  return lfdDay !== null ? anyDay || (s.autoRun && lfdDay) : lfdDueOn(s, today, anyDay);
}

/**
 * AI Events for Run now, the same rule: due on its day (Sunday) while its
 * auto_run is on, or (template mode, `calendarDay` not null) when today has
 * its calendar slot and auto_run is on. `anyDay`: its own Generate, any day.
 */
export function aiEventsDueToday(s: Pick<AiEventsSettings, 'autoRun' | 'days'>, today: string, anyDay: boolean, calendarDay: boolean | null): boolean {
  return calendarDay !== null ? anyDay || (s.autoRun && calendarDay) : aiEventsDueOn(s, today, anyDay);
}

/**
 * Field Notes for Run now, the same rule: due when today has its calendar slot and auto_run is on
 * (auto_run ships off). With no calendar read (`calendarDay` null) its default days stand in.
 * `anyDay`: its own Generate, any day.
 */
export function fieldNotesDueToday(s: Pick<FieldNotesSettings, 'autoRun'>, today: string, anyDay: boolean, calendarDay: boolean | null): boolean {
  if (anyDay) return true;
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  return s.autoRun && (calendarDay !== null ? calendarDay : FIELD_NOTES_AUTO_DAYS.includes(weekday));
}

const label = (v: Vertical) => verticalInfo(v).label;
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
const titles = (list: Array<{ title: string }>) => list.map((m) => `“${m.title.length > 48 ? `${m.title.slice(0, 47)}…` : m.title}”`).join(', ');

export function planFrom(i: RunInputs): RunPlan {
  const steps: PlanStep[] = [];
  const filled = (v: Vertical, d: TypeDay) => ({ vertical: v, label: label(v), quota: d.quota, held: d.held, needed: d.missing.length });

  {
    const d = i.reels;
    const base = filled('reels', d);
    const missing = d.missing.filter((m) => !i.inFlight.reelsBuilding.includes(m.ref));
    if (d.quota === 0) steps.push({ ...base, action: 'none', targets: [], note: 'Quota is 0.', estimateUsd: 0 });
    else if (i.inFlight.reelsRun) steps.push({ ...base, action: 'none', targets: [], note: 'A reels night is already queued or running.', estimateUsd: 0 });
    else if (!d.slateToday) steps.push({ ...base, needed: d.quota - d.held, action: 'reels_run', targets: [], note: `No slate today yet: runs tonight’s pipeline, which makes up to ${n(d.quota, 'video')}.`, estimateUsd: i.cost.reelsNight });
    else if (!d.missing.length) steps.push({ ...base, action: 'none', targets: [], note: 'Today’s quota is made.', estimateUsd: 0 });
    else if (!missing.length) steps.push({ ...base, action: 'none', targets: [], note: 'Its missing reels are already being made.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'reels_build', targets: missing.map((m) => m.ref), note: `Makes ${titles(missing)}.`, estimateUsd: missing.length * i.cost.reelBuild });
  }

  {
    const d = i.carousels;
    const base = filled('carousels', d);
    const needed = d.quota - d.held;
    if (d.quota === 0) steps.push({ ...base, action: 'none', targets: [], note: 'Quota is 0.', estimateUsd: 0 });
    else if (needed <= 0) steps.push({ ...base, action: 'none', targets: [], note: 'Today’s quota is made.', estimateUsd: 0 });
    else if (i.inFlight.carouselRun) steps.push({ ...base, needed, action: 'none', targets: [], note: 'A carousel run is already queued or running.', estimateUsd: 0 });
    else {
      // The top of today's ranked queue, in order (Promote / Demote applied), as many as the day still needs.
      const queue = d.missing.slice(0, needed);
      if (queue.length) steps.push({ ...base, needed, action: 'carousel_run', targets: queue.map((m) => m.ref), note: `Makes ${titles(queue)}.`, estimateUsd: i.cost.carouselCap });
      // Nothing ranked to name (the pool is empty): the run picks from fresh news, as the 3:00 AM run does.
      else steps.push({ ...base, needed, action: 'carousel_run', targets: [], note: `No ranked story to make, so it runs the carousel pipeline for ${n(needed, 'post')} and picks from fresh news.`, estimateUsd: i.cost.carouselCap });
    }
  }

  {
    const d = i.explainers;
    const base = filled('explainers', d);
    const missing = d.missing.filter((m) => !i.inFlight.explainerTopics.includes(m.ref));
    if (d.quota === 0) steps.push({ ...base, action: 'none', targets: [], note: 'Quota is 0.', estimateUsd: 0 });
    else if (!d.missing.length) steps.push({ ...base, action: 'none', targets: [], note: d.held >= d.quota ? 'Today’s quota is made.' : 'The idea pool is empty.', estimateUsd: 0 });
    else if (!missing.length) steps.push({ ...base, action: 'none', targets: [], note: 'Its missing renders are already being made.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'explainer_renders', targets: missing.map((m) => m.ref), note: `Renders ${titles(missing)}.`, estimateUsd: missing.length * i.cost.explainerCap });
  }

  // One step per Stories-format type (SS-1), each over its own series.
  for (const vertical of STORY_VERTICALS) {
    const due = i.series.filter((s) => verticalOfSeries(s.id) === vertical);
    const missing = due.filter((s) => !s.held);
    const base = { vertical, label: label(vertical), quota: due.length, held: due.length - missing.length, needed: missing.length };
    if (!due.length) steps.push({ ...base, action: 'none', targets: [], note: 'No set is due today.', estimateUsd: 0 });
    else if (!missing.length) steps.push({ ...base, action: 'none', targets: [], note: 'Today’s set is made.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'story_sets', targets: missing.map((s) => s.id), note: `Makes ${missing.map((s) => s.label).join(', ')}.`, estimateUsd: missing.length * i.cost.storySet });
  }

  if (i.lastFewDays) {
    const d = i.lastFewDays;
    const base = { vertical: 'last_few_days' as const, label: label('last_few_days'), quota: d.due ? 1 : 0, held: d.made ? 1 : 0, needed: d.due && !d.made ? 1 : 0 };
    if (!d.due) steps.push({ ...base, action: 'none', targets: [], note: 'Last Few Days posts on its days; today isn’t one. Its page’s button makes one anyway.', estimateUsd: 0 });
    else if (d.made) steps.push({ ...base, action: 'none', targets: [], note: 'Today’s post is made.', estimateUsd: 0 });
    else if (i.inFlight.lfdRun) steps.push({ ...base, action: 'none', targets: [], note: 'A Last Few Days run is already queued or running.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'lfd_run', targets: [], note: 'Makes today’s Last Few Days post: 5–6 stories, written, fact-checked and photographed. It waits for your approval.', estimateUsd: i.cost.lfdCap ?? 1 });
  }

  if (i.aiEvents) {
    const d = i.aiEvents;
    const posts = Math.max(1, d.posts ?? 1);
    const held = Math.min(posts, d.held ?? (d.made ? posts : 0));
    const base = { vertical: 'ai_events' as const, label: label('ai_events'), quota: d.due ? posts : 0, held, needed: d.due && !d.made ? posts - held : 0 };
    if (!d.due) steps.push({ ...base, action: 'none', targets: [], note: 'AI Events posts on Sundays; today isn’t one. Generate on its page makes one anyway.', estimateUsd: 0 });
    else if (d.made) steps.push({ ...base, action: 'none', targets: [], note: posts > 1 ? 'The coming week’s posts are made. Rebuild post on its page re-renders them.' : 'The coming week’s post is made. Rebuild post on its page re-renders it.', estimateUsd: 0 });
    else if (i.inFlight.aiEventsRun) steps.push({ ...base, action: 'none', targets: [], note: 'An AI Events run is already queued or running.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'ai_events_run', targets: [], note: posts > 1 ? `Ranks the coming week’s events in Miami, Boston, NYC and SF and renders ${posts - held === 1 ? 'the missing city’s carousel' : 'a carousel each for Miami and Boston'}. They wait for your approval.` : 'Ranks the coming week’s events in Miami, Boston, NYC and SF and renders the carousel. It waits for your approval.', estimateUsd: i.cost.aiEventsCap ?? 0.5 });
  }

  if (i.fieldNotes) {
    const d = i.fieldNotes;
    const base = { vertical: 'field_notes' as const, label: label('field_notes'), quota: d.due ? 1 : 0, held: d.made ? 1 : 0, needed: d.due && !d.made ? 1 : 0 };
    if (!d.due) steps.push({ ...base, action: 'none', targets: [], note: 'Field Notes posts on the days the calendar gives it; today isn’t one. Generate on its page makes one anyway.', estimateUsd: 0 });
    else if (d.made) steps.push({ ...base, action: 'none', targets: [], note: 'A Field Notes post is already waiting for review.', estimateUsd: 0 });
    else if (i.inFlight.fieldNotesRun) steps.push({ ...base, action: 'none', targets: [], note: 'A Field Notes run is already queued or running.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'field_notes_run', targets: [], note: 'Picks the next tip, pairs it with photos from the pool and renders the carousel. It waits for your approval.', estimateUsd: i.cost.fieldNotesCap ?? 0.5 });
  }

  if (i.reelAiDrama) {
    // The Explainers block, one production job per missing pitch.
    const d = i.reelAiDrama;
    const base = filled('reel_ai_drama', d);
    const inFlight = i.inFlight.dramaPitches ?? [];
    const missing = d.missing.filter((m) => !inFlight.includes(m.ref));
    if (d.quota === 0) steps.push({ ...base, action: 'none', targets: [], note: 'Quota is 0.', estimateUsd: 0 });
    else if (!d.missing.length) steps.push({ ...base, action: 'none', targets: [], note: d.held >= d.quota ? 'Today’s quota is made.' : 'The idea pool is empty.', estimateUsd: 0 });
    else if (!missing.length) steps.push({ ...base, action: 'none', targets: [], note: 'Its missing reels are already being made.', estimateUsd: 0 });
    else steps.push({ ...base, action: 'drama_jobs', targets: missing.map((m) => m.ref), note: `Makes ${titles(missing)}.`, estimateUsd: missing.length * (i.cost.dramaCap ?? 8) });
  }

  const estimateUsd = Number(steps.reduce((s, x) => s + x.estimateUsd, 0).toFixed(2));
  return { today: i.today, steps, estimateUsd, anything: steps.some((s) => s.action !== 'none'), inFlight: i.inFlight, cost: i.cost, made: i.made, series: i.series };
}

/**
 * One card's share of a type's step (Make it, 2026-10-13): only that target,
 * with its share of the estimate. A carousel run's cap is per run, so it
 * stays whole. A step with no targets to split (a reels night with no slate,
 * a carousel run picking from fresh news) runs as a whole. A target the plan
 * no longer needs (made meanwhile) is `none`.
 */
export function narrowStep(step: PlanStep, target: string | undefined): PlanStep {
  if (!target || step.action === 'none' || step.targets.length === 0) return step;
  if (!step.targets.includes(target)) return { ...step, action: 'none', targets: [], needed: 0, note: 'Already made or being made.', estimateUsd: 0 };
  const share = step.action === 'carousel_run' ? step.estimateUsd : step.estimateUsd / step.targets.length;
  return { ...step, targets: [target], needed: 1, note: 'Makes this card only.', estimateUsd: Number(share.toFixed(2)) };
}

/**
 * Make it (slot ring S3, Tommy 2026-11-28: "Make it should just make it"): one card, made now, whether or not the
 * day's plan still names it (its quota full, its slot passed, or a Stories series with no open slot today). It still
 * refuses only what would spend twice: a card already being made, or a card that already has its content (that one
 * competes for the next slot on its own). The person's click approves the one card's spend (rule 1). Where it goes:
 * the type's booking rule (an evergreen card on its normal day, a time-sensitive one today or it waits in the pool).
 */
export function makeItStep(plan: RunPlan, vertical: Vertical, target: string): PlanStep {
  const own = plan.steps.find((s) => s.vertical === vertical);
  if (own && own.targets.includes(target)) return narrowStep(own, target);
  const base = { vertical, label: label(vertical), quota: own?.quota ?? 0, held: own?.held ?? 0, needed: 1 };
  const none = (note: string): PlanStep => ({ ...base, needed: 0, action: 'none', targets: [], note, estimateUsd: 0 });
  // A step that cannot be split (a reels night with no slate yet, a carousel run picking fresh news) runs whole, as before.
  if (own && own.action !== 'none' && own.targets.length === 0) return own;
  if (plan.made?.[vertical]?.includes(target)) return none('Already made or being made.');
  const f = plan.inFlight;
  const c = plan.cost;
  const one = (action: PlanStep['action'], usd: number | undefined): PlanStep => ({ ...base, action, targets: [target], note: 'Makes this card only.', estimateUsd: Number((usd ?? 0).toFixed(2)) });
  switch (vertical) {
    case 'reels':
      if (f?.reelsBuilding.includes(target)) return none('This reel is already being made.');
      return one('reels_build', c?.reelBuild);
    case 'explainers':
      if (f?.explainerTopics.includes(target)) return none('This explainer is already being rendered.');
      return one('explainer_renders', c?.explainerCap);
    case 'reel_ai_drama':
      if (f?.dramaPitches?.includes(target)) return none('This reel is already being made.');
      return one('drama_jobs', c?.dramaCap);
    case 'carousels':
      if (f?.carouselRun) return none('A carousel run is already queued or running.');
      return one('carousel_run', c?.carouselCap);
    default:
      if (isStoryVertical(vertical)) {
        // A Stories card's target is its slot id (`t0510:morning_download`) or its series id; Make it makes that series' set.
        const series = target.split(':').pop()!;
        if (plan.series?.some((x) => x.id === series && x.held)) return none('Today’s set is made.');
        return { ...base, action: 'story_sets', targets: [series], note: 'Makes this card only.', estimateUsd: Number((c?.storySet ?? 0).toFixed(2)) };
      }
      // Last Few Days, AI Events, Field Notes: their own buttons make one on any day.
      return own ?? none('Nothing to make for this card.');
  }
}

/** The steps a Run button starts: Content's Run now every step, a type's own button its step, a card's Make it that one card (makeItStep). */
export function stepsFor(plan: RunPlan, only?: Vertical, target?: string): PlanStep[] {
  if (only && target) return [makeItStep(plan, only, target)];
  return only ? plan.steps.filter((s) => s.vertical === only) : plan.steps;
}

const RUN_TYPES: readonly Vertical[] = ['reels', 'carousels', 'explainers', 'stories', 'ai_trivia', 'real_or_ai', 'last_few_days', 'ai_events', 'field_notes', 'reel_ai_drama'];
const TARGET_MAX = 2048;

/**
 * The run-today POST body. No body is Run now; `{ only }` a type's own button;
 * `{ only, target }` one card's Make it. A target that cannot be honored is an
 * error, never a wider run: Make it must not spend more than its card.
 */
export function parseRunBody(body: unknown): { only?: Vertical; target?: string } | { error: string } {
  if (body === null || body === undefined) return {};
  if (typeof body !== 'object' || Array.isArray(body)) return { error: 'Unknown content type.' };
  const { only, target } = body as { only?: unknown; target?: unknown };
  if (only !== undefined && !RUN_TYPES.includes(only as Vertical)) return { error: 'Unknown content type.' };
  if (target !== undefined) {
    if (only === undefined || typeof target !== 'string' || target.length === 0 || target.length > TARGET_MAX) {
      return { error: 'That card can’t be made from here.' };
    }
    return { only: only as Vertical, target };
  }
  return only === undefined ? {} : { only: only as Vertical };
}

export { ideaRef };

/** One type's day from its quota candidates: held = has content (made, being made, or in its slot). */
export function typeDay(candidates: readonly QuotaCandidate[], quota: number): TypeDay {
  return {
    quota,
    held: candidates.filter((c) => c.post).length,
    missing: candidates.filter((c) => !c.post && c.idea).map((c) => ({ ideaId: c.idea!.id, ref: ideaRef(c.idea!.id), title: c.idea!.title })),
  };
}

export { quotaCandidates };
