/**
 * Resource Tracker (planning/Resource Tracker/PLAN.md): one view per public resource on heliosgroup.ai.
 * These are the JSON shapes the two API routes return and the page draws.
 */

export const TRACKER_RANGES = ['14d', '30d', '90d', 'all'] as const;
export type TrackerRange = (typeof TRACKER_RANGES)[number];

export function parseRange(value: string | null | undefined): TrackerRange {
  return (TRACKER_RANGES as readonly string[]).includes(value ?? '') ? (value as TrackerRange) : '30d';
}

/** Page views on the resource's page (Vercel Web Analytics), or null when analytics is not configured or failed. */
export type ViewsByDay = Record<string, number> | null;

/* ── Networking calendar ─────────────────────────────────────────────── */

export type CalendarDay = { date: string; clicks: number; visitors: number | null };
export type CalendarEventRow = { id: string; title: string; metro: string; start: string; clicks: number };
export type CalendarStats = {
  range: TrackerRange;
  from: string;
  to: string;
  /** The first counted click ever (tracking starts at deploy), or null before any. */
  trackingSince: string | null;
  totals: { clicks: number; visitors: number | null; eventsClicked: number; botHits: number };
  days: CalendarDay[];
  topEvents: CalendarEventRow[];
  metros: { metro: string; clicks: number }[];
  viewsNote: string | null;
};

/* ── The two daily games ─────────────────────────────────────────────── */

/** `stai` = "Are you smarter than AI?" (a model answers too); `roa` = "Real or AI?" (no opponent: a win is a perfect 5/5). */
export type GameKey = 'stai' | 'roa';
export const GAME_KEYS: readonly GameKey[] = ['stai', 'roa'];
export const GAME_TITLE: Record<GameKey, string> = { stai: 'Are you smarter than AI?', roa: 'Real or AI?' };

export function parseGame(value: string | null | undefined): GameKey | 'both' {
  return value === 'stai' || value === 'roa' ? value : 'both';
}

export type GameDayRow = {
  dayNumber: number;
  date: string;
  /** Visitors to the game page that day (Vercel), when available. */
  visitors: number | null;
  started: number;
  /** Finished daily plays: the day's players. */
  players: number;
  newPlayers: number;
  returningPlayers: number;
  avgScore: number | null;
  avgPoints: number | null;
  aiScore: number | null;
  aiPoints: number | null;
  /** Players who beat the AI (on points when both have points, else on correct answers); always 0 for `roa`. */
  beatAi: number;
  /** Finished games with all 5 right. */
  perfect: number;
};

export type TopPlayer = {
  key: string;
  name: string;
  saved: boolean;
  games: number;
  avgScore: number;
  /** Games won: beat the AI (`stai`) or a perfect 5/5 (`roa`). */
  wins: number;
  lastDay: number;
  /** Day number → that day's correct answers (0–5) and whether it was a win. */
  byDay: Record<number, { score: number; win: boolean }>;
};

export type GameQuestionRow = {
  position: number;
  question: string;
  options: { letter: string; text: string }[];
  correct: string;
  aiPicked: string;
  aiRight: boolean;
  answers: number;
  right: number;
  timeouts: number;
  medianSeconds: number | null;
};

/** One "Real or AI?" picture and how players did on it. `calledAi` = answers that said AI. */
export type GameImageRow = {
  position: number;
  url: string;
  truth: 'real' | 'ai';
  answers: number;
  right: number;
  calledAi: number;
  timeouts: number;
  medianSeconds: number | null;
};

export type GameStats = {
  game: GameKey;
  range: TrackerRange;
  configured: boolean;
  error: string | null;
  days: GameDayRow[];
  topPlayers: TopPlayer[];
  /** Day number → its five questions with how players did. */
  questions: Record<number, GameQuestionRow[]>;
  /** `roa` only: day number → its five pictures with how players did. */
  images: Record<number, GameImageRow[]>;
  totals: {
    players: number;
    plays: number;
    finishRate: number | null;
    returningShare: number | null;
    beatAiShare: number | null;
    perfectShare: number | null;
    avgScore: number | null;
    /** `roa` only: right answers on real photos and on AI images, over every answer in the range. */
    realRight?: number | null;
    aiRight?: number | null;
  };
  viewsNote: string | null;
};

/** Both games together (the overview): unique players across both, and how many played both. */
export type GamesOverview = { range: TrackerRange; configured: boolean; error: string | null; stai: GameStats; roa: GameStats; players: number; playedBoth: number };
