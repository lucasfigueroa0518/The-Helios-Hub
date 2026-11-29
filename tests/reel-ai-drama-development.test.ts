import assert from 'node:assert/strict';
import { test } from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import type { Queryable } from '@/lib/explainers/db';
import { recordCost } from '@/lib/reel-ai-drama/cost';
import { CALIBRATION_ITEMS, CALIBRATION_STORIES, NEAR_MISSES } from '@/lib/reel-ai-drama/development/calibration-data';
import { calibrationReport, runCalibration, seedCalibrationPitches } from '@/lib/reel-ai-drama/development/calibration';
import { eventKey, findDuplicate, similarity } from '@/lib/reel-ai-drama/development/dedupe';
import { allCells, cellFromRow, markSearched, newsTouching, pickCells, seedCells } from '@/lib/reel-ai-drama/development/ledger';
import { nextForProduction, pooledPitches, rankScore, tendPool, trimPool } from '@/lib/reel-ai-drama/development/pool';
import { producePitches, selectPitches, validatePitch, type CreateMessage } from '@/lib/reel-ai-drama/development/producer';
import { capWithoutPlayer, combineDrama, combineMaterial, DRAMA_SET, MATERIAL_SET } from '@/lib/reel-ai-drama/development/scores';
import { CELL_ESTIMATE_USD, bankFor, capPlayerPool, mayReturn, runDevelopmentSession, shortRef, usedStories, writeBank } from '@/lib/reel-ai-drama/development/session';
import { checkVisuals, gradeCard, type ImageHit, type VisualsCheckDeps } from '@/lib/reel-ai-drama/development/visuals-check';
import { RecordingDramaJevRunner } from '@/lib/reel-ai-drama/jev';
import { ensureReelAiDramaSchema } from '@/lib/reel-ai-drama/schema';
import { DEFAULT_SETTINGS } from '@/lib/reel-ai-drama/settings';
import { pitchCentral, type Pitch, type PitchRow } from '@/lib/reel-ai-drama/types';
import type { JevTransport } from '@/lib/reels/jev/runner';

import { scratchExplainersDb } from './explainers-pglite';
import { fakeTotalLedger } from './helpers/refill-total-fake';

async function freshDb(): Promise<Queryable> {
  const { db } = await scratchExplainersDb();
  await ensureReelAiDramaSchema(db);
  return db;
}

const DAY = 86_400_000;
const TODAY = '2026-10-28';

function pitch(over: Partial<Pitch> = {}): Pitch {
  return {
    title: 'The founder who bet the company',
    brief: 'A founder with weeks of cash left flies to a partner and asks for money he expects to lose.',
    logline: 'A founder risks everything on one chip.',
    pitch: 'A founder with weeks of cash left flies to a partner and asks for money he expects to lose.',
    story_type: 'big_bet',
    era: 'origins',
    event_date: '1996-03-01',
    date_precision: 'month',
    cast: [
      { name: 'Jensen Huang', role: 'founder', kind: 'person', player_id: 'jensen-huang', want: 'to save his company' },
      { name: 'Nvidia', role: 'the company', kind: 'company', player_id: 'nvidia', want: 'to survive' },
    ],
    central_figure: 'Jensen Huang',
    scene: 'A meeting room in Tokyo.',
    turn: 'The partner says yes.',
    implication: 'The company that powers AI nearly died.',
    why_now: null,
    engine: 'countdown',
    expected_visuals: [
      { kind: 'person_photo', what: 'the founder', hint: 'Jensen Huang 1996' },
      { kind: 'event_photo', what: 'the meeting', hint: 'Jensen Huang Tokyo meeting' },
      { kind: 'place_photo', what: 'Tokyo', hint: 'Tokyo' },
    ],
    sources: [
      { url: 'https://example.com/story', title: 'The story', publisher: 'Example News', date: null },
      { url: 'https://x.com/someone/status/1', title: 'A post', publisher: 'X', date: null },
      { url: 'https://www.sec.gov/filing.htm', title: 'A filing', publisher: 'SEC', date: null },
    ],
    ...over,
  };
}

// ── Stubs ───────────────────────────────────────────────────────────────────

type Answer = number;
/** A Jev transport answering every question from `fn(state, key)`; score questions get 0–4, nouls 0–1. */
function stubJev(fn: (state: Record<string, unknown>, key: string) => Answer): JevTransport & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async systemOne(state, questions) {
      const keys = Object.keys(questions);
      calls.push(keys);
      const answers: Record<string, unknown> = {};
      for (const key of keys) {
        const a = fn(state as Record<string, unknown>, key);
        answers[key] = questions[key].type === 'noul' ? { type: 'noul', noul: a } : { type: 'score', score: a, confidence: 1, legend: {}, probabilities: {} };
      }
      return { model: 'jev-stub', answers, usage: { input_tokens: 1000, output_tokens: 5 } } as never;
    },
  };
}

function message(content: unknown[], stop: string, usage: Partial<Anthropic.Usage> = {}): Anthropic.Message {
  return {
    id: `msg_${Math.random()}`,
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 2000, output_tokens: 800, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 2 }, ...usage },
  } as unknown as Anthropic.Message;
}

const candidate = (p: Pitch, bank_ref: string | null = null, revives: string | null = null) => ({ ...p, bank_ref, revives });

function stubCreate(candidates: unknown[], opts: { pauseFirst?: boolean; bank?: unknown[]; drop?: unknown[] } = {}): CreateMessage & { params: Anthropic.MessageCreateParamsNonStreaming[] } {
  const params: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const fn = (async (p: Anthropic.MessageCreateParamsNonStreaming) => {
    params.push(p);
    if (opts.pauseFirst && params.length === 1) {
      return message([{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'first query' } }], 'pause_turn');
    }
    return message(
      [
        { type: 'server_tool_use', id: 's2', name: 'web_search', input: { query: 'second query' } },
        { type: 'tool_use', id: 't1', name: 'submit_pitches', input: { candidates, bank: opts.bank ?? [], drop: opts.drop ?? [] } },
      ],
      'tool_use',
    );
  }) as CreateMessage & { params: Anthropic.MessageCreateParamsNonStreaming[] };
  fn.params = params;
  return fn;
}

const hit = (i: number): ImageHit => ({ url: `https://news.example.com/${i}.jpg`, thumbnail: `https://t.example.com/${i}.jpg`, width: 1600, height: 1000, domain: 'news.example.com', title: `Jensen Huang photo ${i}`, page: null });

function visualsDeps(over: Partial<VisualsCheckDeps> = {}): VisualsCheckDeps {
  return {
    commonsDepth: async () => 40,
    wikidataQid: async () => 'Q1',
    geocode: async () => ({ lat: 35.68, lon: 139.69 }),
    imageSearch: async () => ({ hits: [hit(1), hit(2), hit(3), hit(4)], usd: 0.001 }),
    look: async ({ hits }) => ({
      tiles: hits.map((_, index) => ({ index, usable: true, watermark: index === 3, ai_art: false, relevant: true, kind: 'event_photo' as const, note: 'a photo' })),
      cost: { vendor: 'anthropic' as const, usd: 0.0005, inputTokens: 3000, outputTokens: 200 },
    }),
    banked: () => null,
    hasLogo: (id) => id === 'nvidia',
    ...over,
  };
}

// ── Ledger ──────────────────────────────────────────────────────────────────

test('seedCells inserts one player cell per player, once', async () => {
  const db = await freshDb();
  const n = await seedCells(db);
  assert.equal(n, allCells().length);
  assert.ok(allCells().every((c) => c.story_type === 'any' && c.era === 'any'));
  assert.equal(new Set(allCells().map((c) => c.player_id)).size, allCells().length);
  assert.equal(await seedCells(db), 0);
});

async function insertCell(db: Queryable, c: { player: string; type: string; era: string; searchedDaysAgo?: number; dueInDays?: number }, now: Date) {
  const searched = c.searchedDaysAgo === undefined ? null : new Date(now.getTime() - c.searchedDaysAgo * DAY).toISOString();
  const due = c.dueInDays === undefined ? null : new Date(now.getTime() + c.dueInDays * DAY).toISOString();
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.cells (player_id, story_type, era, last_searched_at, due_at, searches) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [c.player, c.type, c.era, searched, due, searched ? 1 : 0],
  );
  return rows[0].id;
}

test('pickCells: player cells only, strongest bank first, spread limit, reopened slot', async () => {
  const db = await freshDb();
  const now = new Date('2026-10-28T12:00:00Z');
  const fresh = await insertCell(db, { player: 'sam-altman', type: 'any', era: 'any' }, now);
  const banked = await insertCell(db, { player: 'elon-musk', type: 'any', era: 'any', searchedDaysAgo: 20, dueInDays: -5 }, now);
  const weak = await insertCell(db, { player: 'jensen-huang', type: 'any', era: 'any', searchedDaysAgo: 20, dueInDays: -5 }, now);
  const notDue = await insertCell(db, { player: 'dario-amodei', type: 'any', era: 'any', searchedDaysAgo: 3, dueInDays: 12 }, now);
  const full = await insertCell(db, { player: 'demis-hassabis', type: 'any', era: 'any' }, now);
  const oldGrid = await insertCell(db, { player: 'sundar-pichai', type: 'rivalry', era: 'now' }, now);
  await db.query(`INSERT INTO reel_ai_drama.story_bank (player_id, title, line, strength) VALUES ('elon-musk', 'a', 'a', 0.9), ('jensen-huang', 'b', 'b', 0.2)`);
  for (const t of ['x', 'y']) {
    await db.query(`INSERT INTO reel_ai_drama.pitches (cell_id, title, pitch, event_key, status) VALUES ($1, $2, '{}'::jsonb, $2, 'pooled')`, [full, t]);
  }
  const random = () => 0.5;

  const picked = await pickCells(db, { cells_per_session: 6 }, now, { random });
  assert.deepEqual(picked.map((c) => c.id), [banked, fresh, weak], 'bank 0.9, then a fresh player (0.7), then bank 0.2');
  assert.ok(!picked.some((c) => [notDue, full, oldGrid].includes(c.id)), 'not due, two pooled ideas, and the old grid are never picked');

  const reopened = await pickCells(db, { cells_per_session: 1 }, now, { random, reopen: [{ playerId: 'jensen-huang', reason: 'news: a launch', since: new Date(now.getTime() - DAY).toISOString() }] });
  assert.equal(reopened[0].id, weak, 'a player news reopened gets the reserved slot');
  assert.equal(reopened[0].reopen_reason, 'news: a launch');

  await markSearched(db, weak, { pitchesMade: 2, now, dueDays: 15 });
  const { rows: [after] } = await db.query<Record<string, unknown>>('SELECT * FROM reel_ai_drama.cells WHERE id = $1', [weak]);
  const cell = cellFromRow(after);
  assert.equal(cell.searches, 2);
  assert.equal(cell.reopen_reason, null);
  assert.equal(new Date(cell.due_at!).getTime(), now.getTime() + 15 * DAY);
});

test('newsTouching filters the news pool by player tokens and window', async () => {
  const now = new Date('2026-10-28T12:00:00Z');
  const read = async () => [
    { headline: 'Altman and Musk trade barbs again', url: 'https://a.example/1', publishedAt: new Date(now.getTime() - 2 * DAY).toISOString() },
    { headline: 'Nvidia posts record quarter', url: 'https://a.example/2', publishedAt: new Date(now.getTime() - 30 * DAY).toISOString() },
    { headline: 'A quiet day in markets', url: 'https://a.example/3', publishedAt: now.toISOString() },
    { headline: 'appleseed farming tips', url: 'https://a.example/4', publishedAt: now.toISOString() },
  ];
  const items = await newsTouching({} as Queryable, now, 7, read);
  assert.deepEqual(items.map((i) => i.playerId).sort(), ['elon-musk', 'sam-altman']);
});

// ── Producer ────────────────────────────────────────────────────────────────

test('validatePitch is strict on structure and resolves player ids from the blue-chip list', () => {
  const ok = validatePitch({ ...pitch(), typicality: 0.3 }, { today: TODAY });
  assert.ok(ok.ok);
  const resolved = validatePitch(
    { ...pitch({ cast: [{ name: 'Sam Altman', role: 'CEO', kind: 'person', player_id: 'altman-sam' }] }) },
    { today: TODAY },
  );
  // MD-100: no central_figure on a new pitch; the first person in the cast is its centre (pitchCentral).
  assert.ok(resolved.ok && resolved.pitch.cast[0].player_id === 'sam-altman' && resolved.pitch.central_figure === undefined && pitchCentral(resolved.pitch) === 'Sam Altman');
  const unknown = validatePitch({ ...pitch({ cast: [{ name: 'Jane Doe', role: 'engineer', kind: 'person', player_id: 'jane', want: 'x' }], central_figure: 'Jane Doe' }) }, { today: TODAY });
  assert.ok(unknown.ok && unknown.pitch.cast[0].player_id === null);

  const bad: [Partial<Pitch> | Record<string, unknown>, RegExp][] = [
    [{ story_type: 'heist' }, /story_type/],
    [{ era: 'future' }, /era/],
    [{ brief: '' }, /missing brief/],
    [{ cast: [] }, /no cast/],
    [{ event_date: null }, /no event_date/],
    [{ event_date: '2027-01-01' }, /future/],
    [{ event_date: '2024-02-30' }, /bad event_date/],
    [{ expected_visuals: [{ kind: 'hologram', what: 'x', hint: '' }] }, /visual kind/],
    [{ sources: [] }, /no sources/],
    [{ sources: [{ url: 'not a url', title: 't', publisher: 'p', date: null }] }, /source url/],
  ];
  for (const [over, why] of bad) {
    const v = validatePitch({ ...pitch(), ...over }, { today: TODAY });
    assert.ok(!v.ok && why.test(v.why), `expected ${why} for ${JSON.stringify(over)}`);
  }
});

test('selectPitches keeps the producer\'s ranking and drops what fails', () => {
  const { pitches, dropped } = selectPitches(
    [candidate(pitch({ title: 'First' }), 'B1'), { title: 'Broken' }, candidate(pitch({ title: 'Second' }), null, 'P2'), candidate(pitch({ title: 'Third' }))],
    2,
    TODAY,
  );
  assert.deepEqual(pitches.map((p) => [p.pitch.title, p.bankRef, p.revives]), [['First', 'B1', null], ['Second', null, 'P2']]);
  assert.deepEqual(dropped.map((d) => d.title).sort(), ['Broken', 'Third']);
});

test('producePitches: one player, cached prefix, used stories and bank in, bank and drops out, records cost', async () => {
  const db = await freshDb();
  const create = stubCreate([candidate(pitch({ title: 'Kept' }), 'B1')], {
    pauseFirst: true,
    bank: [{ ref: null, title: 'New one', line: 'Huang bets', event_date: null, story_type: 'big_bet', strength: 1.7 }, { ref: 'B2', title: 'Old', line: 'x', event_date: '1993-04-05', story_type: 'heist', strength: 0.4 }],
    drop: [{ ref: 'B3', why: 'already used' }],
  });
  const used = Array.from({ length: 90 }, (_, i) => ({ ref: `P${i}`, title: `Old ${i}`, event_date: null, protagonist: 'Jensen Huang', status: 'pooled', may_return: 'never' }));
  const cell = { id: 'c', player_id: 'jensen-huang', story_type: 'any', era: 'any', searches: 0, pitches_made: 0, last_searched_at: null, due_at: null, reopen_reason: null, created_at: '' } as const;
  const result = await producePitches(
    { db, create, loadPrompt: () => 'STUB PRODUCER PROMPT', model: 'claude-sonnet-5-5', pitchesPerCell: 3, sessionId: null },
    cell,
    { used, bank: [], news: [], today: TODAY },
  );
  assert.deepEqual(result.pitches.map((p) => [p.pitch.title, p.bankRef]), [['Kept', 'B1']]);
  assert.deepEqual(result.bank.map((b) => [b.title, b.strength, b.story_type]), [['New one', 1, 'big_bet'], ['Old', 0.4, null]]);
  assert.deepEqual(result.drops, [{ ref: 'B3', why: 'already used' }]);
  assert.deepEqual(result.queries, ['first query', 'second query']);
  assert.equal(create.params.length, 2);
  const params = create.params[0];
  const system = params.system as Anthropic.TextBlockParam[];
  assert.equal(system[0].text, 'STUB PRODUCER PROMPT');
  assert.ok(system[system.length - 1].cache_control, 'the last system block carries the cache breakpoint');
  assert.deepEqual(params.tool_choice, { type: 'auto' });
  const user = JSON.parse(String((params.messages[0] as { content: string }).content));
  assert.equal(user.already_used.length, 80);
  assert.equal(user.research_top, 3);
  assert.equal(user.player.name, 'Jensen Huang');
  const { rows } = await db.query<{ component: string; vendor: string; web_searches: number; usd: unknown }>('SELECT * FROM reel_ai_drama.cost_events');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].component, 'producer');
  assert.equal(rows[0].vendor, 'anthropic');
  assert.equal(Number(rows[0].web_searches), 4);
  assert.ok(Number(rows[0].usd) > 0 && Math.abs(Number(rows[0].usd) - result.usd) < 1e-6);
});

// ── Dedupe ──────────────────────────────────────────────────────────────────

async function insertPast(db: Queryable, p: Pitch, status = 'pooled') {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.pitches (title, pitch, event_key, event_date, status) VALUES ($1, $2::jsonb, $3, $4::date, $5) RETURNING id`,
    [p.title, JSON.stringify(p), eventKey(p), p.event_date, status],
  );
  return rows[0].id;
}

test('eventKey ignores wording; findDuplicate runs fingerprint, similarity, then Jev on borderline only', async () => {
  const base = pitch();
  assert.equal(eventKey(base), eventKey(pitch({ title: 'Completely different words', logline: 'Other', event_date: '1996-03-20' })));
  assert.notEqual(eventKey(base), eventKey(pitch({ event_date: '1997-03-01' })));

  const db = await freshDb();
  const transport = stubJev((_s, key) => (key === 'pair_0' ? 0.9 : 0.1));
  const jev = new RecordingDramaJevRunner(transport, db, { mode: 'development' });

  const original = await insertPast(db, base);
  const exact = await findDuplicate(db, jev, pitch({ title: 'Reworded' }));
  assert.equal(exact?.duplicateOf, original);
  assert.match(exact!.why, /fingerprint/);
  assert.equal(transport.calls.length, 0);

  // Same cast and month but a different story type: not the same key, very similar → Jev decides.
  const borderline = pitch({ title: 'A dinner in Tokyo', story_type: 'deal', scene: 'A dinner.' });
  const s = similarity(borderline, base);
  assert.ok(s >= 0.45 && s < 0.85, `borderline similarity, got ${s}`);
  const viaJev = await findDuplicate(db, jev, borderline);
  assert.equal(viaJev?.duplicateOf, original);
  assert.match(viaJev!.why, /Jev/);
  assert.equal(transport.calls.length, 1);
  const { rows: logs } = await db.query<{ question_set_id: string }>('SELECT question_set_id FROM reel_ai_drama.jev_logs');
  assert.equal(logs[0].question_set_id, 'reel-ai-drama-same-event-v1');

  const unrelated = pitch({
    title: 'A lab founder walks out',
    cast: [{ name: 'Dario Amodei', role: 'founder', kind: 'person', player_id: 'dario-amodei', want: 'safety' }],
    central_figure: 'Dario Amodei',
    event_date: '2021-01-01',
    story_type: 'founding_moment',
    era: 'scale_up',
  });
  assert.equal(await findDuplicate(db, jev, unrelated), null);
  assert.equal(transport.calls.length, 1, 'no Jev call for a clearly different event');

  const noJev = stubJev(() => 0.1);
  assert.equal(await findDuplicate(db, new RecordingDramaJevRunner(noJev, db, { mode: 'development' }), borderline), null);
});

// ── Scores ──────────────────────────────────────────────────────────────────

test('score combination: drama v7 (= v5, MD-114) weights MD-29 most and caps without a central want; material weights', () => {
  const all = (v: number) => ({ central_want: { score: v }, opposition: { score: v }, bounded_episode: { score: v }, stakes: { score: v }, scene: { score: v }, turn: { score: v }, implication: { score: v }, mostly_spectacle: { noul: 0 } });
  assert.equal(combineDrama(all(4)).score, 1);
  // Drama v9 (iteration 12, players joins the rubric): an all-twos story scores 0.45 (Lucas, 2026-11-08: match the new scoring).
  assert.equal(combineDrama(all(2)).score, 0.45);
  const noWant = combineDrama({ ...all(4), central_want: { score: 1 } });
  assert.equal(noWant.score, 0.45);
  assert.match(noWant.notes.cap, /MD-29/);
  const spectacle = combineDrama({ ...all(4), mostly_spectacle: { noul: 0.8 } });
  assert.equal(spectacle.score, 0.5);
  assert.match(spectacle.notes.cap ?? '', /not people acting on a want/);
  const wantHeavy = combineDrama({ ...all(0), central_want: { score: 4 } }).score;
  const sceneHeavy = combineDrama({ ...all(0), scene: { score: 4 } }).score;
  assert.ok(wantHeavy > sceneHeavy * 2);
  assert.throws(() => combineDrama({ stakes: { score: 2 } }), /central_want/);

  const m = combineMaterial({ famous_faces: { score: 4 }, photographed_events: { score: 4 }, published_artifacts: { score: 0 }, variety: { score: 0 }, named_place: { score: 0 }, era_photos: { score: 0 } });
  assert.equal(m.score, 0.45);
  assert.equal(DRAMA_SET.id, 'reel-ai-drama-drama-v10');
  assert.equal(DRAMA_SET.version, '10');
  assert.equal(MATERIAL_SET.id, 'reel-ai-drama-material-v1');
});

test('drama v7 (= v5, MD-82, MD-114): no opposition with agency, or no bounded episode, caps the score under the bar', () => {
  const all = { central_want: { score: 4 }, opposition: { score: 4 }, bounded_episode: { score: 4 }, stakes: { score: 4 }, scene: { score: 4 }, turn: { score: 4 }, implication: { score: 4 }, mostly_spectacle: { noul: 0 }, announced_plan: { noul: 0 }, about_ai: { noul: 1 } };
  assert.equal(combineDrama(all).score, 1);
  const noOpponent = combineDrama({ ...all, opposition: { score: 1 } });
  assert.equal(noOpponent.score, 0.45);
  assert.match(noOpponent.notes.cap ?? '', /opposition/);
  const saga = combineDrama({ ...all, bounded_episode: { score: 0 } });
  assert.equal(saga.score, 0.45);
  assert.match(saga.notes.cap ?? '', /bounded episode/);
  // A named opponent with a guessed motive (2) is not capped, only weighed down.
  const guessed = combineDrama({ ...all, opposition: { score: 2 } }).score;
  assert.ok(guessed < 1 && guessed > 0.45);
  assert.throws(() => combineDrama({ central_want: { score: 4 }, stakes: { score: 4 }, scene: { score: 4 }, turn: { score: 4 }, implication: { score: 4 } }), /opposition/);
  assert.ok('opposition' in DRAMA_SET.questions && 'bounded_episode' in DRAMA_SET.questions);
  assert.ok(!('people' in DRAMA_SET.questions) && !('tension' in DRAMA_SET.questions) && !('episode' in DRAMA_SET.questions));
});


test('question wording never names a calibration story or its people', () => {
  const words = JSON.stringify([DRAMA_SET.questions, MATERIAL_SET.questions]).toLowerCase();
  const names = new Set<string>();
  for (const item of CALIBRATION_ITEMS) for (const c of item.pitch.cast) names.add(c.name.toLowerCase());
  for (const n of [...names, 'chatgpt', 'nobel', 'denny', 'rosewood', 'alphafold', 'stargate', 'deepseek']) assert.ok(!words.includes(n), `question wording mentions ${n}`);
});

// ── Visuals check ───────────────────────────────────────────────────────────

test('visuals card grading: gates and graceful skips', async () => {
  assert.equal(gradeCard({ faces: true, specific: true, kinds: true }), 'green');
  assert.equal(gradeCard({ faces: false, specific: true, kinds: true }), 'amber');
  assert.equal(gradeCard({ faces: true, specific: true, kinds: false }), 'amber');
  assert.equal(gradeCard({ faces: false, specific: true, kinds: false }), 'red');
  assert.equal(gradeCard({ faces: true, specific: false, kinds: true }), 'red');

  const lines: number[] = [];
  const green = await checkVisuals(visualsDeps({ record: async (l) => void lines.push(l.usd) }), pitch(), 0.35);
  assert.equal(green.grade, 'green');
  assert.equal(green.faces[0].found, true);
  assert.ok(green.kinds.includes('person_photo') && green.kinds.includes('logo') && green.kinds.includes('map'));
  assert.equal(green.counts.event_photo, 3, 'the watermarked tile is not counted');
  assert.ok(green.usd < 0.35 && lines.length === 3);

  const noSerper = await checkVisuals(visualsDeps({ imageSearch: null }), pitch({ sources: [{ url: 'https://example.com/a', title: 'a', publisher: '', date: null }] }), 0.35);
  assert.ok(noSerper.gaps.some((g) => /SERPER_API_KEY/.test(g)));
  assert.equal(noSerper.grade, 'red', 'too few story-specific visuals');

  const capped = await checkVisuals(visualsDeps(), pitch(), 0.0015);
  assert.ok(capped.gaps.some((g) => /cost cap/.test(g)));
  assert.ok(capped.usd <= 0.0015);

  const faceless = await checkVisuals(visualsDeps({ commonsDepth: async () => 0, wikidataQid: async () => null }), pitch(), 0.35);
  assert.equal(faceless.grade, 'amber');
  assert.ok(faceless.gaps.some((g) => /central figure/.test(g)));
});

// ── Pool ────────────────────────────────────────────────────────────────────

function row(over: Partial<PitchRow> & { pitch?: Pitch } = {}): PitchRow {
  const p = over.pitch ?? pitch();
  return {
    id: 'r', session_id: null, cell_id: null, origin: 'producer', title: p.title, pitch: p, event_key: eventKey(p), event_date: p.event_date,
    central_player_id: 'jensen-huang', status: 'pooled', duplicate_of: null, reject_reason: null, revive_when: null, drama: null, drama_score: 0.8,
    material: null, material_score: 0.7, visuals_card: null, visuals_grade: 'green', rank_score: null, created_at: '2026-10-20T00:00:00Z',
    updated_at: '2026-10-20T00:00:00Z', made_at: null, ...over,
  };
}

test('rankScore: drama dominates, fresh news with a why-now gets a bonus, stale news fades, history never does', () => {
  const now = new Date('2026-10-28T00:00:00Z');
  const s = DEFAULT_SETTINGS;
  assert.ok(rankScore(row({ drama_score: 0.9, material_score: 0.6 }), s, now) > rankScore(row({ drama_score: 0.8, material_score: 1 }), s, now));
  assert.equal(rankScore(row({ drama_score: 0.5 }), s, now), 0, 'under the drama bar');
  assert.equal(rankScore(row({ material_score: 0.4 }), s, now), 0, 'under the material bar');

  const freshNews = pitch({ event_date: '2026-10-10', why_now: 'it just happened' });
  const fresh = rankScore(row({ pitch: freshNews, event_date: '2026-10-10' }), s, now);
  const plain = rankScore(row({ pitch: { ...freshNews, why_now: null }, event_date: '2026-10-10' }), s, now);
  assert.ok(Math.abs(fresh - plain - 0.05) < 1e-9);

  const oldNews = pitch({ event_date: '2026-05-01' });
  const stale = row({ pitch: oldNews, event_date: '2026-05-01', created_at: '2026-05-10T00:00:00Z' });
  assert.ok(Math.abs(rankScore(stale, s, now) - rankScore(row(), s, now) / 2) < 1e-4, 'news past its window fades');
  assert.equal(rankScore(row(), s, now), rankScore(row(), s, new Date('2030-01-01')), 'history keeps its rank');
  assert.ok(rankScore(row({ visuals_grade: 'amber' }), s, now) < rankScore(row(), s, now));
});

async function insertPooled(db: Queryable, p: Pitch, over: { drama: number; player: string | null; status?: string; createdAt?: string; madeAt?: string | null }) {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reel_ai_drama.pitches (title, pitch, event_key, event_date, central_player_id, status, drama_score, material_score, visuals_grade, created_at, made_at, updated_at)
     VALUES ($1, $2::jsonb, $3, $4::date, $5, $6, $7, 0.7, 'green', $8, $9, $8) RETURNING id`,
    [p.title, JSON.stringify(p), eventKey(p), p.event_date, over.player, over.status ?? 'pooled', over.drama, over.createdAt ?? '2026-10-01T00:00:00Z', over.madeAt ?? null],
  );
  return rows[0].id;
}

test('nextForProduction respects the one-player-per-week spread; tendPool retires stale news', async () => {
  const db = await freshDb();
  const now = new Date('2026-10-28T00:00:00Z');
  const top = await insertPooled(db, pitch({ title: 'Top' }), { drama: 0.95, player: 'jensen-huang' });
  const second = await insertPooled(db, pitch({ title: 'Second', central_figure: 'Nvidia' }), { drama: 0.85, player: 'sam-altman' });
  assert.equal((await nextForProduction(db, DEFAULT_SETTINGS, now))?.id, top);

  await insertPooled(db, pitch({ title: 'Made recently' }), { drama: 0.9, player: 'jensen-huang', status: 'made', madeAt: '2026-10-25T00:00:00Z' });
  assert.equal((await nextForProduction(db, DEFAULT_SETTINGS, now))?.id, second, 'Huang was made three days ago');
  assert.equal((await nextForProduction(db, DEFAULT_SETTINGS, new Date('2026-11-05T00:00:00Z')))?.id, top, 'a week later he is free again');

  const stale = await insertPooled(db, pitch({ title: 'Old news', event_date: '2026-03-01' }), { drama: 0.9, player: 'elon-musk', createdAt: '2026-03-05T00:00:00Z' });
  const result = await tendPool(db, DEFAULT_SETTINGS, now);
  assert.equal(result.retired, 1);
  const { rows } = await db.query<{ status: string; revive_when: string }>('SELECT status, revive_when FROM reel_ai_drama.pitches WHERE id = $1', [stale]);
  assert.equal(rows[0].status, 'retired');
  assert.match(rows[0].revive_when, /why-now/);
  assert.equal(result.rechecked, 2);
});

// ── Session ─────────────────────────────────────────────────────────────────

/** Drama and material by title: titles containing "Dull" score low on drama. */
const titleJev = () =>
  stubJev((state, key) => {
    const title = String(state.title ?? '');
    if (key.startsWith('pair_')) return 0;
    if (key === 'mostly_spectacle') return title.includes('Dull') ? 0.9 : 0.05;
    if (key === 'announced_plan') return 0.05;
    if (key === 'about_ai') return 0.95;
    return title.includes('Dull') ? 1 : 3.6;
  });

test('a stubbed development session fills the pool and writes sessions, searches, cells and pitches', async () => {
  const db = await freshDb();
  let n = 0;
  const create = (async (params: { messages: { content: unknown }[] }) => {
    n += 1;
    // Each pitch has the visited player in its cast (validatePitch checks it).
    const { player } = JSON.parse(String(params.messages[0]!.content)) as { player: { player_id: string; name: string } };
    const lead = { name: player.name, role: 'founder', kind: 'person' as const, player_id: player.player_id, want: 'x' };
    const keys = { central_figure: player.name };
    const strong = pitch({ ...keys, title: `Strong story ${n}`, event_date: `199${n % 10}-0${(n % 9) + 1}-01`, cast: [lead, { name: `Partner ${n}`, role: 'partner', kind: 'person', player_id: null, want: 'y' }] });
    const dull = pitch({ ...keys, title: `Dull story ${n}`, event_date: `201${n}-01-01`, cast: [lead] });
    return message([{ type: 'tool_use', id: 't', name: 'submit_pitches', input: { candidates: [candidate(strong), candidate(dull)], bank: [], drop: [] } }], 'tool_use', { input_tokens: 1000, output_tokens: 500, server_tool_use: { web_search_requests: 1 } });
  }) as unknown as CreateMessage;
  const summary = await runDevelopmentSession(
    {
      db,
      producer: { create, loadPrompt: () => 'stub' },
      jevTransport: titleJev(),
      visuals: visualsDeps(),
      settings: { ...DEFAULT_SETTINGS, cells_per_session: 3, pitches_per_cell: 2, nightly_dev_cap_usd: 3 },
      random: () => 0.5,
      news: async () => [],
      totalQuery: fakeTotalLedger().q,
    },
    { trigger: 'click' },
  );
  assert.equal(summary.status, 'ok', summary.errors.join('\n'));
  assert.equal(summary.cellsSearched, 3);
  assert.equal(summary.pitchesMade, 6);
  assert.equal(summary.pitchesPooled, 3);
  assert.equal(summary.rejected, 3);
  assert.ok(summary.usd > 0);

  const { rows: pitches } = await db.query<{ status: string; reject_reason: string | null; revive_when: string | null; rank_score: unknown; search_id: string | null }>('SELECT status, reject_reason, revive_when, rank_score, search_id FROM reel_ai_drama.pitches');
  assert.ok(pitches.every((p) => p.search_id));
  assert.ok(pitches.filter((p) => p.status === 'rejected').every((p) => /drama/.test(p.reject_reason ?? '') && p.revive_when));
  assert.ok(pitches.filter((p) => p.status === 'pooled').every((p) => Number(p.rank_score) > 0));
  const { rows: [s] } = await db.query<{ status: string; cells_searched: number; pitches_pooled: number }>('SELECT * FROM reel_ai_drama.sessions');
  assert.equal(s.status, 'ok');
  assert.equal(Number(s.pitches_pooled), 3);
  const { rows: searched } = await db.query<{ n: unknown }>('SELECT count(*) AS n FROM reel_ai_drama.cells WHERE searches = 1');
  assert.equal(Number(searched[0].n), 3);
  const { rows: searches } = await db.query<{ pitches_made: number }>('SELECT pitches_made FROM reel_ai_drama.searches');
  assert.deepEqual(searches.map((r) => Number(r.pitches_made)), [2, 2, 2]);
  assert.ok((await nextForProduction(db, DEFAULT_SETTINGS, new Date())) !== null);
});

test('the session respects the nightly development cap', async () => {
  const db = await freshDb();
  await recordCost(db, { mode: 'development', vendor: 'anthropic', component: 'producer', usd: 3.2 });
  let called = 0;
  const create = (async () => {
    called += 1;
    throw new Error('should not be called');
  }) as CreateMessage;
  const summary = await runDevelopmentSession(
    { db, producer: { create, loadPrompt: () => 'stub' }, jevTransport: titleJev(), visuals: visualsDeps(), settings: DEFAULT_SETTINGS, totalQuery: fakeTotalLedger().q },
    { trigger: 'auto' },
  );
  assert.equal(summary.status, 'capped');
  assert.equal(called, 0);
  assert.equal(summary.cellsSearched, 0);

  // Cells run in parallel, so the session launches only the cells the budget left covers.
  const db2 = await freshDb();
  const pricey = (async () => {
    called += 1;
    return message([{ type: 'tool_use', id: 't', name: 'submit_pitches', input: { candidates: [] } }], 'tool_use', { input_tokens: 5_000_000, output_tokens: 100_000 });
  }) as CreateMessage;
  const capped = await runDevelopmentSession(
    { db: db2, producer: { create: pricey, loadPrompt: () => 'stub' }, jevTransport: titleJev(), visuals: visualsDeps(), settings: { ...DEFAULT_SETTINGS, cells_per_session: 4, nightly_dev_cap_usd: CELL_ESTIMATE_USD * 1.5 }, random: () => 0.5, totalQuery: fakeTotalLedger().q },
    { trigger: 'click' },
  );
  assert.equal(capped.status, 'capped');
  assert.equal(capped.cellsSearched, 1);
});

// ── Calibration ─────────────────────────────────────────────────────────────

test('calibration data: 12 makes, 10 near misses with only "Her voice" a make, all unverified', () => {
  assert.equal(CALIBRATION_STORIES.length, 12);
  assert.equal(NEAR_MISSES.length, 10);
  assert.ok(CALIBRATION_STORIES.every((i) => i.verdict === 'make'));
  assert.deepEqual(NEAR_MISSES.filter((i) => i.verdict === 'make').map((i) => i.pitch.title), ['Her voice']);
  for (const item of CALIBRATION_ITEMS) {
    assert.equal(item.unverified, true);
    const v = validatePitch({ ...item.pitch, sources: [{ url: 'https://example.com', title: 't', publisher: 'p', date: null }] }, { today: TODAY });
    assert.ok(v.ok, `${item.id}: ${v.ok ? '' : v.why}`);
  }
});

test('calibration report: passes only when every make outranks every skip and skips fall under the bar', async () => {
  const s = (score: number) => ({ score, notes: {} });
  const scored = CALIBRATION_ITEMS.map((item) => ({ item, drama: s(item.verdict === 'make' ? 0.8 : 0.4), material: s(0.7) }));
  const ok = calibrationReport(scored, 0.7);
  assert.equal(ok.pass, true);
  assert.equal(ok.items.length, 22);
  assert.ok(ok.items.slice(0, 13).every((x) => x.verdict === 'make'));

  const leaky = calibrationReport(scored.map((x) => (x.item.id === 'near-08' ? { ...x, drama: s(0.85) } : x)), 0.7);
  assert.equal(leaky.pass, false);
  assert.deepEqual(leaky.skipsAboveAMake, ['near-08']);
  assert.deepEqual(leaky.skipsOverBar, ['near-08']);

  const underBar = calibrationReport(scored.map((x) => (x.item.verdict === 'skip' ? { ...x, drama: s(0.75) } : x)), 0.7);
  assert.equal(underBar.pass, false, 'ordered right but skips over the bar');
  assert.equal(underBar.skipsAboveAMake.length, 0);

  // runCalibration with a stub Jev keyed on the verdict.
  const makes = new Set(CALIBRATION_ITEMS.filter((i) => i.verdict === 'make').map((i) => i.pitch.title));
  const db = await freshDb();
  const transport = stubJev((state, key) => (key === 'mostly_spectacle' || key === 'announced_plan' ? 0 : key === 'about_ai' ? 1 : makes.has(String(state.title)) ? 3.5 : 1));
  const report = await runCalibration({ jev: new RecordingDramaJevRunner(transport, db, { mode: 'development' }), settings: { drama_bar: 0.7 } });
  assert.equal(report.pass, true);
  assert.equal(transport.calls.length, 44);
});

test('seedCalibrationPitches inserts the 12 as new seed pitches, once', async () => {
  const db = await freshDb();
  assert.equal(await seedCalibrationPitches(db), 12);
  assert.equal(await seedCalibrationPitches(db), 0);
  const { rows } = await db.query<{ origin: string; status: string; central_player_id: string | null }>('SELECT origin, status, central_player_id FROM reel_ai_drama.pitches');
  assert.ok(rows.every((r) => r.origin === 'seed' && r.status === 'new'));
  assert.ok(rows.some((r) => r.central_player_id === 'jensen-huang'));

  // A calibration-trigger session runs the seeds through the normal checks and searches no cells.
  const summary = await runDevelopmentSession(
    { db, producer: { create: (async () => { throw new Error('no producer'); }) as CreateMessage, loadPrompt: () => 'stub' }, jevTransport: titleJev(), visuals: visualsDeps(), settings: DEFAULT_SETTINGS, totalQuery: fakeTotalLedger().q },
    { trigger: 'calibration' },
  );
  assert.equal(summary.cellsSearched, 0);
  assert.equal(summary.pitchesPooled + summary.rejected + summary.duplicates, 12, summary.errors.join('\n'));
  const { rows: left } = await db.query<{ n: unknown }>(`SELECT count(*) AS n FROM reel_ai_drama.pitches WHERE status = 'new'`);
  assert.equal(Number(left[0].n), 0);
});

test('drama v2 caps an announced plan and a story with no AI-world player at the center', () => {
  const all = { central_want: { score: 4 }, opposition: { score: 4 }, bounded_episode: { score: 4 }, stakes: { score: 4 }, scene: { score: 4 }, turn: { score: 4 }, implication: { score: 4 }, mostly_spectacle: { noul: 0 } };
  assert.equal(combineDrama({ ...all, announced_plan: { noul: 0.1 } }).score, 1);
  const announced = combineDrama({ ...all, announced_plan: { noul: 0.8 } });
  assert.equal(announced.score, 0.5);
  assert.match(announced.notes.cap ?? '', /announced plan/);
  const strong = combineDrama({ ...all, announced_plan: { noul: 0 } });
  const cast = (player_id: string | null) => ({ name: 'A', role: 'r', kind: 'person' as const, player_id, want: 'w' });
  const pitchWith = (ids: (string | null)[]) => ({ cast: ids.map(cast) }) as unknown as Parameters<typeof capWithoutPlayer>[1];
  assert.equal(capWithoutPlayer(strong, pitchWith([null, null])).score, 0.45);
  assert.equal(capWithoutPlayer(strong, pitchWith([null, 'openai'])).score, 1);
});

test('drama v3 caps a story that is not about AI', () => {
  const all = { central_want: { score: 4 }, opposition: { score: 4 }, bounded_episode: { score: 4 }, stakes: { score: 4 }, scene: { score: 4 }, turn: { score: 4 }, implication: { score: 4 }, mostly_spectacle: { noul: 0 }, announced_plan: { noul: 0 } };
  assert.equal(combineDrama({ ...all, about_ai: { noul: 0.9 } }).score, 1);
  const off = combineDrama({ ...all, about_ai: { noul: 0.1 } });
  assert.equal(off.score, 0.45);
  assert.equal(off.notes.cap, 'not an AI story');
});

test('trimPool keeps the best floor plus the day’s posts and retires the lowest', async () => {
  const db = await freshDb();
  for (const [i, drama] of [0.9, 0.6, 0.8, 0.7, 0.95].entries()) await insertPooled(db, pitch({ title: `P${i}` }), { drama, player: null });
  const retired = await trimPool(db, { ...DEFAULT_SETTINGS, pool_refill_below: 2, posts_per_day: 1 }, new Date('2026-10-28T00:00:00Z'));
  assert.equal(retired, 2);
  assert.deepEqual((await pooledPitches(db)).map((p) => p.title).sort(), ['P0', 'P2', 'P4']);
});

test('the nightly session goes round after round until it has made its ideas', async () => {
  const db = await freshDb();
  let calls = 0;
  const create = (async () => {
    calls += 1;
    return message([{ type: 'tool_use', id: 't', name: 'submit_pitches', input: { candidates: [] } }], 'tool_use', { input_tokens: 10, output_tokens: 10 });
  }) as unknown as CreateMessage;
  const summary = await runDevelopmentSession(
    { db, producer: { create, loadPrompt: () => 'stub' }, jevTransport: titleJev(), visuals: visualsDeps(), settings: { ...DEFAULT_SETTINGS, cells_per_session: 1, nightly_dev_cap_usd: 100 }, random: () => 0.5, news: async () => [], totalQuery: fakeTotalLedger().q },
    { trigger: 'auto' },
  );
  // Nothing is ever pitched, so only the round limit stops it.
  assert.equal(summary.cellsSearched, 40);
  assert.ok(calls >= 40);
});

// ── Story bank and spread limit ─────────────────────────────────────────────

test('mayReturn: visuals rejects and old no-protagonist rejects may return; drama caps and everything else never', () => {
  assert.match(mayReturn('rejected', 'thin visuals: no face', null), /new visuals/);
  assert.match(mayReturn('rejected', 'drama 0.40 under the bar', 'no central person whose want drives the events (MD-29)'), /one protagonist/);
  assert.equal(mayReturn('rejected', 'drama 0.40 under the bar', 'no protagonist the viewer follows and the turn lands on (MD-29)'), 'never');
  assert.equal(mayReturn('pooled', null, null), 'never');
  assert.equal(mayReturn('rejected', 'duplicate of x', null), 'never');
});

test('usedStories sees a player\'s stories from any cell; writeBank updates, adds and drops; capPlayerPool keeps the best 2', async () => {
  const db = await freshDb();
  const now = new Date('2026-10-28T12:00:00Z');
  const { rows: [{ id: cellId }] } = await db.query<{ id: string }>(`INSERT INTO reel_ai_drama.cells (player_id, story_type, era) VALUES ('jensen-huang', 'rivalry', 'now') RETURNING id`);
  const mk = async (title: string, status: string, extra: { cell?: string | null; reason?: string | null; rank?: number | null; cast?: string } = {}) => {
    const p = pitch({ title, cast: [{ name: 'Jensen Huang', role: 'founder', kind: 'person', player_id: extra.cast ?? 'jensen-huang', widely_known: false }] });
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO reel_ai_drama.pitches (cell_id, title, pitch, event_key, status, reject_reason, rank_score) VALUES ($1, $2, $3::jsonb, $2, $4, $5, $6) RETURNING id`,
      [extra.cell ?? null, title, JSON.stringify(p), status, extra.reason ?? null, extra.rank ?? null],
    );
    return rows[0].id;
  };
  await mk('From the old grid', 'made', { cell: cellId, cast: 'someone-else' });
  const visual = await mk('Cast only, thin visuals', 'rejected', { reason: 'thin visuals: no face' });
  await mk('Not his', 'pooled', { cast: 'someone-else' });
  const used = await usedStories(db, 'jensen-huang');
  assert.deepEqual(used.map((u) => u.title).sort(), ['Cast only, thin visuals', 'From the old grid']);
  assert.equal(used.find((u) => u.id === visual)!.ref, shortRef('P', visual));
  assert.match(used.find((u) => u.id === visual)!.may_return, /new visuals/);

  const { rows: [{ id: sid }] } = await db.query<{ id: string }>(`INSERT INTO reel_ai_drama.sessions (status, mode, trigger) VALUES ('running', 'development', 'click') RETURNING id`);
  await db.query(`INSERT INTO reel_ai_drama.story_bank (player_id, title, line, strength) VALUES ('jensen-huang', 'keep', 'k', 0.5), ('jensen-huang', 'dead', 'd', 0.6)`);
  const before = await bankFor(db, 'jensen-huang');
  const known = new Map(before.map((b) => [b.ref, b.id]));
  const keepRef = before.find((b) => b.title === 'keep')!.ref;
  const deadRef = before.find((b) => b.title === 'dead')!.ref;
  await writeBank(db, 'jensen-huang', sid, {
    bank: [{ ref: keepRef, title: 'keep', line: 'k2', event_date: null, story_type: 'deal', strength: 0.8 }, { ref: null, title: 'new', line: 'n', event_date: '1993-04-05', story_type: null, strength: 0.3 }],
    drops: [{ ref: deadRef, why: 'already used' }],
  }, known, now);
  const after = await bankFor(db, 'jensen-huang');
  assert.deepEqual(after.map((b) => [b.title, b.strength]), [['keep', 0.8], ['new', 0.3]]);

  const { rows: [{ id: cell2 }] } = await db.query<{ id: string }>(`INSERT INTO reel_ai_drama.cells (player_id, story_type, era) VALUES ('jensen-huang', 'any', 'any') RETURNING id`);
  for (const [t, r] of [['a', 0.9], ['b', 0.5], ['c', 0.7]] as const) await mk(t, 'pooled', { cell: cell2, rank: r });
  assert.equal(await capPlayerPool(db, 'jensen-huang', now), 1);
  const { rows: left } = await db.query<{ title: string }>(`SELECT title FROM reel_ai_drama.pitches WHERE cell_id = $1 AND status = 'pooled' ORDER BY title`, [cell2]);
  assert.deepEqual(left.map((r) => r.title), ['a', 'c']);
});
