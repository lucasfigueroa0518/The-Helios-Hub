/**
 * D6 (2026-12-15): Regenerate's cue and lock. The state derivation (madeRowState / poolRowState), the action lock and the
 * usual-time helper, pure and offline.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  elapsedText,
  isRegenerating,
  lockWhileRegenerating,
  madeRowState,
  poolRowState,
  POOL_STATE_WORDS,
  REGENERATING_LOCK,
  regeneratingLine,
  usualSeconds,
  usualText,
} from '@/lib/content-type/pool-rules';
import { ownPostRun, runForPost } from '@/components/content-type/pool/bits';
import type { ProgressItem } from '@/lib/content-type/progress';
import type { HubIdea, HubPost } from '@/lib/social-hub/types';
import type { ActionMenu, OfferedAction } from '@/lib/social-hub/views/actions';

const run = (state: 'queued' | 'running' | 'failed') => ({ state, stage: null, error: null, requestedAt: '2026-12-15T10:00:00Z', startedAt: state === 'running' ? '2026-12-15T10:01:00Z' : null });

const post = (over: Partial<HubPost> = {}): HubPost => ({
  id: 'p1', vertical: 'explainers', format: 'reel', name: 'A post', description: null, status: 'ready', statusNote: null,
  postedAt: null, publishAt: null, nyDate: null, slot: null, permalink: null, pipelineHref: '/explainers',
  media: { kind: 'none', note: null } as unknown as HubPost['media'], costMicros: null, costNote: null, metrics: {} as HubPost['metrics'], history: [], native: [],
  factorValues: {}, approval: { required: false, approvedAt: null } as unknown as HubPost['approval'], idea: { id: 'explainers:topic:t1', label: 'x' },
  generatedAt: '2026-12-14T10:00:00Z', versions: [], sources: [], costItemKey: null, refs: { jobId: 'j1', topicId: 't1' }, ...over,
});

const idea = (over: Partial<HubIdea> = {}): HubIdea => ({
  id: 'explainers:topic:t1', vertical: 'explainers', title: 'What is a webhook?', score: 0.8, scoreLabel: '', state: 'content_ready', hasContent: true,
  versionCount: 1, generatedAt: null, createdAt: '2026-12-10T12:00:00Z', detail: null, ...over,
});

test('the word: Regenerating', () => {
  assert.equal(POOL_STATE_WORDS.regenerating, 'Regenerating');
});

test('madeRowState: a made post with its own render in flight is Regenerating, for every made status', () => {
  for (const status of ['ready', 'scheduled', 'cancelled', 'skipped'] as const) {
    assert.equal(madeRowState(post({ status }), undefined, run('queued')), 'regenerating', status);
    assert.equal(madeRowState(post({ status }), undefined, run('running')), 'regenerating', status);
  }
  // It wins over Needs you: the version waiting for approval is the one being replaced.
  assert.equal(madeRowState(post({ status: 'ready', approval: { required: true, approvedAt: null } as unknown as HubPost['approval'] }), undefined, run('running')), 'regenerating');
});

test('madeRowState: no run, a failed run, or a post not made / posting / posted keeps its old state', () => {
  assert.equal(madeRowState(post({ status: 'ready' })), 'ready');
  assert.equal(madeRowState(post({ status: 'ready' }), undefined, null), 'ready');
  assert.equal(madeRowState(post({ status: 'ready' }), undefined, run('failed')), 'ready');
  assert.equal(madeRowState(post({ status: 'generating', generatedAt: null }), undefined, run('running')), 'making');
  assert.equal(madeRowState(post({ status: 'publishing' }), undefined, run('running')), 'scheduled');
  assert.equal(madeRowState(post({ status: 'published' }), undefined, run('running')), 'posted');
  assert.equal(madeRowState(post({ status: 'failed' }), undefined, run('running')), 'failed');
  assert.equal(isRegenerating(post({ status: 'ready' }), undefined), false);
});

test('poolRowState: a made idea with a new render in flight is Regenerating; an unmade one is Making', () => {
  assert.equal(poolRowState(idea({ run: run('queued') })), 'regenerating');
  assert.equal(poolRowState(idea({ state: 'on_deck', run: run('running') })), 'regenerating');
  assert.equal(poolRowState(idea({ state: 'idea_only', hasContent: false, run: run('running') })), 'making');
  // Content but not a made state (skipped, retired): a run there is a make, not a regenerate.
  assert.equal(poolRowState(idea({ state: 'idea_only', hasContent: true, run: run('running') })), 'making');
  assert.equal(poolRowState(idea({ run: run('failed') })), 'failed');
  assert.equal(poolRowState(idea()), 'ready');
});

const action = (key: string, a: OfferedAction['plan']['action']): OfferedAction => ({
  key, label: key, plan: { kind: 'post', action: a, label: key, endpoint: '/x', body: {} } as unknown as OfferedAction['plan'], disabled: null, danger: false, confirmTitle: null,
});

test('lock: Approve, Publish now and Regenerate say why; everything else (reschedule, reject) stays', () => {
  const menu: ActionMenu = {
    primary: action('approve', 'approveContent'),
    secondary: [action('reject', 'reject')],
    more: [action('publish', 'hardPublish'), action('regen', 'hardRegenerate'), action('move', 'reschedule'), action('approveC', 'approveCarousel'), action('approveR', 'approveTrialReel')],
    links: [], offNote: null,
  };
  assert.equal(lockWhileRegenerating(menu, false), menu);
  const locked = lockWhileRegenerating(menu, true);
  const off = (m: ActionMenu) => [m.primary!, ...m.secondary, ...m.more].filter((a) => a.disabled).map((a) => a.key).sort();
  assert.deepEqual(off(locked), ['approve', 'approveC', 'approveR', 'publish', 'regen']);
  assert.equal(locked.primary!.disabled, REGENERATING_LOCK);
  assert.equal(menu.primary!.disabled, null, 'the offered menu is not changed in place');
});

test('usual time: the median of past runs, at least two; the words', () => {
  assert.equal(usualSeconds([]), null);
  assert.equal(usualSeconds([240]), null, 'one run does not set the expectation');
  assert.equal(usualSeconds([200, 240, 900]), 240);
  assert.equal(usualSeconds([0, -5, Number.NaN, 300, 180]), 300);
  assert.equal(usualText(null), null);
  assert.equal(usualText(0), null);
  assert.equal(usualText(20), 'usually about 1 min');
  assert.equal(usualText(240), 'usually about 4 min');
  assert.equal(usualText(3600 * 2), 'usually about 2 h');
  assert.equal(usualText(3600 * 1.4), 'usually about 1.5 h');
  assert.equal(elapsedText(83), '1:23');
  assert.equal(elapsedText(3725), '1:02:05');
});

test('the bar line: the head, the time so far, the usual time (left out when there is none)', () => {
  assert.deepEqual(regeneratingLine(83, 240), { head: 'Regenerating · this post is unavailable until the new version is ready', time: '1:23 so far · usually about 4 min' });
  assert.deepEqual(regeneratingLine(83, null), { head: 'Regenerating · this post is unavailable until the new version is ready', time: '1:23 so far' });
  assert.equal(regeneratingLine(null, null).time, null);
});

const item = (over: Partial<ProgressItem>): ProgressItem => ({
  id: 'r1', label: 'x', state: 'running', stage: null, error: null, topicId: null, requestedAt: '2026-12-15T10:00:00Z', startedAt: '2026-12-15T10:01:00Z', typicalSeconds: 240, ...over,
});

test('own run: matched on the post idea (topic, pitch, idea id); a whole-type carousel run is never own', () => {
  const p = post();
  const own = ownPostRun(p, [], [item({ topicId: 't1' })]);
  assert.equal(own?.own, true);
  assert.equal(own?.typicalSeconds, 240);
  assert.equal(madeRowState(p, undefined, own), 'regenerating');
  const drama = post({ vertical: 'reel_ai_drama', idea: { id: 'reel_ai_drama:pitch:k9', label: 'x' }, refs: { jobId: 'j1', pitchId: 'k9' } });
  assert.equal(ownPostRun(drama, [], [item({ topicId: 'k9' })])?.own, true);
  // From the dataset when the poll has nothing: the idea's own run.
  assert.equal(ownPostRun(p, [idea({ run: run('queued') })], [])?.state, 'queued');
  // A carousel daily run that picks its own stories is the type's run: on the status line, not a regenerate.
  const c = post({ vertical: 'carousels', idea: { id: 'carousels:story:s1', label: 'x' }, refs: { postId: 'cp1' } });
  const typeWide = runForPost(c, [], [item({ label: 'Carousel run', topicId: null })]);
  assert.equal(typeWide?.own, false);
  assert.equal(ownPostRun(c, [], [item({ label: 'Carousel run', topicId: null })]), null);
});
