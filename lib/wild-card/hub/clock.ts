/**
 * The Wild Card worker's clock and claim logic (hub-contract.md §E, hub-wiring.md decisions 14 and 17), kept pure so
 * tests drive it with a stub database and a stub engine. scripts/wild_card_worker.ts wires the real ones.
 *
 * One tick: claim one queued click (a revise, then a "Make it", then a seed: a person is waiting on each) and run it;
 * with nothing queued, run the night when it is due. One job at a time: the tick awaits the job it started, and the
 * loop starts the next tick only after it. The night runs once per New York date, from `night_hour_ny` (1:00 AM)
 * through the catch-up window, only while `auto_run` is on; the night's `runs` row is the once-a-date guard, so a
 * restart, a second worker or a failed night never runs that date again.
 */
import type { RunKind, WildCardRunRow, WildCardSeedRow, WildCardSettings } from '@/lib/wild-card/db/types';
import { createSpendTally, type SpendTally } from '@/lib/wild-card/trend/llm';

/** How often the worker looks for queued work. */
export const POLL_MS = 60_000;
/**
 * Hours after `night_hour_ny` in which the night may still start (a worker that was down at 1:00 catches up until
 * 5:59). Past it the date is missed rather than run mid-day: turning Generate on in the afternoon spends nothing
 * until the next night.
 */
export const NIGHT_WINDOW_HOURS = 5;
/**
 * How often an idle worker runs the slot fill (lib/wild-card/hub/schedule.ts fillWildCardSlots): approved posts take
 * open Wild Card slots that appear later (a slot added on the calendar, Paused → Approval, a slot that passed).
 */
export const FILL_EVERY_MS = 15 * 60_000;

/** Whether the worker runs the slot fill now: after any job (it may have changed the stock), else every FILL_EVERY_MS. */
export function fillDue(lastFillMs: number | null, nowMs: number, ranJob: boolean): boolean {
  return ranJob || lastFillMs === null || nowMs - lastFillMs >= FILL_EVERY_MS;
}

/** Queued run kinds, in claim order (seeds come after them, from their own table). */
export const RUN_CLAIM_ORDER: readonly RunKind[] = ['revise', 'make_now'];

const NY = 'America/New_York';

/** The New York calendar date, YYYY-MM-DD (DST-safe: Intl applies the zone's offset at that instant). */
export function nyDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** The New York wall-clock hour, 0–23. */
export function nyHour(at: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: NY, hour: '2-digit', hour12: false }).format(at)) % 24;
}

/** The calendar day before an ISO date (plain date arithmetic, no zone). */
export function dayBefore(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export type NightWindow = { open: boolean; nightDate: string };

/**
 * Whether `now` falls in the night's window, and which night it belongs to: the New York date on which the window
 * opened (a window that crosses midnight belongs to the date it started on).
 */
export function nightWindow(now: Date, nightHourNy: number): NightWindow {
  const hour = nyHour(now);
  const since = (hour - nightHourNy + 24) % 24;
  const today = nyDate(now);
  return { open: since < NIGHT_WINDOW_HOURS, nightDate: hour >= nightHourNy ? today : dayBefore(today) };
}

export type NightOutcome = { made: string[]; skipped: string | null; costUsd: number };
export type JobOutcome = { postId: string | null; costUsd: number };
export type RunFinish = { state: 'done' | 'failed' | 'skipped'; stopReason: string | null; made: number; costUsd: number; payload?: Record<string, unknown> };
export type SeedFinish = { state: 'done' | 'failed'; postId: string | null; costUsd: number; error: string | null };

/** What the tick needs from the database and the engine. The worker wires the real ones; tests pass stubs. */
export interface WorkerDeps {
  readSettings(): Promise<WildCardSettings>;
  /** Claims the oldest queued run of these kinds (state → running), or null. */
  claimRun(kinds: RunKind[]): Promise<WildCardRunRow | null>;
  /** Claims the oldest queued seed (state → running), or null. */
  claimSeed(): Promise<WildCardSeedRow | null>;
  /** Records tonight's run (kind 'night', running) unless a night row of any state already holds this date; null then. */
  startNight(nightDate: string): Promise<{ id: string } | null>;
  finishRun(id: string, finish: RunFinish): Promise<void>;
  finishSeed(id: string, finish: SeedFinish): Promise<void>;
  /** Each job gets a fresh tally; a job that throws is recorded with what the tally shows it spent. */
  runNight(o: { now: Date; settings: WildCardSettings; runId: string; tally: SpendTally }): Promise<NightOutcome>;
  runSeed(o: { seed: WildCardSeedRow; settings: WildCardSettings; tally: SpendTally }): Promise<JobOutcome>;
  makeNow(o: { run: WildCardRunRow; settings: WildCardSettings; tally: SpendTally }): Promise<JobOutcome>;
  revise(o: { run: WildCardRunRow; settings: WildCardSettings; tally: SpendTally }): Promise<{ costUsd: number }>;
  /** One line per job. */
  log(message: string, fields: Record<string, unknown>): void;
}

export type TickResult =
  | { job: 'none'; reason: string }
  | { job: 'night' | 'seed' | 'make_now' | 'revise'; id: string; state: 'done' | 'failed' | 'skipped' };

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Runs at most one job. The caller loops; SIGTERM stops the loop between ticks, never inside one. */
export async function workerTick(deps: WorkerDeps, now: Date, clock: () => number = Date.now): Promise<TickResult> {
  const settings = await deps.readSettings();

  for (const kind of RUN_CLAIM_ORDER) {
    const run = await deps.claimRun([kind]);
    if (run) return runClaimed(deps, run, settings, clock);
  }
  const seed = await deps.claimSeed();
  if (seed) return runSeed(deps, seed, settings, clock);

  if (!settings.autoRun) return { job: 'none', reason: 'auto_run_off' };
  const window = nightWindow(now, settings.nightHourNy);
  if (!window.open) return { job: 'none', reason: 'not_night' };
  const night = await deps.startNight(window.nightDate);
  if (!night) return { job: 'none', reason: 'night_already_ran' };
  return runNight(deps, night.id, window.nightDate, now, settings, clock);
}

async function runNight(deps: WorkerDeps, id: string, nightDate: string, now: Date, settings: WildCardSettings, clock: () => number): Promise<TickResult> {
  const started = clock();
  const tally = createSpendTally();
  try {
    const out = await deps.runNight({ now, settings, runId: id, tally });
    const state = out.made.length === 0 && out.skipped ? 'skipped' : 'done';
    await deps.finishRun(id, { state, stopReason: out.skipped, made: out.made.length, costUsd: out.costUsd, payload: { nyDate: nightDate, postIds: out.made } });
    deps.log('job', { kind: 'night', id, nightDate, state, made: out.made.length, stopReason: out.skipped, costUsd: out.costUsd, ms: clock() - started });
    return { job: 'night', id, state };
  } catch (error) {
    await deps.finishRun(id, { state: 'failed', stopReason: errorText(error).slice(0, 2000), made: 0, costUsd: tally.costUsd, payload: { nyDate: nightDate } });
    deps.log('job', { kind: 'night', id, nightDate, state: 'failed', error: errorText(error), costUsd: tally.costUsd, ms: clock() - started });
    return { job: 'night', id, state: 'failed' };
  }
}

async function runClaimed(deps: WorkerDeps, run: WildCardRunRow, settings: WildCardSettings, clock: () => number): Promise<TickResult> {
  const started = clock();
  const kind = run.kind === 'revise' ? 'revise' : 'make_now';
  const tally = createSpendTally();
  try {
    let postId: string | null = null;
    let costUsd: number;
    if (kind === 'revise') ({ costUsd } = await deps.revise({ run, settings, tally }));
    else ({ postId, costUsd } = await deps.makeNow({ run, settings, tally }));
    const made = postId ? 1 : 0;
    await deps.finishRun(run.id, { state: 'done', stopReason: null, made, costUsd, payload: { ...run.payload, ...(postId ? { postId } : {}) } });
    deps.log('job', { kind, id: run.id, ref: run.ref, state: 'done', postId, costUsd, ms: clock() - started });
    return { job: kind, id: run.id, state: 'done' };
  } catch (error) {
    await deps.finishRun(run.id, { state: 'failed', stopReason: errorText(error).slice(0, 2000), made: 0, costUsd: tally.costUsd });
    deps.log('job', { kind, id: run.id, ref: run.ref, state: 'failed', error: errorText(error), costUsd: tally.costUsd, ms: clock() - started });
    return { job: kind, id: run.id, state: 'failed' };
  }
}

async function runSeed(deps: WorkerDeps, seed: WildCardSeedRow, settings: WildCardSettings, clock: () => number): Promise<TickResult> {
  const started = clock();
  const tally = createSpendTally();
  try {
    const out = await deps.runSeed({ seed, settings, tally });
    await deps.finishSeed(seed.id, { state: 'done', postId: out.postId, costUsd: out.costUsd, error: null });
    deps.log('job', { kind: 'seed', id: seed.id, state: 'done', postId: out.postId, costUsd: out.costUsd, ms: clock() - started });
    return { job: 'seed', id: seed.id, state: 'done' };
  } catch (error) {
    await deps.finishSeed(seed.id, { state: 'failed', postId: null, costUsd: tally.costUsd, error: errorText(error).slice(0, 2000) });
    deps.log('job', { kind: 'seed', id: seed.id, state: 'failed', error: errorText(error), costUsd: tally.costUsd, ms: clock() - started });
    return { job: 'seed', id: seed.id, state: 'failed' };
  }
}

/** Waits `ms`, or less when `stopped()` turns true (checked every second), so an idle worker stops at once on SIGTERM. */
export async function idle(ms: number, stopped: () => boolean): Promise<void> {
  const until = Date.now() + ms;
  while (!stopped() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, Math.min(1_000, until - Date.now())));
}
