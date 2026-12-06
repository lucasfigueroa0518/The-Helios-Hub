/** One-box revisions: the editor call (offline; `complete` is stubbed, never live). */
import assert from 'node:assert/strict';
import test from 'node:test';

import { EDITOR_MODEL, MAX_CHANGES, planEdits, validatePlan, type Complete } from '@/lib/revisions/editor';
import { clearRegistryForTest, registerDescription, restoreRegistryForTest } from '@/lib/revisions/registry';
import type { ContentTypeDescription, PostSnapshot } from '@/lib/revisions/types';

const snap: PostSnapshot = {
  vertical: 'carousels',
  refs: { postId: 'p1' },
  status: 'review',
  parts: [1, 2, 3, 4].map((n) => ({ ref: { kind: 'slide', key: String(n) }, text: `headline ${n}` })),
};
const desc = {
  vertical: 'carousels',
  label: 'carousel',
  stageTags: ['copy_write', 'photo'],
  fixKinds: ['wording', 'photo'],
  argsGuide: { photo: 'args.hint names the subject.' },
} as unknown as ContentTypeDescription;
const usage = { input_tokens: 2000, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const change = (key: string, o: Record<string, unknown> = {}) => ({
  part: { kind: 'slide', key },
  fixKind: 'wording',
  stageTag: 'copy_write',
  instruction: `Fix slide ${key}.`,
  errorCategory: 'typo',
  errorDetail: `Typo on slide ${key}.`,
  ...o,
});

test('a key written with its kind in front ("slide 3") still finds the part', () => {
  const v = validatePlan({ status: 'ok', changes: [change('slide 3'), change('Slide 4', { fixKind: 'photo' })] }, desc, snap);
  assert.ok('changes' in v);
  assert.deepEqual(v.changes.map((c) => c.interpretation.part.key), ['3', '4']);
  assert.deepEqual(v.skipped, []);
});

test('every valid change is kept, in order, with its error labels', () => {
  const v = validatePlan({ status: 'ok', changes: [change('2'), change('4', { fixKind: 'photo', stageTag: 'photo', errorCategory: 'photo_missing', args: { hint: 'Nvidia servers' } })] }, desc, snap);
  assert.ok('changes' in v);
  assert.deepEqual(v.changes.map((c) => [c.interpretation.part.key, c.interpretation.fixKind, c.errorCategory]), [['2', 'wording', 'typo'], ['4', 'photo', 'photo_missing']]);
  assert.deepEqual(v.changes[1].interpretation.args, { hint: 'Nvidia servers' });
  assert.equal(v.changes[0].errorDetail, 'Typo on slide 2.');
});

test('a bad part or fix kind is skipped with a reason, never a question; good changes still run', () => {
  const v = validatePlan({ status: 'ok', changes: [change('9'), change('1', { fixKind: 'motion' }), change('3')] }, desc, snap);
  assert.ok('changes' in v);
  assert.deepEqual(v.changes.map((c) => c.interpretation.part.key), ['3']);
  assert.deepEqual(v.skipped.map((s) => s.why), ['That part isn’t in this post.', 'This carousel post can’t take that kind of change.']);
});

test('two changes to one part of one kind become one run that does both', () => {
  const v = validatePlan({ status: 'ok', changes: [change('2', { instruction: 'Fix the typo.' }), change('2', { instruction: 'Say Nvidia.' })] }, desc, snap);
  assert.ok('changes' in v);
  assert.equal(v.changes.length, 1);
  assert.equal(v.changes[0].interpretation.instruction, 'Fix the typo. Also: Say Nvidia.');
});

test('labelling slips never drop a change: unknown category -> other, unknown stage -> the first stage', () => {
  const v = validatePlan({ status: 'ok', changes: [change('1', { errorCategory: 'vibes', stageTag: 'nope', errorDetail: '' })] }, desc, snap);
  assert.ok('changes' in v);
  assert.equal(v.changes[0].errorCategory, 'other');
  assert.equal(v.changes[0].interpretation.stageTag, 'copy_write');
  assert.equal(v.changes[0].errorDetail, 'Fix slide 1.');
});

test('at most MAX_CHANGES changes; the rest are skipped with a plain reason', () => {
  const many = { ...snap, parts: Array.from({ length: MAX_CHANGES + 2 }, (_, i) => ({ ref: { kind: 'slide', key: String(i + 1) }, text: 'x' })) };
  const v = validatePlan({ status: 'ok', changes: many.parts.map((p) => change(p.ref.key)) }, desc, many);
  assert.ok('changes' in v);
  assert.equal(v.changes.length, MAX_CHANGES);
  assert.equal(v.skipped.length, 2);
});

test('ask, nonsense and an empty plan all come back as one question', () => {
  assert.deepEqual(validatePlan({ status: 'ask', question: 'Which photo?' }, desc, snap), { question: 'Which photo?' });
  assert.ok('question' in validatePlan(null, desc, snap));
  assert.ok('question' in validatePlan({ status: 'ok', changes: [] }, desc, snap));
});

test('planEdits: Sonnet, the static system block cached, the post and conversation after it', async () => {
  clearRegistryForTest();
  registerDescription(desc);
  try {
    const calls: Parameters<Complete>[0][] = [];
    const complete: Complete = async (r) => {
      calls.push(r);
      return { text: '```json\n' + JSON.stringify({ status: 'ok', changes: [change('2')], skipped: [] }) + '\n```', usage };
    };
    const out = await planEdits({ complete }, { snapshot: snap, thread: [{ who: 'person', text: 'typo on 2' }], earlier: [{ text: 'old ask', outcome: 'changed' }] });
    assert.equal(out.status, 'ok');
    assert.ok(out.costUsd > 0);
    assert.equal(calls[0].model, EDITOR_MODEL);
    const sys = calls[0].system;
    assert.ok(sys.at(-1)?.cache_control, 'the stable prefix carries the cache breakpoint');
    assert.match(sys.map((b) => b.text).join(''), /Make EVERY change the person asked for/);
    assert.match(sys.map((b) => b.text).join(''), /photo: args\.hint names the subject\./);
    const user = String(calls[0].messages[0].content);
    assert.match(user, /part \{"kind":"slide","key":"2"\} \| text: "headline 2"/);
    assert.match(user, /- "old ask" \(changed\)/);
    assert.match(user, /Person: "typo on 2"/);
  } finally {
    restoreRegistryForTest();
  }
});
