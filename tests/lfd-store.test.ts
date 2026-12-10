import assert from 'node:assert/strict';
import test from 'node:test';

import { finishRun, insertPost, previousPosts, recentPhotoUrls, startRun, usedIdeaIds } from '@/lib/lfd/store';
import { lfdItemId } from '@/lib/lfd/items';
import { deleteItem, rejectItem } from '@/lib/social-hub/spine';
import { SlideImagesFailed, storeSlideJpegs } from '@/lib/social/overnight/slides';

import { openHubTestDb } from './fixtures/social-hub/pglite';

test('runs and posts round-trip; previous posts come newest first with their headlines', async () => {
  const { query } = await openHubTestDb();
  const run = await startRun(query, 'manual', 1, '2026-10-13');
  await insertPost(query, { runId: run, slug: 'lfd-2026-10-09', nyDate: '2026-10-09', ideaIds: ['a', 'b'], stories: [{ headline: 'Old', body: 'x' }], render: {}, caption: 'c', slideObjects: [], fitProblems: [], short: false });
  await insertPost(query, { runId: run, slug: 'lfd-2026-10-13', nyDate: '2026-10-13', ideaIds: ['c'], stories: [{ headline: 'New', body: 'y' }], render: {}, caption: 'c', slideObjects: [], fitProblems: ['slide 2 text fit'], short: true });
  await finishRun(query, run, { status: 'ok', claudeUsd: 0.12, jevUsd: 0.01, record: { picks: 6 } });
  const prev = await previousPosts(query, 2);
  assert.deepEqual(prev.map((p) => p.nyDate), ['2026-10-13', '2026-10-09']);
  assert.deepEqual([...usedIdeaIds(prev)].sort(), ['a', 'b', 'c']);
  assert.equal(prev[0]!.stories[0]!.headline, 'New');
  const { rows } = await query<{ status: string; total_usd: number }>(`SELECT status, total_usd FROM lfd.runs WHERE id = $1`, [run]);
  assert.equal(rows[0]!.status, 'ok');
  assert.ok(Math.abs(rows[0]!.total_usd - 0.13) < 1e-9);
});

test('rejected posts do not count as previous posts', async () => {
  const { query } = await openHubTestDb();
  const id = await insertPost(query, { runId: null, slug: 'lfd-x', nyDate: '2026-10-09', ideaIds: ['a'], stories: [], render: {}, caption: 'c', slideObjects: [], fitProblems: [], short: false });
  await query(`UPDATE lfd.posts SET status = 'rejected' WHERE id = $1`, [id]);
  assert.deepEqual(await previousPosts(query, 2), []);
});

test('a post in review deleted or archived on the spine (the 11-29 purge) is not a previous post; a published one still is', async () => {
  const { query } = await openHubTestDb();
  const post = (slug: string, nyDate: string, ideaIds: string[]) =>
    insertPost(query, { runId: null, slug, nyDate, ideaIds, stories: [{ headline: slug, body: 'x' }], render: {}, caption: 'c', slideObjects: [], fitProblems: [], short: false });
  const kept = await post('lfd-2026-11-20', '2026-11-20', ['kept']);
  const published = await post('lfd-2026-11-22', '2026-11-22', ['published']);
  const deleted = await post('lfd-2026-11-25', '2026-11-25', ['deleted']);
  const archived = await post('lfd-2026-11-27', '2026-11-27', ['archived']);
  await query(`UPDATE lfd.posts SET status = 'published' WHERE id = $1`, [published]);
  assert.ok(await deleteItem(query, (await lfdItemId(query, deleted))!, 'purge-2026-11-29'));
  await rejectItem(query, (await lfdItemId(query, archived))!, 'someone');
  // A published post whose spine item is deleted afterwards still went out: its stories stay used.
  await query(`UPDATE social_hub.content_items SET deleted_at = now() WHERE id = $1`, [(await lfdItemId(query, published))!]);
  await lfdItemId(query, kept);

  const prev = await previousPosts(query, 2);
  assert.deepEqual(prev.map((p) => p.nyDate), ['2026-11-22', '2026-11-20']);
  assert.deepEqual([...usedIdeaIds(prev)].sort(), ['kept', 'published']);
  assert.deepEqual((await previousPosts(query, 5, '2026-11-26')).map((p) => p.nyDate), ['2026-11-22', '2026-11-20']);
});

test('recent photo urls read the CI-32 ledger: published rows of the last 20 days', async () => {
  const { query } = await openHubTestDb();
  await query(`INSERT INTO social.used_photos (url, used_at, story_id, slide) VALUES
    ('https://p1', now() - interval '12 days', 'lfd:post-1', 1),
    ('https://p2', now() - interval '25 days', 'lfd:post-0', 1),
    ('https://p3', now() - interval '1 day', 'carousel-story', 1)`);
  // p2 is past 20 days; p3 is a carousel build-time row (not published).
  assert.deepEqual([...await recentPhotoUrls(query, new Date())], ['https://p1']);
});

test('storeSlideJpegs uploads under a custom prefix', async () => {
  const fs = await import('node:fs/promises');
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer();
  const uploads: string[] = [];
  await storeSlideJpegs('lfd-2026-10-13', { slides: [] } as never, {
    prefix: 'lfd',
    fitCheck: async (_post, opts) => {
      await fs.writeFile(`${opts!.screenshotDir}/slide-slide-01.png`, png);
      return { ok: true, violations: [], problems: [], slideText: [] };
    },
    upload: async (p) => { uploads.push(p); },
  });
  assert.deepEqual(uploads, ['lfd/lfd-2026-10-13/slide-01.jpg']);
});

test('startRun marks a running run past the 12 h hang backstop abandoned, then starts', async () => {
  const { query } = await openHubTestDb();
  const old = (await query<{ id: string }>(`INSERT INTO lfd.runs (trigger, status, started_at) VALUES ('manual', 'running', now() - interval '13 hours') RETURNING id`)).rows[0]!.id;
  const run = await startRun(query, 'manual', 1, '2026-10-13');
  assert.notEqual(run, old);
  const { rows } = await query<{ status: string; stop_reason: string; finished: boolean }>(`SELECT status, stop_reason, finished_at IS NOT NULL AS finished FROM lfd.runs WHERE id = $1`, [old]);
  assert.deepEqual(rows[0], { status: 'failed', stop_reason: 'abandoned', finished: true });
});

test('a long run is not abandoned for its age; at worker startup every running run is reaped', async () => {
  const { reapRunsAtStartup } = await import('@/lib/lfd/store');
  const { query } = await openHubTestDb();
  await query(`INSERT INTO lfd.runs (trigger, status, started_at) VALUES ('manual', 'running', now() - interval '3 hours')`);
  await assert.rejects(startRun(query, 'manual', 1, '2026-10-13'));
  assert.equal(await reapRunsAtStartup(query), 1);
  assert.equal((await query<{ n: number }>(`SELECT count(*)::int AS n FROM lfd.runs WHERE status = 'running'`)).rows[0]!.n, 0);
});

test('startRun refuses while a recent run is still running', async () => {
  const { query } = await openHubTestDb();
  await query(`INSERT INTO lfd.runs (trigger, status, started_at) VALUES ('manual', 'running', now() - interval '10 minutes')`);
  await assert.rejects(startRun(query, 'manual', 1, '2026-10-13'), /a Last Few Days run is already in progress/);
});

test('finishRun only finishes a running run: a stray finish after the timeout keeps the failed row', async () => {
  const { query } = await openHubTestDb();
  const id = await startRun(query, 'manual', 1, '2026-10-13');
  await query(`UPDATE lfd.runs SET status = 'failed', error = 'timed out after 30 minutes' WHERE id = $1`, [id]);
  const late = await finishRun(query, id, { status: 'ok', claudeUsd: 0.4, jevUsd: 0.1, record: { stories: 6 } });
  assert.equal(late, false);
  const row = (await query<{ status: string; error: string | null }>(`SELECT status, error FROM lfd.runs WHERE id = $1`, [id])).rows[0]!;
  assert.deepEqual([row.status, row.error], ['failed', 'timed out after 30 minutes']);

  const live = await startRun(query, 'manual', 1, '2026-10-13');
  assert.equal(await finishRun(query, live, { status: 'ok', claudeUsd: 0.4, jevUsd: 0.1, record: {} }), true);
  assert.equal((await query<{ status: string }>(`SELECT status FROM lfd.runs WHERE id = $1`, [live])).rows[0]!.status, 'ok');
});

test('storeSlideJpegs uploads nothing when a slide image failed to load', async () => {
  const fs = await import('node:fs/promises');
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer();
  const uploads: string[] = [];
  await assert.rejects(
    storeSlideJpegs('lfd-2026-10-13', { slides: [] } as never, {
      prefix: 'lfd',
      fitCheck: async (_post, opts) => {
        await fs.writeFile(`${opts!.screenshotDir}/slide-slide-01.png`, png);
        return { ok: false, violations: [], problems: ['image failed to load: storage:lfd/x/meme.png'], slideText: [] };
      },
      upload: async (p) => { uploads.push(p); },
    }),
    (err) => err instanceof SlideImagesFailed && err.failed[0] === 'image failed to load: storage:lfd/x/meme.png',
  );
  assert.deepEqual(uploads, []);
});

test('a scheduled run killed by a crash is queued once more while the slot is ahead; never twice a day', async () => {
  const { requeueCrashedRun, requestRun, claimRun, reapRunsAtStartup } = await import('@/lib/lfd/store');
  const { query } = await openHubTestDb();
  const today = '2026-12-01';
  const at = '2026-12-01T08:00:00Z'; // 3:00 AM New York
  // Today's 3 AM run, claimed, then the worker dies: the startup reap fails it as abandoned.
  const first = await requestRun(query, 'scheduled', 1.5);
  await query(`UPDATE lfd.runs SET requested_at = $2 WHERE id = $1`, [first, at]);
  await claimRun(query);
  assert.equal(await reapRunsAtStartup(query), 1);

  // The slot has passed: nothing is queued.
  assert.equal(await requeueCrashedRun(query, today, async () => false), null);
  // The slot is ahead: one retry, with the crashed run's cap.
  const retry = await requeueCrashedRun(query, today, async () => true);
  assert.ok(retry);
  const { rows } = await query<{ status: string; trigger: string; cap_usd: number }>(`SELECT status, trigger, cap_usd FROM lfd.runs WHERE id = $1`, [retry]);
  assert.deepEqual(rows[0], { status: 'requested', trigger: 'scheduled', cap_usd: 1.5 });

  // The retry crashes too: today now has two scheduled runs, so nothing more is queued.
  await query(`UPDATE lfd.runs SET requested_at = $2 WHERE id = $1`, [retry, '2026-12-01T08:15:00Z']);
  await claimRun(query);
  assert.equal(await reapRunsAtStartup(query), 1);
  assert.equal(await requeueCrashedRun(query, today, async () => true), null);
});

test('a crashed manual run, a run that failed for a reason, or another day are not retried', async () => {
  const { requeueCrashedRun, requestRun, claimRun, reapRunsAtStartup, failRun } = await import('@/lib/lfd/store');
  const { query } = await openHubTestDb();
  // A person's "Make now" that crashed.
  const manual = await requestRun(query, 'manual', 1);
  await query(`UPDATE lfd.runs SET requested_at = '2026-12-01T14:00:00Z' WHERE id = $1`, [manual]);
  await claimRun(query);
  await reapRunsAtStartup(query);
  assert.equal(await requeueCrashedRun(query, '2026-12-01', async () => true), null);
  // A scheduled run that failed with an error (not a crash).
  const failed = await requestRun(query, 'scheduled', 1);
  await query(`UPDATE lfd.runs SET requested_at = '2026-12-02T08:00:00Z' WHERE id = $1`, [failed]);
  await claimRun(query);
  await failRun(query, failed!, 'engine said no');
  assert.equal(await requeueCrashedRun(query, '2026-12-02', async () => true), null);
  // Yesterday's crash is not today's.
  assert.equal(await requeueCrashedRun(query, '2026-12-03', async () => true), null);
});
