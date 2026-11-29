import { addDays, nyDateOf, WEEKDAY_SHORT, weekdayOf } from '@/lib/social-hub/time';
import { resolveDay } from '@/lib/social-hub/slots/resolve';
import { isLocked } from '@/lib/social-hub/slots/rules';
import { clockLabel, DAY_END, DAY_START, DRIFT, FEED_GAP, isFeedSlot, isUsual, nyMinuteOf, RUN_HOUR_LABEL } from '@/lib/social-hub/slots/times';
import { parseSlotId, sameSlotKey, slotId, slotKeyString, type FeedMode, type OverrideRow, type ResolvedSlot, type SlotKey, type StorySeries, type TemplateRow } from '@/lib/social-hub/slots/types';
import type { HubPost, Vertical } from '@/lib/social-hub/types';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { runDayFor } from '@/lib/social-hub/lead';
import { AI_EVENTS_CITY_NAME, aiEventsCityAt, type AiEventsPostMetro } from '@/lib/ai-events/config';

/** The week board's model (spec 2026-10-20-calendar-week-board-redesign): columns, cards, stacking, time and y. Pure. */

/**
 * A chip's visible name and its full name (for the aria-label). Each Stories-format type holds one series
 * (SS-1), so its own short name and label name the chip; `series` stays in the signature for the board's callers.
 * An AI Events slot names its city (`city`, the card's): "AI Events Miami", "AI Events Boston".
 */
export function chipNames(vertical: Vertical, _series?: StorySeries | null, city?: AiEventsPostMetro | null): { short: string; full: string } {
  const info = verticalInfo(vertical);
  if (vertical === 'ai_events' && city) {
    const name = `${info.short} ${AI_EVENTS_CITY_NAME[city]}`;
    return { short: name, full: name };
  }
  return { short: info.short, full: info.label };
}

/** What the "Switch on" confirm needs to say (ruling R8): read on the server before the switch. */
export type SwitchFacts = {
  /** No saved template yet: the first flip copies today's pattern in. null: the template couldn't be read, so it's unknown. */
  templateEmpty: boolean | null;
  /** Last Few Days' auto_run is off. */
  lfdPaused: boolean;
  /** The weekdays (0 = Sunday) that will have an LFD slot after the switch. */
  lfdDays: readonly number[];
};

export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const WEEKDAY_PLURAL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

function listOf(words: readonly string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The "Switch on" confirm text: what the calendar does from now on, and what changes the moment it's on. */
export function switchOnCopy(facts: SwitchFacts): string {
  const parts = ['From now on the calendar decides what posts when.'];
  parts.push(
    facts.templateEmpty == null
      ? 'If a calendar was saved before, it comes back; otherwise today’s pattern is copied in.'
      : facts.templateEmpty
        ? 'Today’s pattern is copied in.'
        : 'Your saved calendar from last time comes back, not a fresh copy of today’s settings.',
  );
  return parts.join(' ');
}

/** The weekdays a template gives Last Few Days. */
export function lfdWeekdays(template: readonly TemplateRow[]): number[] {
  return [...new Set(template.filter((r) => r.vertical === 'last_few_days').map((r) => r.weekday))].sort((a, b) => a - b);
}

/**
 * A 409's booked posts split for Move back to ready: the ones with an action
 * ref go to the unschedule action; one with none (a reel booked with no idea)
 * would only 400, so the editor names it instead.
 */
export function splitBooked<T extends { refs: Readonly<Record<string, string>> }>(list: readonly T[]): { movable: T[]; stuck: T[] } {
  const movable: T[] = [];
  const stuck: T[] = [];
  for (const b of list) (Object.keys(b.refs).length ? movable : stuck).push(b);
  return { movable, stuck };
}

/** Move back to ready only helps when at least one booked post can go to the unschedule action; Keep it always can. */
export const canMoveBack = (list: ReadonlyArray<{ refs: Readonly<Record<string, string>> }>): boolean => splitBooked(list).movable.length > 0;

export const stuckNote = (n: number): string =>
  `${n} post${n === 1 ? '' : 's'} couldn’t be moved here. Unschedule ${n === 1 ? 'it' : 'them'} from the post page.`;

export type WeekDayInput = {
  nyDate: string;
  weekday: number;
  slots: ResolvedSlot[];
  /** The keys the person set on this date (slot_override.set_by 'person'): "Edited" and Reset day follow these, not a comparison with the schedule. */
  personKeys: SlotKey[];
};

/** A post in one of these holds its slot (the same set the slot writer reports as booked). */
const HOLDS = new Set(['scheduled', 'publishing', 'published']);

export function mondayOf(nyDate: string): string {
  return addDays(nyDate, -((weekdayOf(nyDate) + 6) % 7));
}

/** The seven dates from `monday`, each resolved from a template and the dates' overrides; a person's overrides are its person keys. */
export function weekFromOverrides(template: readonly TemplateRow[], overrides: readonly OverrideRow[], monday: string): WeekDayInput[] {
  return Array.from({ length: 7 }, (_, i) => {
    const nyDate = addDays(monday, i);
    const personKeys = overrides
      .filter((o) => o.nyDate === nyDate && o.setBy === 'person')
      .map((o) => ({ vertical: o.vertical, startMinute: o.startMinute, series: o.series }));
    return { nyDate, weekday: weekdayOf(nyDate), slots: resolveDay(template, overrides, nyDate), personKeys };
  });
}

/** The seven dates from `monday`, each resolved from a template alone (legacy view, preview). */
export function datedWeek(template: readonly TemplateRow[], monday: string): WeekDayInput[] {
  return weekFromOverrides(template, [], monday);
}

/** Each weekday's standing slots (0 = Sunday), for Reset day and Gaps. */
export function standardByWeekday(template: readonly TemplateRow[]): Record<number, ResolvedSlot[]> {
  return Object.fromEntries(datedWeek(template, '2026-10-19').map((d) => [d.weekday, d.slots]));
}

/** "Oct 19 – 25", or "Oct 26 – Nov 1" across a month end. */
export function weekLabel(monday: string): string {
  const fmt = (d: string, month: boolean) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { ...(month ? { month: 'short' as const } : {}), day: 'numeric', timeZone: 'UTC' });
  const sunday = addDays(monday, 6);
  return `${fmt(monday, true)} – ${fmt(sunday, sunday.slice(5, 7) !== monday.slice(5, 7))}`;
}


/* ── The board ─────────────────────────────────────────────────────────── */

export type CardStatus = 'empty' | 'waiting' | 'approved' | 'posted' | 'started';

export type BoardColumn = {
  nyDate: string;
  weekday: number;
  past: boolean;
  isToday: boolean;
  /** A past day is read-only: it shows only what went out (each posted card opens the post), and takes no drops or edits. */
  folded: boolean;
  /** The person edited this date (it has a person override); a system pin doesn't count. */
  edited: boolean;
  /** Past: the posts that went out. Otherwise: the day's slots. */
  count: number;
};

/** What the board reads of a post: enough to show its slot's status (the page passes slim copies to the client). */
export type BoardPost = Pick<HubPost, 'id' | 'vertical' | 'nyDate' | 'slot' | 'status'> & {
  approval: Pick<HubPost['approval'], 'required' | 'approvedAt'>;
  /** When the booking posts; the details say so when it is later than the slot's drift (spec §Backend, feed spacing). */
  publishAt?: string | null;
  /** When it went out; places a posted post whose slot isn't on the day any more. */
  postedAt?: string | null;
};

export type BoardCard<P extends BoardPost = HubPost> = {
  /** Unique across the week: `<day index>|<vertical>|t0780[:series]`. */
  key: string;
  day: number;
  vertical: Vertical;
  series: StorySeries | null;
  startMinute: number;
  feedMode: FeedMode | null;
  origin: 'template' | 'override';
  booked: P | null;
  status: CardStatus;
  statusText: string;
  locked: boolean;
  /** Past the type's daily cap for this day, so the run makes nothing for it. */
  overCap: boolean;
  outsideUsual: boolean;
  /** The person set this slot on this date (one of the day's person keys). */
  mine: boolean;
  /** An AI Events slot's city by its place in the day (aiEventsCityAt: earlier Miami, later Boston); null otherwise. */
  city?: AiEventsPostMetro | null;
};

export const STATUS_TEXT = {
  waiting: 'Made, waiting for your approval.',
  approved: 'Ready and approved.',
  posted: 'Posted',
  started: 'Already started.',
  overCap: 'Over today’s limit, so nothing is made for this slot.',
} as const;

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Wed Oct 21". */
export function dayShortLabel(nyDate: string): string {
  const [, m, d] = nyDate.split('-').map(Number);
  return `${WEEKDAY_SHORT[weekdayOf(nyDate)]} ${MONTH_SHORT[m! - 1]} ${d}`;
}

const byTimeThenKey = (a: ResolvedSlot, b: ResolvedSlot) => a.startMinute - b.startMinute || slotKeyString(a).localeCompare(slotKeyString(b));

export function boardModel<P extends BoardPost = HubPost>(input: {
  days: readonly WeekDayInput[];
  posts: readonly P[];
  now: Date;
  /** The daily caps (readCaps on the live page, DEFAULT_CAPS on the preview). */
  caps: Record<Vertical, number>;
}): { columns: BoardColumn[]; cards: BoardCard<P>[] } {
  const caps = input.caps;
  const today = nyDateOf(input.now)!;
  const nowMinute = nyMinuteOf(input.now);
  const columns: BoardColumn[] = [];
  const cards: BoardCard<P>[] = [];

  input.days.forEach((d, day) => {
    const past = d.nyDate < today;
    const slots = [...d.slots].sort(byTimeThenKey);
    const ctx = { nyDate: d.nyDate, weekday: d.weekday, slots, today, nowMinute };
    const seen = new Map<string, number>();
    const dayCards: BoardCard<P>[] = slots.map((s) => {
      const capKey = s.vertical;
      const index = seen.get(capKey) ?? 0;
      seen.set(capKey, index + 1);
      const overCap = index >= Math.max(0, caps[s.vertical]);
      const id = slotId(s.startMinute, s.series);
      const booked = input.posts.find((p) => p.vertical === s.vertical && p.nyDate === d.nyDate && p.slot?.id === id && (HOLDS.has(p.status) || p.status === 'ready')) ?? null;
      const timeLocked = isLocked(ctx, s);
      let status: CardStatus;
      if (booked?.status === 'published') status = 'posted';
      // Placing is not approving: a booked post that needs a person and has no approval yet is waiting (spec decision 16).
      else if (booked) status = !booked.approval.approvedAt && (booked.status === 'ready' || booked.approval.required) ? 'waiting' : 'approved';
      else status = timeLocked ? 'started' : 'empty';
      const statusText = status === 'empty'
        ? overCap
          ? STATUS_TEXT.overCap
          // A cushion type's slot is made by the night `lead` days before it (Bald-Eagle D4).
          : `Empty for now. The ${RUN_HOUR_LABEL[s.vertical]} run makes it on ${dayShortLabel(runDayFor(d.nyDate, s.vertical, s.series))}.`
        : STATUS_TEXT[status];
      return {
        key: `${day}|${slotKeyString(s)}`,
        day,
        vertical: s.vertical,
        series: s.series,
        startMinute: s.startMinute,
        feedMode: s.feedMode,
        origin: s.origin,
        booked,
        status,
        statusText,
        locked: timeLocked || status === 'posted',
        overCap,
        outsideUsual: !isUsual(s.vertical, s.startMinute),
        mine: d.personKeys.some((k) => sameSlotKey(k, s)),
        city: s.vertical === 'ai_events' ? aiEventsCityAt(index) : null,
      };
    });
    if (past) dayCards.push(...unslottedPosted(input.posts, d.nyDate, day, dayCards));
    columns.push({
      nyDate: d.nyDate,
      weekday: d.weekday,
      past,
      isToday: d.nyDate === today,
      folded: past,
      edited: d.personKeys.length > 0,
      count: past ? dayCards.filter((c) => c.status === 'posted').length : dayCards.length,
    });
    cards.push(...dayCards);
  });
  return { columns, cards };
}

/**
 * A past day's posts that went out but match none of its slots (the slot was
 * moved or removed after it posted, or it posted outside the calendar): each
 * becomes a posted card at its booked time, else the time it went out, so
 * looking back shows everything that posted. Never on today or later.
 */
function unslottedPosted<P extends BoardPost>(posts: readonly P[], nyDate: string, day: number, dayCards: readonly BoardCard<P>[]): BoardCard<P>[] {
  const shown = new Set(dayCards.map((c) => c.booked?.id).filter(Boolean));
  const out: BoardCard<P>[] = [];
  for (const p of posts) {
    if (p.status !== 'published' || p.nyDate !== nyDate || shown.has(p.id)) continue;
    const parsed = p.slot ? parseSlotId(p.slot.id) : null;
    const at = p.postedAt ? new Date(p.postedAt) : null;
    const startMinute = parsed?.startMinute ?? (at && !Number.isNaN(at.getTime()) ? Math.floor(nyMinuteOf(at) / 15) * 15 : null);
    if (startMinute == null) continue;
    out.push({
      key: `${day}|posted|${p.id}`,
      day,
      vertical: p.vertical,
      series: parsed?.series ?? null,
      startMinute,
      feedMode: null,
      origin: 'override',
      booked: p,
      status: 'posted',
      statusText: STATUS_TEXT.posted,
      locked: true,
      overCap: false,
      outsideUsual: !isUsual(p.vertical, startMinute),
      mine: false,
    });
  }
  return out;
}

/**
 * The slot's details line when its post was booked later than [slot, slot + 15]:
 * a Main-feed post pushed past another feed post's 30 minutes (book.ts), or a
 * retry. Null when the post goes out inside the slot's drift, or has posted.
 */
export function laterNote(card: Pick<BoardCard<BoardPost>, 'vertical' | 'feedMode' | 'startMinute' | 'booked'>): string | null {
  const b = card.booked;
  if (!b?.publishAt || b.status === 'published') return null;
  const at = new Date(b.publishAt);
  if (Number.isNaN(at.getTime()) || nyDateOf(at) !== b.nyDate) return null;
  const minute = nyMinuteOf(at);
  if (minute <= card.startMinute + DRIFT) return null;
  return isFeedSlot(card)
    ? `Posts at ${clockLabel(minute)}, later than the slot, to keep ${FEED_GAP} minutes from another feed post.`
    : `Posts at ${clockLabel(minute)}, later than the slot.`;
}

/* ── Time and y ────────────────────────────────────────────────────────── */

/** The axis runs 8 AM to 9 PM. */
const SPAN = DAY_END - DAY_START;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Y (0..height) for a minute of the day, held to 8 AM–9 PM; the inverse of minuteForY. */
export const yForMinute = (minute: number, height: number): number => ((clamp(minute, DAY_START, DAY_END) - DAY_START) / SPAN) * height;

/** The raw minute at a y; the caller snaps it (snapMinute). */
export const minuteForY = (y: number, height: number): number => DAY_START + (clamp(y, 0, height) / height) * SPAN;

/**
 * How tall a card is, in minutes of the axis: a one-line chip a bit taller
 * than its 15-minute posting drift. The drawn card is 2px shorter, so cards
 * one card apart keep a hairline gap.
 */
export const CARD_MINUTES = 30;

/** A card's height in y (0..height) units, gap included. */
export const cardHeight = (height: number): number => (CARD_MINUTES / SPAN) * height;

/**
 * Crowded cards stack full width (ruling R27). On each day, in start order
 * (then key order, so two Stories at one minute stay put), a card's drawn top
 * is the larger of its true y and the previous card's top plus one card
 * height (the previous card's bottom plus the 2px gap). A pushed card pushes
 * later ones, and a stack may run past its true times. Only the drawn y moves:
 * each card keeps its real minute for its label, drag and every rule.
 */
export function stackOffsets(cards: readonly Pick<BoardCard, 'key' | 'day' | 'startMinute'>[], height: number): Map<string, number> {
  const out = new Map<string, number>();
  const h = cardHeight(height);
  const byDay = new Map<number, Array<Pick<BoardCard, 'key' | 'day' | 'startMinute'>>>();
  for (const c of cards) (byDay.get(c.day) ?? byDay.set(c.day, []).get(c.day)!).push(c);
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startMinute - b.startMinute || a.key.localeCompare(b.key));
    let next = -Infinity;
    for (const c of list) {
      const top = Math.max(yForMinute(c.startMinute, height), next);
      out.set(c.key, top);
      next = top + h;
    }
  }
  return out;
}
