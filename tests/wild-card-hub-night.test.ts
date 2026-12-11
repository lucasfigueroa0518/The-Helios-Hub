/**
 * Wild Card's night on the server (lib/wild-card/hub/night.ts): stock math, the idea pool's ranking
 * and expiry, a failed charter handing its turn on, the cap stop, and good_until copied to the post
 * row. Canned models (lib/wild-card/hub/stub.ts), an in-memory database (memory.ts), a recorded
 * bucket. No database, no bucket, no model call.
 *
 * Run: env -u DATABASE_URL -u ANTHROPIC_API_KEY npx tsx --test tests/wild-card-hub-night.test.ts
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { renderBrainstormUser, submitBriefTool, submitIdeasTool } from '@/lib/wild-card/ideator/prompts';
import type { Idea } from '@/lib/wild-card/ideator/types';
import { momentDate, validateIdeas } from '@/lib/wild-card/ideator/validate';
import { createSpendTally } from '@/lib/wild-card/trend/llm';
import { nightMakeCount, SETTING_DEFAULTS, type WildCardIdeaRow, type WildCardPostRow, type WildCardSettings } from '@/lib/wild-card/db/types';
import { framePath } from '@/lib/wild-card/hub/frames';
import { memoryHub } from '@/lib/wild-card/hub/memory';
import { nyToday } from '@/lib/wild-card/hub/make';
import { makeOrder, passedMoments, rankPool, runWildCardNight, showIdeas } from '@/lib/wild-card/hub/night';
import { cannedCreate, stubEngine } from '@/lib/wild-card/hub/stub';

const TMP = mkdtempSync(path.join(tmpdir(), 'wc-hub-night-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

// 06:30 UTC on 12-10 is 01:30 in New York, the night's hour.
const NOW = new Date('2026-12-10T06:30:00Z');
const TODAY = '2026-12-10';
const noQ = async () => {
  throw new Error('the test never reaches a database');
};
let n = 0;
const dataDir = () => path.join(TMP, `d${++n}`);

function post(over: Partial<WildCardPostRow> = {}): WildCardPostRow {
  return {
    id: `post-${++n}`, ideaId: null, seedId: null, source: 'backlog', format: 'photo', brief: null, post: null, caption: '', frames: [],
    goodUntil: null, reviewState: 'approved', archiveReason: null, approvedAt: null, archivedAt: null, postedAt: null, contentItemId: null, costUsd: 0,
    createdAt: '2026-12-01T00:00:00.000Z', ...over,
  };
}

function idea(says: string): Idea {
  return {
    id: 'idea-x', cardPostId: null, borrowedTrick: '', says, source: 'Lucas', sourceUrls: [], format: 'photo', tools: ['Wild Card frame kit'],
    hook: 'A hook', cta: 'Save it', facts: [], factors: [], whyItWorks: 'It lands.',
  };
}

function ideaRow(says: string, over: Partial<WildCardIdeaRow> = {}): WildCardIdeaRow {
  return {
    id: `idea-row-${++n}`, idea: idea(says), night: '2026-12-08', seedId: null, rank: null, rankWhy: '', state: 'pooled', momentUntil: null, postId: null,
    createdAt: `2026-12-08T00:00:0${n % 10}.000Z`, updatedAt: '2026-12-08T00:00:00.000Z', ...over,
  };
}

const settings = (over: Partial<WildCardSettings> = {}): WildCardSettings => ({ ...SETTING_DEFAULTS, autoRun: true, ...over });

async function night(o: { db: ReturnType<typeof memoryHub>; engine: ReturnType<typeof stubEngine>; create?: ReturnType<typeof cannedCreate>; settings?: WildCardSettings; runId?: string }) {
  const c = o.create ?? cannedCreate();
  const r = await runWildCardNight({ q: noQ, now: NOW, create: c.create, settings: o.settings ?? settings(), dataDir: dataDir(), tally: createSpendTally(), db: o.db, engine: o.engine, rootDir: TMP, runId: o.runId, log: () => {} });
  return { r, c };
}

test('nyToday and nightMakeCount: the New York date; back to the target, at most max_per_night', () => {
  assert.equal(nyToday(NOW), TODAY);
  assert.equal(nyToday(new Date('2026-12-10T03:00:00Z')), '2026-12-09');
  const s = { stockTarget: 10, maxPerNight: 3 };
  assert.deepEqual([0, 7, 8, 9, 10, 12].map((k) => nightMakeCount(k, s)), [3, 3, 2, 1, 0, 0]);
});

test('stock math: a full stock makes nothing (the trend still runs); posts past good_until leave the stock as moment passed', async () => {
  const live = Array.from({ length: 10 }, () => post());
  const passed = post({ goodUntil: '2026-12-09', reviewState: 'waiting' });
  const posted = post({ postedAt: '2026-12-05T00:00:00Z' });
  const db = memoryHub({ posts: [...live, passed, posted], ideas: [ideaRow('pooled one')] });
  const engine = stubEngine();
  const { r, c } = await night({ db, engine });
  assert.equal(r.stock, 10);
  assert.equal(r.count, 0);
  assert.deepEqual(r.made, []);
  assert.match(r.skipped ?? '', /stock is full \(10 of 10\)/);
  assert.deepEqual(r.archived, [passed.id]);
  assert.equal(db.posts.find((p) => p.id === passed.id)!.archiveReason, 'moment passed');
  assert.equal(engine.trendRuns, 1, 'trend + cards run every night');
  assert.equal(c.requests.length, 0, 'no idea calls when nothing is made');

  // Nine in stock: one to make.
  const db2 = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [ideaRow('the one')] });
  const { r: r2 } = await night({ db: db2, engine: stubEngine() });
  assert.equal(r2.count, 1);
  assert.equal(r2.made.length, 1);
});

test('rankPool and showIdeas: fresh ids map back; rank up to the pool size, past it expired, cuts cut', () => {
  const rows = [ideaRow('a'), ideaRow('b'), ideaRow('c'), ideaRow('d')];
  const { shown, rowOf } = showIdeas(rows);
  assert.deepEqual(shown.map((i) => i.id), ['idea-1', 'idea-2', 'idea-3', 'idea-4']);
  assert.equal(shown[1]!.says, 'b');
  const ranks = rankPool(
    { cuts: [{ ideaId: 'idea-4', reason: 'overlap', rule: null, detail: 'Field Notes did it' }], ranking: [{ ideaId: 'idea-3', why: 'best' }, { ideaId: 'idea-1', why: 'next' }, { ideaId: 'idea-2', why: 'last' }] },
    rowOf,
    2,
  );
  assert.deepEqual(
    ranks.map((r) => [r.id, r.rank, r.state]),
    [[rows[2]!.id, 1, 'pooled'], [rows[0]!.id, 2, 'pooled'], [rows[1]!.id, null, 'expired'], [rows[3]!.id, null, 'cut']],
  );
  assert.match(ranks[3]!.rankWhy, /overlap: Field Notes did it/);
  assert.deepEqual(passedMoments([ideaRow('x', { momentUntil: '2026-12-09' }), ideaRow('y', { momentUntil: TODAY }), ideaRow('z')], TODAY).map((r) => r.idea.says), ['x']);
});

test('idea pool: pooled ideas are ranked with tonight\'s, a passed moment expires first, the pool keeps idea_pool_size', async () => {
  const old = ideaRow('past its moment', { momentUntil: '2026-12-09', rank: 1 });
  const a = ideaRow('alpha', { rank: 2 });
  const b = ideaRow('bravo', { rank: 3 });
  const cut = ideaRow('charlie', { rank: 4 });
  const db = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [old, a, b, cut] });
  // The critic ranks bravo over alpha and cuts charlie; the shown order is the pool's (alpha, bravo, charlie).
  const create = cannedCreate({
    critic: (ids) => ({ cuts: [{ idea_id: ids[2]!, reason: 'overlap', rule: '', detail: 'Field Notes covered it' }], ranking: [ids[1]!, ids[0]!] }),
  });
  const { r } = await night({ db, engine: stubEngine(), create, settings: settings({ ideaPoolSize: 1 }) });
  assert.deepEqual(create.criticSaw, [['idea-1', 'idea-2', 'idea-3']], 'the critic sees the pooled ideas with fresh ids, the expired one gone');
  const state = (id: string) => db.ideas.find((i) => i.id === id)!;
  assert.equal(state(old.id).state, 'expired');
  assert.match(state(old.id).rankWhy, /moment passed/);
  assert.equal(state(b.id).state, 'made', 'the top idea is made');
  assert.equal(state(b.id).postId, r.made[0]);
  assert.equal(state(a.id).state, 'expired', 'past the pool size of 1');
  assert.equal(state(cut.id).state, 'cut');
  assert.equal(r.made.length, 1);
});

test('a failed charter marks its idea failed and hands its turn to the next ranked idea, never retried', async () => {
  const a = ideaRow('alpha');
  const b = ideaRow('bravo');
  const db = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [a, b] });
  const engine = stubEngine({ failCharter: (k) => k === 1 });
  const { r } = await night({ db, engine, runId: 'run-1' });
  assert.equal(engine.charters.length, 2, 'one charter each, no retry');
  assert.equal(r.made.length, 1);
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0]!.error, /charter: .*stub charter failed/);
  const first = db.ideas.find((i) => i.id === r.failures[0]!.ideaId)!;
  assert.equal(first.state, 'failed');
  assert.equal(db.ideas.filter((i) => i.state === 'made').length, 1);
});

test('cap stop: a step whose estimate would pass night_cap_usd stops the night; the idea goes back to the pool', async () => {
  const ideas = [ideaRow('one'), ideaRow('two'), ideaRow('three')];
  const db = memoryHub({ ideas });
  const engine = stubEngine({ trendCostUsd: 0.5, charterCostUsd: 0.4, postCostUsd: 1.0 });
  const { r } = await night({ db, engine, settings: settings({ nightCapUsd: 4 }) });
  assert.equal(r.count, 3);
  assert.equal(r.made.length, 1, 'the second post could not be finished under $4, so its brief is never begun');
  assert.equal(engine.madePosts.length, 1);
  assert.match(r.stopReason ?? '', /stopped before the brief at the \$4\.00 cap/);
  assert.ok(r.costUsd <= 4, `spent ${r.costUsd}`);
  assert.equal(engine.charters.length, 1, 'no charter is paid for a post that cannot be finished');
  assert.equal(db.ideas.filter((i) => i.state === 'pooled').length, 2, 'the stopped idea and the untried one stay pooled');

  // A cap under the trend's estimate stops before anything is spent.
  const db2 = memoryHub({ ideas: [ideaRow('x')] });
  const engine2 = stubEngine();
  const { r: r2 } = await night({ db: db2, engine: engine2, settings: settings({ nightCapUsd: 0.5 }) });
  assert.equal(engine2.trendRuns, 0);
  assert.match(r2.skipped ?? '', /stopped before the trend step/);
  assert.equal(r2.costUsd, 0);
});

test('a made post: waiting, good_until from the brief, JPEG frames under the contract prefix, a spine item, its idea made', async () => {
  const one = ideaRow('a moment idea');
  const db = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [one] });
  const engine = stubEngine();
  const { r } = await night({ db, engine, create: cannedCreate({ goodUntil: '2026-12-20' }) });
  const made = db.posts.find((p) => p.id === r.made[0])!;
  assert.equal(made.goodUntil, '2026-12-20');
  assert.equal(made.brief?.goodUntil, '2026-12-20');
  assert.equal(made.reviewState, 'waiting');
  assert.equal(made.source, 'night');
  assert.equal(made.ideaId, one.id);
  assert.deepEqual(engine.uploads, [framePath(made.id, 1)]);
  assert.match(made.frames[0]!.path, new RegExp(`^wild-card/posts/${made.id}/frame-1\\.jpg$`));
  assert.equal(made.frames[0]!.width, 108);
  assert.equal(db.spine[0]!.nativeRef, made.id);
  assert.equal(db.spine[0]!.ideaRef, `wild_card:idea:${one.id}`);
  assert.equal(made.contentItemId, db.spine[0]!.id);
  assert.equal(db.store.briefLog.length, 1, "the brief joins the log the critic checks overlap against");

  // An evergreen brief leaves good_until null.
  const db2 = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [ideaRow('evergreen')] });
  const { r: r2 } = await night({ db: db2, engine: stubEngine() });
  assert.equal(db2.posts.find((p) => p.id === r2.made[0])!.goodUntil, null);
});

test('moment dates: the schemas ask for them, the date is in the message, validation keeps real days from tonight on', () => {
  assert.ok((submitIdeasTool().input_schema as { properties: { ideas: { items: { required: string[] } } } }).properties.ideas.items.required.includes('moment_until'));
  assert.ok((submitBriefTool().input_schema as { required: string[] }).required.includes('good_until'));
  assert.match(renderBrainstormUser({ poolLines: [], dontCopyLines: [], searches: 3, seed: null, night: TODAY }), /Tonight's date: 2026-12-10\./);
  const errors: string[] = [];
  assert.equal(momentDate('', { key: 'good_until', night: TODAY }, '', errors), null);
  assert.equal(momentDate(undefined, { key: 'good_until', night: TODAY }, '', errors), null);
  assert.equal(momentDate('2026-12-24', { key: 'good_until', night: TODAY }, '', errors), '2026-12-24');
  assert.deepEqual(errors, []);
  momentDate('2026-02-30', { key: 'moment_until', night: TODAY }, '', errors);
  momentDate('2026-12-09', { key: 'moment_until', night: TODAY }, '', errors);
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /not a date/);
  assert.match(errors[1]!, /before tonight/);
  const raw = { ideas: [0, 1, 2].map((i) => ({ card_post_id: '', borrowed_trick: '', factors: [], says: `s${i}`, source: 'x', source_urls: [], format: 'photo', tools: ['t'], hook: [], cta: 'c', facts: [], why_it_works: 'w', moment_until: i === 0 ? '2026-12-31' : '' })) };
  const ok = validateIdeas(raw, { poolIds: new Set(), seeded: true, night: TODAY });
  assert.ok(ok.ok);
  assert.deepEqual(ok.ok && ok.value.map((x) => x.momentUntil), ['2026-12-31', null, null]);

  // A seed that names a format: an idea of another format fails validation; no format, any makeable one passes.
  const mixed = { ideas: raw.ideas.map((x, i) => ({ ...x, format: i === 1 ? 'carousel' : 'photo' })) };
  const refused = validateIdeas(mixed, { poolIds: new Set(), seeded: true, night: TODAY, format: 'photo' });
  assert.equal(refused.ok, false);
  assert.deepEqual(!refused.ok && refused.errors, [`idea 2: format "carousel": Lucas's seed asks for a photo; every idea is a photo`]);
  assert.ok(validateIdeas(mixed, { poolIds: new Set(), seeded: true, night: TODAY, format: null }).ok);
  assert.ok(validateIdeas(raw, { poolIds: new Set(), seeded: true, night: TODAY, format: 'photo' }).ok);
});

test('pool moves reach the engine: an idea archived in the hub is cut at upkeep and never made; a pinned idea is made first', async () => {
  // Shown newest first: alpha, bravo, pinned.
  const a = ideaRow('alpha', { createdAt: '2026-12-08T00:00:09.000Z' });
  const b = ideaRow('bravo', { createdAt: '2026-12-08T00:00:08.000Z' });
  const gone = ideaRow('archived in the hub', { createdAt: '2026-12-08T00:00:06.000Z' });
  const pin = ideaRow('pinned by Lucas', { createdAt: '2026-12-08T00:00:07.000Z' });
  const db = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [a, b, gone, pin], moves: { archived: [gone.id], pinned: [pin.id] } });
  // The critic sees alpha, bravo, pinned (the archived one is already cut), ranks alpha first and would cut the pinned one.
  const create = cannedCreate({ critic: (ids) => ({ cuts: [{ idea_id: ids[2]!, reason: 'overlap', rule: '', detail: 'too close' }], ranking: [ids[0]!, ids[1]!] }) });
  const { r } = await night({ db, engine: stubEngine(), create });
  const state = (id: string) => db.ideas.find((i) => i.id === id)!;
  assert.equal(state(gone.id).state, 'cut');
  assert.equal(state(gone.id).rankWhy, 'archived in the hub');
  assert.equal(create.criticSaw[0]!.length, 3, 'the archived idea is not ranked');
  assert.equal(r.made.length, 1);
  assert.equal(state(pin.id).state, 'made', 'the pin wins over the critic\'s cut and the rank');
  assert.match(state(pin.id).rankWhy, /pinned; the critic would cut it: overlap/);
  assert.equal(state(b.id).state, 'pooled');
  assert.equal(state(pin.id).postId, r.made[0]);
  assert.equal(state(a.id).state, 'pooled');
  assert.equal(db.fills.length, 1, 'the night fills open slots with approved posts');

  // makeOrder: pins in pin order, then rank; a pin the critic left out is still made first.
  const ranks = [
    { id: 'x', rank: 1, rankWhy: '', state: 'pooled' as const },
    { id: 'y', rank: 2, rankWhy: '', state: 'pooled' as const },
    { id: 'z', rank: null, rankWhy: '', state: 'cut' as const },
  ];
  assert.deepEqual(makeOrder(ranks, ['w', 'y', 'z'], new Set(['w', 'x', 'y', 'z'])).map((r) => r.id), ['w', 'y', 'x']);
});

test('frames that fail to upload leave no post row; the idea fails and the next one takes its turn', async () => {
  const db = memoryHub({ posts: Array.from({ length: 9 }, () => post()), ideas: [ideaRow('one'), ideaRow('two')] });
  const engine = stubEngine();
  let uploads = 0;
  engine.upload = async (objectPath) => {
    uploads += 1;
    if (uploads === 1) throw new Error('bucket down');
    engine.uploads.push(objectPath);
  };
  const { r } = await night({ db, engine });
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0]!.error, /frames: bucket down/);
  assert.equal(r.made.length, 1);
  assert.equal(db.posts.length, 10, 'only the made post was written');
  const made = db.posts.find((p) => p.id === r.made[0])!;
  assert.equal(made.frames.length, 1, 'a post row always has its frames');
  assert.equal(made.reviewState, 'waiting');
});
