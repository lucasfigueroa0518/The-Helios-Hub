/**
 * The "Are you smarter than AI?" daily writer (series ai_trivia; PLAN.md Stage 5, AT-3, AT-7, AT-8, AT-11, AT-54 to AT-62):
 *
 *   calls      writer calls until the day has pooled DAILY_TARGET (10) new questions, at most MAX_WRITER_CALLS (4),
 *              and none once the unused bank holds TRIVIA_POOL_CAP (50): the game spends 5 a day and about a third
 *              of the questions it checks fail, so the bank grows on a normal day (2026-11-22). A person's top-up
 *              (scripts/stories/trivia-fill-bank.ts) passes a larger target and call limit.
 *   cells      CELLS_PER_CALL (10) open cells, weighted toward cells with fewer questions (cells.ts);
 *              the second call never gets a cell the first was offered
 *   research   SS-33: in intake mode (consumer switch 'trivia'; stale or error → legacy), the pages the
 *              intake holds for order 'trivia' (research.ts); legacy: none. Read once for the day.
 *   writer     one trivia-write@6 call (Sonnet, settings.models.copy, ≤5 web searches) asked for
 *              QUESTIONS_PER_CALL (4); the material lists every question already written on each offered
 *              theme (repeats.ts) for the repeat rule; the research when there is any
 *   deposit    SS-30: every page the writer cited (URL, title, quoted line) goes into the central
 *              intake (research.ts); a failure is recorded and never stops the day
 *   validator  code (validate.ts), then the repeat check in code (repeats.ts) against every question written
 *              before and every one written earlier today; a failing question is dropped
 *   shorten    questions that broke only a length limit get one trivia-shorten@1 call (no search);
 *              the rewrite is validated and scored like any question, and dropped if it fails
 *   number     each valid question takes its cell's next number (at most QUESTIONS_PER_CALL a call)
 *   Jev        trivia-score@3 per question (tests 1–4 of quality.ts)
 *              No score gates (AT-62): tests 1 and 2 are required writing rules, not scores that archive.
 *   pool       score = mean of the writer's and Jev's scores on test 3 (AT-61); one stories.pool row
 *              per question (key trivia:<cellId>:<n>)
 *   spent      the cells the writer reported spent get one more report; the second retires the cell
 *   refill     the type's refill cap (`refill`, D14) is asked before each writer call
 *   cap        after the calls, the pool caps (capTriviaPool: TRIVIA_POOL_CAP unused, TRIVIA_SERVED_CAP served)
 *
 * Runs once per pool day (the record in stories.settings 'trivia_daily'); a
 * second call the same day does nothing unless forced. It is AI Trivia's pool refill (settings standard D16): it runs
 * in every state, held to the type's refill cap (`refill`, D14): no writer call starts once the cap is spent, and the
 * record says `capped`. Nothing in the
 * database is swept: the only rows read are the cell table, the pool and one
 * bounded window of the intake order's own stories.
 */
import type { StoriesDb } from '@/lib/stories/db';
import type { IntakeQuery } from '@/lib/intake/types';
import type { StoriesJev } from '@/lib/stories/jev';
import { capTriviaPool, poolDay, TRIVIA_POOL_CAP, unusedTriviaCount } from '@/lib/stories/pool';
import { material } from '@/lib/stories/prompts';
import type { StoriesSettings } from '@/lib/stories/settings';
import { writeStructured, type WriterCreate } from '@/lib/stories/writer';

import { claimQuestionNumber, ensureCells, openCellIds, reportSpent, sampleOpenCells } from './cells';
import { cellOf, type Cell } from './map';
import { TRIVIA_SEED, TRIVIA_SEED_SEARCHES, TRIVIA_SHORTEN, TRIVIA_WRITE, TRIVIA_WRITE_SEARCHES, type TriviaSeedMaterial, type TriviaShortenMaterial, type TriviaWriteItem, type TriviaWriteMaterial, type TriviaWriteOut } from './prompts';
import { TRIVIA_SCORE } from './questions';
import { poolKeyOf, SCORECARD_KEYS, TRIVIA_SERIES, triviaScore, type Scorecard, type TriviaPoolPayload, type TriviaQuestion } from './types';
import { validateQuestion } from './validate';
import { asAsked, askedItem, findRepeat, loadEarlier, onTheme, type Earlier } from './repeats';
import { citedSources, depositCitedSources, readTriviaResearch, type TriviaIntakeDeps, type TriviaResearchMode } from './research';

/**
 * Daily production (2026-11-22): the game plays GAME_SIZE (5) a day and about a third of the questions it fact-checks
 * fail, so a day aims for DAILY_TARGET new pooled questions, in calls of 10 cells asking for 4, at most MAX_WRITER_CALLS.
 */
export const DAILY_TARGET = 20;
export const MAX_WRITER_CALLS = 8;
export const CELLS_PER_CALL = 10;
export const QUESTIONS_PER_CALL = 4;
const RECORD_KEY = 'trivia_daily';
const cellTheme = (id: string) => cellOf(id)?.theme ?? null;

export type TriviaDailyDeps = {
  db: StoriesDb;
  jev: StoriesJev;
  write: WriterCreate;
  settings: StoriesSettings;
  now: Date;
  /** Cell sampling (tests pass a fixed one). */
  rand?: () => number;
  /** Run even if today's run is recorded (the day's record is added to, not replaced). */
  force?: boolean;
  /** A person's top-up: pool this many new questions in at most this many calls (the bank cap still stops it). */
  fill?: { target: number; maxCalls: number };
  /** The central intake (SS-30, SS-33): the db defaults to `db`, the reads and the deposit to the live ones. Tests stub them. */
  intake?: TriviaIntakeDeps;
  /** The refill cap (D14): asked before each writer call. Absent: no refill cap (the worker's daily and monthly caps still hold). */
  refill?: RefillBudget;
};

/** A refill's spend check (settings standard D14): whether one more paid step may start. */
export type RefillBudget = { capUsd: number; canSpend: () => Promise<boolean> };

export type TriviaDailyRecord = {
  day: string;
  at: string;
  offered: string[];
  pooled: Array<{ key: string; score: number }>;
  rejected: Array<{ cellId: string; problems: string[] }>;
  /** Cells whose question broke only a length limit and passed validation after one shortening try (AT-58). */
  shortened: string[];
  dropped: string[];
  /** Writer calls made, and the unused bank (pool questions no game day holds) before and after. */
  calls?: number;
  bank?: { before: number; after: number };
  /** AT-78: the cells the writer reported spent, and those retired by it. */
  spent: string[];
  retired: string[];
  /** SS-30/SS-33: the path the writer took, how many research items it got, and the deposit of its cited pages. */
  intake?: { mode: TriviaResearchMode; research: number; deposited: number; created: number; failed: number; depositError?: string };
  /** The refill cap stopped the day before its last writer call (D14). */
  capped?: boolean;
  error?: string;
};

export type TriviaDailyResult = { ran: false; reason: string } | ({ ran: true } & TriviaDailyRecord);

const jevScorecard = (answers: Record<string, unknown>): Scorecard => {
  const out = {} as Scorecard;
  for (const k of SCORECARD_KEYS) {
    const v = (answers[k] as { noul?: unknown } | undefined)?.noul;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`trivia-score: no answer for ${k}`);
    out[k] = Math.min(1, Math.max(0, v));
  }
  return out;
};

async function saveRecord(db: StoriesDb, rec: TriviaDailyRecord): Promise<void> {
  await db.query(
    `INSERT INTO stories.settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, 'worker', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [RECORD_KEY, JSON.stringify(rec)],
  );
}

export async function runTriviaDaily(deps: TriviaDailyDeps): Promise<TriviaDailyResult> {
  const { db, now } = deps;
  const day = poolDay(now);
  const { rows: last } = await db.query<{ value: Partial<TriviaDailyRecord> | null }>(`SELECT value FROM stories.settings WHERE key = $1`, [RECORD_KEY]);
  const prev = last[0]?.value?.day === day ? last[0].value : null;
  if (prev && !deps.force) return { ran: false, reason: `already ran for ${day}` };
  const rec: TriviaDailyRecord = { day, at: now.toISOString(), offered: [], pooled: [], rejected: [], shortened: [], dropped: [], spent: [], retired: [] };
  // A forced run the same day adds to the day's record (a top-up after the 3:00 run).
  if (prev) for (const k of ['offered', 'pooled', 'rejected', 'shortened', 'dropped', 'spent', 'retired'] as const) (rec[k] as unknown[]) = [...((prev[k] as unknown[] | undefined) ?? [])];
  const target = deps.fill?.target ?? DAILY_TARGET;
  const maxCalls = deps.fill?.maxCalls ?? MAX_WRITER_CALLS;
  try {
    await ensureCells(db);
    const iq: IntakeQuery = deps.intake?.query ?? db;
    const { mode, research } = await readTriviaResearch(iq, now, deps.intake);
    rec.intake = { mode, research: research.length, deposited: 0, created: 0, failed: 0 };
    // Cells used by a valid question in this run, every question written before it, and the ones this run pooled.
    const taken = new Set<string>();
    const earlier = await loadEarlier(db);
    const fresh: Earlier[] = [];
    const before = await unusedTriviaCount(db);
    let pooled = 0;
    let calls = 0;
    rec.calls = 0;
    rec.bank = { before, after: before };
    while (calls < maxCalls && pooled < target && before + pooled < TRIVIA_POOL_CAP) {
      if (deps.refill && !(await deps.refill.canSpend())) {
        rec.capped = true;
        break;
      }
      const cells = await sampleOpenCells(db, CELLS_PER_CALL, deps.rand, new Set(rec.offered));
      if (!cells.length) {
        if (!rec.offered.length) rec.error = 'no open cells';
        break;
      }
      rec.offered.push(...cells.map((c) => c.cellId));
      const had = rec.pooled.length;
      await writeTriviaBatch(deps, rec, { cells, research, iq, taken, earlier, fresh });
      pooled += rec.pooled.length - had;
      rec.calls = ++calls;
    }

    // The cap: the lowest go to the archive.
    rec.dropped.push(...(await capTriviaPool(db, now)));
    rec.bank = { before, after: await unusedTriviaCount(db) };
    return { ran: true, ...rec };
  } catch (err) {
    rec.error = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    // Recorded even on a failure, so a broken day is not retried (and paid for) on every worker pass.
    await saveRecord(db, rec).catch(() => undefined);
  }
}

/** The output budget of a seed's calls (one-box seeding v2): the ledger prices the writer's worst case at it. */
export const SEED_MAX_TOKENS = 4000;
/**
 * A seed's material lists at most this many questions per offered theme (the most recent), so its input stops growing
 * with the series' history. The repeat check in code (findRepeat) still reads every question ever written.
 */
export const SEED_ASKED_PER_THEME = 7; // 10 until 2026-12-07: 26 themes now (was 18), so the worst-case seed call stays under its cap

export type CallInput = {
  cells: Cell[];
  research: NonNullable<TriviaWriteMaterial['research']>;
  iq: IntakeQuery;
  taken: Set<string>;
  /** Every question written before this run (repeats.ts), and the ones this run has accepted so far. */
  earlier: Earlier[];
  fresh: Earlier[];
  /**
   * A person's one-box seed (one-box seeding v2). Absent on the daily path, which is unchanged. With `seed`: trivia-seed@1
   * with `topic` in the material, at most TRIVIA_SEED_SEARCHES searches and SEED_MAX_TOKENS output, `count` questions
   * (default QUESTIONS_PER_CALL), every pooled payload carries `seed: true`, and no cell is reported spent.
   */
  topic?: string;
  count?: number;
  seed?: boolean;
  /** Seed only: asked before the shortening call; false skips it (the length-only questions are rejected). */
  canShorten?: () => boolean;
  /** Seed only: called with the writer's exact system and user turn before the call; it throws to stop the call (the ledger). */
  beforeWrite?: (p: { system: string; user: string; tool: unknown }) => void;
};

/** The seed's cells, once each: themes and angles by their two-digit number, and the open cell ids (t<theme>a<angle>). */
function compactCells(cells: Cell[]): Pick<TriviaSeedMaterial, 'themes' | 'angles' | 'open_cells'> {
  const pad = (n: number) => String(n).padStart(2, '0');
  const sorted = [...cells].sort((a, b) => a.cellId.localeCompare(b.cellId));
  return {
    themes: Object.fromEntries(sorted.map((x) => [pad(x.theme), x.themeText])),
    angles: Object.fromEntries([...sorted].sort((a, b) => a.angle - b.angle).map((x) => [pad(x.angle), x.angleText])),
    open_cells: sorted.map((x) => x.cellId),
  };
}

/**
 * One writer call (AT-78): write, deposit, validate, shorten, number, score and pool its questions, then the spent report.
 * The daily run calls it per batch of cells; a one-box seed calls it once with `seed` set (see CallInput).
 */
export async function writeTriviaBatch(deps: TriviaDailyDeps, rec: TriviaDailyRecord, c: CallInput): Promise<void> {
  const { db, now } = deps;
  const day = rec.day;
  const perCall = c.count ?? QUESTIONS_PER_CALL;
  const prompt = c.seed ? TRIVIA_SEED : TRIVIA_WRITE;

  // 1. The writer; in intake mode its material carries the research the intake holds (SS-33). Each offered theme lists
  //    every question written on it, today's included (one fact, one question).
  const themes = [...new Map(c.cells.map((x) => [x.theme, x.themeText])).entries()];
  const asked = themes.map(([theme, text]) => {
    const all = [...onTheme(c.earlier, theme), ...onTheme(c.fresh, theme)];
    return { theme: text, questions: asAsked(c.seed ? all.slice(-SEED_ASKED_PER_THEME) : all) };
  });
  const mat: TriviaWriteMaterial | TriviaSeedMaterial = c.seed
    ? { topic: c.topic ?? '', today: day, count: perCall, ...compactCells(c.cells), asked }
    : { today: day, count: perCall, cells: c.cells.map((x) => ({ cell_id: x.cellId, theme: x.themeText, angle: x.angleText })), asked };
  if (c.research.length) mat.research = c.research;
  // A seed's material is compact JSON (it offers every open cell); the daily material is unchanged.
  const user = c.seed ? `<material>\n${JSON.stringify(mat)}\n</material>` : material(mat);
  c.beforeWrite?.({ system: prompt.system, user, tool: prompt.tool });
  // The raw responses are kept for the deposit: the quoted lines live in their search results and citations.
  const responses: unknown[] = [];
  const out = (await writeStructured<TriviaWriteOut>({
    create: async (params) => {
      const res = await deps.write(params);
      responses.push(res);
      return res;
    },
    db, setId: null, component: c.seed ? 'trivia-seed' : 'trivia-write', model: deps.settings.models.copy,
    system: prompt.system, tool: prompt.tool, user, webSearch: { maxUses: c.seed ? TRIVIA_SEED_SEARCHES : TRIVIA_WRITE_SEARCHES },
    ...(c.seed ? { maxTokens: SEED_MAX_TOKENS } : {}),
  })).value;

  // 1b. SS-30: the pages it cited go into the central intake (never breaks the day).
  const dep = await depositCitedSources(c.iq, citedSources(Array.isArray(out?.questions) ? out.questions : [], responses), now, deps.intake?.deposit);
  const prev = rec.intake!;
  rec.intake = { ...prev, deposited: prev.deposited + dep.deposited, created: prev.created + dep.created, failed: prev.failed + dep.failed, ...(dep.error ? { depositError: dep.error } : {}) };

  // 2. Validate in code; at most perCall (QUESTIONS_PER_CALL on the daily path) valid questions go on.
  const offered = new Set(c.cells.map((x) => x.cellId));
  const open = await openCellIds(db);
  const valid: TriviaQuestion[] = [];
  const tooLong: TriviaShortenMaterial['questions'] = [];
  const accept = (item: TriviaWriteItem): { cellId: string; problems: string[]; lengthOnly: boolean } | null => {
    const v = validateQuestion(item, { offered, open, taken: c.taken });
    if (!v.ok) return v;
    const repeat = findRepeat(askedItem(v.q), [...c.earlier, ...c.fresh]);
    if (repeat) return { cellId: v.q.cellId, problems: [`repeat: the same fact as ${repeat.key} ("${repeat.question}")`], lengthOnly: false };
    if (valid.length >= perCall) return { cellId: v.q.cellId, problems: [`over the ${perCall} a call`], lengthOnly: false };
    c.taken.add(v.q.cellId);
    valid.push(v.q);
    c.fresh.push({ ...askedItem(v.q), key: `new:${v.q.cellId}`, theme: cellTheme(v.q.cellId), spent: false, writtenOn: day });
    return null;
  };
  for (const item of Array.isArray(out?.questions) ? out.questions : []) {
    const bad = accept(item);
    if (bad?.lengthOnly) tooLong.push({ question: item, problems: bad.problems });
    else if (bad) rec.rejected.push({ cellId: bad.cellId, problems: bad.problems });
  }

  // 2b. AT-58: one shortening try for questions that broke only a length limit, while the call has room.
  const room = perCall - valid.length;
  if (tooLong.length && room > 0 && c.canShorten && !c.canShorten()) {
    for (const t of tooLong) rec.rejected.push({ cellId: t.question.cell_id, problems: [...t.problems, 'no budget left to shorten'] });
  } else if (tooLong.length && room > 0) {
    const tries = tooLong.slice(0, room);
    for (const t of tooLong.slice(room)) rec.rejected.push({ cellId: t.question.cell_id, problems: t.problems });
    try {
      const short = (await writeStructured<TriviaWriteOut>({
        create: deps.write, db, setId: null, component: 'trivia-shorten', model: deps.settings.models.copy,
        system: TRIVIA_SHORTEN.system, tool: TRIVIA_SHORTEN.tool, user: material({ questions: tries } satisfies TriviaShortenMaterial),
        ...(c.seed ? { maxTokens: SEED_MAX_TOKENS } : {}),
      })).value;
      const wanted = new Set(tries.map((t) => t.question.cell_id));
      for (const item of Array.isArray(short?.questions) ? short.questions : []) {
        if (!wanted.delete(item?.cell_id)) continue;
        const bad = accept(item);
        if (bad) rec.rejected.push({ cellId: bad.cellId, problems: ['after shortening', ...bad.problems] });
        else rec.shortened.push(item.cell_id);
      }
      for (const cellId of wanted) rec.rejected.push({ cellId, problems: ['not returned by the shortening try'] });
    } catch (err) {
      for (const t of tries) rec.rejected.push({ cellId: t.question.cell_id, problems: [...t.problems, `shortening failed: ${err instanceof Error ? err.message : String(err)}`] });
    }
  } else {
    for (const t of tooLong) rec.rejected.push({ cellId: t.question.cell_id, problems: t.problems });
  }

  // 3. Number, score with Jev, pool.
  for (const v of valid) {
    const n = await claimQuestionNumber(db, v.cellId);
    if (n === null) {
      rec.rejected.push({ cellId: v.cellId, problems: ['cell no longer open'] });
      continue;
    }
    const q: TriviaQuestion = { ...v, n };
    const key = poolKeyOf(q);
    let jevScore: Scorecard;
    try {
      const res = await deps.jev.ask({
        component: 'trivia-score', set: TRIVIA_SCORE, setId: null,
        state: { question: q.question, options: q.options.map((o) => `${o.letter}. ${o.text}`), correct: q.correct, answer_line: q.answerLine },
      });
      jevScore = jevScorecard(res.answers as Record<string, unknown>);
    } catch (err) {
      rec.rejected.push({ cellId: q.cellId, problems: [`jev: ${err instanceof Error ? err.message : String(err)}`] });
      continue;
    }
    const score = triviaScore(q.writerScore, jevScore);
    const payload: TriviaPoolPayload & { story_key: null; source: string; url: string | null; breakdown: null; seed?: true } = {
      kind: 'trivia', q, jevScore, score, writtenOn: day, story_key: null, source: 'AI Trivia writer', url: q.sources[0] ?? null, breakdown: null,
      // A person's seed is Yours and no cap cuts it (one-box seeding v2, lib/stories/pool.ts).
      ...(c.seed ? { seed: true as const } : {}),
    };
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO stories.pool (series, key, origin, ref, title, payload, score, refreshed_at)
       VALUES ($1, $2, 'model', $3, $4, $5::jsonb, $6, $7::timestamptz)
       ON CONFLICT (series, key) DO NOTHING
       RETURNING id`,
      [TRIVIA_SERIES, key, q.cellId, q.question, JSON.stringify(payload), score, now.toISOString()],
    );
    if (!rows.length) {
      rec.rejected.push({ cellId: q.cellId, problems: ['pool key already used'] });
      continue;
    }
    rec.pooled.push({ key, score });
  }

  // 4. AT-78: the cells the writer reported spent (offered ones only); the second report retires a cell. A seed offers every
  //    open cell for one topic, so its view of which cells are spent is not a judgment of the cell: it reports none.
  if (c.seed) return;
  const spent = [...new Set(Array.isArray(out?.spent_cells) ? out.spent_cells.filter((x): x is string => typeof x === 'string' && offered.has(x)) : [])];
  rec.spent.push(...spent);
  rec.retired.push(...(await reportSpent(db, spent)));
}
