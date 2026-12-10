import { loadPinnedCandidates } from '@/lib/social/overnight/pinned';
import type { RunDayResult } from '@/lib/social/pipeline/orchestrator';
import type { PipelineStages } from '@/lib/social/pipeline/stages';
import type { ScoredCandidate } from '@/lib/social/pipeline/types';
import { storyOnCalendar, type Query } from '@/lib/social/store/pg';
import { markPromoteUsed, readMoves, recordPromoteSkip, withSkip } from '@/lib/social-hub/moves-store';
import { ideaRef, tonightMoves } from '@/lib/social-hub/views/moves';
import { orderForNight, type NightQueue } from '@/lib/social-hub/queue';
import { ringEligible, ringRule, type RingEntry } from '@/lib/social-hub/ring';
import { calendarDateKey } from '@/lib/instagram/clock';
import { SOCIAL_TIMEZONE } from './config';

/**
 * Carousels' side of the shared queue (spec 2026-10-14 §4). The 3 AM run
 * keeps its fresh fetch and selection; tonight's promoted story (from an
 * earlier run's shortlist) goes ahead of every fresh candidate and takes one
 * of the usual posts; demoted stories go below every other. The existing
 * guards still apply (storedPostFor, storyOnCalendar in runDay); a story that
 * already posted is the one check added, since a promote skips selection's
 * already-posted check (Spec correction 4). Distinct from --story-id pinning.
 */

export const NOT_IN_SHORTLIST = 'It isn’t in any recent run’s shortlist any more.';
export const ALREADY_POSTED = 'This story already posted.';
export const ON_CALENDAR = 'It’s already on the calendar.';

export const carouselIdeaId = (storyId: string) => `carousels:story:${storyId}`;

/** True when any post of the story went out (its post is published, or a publish try for it was). */
async function storyPosted(query: Query, storyId: string): Promise<boolean> {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM social.posts p
         LEFT JOIN social_hub.content_items ci ON ci.vertical = 'carousels' AND ci.native_ref = p.id::text
        WHERE p.story_id = $1
          AND (p.status = 'published'
               OR EXISTS (SELECT 1 FROM social_hub.publish_attempts a WHERE a.content_item_id = ci.id AND a.status = 'published'))) AS posted`,
    [storyId],
  );
  return rows[0]?.posted === true;
}

/** Tonight's promoted story as a candidate, or null (skipped with why on the move; a failed read: no promote, as before). No model call. */
export async function loadPromoted(query: Query, storyId: string): Promise<ScoredCandidate | null> {
  const skip = async (reason: string) => {
    await recordPromoteSkip(query, 'carousels', carouselIdeaId(storyId), reason);
    return null;
  };
  try {
    if (await storyPosted(query, storyId)) return await skip(ALREADY_POSTED);
    if (await storyOnCalendar(query, storyId)) return await skip(ON_CALENDAR);
  } catch {
    return null;
  }
  try {
    return (await loadPinnedCandidates(query, [storyId]))[0] ?? null;
  } catch (e) {
    // Only "in no recent shortlist" is a skip; any other failure runs the night as before.
    return /not in any recent run's shortlist/.test(e instanceof Error ? e.message : '') ? await skip(NOT_IN_SHORTLIST) : null;
  }
}

/**
 * Tonight's promote, stepping aside in the same run: a promote that can't be
 * used (not found, already posted, on the calendar) is skipped with why, and
 * the next eligible promote is tried, until one is usable or none is left.
 * Done before the run spends anything. Never throws.
 */
export async function pickPromoted(query: Query, firstStoryId: string): Promise<ScoredCandidate | null> {
  try {
    let moves = await readMoves(query, 'carousels');
    const tried = new Set<string>();
    let storyId: string | null = firstStoryId;
    while (storyId && !tried.has(storyId)) {
      tried.add(storyId);
      const found = await loadPromoted(query, storyId);
      if (found) return found;
      moves = withSkip(moves, carouselIdeaId(storyId), 'stepped aside');
      const next = tonightMoves(moves, 'carousels').promote;
      storyId = next ? ideaRef(next.ideaId) : null;
    }
  } catch {
    // degrade: no promote
  }
  return null;
}

/**
 * The pool standard's night (2026-10-21): what the run is told besides its pins. `archived` stories are never made, and
 * `archivedUrls` are the member URLs of archived stories (a group's id is a representative URL that can change night to
 * night, so an archived story is matched by any shared URL as well as by id).
 *
 * `placed` is where a drag left a story, and `extra` are stories the night's own selection did not return but the person's queue
 * holds: a dragged story, and the person's qualified seeds (`enteredAt`: when the seed was added). Both are on the hub's score
 * scale (story-scoring probSum, 0 to 5.5), while a candidate's `score` is only its rank in tonight's selection, so `probOf`
 * (tonight's probSum by story id) is how every story gets its real score (slot ring P2).
 *
 * Slot ring (planning/Social Hub/2026-11-28-slotting, S2/S5/S12): `made` is every story whose newest post is made and not on
 * the calendar (in review, slides stored, not rejected, never tried), with the New York day it was made for and whether it
 * is held in Made (D17/D18: never placed by the night). `madeExtra` are the stories of tonight's made posts (made for `day`)
 * that the selection did not return, each with its stored score; they compete with the unmade stories by score, and a made
 * winner's stored post is reused (runDay's `stored`, SH-60). `day` is the run's New York date (default: from `now`).
 */
export type CarouselMadeState = { madeFor: string; held: boolean };

export type CarouselNight = {
  archived?: ReadonlySet<string>;
  archivedUrls?: ReadonlySet<string>;
  placed?: ReadonlyMap<string, number>;
  extra?: ReadonlyArray<{ candidate: ScoredCandidate; key: number; enteredAt?: string | null }>;
  probOf?: (id: string) => number | undefined;
  made?: ReadonlyMap<string, CarouselMadeState>;
  madeExtra?: ReadonlyArray<{ candidate: ScoredCandidate; key: number | null }>;
  day?: string;
};

/**
 * Selection as usual, then the slot ring (ring.ts ringForNight, time-sensitive rule): tonight's pins above everything, in
 * the order pinned; archived stories removed; a dragged story at its key; every other story (fresh, seeded, or made for
 * tonight) by its real score, a made one first on a tie; demoted stories (old rows) below every other. A story whose made
 * post is for another day competes as an unmade idea (R5, 2026-11-29); a seed that entered the pool outside the freshness
 * window is out (pins and drags exempt, P7); a story held in Made is never in the run. With nothing to apply the selection passes through untouched.
 */
export function promotedStages(stages: PipelineStages, promoted: ScoredCandidate | readonly ScoredCandidate[] | null, demoted: ReadonlySet<string>, night: CarouselNight = {}): PipelineStages {
  const pins: readonly ScoredCandidate[] = promoted == null ? [] : Array.isArray(promoted) ? promoted : [promoted as ScoredCandidate];
  if (!pins.length && !demoted.size && !night.archived?.size && !night.placed?.size && !night.extra?.length && !night.made?.size && !night.madeExtra?.length && !night.probOf) return stages;
  return {
    ...stages,
    async score(articles, now) {
      const res = await stages.score(articles, now);
      if (!res.ok) return res;
      const urlsOf = (c: ScoredCandidate) => [c.url, ...c.members.map((m) => m.url)];
      const held = (c: ScoredCandidate) => night.made?.get(c.id)?.held === true;
      const archived = (c: ScoredCandidate) => night.archived?.has(c.id) === true || urlsOf(c).some((u) => night.archivedUrls?.has(u));
      const livePins = pins.filter((p) => !held(p));
      // Tonight's made posts outside the selection (made for tonight, not held, not pinned or archived).
      const pinIds = new Set(livePins.map((p) => p.id));
      const madeExtra = (night.madeExtra ?? []).filter((e) => !pinIds.has(e.candidate.id) && !held(e.candidate) && !archived(e.candidate));
      // Same story under another id: group ids are a representative URL, which can change night to night,
      // so a fresh group that shares any member URL with a pinned story (or a made one) is that story, not a new one.
      const leading = [...livePins, ...madeExtra.map((e) => e.candidate)];
      const leadUrls = new Set(leading.flatMap(urlsOf));
      const sameStory = (c: ScoredCandidate) => leading.some((p) => p.id === c.id) || urlsOf(c).some((u) => leadUrls.has(u));
      const fresh = res.value.filter((c) => !sameStory(c) && !archived(c) && !held(c));

      // The stories with their own key: dragged ones (fresh or not) and the seeds; a drag overrides a seed's own score.
      const keyed = new Map<string, { c: ScoredCandidate; key: number; enteredAt: string | null }>();
      for (const [id, key] of night.placed ?? []) {
        const c = fresh.find((f) => f.id === id) ?? night.extra?.find((e) => e.candidate.id === id)?.candidate ?? madeExtra.find((e) => e.candidate.id === id)?.candidate;
        if (c && !pinIds.has(c.id) && !archived(c) && !held(c)) keyed.set(id, { c, key, enteredAt: null });
      }
      for (const e of night.extra ?? []) {
        const c = e.candidate;
        if (keyed.has(c.id) || sameStory(c) || archived(c) || held(c) || fresh.some((f) => f.id === c.id || urlsOf(f).some((u) => urlsOf(c).includes(u)))) continue;
        keyed.set(c.id, { c, key: e.key, enteredAt: e.enteredAt ?? null });
      }
      const madeKey = new Map(madeExtra.map((e) => [e.candidate.id, e.key]));
      const list = [
        ...livePins.filter((p) => !archived(p)),
        ...fresh.filter((c) => !keyed.has(c.id)),
        ...[...keyed.values()].map((k) => k.c),
        ...madeExtra.map((e) => e.candidate).filter((c) => !keyed.has(c.id)),
      ];
      const score = (c: ScoredCandidate): number | null => keyed.get(c.id)?.key ?? night.probOf?.(c.id) ?? madeKey.get(c.id) ?? null;
      const queue: NightQueue = {
        pins: livePins.map((p) => p.id),
        placed: new Map([...keyed].filter(([id]) => night.placed?.has(id)).map(([id, k]) => [id, k.key])),
        archived: new Set(night.archived ?? []),
        demoted: new Set(demoted),
      };
      const rule = ringRule('carousels');
      const day = night.day ?? calendarDateKey(now, SOCIAL_TIMEZONE);
      const handMoved = new Set([...queue.pins, ...queue.placed.keys()]);
      // A story whose made post is for another day competes as an unmade idea, inside its window (slot ring 2026-11-29
      // R5, G6): its stale post never takes tonight's slot, and the story is not dropped. Pins and drags keep it as made (P7).
      const entryOf = (c: ScoredCandidate): RingEntry => {
        const made = night.made?.get(c.id);
        const asMade = made != null && (made.madeFor === day || handMoved.has(c.id));
        return { id: c.id, score: score(c), made: asMade, madeFor: asMade ? made!.madeFor : null, enteredAt: keyed.get(c.id)?.enteredAt ?? null };
      };
      // The ring's eligibility (time-sensitive: a made post only for its own day, a seed inside the window; pins and drags
      // exempt, P7). The order keeps the selection's own order for fresh stories, because its company spread holds stories
      // back rather than dropping them (lib/social/ingest/select/rank.ts spreadByCompany) and a plain re-sort by score
      // would undo it. Drags, seeds and made posts slot in among them by their real score, a made one ahead of an equal
      // score (slot ring S4, P2); pins lead, demoted stories sink.
      const eligible = list.filter((c) => handMoved.has(c.id) || ringEligible(entryOf(c), rule, day));
      const slotIn = new Map(queue.placed);
      for (const c of eligible) {
        if (slotIn.has(c.id)) continue;
        const e = entryOf(c);
        if ((e.made || keyed.has(c.id)) && e.score != null) slotIn.set(c.id, e.score + (e.made ? 1e-9 : 0));
      }
      const ordered = orderForNight(eligible, (c) => c.id, (c) => score(c), { ...queue, placed: slotIn });
      // runDay runs stories by `score`, so after the ring a candidate's score is its place in the run (higher runs first).
      return { ...res, value: ordered.map((c, i) => ({ ...c, score: ordered.length - i })) };
    },
  };
}

/**
 * Whether the run may reuse a story's stored post (runDay's `stored`, SH-60). Not when the story's made post is for
 * another day and no person pinned or dragged it: it competed as an unmade idea (R5), so a win makes it fresh for
 * `day` instead of posting the other day's post. Pure.
 */
export function reusesStoredPost(storyId: string, made: ReadonlyMap<string, CarouselMadeState>, day: string, handMoved: ReadonlySet<string>): boolean {
  const m = made.get(storyId);
  return !m || m.madeFor === day || handMoved.has(storyId);
}

/**
 * Every pin tonight, as candidates in the order pinned: each is checked as a single promote is (not found, already posted,
 * on the calendar: skipped with why on the move) and one that is gone does not stop the rest. Done before the run spends
 * anything. Never throws.
 */
export async function pickPins(query: Query, storyIds: readonly string[]): Promise<ScoredCandidate[]> {
  const out: ScoredCandidate[] = [];
  for (const id of storyIds) {
    try {
      const found = await loadPromoted(query, id);
      if (found) out.push(found);
    } catch {
      // degrade: this pin is not made tonight
    }
  }
  return out;
}

/** The member URLs of archived stories, from the stored shortlists, so a story whose id drifted is still caught. Never throws. */
export async function loadArchivedUrls(query: Query, storyIds: readonly string[]): Promise<Set<string>> {
  const urls = new Set<string>();
  for (const id of storyIds) {
    try {
      for (const c of await loadPinnedCandidates(query, [id])) for (const u of [c.url, ...c.members.map((m) => m.url)]) urls.add(u);
    } catch {
      // Not in any recent shortlist: matched by id only.
    }
  }
  return urls;
}

/** After the run: every pin the run shipped is used; one it did not is skipped with why. */
export async function settlePins(query: Query, storyIds: readonly string[], result: Pick<RunDayResult, 'shipped' | 'onCalendar' | 'setAsides'>): Promise<void> {
  for (const id of storyIds) await settlePromote(query, id, result);
}

/** After the run: the promote is used when shipped (made or a stored post reused); otherwise why, on the move. */
export async function settlePromote(query: Query, storyId: string, result: Pick<RunDayResult, 'shipped' | 'onCalendar' | 'setAsides'>): Promise<void> {
  const ideaId = carouselIdeaId(storyId);
  if (result.shipped.some((e) => e.storyId === storyId)) {
    await markPromoteUsed(query, 'carousels', ideaId);
    return;
  }
  const aside = result.setAsides.find((s) => s.storyId === storyId);
  // The run stopping before it is transient: no skip is recorded, so the promote is tried again next night.
  const reason = result.onCalendar.includes(storyId)
    ? ON_CALENDAR
    : aside
      ? `The pipeline set it aside at ${aside.stage} (${aside.reasonCode}).`
      : null;
  if (reason) await recordPromoteSkip(query, 'carousels', ideaId, reason);
}
