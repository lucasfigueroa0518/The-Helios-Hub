/**
 * Offline tests for the Wild Card ideator's card pool and its report sections
 * (planning/Wild Card/ideator-contract.md §Builder A). Pure functions plus a temp-dir archive and
 * store; no model calls, no network, no database.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  addBriefLog,
  admitCards,
  ageDaysAt,
  appendArchive,
  applyThumb,
  archivePath,
  dontCopyFrom,
  markUsed,
  newPoolCard,
  planAdmission,
  readArchive,
  strengthAt,
  toArchived,
  upkeep,
} from '@/lib/wild-card/ideator/pool';
import { ideateSkipReason } from '@/lib/wild-card/ideator/night';
import { renderIdeatorSection, renderPoolSection, writeIdeatorPage } from '@/lib/wild-card/ideator/report';
import { DONT_COPY_SHOWN, POOL_SIZE, type ArchivedCard, type BriefResult, type CallStats, type Candidate, type Idea, type IdeatorNight, type PoolCard } from '@/lib/wild-card/ideator/types';
import type { JudgeInput } from '@/lib/wild-card/trend/judge/post';
import { QUESTION_SET_VERSION } from '@/lib/wild-card/trend/judge/questions';
import { rankJudgements } from '@/lib/wild-card/trend/rank';
import { renderRunReport } from '@/lib/wild-card/trend/report';
import { emptyStore, loadStore } from '@/lib/wild-card/trend/store';
import type { InterpretCard, Judgement, Post } from '@/lib/wild-card/trend/types';

// ---------- fixtures ----------

const DAY = 86_400_000;
const NOW = new Date('2026-12-10T00:00:00Z');
const QS = QUESTION_SET_VERSION;
const later = (days: number) => new Date(NOW.getTime() + days * DAY);

/** A full, clean answer set: passes every gate, rides a pop moment (0.8), so-so format travel (0.4). */
function answers(over: Record<string, number | string> = {}): Record<string, number | string> {
  return {
    carried_content: 8,
    carried_format: 6,
    carried_taste: 5,
    carried_circumstance: 3,
    content_fits: 0.9,
    pop_moment: 0.8,
    format_travels: 0.4,
    taste_ours: 0.6,
    personal: 0.1,
    make_content: 0.5,
    make_format: 0.75,
    make_taste: 0.5,
    overall_useful: 7,
    rights_repost: 0.1,
    off_1: 0.05,
    off_2: 0.05,
    off_3: 0.05,
    off_4: 0.05,
    off_5: 0.9,
    off_6: 0.05,
    off_7: 0.05,
    truth_claims: 0.9,
    ...over,
  };
}

function judgement(postId: string, over: Record<string, number | string> = {}): Judgement {
  return { postId, judge: 'haiku', model: 'stub', answers: answers(over), inputTokens: 0, outputTokens: 0, costUsd: 0 };
}

function post(id: string, username: string, ageDays: number): Post {
  return {
    id,
    shortcode: id.replace('ig:', ''),
    permalink: `https://www.instagram.com/p/${id.replace('ig:', '')}/`,
    username,
    source: 'watchlist',
    lane: username,
    format: 'photo',
    takenAt: new Date(NOW.getTime() - ageDays * DAY).toISOString(),
    caption: 'You have been using ChatGPT wrong',
    likes: 1000,
    comments: 50,
    views: null,
    followers: 50_000,
    durationS: null,
    isPaid: false,
    isCollab: false,
    audio: null,
    accountKind: 'creator',
    media: [{ kind: 'image', url: null, file: `media/${id}-0.jpg` }],
    thumbnailUrl: null,
  };
}

function judgeInput(id: string, username: string, ageDays: number): JudgeInput {
  return {
    post: post(id, username, ageDays),
    facts: {
      postId: id,
      username,
      followers: 50_000,
      accountKind: 'creator',
      usualEngagement: 400,
      timesUsual: 2.5,
      isCollab: false,
      audio: null,
      ageDays,
      format: 'photo',
      slideCount: 1,
      durationS: null,
      score: 80,
    },
    images: { postId: id, files: [`media/${id}-0.jpg`, `media/${id}-1.jpg`] },
    comments: [{ text: 'this is so me', likes: 12 }],
  };
}

function interpretCard(id: string, over: Partial<InterpretCard> = {}): InterpretCard {
  return {
    postId: id,
    format: 'photo',
    hook: { words: 'Stop doing this', type: 'command' },
    skeleton: 'One bold line over a photo.',
    look: 'Black text on cream.',
    tone: 'Dry.',
    whyItWorked: ['The line names a habit everyone has.'],
    borrowHow: 'Name one AI habit in one line.',
    borrowWhat: 'A one-line callout of a shared habit.',
    audienceFit: 'Fits people learning AI.',
    model: 'stub',
    costUsd: 0,
    ...over,
  };
}

interface CardOpts {
  page?: string;
  ageDays?: number;
  answers?: Record<string, number | string>;
  /** Overrides the computed strength (admission reads the stored strength only). */
  strength?: number;
  thumb?: 'up' | null;
  questionSet?: string;
  card?: Partial<InterpretCard>;
}

function makeCard(id: string, o: CardOpts = {}): PoolCard {
  const c = newPoolCard({
    input: judgeInput(id, o.page ?? `page_${id}`, o.ageDays ?? 2),
    runDir: '.wild-card/runs/r1',
    judgement: judgement(id, o.answers),
    questionSet: o.questionSet ?? QS,
    card: interpretCard(id, o.card),
    now: NOW,
  });
  return { ...c, strength: o.strength ?? c.strength, thumb: o.thumb ?? null };
}

const ids = (cards: { postId: string }[]) => cards.map((c) => c.postId);
const cand = (postId: string, page: string, usefulness: number): Candidate => ({ postId, page, usefulness });
const NONE: ReadonlySet<string> = new Set();

// ---------- strength and upkeep ----------

test('strength: equals rank usefulness on the night; a pop-moment post scores higher at 5 days than at 9', () => {
  const c = makeCard('ig:pop', { ageDays: 5 });
  assert.equal(ageDaysAt(c.input.post.takenAt, NOW), 5);
  const ranked = rankJudgements('haiku', [c.judgement], [{ ...c.input.facts, ageDays: 5 }]).ranked[0]!;
  assert.equal(c.strength, ranked.usefulness);

  const at5 = strengthAt(c, NOW);
  const at9 = strengthAt(c, later(4));
  assert.equal(at9.ageDays, 9);
  assert.ok(at5.strength > at9.strength, `${at5.strength} > ${at9.strength}`);
  assert.equal(at5.failedGate, null);
  assert.equal(at9.failedGate, 'pop_moment');
});

test('upkeep: re-scores at today\'s age; a passed moment leaves as moment-passed, another gate as gated; thumbs-up stays', () => {
  const pop = makeCard('ig:pop', { ageDays: 5 });
  const steady = makeCard('ig:steady', { ageDays: 5, answers: { pop_moment: 0.1, format_travels: 0.9 } });
  const starred = makeCard('ig:star', { ageDays: 5, thumb: 'up' });
  const offside = makeCard('ig:off', { ageDays: 1, answers: { off_1: 0.9 } });

  const day6 = upkeep([pop, steady, starred, offside], later(1), QS);
  assert.deepEqual(ids(day6.left), ['ig:off']);
  assert.equal(day6.left[0]!.reason, 'gated');
  assert.equal(day6.pool.find((c) => c.postId === 'ig:pop')!.rescoredAt, later(1).toISOString());

  const day9 = upkeep(day6.pool, later(4), QS);
  assert.deepEqual(ids(day9.left), ['ig:pop']);
  assert.equal(day9.left[0]!.reason, 'moment-passed');
  assert.equal(day9.left[0]!.leftAt, later(4).toISOString());
  assert.ok(day9.left[0]!.strength < pop.strength, 'archived with its strength at 9 days');
  assert.deepEqual(ids(day9.pool).sort(), ['ig:star', 'ig:steady']);
  assert.deepEqual(day9.stale, []);
  // Strongest first.
  for (let k = 1; k < day9.pool.length; k++) assert.ok(day9.pool[k - 1]!.strength >= day9.pool[k]!.strength);
});

test('upkeep: stale cards are kept as they are, not re-scored, and listed', () => {
  const stale = makeCard('ig:stale', { ageDays: 9, questionSet: 'wc-judge-old', strength: 0.5 });
  const fresh = makeCard('ig:fresh', { ageDays: 2 });
  const r = upkeep([stale, fresh], NOW, QS);
  assert.deepEqual(r.stale, ['ig:stale']);
  assert.deepEqual(r.left, []);
  const kept = r.pool.find((c) => c.postId === 'ig:stale')!;
  assert.equal(kept.strength, 0.5);
  assert.equal(kept.rescoredAt, stale.rescoredAt);
});

test('upkeep: trims capped cards to POOL_SIZE, weakest out as beaten; thumbs-up sits outside the cap', () => {
  const capped = Array.from({ length: POOL_SIZE + 1 }, (_, i) => makeCard(`ig:c${String(i).padStart(2, '0')}`, { answers: { overall_useful: 2 + i * 0.2 } }));
  const star = makeCard('ig:star', { thumb: 'up', answers: { overall_useful: 1 } });
  const r = upkeep([star, ...capped], NOW, QS);
  assert.deepEqual(ids(r.left), ['ig:c00']);
  assert.equal(r.left[0]!.reason, 'beaten');
  assert.equal(r.pool.length, POOL_SIZE + 1);
  assert.ok(r.pool.some((c) => c.postId === 'ig:star'), 'the weakest card stays because it has a thumbs-up');
});

// ---------- admission ----------

test('planAdmission: room admits; full must beat the weakest (evicts it); not stronger is passed over', () => {
  const pool = [makeCard('ig:a', { page: 'p1', strength: 0.5 })];
  assert.deepEqual(planAdmission(pool, [cand('ig:n', 'p2', 0.1)], NONE, { size: 3 }), { admit: ['ig:n'], evict: [], passed: [] });

  const full = [makeCard('ig:a', { page: 'p1', strength: 0.5 }), makeCard('ig:b', { page: 'p2', strength: 0.3 }), makeCard('ig:c', { page: 'p3', strength: 0.7 })];
  const beat = planAdmission(full, [cand('ig:n', 'p4', 0.4)], NONE, { size: 3 });
  assert.deepEqual(beat, { admit: ['ig:n'], evict: [{ postId: 'ig:b', by: 'ig:n' }], passed: [] });

  const weak = planAdmission(full, [cand('ig:n', 'p4', 0.2), cand('ig:t', 'p5', 0.3)], NONE, { size: 3 });
  assert.deepEqual(weak.admit, []);
  assert.deepEqual(weak.passed, [
    { postId: 'ig:t', why: 'not-stronger' },
    { postId: 'ig:n', why: 'not-stronger' },
  ]);
});

test('planAdmission: a full page must beat that page\'s weakest, which it evicts', () => {
  const pool = [makeCard('ig:a', { page: 'p1', strength: 0.5 }), makeCard('ig:b', { page: 'p1', strength: 0.6 }), makeCard('ig:c', { page: 'p2', strength: 0.2 })];
  const plan = planAdmission(pool, [cand('ig:m', 'p1', 0.4), cand('ig:n', 'p1', 0.55)], NONE, { size: 10, maxPerPage: 2 });
  assert.deepEqual(plan.admit, ['ig:n']);
  assert.deepEqual(plan.evict, [{ postId: 'ig:a', by: 'ig:n' }], 'the page\'s weakest goes, not the pool\'s weakest');
  assert.deepEqual(plan.passed, [{ postId: 'ig:m', why: 'not-stronger' }]);
});

test('planAdmission: in-pool, archived and the nightly limit; candidates go strongest first', () => {
  const pool = [makeCard('ig:a', { page: 'p1', strength: 0.5 })];
  const plan = planAdmission(
    pool,
    [cand('ig:low', 'p4', 0.1), cand('ig:a', 'p1', 0.9), cand('ig:gone', 'p2', 0.8), cand('ig:high', 'p3', 0.7)],
    new Set(['ig:gone']),
    { size: 30, maxNew: 1 },
  );
  assert.deepEqual(plan.admit, ['ig:high']);
  assert.deepEqual(plan.passed, [
    { postId: 'ig:a', why: 'in-pool' },
    { postId: 'ig:gone', why: 'archived' },
    { postId: 'ig:low', why: 'nightly-limit' },
  ]);
});

test('planAdmission: thumbs-up cards count toward neither the cap nor the page limit and are never evicted', () => {
  const pool = [makeCard('ig:star', { page: 'p3', strength: 0.1, thumb: 'up' }), makeCard('ig:a', { page: 'p2', strength: 0.5 })];
  const plan = planAdmission(pool, [cand('ig:n', 'p3', 0.2), cand('ig:m', 'p4', 0.3), cand('ig:z', 'p5', 0.15)], NONE, { size: 2, maxPerPage: 1 });
  // m fills the last capped seat; n (page p3, where only the ★ card sits) then must beat the weakest capped card.
  assert.deepEqual(plan.admit, ['ig:m']);
  assert.deepEqual(plan.evict, []);
  assert.deepEqual(plan.passed, [
    { postId: 'ig:n', why: 'not-stronger' },
    { postId: 'ig:z', why: 'not-stronger' },
  ]);

  const roomy = planAdmission(pool, [cand('ig:n', 'p3', 0.05)], NONE, { size: 2, maxPerPage: 1 });
  assert.deepEqual(roomy.admit, ['ig:n'], 'the ★ card does not fill page p3 or the pool');
});

test('admitCards: a missing entry\'s planned eviction does not happen; evicted cards leave as beaten', () => {
  const pool = [makeCard('ig:x', { page: 'p1', strength: 0.2 }), makeCard('ig:y', { page: 'p2', strength: 0.3 }), makeCard('ig:z', { page: 'p3', strength: 0.9 })];
  const plan = planAdmission(pool, [cand('ig:a', 'page_ig:a', 0.8), cand('ig:b', 'page_ig:b', 0.7)], NONE, { size: 3 });
  assert.deepEqual(plan.admit, ['ig:a', 'ig:b']);
  assert.deepEqual(ids(plan.evict), ['ig:x', 'ig:y']);

  const entryA = makeCard('ig:a', { strength: 0.8 });
  const r = admitCards(pool, [entryA], NOW, { size: 3 });
  assert.deepEqual(ids(r.pool), ['ig:z', 'ig:a', 'ig:y']);
  assert.deepEqual(ids(r.left), ['ig:x']);
  assert.equal(r.left[0]!.reason, 'beaten');
  assert.deepEqual(r.skipped, []);

  const again = admitCards(r.pool, [makeCard('ig:a', { strength: 0.8 })], NOW, { size: 3 });
  assert.deepEqual(again.skipped, ['ig:a']);
});

// ---------- used, thumbs, don't copy ----------

test('markUsed: the card leaves as used with its brief id; an unknown id changes nothing', () => {
  const pool = [makeCard('ig:a'), makeCard('ig:b')];
  const r = markUsed(pool, 'ig:a', '2026-12-10-idea-2', NOW);
  assert.deepEqual(ids(r.pool), ['ig:b']);
  assert.equal(r.left!.reason, 'used');
  assert.equal(r.left!.briefId, '2026-12-10-idea-2');
  assert.equal(r.left!.leftAt, NOW.toISOString());
  const none = markUsed(pool, 'ig:nope', 'x', NOW);
  assert.equal(none.left, null);
  assert.equal(none.pool, pool);
});

test('applyThumb: up marks, down removes, up restores the newest archived copy, unknown throws', () => {
  const pool = [makeCard('ig:a'), makeCard('ig:b')];

  const up = applyThumb(pool, [], 'ig:a', 'up', 'love the pacing', NOW);
  assert.equal(up.restored, false);
  assert.equal(up.left, null);
  const a = up.pool.find((c) => c.postId === 'ig:a')!;
  assert.equal(a.thumb, 'up');
  assert.equal(a.note, 'love the pacing');

  const down = applyThumb(up.pool, [], 'ig:a', 'down', 'too salesy', later(1));
  assert.deepEqual(ids(down.pool), ['ig:b']);
  assert.equal(down.left!.reason, 'thumbs-down');
  assert.equal(down.left!.note, 'too salesy');
  assert.equal(down.left!.thumb, null);

  const older = toArchived({ ...makeCard('ig:x'), strength: 0.1 }, 'beaten', NOW);
  const newer = toArchived({ ...makeCard('ig:x'), strength: 0.42 }, 'used', later(2), 'brief-9');
  const restored = applyThumb(pool, [newer, older], 'ig:x', 'up', null, later(3));
  assert.equal(restored.restored, true);
  const x = restored.pool.find((c) => c.postId === 'ig:x')!;
  assert.equal(x.thumb, 'up');
  assert.equal(x.strength, 0.42, 'the newest archived copy comes back');
  assert.ok(!('reason' in x) && !('leftAt' in x) && !('briefId' in x), 'archive fields dropped');

  // A card that already left can still get a thumbs-down, so it shows under "Don't copy".
  const lateDown = applyThumb(pool, [older], 'ig:x', 'down', null, later(3));
  assert.equal(lateDown.pool, pool);
  assert.equal(lateDown.left!.reason, 'thumbs-down');

  assert.throws(() => applyThumb(pool, [older], 'ig:unknown', 'up', null, NOW), /No card ig:unknown/);
});

test('dontCopyFrom: thumbs-down only, not back in the pool, newest per post, newest first, capped', () => {
  const archive: ArchivedCard[] = [];
  for (let i = 0; i < DONT_COPY_SHOWN + 2; i++) archive.push(toArchived(makeCard(`ig:d${i}`), 'thumbs-down', later(i)));
  archive.push(toArchived(makeCard('ig:d0'), 'thumbs-down', later(30))); // a newer copy of d0
  archive.push(toArchived(makeCard('ig:beaten'), 'beaten', later(40)));
  archive.push(toArchived(makeCard('ig:back'), 'thumbs-down', later(41)));
  archive.push(toArchived(makeCard('ig:changed'), 'thumbs-down', later(42)));
  archive.push(toArchived(makeCard('ig:changed'), 'used', later(43), 'b1')); // restored with a thumbs-up, then used

  const pool = [makeCard('ig:back')];
  const list = dontCopyFrom(archive, pool);
  assert.equal(list.length, DONT_COPY_SHOWN);
  assert.equal(list[0]!.postId, 'ig:d0');
  assert.equal(list[0]!.leftAt, later(30).toISOString());
  assert.equal(new Set(ids(list)).size, list.length, 'one per post');
  for (const id of ['ig:beaten', 'ig:back', 'ig:changed']) assert.ok(!ids(list).includes(id), id);
  for (let k = 1; k < list.length; k++) assert.ok(list[k - 1]!.leftAt >= list[k]!.leftAt);
});

test('addBriefLog: appends, replaces a same-id entry and drops nights older than 30 days', () => {
  const log = [
    { id: '2026-11-01-idea-1', night: '2026-11-01', title: 'Old', cardPostId: null },
    { id: '2026-11-15-idea-2', night: '2026-11-15', title: 'Recent', cardPostId: 'ig:a' },
    { id: '2026-12-10-idea-1', night: '2026-12-10', title: 'First try', cardPostId: 'ig:b' },
  ];
  const next = addBriefLog(log, { id: '2026-12-10-idea-1', night: '2026-12-10', title: 'Tonight', cardPostId: 'ig:b' }, NOW);
  assert.deepEqual(
    next.map((e) => e.title),
    ['Recent', 'Tonight'],
  );
});

// ---------- files ----------

test('archive: round trip in a temp dir; a missing file reads as empty', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-pool-'));
  try {
    const file = archivePath(path.join(dir, 'nested', 'pools.json'));
    assert.equal(file, path.join(dir, 'nested', 'card-archive.jsonl'));
    assert.deepEqual(await readArchive(file), []);
    const a = toArchived(makeCard('ig:a'), 'beaten', NOW);
    const b = toArchived(makeCard('ig:b'), 'used', NOW, 'brief-1');
    const c = toArchived(makeCard('ig:c'), 'thumbs-down', later(1));
    await appendArchive(file, [a]);
    await appendArchive(file, []);
    await appendArchive(file, [b, c]);
    assert.deepEqual(await readArchive(file), [a, b, c]);
    assert.equal((await readFile(file, 'utf8')).trim().split('\n').length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('store: an old file loads with an empty cardPool and briefLog', async () => {
  assert.deepEqual(emptyStore().cardPool, []);
  assert.deepEqual(emptyStore().briefLog, []);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-store-'));
  try {
    const file = path.join(dir, 'pools.json');
    await writeFile(file, JSON.stringify({ version: 1, pools: {}, seen: { 'ig:a': '2026-12-01' }, followers: {}, waiting: {} }));
    const store = await loadStore(file);
    assert.deepEqual(store.cardPool, []);
    assert.deepEqual(store.briefLog, []);
    assert.equal(store.seen['ig:a'], '2026-12-01');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- report sections ----------

const EVIL = '<script>alert("x")</script>';

const stats = (model = 'claude-sonnet-5-5'): CallStats => ({ model, turns: 2, searches: 1, inputTokens: 12_000, outputTokens: 900, costUsd: 0.05 });

function idea(n: number, over: Partial<Idea> = {}): Idea {
  return {
    id: `idea-${n}`,
    cardPostId: 'ig:a',
    borrowedTrick: 'One-line callout',
    says: `Idea ${n} says ${EVIL}`,
    source: 'A news story',
    sourceUrls: ['https://example.com/story', 'javascript:alert(1)'],
    format: 'photo',
    tools: ['Daily Carousels'],
    hook: 'You do this every day',
    cta: 'Save it',
    facts: ['A fact'],
    factors: [],
    whyItWorks: 'It names a habit.',
    ...over,
  };
}

function night(withBrief: boolean): IdeatorNight {
  const brief: BriefResult = {
    brief: {
      id: '2026-12-10-idea-2',
      night: '2026-12-10',
      seed: null,
      ideaId: 'idea-2',
      cardPostId: 'ig:a',
      title: `Why <b>AI</b> forgets`,
      idea: 'What the post says',
      format: 'carousel',
      tools: ['Daily Carousels'],
      borrowedTrick: 'One-line callout',
      hook: 'Your chatbot forgot you',
      cta: 'Follow for more',
      facts: [{ claim: 'Context windows are finite', sourceUrl: 'https://example.com/fact' }],
      droppedFacts: [{ claim: 'A shaky number', why: 'no source' }],
      forTheMaker: '',
      ourClaim: '',
      proof: 0,
      cover: '',
      factors: [],
      stands: true,
    },
    calls: [{ name: 'web_search', input: { query: 'context window' }, ok: true, note: '5 results' }],
    stats: stats(),
  };
  return {
    night: '2026-12-10',
    seed: null,
    poolSize: 2,
    brainstorm: { ideas: [idea(1), idea(2), idea(3, { cardPostId: 'ig:gone' })], calls: [{ name: 'open_card', input: { id: 'ig:a' }, ok: true, note: 'card + 2 images' }], stats: stats() },
    critic: {
      cuts: [{ ideaId: 'idea-3', reason: 'rule', rule: 'off_1', detail: `Breaks ${EVIL}` }],
      ranking: [
        { ideaId: 'idea-2', why: 'Clearest' },
        { ideaId: 'idea-1', why: 'Close second' },
      ],
      winner: 'idea-2',
      why: 'Clearest and makeable',
      stats: stats(),
    },
    briefs: withBrief ? [brief] : [],
    brief: withBrief ? brief.brief : null,
    failures: withBrief ? [] : [{ step: 'brief', error: 'Spend <cap> hit' }],
    warnings: [],
    costUsd: 0.15,
    searches: 2,
  };
}

test('renderPoolSection: escapes HTML, links images relative to the report, badges New and ★, lists who left', () => {
  const a = makeCard('ig:a', { page: 'bad<page>', card: { borrowWhat: `Borrow ${EVIL}` } });
  const star = { ...makeCard('ig:star'), thumb: 'up' as const, note: 'keep <this>' };
  const left = toArchived(makeCard('ig:old', { answers: { off_1: 0.9 } }), 'gated', NOW);
  const html = renderPoolSection({
    pool: [a, star],
    admitted: ['ig:a'],
    left: [left],
    stale: [],
    plan: { admit: ['ig:a', 'ig:lost'], evict: [], passed: [{ postId: 'ig:weak', why: 'not-stronger' }] },
    reportDir: '/repo/.wild-card/runs/r2',
    rootDir: '/repo',
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('@bad&lt;page&gt;'));
  assert.ok(html.includes('keep &lt;this&gt;'));
  assert.ok(html.includes('src="../r1/media/ig%3Aa-0.jpg"'), 'first image, relative to the report page');
  assert.ok(html.includes('>New<') && html.includes('★'));
  assert.ok(html.includes('Left tonight') && html.includes('fails a gate'));
  assert.ok(html.includes('ig:lost'), 'a planned card that was never written is shown');
});

test('renderIdeatorSection: escapes HTML, shows the brief title and every idea id; a night with no brief says why', () => {
  const pool = [makeCard('ig:a')];
  const html = renderIdeatorSection(night(true), pool, '/repo/.wild-card/runs/r2', '/repo');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('Why &lt;b&gt;AI&lt;/b&gt; forgets'));
  for (const id of ['idea-1', 'idea-2', 'idea-3']) assert.ok(html.includes(id), id);
  assert.ok(html.includes('href="https://example.com/fact"'));
  assert.ok(!html.includes('href="javascript:'), 'only http(s) URLs become links');
  assert.ok(html.includes('off_1'));

  const empty = renderIdeatorSection(night(false), pool, '/repo/x', '/repo');
  assert.ok(empty.includes('No brief tonight'));
  assert.ok(empty.includes('Spend &lt;cap&gt; hit'));
});

test('run report: extraSections render after the picked cards; writeIdeatorPage writes a standalone page', async () => {
  const html = renderRunReport({
    runId: 'r1',
    runDir: '/tmp/r1',
    stageCounts: [],
    rejections: [],
    posts: [],
    facts: [],
    images: [],
    judgements: [],
    ranked: [],
    cards: [],
    cost: { scrapeCreatorsCredits: 0, jevUsd: 0, haikuUsd: 0, interpretUsd: 0 },
    extraSections: ['<h2>POOL-MARKER</h2>'],
  });
  const at = html.indexOf('POOL-MARKER');
  assert.ok(at > html.indexOf('picked</h2>') && at < html.indexOf('<h2>Ask us</h2>'));

  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-page-'));
  try {
    const file = await writeIdeatorPage(path.join(dir, 'out', 'ideator.html'), { title: 'Seeded <night>', sections: ['<h2>S1</h2>'] });
    const text = await readFile(file, 'utf8');
    assert.ok(text.startsWith('<!doctype html>') && text.includes('Seeded &lt;night&gt;') && text.includes('<h2>S1</h2>'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('archive: a torn final line is skipped on read and dropped before the next append', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-archive-'));
  const file = path.join(dir, 'card-archive.jsonl');
  const whole = JSON.stringify({ postId: 'ig:a', leftAt: '2026-12-01T00:00:00.000Z', reason: 'beaten', briefId: null });
  await writeFile(file, `${whole}\n{"postId":"ig:b","le`, 'utf8');
  assert.deepEqual((await readArchive(file)).map((c) => c.postId), ['ig:a']);
  await appendArchive(file, [{ postId: 'ig:c', leftAt: '2026-12-02T00:00:00.000Z', reason: 'used', briefId: 'b1' } as unknown as ArchivedCard]);
  assert.deepEqual((await readArchive(file)).map((c) => c.postId), ['ig:a', 'ig:c']);
  await writeFile(file, `{"bad\n${whole}\n`, 'utf8');
  await assert.rejects(readArchive(file), /line 1 is not valid JSON/);
});

test('ideateSkipReason: an empty pool without a seed skips; a seed or a card runs', () => {
  assert.match(ideateSkipReason([], null) ?? '', /pool is empty/);
  assert.equal(ideateSkipReason([], 'a topic'), null);
  assert.equal(ideateSkipReason([{} as PoolCard], null), null);
});
