/**
 * Lucas's clicks run by the hub (lib/wild-card/hub/seed.ts): a seed made at once with its own
 * pictures offered first, "Make it", and a revise with Undo. Canned models, an in-memory database,
 * a recorded bucket. No database, no bucket, no model call.
 *
 * Run: env -u DATABASE_URL -u ANTHROPIC_API_KEY npx tsx --test tests/wild-card-seed.test.ts
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { makeAssets } from '@/lib/wild-card/generator/assets';
import { stubPictureDeps, stubPng, type PictureDeps } from '@/lib/wild-card/generator/images';
import type { AssetRow, Charter } from '@/lib/wild-card/generator/types';
import type { Idea } from '@/lib/wild-card/ideator/types';
import { createSpendTally } from '@/lib/wild-card/trend/llm';
import { SETTING_DEFAULTS, type WildCardIdeaRow, type WildCardRunRow, type WildCardSeedRow, type WildCardSettings } from '@/lib/wild-card/db/types';
import { framePath } from '@/lib/wild-card/hub/frames';
import { memoryHub } from '@/lib/wild-card/hub/memory';
import { changedFrames, makeIdeaNow, revisePost, reviseScope, runWildCardSeed, seedText, undoRevise } from '@/lib/wild-card/hub/seed';
import { cannedCreate, stubEngine } from '@/lib/wild-card/hub/stub';

const TMP = mkdtempSync(path.join(tmpdir(), 'wc-seed-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

const NOW = new Date('2026-12-10T15:00:00Z');
const noQ = async () => {
  throw new Error('the test never reaches a database');
};
let n = 0;
const dataDir = () => path.join(TMP, `d${++n}`);
const settings = (over: Partial<WildCardSettings> = {}): WildCardSettings => ({ ...SETTING_DEFAULTS, seedCapUsd: 10, ...over });
const base = (o: { db: ReturnType<typeof memoryHub>; engine: ReturnType<typeof stubEngine>; s?: WildCardSettings; runId?: string }) => ({
  q: noQ, now: NOW, create: cannedCreate().create, settings: o.s ?? settings(), dataDir: dataDir(), tally: createSpendTally(), db: o.db, engine: o.engine, rootDir: TMP, runId: o.runId, log: () => {},
});

function seedRow(over: Partial<WildCardSeedRow> = {}): WildCardSeedRow {
  return { id: `seed-${++n}`, topic: 'A new AI phone assistant', link: 'https://example.com/launch', format: null, notes: 'Use my photos', imagePaths: [], state: 'running', ideaId: null, postId: null, costUsd: 0, error: null, createdBy: 'lucas', createdAt: NOW.toISOString(), ...over };
}

function idea(says: string): Idea {
  return { id: 'idea-x', cardPostId: null, borrowedTrick: '', says, source: 'Lucas', sourceUrls: [], format: 'photo', tools: ['Wild Card frame kit'], hook: 'A hook', cta: 'Save it', facts: [], factors: [], whyItWorks: 'It lands.' };
}

function ideaRow(says: string, over: Partial<WildCardIdeaRow> = {}): WildCardIdeaRow {
  return { id: `idea-row-${++n}`, idea: idea(says), night: '2026-12-09', seedId: null, rank: 1, rankWhy: '', state: 'pooled', momentUntil: null, postId: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...over };
}

const run = (kind: WildCardRunRow['kind'], ref: string, payload: Record<string, unknown> = {}): WildCardRunRow => ({
  id: `run-${++n}`, kind, ref, state: 'running', stopReason: null, made: 0, costUsd: 0, payload, startedAt: NOW.toISOString(), finishedAt: null, createdAt: NOW.toISOString(),
});

// ---------- the post's own pictures, offered first ----------

function charterOf(rows: AssetRow[]): Charter {
  return {
    id: 'c', briefId: 'b', cardPostId: null, createdAt: NOW.toISOString(), model: 'stub',
    glance: { title: 'T', idea: 'I', hook: 'H', borrowedTrick: '', format: 'photo', cta: 'C', facts: [], factors: [], useOfPost: [], borrowed: [], ours: [], carry: [], captionCarries: [], forTheMaker: '', ourClaim: '', proof: 0, cover: '' },
    frames: { usesPost: '', frames: [{ n: 1, job: 'Hook.', seconds: null, elements: rows.map((r) => ({ name: r.element, kind: 'picture', tags: ['message'], what: `the ${r.element}`, text: null, says: null, room: null })) }] },
    direction: { usesPost: '', looks: ['helios-design-system'], color: [], space: [], text: [], durableAssets: [], readingOrder: [] },
    limits: { usesPost: '', lines: [] },
    assets: { usesPost: '', rows },
    checks: { usesPost: '', weakSpots: [], facts: [], landing: [] },
  };
}

test('seed images are offered before any finder: a vision pick uses Lucas\'s picture; a miss falls through to the route', async () => {
  const dir = path.join(TMP, `own${++n}`);
  mkdirSync(dir, { recursive: true });
  const own = path.join(dir, '1.png');
  writeFileSync(own, await stubPng(900, 700, [10, 200, 30]));
  const calls: string[] = [];
  const spy = (deps: PictureDeps): PictureDeps => ({
    ...deps,
    findVerified: async (o) => (calls.push(`find:${o.query}`), deps.findVerified(o)),
    pickPicture: async (o) => (calls.push(`pick:${o.candidates.length}`), deps.pickPicture(o)),
  });
  const rows: AssetRow[] = [{ element: 'phone', tool: 'Verified people, company and product photos', how: 'the phone', inputs: ['Stub Phone'], fallback: 'draw it', usableWhen: 'always', okToShow: 'ours' }];
  const hit = await makeAssets({ charter: charterOf(rows), outDir: path.join(dir, 'post-a'), root: path.join(dir, 'root'), postId: 'p', originalSlides: [], pictures: spy(stubPictureDeps()), seedImages: [own] });
  assert.deepEqual(calls, ['pick:1'], 'the finder never runs when the own picture serves');
  assert.equal(hit.assets[0]!.status, 'ready');
  assert.equal(hit.assets[0]!.source, 'seed:1.png');
  assert.match(hit.assets[0]!.note, /own picture 1 of 1, from Lucas's seed/);

  calls.length = 0;
  const miss = await makeAssets({ charter: charterOf(rows), outDir: path.join(dir, 'post-b'), root: path.join(dir, 'root'), postId: 'p', originalSlides: [], pictures: spy(stubPictureDeps({ visionPicks: false })), seedImages: [own] });
  assert.equal(calls[0], 'pick:1', 'the own pictures are offered first');
  assert.ok(calls.some((c) => c.startsWith('find:')), 'then the row\'s own route runs');
  assert.match(miss.assets[0]!.note, /none of the post's 1 own pictures shows it/);
});

test('a frame-kit row is offered the own pictures too: a pick places Lucas\'s picture, a miss is drawn as before', async () => {
  const dir = path.join(TMP, `own${++n}`);
  mkdirSync(dir, { recursive: true });
  const own = path.join(dir, '1.png');
  writeFileSync(own, await stubPng(900, 700, [10, 200, 30]));
  const rows: AssetRow[] = [{ element: 'game-photo', tool: 'Wild Card frame kit', how: 'one game picture from the uploads', inputs: [], fallback: 'leave it out', usableWhen: 'always', okToShow: 'ours' }];
  const hit = await makeAssets({ charter: charterOf(rows), outDir: path.join(dir, 'kit-a'), root: path.join(dir, 'root'), postId: 'p', originalSlides: [], pictures: stubPictureDeps(), seedImages: [own] });
  assert.equal(hit.assets[0]!.source, 'seed:1.png');
  const miss = await makeAssets({ charter: charterOf(rows), outDir: path.join(dir, 'kit-b'), root: path.join(dir, 'root'), postId: 'p', originalSlides: [], pictures: stubPictureDeps({ visionPicks: false }), seedImages: [own] });
  assert.match(miss.assets[0]!.note, /drawn in the frame's HTML/);
  const none = await makeAssets({ charter: charterOf(rows), outDir: path.join(dir, 'kit-c'), root: path.join(dir, 'root'), postId: 'p', originalSlides: [], pictures: stubPictureDeps() });
  assert.match(none.assets[0]!.note, /^drawn in the frame's HTML/, 'no seed: no pick, drawn as before');
});

test("Lucas's uploads: the row's how names the upload by number; that file is placed as uploaded, free, with no pick", async () => {
  const dir = path.join(TMP, `own${++n}`);
  mkdirSync(dir, { recursive: true });
  const files = [path.join(dir, '1.png'), path.join(dir, '2.png')];
  writeFileSync(files[0]!, await stubPng(600, 600, [200, 10, 10]));
  writeFileSync(files[1]!, await stubPng(600, 600, [10, 10, 200]));
  const calls: string[] = [];
  const spy = (deps: PictureDeps): PictureDeps => ({ ...deps, pickPicture: async (o) => (calls.push('pick'), deps.pickPicture(o)) });
  const row = (element: string, how: string): AssetRow => ({ element, tool: "Lucas's uploads", how, inputs: [], fallback: 'leave it out', usableWhen: 'always', okToShow: 'ours' });
  const out = await makeAssets({ charter: charterOf([row('tile-a', '2: the blue one'), row('tile-b', '#1 the red one'), row('tile-c', '3: past the uploads'), row('tile-d', 'no number')]), outDir: path.join(dir, 'post'), root: path.join(dir, 'root'), postId: 'p', originalSlides: [], pictures: spy(stubPictureDeps()), seedImages: files });
  assert.deepEqual(out.assets.map((a) => a.source ?? null).slice(0, 2), ['seed:2.png', 'seed:1.png']);
  assert.deepEqual(out.assets.slice(0, 2).map((a) => a.costUsd), [0, 0]);
  assert.deepEqual(calls, [], 'no vision pick');
  assert.match(out.assets[2]!.note, /no upload 3 of 2/);
  assert.match(out.assets[3]!.note, /names no number/);
});

// ---------- a seed ----------

test('a seed: its images download to the run folder and reach the maker; the best idea is made, the rest expire', async () => {
  const s = seedRow({ imagePaths: ['wild-card/seeds/x/1.png', 'wild-card/seeds/x/2.jpg'] });
  const db = memoryHub({ seeds: [s] });
  const png = await stubPng(200, 200, [1, 2, 3]);
  const engine = stubEngine({ downloads: { 'wild-card/seeds/x/1.png': png, 'wild-card/seeds/x/2.jpg': png } });
  const o = base({ db, engine });
  const r = await runWildCardSeed({ ...o, seedId: s.id });
  const files = [path.join(o.dataDir, 'seeds', s.id, '1.png'), path.join(o.dataDir, 'seeds', s.id, '2.jpg')];
  assert.deepEqual(engine.madePosts[0]!.seedImages, files);
  assert.ok(files.every((f) => existsSync(f)));
  const post = db.posts.find((p) => p.id === r.postId)!;
  assert.equal(post.source, 'seed');
  assert.equal(post.seedId, s.id);
  assert.equal(post.reviewState, 'waiting');
  const seedNow = db.seeds[0]!;
  assert.equal(seedNow.postId, r.postId);
  assert.equal(seedNow.ideaId, r.ideaId);
  const mine = db.ideas.filter((i) => i.seedId === s.id);
  assert.equal(mine.filter((i) => i.state === 'made').length, 1);
  assert.equal(mine.filter((i) => i.state === 'expired').length, mine.length - 1, 'the seed\'s other ideas never join the night\'s pool');
  assert.match(seedText(s, 2), /Lucas attached 2 pictures/);
});

test('a seed whose first charter fails hands its turn to the next idea; a seed that cannot make anything throws', async () => {
  const db = memoryHub({ seeds: [seedRow()] });
  const engine = stubEngine({ failCharter: (k) => k === 1 });
  const r = await runWildCardSeed({ ...base({ db, engine }), seedId: db.seeds[0]!.id });
  assert.equal(engine.charters.length, 2);
  assert.equal(r.failures.length, 1);
  assert.equal(db.ideas.filter((i) => i.state === 'failed').length, 1);
  assert.ok(r.postId);

  const db2 = memoryHub({ seeds: [seedRow()] });
  await assert.rejects(runWildCardSeed({ ...base({ db: db2, engine: stubEngine(), s: settings({ seedCapUsd: 1 }) }), seedId: db2.seeds[0]!.id }), /stopped before the brief at the \$1\.00 cap \(\$0\.\d+ spent\)/);
});

// ---------- "Make it" ----------

test('"Make it": a pooled idea is made under the seed cap; stopped at the cap it goes back to the pool', async () => {
  const one = ideaRow('make me');
  const db = memoryHub({ ideas: [one] });
  const r = await makeIdeaNow({ ...base({ db, engine: stubEngine() }), ideaId: one.id });
  assert.equal(db.ideas[0]!.state, 'made');
  assert.equal(db.posts.find((p) => p.id === r.postId)!.source, 'make_now');

  const two = ideaRow('too dear');
  const db2 = memoryHub({ ideas: [two] });
  await assert.rejects(makeIdeaNow({ ...base({ db: db2, engine: stubEngine(), s: settings({ seedCapUsd: 0.5 }) }), ideaId: two.id }));
  assert.equal(db2.ideas[0]!.state, 'pooled');
  await assert.rejects(makeIdeaNow({ ...base({ db, engine: stubEngine() }), ideaId: one.id }), /not waiting to be made/);

  // A seed's idea never joins the night's pool: stopped at the cap, it expires instead.
  const s = seedRow({ state: 'done' });
  const four = ideaRow('a pooled seed idea', { seedId: s.id, state: 'make_requested' });
  const db4 = memoryHub({ ideas: [four], seeds: [s] });
  await assert.rejects(makeIdeaNow({ ...base({ db: db4, engine: stubEngine(), s: settings({ seedCapUsd: 0.5 }) }), ideaId: four.id }));
  assert.equal(db4.ideas[0]!.state, 'expired');
  assert.match(db4.ideas[0]!.rankWhy, /"Make it" stopped/);
});

test('a seed that names a format: a brief of another format is refused, and the idea fails', async () => {
  // The canned brief is a carousel.
  const s = seedRow({ format: 'photo', state: 'done' });
  const one = ideaRow('photo please', { seedId: s.id, state: 'make_requested' });
  const db = memoryHub({ ideas: [one], seeds: [s] });
  const engine = stubEngine();
  await assert.rejects(makeIdeaNow({ ...base({ db, engine }), ideaId: one.id }), /the seed asks for a photo, but the brief is a carousel/);
  assert.equal(db.ideas[0]!.state, 'failed');
  assert.equal(engine.charters.length, 0, 'no charter is paid for');
  assert.equal(db.posts.length, 0);
  const free = seedRow({ format: 'carousel', state: 'done' });
  const two = ideaRow('a carousel', { seedId: free.id, state: 'make_requested' });
  const db2 = memoryHub({ ideas: [two], seeds: [free] });
  assert.ok((await makeIdeaNow({ ...base({ db: db2, engine: stubEngine() }), ideaId: two.id })).postId, 'the format it asked for is made');
});

// ---------- revise + Undo ----------

async function madePost() {
  const one = ideaRow('revise me');
  const db = memoryHub({ ideas: [one] });
  const engine = stubEngine();
  const { postId } = await makeIdeaNow({ ...base({ db, engine }), ideaId: one.id });
  return { db, engine, postId: postId! };
}

const stats = { model: 'stub', turns: 1, searches: 0, inputTokens: 0, outputTokens: 0, costUsd: 0.01 };

test('revise the caption: only the caption call and the reviewer run; Undo puts the old caption back', async () => {
  const { db, engine, postId } = await madePost();
  const calls: string[] = [];
  engine.writeCaption = (async (o: { fix?: { orders: string[] }; tally: { costUsd: number } }) => (calls.push(`caption:${o.fix?.orders[0]}`), (o.tally.costUsd += 0.01), { caption: 'A sharper caption.', stats })) as never;
  engine.reviewPost = (async () => (calls.push('review'), { checks: [], fixes: [], stats })) as never;
  const rr = run('revise', postId, { instruction: 'make it punchier', part: { kind: 'caption', key: '' } });
  db.runs.push(rr);
  const out = await revisePost({ ...base({ db, engine, runId: rr.id }), postId, part: { kind: 'caption', key: '' }, instruction: 'make it punchier' });
  assert.deepEqual(calls, ["caption:Lucas's note: make it punchier", 'review']);
  assert.ok(out.costUsd > 0);
  const post = db.posts.find((p) => p.id === postId)!;
  assert.equal(post.caption, 'A sharper caption.');
  assert.equal(post.post?.caption, 'A sharper caption.');
  assert.equal((db.runs[0]!.payload.previous as { caption: string }).caption, 'Stub caption.');
  assert.deepEqual(db.reviewLog.at(-1), { postId, action: 'revise', reason: 'caption: make it punchier', by: null });

  await undoRevise({ q: noQ, runId: rr.id, db });
  assert.equal(db.posts.find((p) => p.id === postId)!.caption, 'Stub caption.');
  await assert.rejects(undoRevise({ q: noQ, runId: rr.id, db }), /already undone/);
});

test('Undo while the revise runs: the run is marked undone, and when it finishes it writes nothing', async () => {
  const { db, engine, postId } = await madePost();
  const rr = run('revise', postId, { instruction: 'shorter', part: { kind: 'caption', key: '' } });
  db.runs.push(rr);
  engine.writeCaption = (async (o: { tally: { costUsd: number } }) => ((o.tally.costUsd += 0.01), { caption: 'Never kept.', stats })) as never;
  // Lucas clicks Undo while the reviewer runs (lib/revisions/descriptions/wild-card.ts WITHDRAW_REVISE_SQL).
  engine.reviewPost = (async () => {
    const r = db.runs.find((x) => x.id === rr.id)!;
    r.payload = { ...r.payload, undoneAt: NOW.toISOString() };
    return { checks: [], fixes: [], stats };
  }) as never;
  const out = await revisePost({ ...base({ db, engine, runId: rr.id }), postId, part: { kind: 'caption', key: '' }, instruction: 'shorter' });
  assert.ok(out.costUsd > 0, 'what it spent is still reported');
  const post = db.posts.find((p) => p.id === postId)!;
  assert.equal(post.caption, 'Stub caption.', 'the Undo stands');
  const after = db.runs.find((x) => x.id === rr.id)!;
  assert.equal(after.payload.previous, undefined, 'no version is recorded for a dropped remake');
  assert.ok(after.payload.undoneAt);
  assert.ok(!db.reviewLog.some((l) => l.action === 'revise' && l.reason === 'caption: shorter'));
});

test('revise one frame: writer + composer in fix mode for that frame; only the changed frame is uploaded under a new name', async () => {
  const { db, engine, postId } = await madePost();
  const calls: string[] = [];
  engine.writeWords = (async (o: { fix: { words: unknown; orders: string[] } }) => (calls.push(`words:${o.fix.orders[0]}`), { words: o.fix.words, stats })) as never;
  engine.composePost = (async (o: { outDir: string; fixOrders: string[] }) => {
    calls.push(`compose:${o.fixOrders[0]}`);
    mkdirSync(o.outDir, { recursive: true });
    const png = path.join(o.outDir, 'frame-1.png');
    writeFileSync(png, await stubPng(108, 135, [0, 0, 0]));
    return { frames: [{ n: 1, html: '<p>new</p>' }], rendered: [{ n: 1, png }], issues: [], attempts: 1, calls: [], stats };
  }) as never;
  engine.writeCaption = (async () => (calls.push('caption'), { caption: 'x', stats })) as never;
  engine.reviewPost = (async () => (calls.push('review'), { checks: [], fixes: [], stats })) as never;
  const before = engine.uploads.length;
  await revisePost({ ...base({ db, engine }), postId, part: { kind: 'frame', key: '1' }, instruction: 'bigger headline' });
  assert.equal(calls.length, 3);
  assert.match(calls[0]!, /^words:.*frame 1.*Lucas's note: bigger headline/);
  assert.equal(calls[1], `compose:${calls[0]!.slice('words:'.length)}`, 'the composer gets the same order');
  assert.equal(calls[2], 'review');
  assert.ok(!calls.includes('caption'), 'the words did not change, so the caption stands');
  const uploaded = engine.uploads.slice(before);
  assert.equal(uploaded.length, 1);
  assert.match(uploaded[0]!, new RegExp(`^wild-card/posts/${postId}/frame-1\\.r\\d{8}T\\d{6}\\.jpg$`));
  assert.notEqual(uploaded[0], framePath(postId, 1));
  assert.equal(db.posts.find((p) => p.id === postId)!.frames[0]!.path, uploaded[0]);
  assert.deepEqual(reviseScope(null), { kind: 'post' });
  assert.deepEqual(reviseScope({ kind: 'frame', key: '3' }), { kind: 'frame', n: 3 });
  assert.deepEqual(changedFrames({ frames: [{ n: 1, html: 'a' }, { n: 2, html: 'b' }] }, { frames: [{ n: 1, html: 'a' }, { n: 2, html: 'c' }, { n: 3, html: 'd' }] }), [2, 3]);
});
