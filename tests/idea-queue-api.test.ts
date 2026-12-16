/** The queue API's parser and the server-side drop key (no database). */
import assert from 'node:assert/strict';
import test from 'node:test';

import { keyFor, parseQueueAction } from '@/lib/content-type/idea-queue';
import type { HubDataset } from '@/lib/social-hub/dataset';

const A = 'explainers:topic:a';
const B = 'explainers:topic:b';

test('parseQueueAction accepts each action and rejects other types’ ideas, bad actions and long lists', () => {
  assert.deepEqual(parseQueueAction({ vertical: 'explainers', action: 'pin', ideaId: A }), { action: 'pin', vertical: 'explainers', ideaId: A });
  assert.deepEqual(parseQueueAction({ vertical: 'explainers', action: 'place', ideaId: A, aboveId: B, belowId: null, up: true }),
    { action: 'place', vertical: 'explainers', ideaId: A, aboveId: B, belowId: null, up: true });
  assert.throws(() => parseQueueAction({ vertical: 'explainers', action: 'pin', ideaId: 'reels:idea:x' }), /Unknown idea/);
  assert.throws(() => parseQueueAction({ vertical: 'nope', action: 'pin', ideaId: A }), /Unknown content type/);
  assert.throws(() => parseQueueAction({ vertical: 'explainers', action: 'delete', ideaId: A }), /action must be/);
  assert.throws(() => parseQueueAction({ vertical: 'explainers', action: 'reorder-pins', order: new Array(201).fill(A) }), /order must/);
  assert.throws(() => parseQueueAction(null), /Unknown content type/);
  // Every type is on the shared queue (Tommy, 2026-11-16): Last Few Days takes pins and archives like the rest.
  assert.deepEqual(parseQueueAction({ vertical: 'last_few_days', action: 'pin', ideaId: 'last_few_days:story:x' }), { action: 'pin', vertical: 'last_few_days', ideaId: 'last_few_days:story:x' });
  assert.deepEqual(parseQueueAction({ vertical: 'last_few_days', action: 'archive', ideaId: 'last_few_days:story:x' }), { action: 'archive', vertical: 'last_few_days', ideaId: 'last_few_days:story:x' });
});

test('keyFor: the key comes from the neighbours the dataset shows, 0.01 off the one it moved toward', () => {
  const idea = (id: string, score: number) => ({ id, vertical: 'explainers', score }) as never;
  const dataset = { ideas: [idea('explainers:topic:a', 90), idea('explainers:topic:b', 80), idea('explainers:topic:c', 70), idea('explainers:topic:d', 60)], adjustments: [] } as unknown as HubDataset;
  const place = (aboveId: string | null, belowId: string | null, up: boolean) => ({ action: 'place' as const, vertical: 'explainers' as const, ideaId: 'explainers:topic:d', aboveId, belowId, up });
  assert.equal(keyFor(dataset, place('explainers:topic:a', 'explainers:topic:b', true)), 80.01);
  assert.equal(keyFor(dataset, place('explainers:topic:a', 'explainers:topic:b', false)), 89.99);
  assert.equal(keyFor(dataset, place(null, 'explainers:topic:a', true)), 90.01);
  assert.equal(keyFor(dataset, place('explainers:topic:c', null, false)), 69.99);
});

test('keyFor: a made post row as a neighbour gives its own key (D7); its row sorts there on the next read', async () => {
  const { previewDataset } = await import('@/tests/fixtures/social-hub/preview-dataset');
  const { typeHubModel } = await import('@/lib/content-type/model');
  const { poolRows, poolRowKey } = await import('@/lib/content-type/pool-view');
  const now = new Date('2026-11-15T17:00:00Z');
  const idea = (id: string, score: number) => ({ id, vertical: 'explainers', title: id, score, scoreLabel: 'score', state: 'idea_only', hasContent: false, versionCount: 0, generatedAt: null, createdAt: '2026-11-15T09:00:00Z', detail: null });
  const loose = { ...previewDataset().posts.find((p) => p.vertical === 'explainers')!, id: 'explainers:loose', idea: null, status: 'ready' as const, nyDate: null, publishAt: null, postedAt: null, generatedAt: '2026-11-14T17:00:00Z', approval: { required: false, approvedAt: '2026-11-14T18:00:00Z', note: null } };
  const row = 'explainers:made:explainers:loose';
  const base = { ...previewDataset(), ideas: [idea('explainers:topic:a', 0.9), idea('explainers:topic:b', 0.8), idea('explainers:topic:c', 0.7)], posts: [loose], dayQuotas: null } as unknown as HubDataset;
  // First, the post row itself is dragged between a and b.
  const k1 = keyFor({ ...base, adjustments: [] } as HubDataset, { action: 'place', vertical: 'explainers', ideaId: row, aboveId: 'explainers:topic:a', belowId: 'explainers:topic:b', up: true }, now);
  assert.equal(k1, 0.81);
  const placed = { ...base, adjustments: [{ id: 'm1', vertical: 'explainers', ideaId: row, nyDate: '2026-11-15', kind: 'place', sortKey: k1, createdAt: '2026-11-15T10:00:00Z' }] } as unknown as HubDataset;
  const order = poolRows(typeHubModel(placed, 'explainers', now), now, { posts: placed.posts, dayQuotas: null, adjustments: placed.adjustments }).map(poolRowKey);
  assert.deepEqual(order, ['explainers:topic:a', row, 'explainers:topic:b', 'explainers:topic:c']);
  // Then c is dropped just under the post row: its key comes off the post row's own key.
  const k2 = keyFor(placed, { action: 'place', vertical: 'explainers', ideaId: 'explainers:topic:c', aboveId: row, belowId: 'explainers:topic:b', up: true }, now);
  assert.ok(k2 < k1 && k2 > 0.8, `between the post row (${k1}) and b (0.8): ${k2}`);
});

test('D3: a drag never unpins; a pinned card moves only by reorder-pins', async () => {
  const { recordQueueAction } = await import('@/lib/content-type/idea-queue');
  const dataset = { ideas: [], adjustments: [{ id: 'p', vertical: 'explainers', ideaId: A, nyDate: '2026-12-15', kind: 'pin', createdAt: '2026-12-15T10:00:00Z' }] } as unknown as HubDataset;
  await assert.rejects(recordQueueAction({ action: 'place', vertical: 'explainers', ideaId: A, aboveId: null, belowId: B, up: true }, 'test', dataset), (e: Error & { status?: number }) => e.status === 409 && /only among the pins/.test(e.message));
});
