import assert from 'node:assert/strict';
import test from 'node:test';

import { framePathOf, handleArchive, handleMakeNow, handleSeed, handleUnarchive, seedRefusal, type ReviewDeps } from '@/app/api/wild-card/handlers';
import { wildCardNeeds, wildCardRunwayLine } from '@/lib/content-type/wild-card-needs';
import { createWildCardDescription } from '@/lib/revisions/descriptions/wild-card';
import { wildCardIdeaOf, wildCardIdeas, wildCardPosts } from '@/lib/social-hub/adapters/wild-card';
import type { WildCardHubIdeaRow, WildCardHubPostRow, WildCardRead } from '@/lib/social-hub/queries/wild-card';
import type { Query } from '@/lib/social/store/pg';
import type { Q, WildCardIdeaRow, WildCardPostRow } from '@/lib/wild-card/db/types';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
const I1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const q = (async () => ({ rows: [] })) as unknown as Q;

const post = (id: string, over: Partial<WildCardHubPostRow> = {}): WildCardHubPostRow => ({
  id, idea_id: null, seed_id: null, source: 'night', format: 'carousel', title: 'A title', caption: 'Caption', flags: [],
  frames: [{ path: `wild-card/posts/${id}/frame-1.jpg`, width: 1080, height: 1350 }, { path: `wild-card/posts/${id}/frame-2.jpg`, width: 1080, height: 1350 }],
  good_until: null, review_state: 'waiting', archive_reason: null, approved_at: null, archived_at: null, posted_at: null,
  cost_usd: 1.2, created_at: '2026-12-10T06:00:00Z', updated_at: '2026-12-10T06:00:00Z', ...over,
});
const idea = (over: Partial<WildCardHubIdeaRow> = {}): WildCardHubIdeaRow => ({
  id: I1, says: 'An idea', hook: 'A hook', source: 'trend', link: null, night: '2026-12-10', seed_id: null, rank: 2, rank_why: 'fresh',
  state: 'pooled', moment_until: null, post_id: null, created_at: '2026-12-10T06:00:00Z', updated_at: '2026-12-10T06:00:00Z',
  run_id: null, run_state: null, run_error: null, run_created_at: null, run_started_at: null, ...over,
});
const read = (posts: WildCardHubPostRow[], ideas: WildCardHubIdeaRow[] = []): WildCardRead => ({ posts, ideas, attempts: [], schedules: [], insights: [], requireApproval: true, publishingLive: false });

test('adapter: waiting needs approval, approved waits for a slot, archived reads as rejected and never posts', () => {
  const out = wildCardPosts(read([post(P1), post(P2, { review_state: 'approved', approved_at: '2026-12-10T08:00:00Z' }), post(P3, { review_state: 'archived', archive_reason: 'off brand' })]));
  const by = (id: string) => out.find((p) => p.refs.wildCardPostId === id)!;
  assert.equal(by(P1).status, 'ready');
  assert.equal(by(P1).approval.approvedAt, null);
  assert.equal(by(P2).approval.approvedAt, '2026-12-10T08:00:00.000Z');
  assert.equal(by(P3).status, 'cancelled');
  assert.match(by(P3).approval.note ?? '', /rejected.*off brand/);
  assert.equal(by(P1).media.kind, 'slides');
  assert.match((by(P1).media as { slides: Array<{ src: string }> }).slides[1]!.src, new RegExp(`^/api/wild-card/frames/${P1}/1\\?v=frame-2\\.jpg$`));
});

test('adapter: ideas carry the critic rank as a negative score; made, cut and failed map to pool states', () => {
  const ideas = wildCardIdeas(read([post(P1, { review_state: 'approved', approved_at: '2026-12-10T08:00:00Z' })], [
    idea(), idea({ id: P2, rank: 1, state: 'made', post_id: P1 }), idea({ id: P3, rank: null, state: 'cut' }),
  ]));
  assert.equal(ideas[0]!.id, `wild_card:idea:${I1}`);
  assert.equal(ideas[0]!.score, -2);
  assert.equal(ideas[1]!.state, 'content_ready');
  assert.equal(ideas[2]!.state, 'retired');
  assert.equal(wildCardIdeaOf(`wild_card:idea:${I1}`), I1);
  assert.equal(wildCardIdeaOf('reels:idea:x'), null);
});

test('Needs you: any waiting post, or approved stock under the slots in the next 7 days', () => {
  const approved = (id: string) => post(id, { review_state: 'approved', approved_at: '2026-12-10T08:00:00Z' });
  const posts = (rows: WildCardHubPostRow[]) => wildCardPosts(read(rows));
  // One slot a week: one approved post covers it.
  assert.equal(wildCardNeeds(posts([approved(P1)]), 1 / 7).needsYou, false);
  assert.equal(wildCardNeeds(posts([]), 1 / 7).needsYou, true);
  assert.equal(wildCardNeeds(posts([approved(P1), post(P2)]), 1 / 7).needsYou, true);
  // Archived posts never count either way.
  assert.equal(wildCardNeeds(posts([approved(P1), post(P2, { review_state: 'archived' })]), 1 / 7).needsYou, false);
  const short = wildCardNeeds(posts([approved(P1)]), 2 / 7);
  assert.deepEqual([short.needsYou, short.approved, short.slotsAhead], [true, 1, 2]);
  assert.match(wildCardRunwayLine(short), /^Needs you: 1 approved post for the 2 Wild Card slots/);
});

test('seed: checks before storing; images go up under the seed id before the row', async () => {
  assert.equal(seedRefusal({ topic: ' ' }), 'Say what the post is about.');
  assert.match(seedRefusal({ topic: 'x', link: 'ftp://x' }) ?? '', /http/);
  assert.match(seedRefusal({ topic: 'x', format: 'reel' }) ?? '', /format/);
  assert.match(seedRefusal({ topic: 'x', images: [{ type: 'image/gif', bytes: new Uint8Array(1) }] }) ?? '', /JPEG/);
  const uploads: string[] = [];
  let seed: Record<string, unknown> | null = null;
  const out = await handleSeed({
    q, newId: () => P1, upload: async (path) => { uploads.push(path); },
    insertSeed: async (_q, s) => { seed = s as unknown as Record<string, unknown>; return s.id!; },
  }, { topic: ' Our game ', link: 'https://example.com', format: 'photo', images: [{ type: 'image/png', bytes: new Uint8Array(4) }] }, 'me@x');
  assert.equal(out.status, 200);
  assert.deepEqual(uploads, [`wild-card/seeds/${P1}/1.png`]);
  assert.deepEqual(seed, { id: P1, topic: 'Our game', link: 'https://example.com', format: 'photo', notes: null, imagePaths: uploads, createdBy: 'me@x' });
});

test('Make it: only a pooled or failed idea, the state move is the lock, then one make_now run', async () => {
  const runs: unknown[] = [];
  const deps = (state: WildCardIdeaRow['state'], moved = true) => ({
    q, getIdea: async () => ({ id: I1, state } as WildCardIdeaRow), moveIdeaState: async () => moved,
    insertRun: async (_q: Q, r: unknown) => { runs.push(r); return 'run-1'; },
  });
  assert.equal((await handleMakeNow(deps('made'), { ideaId: `wild_card:idea:${I1}` }, null)).status, 409);
  assert.equal((await handleMakeNow(deps('pooled', false), { ideaId: I1 }, null)).status, 409);
  assert.equal(runs.length, 0);
  const ok = await handleMakeNow(deps('failed'), { ideaId: `wild_card:idea:${I1}` }, 'me@x');
  assert.equal(ok.status, 200);
  assert.deepEqual(runs, [{ kind: 'make_now', ref: I1, payload: { by: 'me@x' } }]);

  // The run can't be written: the state move is undone, so the idea is not stuck as queued.
  const moves: unknown[] = [];
  const broken = {
    q, getIdea: async () => ({ id: I1, state: 'pooled' } as WildCardIdeaRow),
    moveIdeaState: async (_q: Q, id: string, from: WildCardIdeaRow['state'][], to: WildCardIdeaRow['state']) => (moves.push([id, from, to]), true),
    insertRun: async () => { throw new Error('connection reset'); },
  };
  const failed = await handleMakeNow(broken, { ideaId: I1 }, 'me@x');
  assert.equal(failed.status, 500);
  assert.match(String(failed.body.error), /could not be queued.*connection reset/);
  assert.deepEqual(moves, [[I1, ['pooled', 'failed'], 'make_requested'], [I1, ['make_requested'], 'pooled']]);
});

test('archive passes the one-line reason to the type action; unarchive refuses a passed moment', async () => {
  let note: unknown;
  const review = (p: Partial<WildCardPostRow>): ReviewDeps => ({
    q, today: () => '2026-12-10', setReviewState: async () => {},
    getPost: async () => ({ reviewState: 'archived', postedAt: null, goodUntil: null, ...p } as WildCardPostRow),
    actions: async () => ({ reject: async (_t, _by, input) => { note = input?.note; return { ok: true, note: 'Archived.' }; } }),
  });
  assert.equal((await handleArchive(review({}), { postId: P1, reason: ' too\n  salesy ' }, 'me')).status, 200);
  assert.equal(note, 'too salesy');
  assert.equal((await handleUnarchive(review({ goodUntil: '2026-12-09' }), { postId: P1 }, 'me')).status, 409);
  assert.equal((await handleUnarchive(review({}), { postId: P1 }, 'me')).status, 200);
  assert.equal(framePathOf([{ path: 'wild-card/posts/x/frame-1.jpg' }], 0), 'wild-card/posts/x/frame-1.jpg');
  assert.equal(framePathOf([{ path: '../secret' }], 0), null);
});

test('revise: the caption changes now ($0); a frame queues one revise run with { instruction, part }; Undo acts on that run', async () => {
  const RUN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const runs: unknown[] = [];
  const patches: unknown[] = [];
  const undone: string[] = [];
  const row = { id: P1, caption: 'Old', frames: [{ path: 'wild-card/posts/p/frame-1.jpg', width: 1, height: 1 }, { path: 'wild-card/posts/p/frame-2.jpg', width: 1, height: 1 }], review_state: 'waiting', posted_at: null, content_item_id: null };
  // The revise run as the runs table holds it: Undo withdraws a queued or running run, undoes a finished one.
  let run: { state: string; previous: boolean; undoneAt: boolean } | null = { state: 'queued', previous: false, undoneAt: false };
  const sql: string[] = [];
  const dbq = (async (text: string) => {
    sql.push(text);
    if (/FROM wild_card\.posts/.test(text)) return { rows: [row] };
    if (/UPDATE wild_card\.runs SET/.test(text)) {
      if (!run || !['queued', 'running'].includes(run.state) || run.undoneAt) return { rows: [] };
      run = { ...run, state: run.state === 'queued' ? 'skipped' : run.state, undoneAt: true };
      return { rows: [{ id: RUN }] };
    }
    if (/FROM wild_card\.runs WHERE id/.test(text)) return { rows: run ? [{ state: run.state, has_previous: run.previous, undone: run.undoneAt }] : [] };
    return { rows: [] };
  }) as unknown as Query;
  const desc = createWildCardDescription({
    insertRun: async (_q, r) => { runs.push(r); return RUN; }, logReview: async () => {},
    updatePost: async (_q, _id, p) => { patches.push(p); }, unschedule: async () => ({ ok: true, note: '' }),
    undoRevise: async (_q, runId) => { undone.push(runId); },
  });
  const refs = { wildCardPostId: P1 };
  const meter = { spend() {}, spent: 0 };
  assert.equal(desc.estimate('wording'), 0.3);
  const cap = await desc.revise({ q: dbq, refs, meter, interpretation: { vertical: 'wild_card', part: { kind: 'caption', key: 'caption' }, fixKind: 'wording', stageTag: 'caption', instruction: 'shorter', args: { value: 'New' } } });
  assert.equal(cap.ok, true);
  assert.deepEqual(patches, [{ caption: 'New' }]);
  const frame = await desc.revise({ q: dbq, refs, meter, interpretation: { vertical: 'wild_card', part: { kind: 'frame', key: '2' }, fixKind: 'photo', stageTag: 'composer', instruction: 'a warmer photo' } });
  assert.equal(frame.ok, true);
  assert.deepEqual(runs, [{ kind: 'revise', ref: P1, payload: { instruction: 'a warmer photo', part: { kind: 'frame', key: '2' } } }]);
  const tooFar = await desc.revise({ q: dbq, refs, meter, interpretation: { vertical: 'wild_card', part: { kind: 'frame', key: '3' }, fixKind: 'photo', stageTag: 'composer', instruction: 'x' } });
  assert.equal(tooFar.ok, false);
  if (!frame.ok || !cap.ok) return;
  assert.equal((frame.before.copy as { reviseRunId?: string }).reviseRunId, RUN, 'the run id rides in the captured copy');

  // Queued: withdrawn; the post is not touched.
  await desc.restore({ q: dbq, refs, part: { kind: 'frame', key: '2' }, state: frame.before });
  assert.equal(run?.state, 'skipped');
  assert.equal(patches.length, 1);
  // Running: marked undone (revisePost then writes nothing); the post is not touched.
  run = { state: 'running', previous: false, undoneAt: false };
  await desc.restore({ q: dbq, refs, part: { kind: 'frame', key: '2' }, state: frame.before });
  assert.equal(run?.undoneAt, true);
  assert.deepEqual(undone, []);
  // Finished: exactly this run is undone from the version it kept, never another revise's.
  run = { state: 'done', previous: true, undoneAt: false };
  await desc.restore({ q: dbq, refs, part: { kind: 'frame', key: '2' }, state: frame.before });
  assert.deepEqual(undone, [RUN]);
  assert.ok(sql.filter((t) => /wild_card\.runs/.test(t)).every((t) => !/ORDER BY finished_at/.test(t)), 'no newest-run guess');
  // Failed: it never changed the post, so nothing is put back.
  run = { state: 'failed', previous: false, undoneAt: false };
  await desc.restore({ q: dbq, refs, part: { kind: 'frame', key: '2' }, state: frame.before });
  assert.equal(patches.length, 1);
  assert.deepEqual(undone, [RUN]);
  // A direct caption edit has no run: the captured copy comes back.
  await desc.restore({ q: dbq, refs, part: { kind: 'caption', key: 'caption' }, state: cap.before });
  assert.deepEqual(patches.at(-1), { caption: 'Old', frames: row.frames });
});
