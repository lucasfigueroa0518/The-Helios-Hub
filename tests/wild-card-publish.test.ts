/**
 * Wild Card publishing (planning/Wild Card/hub-contract.md, owner D): a photo posts as one plain
 * image container (no is_carousel_item) and one media_publish; a carousel takes the feed-carousel
 * calls. Offline: a stub Meta client or a recording fetch, a stub store, and a stub spine query.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  carryWildCardAttempt,
  checkWildCardPayload,
  queueWildCardPublish,
  wildCardDriver,
  type WildCardPublishStore,
} from '@/lib/publishing/drivers/wild-card';
import { createLiveCarouselClient, type CarouselMetaClient } from '@/lib/social/overnight/meta';
import type { Query } from '@/lib/social/store/pg';
import { SETTING_DEFAULTS, type WildCardPostRow, type WildCardSettings } from '@/lib/wild-card/db/types';

const LIVE: WildCardSettings = { ...SETTING_DEFAULTS, autoRun: true, publishingLive: true };
const APPROVAL: WildCardSettings = { ...SETTING_DEFAULTS, autoRun: true, publishingLive: false };

function post(over: Partial<WildCardPostRow> = {}): WildCardPostRow {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    ideaId: null,
    seedId: null,
    source: 'night',
    format: 'photo',
    brief: null,
    post: null,
    caption: 'Select all images with AI.',
    frames: [{ path: 'wild-card/posts/11111111-1111-4111-8111-111111111111/frame-1.jpg', width: 1080, height: 1350 }],
    goodUntil: null,
    reviewState: 'approved',
    archiveReason: null,
    approvedAt: '2026-12-09T12:00:00Z',
    archivedAt: null,
    postedAt: null,
    contentItemId: null,
    costUsd: 1,
    createdAt: '2026-12-09T01:00:00Z',
    ...over,
  };
}

function stubStore(row: WildCardPostRow, settings: WildCardSettings = LIVE) {
  const marked: Array<{ id: string; postedAt: string; itemId: string }> = [];
  const reviews: Array<{ id: string; state: string }> = [];
  const store: WildCardPublishStore = {
    readSettings: async () => settings,
    getPost: async (_q, id) => (id === row.id ? row : null),
    setReviewState: async (_q, id, state) => { reviews.push({ id, state }); },
    markPosted: async (_q, id, postedAt, itemId) => { marked.push({ id, postedAt, itemId }); },
  };
  return { store, marked, reviews };
}

/** A stub of the spine tables the publish path touches: content items, attempts, approvals, schedule. */
function stubSpine() {
  type Attempt = Record<string, unknown> & { id: string; content_item_id: string; status: string; payload: Record<string, unknown>; caption: string };
  const attempts: Attempt[] = [];
  const sql: string[] = [];
  const nativeRef = new Map<string, string>();
  const query: Query = async (text, params = []) => {
    sql.push(text.replace(/\s+/g, ' ').trim());
    if (/INSERT INTO social_hub\.content_items/.test(text)) {
      nativeRef.set('item-1', String(params[2]));
      return { rows: [{ id: 'item-1' }] };
    }
    if (/SELECT 1 FROM social_hub\.publish_attempts WHERE content_item_id/.test(text)) {
      return { rows: attempts.filter((a) => a.content_item_id === params[0] && a.status === 'published').map(() => ({ '?column?': 1 })) };
    }
    if (/INSERT INTO social_hub\.publish_attempts/.test(text)) {
      const a: Attempt = { id: `attempt-${attempts.length + 1}`, content_item_id: String(params[0]), vertical: params[1], trigger: params[2], status: 'requested', caption: String(params[3]), payload: JSON.parse(String(params[4])) };
      attempts.push(a);
      return { rows: [{ id: a.id }] };
    }
    if (/SELECT ci\.native_ref/.test(text)) {
      const a = attempts.find((x) => x.id === params[0]);
      return { rows: a ? [{ native_ref: nativeRef.get(a.content_item_id), content_item_id: a.content_item_id, caption: a.caption, format: a.payload.format, image_objects: a.payload.image_objects }] : [] };
    }
    if (/social_hub\.approvals/.test(text)) return { rows: [] };
    if (/UPDATE social_hub\.publish_attempts SET/.test(text)) {
      const a = attempts.find((x) => x.id === params[0]);
      const keys = [...text.matchAll(/(\w+) = \$(\d+)/g)].filter((m) => m[1] !== 'id');
      if (a) for (const [, key, n] of keys) a[key] = params[Number(n) - 1];
      return { rows: [] };
    }
    return { rows: [] }; // quota reserve, quota reading, schedule bookkeeping
  };
  return { query, attempts, sql };
}

function stubMeta() {
  const calls: string[] = [];
  let n = 0;
  const meta: CarouselMetaClient = {
    async createImageItem(url) { calls.push(`item ${url}`); return `child-${++n}`; },
    async createCarousel(children, caption) { calls.push(`carousel ${children.join(',')} ${caption}`); return 'parent-1'; },
    async createImagePost(url, caption) { calls.push(`image ${url} ${caption}`); return 'image-1'; },
    async containerStatus(id) { calls.push(`status ${id}`); return { statusCode: 'FINISHED', status: null }; },
    async publishContainer(id) { calls.push(`publish ${id}`); return 'media-1'; },
    async permalink() { return 'https://instagram.com/p/wc'; },
    async publishingLimit() { return { quotaUsage: 3, quotaTotal: 100 }; },
  };
  return { meta, calls };
}

const sign = async (objectPath: string) => `https://signed/${objectPath}`;
const fixedNow = () => Date.parse('2026-12-10T15:00:00Z');

test('a photo makes exactly one image container with the caption, then one publish, and marks posted_at', async () => {
  const row = post();
  const { store, marked } = stubStore(row);
  const spine = stubSpine();
  const queued = await queueWildCardPublish(spine.query, store, row.id, 'approve');
  assert.equal(queued.queued, true);
  assert.deepEqual(spine.attempts[0].payload, { format: 'photo', image_objects: [row.frames[0].path] });
  assert.equal(spine.attempts[0].vertical, 'wild_card');

  const { meta, calls } = stubMeta();
  const out = await carryWildCardAttempt({ query: spine.query, meta, signImage: sign, store, sleep: async () => undefined, now: fixedNow }, 'attempt-1');
  assert.deepEqual(out, { id: 'attempt-1', status: 'published' });
  assert.deepEqual(calls, [
    `image https://signed/${row.frames[0].path} Select all images with AI.`,
    'status image-1',
    'publish image-1',
  ]);
  assert.deepEqual(marked, [{ id: row.id, postedAt: '2026-12-10T15:00:00.000Z', itemId: 'item-1' }]);
  assert.deepEqual([spine.attempts[0].status, spine.attempts[0].media_id, spine.attempts[0].container_id], ['published', 'media-1', 'image-1']);
});

test('the photo path through the live client: one POST /media with image_url + caption only (no is_carousel_item), one media_publish', async () => {
  const TOKEN = 'golden-token';
  const IG = '17840000000000001';
  const sent: Array<{ method: string; path: string; params: Record<string, string> }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const params: Record<string, string> = {};
    for (const [k, v] of method === 'GET' ? url.searchParams : new URLSearchParams(String(init?.body ?? ''))) params[k] = v;
    assert.equal(params.access_token, TOKEN);
    delete params.access_token;
    sent.push({ method, path: url.pathname.replace(/^\/v[\d.]+/, ''), params });
    if (url.pathname.endsWith('/content_publishing_limit')) return Response.json({ data: [{ quota_usage: 3, config: { quota_total: 100 } }] });
    if (params.fields === 'status_code,status') return Response.json({ status_code: 'FINISHED', status: 'Finished' });
    if (params.fields === 'permalink') return Response.json({ permalink: 'https://www.instagram.com/p/x/' });
    return Response.json({ id: url.pathname.endsWith('/media_publish') ? 'media-1' : 'container-1' });
  }) as typeof fetch;
  const before = { token: process.env.META_USER_ACCESS_TOKEN, ig: process.env.META_IG_BUSINESS_ACCOUNT_ID };
  process.env.META_USER_ACCESS_TOKEN = TOKEN;
  process.env.META_IG_BUSINESS_ACCOUNT_ID = IG;
  try {
    const row = post();
    const { store } = stubStore(row);
    const spine = stubSpine();
    await queueWildCardPublish(spine.query, store, row.id, 'approve');
    const out = await carryWildCardAttempt({ query: spine.query, meta: createLiveCarouselClient(fetchImpl), signImage: sign, store, sleep: async () => undefined, now: fixedNow }, 'attempt-1');
    assert.equal(out.status, 'published');
    assert.deepEqual(sent, [
      { method: 'GET', path: `/${IG}/content_publishing_limit`, params: { fields: 'quota_usage,config' } },
      { method: 'POST', path: `/${IG}/media`, params: { image_url: `https://signed/${row.frames[0].path}`, caption: 'Select all images with AI.' } },
      { method: 'GET', path: '/container-1', params: { fields: 'status_code,status' } },
      { method: 'POST', path: `/${IG}/media_publish`, params: { creation_id: 'container-1' } },
      { method: 'GET', path: '/media-1', params: { fields: 'permalink' } },
    ]);
    const media = sent.filter((s) => s.path.endsWith('/media'));
    assert.equal(media.length, 1);
    assert.equal('is_carousel_item' in media[0].params, false);
    assert.equal('media_type' in media[0].params, false);
    assert.equal(sent.filter((s) => s.path.endsWith('/media_publish')).length, 1);
  } finally {
    if (before.token === undefined) delete process.env.META_USER_ACCESS_TOKEN;
    else process.env.META_USER_ACCESS_TOKEN = before.token;
    if (before.ig === undefined) delete process.env.META_IG_BUSINESS_ACCOUNT_ID;
    else process.env.META_IG_BUSINESS_ACCOUNT_ID = before.ig;
  }
});

test('a carousel takes the carousel path: one item per frame, one CAROUSEL parent, one publish, no single-image post', async () => {
  const frames = [1, 2, 3].map((n) => ({ path: `wild-card/posts/p/frame-${n}.jpg`, width: 1080, height: 1350 }));
  const row = post({ format: 'carousel', frames });
  const { store, marked } = stubStore(row);
  const spine = stubSpine();
  assert.equal((await queueWildCardPublish(spine.query, store, row.id, 'auto')).queued, true);
  const { meta, calls } = stubMeta();
  const out = await carryWildCardAttempt({ query: spine.query, meta, signImage: sign, store, sleep: async () => undefined, now: fixedNow }, 'attempt-1');
  assert.equal(out.status, 'published');
  assert.deepEqual(calls, [
    'item https://signed/wild-card/posts/p/frame-1.jpg',
    'item https://signed/wild-card/posts/p/frame-2.jpg',
    'item https://signed/wild-card/posts/p/frame-3.jpg',
    'carousel child-1,child-2,child-3 Select all images with AI.',
    'status parent-1',
    'publish parent-1',
  ]);
  assert.equal(marked.length, 1);
});

test('only an unposted, JPEG post with the right frame count queues, approved in Approval (waiting too in Live, D1), and never while Paused', async () => {
  const cases: Array<[Partial<WildCardPostRow>, RegExp]> = [
    [{ frames: [] }, /photo post needs exactly 1 image/],
    [{ frames: [{ path: 'a.jpg', width: 1, height: 1 }, { path: 'b.jpg', width: 1, height: 1 }] }, /photo post needs exactly 1 image in Storage \(has 2\)/],
    [{ format: 'carousel' }, /carousel needs 2–10 images/],
    [{ frames: [{ path: 'wild-card/posts/p/frame-1.png', width: 1, height: 1 }] }, /JPEG frames only/],
    [{ caption: '  ' }, /no caption/],
    [{ reviewState: 'archived' }, /archived/],
  ];
  for (const settings of [LIVE, APPROVAL]) {
    for (const [over, note] of cases) {
      const row = post(over);
      const spine = stubSpine();
      const out = await queueWildCardPublish(spine.query, stubStore(row, settings).store, row.id, 'approve');
      assert.equal(out.queued, false);
      assert.match(out.queued ? '' : out.note, note);
      assert.equal(spine.attempts.length, 0);
    }
  }
  // A post waiting for review: Approval refuses it; Live posts it with no approval (D1).
  const waiting = post({ reviewState: 'waiting' });
  const approvalSpine = stubSpine();
  const refused = await queueWildCardPublish(approvalSpine.query, stubStore(waiting, APPROVAL).store, waiting.id, 'approve');
  assert.equal(refused.queued, false);
  assert.match(refused.queued ? '' : refused.note, /Only approved Wild Card posts publish/);
  assert.equal(approvalSpine.attempts.length, 0);
  const liveSpine = stubSpine();
  assert.equal((await queueWildCardPublish(liveSpine.query, stubStore(waiting, LIVE).store, waiting.id, 'approve')).queued, true, 'Live');
  assert.equal(liveSpine.attempts.length, 1);
  // Approval posts an approved one.
  const approvedRow = post();
  assert.equal((await queueWildCardPublish(stubSpine().query, stubStore(approvedRow, APPROVAL).store, approvedRow.id, 'approve')).queued, true, 'Approval');
  const posted = post({ postedAt: '2026-12-01T00:00:00Z' });
  const already = await queueWildCardPublish(stubSpine().query, stubStore(posted).store, posted.id, 'approve');
  assert.equal(!already.queued && already.alreadyPublished, true);

  const row = post();
  const spine = stubSpine();
  const off = await queueWildCardPublish(spine.query, stubStore(row, SETTING_DEFAULTS).store, row.id, 'approve');
  assert.equal(off.queued, false);
  assert.equal(spine.sql.length, 0, 'Paused: nothing is read or written on the spine');
});

test('a photo attempt fails before any container when the client has no single-image call', async () => {
  const row = post();
  const { store, marked } = stubStore(row);
  const spine = stubSpine();
  await queueWildCardPublish(spine.query, store, row.id, 'approve');
  const { meta, calls } = stubMeta();
  delete meta.createImagePost;
  const out = await carryWildCardAttempt({ query: spine.query, meta, signImage: sign, store, sleep: async () => undefined, now: fixedNow }, 'attempt-1');
  assert.equal(out.status, 'failed');
  assert.deepEqual(calls, []);
  assert.equal(marked.length, 0);
  assert.match(String(spine.attempts[0].error), /cannot make a single-image post/);
});

test('the driver is the wild_card vertical; approval follows the state (D1); unreadable settings: posts nothing and needs approval', async () => {
  const { store } = stubStore(post());
  const broken: WildCardPublishStore = { ...store, readSettings: async () => { throw new Error('no wild_card schema'); } };
  const { meta } = stubMeta();
  const d = wildCardDriver({ query: stubSpine().query, meta: () => meta, signImage: sign, store: broken, token: () => 't' });
  assert.equal(d.vertical, 'wild_card');
  assert.equal(await d.requireApproval(), true);
  assert.equal(await d.live(), false);
  const live = wildCardDriver({ query: stubSpine().query, meta: () => meta, signImage: sign, store, token: () => 't' });
  assert.deepEqual([await live.live(), await live.requireApproval()], [true, false], 'Live: posts, no approval');
  const approval = wildCardDriver({ query: stubSpine().query, meta: () => meta, signImage: sign, store: stubStore(post(), APPROVAL).store, token: () => 't' });
  assert.deepEqual([await approval.live(), await approval.requireApproval()], [true, true], 'Approval: posts approved ones');
  const paused = wildCardDriver({ query: stubSpine().query, meta: () => meta, signImage: sign, store: stubStore(post(), SETTING_DEFAULTS).store, token: () => 't' });
  assert.deepEqual([await paused.live(), await paused.requireApproval()], [false, true], 'Paused');
});

test('payload check: a carousel of 10 JPEGs passes; 11 does not', () => {
  const frames = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `f-${i}.jpeg` }));
  assert.equal(checkWildCardPayload({ format: 'carousel', frames: frames(10), caption: 'x' }), null);
  assert.match(String(checkWildCardPayload({ format: 'carousel', frames: frames(11), caption: 'x' })), /2–10/);
});
