/** Revisions that do anything: the new route bodies (revise attachments, ok-revision, revision-attachment). Offline. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseOkRevision } from '@/app/api/social-hub/actions/ok-revision/handler';
import { parseReviseWithAttachments } from '@/app/api/social-hub/actions/revise/handler';
import { revisionAttachment } from '@/app/api/social-hub/actions/revision-attachment/handler';
import { SOCIAL_HUB_FLAGS, type HubFlags } from '@/lib/social-hub/flags';

const ID = '11111111-1111-4111-8111-111111111111';
const base = { vertical: 'carousels', refs: { postId: ID } };

test('revise takes attachments (https, at most 6) next to the instruction', () => {
  const att = { id: 'a1', kind: 'image', url: 'https://x.test/a.png', name: 'a.png' };
  const p = parseReviseWithAttachments({ ...base, instruction: 'use this', attachments: [att] });
  assert.deepEqual((p?.input as { attachments?: unknown }).attachments, [att]);
  assert.equal(parseReviseWithAttachments({ ...base, instruction: 'x', attachments: [{ ...att, url: 'http://x' }] }), null);
  assert.equal(parseReviseWithAttachments({ ...base, instruction: 'x', attachments: Array(7).fill(att) }), null);
  assert.deepEqual(parseReviseWithAttachments({ ...base, instruction: 'x' })?.input, { instruction: 'x' });
});

test('ok-revision takes { vertical, refs, messageId } (and ignores the box\'s target)', () => {
  assert.deepEqual(parseOkRevision({ ...base, target: base.refs, messageId: ID })?.input, { messageId: ID });
  assert.equal(parseOkRevision({ ...base, messageId: 'nope' }), null);
});

function attachEnv(flagsOn = true) {
  const uploads: { path: string; type: string; bytes: number }[] = [];
  const flags: HubFlags = { ...SOCIAL_HUB_FLAGS, actions: { ...SOCIAL_HUB_FLAGS.actions, revise: flagsOn } };
  const handler = revisionAttachment({
    flags,
    session: async () => ({ email: 'tommy@test' }),
    upload: async (path, body, type) => void uploads.push({ path, type, bytes: body.byteLength }),
    sign: async (path) => `https://storage.test/${path}?token=t`,
    newId: () => 'att-1',
    now: () => new Date('2026-12-10T00:00:00Z'),
  });
  return { handler, uploads };
}

test('revision-attachment stores an image upload and answers { attachment }', async () => {
  const { handler, uploads } = attachEnv();
  const form = new FormData();
  form.set('file', new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' }));
  const res = await handler(new Request('http://hub.test/x', { method: 'POST', body: form }));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { attachment: unknown };
  assert.deepEqual(body.attachment, { id: 'att-1', kind: 'image', url: 'https://storage.test/revision-attachments/2026-12/att-1.png?token=t', name: 'shot.png' });
  assert.deepEqual(uploads, [{ path: 'revision-attachments/2026-12/att-1.png', type: 'image/png', bytes: 3 }]);
});

test('revision-attachment takes a link, refuses non-images and plain http, and is 404 with the flag off', async () => {
  const { handler, uploads } = attachEnv();
  const link = await handler(new Request('http://hub.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://news.test/story' }) }));
  assert.deepEqual(((await link.json()) as { attachment: unknown }).attachment, { id: 'att-1', kind: 'link', url: 'https://news.test/story', name: 'news.test' });
  const http = await handler(new Request('http://hub.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'http://news.test' }) }));
  assert.equal(http.status, 400);
  const form = new FormData();
  form.set('file', new File(['x'], 'a.txt', { type: 'text/plain' }));
  assert.equal((await handler(new Request('http://hub.test/x', { method: 'POST', body: form }))).status, 400);
  assert.equal(uploads.length, 0);
  const off = attachEnv(false);
  assert.equal((await off.handler(new Request('http://hub.test/x', { method: 'POST', body: '{}' }))).status, 404);
});

test('A7: revision-attachment refuses an image over 4 MB with a JSON note (under Vercel\'s 4.5 MB body limit); the box checks the same size', async () => {
  const { MAX_IMAGE_BYTES } = await import('@/app/api/social-hub/actions/revision-attachment/handler');
  const box = await import('@/lib/revisions/box-state');
  assert.equal(MAX_IMAGE_BYTES, 4 * 1024 * 1024);
  assert.equal(box.MAX_IMAGE_BYTES, MAX_IMAGE_BYTES);
  const { handler, uploads } = attachEnv();
  const form = new FormData();
  form.set('file', new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'big.png', { type: 'image/png' }));
  const res = await handler(new Request('http://hub.test/x', { method: 'POST', body: form }));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { note: string }).note, /over 4 MB/);
  assert.equal(uploads.length, 0);
});
