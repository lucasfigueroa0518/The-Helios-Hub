/** The comment bot, offline: an in-memory store, a stubbed Instagram and a stubbed model. No live calls, nothing posted. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import { AUTO_HOLD_MS, inSendHours, tick } from '@/lib/comments/bot';
import { instagramSource } from '@/lib/comments/instagram';
import type { CommentRow, CommentSource, CommentStore, DraftOutcome, PostRef, RawComment } from '@/lib/comments/types';
import type { Create } from '@/lib/personality/lab';

const message = (name: string, input: Record<string, unknown>) => ({
  id: 'msg', model: 'stub', role: 'assistant', type: 'message', stop_reason: 'tool_use', stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
  content: [{ type: 'tool_use', id: 't', name, input }],
}) as unknown as Anthropic.Message;

/** Routes each comment by its text: "lol" → joke, "thanks" → nice, "?" → question, "bad" → negative. */
function stubModel() {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const create: Create = async (params) => {
    calls.push(params);
    const name = params.tools!.at(-1)!.name;
    const text = JSON.stringify(params.messages);
    if (name === 'submit_route') {
      const route = text.includes('lol') ? 'joke' : text.includes('thanks') ? 'nice' : text.includes('bad') ? 'negative' : 'question';
      return message(name, { route, energy: 'medium', depth: 'short', reason: 'stub' });
    }
    return message(name, { reply: text.includes('thanks') ? 'Glad it helped' : 'Yes, it works with PDFs.' });
  };
  return { calls, create };
}

function memoryStore(opts: { enabled?: boolean; autoSend?: boolean; cap?: number; spent?: number } = {}) {
  const rows: CommentRow[] = [];
  const costs: number[] = [];
  let lastPollAt: string | null = null;
  let lastSent: Date | null = null;
  const store: CommentStore = {
    async settings(platform) {
      return { platform, enabled: opts.enabled ?? true, autoSend: opts.autoSend ?? true, capUsd: opts.cap ?? 2, lastPollAt, lastError: null };
    },
    async markPolled(_p, at) { lastPollAt = at.toISOString(); },
    async insertComments(platform, post, comments) {
      let n = 0;
      for (const c of comments) {
        if (rows.some((r) => r.platform === platform && r.externalId === c.externalId)) continue;
        rows.push({
          id: rows.length + 1, platform, externalId: c.externalId, mediaId: post.mediaId, permalink: post.permalink, postCaption: post.caption,
          author: c.author, body: c.body, commentedAt: c.commentedAt, route: null, reason: null, draft: null, flags: [], state: 'new', auto: false,
          sendAfter: null, approvedBy: null, replyText: null, sentAt: null, error: null, attempts: 0, usd: 0,
        });
        n++;
      }
      return n;
    },
    async spentToday() { return (opts.spent ?? 0) + costs.reduce((a, b) => a + b, 0); },
    async toDraft(_p, limit) { return rows.filter((r) => r.state === 'new').slice(0, limit); },
    async saveDraft(id, o: DraftOutcome) {
      const r = rows.find((x) => x.id === id)!;
      Object.assign(r, { route: o.route, draft: o.draft, flags: o.flags, state: o.state, auto: o.auto, sendAfter: o.sendAfter?.toISOString() ?? null, error: o.error });
      if (o.usd > 0) costs.push(o.usd);
    },
    async lastSentAt() { return lastSent; },
    async nextToSend(_p, now) { return rows.find((r) => r.state === 'queued' && (!r.sendAfter || Date.parse(r.sendAfter) <= now.getTime())) ?? null; },
    async markSent(id, replyId, at) { Object.assign(rows.find((r) => r.id === id)!, { state: 'sent', sentAt: at.toISOString(), replyText: replyId }); lastSent = at; },
    async markSendFailed(id, error, retryAt) {
      const r = rows.find((x) => x.id === id)!;
      r.attempts++; r.error = error;
      if (!retryAt) r.state = 'failed'; else r.sendAfter = retryAt.toISOString();
    },
  };
  return { store, rows, costs };
}

function stubSource(comments: Record<string, RawComment[]>, posts: PostRef[] = [{ mediaId: 'm1', permalink: 'https://ig/p/1', caption: 'What is RAG?', postedAt: '2026-12-08T15:00:00Z' }]) {
  const sent: Array<{ id: string; text: string }> = [];
  const asked: Date[] = [];
  const source: CommentSource = {
    platform: 'instagram',
    async ownUsername() { return 'helios'; },
    async recentPosts(since) { asked.push(since); return posts; },
    async comments(mediaId) { return comments[mediaId] ?? []; },
    async reply(id, text) { sent.push({ id, text }); return `r-${id}`; },
  };
  return { source, sent, asked };
}

const c = (id: string, body: string, author = 'maria'): RawComment => ({ externalId: id, author, body, commentedAt: '2026-12-10T15:00:00Z' });
// 11:00 AM New York on 2026-12-10.
const DAY = new Date('2026-12-10T16:00:00Z');

test('off: nothing is fetched, drafted or sent', async () => {
  const { store } = memoryStore({ enabled: false });
  const { source, asked } = stubSource({ m1: [c('1', 'lol')] });
  const model = stubModel();
  const r = await tick({ store, source, create: () => model.create, now: () => DAY });
  assert.equal(r.enabled, false);
  assert.equal(asked.length, 0);
  assert.equal(model.calls.length, 0);
});

test('one row per comment: a second poll adds no duplicates, and our own comments are ignored', async () => {
  const { store, rows } = memoryStore();
  const { source, asked } = stubSource({ m1: [c('1', 'does it work with pdfs?'), c('2', 'our own', 'Helios')] });
  const model = stubModel();
  await tick({ store, source, create: () => model.create, now: () => DAY });
  await tick({ store, source, create: () => model.create, now: () => new Date(DAY.getTime() + 6 * 60_000) });
  assert.equal(rows.length, 1);
  assert.equal(asked.length, 2);
  assert.equal(Math.round((DAY.getTime() - asked[0]!.getTime()) / 86_400_000), 14, 'looks back 14 days');
});

test('polls only every 5 minutes', async () => {
  const { store } = memoryStore();
  const { source, asked } = stubSource({});
  const model = stubModel();
  await tick({ store, source, create: () => model.create, now: () => DAY });
  await tick({ store, source, create: () => model.create, now: () => new Date(DAY.getTime() + 60_000) });
  assert.equal(asked.length, 1);
});

test('laughs and thank-yous auto-send after the hold; questions wait; negatives get no reply', async () => {
  const { store, rows } = memoryStore();
  const { source, sent } = stubSource({ m1: [c('1', 'lol my boss needs this'), c('2', 'thanks for this'), c('3', 'does it work with pdfs?'), c('4', 'this is bad')] });
  const model = stubModel();
  await tick({ store, source, create: () => model.create, now: () => DAY });
  const by = (id: string) => rows.find((r) => r.externalId === id)!;
  assert.equal(by('1').state, 'queued');
  assert.equal(by('1').auto, true);
  assert.equal(by('1').draft, '😂😂');
  assert.equal(by('2').state, 'queued');
  assert.equal(by('3').state, 'waiting');
  assert.equal(by('4').state, 'silent');
  assert.equal(sent.length, 0, 'nothing sends before the hold');
  // Every model call keeps its stable prefix cached.
  for (const call of model.calls) assert.ok(JSON.stringify(call.system).includes('cache_control'));

  const later = new Date(DAY.getTime() + AUTO_HOLD_MS);
  await tick({ store, source, create: () => model.create, now: () => later });
  await tick({ store, source, create: () => model.create, now: () => new Date(later.getTime() + 30_000) });
  assert.equal(sent.length, 1, 'at most one a minute');
  await tick({ store, source, create: () => model.create, now: () => new Date(later.getTime() + 61_000) });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((s) => s.id), ['1', '2']);
});

test('auto-send off: laughs wait for a tap too', async () => {
  const { store, rows } = memoryStore({ autoSend: false });
  const { source } = stubSource({ m1: [c('1', 'lol')] });
  await tick({ store, source, create: () => stubModel().create, now: () => DAY });
  assert.equal(rows[0]!.state, 'waiting');
});

test('nothing sends overnight (New York time)', async () => {
  assert.equal(inSendHours(new Date('2026-12-10T04:00:00Z')), false); // 11 PM
  assert.equal(inSendHours(new Date('2026-12-10T12:30:00Z')), false); // 7:30 AM
  assert.equal(inSendHours(DAY), true);
  const { store, rows } = memoryStore();
  rows.push({ ...({} as CommentRow), id: 1, platform: 'instagram', externalId: 'x', state: 'queued', draft: 'hi', replyText: 'hi', sendAfter: null, attempts: 0, flags: [] });
  const { source, sent } = stubSource({}, []);
  await tick({ store, source, create: () => stubModel().create, now: () => new Date('2026-12-10T05:00:00Z') });
  assert.equal(sent.length, 0);
});

test('the daily cap stops drafting and leaves comments undrafted', async () => {
  const { store, rows } = memoryStore({ cap: 2, spent: 1.99 });
  const { source } = stubSource({ m1: [c('1', 'does it work?')] });
  const model = stubModel();
  const r = await tick({ store, source, create: () => model.create, now: () => DAY });
  assert.equal(r.capped, true);
  assert.equal(model.calls.length, 0);
  assert.equal(rows[0]!.state, 'new');
});

test('drafting logs its cost', async () => {
  const { store, costs } = memoryStore();
  const { source } = stubSource({ m1: [c('1', 'does it work with pdfs?')] });
  await tick({ store, source, create: () => stubModel().create, now: () => DAY });
  assert.equal(costs.length, 1);
  assert.ok(costs[0]! > 0);
});

test('a failed send retries, then fails after 3 tries', async () => {
  const { store, rows } = memoryStore();
  rows.push({ ...({} as CommentRow), id: 1, platform: 'instagram', externalId: 'x', state: 'queued', draft: 'hi', replyText: null, sendAfter: null, attempts: 0, flags: [] });
  const { source } = stubSource({}, []);
  source.reply = async () => { throw new Error('Meta returned 400'); };
  let t = DAY.getTime();
  for (let i = 0; i < 3; i++) {
    await tick({ store, source, create: () => stubModel().create, now: () => new Date(t) });
    t += 10 * 60_000;
  }
  assert.equal(rows[0]!.state, 'failed');
  assert.equal(rows[0]!.attempts, 3);
});

test('Instagram source: reads comments with paging and posts a reply on the stubbed Graph API', async () => {
  const calls: Array<{ method: string; path: string; params: Record<string, string> }> = [];
  const call = (async (method: 'GET' | 'POST', path: string, params: Record<string, string>) => {
    calls.push({ method, path, params });
    if (path === '/m1/comments') return { data: [{ id: 'c1', text: 'hi', username: 'a', timestamp: 't' }], paging: { next: 'https://graph/next' } };
    if (path === 'https://graph/next') return { data: [{ id: 'c2', text: 'yo', username: 'b' }] };
    if (path === '/c1/replies') return { id: 'r1' };
    if (path === '/ig') return { username: 'helios' };
    throw new Error(`unexpected ${path}`);
  }) as import('@/lib/instagram/graph').GraphCall;
  const listing = { feedMedia: async () => [], liveStories: async () => [] };
  const ig = instagramSource(call, 'ig', listing);
  const got = await ig.comments('m1');
  assert.deepEqual(got.map((x) => x.externalId), ['c1', 'c2']);
  assert.equal(await ig.reply('c1', 'thanks'), 'r1');
  assert.deepEqual(calls.find((x) => x.path === '/c1/replies'), { method: 'POST', path: '/c1/replies', params: { message: 'thanks' } });
  assert.equal(await ig.ownUsername(), 'helios');
});
