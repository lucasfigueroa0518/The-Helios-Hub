import { MAX_CAP, TYPE_MAX_CAP } from '@/lib/content-type/caps';
import type { Vertical } from '@/lib/social-hub/types';

/**
 * One entry per content type: everything that differs between types and can be written down as data. The shared
 * page, the settings drawer, the pool and the night workers read it, so a type is described in one place and a new
 * Vertical fails the type check until it has an entry here. No server imports, so workers and client code can both use it.
 *
 * What cannot be data (the generate buttons, a type's extra settings section) lives in
 * components/content-type/type-parts.tsx, keyed the same way.
 */

/**
 * The pool screen's per-type settings (pool UI contract 2026-11-15 §2). Everything else about the pool screen is
 * fixed by the standard. Every type's pool is on the shared queue (lib/social-hub/queue.ts), so pin, drag and archive are on for all.
 */
export type PoolConfig = {
  /** What one entry is called: { one: 'topic', many: 'topics' }. */
  noun: { one: string; many: string };
  /** The number column: score (2 decimals), rank (1, 2, 3), or none. List order: score and rank best first, newest by createdAt. */
  order: 'score' | 'rank' | 'newest';
  /** Which buttons a row offers. */
  moves: { pin: boolean; drag: boolean; archive: boolean; make: boolean };
};

/** Pin, hold-and-drag and Archive, with or without Make it (every pool is on the live queue, Tommy 2026-11-16). */
const liveMoves = (make: boolean): PoolConfig['moves'] => ({ pin: true, drag: true, archive: true, make });

/** The words of the Generate switch in the settings drawer. */
export type GenerateCopy = { label: string; confirm: string; hint: string };

export type TypeConfig = {
  /** The page title. */
  title: string;
  /** The sentence under "The bench"; null where the type has its own page. */
  benchNote: string | null;
  /** The most slots a day the Calendar allows this type (D20). */
  maxCap: number;
  /** Whether the pool has a "Seed an idea" path. */
  seedable: boolean;
  /** What a post of this type is called in settings sentences ("<noun> are scheduled…"). */
  postsNoun: string;
  /** The settings switch's words when the type's generate differs from "every morning"; null = the default, built from `postsNoun`. */
  generate: GenerateCopy | null;
  /** The fewest posts a day the legacy (no calendar) stepper goes down to. */
  perDayMin: number;
  /** The daily limit counts per series, not for the whole type. */
  capPerSeries: boolean;
  /** The pool is one week's ranked list (pin or exclude, then rebuild the post), not a rolling list of ideas. */
  weekPool: boolean;
  /** What the pool's groups are called (the filter row above the bench). */
  groupNoun: 'series' | 'cities';
  /** A drag in the bench needs a group picked first (each series is its own queue). */
  dragNeedsGroup: boolean;
  /** The pool screen's settings: noun, number column, row buttons. */
  pool: PoolConfig;
  /**
   * Evergreen (made ahead; an idea or made post keeps) or time-sensitive (made the day it posts; a made post is stale
   * after its day). The one tag the slot ring, the pool and the Calendar read, through pool-rules.ts poolFreshness
   * (slotting 2026-11-29). tests/content-type-freshness.test.ts keeps it in step with lead days (lib/social-hub/lead.ts).
   */
  freshness: 'evergreen' | 'time_sensitive';
  /**
   * Real or AI? only: its Stories' last reveal carries the web game's call to action (GAME_CTA, the website's
   * HUB-HANDOFF §5). Off by default; Lucas turns it on the day the game launches on the website. Read when a set is built.
   */
  gameCta?: boolean;
};

/** slots/write.ts writeCaps takes 0–10. */
/** The numbers live in caps.ts (the Calendar's browser code reads them there). */
export const DEFAULT_MAX_CAP = MAX_CAP;

/** The types a settings drawer, a live switch and a run list exist for (Text on Screen's posting settings included). */
export type ContentTypeId = Vertical;

/** The types ContentTypePage draws (Text on Screen has its own app page). */
export type PageVertical = Exclude<Vertical, 'reels'>;

export const TYPE_CONFIG: Record<Vertical, TypeConfig> = {
  reels: {
    title: 'Text on Screen',
    benchNote: null,
    maxCap: TYPE_MAX_CAP.reels,
    seedable: true,
    postsNoun: 'reels',
    generate: null,
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'idea', many: 'ideas' }, order: 'score', moves: liveMoves(false) },
  },
  explainers: {
    title: 'Explainers',
    benchNote: 'Topics waiting to be rendered, best score first. Generate renders one reel. Hold and drag any topic to move it.',
    maxCap: TYPE_MAX_CAP.explainers,
    seedable: true,
    postsNoun: 'explainers',
    generate: null,
    perDayMin: 1,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'topic', many: 'topics' }, order: 'score', moves: liveMoves(true) },
  },
  carousels: {
    title: 'Carousels',
    benchNote: 'Stories the 3:00 AM run shortlisted, best first. The top two become carousels. Hold and drag any story to move it.',
    maxCap: TYPE_MAX_CAP.carousels,
    seedable: true,
    postsNoun: 'carousels',
    generate: null,
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'time_sensitive',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'story', many: 'stories' }, order: 'score', moves: liveMoves(false) },
  },
  // The Stories-format types (SS-1): one Stories engine, one series each, so no series tabs and a plain daily limit.
  stories: {
    title: 'Morning Download',
    benchNote: 'Ideas drawn from the other pools: the morning’s news, ranked by the news score. Hold and drag an idea to move it.',
    maxCap: TYPE_MAX_CAP.stories, // Morning Download keeps its two-a-day slots (R25); only Trivia and Real or AI? post once a day
    seedable: true,
    postsNoun: 'Morning Download sets',
    generate: null,
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'time_sensitive',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'idea', many: 'ideas' }, order: 'score', moves: liveMoves(false) },
  },
  ai_trivia: {
    title: 'Are you smarter than AI?',
    benchNote: 'The questions written for “Are you smarter than AI?”. Hold and drag a question to move it.',
    maxCap: TYPE_MAX_CAP.ai_trivia, // SS-24: a Stories-format type posts at most once a day
    seedable: true,
    postsNoun: 'Are you smarter than AI? sets',
    generate: {
      label: 'Generate on its days',
      confirm: 'Make “Are you smarter than AI?” sets on their days, two days ahead? Each set makes live model and web calls (up to its daily cap).',
      hint: 'Makes a set two days before each of its days, so there is a full day to review it.',
    },
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'question', many: 'questions' }, order: 'score', moves: liveMoves(false) },
  },
  real_or_ai: {
    title: 'Real or AI?',
    benchNote: 'Rounds of a real photo and an AI image, from the pool the engine screens. Hold and drag a round to move it.',
    maxCap: TYPE_MAX_CAP.real_or_ai, // SS-24: a Stories-format type posts at most once a day
    seedable: true,
    postsNoun: 'Real or AI? sets',
    generate: {
      label: 'Generate on its days',
      confirm: 'Make “Real or AI?” sets on their days, two days ahead? Each set makes live model and image calls (up to its daily cap).',
      hint: 'Makes a set two days before each of its days, so there is a full day to review it.',
    },
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'round', many: 'rounds' }, order: 'score', moves: liveMoves(false) },
    gameCta: true, // on since 2026-11-30: the web game went live that day
  },
  // Last Few Days runs once a day; its night picks stories in queue order (pins first, then drag order; Tommy, 2026-11-16).
  last_few_days: {
    title: 'Last Few Days',
    benchNote:
      'The latest run’s queue: the stories in its post, the ones it dropped and why, and what was next in line. Major headlines lead; Text on Screen ideas fill the rest.',
    maxCap: TYPE_MAX_CAP.last_few_days,
    seedable: true,
    postsNoun: 'Last Few Days posts',
    generate: {
      label: 'Generate on its days',
      confirm: 'Make Last Few Days posts on Tuesdays and Fridays at 3:00 AM? Each run makes live model and web calls (up to the run cap).',
      hint: 'Makes a Last Few Days post at 3:00 AM on its days (Tuesday and Friday), in place of that day’s carousel run.',
    },
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'time_sensitive',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'story', many: 'stories' }, order: 'rank', moves: liveMoves(false) },
  },
  // At most twice a day (Miami and Boston, AE-29). No seed path yet (decided 2026-11-02: not built).
  ai_events: {
    title: 'AI Events This Week',
    benchNote:
      'The week’s ranked events, city by city: each city’s top 10 is badged on the site and the post teases from it. Gated and excluded events stay listed with the reason. Open a row to see where its score comes from.',
    maxCap: TYPE_MAX_CAP.ai_events,
    seedable: false,
    postsNoun: 'AI Events posts',
    generate: {
      label: 'Generate on Sundays',
      confirm: 'Make the AI Events posts every Sunday at 9:30 AM? Each run ranks the coming week’s events with live Jev calls (about $0.02, up to the run cap). No Claude calls.',
      hint: 'Ranks the coming week’s events and renders a carousel each for Miami and Boston at 9:30 AM on Sundays, for the calendar’s AI Events Miami and AI Events Boston slots. Every post waits for your approval.',
    },
    perDayMin: 0,
    capPerSeries: false,
    weekPool: true,
    freshness: 'time_sensitive',
    groupNoun: 'cities',
    dragNeedsGroup: false,
    pool: { noun: { one: 'event', many: 'events' }, order: 'rank', moves: liveMoves(false) },
  },
  field_notes: {
    title: 'Field Notes',
    benchNote:
      'Tips waiting for a post, newest first: from vendor docs, GitHub, Hacker News, RSS and the ones you seed. Generate picks one, pairs it with photos from the pool and renders the carousel. A tip that already made a post shows that post.',
    maxCap: TYPE_MAX_CAP.field_notes,
    seedable: true,
    postsNoun: 'Field Notes posts',
    generate: {
      label: 'Generate on its days',
      confirm:
        'Make a Field Notes post at 2:00 AM on its days? Each run writes one post with live Claude and Jev calls (up to the run cap, $0.50 by default). It waits for your approval.',
      hint: 'Picks the next tip and renders the carousel at 2:00 AM on its days (one or two a week), for the 2:30–3:30 PM slot. Every post waits for your approval.',
    },
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'tip', many: 'tips' }, order: 'score', moves: liveMoves(true) },
  },
  // Pitches come from nightly development sessions (10 PM, while the pool is short) and from the one box; the night makes up to three a day.
  reel_ai_drama: {
    title: 'AI Drama Reels',
    benchNote: 'Story pitches waiting to be made, best rank first. Make it produces one reel. Hold and drag any pitch to move it.',
    maxCap: TYPE_MAX_CAP.reel_ai_drama,
    seedable: true,
    postsNoun: 'AI Drama reels',
    generate: {
      label: 'Generate every night',
      confirm:
        'Make AI Drama reels every night at 12:00 AM for the day’s slots, and refill the pitch pool at 10 PM while it runs short? Each makes live model, search, voice and video calls, up to the daily render and spend caps.',
      hint: 'At 12:00 AM the night makes the best pitches for the day’s slots; at 10 PM a development session refills the pitch pool while fewer than five pitches wait. Every reel waits for your approval.',
    },
    perDayMin: 1,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'pitch', many: 'pitches' }, order: 'rank', moves: liveMoves(true) },
  },
  // Wild Card (planning/Wild Card/hub-wiring.md): the night keeps a stock of about 10 made posts, at most 3 a night;
  // ideas compete in a ranked pool of 20; every post waits for approval; approved posts fill the slots in pool order.
  wild_card: {
    title: 'Wild Card',
    benchNote: 'Ideas waiting to be made, best rank first, with the posts already made and their state. Make it makes one post now. Hold and drag any idea to move it.',
    maxCap: TYPE_MAX_CAP.wild_card,
    seedable: true,
    postsNoun: 'Wild Card posts',
    generate: {
      label: 'Generate every night',
      confirm:
        'Make Wild Card posts every night at 1:00 AM to keep about 10 made posts in stock? Each night makes at most three, with live model and search calls, up to $7 a night. Every post waits for your approval.',
      hint: 'At 1:00 AM the night re-ranks the idea pool and makes the best ideas until about 10 posts are in stock, at most three a night. Every post waits for your approval.',
    },
    perDayMin: 0,
    capPerSeries: false,
    weekPool: false,
    freshness: 'evergreen',
    groupNoun: 'series',
    dragNeedsGroup: false,
    pool: { noun: { one: 'idea', many: 'ideas' }, order: 'rank', moves: liveMoves(true) },
  },
};

/** The config for a type id given as a plain string (a posting-settings `type`); undefined for an id that is not a type. */
export const configFor = (type: string): TypeConfig | undefined => (Object.prototype.hasOwnProperty.call(TYPE_CONFIG, type) ? TYPE_CONFIG[type as Vertical] : undefined);

/** The Generate switch's words: the type's own, or the default for a type that makes its posts every morning. */
export function generateCopy(type: Vertical): GenerateCopy {
  const c = TYPE_CONFIG[type];
  return (
    c.generate ?? {
      label: 'Generate every morning',
      confirm: `Make ${c.postsNoun} every morning? Each run makes live model and web calls.`,
      hint: `Makes ${c.postsNoun} every morning to fill the day's quota.`,
    }
  );
}
