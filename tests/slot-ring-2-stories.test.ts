/**
 * Slotting per type, Stories (planning/Social Hub/2026-11-29-slotting/CONTRACT.md R3, R4, R6 Morning Download), offline:
 * PGlite with the real stories and social_hub schemas, stubbed builders and news chain. No model, no web_search, no
 * network.
 *
 *  - R3: before the night makes an evergreen set (AI Trivia, Real or AI?), every unbooked made set of the series competes
 *    with the set it would make (groupScore of the items, ties to the made set). A made winner moves onto the day and
 *    is never rebuilt; a higher new set is built as usual; unapproved sets past UNAPPROVED_MADE_DAYS or the pass cap stay
 *    out; a spend-cap hit lets a made set take the day. Morning Download is unchanged.
 *  - R4: AI Trivia's order is pins → served → the rest; the opponent lean never moves a pin.
 *  - R6: a pinned Morning Download story survives the shortlist cut and the rerank, ahead in pin order.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { REJOIN_MAX_UNAPPROVED, UNAPPROVED_MADE_DAYS } from '@/lib/content-type/unslot';
import { buildSet, inQueueOrder } from '@/lib/stories/build';
import { buildAiTrivia, triviaOrder } from '@/lib/stories/build/ai-trivia';
import type { BuildDeps } from '@/lib/stories/build/common';
import { madeCandidates, madeWinner, newSetPinned, newSetScore, type MadeSet } from '@/lib/stories/build/made-ring';
import { buildMorningDownload, pinRanker } from '@/lib/stories/build/morning-download';
import { createStoriesJev } from '@/lib/stories/jev';
import { openPool, poolDay, type OpenPool } from '@/lib/stories/pool';
import { claimNextRequested, getSet, recordCost, requestSet } from '@/lib/stories/repository';
import type { Series } from '@/lib/stories/render/types';
import { DEFAULT_SETTINGS, saveSeriesSetting } from '@/lib/stories/settings';
import type { StoryCandidate } from '@/lib/stories/sources/reels';
import { leanOrder } from '@/lib/stories/trivia/lean';
import { triviaPoolKey, type TriviaPoolPayload, type TriviaQuestion } from '@/lib/stories/trivia/types';
import { projectSet } from '@/lib/stories/spine';
import { holdApprovedSet } from '@/lib/stories/unslot';
import { tick } from '@/lib/stories/worker';

import { harnessDb, stubJev, stubPhotos, stubWriter } from './stories-harness';
import { newsStubs, slug, type NewsScript } from './stories-md-news-stubs';

type Db = Awaited<ReturnType<typeof harnessDb>>['db'];

// 2:00 AM New York on Thursday 2026-10-08: before the 3:00 AM requests, so tick() runs only steps 2–5.
const NOW = new Date('2026-10-08T06:00:00Z');
const TODAY = '2026-10-08';
const AHEAD = '2026-10-11'; // a Sunday, an AI Trivia day
const DAY_MS = 86_400_000;

/* ── helpers ── */

const question = (cellId: string): TriviaQuestion => ({
  cellId, n: null, question: `Question for ${cellId}?`, correct: 'B', answerLine: 'Why it matters to you.', sources: ['https://source.test/a'],
  options: [{ letter: 'A', text: 'One' }, { letter: 'B', text: 'Two' }, { letter: 'C', text: 'Three' }],
  writerScore: { clear: 0.8, real_guess: 0.7, point: 0.6, worth_knowing: 0.5 },
} as unknown as TriviaQuestion);

async function triviaRow(db: Db, cellId: string, score: number, o: { used?: boolean; opponent?: 'A' | 'B' } = {}): Promise<string> {
  const key = triviaPoolKey(cellId);
  const p: TriviaPoolPayload = {
    kind: 'trivia', q: question(cellId), jevScore: { clear: score, real_guess: score, point: score, worth_knowing: score }, score, writtenOn: TODAY,
    ...(o.opponent ? { opponent: { model: 'gpt-5-nano', label: 'GPT-5 nano', picked: o.opponent } } : {}),
  } as TriviaPoolPayload;
  await db.query(
    `INSERT INTO stories.pool (series, key, origin, ref, title, payload, score, refreshed_at, used_at) VALUES ('ai_trivia', $1, 'model', $2, $3, $4::jsonb, $5, $6, $7)`,
    [key, cellId, p.q.question, JSON.stringify(p), score, NOW.toISOString(), o.used ? NOW.toISOString() : null],
  );
  return key;
}

/** A made set of a series: built `madeDaysAgo` days ago for `nyDate`, holding the pool keys it used. */
async function madeSet(db: Db, series: Series, nyDate: string, status: 'approved' | 'ready' | 'rejected', keys: string[], o: { madeDaysAgo?: number; passes?: number } = {}): Promise<string> {
  const built = new Date(NOW.getTime() - (o.madeDaysAgo ?? 3) * DAY_MS).toISOString();
  const payload = { historyKeys: keys, ...(o.passes != null ? { rejoinPasses: o.passes } : {}) };
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO stories.sets (series, ny_date, status, trigger, style, payload, built_at, created_at, approved_at)
     VALUES ($1, $2, $3, 'auto', 'polished', $4::jsonb, $5, $5, $6) RETURNING id::text AS id`,
    [series, nyDate, status, JSON.stringify(payload), built, status === 'approved' ? built : null],
  );
  return rows[0]!.id;
}

/** The pool refreshed for the run's pool day, so a build reads it as it is. */
const refreshed = (db: Db) =>
  db.query(`INSERT INTO stories.settings (key, value, updated_by) VALUES ('pool_refreshed', $1::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify({ day: poolDay(NOW), at: NOW.toISOString() })]);

/** The night's auto set for `nyDate` (claimed, as the worker hands it to buildSet). */
async function nightSet(db: Db, series: Series, nyDate: string, slotMinute: number | null = null): Promise<string> {
  const { set } = await requestSet(db, { series, nyDate, trigger: 'auto', style: DEFAULT_SETTINGS.series[series].style, slotMinute });
  await claimNextRequested(db);
  return set.id;
}

/** buildSet with a stub builder that records whether it ran (it skips, so nothing renders). */
function buildDeps(db: Db, lines: string[] = []) {
  const built: Series[] = [];
  const stub = (s: Series) => async () => (built.push(s), { ok: false as const, skip: 'test: stub builder', candidates: [] });
  return {
    built,
    deps: {
      db, sourceDb: db, jevTransport: stubJev(), write: stubWriter({}), photos: stubPhotos(), now: () => NOW, log: (l: string) => lines.push(l),
      renderer: { render: async () => { throw new Error('nothing renders'); }, close: async () => {} } as never,
      review: (async () => { throw new Error('nothing is reviewed'); }) as never,
      storage: {} as never,
      builders: { ai_trivia: stub('ai_trivia'), real_or_ai: stub('real_or_ai'), morning_download: stub('morning_download') },
    },
  };
}

const setRow = async (db: Db, id: string) => {
  const s = (await getSet(db, id))!.set;
  return { status: s.status, d: s.ny_date, slot: s.slot_minute, error: s.error, passes: (s.payload as { rejoinPasses?: number }).rejoinPasses };
};

/* ── R3: the pure ring ── */

const made = (id: string, score: number | null, o: Partial<MadeSet> = {}): MadeSet => ({ id, status: 'approved', nyDate: '2026-10-01', slotMinute: null, score, passes: 0, ...o });

test('madeWinner: a made set beats a lower new set; a tie goes to the made set; a higher new set wins; no made set: the new one', () => {
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', 0.7)], 0.5)?.id, 'm');
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', 0.5)], 0.5)?.id, 'm', 'tie → made');
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', 0.4)], 0.6), null, 'the new set wins');
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('lo', 0.4), made('hi', 0.8)], 0.6)?.id, 'hi', 'the best made set');
  assert.equal(madeWinner('ai_trivia', AHEAD, [], 0.1), null);
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', null)], null)?.id, 'm', 'both unscored: tie → made');
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', 0.1)], undefined)?.id, 'm', 'the new set cannot be made: any made set takes the day');
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', 0.9)], 0.1, true), null, 'the new set holds a pin: it leads whatever the scores');
  assert.equal(madeWinner('ai_trivia', AHEAD, [made('m', 0.9)], undefined, true)?.id, 'm', 'a pinned set that cannot be made still gives way');
});

test('newSetScore: the items the new set would take, in its builder order (Trivia: pins, then served; Real or AI?: two images)', () => {
  const pool: OpenPool = {
    stories: [], leads: [], trivia: [{}, {}, {}] as never, roa: [{}, {}, {}] as never, pins: ['trivia:c'],
    meta: { stories: [], leads: [], trivia: [{ key: 'trivia:a', score: 0.9 }, { key: 'trivia:b', score: 0.6 }, { key: 'trivia:c', score: 0.2 }], roa: [{ key: 'roa:1', score: 0.9 }, { key: 'roa:2', score: 0.5 }, { key: 'roa:3', score: 0.1 }] },
  };
  assert.equal(newSetScore('ai_trivia', pool), 0.2, 'the pin is what it would take');
  assert.equal(newSetPinned('ai_trivia', pool), true);
  assert.equal(newSetPinned('ai_trivia', { ...pool, pins: [] }), false);
  assert.equal(newSetPinned('real_or_ai', { ...pool, pins: ['roa:2'] }), true, 'a pinned image among the two it takes');
  assert.equal(newSetPinned('real_or_ai', { ...pool, pins: ['roa:3'] }), false, 'a pin it would not take');
  assert.equal(newSetScore('ai_trivia', { ...pool, pins: [] }, new Set(['trivia:b'])), 0.6, 'a served question before the bank');
  assert.equal(newSetScore('real_or_ai', pool), 0.7, 'the mean of the two images');
  assert.equal(newSetScore('ai_trivia', { stories: [], leads: [], trivia: [], meta: { stories: [], leads: [], trivia: [] } }), null, 'empty pool');
});

/* ── R3: eligibility ── */

test('madeCandidates: approved at any age; unapproved only inside UNAPPROVED_MADE_DAYS and the pass cap; a day ahead, a rejected or a held set stays out', async () => {
  const { db } = await harnessDb();
  const k = await triviaRow(db, 'm1', 0.7, { used: true });
  const oldApproved = await madeSet(db, 'ai_trivia', '2026-09-01', 'approved', [k], { madeDaysAgo: 40 });
  const freshReady = await madeSet(db, 'ai_trivia', '2026-10-05', 'ready', [k], { madeDaysAgo: 2 });
  await madeSet(db, 'ai_trivia', '2026-10-04', 'ready', [k], { madeDaysAgo: UNAPPROVED_MADE_DAYS + 1 });
  const atCap = await madeSet(db, 'ai_trivia', '2026-10-03', 'ready', [k], { passes: REJOIN_MAX_UNAPPROVED - 1 });
  await madeSet(db, 'ai_trivia', '2026-10-02', 'ready', [k], { passes: REJOIN_MAX_UNAPPROVED });
  await madeSet(db, 'ai_trivia', '2026-10-10', 'ready', [k]); // its own day is still ahead
  await madeSet(db, 'ai_trivia', '2026-10-06', 'rejected', [k]);
  const held = await madeSet(db, 'ai_trivia', '2026-10-07', 'approved', [k]);
  await projectSet(db, held); // its spine item (inserted by hand here; every set move projects it in the app)
  assert.equal(await holdApprovedSet(db, held, NOW), true, 'approved while Paused: held in Made');
  await madeSet(db, 'real_or_ai', '2026-10-05', 'approved', ['roa:x']); // another series

  const got = await madeCandidates(db, 'ai_trivia', TODAY, NOW);
  assert.deepEqual(got.map((m) => m.id).sort(), [oldApproved, freshReady, atCap].sort());
  assert.deepEqual(got.map((m) => m.score), [0.7, 0.7, 0.7], 'scored from the pool rows of its items (used rows included)');
  assert.equal(got.find((m) => m.id === atCap)!.passes, REJOIN_MAX_UNAPPROVED, 'this pass counted');
});

/* ── R3: the night build ── */

test('night build: a made set that beats the new set moves onto its day and slot, is not rebuilt, and step 3 books it there', async () => {
  const { db } = await harnessDb();
  await saveSeriesSetting(db, 'ai_trivia', { auto: true }); // Approval: step 3 books
  await refreshed(db);
  const mk = await triviaRow(db, 'm1', 0.9, { used: true });
  await triviaRow(db, 'n1', 0.5);
  const m = await madeSet(db, 'ai_trivia', '2026-10-05', 'approved', [mk]);
  const night = await nightSet(db, 'ai_trivia', AHEAD, 570);
  const lines: string[] = [];
  const { deps, built } = buildDeps(db, lines);

  const r = await buildSet(deps as never, night);
  assert.equal(r.status, 'skipped');
  assert.match(r.detail, new RegExp(`made set ${m} took the slot`));
  assert.deepEqual(built, [], 'nothing is built: the made set is rescheduled, never remade');
  assert.deepEqual(await setRow(db, m), { status: 'approved', d: AHEAD, slot: 570, error: null, passes: undefined });
  const n = await setRow(db, night);
  assert.equal(n.status, 'skipped');
  assert.match(n.error!, /the ring gave this slot to made set/);
  assert.ok(lines.some((l) => l.startsWith('made-set ring: ai_trivia 2026-10-11@570')));

  const out = await tick({ ...deps, builder: async () => { throw new Error('nothing is built'); }, meta: () => { throw new Error('nothing posts'); }, insights: () => { throw new Error('no'); }, storage: () => ({}) as never, poolReads: () => ({ morning: async () => ({ reels: [], carousel: [] }), leads: async () => [] }), triviaDaily: async () => ({}), roaDaily: async () => ({}) } as never);
  assert.equal(out.scheduled, 1);
  assert.deepEqual([(await setRow(db, m)).status, (await setRow(db, m)).d], ['scheduled', AHEAD]);
});

test('night build: a tie goes to the made set; an unapproved winner keeps waiting for its Approve and counts the pass', async () => {
  const { db } = await harnessDb();
  await refreshed(db);
  const mk = await triviaRow(db, 'm1', 0.5, { used: true });
  await triviaRow(db, 'n1', 0.5);
  const m = await madeSet(db, 'ai_trivia', '2026-10-05', 'ready', [mk], { madeDaysAgo: 2 });
  const night = await nightSet(db, 'ai_trivia', AHEAD);
  const { deps, built } = buildDeps(db);
  assert.equal((await buildSet(deps as never, night)).status, 'skipped');
  assert.deepEqual(built, []);
  assert.deepEqual(await setRow(db, m), { status: 'ready', d: AHEAD, slot: null, error: null, passes: 1 });
});

test('night build: a new set holding a pinned question beats a higher-scored made set (pins win)', async () => {
  const { db } = await harnessDb();
  await refreshed(db);
  const mk = await triviaRow(db, 'm1', 0.95, { used: true });
  const pin = await triviaRow(db, 'n1', 0.1);
  await db.query(`INSERT INTO social_hub.idea_adjustments (vertical, idea_id, ny_date, kind, created_at) VALUES ('ai_trivia', $1, $2, 'pin', $3)`, [`stories:pool:ai_trivia:${pin}`, TODAY, NOW.toISOString()]);
  const m = await madeSet(db, 'ai_trivia', '2026-10-05', 'approved', [mk]);
  const night = await nightSet(db, 'ai_trivia', AHEAD);
  const { deps, built } = buildDeps(db);
  await buildSet(deps as never, night);
  assert.deepEqual(built, ['ai_trivia'], 'the pinned set is built');
  assert.equal((await setRow(db, m)).d, '2026-10-05');
});

test('night build: a higher-scored new set wins; the made set stays where it was', async () => {
  const { db } = await harnessDb();
  await refreshed(db);
  const mk = await triviaRow(db, 'm1', 0.3, { used: true });
  await triviaRow(db, 'n1', 0.8);
  const m = await madeSet(db, 'ai_trivia', '2026-10-05', 'approved', [mk]);
  const night = await nightSet(db, 'ai_trivia', AHEAD);
  const { deps, built } = buildDeps(db);
  const r = await buildSet(deps as never, night);
  assert.deepEqual(built, ['ai_trivia'], 'the new set is built');
  assert.equal(r.detail, 'test: stub builder');
  assert.deepEqual(await setRow(db, m), { status: 'approved', d: '2026-10-05', slot: null, error: null, passes: undefined });
});

test('night build: unapproved made sets past UNAPPROVED_MADE_DAYS or the pass cap never compete; a person\'s Generate never does', async () => {
  const { db } = await harnessDb();
  await refreshed(db);
  const mk = await triviaRow(db, 'm1', 0.99, { used: true });
  await triviaRow(db, 'n1', 0.1);
  const old = await madeSet(db, 'ai_trivia', '2026-09-20', 'ready', [mk], { madeDaysAgo: UNAPPROVED_MADE_DAYS + 1 });
  const capped = await madeSet(db, 'ai_trivia', '2026-10-05', 'ready', [mk], { passes: REJOIN_MAX_UNAPPROVED });
  const night = await nightSet(db, 'ai_trivia', AHEAD);
  const { deps, built } = buildDeps(db);
  await buildSet(deps as never, night);
  assert.deepEqual(built, ['ai_trivia']);
  assert.equal((await setRow(db, old)).d, '2026-09-20');
  assert.equal((await setRow(db, capped)).d, '2026-10-05');

  // A click is a person's set: the ring does not take it over, even with an approved made set waiting.
  const approved = await madeSet(db, 'ai_trivia', '2026-10-06', 'approved', [mk]);
  const { set: click } = await requestSet(db, { series: 'ai_trivia', nyDate: '2026-10-12', trigger: 'click', style: 'polished' });
  await claimNextRequested(db);
  await buildSet(deps as never, click.id);
  assert.deepEqual(built, ['ai_trivia', 'ai_trivia']);
  assert.equal((await setRow(db, approved)).d, '2026-10-06');
});

test('night build: the daily cap stops the new set, so a made set takes the day (R2); with none, the cap skip is as before', async () => {
  const { db } = await harnessDb();
  await refreshed(db);
  const mk = await triviaRow(db, 'm1', 0.1, { used: true });
  await triviaRow(db, 'n1', 0.9);
  const night = await nightSet(db, 'ai_trivia', AHEAD);
  await recordCost(db, { setId: night, vendor: 'anthropic', component: 'x', usd: 5 });
  const { deps, built } = buildDeps(db);
  // No made set: the old skip.
  const none = await buildSet(deps as never, night);
  assert.match(none.detail, /daily cap reached/);
  assert.match((await setRow(db, night)).error!, /daily cap reached/);

  const m = await madeSet(db, 'ai_trivia', '2026-10-05', 'approved', [mk]);
  const again = await nightSet(db, 'ai_trivia', '2026-10-12');
  await recordCost(db, { setId: again, vendor: 'anthropic', component: 'x', usd: 5 });
  const r = await buildSet(deps as never, again);
  assert.match(r.detail, new RegExp(`daily cap reached; made set ${m} took the slot`));
  assert.deepEqual(built, []);
  assert.equal((await setRow(db, m)).d, '2026-10-12');
});

test('night build: Morning Download is unchanged: its made set competes only for its own day, never moves', async () => {
  const { db } = await harnessDb();
  await refreshed(db);
  const m = await madeSet(db, 'morning_download', '2026-10-06', 'approved', ['https://news.test/a']);
  const night = await nightSet(db, 'morning_download', TODAY);
  const lines: string[] = [];
  const { deps, built } = buildDeps(db, lines);
  await buildSet(deps as never, night);
  assert.deepEqual(built, ['morning_download']);
  assert.equal((await setRow(db, m)).d, '2026-10-06');
  assert.ok(!lines.some((l) => l.startsWith('made-set ring')));
});

/* ── R4: AI Trivia order ── */

test('triviaOrder: pins in pin order, then served, then the rest; leanOrder over the unpinned part never moves a pin', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  const { pinned, unpinned } = triviaOrder(list, (x) => x, ['e', 'c'], new Set(['d']));
  assert.deepEqual(pinned, ['e', 'c']);
  assert.deepEqual(unpinned, ['d', 'a', 'b']);
  // The lean wants a question the AI missed first: only the unpinned top moves.
  const q = (id: string, aiRight: boolean) => ({ q: { correct: 'A', cellId: id }, opponent: { picked: aiRight ? 'A' : 'B' } }) as unknown as TriviaPoolPayload;
  const pins = [q('p1', true)];
  const rest = [q('r1', true), q('r2', false)];
  assert.deepEqual([...pins, ...leanOrder(rest, 'miss')].map((p) => p.q.cellId), ['p1', 'r2', 'r1']);
});

test('buildAiTrivia: a pinned question is fact-checked before a served one, and the opponent lean does not move it', async () => {
  const { db } = await harnessDb();
  await triviaRow(db, 't03a05', 0.9); // the unused bank's best
  await triviaRow(db, 't04a02', 0.8); // served by the game
  const pin = await triviaRow(db, 't06a01', 0.1, { opponent: 'B' }); // pinned; the AI got it right
  await db.query(`INSERT INTO stories.trivia_game_days (day_number, ny_date, status, questions) VALUES (1, '2026-10-01', 'locked', $1::jsonb)`, [JSON.stringify([{ key: triviaPoolKey('t04a02'), payload: {}, factCheck: { verdict: 'pass', problems: [], sources: [] } }])]);
  await db.query(`INSERT INTO social_hub.idea_adjustments (vertical, idea_id, ny_date, kind, created_at) VALUES ('ai_trivia', $1, $2, 'pin', $3)`, [`stories:pool:ai_trivia:${pin}`, TODAY, NOW.toISOString()]);
  // Three earlier sets the AI won: the lean wants a question it missed first.
  for (const d of ['2026-09-01', '2026-09-02', '2026-09-03']) {
    await db.query(`INSERT INTO stories.sets (series, ny_date, status, trigger, style, payload) VALUES ('ai_trivia', $1, 'published', 'click', 'polished', $2::jsonb)`, [d, JSON.stringify({ trivia: { q: { correct: 'B' }, opponent: { picked: 'B' } } })]);
  }
  const pool = await inQueueOrder(db, 'ai_trivia', await openPool(db, 'ai_trivia'), TODAY);
  assert.deepEqual(pool.pins, [pin]);
  const checked: string[] = [];
  const write = stubWriter({
    submit_check: (params) => {
      const m = /<material>\n([\s\S]*)\n<\/material>/.exec(String((params.messages as Array<{ content: string }>)[0]!.content));
      checked.push(String((JSON.parse(m![1]!) as { question: string }).question));
      return { verdict: 'pass', problems: [], sources: [] };
    },
  });
  const asked: string[] = [];
  const opponent: NonNullable<BuildDeps['opponent']> = {
    openai: async (body) => (asked.push(JSON.stringify(body)), { choices: [{ message: { tool_calls: [{ function: { arguments: JSON.stringify({ choice: 'A' }) } }] } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }),
    fal: async () => ({}),
  };
  const { set } = await requestSet(db, { series: 'ai_trivia', nyDate: AHEAD, trigger: 'click', style: 'polished' });
  await claimNextRequested(db);
  const deps: BuildDeps = { db, sourceDb: db, jev: createStoriesJev(stubJev(), db), write, photos: stubPhotos(), settings: DEFAULT_SETTINGS, now: NOW, setId: set.id, nyDate: AHEAD, pool, opponent };
  const r = await buildAiTrivia(deps);
  assert.equal(r.ok, true);
  assert.deepEqual(checked, ['Question for t06a01?'], 'the pin first, ahead of the served question and the lean');
  assert.ok(!asked.some((b) => b.includes('Question for t06a01?')), 'the lean asks only about unpinned questions; the pin keeps its stored answer');
});

/* ── R6: Morning Download pins ── */

test('pinRanker: a story is pinned by its key or any intake member key, in pin order', () => {
  const at = pinRanker(['k2', 'k1']);
  assert.equal(at({ key: 'k1' }), 1);
  assert.equal(at({ key: 'x', intake: { memberKeys: ['k2'] } as never }), 0);
  assert.equal(at({ key: 'x' }), Infinity);
});

test('Morning Download: a pinned story below the shortlist cut and graded last by the rerank still posts, first, in pin order', async () => {
  // 27 stories: the shortlist sends 25 to the rerank; the two pins are the last two, graded lowest and not top tier.
  const scripts: NewsScript[] = Array.from({ length: 27 }, (_, i) => ({ headline: `Story number ${i + 1} about AI`, top: i < 3, photo: 'good' }));
  const run = async (pins: string[]) => {
    const { news, video, calls } = await newsStubs(scripts);
    const { db } = await harnessDb();
    const { set } = await requestSet(db, { series: 'morning_download', nyDate: TODAY, trigger: 'click', style: DEFAULT_SETTINGS.series.morning_download.style });
    await claimNextRequested(db);
    const stories: StoryCandidate[] = scripts.map((s, i) => ({ key: `https://news.test/${slug(s.headline)}`, origin: 'reels', ref: `idea-${i}`, headline: s.headline, sourceName: 'The Verge', url: `https://news.test/${slug(s.headline)}`, body: `${s.headline}. The full story text.`, publishedAt: '2026-10-07T12:00:00Z', nativeScore: 5 }));
    const deps: BuildDeps = { db, sourceDb: db, jev: createStoriesJev(stubJev(), db), write: stubWriter({}), photos: stubPhotos(), settings: DEFAULT_SETTINGS, now: NOW, setId: set.id, nyDate: TODAY, news, video, pool: { stories, leads: [], pins } };
    const r = await buildMorningDownload(deps);
    const posted = r.ok ? r.frames.filter((f) => f.role === 'story').map((f) => scripts.find((s) => (f.copy as { headline: string }).headline.startsWith(s.headline))!.headline) : [];
    const reranked = [...String((calls.rerank[0]! as { messages: Array<{ content: string }> }).messages[0]!.content).matchAll(/<headline>(.*?)<\/headline>/g)].map((m) => m[1]!);
    return { r, posted, reranked };
  };
  const key = (n: number) => `https://news.test/${slug(`Story number ${n} about AI`)}`;

  const plain = await run([]);
  assert.equal(plain.reranked.length, 25);
  assert.ok(!plain.reranked.includes('Story number 27 about AI'), 'without a pin the last story is cut by the shortlist');
  assert.ok(!plain.posted.includes('Story number 27 about AI'));

  const pinned = await run([key(27), key(26)]);
  assert.equal(pinned.r.ok, true, pinned.r.ok ? '' : pinned.r.skip);
  assert.equal(pinned.reranked.length, 25, 'the rerank sees as many stories as before');
  assert.deepEqual(pinned.reranked.slice(0, 2), ['Story number 27 about AI', 'Story number 26 about AI'], 'pins go to the rerank first, in pin order');
  assert.deepEqual(pinned.posted.slice(0, 2), ['Story number 27 about AI', 'Story number 26 about AI'], 'graded last and not top tier, the pins still post first');
  assert.ok(pinned.posted.length <= 5);

  // A pin with no usable photo or video gets no head start: it drops like any other media-less story.
  scripts[26] = { ...scripts[26]!, photo: 'none' };
  const bare = await run([key(27), key(26)]);
  assert.equal(bare.r.ok, true, bare.r.ok ? '' : bare.r.skip);
  assert.equal(bare.posted[0], 'Story number 26 about AI', 'the pin with media still leads');
  assert.ok(!bare.posted.includes('Story number 27 about AI'), 'the media-less pin is not posted');
});
