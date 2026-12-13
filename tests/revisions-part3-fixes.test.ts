/** Pre-mortem part 3: the LFD pool reads intake once, AI Events browse makes no web request, and the workers' split. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { liveLfdKitDeps } from '@/lib/revisions/kits/last-few-days/live';
import { createAiEventsKit } from '@/lib/revisions/kits/ai-events';

test('LFD pool: one intake query for every headline, newest sighting each', async () => {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const q = (async (text: string, params: unknown[] = []) => {
    calls.push({ text, params });
    if (/FROM lfd\.runs/.test(text)) return { rows: [{ record: { queues: { a: [{ key: 'k1', headline: 'H1' }, { key: 'k2', headline: 'H2' }], b: [{ key: 'k3', headline: 'H3' }] } } }] };
    if (/FROM intake\.items/.test(text)) return { rows: [{ headline: 'H1', url: 'https://x/1', source_name: 'X', body: 'b1' }, { headline: 'H3', url: 'https://x/3', source_name: 'Z', body: null }] };
    throw new Error('not in this test');
  }) as never;
  const out = await liveLfdKitDeps.pool!(q);
  const intake = calls.filter((c) => /FROM intake\.items/.test(c.text));
  assert.equal(intake.length, 1);
  assert.match(intake[0]!.text, /DISTINCT ON \(headline\)/);
  assert.deepEqual(intake[0]!.params, [['H1', 'H2', 'H3']]);
  assert.deepEqual(out.map((p) => p.key), ['k1', 'k3'], 'a headline with no intake row is left out, as before');
  assert.equal(out[1]!.body, '');
});

test('AI Events browse lists stored covers only: it never calls the live image finder', async () => {
  const src = readFileSync('lib/revisions/kits/ai-events.ts', 'utf8');
  const browse = src.slice(src.indexOf('async photos(ctx, query, limit)'), src.indexOf('// Cost first'));
  assert.ok(browse.includes('storedCovers'));
  assert.ok(!browse.includes('imageCandidates'));
  assert.equal(typeof createAiEventsKit, 'function');
});

test('the social worker leaves AI Drama revisions to the drama worker, which claims only them', () => {
  const social = readFileSync('scripts/social_worker.ts', 'utf8');
  assert.equal((social.match(/exclude: \['explainers', 'reel_ai_drama', 'wild_card'\]/g) ?? []).length, 2);
  const drama = readFileSync('scripts/reel_ai_drama_worker.ts', 'utf8');
  assert.match(drama, /only: 'reel_ai_drama'/);
  assert.match(drama, /\['revisions', revisionsStep\]/);
});

test('the deploy guard counts running revisions', () => {
  assert.match(readFileSync('scripts/gcp/deploy-social-worker.sh', 'utf8'), /FROM revisions\.requests WHERE status = 'running'/);
});
