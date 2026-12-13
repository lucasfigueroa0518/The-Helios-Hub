/**
 * Pre-mortem fixes B1–B5 (Undo and Before | After) on PGlite with a fake kit. Offline: no model, no storage.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { revisionBoxState, splitUndoFailure, toBoxRow, withUndoFailure, type BoxRow } from '@/lib/revisions/box-state';
import { CHANGED_AFTER_NOTE, changedAfterMessage, okMessage, undoMessage, type EngineDeps } from '@/lib/revisions/engine';
import { signShownFiles, type SignFiles } from '@/lib/revisions/file-urls';
import type { LoadedPost, RevisionKit, Snapshot } from '@/lib/revisions/kit';
import { clearRegistryForTest, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { createRequest, getRequest } from '@/lib/revisions/store';
import type { PostSnapshot, RevisionRow, Vertical } from '@/lib/revisions/types';
import { claimAndRunRevisions } from '@/lib/revisions/worker';
import type { Query } from '@/lib/social/store/pg';

import { setupRevisionsDb } from './fixtures/revisions/pglite';

const refs = { jobId: 'j1' };
const engine = (q: Query): EngineDeps => ({ q, notify: async () => {}, now: () => new Date('2026-12-10T12:00:00Z') });

function fakeKit(vertical: Vertical) {
  const post = { status: 'review' as PostSnapshot['status'], recipe: { v: 'after' }, files: ['video-v1.mp4'] };
  const calls = { restore: 0 };
  const kit = {
    vertical,
    label: 'fake',
    stageTags: ['copy'],
    guide: { steps: '', design: '', rules: '', fields: '' },
    load: async (): Promise<LoadedPost> => ({ status: post.status, recipe: post.recipe, files: [...post.files], view: { vertical, status: post.status, elements: [] } }),
    snapshot: async (): Promise<Snapshot> => ({ recipe: post.recipe, files: [...post.files] }),
    restore: async (_q: Query, _r: unknown, snap: Snapshot) => {
      calls.restore += 1;
      post.recipe = snap.recipe as { v: string };
      post.files = [...snap.files];
    },
    tools: {},
    factCheck: async () => ({ hard: [], soft: [] }),
    typeChecks: async () => ({ hard: [], soft: [] }),
    render: async () => ({ files: [], images: [] }),
    view: async () => [],
    unschedule: async () => ({ ok: true, note: '' }),
  } as unknown as RevisionKit;
  return { kit, post, calls };
}

/** A finished kit message: snapshot of v0, after-files v1. */
async function message(q: Query, itemId: string, vertical: Vertical, status: string, afterFiles: string[] | null = ['video-v1.mp4']): Promise<RevisionRow> {
  const r = await createRequest(q, { vertical, refs, itemId, by: 'tommy', instruction: 'Fix the hook', kind: 'message' });
  await q(`UPDATE revisions.requests SET status = $2, snapshot = $3::jsonb, after_files = $4::jsonb, note = 'Changed: hook.', estimate_usd = 3 WHERE id = $1`, [
    r.id,
    status,
    JSON.stringify({ recipe: { v: 'before' }, files: ['video-v0.mp4'] }),
    afterFiles ? JSON.stringify(afterFiles) : null,
  ]);
  return (await getRequest(q, r.id))!;
}

async function withKit(k: RevisionKit, fn: (c: { q: Query; itemId: string }) => Promise<void>) {
  const { q, itemId } = await setupRevisionsDb();
  clearRegistryForTest();
  try {
    registerKit(k);
    await fn({ q, itemId });
  } finally {
    restoreRegistryForTest();
  }
}

const worker = (q: Query, only: Vertical) => claimAndRunRevisions({ q, complete: async () => { throw new Error('no model'); }, notify: async () => {}, now: () => new Date(), filter: { only } });

test('B1/B2: an explainers Undo is only asked for on the hub; its worker restores, and the message ends undone', async () => {
  for (const vertical of ['explainers', 'reel_ai_drama'] as const) {
    const f = fakeKit(vertical);
    await withKit(f.kit, async ({ q, itemId }) => {
      const m = await message(q, itemId, vertical, 'applied');
      const out = await undoMessage(engine(q), itemId, m.id, 'tommy');
      assert.ok(out.ok, out.note);
      assert.match(out.note, /Undoing/);
      assert.equal(f.calls.restore, 0, 'the hub never restores a worker type');
      const pending = (await getRequest(q, m.id))!;
      assert.equal(pending.status, 'applied');
      const box = revisionBoxState([toBoxRow(pending)], { vertical });
      assert.equal(box.current?.kind, 'undoing');
      assert.equal(box.polling, true);
      assert.equal(box.canSubmit, false);
      assert.equal((await undoMessage(engine(q), itemId, m.id, 'tommy')).ok, false, 'a second Undo waits for the first');

      assert.equal(await worker(q, vertical), 1);
      assert.equal(f.calls.restore, 1);
      assert.deepEqual(f.post.files, ['video-v0.mp4']);
      const done = (await getRequest(q, m.id))!;
      assert.equal(done.status, 'undone');
      assert.equal(done.undoneBy, 'tommy');
      assert.equal(await worker(q, vertical), 0, 'nothing left to claim');
    });
  }
});

test('B1: another worker never claims the Undo; an OK is refused while it waits', async () => {
  const f = fakeKit('explainers');
  await withKit(f.kit, async ({ q, itemId }) => {
    const m = await message(q, itemId, 'explainers', 'waiting_ok');
    assert.ok((await undoMessage(engine(q), itemId, m.id, 'tommy')).ok);
    assert.equal((await okMessage(engine(q), itemId, m.id, 'tommy')).ok, false);
    assert.equal(await claimAndRunRevisions({ q, complete: async () => { throw new Error('no model'); }, notify: async () => {}, now: () => new Date(), filter: { exclude: 'explainers' } }), 0);
    assert.equal(await worker(q, 'explainers'), 1);
    assert.equal((await getRequest(q, m.id))!.status, 'undone');
  });
});

test('B4: the worker refuses when the post changed after the message, and the box says why', async () => {
  const f = fakeKit('explainers');
  await withKit(f.kit, async ({ q, itemId }) => {
    const m = await message(q, itemId, 'explainers', 'applied');
    assert.ok((await undoMessage(engine(q), itemId, m.id, 'tommy')).ok);
    f.post.files = ['video-rebuilt.mp4']; // the pipeline rebuilt it meanwhile
    await worker(q, 'explainers');
    assert.equal(f.calls.restore, 0);
    const back = (await getRequest(q, m.id))!;
    assert.equal(back.status, 'applied');
    assert.equal(back.undoneBy, null);
    const row = toBoxRow(back);
    assert.equal(row.note, 'Changed: hook.');
    assert.equal(row.undoFailed, CHANGED_AFTER_NOTE);
    const cur = revisionBoxState([{ ...row, beforeFiles: ['video-v0.mp4'] }], { vertical: 'explainers' }).current;
    assert.equal(cur?.kind, 'applied');
    assert.match((cur as { undoFailed?: string }).undoFailed ?? '', /changed after that revision/);
  });
});

test('B4: a hub Undo refuses when the files moved on; a post already back at its snapshot is fine', async () => {
  const f = fakeKit('carousels');
  await withKit(f.kit, async ({ q, itemId }) => {
    const m = await message(q, itemId, 'carousels', 'applied');
    f.post.files = ['video-meme.mp4'];
    const out = await undoMessage(engine(q), itemId, m.id, 'tommy');
    assert.equal(out.ok, false);
    assert.equal(out.note, CHANGED_AFTER_NOTE);
    assert.equal(f.calls.restore, 0);
    f.post.files = ['video-v1.mp4'];
    assert.ok((await undoMessage(engine(q), itemId, m.id, 'tommy')).ok);
    assert.equal(f.calls.restore, 1);
  });
  const snap = { files: ['a0', 'b0'], recipe: null };
  assert.equal(changedAfterMessage({ afterFiles: ['a1', 'b0'], snapshot: snap }, ['a1', 'b0']), false);
  assert.equal(changedAfterMessage({ afterFiles: ['a1', 'b0'], snapshot: snap }, ['b0', 'a0']), false, 'back at the snapshot');
  assert.equal(changedAfterMessage({ afterFiles: ['a1', 'b0'], snapshot: snap }, ['a1', 'b2']), true);
  assert.equal(changedAfterMessage({ afterFiles: null, snapshot: snap }, ['zz']), false, 'never rendered: nothing to compare');
});

test('B3: a failed kit message with a snapshot offers Undo even with no change rows', () => {
  const base = toBoxRow({ id: 'm1', vertical: 'carousels', itemId: 'i', refs: {}, requestedBy: 't', instruction: 'x', parentId: null, kind: 'message', messageId: null, errorCategory: null, errorDetail: null, plan: null, status: 'failed', question: null, interpretation: null, stageTag: null, fixKind: null, part: null, capUsd: null, ceilingUsd: null, overrideUsd: null, spendUsd: 0.4, before: null, after: null, note: 'The revision stopped.', createdAt: '2026-12-10T00:00:00Z', startedAt: null, finishedAt: null, undoneAt: null, undoneBy: null, snapshot: { recipe: {}, files: ['s1.jpg'] }, afterFiles: null, estimateUsd: null, okUsd: null, okBy: null, attachments: [], setAside: [] });
  const cur = revisionBoxState([base], { vertical: 'carousels' }).current;
  assert.equal(cur?.kind, 'failed');
  assert.equal((cur as { undoMessageId?: string }).undoMessageId, 'm1');
  const pending = revisionBoxState([{ ...base, status: 'applied', undoPending: true }], { vertical: 'carousels' }).current;
  assert.equal(pending?.kind, 'undoing');
});

test('undo failure notes round-trip and replace an earlier one', () => {
  const once = withUndoFailure('Changed: x.', 'first');
  const twice = withUndoFailure(once, 'second');
  assert.deepEqual(splitUndoFailure(twice), { note: 'Changed: x.', undoFailed: 'second' });
  assert.deepEqual(splitUndoFailure('plain'), { note: 'plain', undoFailed: null });
});

test('B5: the shown message\'s keys are signed once each; absolute URLs stay; unsigned keys are dropped; other rows untouched', async () => {
  const seen: string[][] = [];
  const sign: SignFiles = async (_v, keys) => {
    seen.push(keys);
    return new Map(keys.filter((k) => k !== 'gone.jpg').map((k) => [k, `https://signed.test/${k}?t=1`]));
  };
  const row = (id: string, createdAt: string, extra: Partial<BoxRow>): BoxRow =>
    ({ id, createdAt, kind: 'message', status: 'applied', beforeFiles: null, afterFiles: null, ...extra }) as BoxRow;
  const rows = [
    row('old', '2026-12-09T00:00:00Z', { beforeFiles: ['old.jpg'], afterFiles: ['old2.jpg'] }),
    row('new', '2026-12-10T00:00:00Z', { beforeFiles: ['posts/a/slide-01.jpg', 'posts/a/slide-02.jpg', 'gone.jpg'], afterFiles: ['posts/a/slide-01.jpg', 'https://cdn.test/x.jpg'] }),
    { ...row('chg', '2026-12-11T00:00:00Z', {}), kind: 'change' as const, beforeFiles: ['c.jpg'] },
  ];
  const out = await signShownFiles(rows, 'carousels', sign);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], ['posts/a/slide-01.jpg', 'posts/a/slide-02.jpg', 'gone.jpg']);
  const n = out.find((r) => r.id === 'new')!;
  assert.deepEqual(n.beforeFiles, ['https://signed.test/posts/a/slide-01.jpg?t=1', 'https://signed.test/posts/a/slide-02.jpg?t=1']);
  assert.deepEqual(n.afterFiles, ['https://signed.test/posts/a/slide-01.jpg?t=1', 'https://cdn.test/x.jpg']);
  assert.deepEqual(out.find((r) => r.id === 'old')!.beforeFiles, ['old.jpg']);
  assert.deepEqual(await signShownFiles([row('n', '2026-12-10T00:00:00Z', {})], 'carousels', async () => { throw new Error('not called'); }), [row('n', '2026-12-10T00:00:00Z', {})]);
});

test('a new message waits while a worker Undo on the post is pending', async () => {
  const { busyMessage } = await import('@/lib/revisions/actions');
  const f = fakeKit('explainers');
  await withKit(f.kit, async ({ q, itemId }) => {
    const m = await message(q, itemId, 'explainers', 'applied');
    assert.equal(await busyMessage(q, itemId, null), null, 'a finished message does not block');
    const out = await undoMessage(engine(q), itemId, m.id, 'tommy');
    assert.ok(out.ok, out.note);
    assert.equal(await busyMessage(q, itemId, null), 'undo_requested');
  });
});
