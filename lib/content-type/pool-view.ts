import { TYPE_CONFIG } from '@/lib/content-type/config';
import { isStoryVertical } from '@/lib/social-hub/story-types';
import type { TypeHubModel } from '@/lib/content-type/model';
import { isRegenerating, madeRowState, poolFreshness, poolRowState, POOL_STATE_WORDS, storySeriesOf, type PoolRowState } from '@/lib/content-type/pool-rules';
import { leadDaysFor } from '@/lib/social-hub/lead';
import { groupScore } from '@/lib/social-hub/ring';
import { clockLabel } from '@/lib/social-hub/slots/times';
import { addDays, nyDateOf, nyDayStart, weekdayOf } from '@/lib/social-hub/time';
import type { HubIdea, HubPost, Vertical } from '@/lib/social-hub/types';
import { ideaOwns, ownsIdeaId, type DayQuotas } from '@/lib/social-hub/views/day-rank';
import type { IdeaAdjustment } from '@/lib/social-hub/views/moves';
import { WHOLE_LIST_TYPES } from '@/lib/social-hub/views/pools';
import { capacityWindows, type PlanWindow } from '@/lib/social-hub/views/plan';
import { isRejected, postState } from '@/lib/social-hub/views/state';
import { byPostRowOrder, placeKeys, postMoveId, unpinnedEffective } from '@/lib/social-hub/queue';

/**
 * The pool screen's lists (pool UI contract 2026-11-15 §4; one pool, slotting 2026-11-29 R7): the one Pool list,
 * the next-three-days board and the runway, built on the type page's model (lib/content-type/model.ts) so the queue
 * order is the model's (dayRanking → the slot ring), never re-derived. Pure: the page and the tests draw the same rows.
 *
 * One list (R7; D9, 2026-12-15): every idea in ring order, a made one keeping its row with a made mark (`made`), and a
 * made post with no idea in the list (Stories sets, Last Few Days, AI Events, Carousels without a story, Field Notes
 * date posts, Wild Card posts, or a post whose idea left the queue) as a row of its own, placed by its score or where a
 * person dragged it (its move id is postMoveId). Up next is the first three cards of the list, made or not.
 *
 * The model alone has no calendar slots and only the posts the type page shows. Pass the dataset's pieces in
 * `source` (posts, dayQuotas, adjustments) for the full picture; without them the board uses the default plan
 * windows and the made marks see only the posts the model holds.
 */

/** What the dataset adds to the model: every post, the calendar's slots and quotas, and a person's moves (archives). */
export type PoolSource = {
  posts?: readonly HubPost[] | null;
  dayQuotas?: DayQuotas | null;
  adjustments?: readonly IdeaAdjustment[] | null;
  /**
   * The list as the person sees it while a drop is on its way (row keys, poolRowKey): those rows take the places they
   * hold in it, so Up next and the board follow the drop before the server answers.
   */
  seen?: readonly string[] | null;
};

export const MADE_WINDOW_DAYS = 30;
/** How far ahead the board fills (the calendar covers today + 21). */
const HORIZON_DAYS = 21;
const UP_NEXT = 3;
const DAY_MS = 86_400_000;

export type IdeaSource = 'Written by the night' | 'Seeded by you';

/** The slot an Up next idea fills, from the same fill as the board. */
export type PoolSlotRef = {
  date: string;
  /** The board slot's id (the plan window id). */
  slotId: string;
  /** "Today 12:00 PM", "Tue 7:00 PM". */
  label: string;
  /** "not made yet", "makes tonight", "makes Mon night" (lead days); "making now" while it is being made. */
  makes: string;
};

/** A row's made mark (R7): the idea's newest made post that is still in the pool's 30-day window. */
export type PoolMade = {
  postId: string;
  /** madeRowState of the post. */
  state: PoolRowState;
  /** POOL_STATE_WORDS[state]. */
  stateWord: string;
  /** "Posts Tue, 7:00 PM", "Waiting for your approval", "Posted today, 12:00 PM". */
  when: string | null;
  /** Whole New York days since it was made (generatedAt). */
  madeDaysAgo: number;
};

export type PoolIdeaRow = {
  idea: HubIdea;
  /** 1-based place in the Pool list. */
  position: number;
  /** The model's queue rank (within its series or city where the type groups). */
  rank: number;
  pinned: boolean;
  /** A person dragged it to where it sits. */
  placed: boolean;
  state: PoolRowState;
  /** POOL_STATE_WORDS[state]. Never an error. */
  stateWord: string;
  source: IdeaSource;
  /** Whole New York days since it entered the pool; null when the pool has no date for it. */
  addedDaysAgo: number | null;
  /** The number column per `pool.order`: the score to 2 decimals, the rank, or null. */
  number: string | null;
  /** In the first three rows. */
  upNext: boolean;
  /** Up next only: the slot it fills on the board, or null when no open slot in the next 21 days takes it. */
  slot: PoolSlotRef | null;
  /** Its drag key on the score scale (a drag's key, else its score), null when pinned: a drop's key is worked out between these. */
  effective: number | null;
  /** The meta line's pieces, in order: slot label · when it gets made (Up next) or when the made post goes out, source, "added N d ago". */
  meta: string[];
  /** Its made post (newest eligible), or null: nothing made, or the post was rejected, aged out of the 30 days or went stale. */
  made: PoolMade | null;
};

/**
 * A made post with no idea row in the pool (R7): its own row, opened into the post panel. It has no Pin, Archive or Make
 * it; a drag moves it like an idea (D2/D7, its move id is postMoveId) and its booking follows the list.
 */
export type PoolPostRow = {
  idea: null;
  post: HubPost;
  made: PoolMade;
  /** 1-based place in the Pool list. */
  position: number;
  /** Its place in the ring: the idea's score, the mean of its ideas' scores (groupScore) when it holds several, else null. */
  score: number | null;
  /** The number column (the score to 2 decimals on scored pools), or null. */
  number: string | null;
  /** when · "made today" / "made N d ago" · "archives in N d". */
  meta: string[];
  /** In the first three cards of the list (D9). */
  upNext: boolean;
  /** Up next only: the slot its booking holds, or (evergreen, not booked yet) the next open slot it takes. */
  slot: PoolSlotRef | null;
  /** A person dragged it to where it sits. */
  placed: boolean;
  /** Its drag key, else its score (null: unscored). */
  effective: number | null;
};

export type PoolRow = PoolIdeaRow | PoolPostRow;

/** A row's key in the list and in the moves: the idea id, or the post's move id (postMoveId) for a post row. */
export const poolRowKey = (row: PoolRow): string => (row.idea ? row.idea.id : postMoveId(row.post.vertical, row.post.id));

export type PoolMadeRow = {
  post: HubPost;
  state: PoolRowState;
  stateWord: string;
  /** "Posted today, 12:00 PM", "Posts Tue, 7:00 PM", "Waiting for your approval", "Not booked yet", "Didn't post". */
  when: string;
  /** Whole New York days since it was made (generatedAt). */
  madeDaysAgo: number;
  /** 30 − madeDaysAgo: it leaves the pool (archived, computed on read) after this many days. */
  daysLeft: number;
  /** when · "made today" / "made N d ago" · "archives in N d". */
  meta: string[];
};

export type BoardSlot = {
  /** The plan window id (a calendar slot id such as `t0780`, or the legacy window id). */
  id: string;
  date: string;
  startMinute: number;
  /** "7:00 PM". */
  time: string;
  /** "Today 7:00 PM", "Tue 7:00 PM". */
  label: string;
  /** Stories: the series this slot is for. */
  series: string | null;
  /** Its start time has passed. */
  past: boolean;
  kind: 'post' | 'idea' | 'open';
  post: HubPost | null;
  idea: HubIdea | null;
  /** The made post's state, or the queued idea's. */
  state: PoolRowState | null;
  stateWord: string | null;
  /** A queued idea: when it gets made. */
  makes: string | null;
  /** A queued idea: its place in the Pool list. */
  position: number | null;
};

export type BoardDay = {
  date: string;
  /** "Sun". */
  weekday: string;
  /** "Nov 15". */
  dayLabel: string;
  isToday: boolean;
  slots: BoardSlot[];
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const weekdayName = (date: string) => WEEKDAYS[weekdayOf(date)]!;
const dayLabelOf = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
/** Whole days from `a` to `b` (New York dates). */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
/** Today, a weekday within the week ahead, else the weekday and date (two Thursdays never read the same). */
const dayShort = (date: string, today: string) => (date === today ? 'Today' : daysBetween(today, date) >= 7 ? `${weekdayName(date)} ${dayLabelOf(date)}` : weekdayName(date));


const IDEA_STATES: ReadonlySet<PoolRowState> = new Set(['idea', 'making', 'failed']);
/** Statuses that put a post on a board slot. Failed, cancelled and skipped give the slot back. */
const ON_BOARD = new Set(['scheduled', 'publishing', 'published', 'generating', 'ready']);

/** Every post the model holds (days, bench, slots, content, versions), once each. */
function modelPosts(model: TypeHubModel): HubPost[] {
  const seen = new Map<string, HubPost>();
  const add = (p: HubPost | null | undefined) => { if (p && p.vertical === model.vertical && !seen.has(p.id)) seen.set(p.id, p); };
  for (const d of model.days) for (const c of d.cards) add(c.post);
  for (const b of model.bench) add(b.card?.post);
  for (const s of model.slots) add(s.card?.post);
  for (const c of Object.values(model.content)) add(c.post);
  for (const list of Object.values(model.versions)) for (const c of list) add(c.post);
  return [...seen.values()];
}

const postsOf = (model: TypeHubModel, source?: PoolSource) =>
  source?.posts ? source.posts.filter((p) => p.vertical === model.vertical) : modelPosts(model);

/**
 * When an unmade idea on a slot gets made: the night with run day = slot day − lead. A run day already gone is
 * "not made yet" (Make it by hand); tomorrow's run is "makes tonight"; a later run is named for the evening before.
 */
export function makesText(vertical: Vertical, slotDate: string, today: string, group?: string | null): string {
  const runDay = addDays(slotDate, -leadDaysFor(vertical, isStoryVertical(vertical) ? storySeriesOf(group) : null));
  const ahead = daysBetween(today, runDay);
  if (ahead <= 0) return 'not made yet';
  if (ahead === 1) return 'makes tonight';
  return `makes ${weekdayName(addDays(runDay, -1))} night`;
}

/** Post statuses that mean the idea is made: it has content (ready), is booked, posting or posted. */
const MADE_STATUSES: ReadonlySet<string> = new Set(['ready', 'scheduled', 'publishing', 'published']);
/** A post that gave its slot back carries nothing to act on from an idea's row. */
const NO_MARK: ReadonlySet<string> = new Set(['cancelled', 'skipped']);

/** Whether a made post marks this idea: it names the idea, or (Field Notes) it holds the idea's tip on a later slide. */
function marks(vertical: Vertical, idea: HubIdea, post: HubPost): boolean {
  if (ideaOwns(idea, post)) return true;
  // A Field Notes post names its first tip only; row.tips (tipNotes) holds every tip, by subject (the tip's title).
  return vertical === 'field_notes' && (post.tipNotes ?? []).some((t) => t.subject === idea.title);
}

const markOf = (m: PoolMadeRow): PoolMade => ({ postId: m.post.id, state: m.state, stateWord: m.stateWord, when: m.when, madeDaysAgo: m.madeDaysAgo });

type BaseIdea = Omit<PoolIdeaRow, 'upNext' | 'slot' | 'meta' | 'position' | 'number'> & {
  /** Made and done (ready, booked, posting or posted): it fills no slot, and Make it opens its post. */
  done: boolean;
  /** The made post behind a done row. */
  madePost: HubPost | null;
};
type BasePost = { post: HubPost; made: PoolMadeRow; score: number | null; effective: number | null; placed: boolean };

/**
 * The Pool list before slots are attached: open, unarchived ideas in the model's queue order, each with its made
 * mark, and the made posts with no idea row, each with its score. Rejected posts, those past the 30-day window and
 * stale time-sensitive ones (poolMade's rules) give no mark and no row.
 */
function listBase(model: TypeHubModel, now: Date, source?: PoolSource): { ideas: BaseIdea[]; posts: BasePost[] } {
  const vertical = model.vertical;
  const archived = new Set((source?.adjustments ?? []).filter((a) => a.vertical === vertical && a.kind === 'archive').map((a) => a.ideaId));
  const today = model.today;
  // Last Few Days and AI Events build each post from the whole list: an item in the post stays listed (pin, drag,
  // archive, Rebuild), and the post is a row of its own.
  const wholeList = WHOLE_LIST_TYPES.has(vertical);
  const bench = model.bench
    // A bench row the model made for content whose idea is no longer open (its id is the post's): a post row here.
    .filter((b) => !(b.card && b.idea.id === b.card.post.id))
    .filter((b) => !archived.has(b.idea.id) && b.idea.hold !== 'excluded' && b.idea.state !== 'retired' && b.idea.state !== 'skipped');
  const known = [...model.bench.map((b) => b.idea), ...(model.madeIdeas ?? [])];
  // Drag keys (D7): the ideas' effective scores and the post rows' own keys, read the way the server works a drop out.
  const moves = (source?.adjustments ?? []).filter((a) => a.vertical === vertical);
  const effective = unpinnedEffective(bench.map((b) => b.idea), moves);
  const keys = placeKeys(moves);

  const mark = new Map<string, { made: PoolMadeRow; done: boolean }>();
  const posts: BasePost[] = [];
  // Newest first: each idea takes its newest made post, a done one (ready, booked, posting, posted) over any other.
  for (const m of poolMade(model, now, source)) {
    const owners = wholeList ? [] : bench.filter((b) => marks(vertical, b.idea, m.post));
    if (!owners.length) {
      // An archived idea takes its made post with it (pool standard, 2026-10-21).
      if ([...archived].some((id) => ownsIdeaId(id, m.post))) continue;
      const mine = wholeList ? [] : known.filter((i) => marks(vertical, i, m.post));
      const score = groupScore(mine.map((i) => i.score));
      const key = keys.get(postMoveId(m.post.vertical, m.post.id));
      posts.push({ post: m.post, made: m, score, effective: key ?? score, placed: key != null });
      continue;
    }
    if (NO_MARK.has(m.post.status)) continue;
    const done = MADE_STATUSES.has(m.post.status);
    for (const b of owners) {
      const cur = mark.get(b.idea.id);
      if (!cur || (done && !cur.done)) mark.set(b.idea.id, { made: m, done });
    }
  }

  const ideas = bench
    .map((b): BaseIdea => {
      let state = poolRowState(b.idea);
      if (wholeList && (state === 'ready' || state === 'scheduled')) state = 'idea';
      // Being made with no run row yet (a night's render): the model's content for it says so.
      if (state === 'idea' && model.content[b.idea.id]?.post.status === 'generating') state = 'making';
      const m = mark.get(b.idea.id) ?? null;
      const done = m?.done === true;
      // A made idea reads as its post: Ready, Needs you, Scheduled, Published.
      if (done) state = isRegenerating(m!.made.post, b.idea.run) ? 'regenerating' : m!.made.state;
      const added = nyDateOf(b.idea.createdAt);
      return {
        idea: b.idea,
        rank: b.rank,
        pinned: Boolean(b.pinned),
        placed: Boolean(b.placed),
        state,
        stateWord: POOL_STATE_WORDS[state],
        source: b.idea.yours ? ('Seeded by you' as const) : ('Written by the night' as const),
        addedDaysAgo: added ? Math.max(0, daysBetween(added, today)) : null,
        made: m ? markOf(m.made) : null,
        done,
        madePost: m?.made.post ?? null,
        effective: b.pinned ? null : effective.get(b.idea.id) ?? b.idea.score ?? null,
      };
    })
    // An idea made earlier whose post has left the pool (rejected, past 30 days, stale) is not waiting either.
    .filter((r) => r.made != null || IDEA_STATES.has(r.state));
  return { ideas, posts };
}

const isIdea = (r: BaseIdea | BasePost): r is BaseIdea => 'idea' in r;

/**
 * The ring with the post rows placed (R7): ideas keep the queue's order (pins, drags, score, a tie to the made one);
 * a post row goes in by its effective score (a person's drag key, else its score), below the pins, ahead of an unmade
 * idea of equal score (made wins a tie). A post row with neither goes after every scored row. Post rows among
 * themselves: byPostRowOrder (Wild Card's fill books in the same order).
 */
function placePosts(ideas: readonly BaseIdea[], posts: readonly BasePost[]): Array<BaseIdea | BasePost> {
  const sorted = byPostRowOrder(posts, (p) => ({ id: p.post.id, effective: p.effective, madeAt: p.post.generatedAt }));
  const out: Array<BaseIdea | BasePost> = [...ideas];
  for (const p of sorted) {
    let at = out.length;
    if (p.effective != null) {
      const i = out.findIndex((r) => {
        if (!isIdea(r) || r.pinned) return false;
        const s = r.effective;
        return s == null || !Number.isFinite(s) || s < p.effective! || (s === p.effective && !r.done && !p.placed);
      });
      if (i >= 0) at = i;
    }
    out.splice(at, 0, p);
  }
  return out;
}

type Fill = { days: BoardDay[]; slotOf: Map<string, PoolSlotRef> };

/** A day's posting windows for the type, cut to its daily limit (a day keeps a window for each post already on it). The board and the runway both count these. */
function dayWindows(vertical: Vertical, date: string, today: string, onDay: number, quotas: DayQuotas | null): PlanWindow[] {
  const windows = capacityWindows(vertical, date, quotas?.lfdDays ?? [], onDay, today, quotas?.slots ?? null);
  // With the calendar (template mode) a type's quota is TODAY's slot count under its daily limit (readDayQuotas), so it
  // cuts today only; other days show their calendar slots. Without the calendar (legacy) it is posts per day, every day.
  const quotaApplies = !quotas?.slots || date === today;
  const quota = isStoryVertical(vertical) || !quotaApplies ? undefined : quotas?.[vertical as keyof DayQuotas];
  return typeof quota === 'number' ? windows.slice(0, Math.max(quota, Math.min(onDay, windows.length))) : windows;
}

/** A post's minute of its New York day (posted, else booked), or null. */
function minuteOf(post: HubPost, date: string): number | null {
  const at = post.postedAt ?? post.publishAt;
  if (!at) return null;
  return Math.round((Date.parse(at) - nyDayStart(date).getTime()) / 60_000);
}

/** The made posts on a day's windows: by the time each posts, else its slot id or series, else the next free window. */
function seat(posts: readonly HubPost[], windows: readonly PlanWindow[], date: string, vertical: Vertical): Map<string, HubPost> {
  const seated = new Map<string, HubPost>();
  const left: HubPost[] = [];
  const order = [...posts].sort((a, b) => (a.postedAt ?? a.publishAt ?? '￿').localeCompare(b.postedAt ?? b.publishAt ?? '￿') || a.id.localeCompare(b.id));
  for (const p of order) {
    const m = minuteOf(p, date);
    const hit = windows.find((w) => !seated.has(w.id) && (
      (m != null && m >= w.startMinute && m <= w.endMinute)
      || p.slot?.id === w.id
      || (isStoryVertical(vertical) && p.idea?.label != null && p.idea.label === w.label)
    ));
    if (hit) seated.set(hit.id, p);
    else left.push(p);
  }
  for (const p of left) {
    const free = windows.find((w) => !seated.has(w.id));
    if (free) seated.set(free.id, p);
  }
  return seated;
}

/** A list row as the board's fill takes it, in list order (D9: made or not, every card has its place). */
type FillEntry = {
  /** poolRowKey of its row. */
  key: string;
  idea: HubIdea | null;
  /** The row's made post (a done idea's, or a post row's); null: an idea that waits to be made. */
  post: HubPost | null;
  state: PoolRowState;
  position: number;
  /** Stories: the series it is for (its idea's group, or its post's series). */
  group: string | null;
};

/** A made post not booked yet that still takes a slot when its turn comes (evergreen). */
const TAKES_SLOT: ReadonlySet<PoolRowState> = new Set(['ready', 'scheduled', 'needs_you']);

/**
 * The board from `from` through `through`, filled from today forward: each slot holds its made post; otherwise the next
 * card in the Pool order that still needs a slot takes the earliest open slot still ahead (Stories: the next card of the
 * slot's series). A card needs a slot when it is an idea waiting to be made, or (evergreen) a made post not booked yet.
 * Days before today show their posts only. The Up next labels come from this same fill: a made card's is the slot its
 * booking holds or the one it takes, an unmade one's when it gets made.
 */
function fillBoard(model: TypeHubModel, now: Date, entries: readonly FillEntry[], from: string, through: string, source?: PoolSource): Fill {
  const vertical = model.vertical;
  const today = model.today;
  // A made post not booked yet has no nyDate of its own; it sits on the day the model put it (today's quota, its target day).
  const dayOf = new Map<string, string>();
  for (const d of model.days) for (const c of d.cards) dayOf.set(c.post.id, d.date);
  const posts = postsOf(model, source)
    .map((p) => (p.nyDate || !dayOf.has(p.id) ? p : { ...p, nyDate: dayOf.get(p.id)! }))
    .filter((p) => p.nyDate && ON_BOARD.has(p.status) && !isRejected(p));
  const quotas = source?.dayQuotas ?? null;
  // Last Few Days and AI Events build each post from the whole list: no one card takes an open slot.
  const fills = !WHOLE_LIST_TYPES.has(vertical);
  const evergreen = poolFreshness(vertical) === 'evergreen';
  const used = new Set<string>();
  const slotOf = new Map<string, PoolSlotRef>();
  const days: BoardDay[] = [];
  const start = from < today ? from : today;
  const onBoard = posts.filter((p) => p.nyDate! >= today);
  const seatedIds = new Set(onBoard.map((p) => p.id));
  const byPost = new Map<string, FillEntry>();
  for (const e of entries) {
    // A made card whose post is on the board shows that seat; an idea whose made post is there takes no second slot.
    if (e.post) {
      if (seatedIds.has(e.post.id)) { used.add(e.key); if (!byPost.has(e.post.id)) byPost.set(e.post.id, e); }
    } else if (e.idea && onBoard.some((p) => ideaOwns(e.idea!, p))) used.add(e.key);
  }
  const needsSlot = (e: FillEntry) => fills && !used.has(e.key) && (e.post == null ? IDEA_STATES.has(e.state) : evergreen && TAKES_SLOT.has(e.state));
  const ofSeries = (e: FillEntry, series: string) => (e.idea ? (e.idea.group ?? null) === series : e.group == null || e.group === series);
  for (let date = start; date <= through; date = addDays(date, 1)) {
    const mine = posts.filter((p) => p.nyDate === date);
    const windows = dayWindows(vertical, date, today, mine.length, quotas);
    const seated = seat(mine, windows, date, vertical);
    const slots: BoardSlot[] = windows.map((w) => {
      const time = clockLabel(w.startMinute);
      const base = { id: w.id, date, startMinute: w.startMinute, time, label: `${dayShort(date, today)} ${time}`, series: isStoryVertical(vertical) ? w.label : null };
      const past = nyDayStart(date).getTime() + w.startMinute * 60_000 <= now.getTime();
      const post = seated.get(w.id) ?? null;
      if (post) {
        const state = madeRowState(post, now);
        const holder = date >= today ? byPost.get(post.id) : undefined;
        if (holder && !slotOf.has(holder.key)) slotOf.set(holder.key, { date, slotId: w.id, label: base.label, makes: 'made' });
        return { ...base, past, kind: 'post', post, idea: null, state, stateWord: POOL_STATE_WORDS[state], makes: null, position: null };
      }
      const next = date >= today && !past
        ? entries.find((e) => needsSlot(e) && (!isStoryVertical(vertical) || ofSeries(e, w.label)))
        : undefined;
      if (!next) return { ...base, past, kind: 'open', post: null, idea: null, state: null, stateWord: null, makes: null, position: null };
      used.add(next.key);
      if (next.post) {
        // A made post not booked yet: it takes this slot when it is booked (the list order is the booking order, D7).
        const state = madeRowState(next.post, now);
        slotOf.set(next.key, { date, slotId: w.id, label: base.label, makes: 'made' });
        return { ...base, past, kind: 'post', post: next.post, idea: null, state, stateWord: POOL_STATE_WORDS[state], makes: null, position: next.position };
      }
      const makes = next.state === 'making' ? 'making now' : makesText(vertical, date, today, next.idea!.group);
      slotOf.set(next.key, { date, slotId: w.id, label: base.label, makes });
      return { ...base, past, kind: 'idea', post: null, idea: next.idea, state: next.state, stateWord: POOL_STATE_WORDS[next.state], makes, position: next.position };
    });
    if (date >= from) days.push({ date, weekday: weekdayName(date), dayLabel: dayLabelOf(date), isToday: date === today, slots });
  }
  return { days, slotOf };
}

const numberOf = (vertical: Vertical, idea: HubIdea, groupPosition: number): string | null => {
  const order = TYPE_CONFIG[vertical].pool.order;
  if (order === 'score') return idea.score == null || !Number.isFinite(idea.score) ? null : idea.score.toFixed(2);
  if (order === 'rank') return String(groupPosition);
  return null;
};

const baseKey = (r: BaseIdea | BasePost): string => (isIdea(r) ? r.idea.id : postMoveId(r.post.vertical, r.post.id));

/** `list` with the rows named in `seen` in the places those rows hold, in `seen`'s order (a drop on its way). */
function followSeen<T>(list: readonly T[], keyOf: (r: T) => string, seen: readonly string[]): T[] {
  const byKey = new Map(list.map((r) => [keyOf(r), r]));
  const queue = seen.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : []));
  const inSeen = new Set(queue.map(keyOf));
  let k = 0;
  return list.map((r) => (inSeen.has(keyOf(r)) ? queue[k++] ?? r : r));
}

/** The list in its order with each row's place, and the board fill's entries (every row, in the same order). */
function ordered(model: TypeHubModel, now: Date, source?: PoolSource) {
  const { ideas, posts } = listBase(model, now, source);
  const placed = placePosts(ideas, posts);
  const list = (source?.seen?.length ? followSeen(placed, baseKey, source.seen) : placed).map((r, i) => ({ r, position: i + 1 }));
  const entries: FillEntry[] = list.map(({ r, position }) => (isIdea(r)
    ? { key: r.idea.id, idea: r.idea, post: r.done ? r.madePost : null, state: r.state, position, group: r.idea.group ?? null }
    : { key: baseKey(r), idea: null, post: r.post, state: r.made.state, position, group: r.post.idea?.label ?? null }));
  return { list, entries };
}

/**
 * Up next (D9, Tommy 2026-12-15 "Yes, all types"): the first three cards of the list, pins first, made or not. A card
 * already posted is past its turn, so it is skipped.
 */
function upNextKeys(entries: readonly FillEntry[]): Set<string> {
  return new Set(entries.filter((e) => e.state !== 'posted').slice(0, UP_NEXT).map((e) => e.key));
}

/**
 * The Pool list (R7, D9): every open idea (not archived) in the model's queue order, a made one with its made mark, and
 * the made posts with no idea row, placed by score or where a person dragged them. The first three cards are Up next,
 * each with the slot it fills on the board: an unmade one says when it gets made, a made one's meta says when it goes out.
 */
export function poolRows(model: TypeHubModel, now: Date, source?: PoolSource): PoolRow[] {
  const { list, entries } = ordered(model, now, source);
  const grouped = isStoryVertical(model.vertical) || model.vertical === 'ai_events';
  const inGroup = new Map<string, number>();
  const through = addDays(model.today, HORIZON_DAYS);
  const { slotOf } = entries.length ? fillBoard(model, now, entries, model.today, through, source) : { slotOf: new Map<string, PoolSlotRef>() };
  const up = upNextKeys(entries);
  return list.map(({ r, position }): PoolRow => {
    if (!isIdea(r)) {
      const key = baseKey(r);
      const order = TYPE_CONFIG[model.vertical].pool.order;
      const number = order === 'score' && r.score != null && Number.isFinite(r.score) ? r.score.toFixed(2) : null;
      const upNext = up.has(key);
      return { idea: null, post: r.post, made: markOf(r.made), position, score: r.score, number, meta: r.made.meta, upNext, slot: upNext ? slotOf.get(key) ?? null : null, placed: r.placed, effective: r.effective };
    }
    const { done: _done, madePost: _madePost, ...row } = r;
    const g = grouped ? r.idea.group ?? '' : '';
    inGroup.set(g, (inGroup.get(g) ?? 0) + 1);
    const upNext = up.has(r.idea.id);
    const slot = upNext ? slotOf.get(r.idea.id) ?? null : null;
    const meta = [
      ...(r.done && r.made?.when ? [r.made.when] : slot ? [`${slot.label} · ${slot.makes}`] : []),
      r.source,
      ...(r.addedDaysAgo != null ? [r.addedDaysAgo === 0 ? 'added today' : `added ${r.addedDaysAgo} d ago`] : []),
    ];
    return { ...row, position, number: numberOf(model.vertical, r.idea, inGroup.get(g)!), upNext, slot, meta };
  });
}

/** The Pool list's idea rows only (made ones included, with their mark), places as in poolRows. */
export function poolIdeas(model: TypeHubModel, now: Date, source?: PoolSource): PoolIdeaRow[] {
  return poolRows(model, now, source).filter((r): r is PoolIdeaRow => r.idea != null);
}

/** An idea row waiting to be made: it fills an open slot and counts toward the runway (not made, not done). */
export function poolWaiting(row: PoolRow): boolean {
  // A done made idea reads as its post's state (Ready, Needs you, Scheduled, Published), never Idea, Making or Failed.
  return row.idea != null && IDEA_STATES.has(row.state);
}

/** "today", "tomorrow", "yesterday", else "Tue Nov 17". */
function dayWord(date: string, today: string): string {
  const d = daysBetween(today, date);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  return `${weekdayName(date)} ${dayLabelOf(date)}`;
}

function whenText(post: HubPost, state: PoolRowState, today: string): string {
  const at = state === 'posted' ? post.postedAt ?? post.publishAt : post.publishAt;
  const date = nyDateOf(at);
  const clock = at && date ? clockLabel(Math.round((Date.parse(at) - nyDayStart(date).getTime()) / 60_000)) : null;
  const on = date && clock ? `${dayWord(date, today)}, ${clock}` : null;
  switch (state) {
    case 'posted':
      return on ? `Posted ${on}` : 'Posted';
    case 'scheduled':
      return on ? `Posts ${on}` : 'Booked';
    case 'needs_you':
      return on ? `Posts ${on} once approved` : 'Waiting for your approval';
    case 'failed':
      return 'Didn’t post';
    case 'making':
      return 'Being made';
    default:
      return post.nyDate ? `For ${dayWord(post.nyDate, today)}` : 'Not booked yet';
  }
}

/** A time-sensitive post not approved or used leaves the pool after this many days (slot ring S12). */
export const STALE_UNAPPROVED_DAYS = 7;
const USED = new Set(['scheduled', 'publishing', 'published']);

/**
 * The pool's made posts (its made marks and post rows, R7): the type's posts made in the last 30 days (generatedAt),
 * any state, newest first. A post leaves the pool 30 days after it was made (archived on read: nothing is written). Each row says when it goes out and
 * how many days it has left.
 */
export function poolMade(model: TypeHubModel, now: Date, source?: PoolSource): PoolMadeRow[] {
  const today = model.today;
  return postsOf(model, source)
    .flatMap((post) => {
      const made = nyDateOf(post.generatedAt);
      if (!made) return [];
      const age = Math.max(0, daysBetween(made, today));
      // Time-sensitive (slot ring S12, Tommy 2026-11-28): a post neither approved nor used within a week has gone stale
      // and leaves the pool (archived on read, nothing is written). Evergreen posts keep the 30-day window.
      const window = poolFreshness(model.vertical) === 'time_sensitive' && !post.approval.approvedAt && !USED.has(post.status) ? STALE_UNAPPROVED_DAYS : MADE_WINDOW_DAYS;
      if (age >= window) return [];
      // A rejected post won't post and has nothing left to act on, so it leaves the pool (Lucas, 2026-11-24).
      if (isRejected(post) || postState(post, now).id === 'rejected') return [];
      const state = madeRowState(post, now);
      const when = whenText(post, state, today);
      const daysLeft = window - age;
      return [{ post, state, stateWord: POOL_STATE_WORDS[state], when, madeDaysAgo: age, daysLeft, meta: [when, age === 0 ? 'made today' : `made ${age} d ago`, `archives in ${daysLeft} d`] }];
    })
    .sort((a, b) => (b.post.generatedAt ?? '').localeCompare(a.post.generatedAt ?? '') || a.post.id.localeCompare(b.post.id));
}

/**
 * The board: `days` consecutive New York dates from `startDay`, each with the type's slots. A slot shows its made
 * post; otherwise the next waiting idea in the Pool order fills the earliest open slot still ahead; otherwise it is open.
 * The fill always starts at today, so ‹ › never changes which idea lands where, and it agrees with poolRows' Up next.
 */
export function poolBoard(model: TypeHubModel, startDay: string, days = 3, source?: PoolSource & { now?: Date }): BoardDay[] {
  const now = source?.now ?? nyDayStart(model.today);
  const through = addDays(startDay, Math.max(1, days) - 1);
  return fillBoard(model, now, ordered(model, now, source).entries, startDay, through, source).days;
}

/** Whole days of posts the pool covers: open ideas over slots a day. No slots: 0. */
export function poolRunway(ideaCount: number, slotsPerDay: number): number {
  if (!(slotsPerDay > 0) || !(ideaCount > 0)) return 0;
  return Math.floor(ideaCount / slotsPerDay + 1e-9);
}

/** The type's slots a day, averaged over the coming week (Field Notes posts twice a week: 2/7), for poolRunway. */
export function poolSlotsPerDay(model: TypeHubModel, source?: PoolSource): number {
  const quotas = source?.dayQuotas ?? null;
  let total = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(model.today, i);
    total += dayWindows(model.vertical, date, model.today, 0, quotas).length;
  }
  return total / 7;
}
