/** AI Events This Week constants shared by the worker, the scheduler and the hub (plan M4, AE-08). Imports types only. */
import type { PostingWindow } from '@/lib/instagram/window';
import type { SpineVertical } from '@/lib/social-hub/spine';
import type { FeedVertical as SlotFeedVertical } from '@/lib/social-hub/slots/scheduler';

/** The spine vertical (AE-01). */
export const AI_EVENTS_VERTICAL = 'ai_events' as const;

/** The same id, typed for the spine and slot helpers (SpineVertical, the slot scheduler's FeedVertical). */
export const AI_EVENTS_SPINE_VERTICAL: SpineVertical = AI_EVENTS_VERTICAL;
export const AI_EVENTS_SLOT_VERTICAL: SlotFeedVertical = AI_EVENTS_VERTICAL;

/** Sunday (0 = Sunday), used when ai_events.settings has no usable `days` row (AE-08). */
export const DEFAULT_AI_EVENTS_DAYS: readonly number[] = [0];

/** The run cap when ai_events.settings has no `run_cap_usd` row (plan M2 step 6: expected about $0.02 a week). */
export const DEFAULT_AI_EVENTS_RUN_CAP_USD = 0.5;

/**
 * The ranking and render clock: Sunday 5:30 AM New York (AE-08; 12:00 PM before 2026-11-28, 9:30 AM until 2026-12-06,
 * Tommy: the posts must wait for approval from early morning, not from 9:30 with the Miami slot at 12:00 PM; live Sunday
 * slots: Miami 12:00 PM, Boston 2:30 PM). The networking ingest runs at 5:00 AM (lib/networking/schedule.ts) and is done
 * in about 5 minutes.
 */
export const AI_EVENTS_RUN_HOUR_LOCAL = 5;
export const AI_EVENTS_RUN_MINUTE_LOCAL = 30;
/** The clock's time for copy ("5:30 AM"). */
export const AI_EVENTS_RUN_LABEL = '5:30 AM';

/** Miami's posting window, on its days: 6:00–7:00 PM New York (AE-08, AE-29). */
export const AI_EVENTS_SLOT = 'evening';
export const AI_EVENTS_WINDOW: PostingWindow = { id: AI_EVENTS_SLOT, label: '6:00–7:00 PM', startMinute: 18 * 60, endMinute: 19 * 60 };
/** Boston's posting window, an hour later: 7:00–8:00 PM New York (AE-29). */
export const AI_EVENTS_NIGHT_SLOT = 'night';
export const AI_EVENTS_NIGHT_WINDOW: PostingWindow = { id: AI_EVENTS_NIGHT_SLOT, label: '7:00–8:00 PM', startMinute: 19 * 60, endMinute: 20 * 60 };

/** The cities that get a weekly post, in posting order (AE-29). NYC and SF are ranked for the site only. */
export const AI_EVENTS_POST_METROS = ['miami', 'boston'] as const;
export type AiEventsPostMetro = (typeof AI_EVENTS_POST_METROS)[number];

/**
 * Facebook Places IDs Instagram's Graph API `location_id` takes (AE-34). Wikidata P1997; Facebook
 * redirects them to "Things to do in Miami, Florida" and "… Boston, Massachusetts".
 */
export const AI_EVENTS_IG_LOCATION_ID: Record<AiEventsPostMetro, string> = {
  miami: '110148382341970',
  boston: '106003956105810',
};

export function igLocationIdFor(metro: string | null | undefined): string | undefined {
  return metro === 'miami' || metro === 'boston' ? AI_EVENTS_IG_LOCATION_ID[metro] : undefined;
}

/** Each post city's window (legacy mode; template mode books the calendar's AI Events slots in order). */
export const AI_EVENTS_WINDOW_FOR: Record<AiEventsPostMetro, PostingWindow> = { miami: AI_EVENTS_WINDOW, boston: AI_EVENTS_NIGHT_WINDOW };

/**
 * Template mode (meeting 2026-11-28): a day's AI Events slots in time order belong to the post cities in posting
 * order, so the earlier slot is Miami's and the later Boston's. A day with one slot has Miami's only. The scheduler,
 * the week board's card names and the day's count all use this one rule.
 */
export function aiEventsCityAt(index: number): AiEventsPostMetro | null {
  return AI_EVENTS_POST_METROS[index] ?? null;
}

/** "Miami", "Boston": a post city's name on the calendar ("AI Events Miami"). */
export const AI_EVENTS_CITY_NAME: Record<AiEventsPostMetro, string> = { miami: 'Miami', boston: 'Boston' };

/** A post's city from its `metro` column: Boston is Boston; Miami, or an old four-city post with none, is Miami. */
export const postCityOf = (metro: string | null | undefined): AiEventsPostMetro => (metro === 'boston' ? 'boston' : 'miami');

/** Storage prefix for the slide JPEGs (lib/social/overnight/slides.ts storeSlideJpegs). */
export const AI_EVENTS_SLIDE_PREFIX = 'ai-events';

// No run time limit: long runs are normal and never failed for length (lib/content-runs/hang-guard.ts; CI decision 2026-11-10).

/** A due slot later than this is cancelled, not posted late (the Last Few Days rule). */
export const AI_EVENTS_MISSED_AFTER_MINUTES = 60;
