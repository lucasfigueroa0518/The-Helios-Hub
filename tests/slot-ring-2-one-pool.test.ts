/**
 * One pool (slotting 2026-11-29 R7, planning/Social Hub/2026-11-29-slotting/CONTRACT.md): the pool's Ideas and Made
 * tabs are one list in ring order, where made is a mark on the idea's row; a made post with no idea row is a row of
 * its own, placed by its score. Offline: built from fixture datasets, no DB, network or model calls.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { poolTabOf } from '@/components/content-type/pool/PoolTabs';
import { typeHubModel } from '@/lib/content-type/model';
import { poolBoard, poolRowKey, poolRows, poolWaiting, type PoolIdeaRow, type PoolPostRow, type PoolRow } from '@/lib/content-type/pool-view';
import type { HubDataset } from '@/lib/social-hub/dataset';
import type { HubIdea, HubPost, TipNote, Vertical } from '@/lib/social-hub/types';
import type { IdeaAdjustment } from '@/lib/social-hub/views/moves';
import { previewDataset } from '@/tests/fixtures/social-hub/preview-dataset';

// Sunday Nov 15 2026, 12:00 PM in New York (EST).
const NOW = new Date('2026-11-15T17:00:00Z');
const TODAY = '2026-11-15';
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const idea = (id: string, score: number | null, over: Partial<HubIdea> = {}): HubIdea => ({
  id, vertical: 'explainers', title: `Topic ${id}`, score, scoreLabel: 'score', state: 'idea_only', hasContent: false, versionCount: 0,
  generatedAt: null, createdAt: '2026-11-15T09:00:00Z', detail: null, ...over,
});

const post = (id: string, over: Partial<HubPost> = {}): HubPost => ({
  id, vertical: 'explainers', format: 'reel', name: `Post ${id}`, description: null, status: 'ready', statusNote: null,
  postedAt: null, publishAt: null, nyDate: null, slot: null, permalink: null, pipelineHref: '/explainers', media: { kind: 'video', src: '/v.mp4' },
  costMicros: null, costNote: null, metrics: {}, history: [], native: [], factorValues: {},
  approval: { required: false, approvedAt: '2026-11-14T18:00:00Z', note: null },
  idea: null, generatedAt: ago(1), versions: [], sources: [], costItemKey: null, refs: {}, ...over,
});

function rowsOf(opts: { ideas: HubIdea[]; posts?: HubPost[]; adjustments?: IdeaAdjustment[]; vertical?: Vertical }) {
  const base = previewDataset();
  const dataset: HubDataset = { ...base, ideas: opts.ideas, posts: opts.posts ?? [], adjustments: opts.adjustments ?? [], dayQuotas: null };
  const model = typeHubModel(dataset, opts.vertical ?? 'explainers', NOW);
  const source = { posts: dataset.posts, dayQuotas: null, adjustments: dataset.adjustments };
  return { rows: poolRows(model, NOW, source), model, source };
}

const keys = (rows: readonly PoolRow[]) => rows.map(poolRowKey);
const ideaRow = (rows: readonly PoolRow[], id: string) => rows.find((r): r is PoolIdeaRow => r.idea?.id === id);
const postRows = (rows: readonly PoolRow[]) => rows.filter((r): r is PoolPostRow => r.idea == null);

test('a made idea keeps its row, with a made mark; it waits for no slot', () => {
  const ideas = [idea('a', 0.9), idea('m', 0.8, { state: 'content_ready', hasContent: true }), idea('b', 0.7)];
  const made = post('pm', { idea: { id: 'm', label: 'Topic m' }, status: 'ready', generatedAt: ago(2) });
  const { rows, model, source } = rowsOf({ ideas, posts: [made] });
  assert.deepEqual(keys(rows), ['a', 'm', 'b']);
  const m = ideaRow(rows, 'm')!;
  assert.deepEqual(m.made, { postId: 'pm', state: 'ready', stateWord: 'Ready', when: 'Not booked yet', madeDaysAgo: 2 });
  assert.equal(m.state, 'ready', 'a made idea reads as its post');
  assert.equal(poolWaiting(m), false);
  assert.equal(m.upNext, true, 'Up next is the first three cards, made or not (D9)');
  assert.equal(m.meta[0], 'Not booked yet', 'its meta line says when the post goes out');
  assert.deepEqual(rows.filter((r) => r.upNext).map(poolRowKey), ['a', 'm', 'b']);
  assert.equal(postRows(rows).length, 0, 'the post is the mark, not a second row');
  // The board never gives the made idea an idea slot; its Up next slot is the one its made post holds on the board.
  const board = poolBoard(model, TODAY, 3, { ...source, now: NOW });
  const filled = board.flatMap((d) => d.slots).filter((s) => s.kind !== 'open');
  assert.ok(!filled.some((s) => s.kind === 'idea' && s.idea?.id === 'm'));
  const held = filled.find((s) => s.post?.id === 'pm')!;
  assert.equal(m.slot?.label, held.label, 'the list and the board agree');
  assert.equal(m.slot?.makes, 'made');
  // A booked post: the mark says when it posts.
  const booked = post('pb', { idea: { id: 'b', label: 'x' }, status: 'scheduled', publishAt: '2026-11-17T18:00:00Z', nyDate: '2026-11-17', generatedAt: ago(0) });
  const again = rowsOf({ ideas, posts: [made, booked] }).rows;
  assert.deepEqual(ideaRow(again, 'b')!.made, { postId: 'pb', state: 'scheduled', stateWord: 'Scheduled', when: 'Posts Tue Nov 17, 1:00 PM', madeDaysAgo: 0 });
});

test('an idea takes its newest made post, a made one over a failed publish', () => {
  const ideas = [idea('a', 0.9, { state: 'content_ready', hasContent: true })];
  const older = post('p-old', { idea: { id: 'a', label: 'x' }, status: 'ready', generatedAt: ago(5) });
  const failed = post('p-failed', { idea: { id: 'a', label: 'x' }, status: 'failed', statusNote: 'Instagram error', generatedAt: ago(1) });
  const { rows } = rowsOf({ ideas, posts: [older, failed] });
  assert.equal(ideaRow(rows, 'a')!.made?.postId, 'p-old');
  assert.equal(postRows(rows).length, 0);
  // Only a failed publish: the mark shows it, and the idea still waits to be made (it can be made again).
  const only = rowsOf({ ideas: [idea('a', 0.9)], posts: [failed] }).rows;
  assert.equal(ideaRow(only, 'a')!.made?.state, 'failed');
  assert.equal(poolWaiting(ideaRow(only, 'a')!), true);
});

test('ring order: a tie between a made and an unmade idea goes to the made one', () => {
  const ideas = [idea('u', 0.5), idea('m', 0.5, { state: 'content_ready', hasContent: true }), idea('top', 0.9)];
  const made = post('pm', { idea: { id: 'm', label: 'x' } });
  const { rows } = rowsOf({ ideas, posts: [made] });
  assert.deepEqual(keys(rows), ['top', 'm', 'u']);
  assert.deepEqual(rows.map((r) => r.position), [1, 2, 3]);
});

test('ring order: a made post whose idea left the queue gets its own row by score; a tie goes to it, pins stay on top', () => {
  // `done` was approved and posted: its idea is not open, so the post is its own row, scored by its idea (0.5).
  const ideas = [
    idea('hi', 0.9), idea('tie', 0.5), idea('lo', 0.3), idea('pinned', 0.1),
    idea('done', 0.5, { state: 'published', hasContent: true }),
  ];
  const posted = post('pp', { idea: { id: 'done', label: 'x' }, status: 'published', postedAt: ago(1), nyDate: '2026-11-14', generatedAt: ago(2) });
  const pin: IdeaAdjustment = { id: 'a1', vertical: 'explainers', ideaId: 'pinned', nyDate: TODAY, kind: 'pin', createdAt: '2026-11-15T10:00:00Z' };
  const { rows } = rowsOf({ ideas, posts: [posted], adjustments: [pin] });
  assert.deepEqual(keys(rows), ['pinned', 'hi', 'explainers:made:pp', 'tie', 'lo']);
  const row = postRows(rows)[0]!;
  assert.equal(row.score, 0.5);
  assert.equal(row.number, '0.50');
  assert.equal(row.made.state, 'posted');
  assert.equal(row.upNext, false, 'a posted card is past its turn');
  assert.deepEqual(rows.filter((r) => r.upNext).map(poolRowKey), ['pinned', 'hi', 'tie']);
});

test('a made post with no source idea is its own row; with no score it goes after every scored row', () => {
  // Carousels: a post with no story_id names no idea.
  const ideas = [idea('s1', 4, { vertical: 'carousels' }), idea('s2', 3, { vertical: 'carousels' })];
  const loose = post('pc', { vertical: 'carousels', format: 'feed', idea: null, media: { kind: 'slides', slides: [] } as never, status: 'ready', generatedAt: ago(1) });
  const { rows } = rowsOf({ ideas, posts: [loose], vertical: 'carousels' });
  assert.deepEqual(keys(rows), ['s1', 's2', 'carousels:made:pc']);
  const row = postRows(rows)[0]!;
  assert.equal(row.idea, null);
  assert.equal(row.post.id, 'pc');
  assert.equal(row.score, null);
  assert.equal(row.made.postId, 'pc');
  assert.deepEqual(row.meta, ['Not booked yet', 'made 1 d ago', 'archives in 29 d']);
  // Last Few Days builds each post from the whole list: its post is a row of its own, and its items stay listed.
  const lfdIdeas = [idea('l1', -1, { vertical: 'last_few_days' }), idea('l2', -2, { vertical: 'last_few_days' })];
  const lfd = post('pl', { vertical: 'last_few_days', idea: { id: 'lfd:2026-11-14', label: 'Last Few Days for 2026-11-14' }, status: 'published', postedAt: ago(1), nyDate: '2026-11-14' });
  const list = rowsOf({ ideas: lfdIdeas, posts: [lfd], vertical: 'last_few_days' }).rows;
  assert.deepEqual(keys(list), ['l1', 'l2', 'last_few_days:made:pl']);
});

test('Field Notes: a post holding several tips marks every tip it holds', () => {
  const tip = (id: string, score: number, over: Partial<HubIdea> = {}) => idea(`field_notes:tip:${id}`, score, { vertical: 'field_notes', title: `Tip ${id}`, ...over });
  const made = { state: 'content_ready' as const, hasContent: true };
  const ideas = [tip('t1', 0.9, made), tip('t2', 0.8, made), tip('t3', 0.7, made), tip('t4', 0.6)];
  const note = (subject: string): TipNote => ({ subject, kind: null, want: null, knowHow: null, name: null, tryIt: null });
  // The post names its first tip; row.tips (tipNotes) holds all three.
  const fn = post('pf', { vertical: 'field_notes', format: 'feed', idea: { id: 'field_notes:tip:t1', label: 'Tip t1' }, tipNotes: [note('Tip t1'), note('Tip t2'), note('Tip t3')], status: 'ready', generatedAt: ago(1) });
  const { rows } = rowsOf({ ideas, posts: [fn], vertical: 'field_notes' });
  for (const id of ['t1', 't2', 't3']) assert.equal(ideaRow(rows, `field_notes:tip:${id}`)!.made?.postId, 'pf', `${id} carries the mark`);
  assert.equal(ideaRow(rows, 'field_notes:tip:t4')!.made, null);
  assert.equal(postRows(rows).length, 0);
  // Once approved, the tips leave the open queue: the post is its own row, scored by the mean of its tips (groupScore).
  const approved = ideas.map((i) => (i.id === 'field_notes:tip:t4' ? i : { ...i, state: 'on_deck' as const }));
  const later = rowsOf({ ideas: approved, posts: [{ ...fn, status: 'scheduled', publishAt: '2026-11-17T18:00:00Z', nyDate: '2026-11-17' }], vertical: 'field_notes' }).rows;
  const own = postRows(later);
  assert.equal(own.length, 1);
  assert.ok(Math.abs(own[0]!.score! - 0.8) < 1e-9, 'the mean of 0.9, 0.8 and 0.7');
  assert.deepEqual(keys(later), ['field_notes:made:pf', 'field_notes:tip:t4']);
});

test('rejected, 30-day-old and stale time-sensitive posts give no mark and no row', () => {
  const ideas = [idea('r', 0.9), idea('old', 0.8)];
  const rejected = post('prej', { idea: { id: 'r', label: 'x' }, status: 'failed', approval: { required: true, approvedAt: null, note: 'Rejected' } as never });
  const aged = post('pold', { idea: { id: 'old', label: 'x' }, status: 'ready', generatedAt: ago(30) });
  const loose = post('ploose', { idea: null, status: 'ready', generatedAt: ago(31) });
  const { rows } = rowsOf({ ideas, posts: [rejected, aged, loose] });
  assert.deepEqual(keys(rows), ['r', 'old']);
  assert.ok(rows.every((r) => r.made == null));
  assert.ok(rows.every((r) => r.idea && poolWaiting(r)), 'with no mark, both still wait to be made');
  // Time-sensitive (Carousels): an unapproved post a week old is stale.
  const unapproved = { required: true, approvedAt: null, note: null };
  const cIdeas = [idea('c1', 4, { vertical: 'carousels' })];
  const stale = post('pstale', { vertical: 'carousels', idea: { id: 'c1', label: 'x' }, status: 'ready', generatedAt: ago(7), approval: unapproved });
  const staleLoose = post('pstale2', { vertical: 'carousels', idea: null, status: 'ready', generatedAt: ago(8), approval: unapproved });
  const c = rowsOf({ ideas: cIdeas, posts: [stale, staleLoose], vertical: 'carousels' }).rows;
  assert.deepEqual(keys(c), ['c1']);
  assert.equal(c[0]!.made, null);
});

test('an archived idea takes its made post with it', () => {
  const ideas = [idea('a', 0.9), idea('m', 0.8, { state: 'content_ready', hasContent: true })];
  const archive: IdeaAdjustment = { id: 'a2', vertical: 'explainers', ideaId: 'm', nyDate: TODAY, kind: 'archive', createdAt: '2026-11-15T10:00:00Z' };
  const { rows } = rowsOf({ ideas, posts: [post('pm', { idea: { id: 'm', label: 'x' } })], adjustments: [archive] });
  assert.deepEqual(keys(rows), ['a']);
});

test('tabs are Pool | Settings; an older ideas or made link opens the Pool', () => {
  assert.equal(poolTabOf('ideas'), 'pool');
  assert.equal(poolTabOf('made'), 'pool');
  assert.equal(poolTabOf(undefined), 'pool');
  assert.equal(poolTabOf('pool'), 'pool');
  assert.equal(poolTabOf('settings'), 'settings');
  const tabs = readFileSync('components/content-type/pool/PoolTabs.tsx', 'utf8');
  assert.match(tabs, /export type PoolTab = 'pool' \| 'settings';/);
  assert.match(tabs, /segment\('pool', 'Pool', count\)/);
  assert.doesNotMatch(tabs, /segment\('(ideas|made)'/);
  // Every pool runs the same: no Made list of its own on the screen.
  const screen = readFileSync('components/content-type/pool/PoolScreen.tsx', 'utf8');
  assert.doesNotMatch(screen, /tab === 'made'|tab === 'ideas'|<MadeRow/);
});

test('integration nits: post rows show under every city; the Make it prompt counts idea rows only', () => {
  const screen = readFileSync('components/content-type/pool/PoolScreen.tsx', 'utf8');
  assert.match(screen, /const inGroup = \(r: PoolRow, name: string\) => \(r\.idea \? r\.idea\.group === name : true\);/);
  const queue = readFileSync('components/content-type/PoolQueue.tsx', 'utf8');
  // D9: every card holds a place in Up next and the day's slots, made or not.
  assert.match(queue, /const place = to;/);
  assert.match(queue, /if \(place < topN && !row\.hasContent && generate\)/);
});

test('D2/D7: a dragged made post row sorts at its drag key, and a Later card dragged up stays in Up next', () => {
  const ideas = [idea('a', 0.9), idea('b', 0.8), idea('c', 0.7), idea('d', 0.6)];
  const loose = post('pc', { vertical: 'explainers', idea: null, status: 'ready', generatedAt: ago(1) });
  const at = (ideaId: string, sortKey: number, n: number): IdeaAdjustment => ({ id: `p${n}`, vertical: 'explainers', ideaId, nyDate: TODAY, kind: 'place', sortKey, createdAt: `2026-11-15T10:00:0${n}Z` });
  const before = rowsOf({ ideas, posts: [loose] }).rows;
  assert.deepEqual(keys(before), ['a', 'b', 'c', 'd', 'explainers:made:pc'], 'unscored: after every scored card, so in Later');
  assert.equal(before.at(-1)!.upNext, false);
  // Dragged between a and b (the server's key: 0.01 above b).
  const after = rowsOf({ ideas, posts: [loose], adjustments: [at('explainers:made:pc', 0.81, 1)] }).rows;
  assert.deepEqual(keys(after), ['a', 'explainers:made:pc', 'b', 'c', 'd']);
  const row = postRows(after)[0]!;
  assert.equal(row.placed, true);
  assert.equal(row.effective, 0.81);
  assert.equal(row.upNext, true, 'it stays in Up next after the refresh');
  assert.deepEqual(after.filter((r) => r.upNext).map(poolRowKey), ['a', 'explainers:made:pc', 'b']);
  // A Later idea dragged to the top stays there too.
  const up = rowsOf({ ideas, adjustments: [at('d', 0.91, 2)] }).rows;
  assert.deepEqual(up.filter((r) => r.upNext).map(poolRowKey), ['d', 'a', 'b']);
});

test('a drop on its way: the list, Up next and the board take the order the person sees (seen)', () => {
  const ideas = [idea('a', 0.9), idea('b', 0.8), idea('c', 0.7), idea('d', 0.6)];
  const { model, source } = rowsOf({ ideas });
  const seen = poolRows(model, NOW, { ...source, seen: ['d', 'a', 'b', 'c'] });
  assert.deepEqual(keys(seen), ['d', 'a', 'b', 'c']);
  assert.deepEqual(seen.filter((r) => r.upNext).map(poolRowKey), ['d', 'a', 'b']);
  const first = poolBoard(model, TODAY, 3, { ...source, seen: ['d', 'a', 'b', 'c'], now: NOW }).flatMap((d) => d.slots).find((s) => s.kind === 'idea');
  assert.equal(first?.idea?.id, 'd');
});

test('D12: a made post waiting for approval is a card in the one list; no Needs you band', () => {
  const screen = readFileSync('components/content-type/pool/PoolScreen.tsx', 'utf8');
  assert.doesNotMatch(screen, /pl-band--review|pl-list--review|hidePos/);
  const made = readFileSync('components/content-type/pool/MadeRow.tsx', 'utf8');
  assert.doesNotMatch(made, /hidePos/);
});
