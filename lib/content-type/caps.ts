import type { Vertical } from '@/lib/social-hub/types';

/**
 * Each type's fixed maximum slots a day (D20; was the daily limit's bound). The numbers live here, not in
 * lib/content-type/config.ts, so the Calendar's browser code reads them without shipping every type's settings copy;
 * config.ts reads its maxCap from this table. The type page's control (components/content-type/TypeControls.tsx)
 * and the write check (posting.ts) share one value.
 * slots/write.ts writeCaps takes 0–10; Last Few Days runs once a day; AI Events at most twice (Miami and Boston, AE-29);
 * AI Drama Reels at most three (each is a costly production job).
 */
export const MAX_CAP = 10;

export const TYPE_MAX_CAP: Record<Vertical, number> = {
  reels: MAX_CAP,
  explainers: MAX_CAP,
  carousels: MAX_CAP,
  stories: MAX_CAP, // Morning Download keeps its two-a-day slots (R25); only Trivia and Real or AI? post once a day
  ai_trivia: 1, // SS-24: a Stories-format type posts at most once a day
  real_or_ai: 1, // SS-24
  last_few_days: 1,
  ai_events: 2,
  field_notes: 1,
  reel_ai_drama: 3,
  wild_card: 1,
};

/** A type's own limit; an unknown id gets the default. */
export const maxCapFor = (type: string): number =>
  Object.prototype.hasOwnProperty.call(TYPE_MAX_CAP, type) ? TYPE_MAX_CAP[type as Vertical] : MAX_CAP;
