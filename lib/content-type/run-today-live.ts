/**
 * Run now's live reads and actions (server only). Each action is the call the
 * type's own button makes, so every guard it has still applies (one queued
 * run per type, one build per reel idea, one render per topic, one set per
 * series a day).
 */
import { dbQuery } from '@/lib/db';
import { loadSettings as loadCarouselSettings, requestManualRun } from '@/lib/carousels/overview';
import { readPosting, type ContentType, type PostingState } from '@/lib/content-type/posting';
import { seriesLabel } from '@/lib/content-type/story-series';
import { explainersDb } from '@/lib/explainers/connection';
import { requestRender } from '@/lib/explainers/repository';
import { loadSettings as loadExplainerSettings } from '@/lib/explainers/settings';
import { pendingRun, requestRun } from '@/lib/reels/repository';
import { makeReelForItsDay, requestFinish, slateOnDayFor } from '@/lib/reels/visual/finish';
import { liveHubQuery } from '@/lib/social-hub/db';
import { isAiEventsDay, isFieldNotesDay, isLfdDay, slotPlan, slotsWithinCap, storiesSlotsOn } from '@/lib/social-hub/slots';
import { loadDataset } from '@/lib/social-hub/load';
import { cachedCostPart, loadHubDataset } from '@/lib/social-hub/views/cached-dataset';
import { contentFor } from '@/lib/social-hub/views/day-rank';
import { ideaRef } from '@/lib/social-hub/views/moves';
import { aiEventsDueToday, fieldNotesDueToday, lfdDueToday, planFrom, quotaCandidates, seriesDueToday, stepsFor, typeDay, type PlanStep, type RunInputs, type RunPlan } from '@/lib/social-hub/run-today';
import { SERIES_OF_VERTICAL, STORY_VERTICALS, verticalOfSeries } from '@/lib/social-hub/story-types';
import type { Vertical } from '@/lib/social-hub/types';
import { DEFAULT_DAY_QUOTAS } from '@/lib/social-hub/queries/day';
import { nyDateOf } from '@/lib/social-hub/time';
import { leadDaysFor, targetDateFor } from '@/lib/social-hub/lead';
import { capacityWindows, placedCount } from '@/lib/social-hub/views/plan';
import { generate as requestStorySet, openSlotMinute } from '@/lib/stories/api';
import { liveStoriesDb } from '@/lib/stories/db';
import { requestSet } from '@/lib/stories/repository';
import { loadSettings as loadStoriesSettings } from '@/lib/stories/settings';
import type { Series } from '@/lib/stories/render/types';
import { openStorySlots } from '@/lib/stories/schedule';
import { DEFAULT_LFD_RUN_CAP_USD } from '@/lib/lfd/config';
import { queueManualLfdRun } from '@/lib/lfd/manual';
import { readLfdSettings } from '@/lib/lfd/settings';
import { AI_EVENTS_POST_METROS, DEFAULT_AI_EVENTS_RUN_CAP_USD, postCityOf } from '@/lib/ai-events/config';
import { queueManualAiEventsRun } from '@/lib/ai-events/manual';
import { readAiEventsSettings } from '@/lib/ai-events/settings';
import { comingWeek } from '@/lib/networking/pick/week';
import { queueManualFieldNotesRun } from '@/lib/field-notes/manual';
import { readFieldNotesSettings } from '@/lib/field-notes/settings';
import { FIELD_NOTES_DEFAULT_SETTINGS } from '@/lib/field-notes/types';
import { DRAMA_REFUSAL_TEXT, dramaInFlightPitchIds, dramaRunCostUsd, requestDramaJobs } from '@/lib/reel-ai-drama/hub';

/** AI Drama Reels for Run now: pitches in flight and the per-reel cap, on the explainers handle. Unreadable (schema not applied): no step. */
async function liveDrama(db: Awaited<ReturnType<typeof explainersDb>>): Promise<{ ok: boolean; inFlight: string[]; cap: number }> {
  try {
    const [inFlight, cap] = await Promise.all([dramaInFlightPitchIds(db), dramaRunCostUsd(db)]);
    return { ok: true, inFlight, cap };
  } catch {
    return { ok: false, inFlight: [], cap: 0 };
  }
}

/** Typical spend, for the confirm line: a reels night ran $1.40–2.80 this month; one reel (copy, frame, video, song) about $1. */
const REELS_NIGHT_USD = 2.5;
const REEL_BUILD_USD = 1;
const STORY_SET_USD = 0.45;

/**
 * Last Few Days for Run now: due on its days while its auto_run is on (any day from its own button;
 * in template mode its days are the calendar's LFD slots),
 * made when today already has a post that wasn't rejected, in flight when a
 * run is queued or running. Unreadable (schema not applied): no step.
 */
async function liveLfd(today: string, anyDay: boolean): Promise<{ day: RunInputs['lastFewDays']; inFlight: boolean; cap: number }> {
  try {
    const [s, plan, made, flight] = await Promise.all([
      readLfdSettings(liveHubQuery),
      slotPlan(liveHubQuery, today, 1).catch(() => null),
      dbQuery<{ n: number }>(`SELECT count(*)::int AS n FROM lfd.posts WHERE ny_date = $1::date AND status <> 'rejected'`, [today]),
      dbQuery<{ n: number }>(`SELECT count(*)::int AS n FROM lfd.runs WHERE status IN ('requested', 'running')`),
    ]);
    const due = lfdDueToday(s, today, anyDay, plan ? isLfdDay(plan, today) : null);
    return { day: { due, made: Number(made.rows[0]?.n ?? 0) > 0 }, inFlight: Number(flight.rows[0]?.n ?? 0) > 0, cap: s.runCapUsd ?? DEFAULT_LFD_RUN_CAP_USD };
  } catch {
    return { day: undefined, inFlight: false, cap: DEFAULT_LFD_RUN_CAP_USD };
  }
}

/**
 * AI Events for Run now: due on its day (Sunday) while its auto_run is on (any day from its own
 * Generate; in template mode its days are the calendar's AI Events slots), made when the coming
 * week already has a post that wasn't rejected (for Generate: one already published, since
 * Generate re-ranks and re-renders a post still in review), in flight when a run is queued or
 * running. Unreadable (schema not applied): no step.
 */
async function liveAiEvents(today: string, anyDay: boolean, now: Date): Promise<{ day: RunInputs['aiEvents']; inFlight: boolean; cap: number }> {
  try {
    const [s, plan, made, flight] = await Promise.all([
      readAiEventsSettings(liveHubQuery),
      slotPlan(liveHubQuery, today, 1).catch(() => null),
      dbQuery<{ status: string; metro: string | null }>(`SELECT status, metro FROM ai_events.posts WHERE week_key = $1 AND status <> 'rejected'`, [comingWeek(now).weekKey]),
      dbQuery<{ n: number }>(`SELECT count(*)::int AS n FROM ai_events.runs WHERE status IN ('requested', 'running')`),
    ]);
    const due = aiEventsDueToday(s, today, anyDay, plan ? isAiEventsDay(plan, today) : null);
    // One post per city (AE-29): the day's AI Events slots in template mode (Miami, then Boston), else both cities.
    const posts = plan ? Math.max(1, slotsWithinCap(plan, 'ai_events', today, AI_EVENTS_POST_METROS.length).made.length) : AI_EVENTS_POST_METROS.length;
    const cities = new Set(made.rows.filter((r) => (anyDay ? r.status === 'published' : true)).map((r) => postCityOf(r.metro)));
    const held = AI_EVENTS_POST_METROS.slice(0, posts).filter((m) => cities.has(m)).length;
    return { day: { due, made: held >= posts, posts, held }, inFlight: Number(flight.rows[0]?.n ?? 0) > 0, cap: s.runCapUsd ?? DEFAULT_AI_EVENTS_RUN_CAP_USD };
  } catch {
    return { day: undefined, inFlight: false, cap: DEFAULT_AI_EVENTS_RUN_CAP_USD };
  }
}

/**
 * Field Notes for Run now: due when today has its calendar slot and its auto_run is on (any day from
 * its own Generate), made when today already has a post that wasn't rejected (for Generate: one
 * already published, since Generate re-renders a post still in review), in flight when a run is
 * queued or running. Unreadable (schema not applied): no step.
 */
async function liveFieldNotes(today: string, anyDay: boolean): Promise<{ day: RunInputs['fieldNotes']; inFlight: boolean; cap: number }> {
  try {
    const [s, plan, made, flight] = await Promise.all([
      readFieldNotesSettings(liveHubQuery),
      slotPlan(liveHubQuery, today, 1).catch(() => null),
      dbQuery<{ status: string }>(`SELECT status FROM field_notes.posts WHERE ny_date = $1::date AND status <> 'rejected'`, [today]),
      dbQuery<{ n: number }>(`SELECT count(*)::int AS n FROM field_notes.runs WHERE status IN ('requested', 'running')`),
    ]);
    const due = fieldNotesDueToday(s, today, anyDay, plan ? isFieldNotesDay(plan, today) : null);
    const has = made.rows.some((r) => (anyDay ? r.status === 'published' : true));
    return { day: { due, made: has }, inFlight: Number(flight.rows[0]?.n ?? 0) > 0, cap: s.runCapUsd ?? FIELD_NOTES_DEFAULT_SETTINGS.runCapUsd };
  } catch {
    return { day: undefined, inFlight: false, cap: FIELD_NOTES_DEFAULT_SETTINGS.runCapUsd };
  }
}

/**
 * `lfdAnyDay`: the Last Few Days page's own button may make a post on any day (spec §8 Run button).
 * `aiEventsAnyDay`: the same for AI Events' Generate. `fieldNotesAnyDay`: and for Field Notes'.
 * `cachedHub`: read posts, slots and quotas from the hub pages' shared dataset (up to 60 s old, cleared
 * by every hub action) instead of a fresh read. Only the GET preview uses it; a run always plans fresh.
 */
export async function livePlan(now = new Date(), opts: { lfdAnyDay?: boolean; aiEventsAnyDay?: boolean; fieldNotesAnyDay?: boolean; cachedHub?: boolean } = {}): Promise<RunPlan> {
  const today = nyDateOf(now)!;
  const [lfd, aiEvents, fieldNotes] = await Promise.all([liveLfd(today, opts.lfdAnyDay === true), liveAiEvents(today, opts.aiEventsAnyDay === true, now), liveFieldNotes(today, opts.fieldNotesAnyDay === true)]);
  const [dataset, storyPostings, storySlots, reelsPending, building, slate, carouselRuns, carouselSettings, exDb] = await Promise.all([
    // The plan reads posts, slots and quotas, never the cost ledger, so it takes the cached cost
    // part the hub pages use instead of re-reading and re-allocating every ledger on each open.
    opts.cachedHub ? loadHubDataset() : loadDataset(liveHubQuery, now, cachedCostPart()),
    // Each Stories-format type's own settings (SS-1); one that can't be read makes nothing today.
    Promise.all(STORY_VERTICALS.map((v) => readPosting(v as ContentType, now).catch(() => null))),
    storiesSlotsOn(liveHubQuery, today).catch(() => null),
    pendingRun(),
    dbQuery<{ post_idea_id: string }>(`SELECT post_idea_id::text FROM reels.finish_requests WHERE status = 'active'`),
    dbQuery<{ n: number }>(`SELECT count(*)::int AS n FROM reels.score_slates WHERE ny_date = $1::date`, [today]),
    dbQuery<{ n: number }>(`SELECT count(*)::int AS n FROM social.runs WHERE status IN ('requested', 'running')`),
    loadCarouselSettings(),
    explainersDb(),
  ]);
  const [jobs, exSettings, sets, drama] = await Promise.all([
    exDb.query<{ topic_id: string }>(`SELECT topic_id::text FROM explainers.jobs WHERE status IN ('requested', 'running')`),
    loadExplainerSettings(exDb),
    liveStoriesDb.query<{ series: string }>(`SELECT series FROM stories.sets WHERE ny_date = $1::date AND status NOT IN ('rejected', 'failed', 'skipped')`, [today]),
    liveDrama(exDb),
  ]);
  const quotas = dataset.dayQuotas ?? DEFAULT_DAY_QUOTAS;
  // A type's quota is its posts per day, never more than its windows today (the candidates use the same rule).
  const day = (v: 'reels' | 'carousels' | 'explainers' | 'reel_ai_drama') => typeDay(quotaCandidates(dataset, v, now), Math.min(quotas[v] ?? DEFAULT_DAY_QUOTAS[v]!, capacityWindows(v, today, dataset.dayQuotas?.lfdDays ?? [], placedCount(dataset.posts, v, today), today, dataset.dayQuotas?.slots ?? null).length));
  // Stories: each series due today by its own settings, or (template mode) a series while it has an
  // open slot today (capped, not passed, not held), the slots the 4 AM worker would still request.
  const open = storySlots ? await openStorySlots(liveStoriesDb, storySlots, now).catch(() => null) : null;
  const dueOn = open ? (id: string) => (open.get(id as Series)?.open.length ?? 0) > 0 : null;
  const held = open ? new Set<string>() : new Set(sets.rows.map((r) => r.series));
  const series = seriesDueToday(storySeriesStates(storyPostings), today, held, dueOn);
  // Ideas that already have content (made, being made or booked): Make it never makes one again (slot ring P6).
  const madeRefs = (v: Vertical) => dataset.ideas.filter((i) => i.vertical === v && contentFor(i, dataset.posts) != null).map((i) => ideaRef(i.id));
  return planFrom({
    made: { reels: madeRefs('reels'), explainers: madeRefs('explainers'), carousels: madeRefs('carousels'), reel_ai_drama: madeRefs('reel_ai_drama') },
    today,
    reels: { ...day('reels'), slateToday: Number(slate.rows[0]?.n ?? 0) > 0 },
    carousels: day('carousels'),
    explainers: day('explainers'),
    series,
    ...(lfd.day ? { lastFewDays: lfd.day } : {}),
    ...(aiEvents.day ? { aiEvents: aiEvents.day } : {}),
    ...(fieldNotes.day ? { fieldNotes: fieldNotes.day } : {}),
    ...(drama.ok ? { reelAiDrama: day('reel_ai_drama') } : {}),
    inFlight: {
      reelsRun: Boolean(reelsPending),
      reelsBuilding: building.rows.map((r) => r.post_idea_id),
      carouselRun: Number(carouselRuns.rows[0]?.n ?? 0) > 0,
      explainerTopics: jobs.rows.map((r) => r.topic_id),
      lfdRun: lfd.inFlight,
      aiEventsRun: aiEvents.inFlight,
      fieldNotesRun: fieldNotes.inFlight,
      dramaPitches: drama.inFlight,
    },
    cost: { reelsNight: REELS_NIGHT_USD, reelBuild: REEL_BUILD_USD, carouselCap: carouselSettings.runCapUsd, explainerCap: exSettings.per_reel_cap_usd, storySet: STORY_SET_USD, lfdCap: lfd.cap, aiEventsCap: aiEvents.cap, fieldNotesCap: fieldNotes.cap, dramaCap: drama.cap },
  });
}

/**
 * The series Run now considers, one per Stories-format type (SS-1): a type's posting state names its series'
 * days (and, where it still lists its series, their switches). Unread types are left out.
 */
export function storySeriesStates(postings: ReadonlyArray<PostingState | null>): Array<{ id: string; label: string; enabled: boolean; days: readonly number[] }> {
  const out = new Map<string, { id: string; label: string; enabled: boolean; days: readonly number[] }>();
  const listedAll = postings.flatMap((p) => p?.series ?? []);
  STORY_VERTICALS.forEach((vertical, i) => {
    const id = SERIES_OF_VERTICAL[vertical];
    const listed = listedAll.find((s) => s.id === id && verticalOfSeries(s.id) === vertical);
    if (listed) out.set(id, { id, label: seriesLabel(id), enabled: listed.enabled, days: listed.days });
    else if (postings[i]) out.set(id, { id, label: seriesLabel(id), enabled: true, days: postings[i]!.days ?? [] });
  });
  return [...out.values()];
}

export type StepResult = { vertical: PlanStep['vertical']; label: string; ok: boolean; note: string };

/**
 * Run now's Stories Generate: a set per series, the type's own Generate
 * (lib/stories/api.ts generate, one per series and slot). In template mode
 * the set is for the series' first open Stories slot today (openStorySlots,
 * the slots the 4 AM worker would still request), so a second open slot
 * isn't "Already requested"; a series with no open slot makes nothing.
 * Legacy: one set per series a day, as before. `makeIt` (a card's Make it, slot
 * ring S3, S15): an evergreen series' set is made for its normal day (today +
 * lead). Returns the series that got a new set.
 */
export async function requestStorySets(series: readonly string[], by: string, now: Date, makeIt = false): Promise<string[]> {
  const made: string[] = [];
  for (const s of series) {
    const vertical = verticalOfSeries(s);
    if (makeIt && leadDaysFor(vertical) > 0) {
      // Make it on an evergreen series (slot ring S15): the set is made for its normal day (today + lead) with no slot
      // minute; the worker seats it in that day's earliest free slot (lib/stories/schedule.ts openStorySlots counts it).
      const settings = await loadStoriesSettings(liveStoriesDb);
      const cfg = settings.series[s as Series];
      if (!cfg?.enabled) continue;
      const { created } = await requestSet(liveStoriesDb, { series: s as Series, nyDate: targetDateFor(nyDateOf(now)!, vertical), trigger: 'click', style: cfg.style, requestedBy: by, slotMinute: null });
      if (created) made.push(s);
      continue;
    }
    // The same slot choice as the type page's Generate (lib/stories/api.ts openSlotMinute, R15). A passed slot still
    // counts for a click (Make it, slot ring S3). With every slot of today taken there is nothing to make: a
    // time-sensitive set made for no slot would only expire (S5).
    const slotMinute = await openSlotMinute(liveStoriesDb, s as Series, now);
    if (slotMinute === 'none') continue;
    const { created } = await requestStorySet(liveStoriesDb, s, by, now, slotMinute);
    if (created) made.push(s);
  }
  return made;
}

/**
 * Re-plan on the server, then start what today still needs. `only`: a type's
 * own Run button runs just that type's step, so every Run button makes the
 * same thing from the same ranked queue. `only` + `target`: a card's Make it
 * runs just that card.
 */
export async function runToday(by: string, now = new Date(), only?: Vertical, target?: string): Promise<{ plan: RunPlan; results: StepResult[] }> {
  const plan = await livePlan(now, { lfdAnyDay: only === 'last_few_days', aiEventsAnyDay: only === 'ai_events', fieldNotesAnyDay: only === 'field_notes' });
  const today = nyDateOf(now)!;
  const results: StepResult[] = [];
  // A card's Make it (slot ring S3, S15): one card, made now; an evergreen one for its normal day.
  const makeIt = Boolean(only && target);
  for (const step of stepsFor(plan, only, target)) {
    if (step.action === 'none') continue;
    const done = (ok: boolean, note: string) => results.push({ vertical: step.vertical, label: step.label, ok, note });
    try {
      if (step.action === 'reels_build') {
        const notes: string[] = [];
        let started = 0;
        for (const ideaId of step.targets) {
          if (makeIt) {
            // Make it on an evergreen card (slot ring S15): made for its normal day (today + 2) and booked there or the next free day.
            const out = await makeReelForItsDay(ideaId, now);
            if (out.status === 'failed') notes.push(out.note);
            else started += 1;
            continue;
          }
          // Run now makes the day it was clicked (Bald-Eagle D4): today's slate only, never one made ahead.
          const slateId = await slateOnDayFor(ideaId, today);
          if (!slateId) {
            notes.push('one idea is not on today’s slate');
            continue;
          }
          const out = await requestFinish(ideaId, slateId);
          if (out.status === 'failed') notes.push(out.note);
          else started += 1;
        }
        done(started > 0, `${started} reel${started === 1 ? '' : 's'} being made (copy → frame → video).${notes.length ? ` ${notes.join('; ')}` : ''}`);
      } else if (step.action === 'reels_run') {
        const run = await requestRun('manual');
        done(Boolean(run), run ? 'Run queued. The reels worker starts it within a minute.' : 'A run was already queued.');
      } else if (step.action === 'carousel_run') {
        const out = await requestManualRun(step.targets);
        done(out.queued, out.queued ? 'Run queued. The social worker starts it within a minute.' : out.note);
      } else if (step.action === 'explainer_renders') {
        const db = await explainersDb();
        const settings = await loadExplainerSettings(db);
        let queued = 0;
        const refused: string[] = [];
        for (const topicId of step.targets) {
          // Make it on an evergreen card books its normal day (slot ring S15): today + lead, or the next free day after.
          const r = await requestRender(db, { topicId, trigger: 'click', settings, now, ...(makeIt ? { targetDate: targetDateFor(today, 'explainers') } : {}) });
          if (r.ok) queued += 1;
          else refused.push(r.reason.replaceAll('_', ' '));
        }
        done(queued > 0, `${queued} render${queued === 1 ? '' : 's'} queued${refused.length ? `; refused: ${[...new Set(refused)].join(', ')}` : ''}.`);
      } else if (step.action === 'drama_jobs') {
        // The click approves these jobs (CLAUDE.md Rule 1); the drama worker runs them under the daily render and spend caps.
        const out = await requestDramaJobs(await explainersDb(), step.targets, { by, now, ...(makeIt ? { nightDate: targetDateFor(today, 'reel_ai_drama') } : {}) });
        const refused = [...new Set(out.refused.map((r) => DRAMA_REFUSAL_TEXT[r.reason] ?? r.reason))];
        done(out.queued.length > 0, `${out.queued.length} reel${out.queued.length === 1 ? '' : 's'} queued${refused.length ? `; refused: ${refused.join(' ')}` : ''}.`);
      } else if (step.action === 'lfd_run') {
        // The click approves this run's spend, up to the cap (CLAUDE.md Rule 1); only the social worker runs it.
        const out = await queueManualLfdRun(liveHubQuery);
        done(out.ok, out.note);
      } else if (step.action === 'ai_events_run') {
        // The click approves this run's Jev spend, up to the cap (CLAUDE.md Rule 1); only the social worker runs it.
        const out = await queueManualAiEventsRun(liveHubQuery, by);
        done(out.ok, out.note);
      } else if (step.action === 'field_notes_run') {
        // The click approves this run's Claude spend, up to the cap (CLAUDE.md Rule 1); only the social worker runs it.
        const out = await queueManualFieldNotesRun(liveHubQuery, by);
        done(out.ok, out.note);
      } else if (step.action === 'story_sets') {
        const made = await requestStorySets(step.targets, by, now, makeIt);
        done(made.length > 0, made.length ? `${made.length} set${made.length === 1 ? '' : 's'} requested. The Stories worker builds them in order.` : makeIt ? 'Every slot today already has its set, or one is already requested.' : 'Already requested.');
      }
    } catch (error) {
      done(false, error instanceof Error ? error.message : String(error));
    }
  }
  return { plan, results };
}

/** What a type's own Run button answers: queued or not, and what it is making (or why nothing). */
export async function runType(by: string, vertical: Vertical, now = new Date()): Promise<{ queued: boolean; note: string }> {
  const { plan, results } = await runToday(by, now, vertical);
  const started = results.filter((r) => r.ok);
  if (started.length) return { queued: true, note: started.map((r) => r.note).join(' ') };
  if (results.length) return { queued: false, note: results.map((r) => r.note).join(' ') };
  return { queued: false, note: stepsFor(plan, vertical)[0]?.note ?? 'Nothing to run.' };
}
