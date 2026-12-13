/**
 * Targeted Revisions task 12: the revision box's view-model (revisionBoxState), pure and offline.
 * Every state the post view shows comes from the item's revision rows (newest first).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { lockReason, partLabel, plainNote, revisionBoxState, suggestOverrideUsd, toBoxRow, type BoxRow } from '@/lib/revisions/box-state';
import type { RevisionRow } from '@/lib/revisions/types';

const NOW = new Date('2026-10-29T15:00:00Z');
let seq = 0;

function row(over: Partial<BoxRow> = {}): BoxRow {
  seq += 1;
  const id = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
  return {
    id,
    status: 'requested',
    instruction: 'Make the headline shorter',
    question: null,
    note: null,
    part: null,
    fixKind: null,
    stageTag: null,
    spendUsd: 0,
    capUsd: null,
    ceilingUsd: null,
    overrideUsd: null,
    createdAt: new Date(NOW.getTime() - (100 - seq) * 1000).toISOString(),
    startedAt: null,
    finishedAt: null,
    parentId: null,
    undoneAt: null,
    kind: null,
    messageId: null,
    ...over,
  };
}

const slide3 = { kind: 'slide', key: '3' };
const slide5 = { kind: 'slide', key: '5' };
const box = (rows: BoxRow[], lock: string | null = null) => revisionBoxState(rows, { vertical: 'carousels', lock, now: NOW });

test('no rows: an empty box ready for a first request', () => {
  const s = box([]);
  assert.equal(s.current, null);
  assert.equal(s.canSubmit, true);
  assert.equal(s.polling, false);
  assert.deepEqual(s.parts, []);
});

test('requested shows revising, with an elapsed hint, and polls', () => {
  const r = row({ status: 'requested', createdAt: new Date(NOW.getTime() - 3 * 60_000).toISOString() });
  const s = box([r]);
  assert.equal(s.current?.kind, 'revising');
  assert.equal(s.polling, true);
  assert.equal(s.canSubmit, false, 'one request at a time');
  assert.match(s.current!.kind === 'revising' ? s.current.hint : '', /3 minutes/);
  assert.match(s.announce, /Revising/);
});

test('running shows revising too', () => {
  const s = box([row({ status: 'running', startedAt: new Date(NOW.getTime() - 20_000).toISOString() })]);
  assert.equal(s.current?.kind, 'revising');
  assert.equal(s.polling, true);
  assert.match(s.current!.kind === 'revising' ? s.current.hint : '', /less than a minute/);
});

test('asking shows the question and a reply input, and stops polling', () => {
  const r = row({ status: 'asking', question: 'Which slide do you mean, 3 or 5?' });
  const s = box([r]);
  assert.equal(s.current?.kind, 'asking');
  assert.equal(s.current!.kind === 'asking' && s.current.question, 'Which slide do you mean, 3 or 5?');
  assert.equal(s.current!.kind === 'asking' && s.current.replyTo, r.id);
  assert.equal(s.polling, false);
});

test('an answered question is not asked again: the reply row is current', () => {
  const ask = row({ status: 'asking', question: 'Which slide?' });
  const reply = row({ status: 'running', parentId: ask.id, instruction: 'Slide 3' });
  const s = box([reply, ask]);
  assert.equal(s.current?.kind, 'revising');
  assert.equal(s.current!.id, reply.id);
});

test('blocked and failed show the plain note and the box is ready for another try', () => {
  for (const status of ['blocked', 'failed'] as const) {
    const s = box([row({ status, part: slide3, note: 'The new headline did not match the article, so it was not changed. Try saying it another way.' })]);
    assert.equal(s.current?.kind, status);
    assert.match(s.current!.kind === status ? s.current.note : '', /did not match the article/);
    assert.equal(s.canSubmit, true);
    assert.equal(s.polling, false);
  }
});

test('a raw error in a failed note is never shown', () => {
  const s = box([row({ status: 'failed', note: 'The revision stopped on an unexpected error: TypeError: Cannot read properties of undefined (reading \'x\'). The original was kept.' })]);
  const note = s.current?.kind === 'failed' ? s.current.note : '';
  assert.doesNotMatch(note, /TypeError|undefined|reading/);
  assert.match(note, /original was kept/i);
  assert.equal(plainNote('failed', null).length > 0, true);
  // A loud could-not-roll-back note keeps its warning, in plain words.
  const loud = plainNote('failed', 'The fix failed. The engine could not roll back (ECONNRESET); the post may still carry the revised content.');
  assert.doesNotMatch(loud, /ECONNRESET|engine/);
  assert.match(loud, /may still show the revised version/);
});

test('paused_at_cap shows the note, the override control and suggests the estimate', () => {
  const note = 'This photo fix is estimated at $0.80, above the $0.50 cap for carousels. Allow a higher amount to run it.';
  const s = box([row({ status: 'paused_at_cap', part: slide3, note, capUsd: 0.5, ceilingUsd: 1.5 })]);
  assert.equal(s.current?.kind, 'paused');
  assert.ok(s.current!.kind === 'paused');
  if (s.current!.kind !== 'paused') return;
  assert.equal(s.current.at, 'cap');
  assert.equal(s.current.note, note);
  assert.equal(s.current.suggestUsd, 0.8);
  assert.equal(s.current.needsAmount, false);
  assert.equal(s.current.notified, false);
  assert.equal(s.polling, false);
});

test('paused_at_cap without a readable estimate suggests the cap', () => {
  assert.equal(suggestOverrideUsd(row({ status: 'paused_at_cap', note: 'Over the cap.', capUsd: 0.5 })), 0.5);
  assert.equal(suggestOverrideUsd(row({ status: 'paused_at_cap', note: null, capUsd: null })), null);
});

test('paused_at_ceiling shows the override button, the amount to enter and the notification line', () => {
  const note = 'Paused at the $1.50 ceiling for carousels after spending $1.52. Nothing was changed; you can keep going.';
  const s = box([row({ status: 'paused_at_ceiling', part: slide3, note, capUsd: 0.5, ceilingUsd: 1.5, spendUsd: 1.52 })]);
  assert.ok(s.current?.kind === 'paused');
  if (s.current?.kind !== 'paused') return;
  assert.equal(s.current.at, 'ceiling');
  assert.equal(s.current.needsAmount, true, 'keep going needs the person to enter an amount');
  assert.equal(s.current.notified, true);
  assert.equal(s.current.note, note);
  assert.equal(s.current.revisionId, s.current.id);
});

test('published disables the box with a one-line reason', () => {
  const lock = lockReason({ status: 'published' });
  assert.equal(lock, 'Published posts can’t be revised.');
  const s = box([row({ status: 'requested' })], lock);
  assert.equal(s.lock, lock);
  assert.equal(s.canSubmit, false);
  assert.equal(s.polling, false);
  assert.deepEqual(s.parts, [], 'no undo on a published post');
  assert.equal(lockReason({ status: 'publishing' }), 'Published posts can’t be revised.');
  assert.equal(lockReason({ status: 'ready', stateId: 'rejected' }), 'Rejected posts can’t be revised.');
  assert.equal(lockReason({ status: 'ready', stateId: 'review' }), null);
});

test('applied shows Done with the fix summary and Undo', () => {
  const r = row({ status: 'applied', part: slide3, fixKind: 'wording', instruction: 'Shorter headline', finishedAt: NOW.toISOString() });
  const s = box([r]);
  assert.ok(s.current?.kind === 'applied');
  if (s.current?.kind !== 'applied') return;
  assert.match(s.current.summary, /Shorter headline/);
  assert.match(s.current.summary, /slide 3/i);
  assert.equal(s.parts.length, 1);
  assert.deepEqual(s.parts[0]!.part, slide3);
  assert.equal(s.parts[0]!.canUndo, true);
  assert.equal(s.parts[0]!.canRestore, false, 'one revision: Undo already goes back to the original');
  assert.equal(s.canSubmit, true);
});

test('two applied revisions on one part show both Undo and Restore original', () => {
  const a = row({ status: 'applied', part: slide3, instruction: 'Shorter' });
  const b = row({ status: 'applied', part: slide3, instruction: 'Even shorter' });
  const s = box([b, a]);
  assert.equal(s.parts.length, 1);
  assert.equal(s.parts[0]!.canUndo, true);
  assert.equal(s.parts[0]!.canRestore, true);
  assert.equal(s.parts[0]!.latest.instruction, 'Even shorter');
  assert.equal(s.parts[0]!.applied, 2);
});

test('after an undo the part still offers Undo while a revision remains, and nothing once none does', () => {
  const a = row({ status: 'applied', part: slide3, instruction: 'Shorter' });
  const b = row({ status: 'undone', part: slide3, instruction: 'Even shorter', undoneAt: NOW.toISOString() });
  const one = box([b, a]);
  assert.equal(one.parts.length, 1);
  assert.equal(one.parts[0]!.canUndo, true);
  assert.equal(one.parts[0]!.latest.instruction, 'Shorter');
  assert.equal(one.current, null, 'an undone row is not a result to show');
  const none = box([row({ status: 'undone', part: slide3, undoneAt: NOW.toISOString() })]);
  assert.deepEqual(none.parts, []);
});

test('rows from a different part do not mix', () => {
  const a = row({ status: 'applied', part: slide3, instruction: 'Shorter' });
  const b = row({ status: 'applied', part: slide5, instruction: 'Brighter photo' });
  const c = row({ status: 'applied', part: slide5, instruction: 'Different photo' });
  const s = box([c, b, a]);
  assert.equal(s.parts.length, 2);
  const p3 = s.parts.find((p) => p.part.key === '3')!;
  const p5 = s.parts.find((p) => p.part.key === '5')!;
  assert.equal(p3.applied, 1);
  assert.equal(p3.canRestore, false);
  assert.equal(p3.latest.instruction, 'Shorter');
  assert.equal(p5.applied, 2);
  assert.equal(p5.canRestore, true);
  assert.equal(p5.latest.instruction, 'Different photo');
  assert.ok(s.current?.kind === 'applied' && /slide 5/i.test(s.current.summary));
});

test('reels parts and labels say "text on screen", never "reels"', () => {
  const s = revisionBoxState([], { vertical: 'reels', lock: null, now: NOW });
  assert.match(s.prompt, /text on screen/);
  assert.doesNotMatch(s.prompt, /reel/i);
  assert.equal(partLabel({ kind: 'stage', key: 'copy' }), 'the words');
  assert.equal(partLabel({ kind: 'stage', key: 'video' }), 'the video');
  assert.equal(partLabel({ kind: 'frame', key: '2' }), 'frame 2');
});

test('toBoxRow keeps only the fields the box needs', () => {
  const full: RevisionRow = {
    id: 'r1', vertical: 'carousels', itemId: 'item-secret', refs: { postId: 'p' }, requestedBy: 'tommy@helios.test',
    instruction: 'Shorter', parentId: null, kind: 'change', messageId: 'm1', errorCategory: 'too_long', errorDetail: 'Too long.', plan: null,
    status: 'applied', question: null,
    interpretation: { vertical: 'carousels', part: slide3, fixKind: 'wording', stageTag: 'copy_write', instruction: 'Shorter' },
    stageTag: 'copy_write', fixKind: 'wording', part: slide3, capUsd: 0.5, ceilingUsd: 1.5, overrideUsd: null, spendUsd: 0.01,
    before: { copy: 'old', files: ['a.png'] }, after: { copy: 'new', files: ['b.png'] }, note: null,
    createdAt: NOW.toISOString(), startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), undoneAt: null, undoneBy: null,
    snapshot: null, afterFiles: null, estimateUsd: null, okUsd: null, okBy: null, attachments: [], setAside: [],
  };
  const out = toBoxRow(full);
  assert.deepEqual(Object.keys(out).sort(), [
    'afterFiles', 'attachments', 'beforeFiles', 'capUsd', 'ceilingUsd', 'choices', 'createdAt', 'estimateUsd', 'finishedAt', 'fixKind', 'id', 'instruction', 'kind',
    'messageId', 'note', 'okLines', 'overrideUsd', 'parentId', 'part', 'question', 'setAside', 'spendUsd', 'stageTag', 'startedAt', 'status', 'undoFailed', 'undoPending', 'undoneAt',
  ]);
  assert.equal(JSON.stringify(out).includes('item-secret'), false);
  assert.equal(JSON.stringify(out).includes('tommy@'), false);
});

test('the box sends the one ref each type\'s revise verb reads', async () => {
  const { readFileSync } = await import('node:fs');
  const { REVISION_REF_KEY, revisionRefs } = await import('@/lib/revisions/box-state');
  const FILES: Record<string, string> = { carousels: 'carousels', reels: 'reels', explainers: 'explainers', stories: 'stories', ai_trivia: 'stories', real_or_ai: 'stories', last_few_days: 'last-few-days', ai_events: 'ai-events', field_notes: 'field-notes', reel_ai_drama: 'reel-ai-drama', wild_card: 'wild-card' };
  for (const [vertical, key] of Object.entries(REVISION_REF_KEY)) {
    const src = readFileSync(`lib/publishing/actions/${FILES[vertical]}.ts`, 'utf8');
    const verbs = src.slice(src.indexOf('reviseVerbs('));
    // The key is written in place, or through a constant the file sets to it.
    const named = [...src.matchAll(/const (\w+) = '(\w+)';/g)].filter((m) => m[2] === key).map((m) => m[1]);
    assert.match(verbs, new RegExp(`need\\(t, (?:'${key}'${named.map((n) => `|${n}`).join('')})\\)`), `${vertical} revise verbs read ${key}`);
  }
  assert.deepEqual(revisionRefs('reels', { postIdeaId: 'a', videoJobId: 'b' }), { videoJobId: 'b' });
  assert.equal(revisionRefs('stories', {}), null);
});

// ── Fix round 1 ─────────────────────────────────────────────────────────────

test('keep going at the ceiling must allow more than the ceiling, defaulting to twice it', async () => {
  const { overrideProblem } = await import('@/lib/revisions/box-state');
  const note = 'Paused at the $1.50 ceiling for carousels after spending $1.52. Nothing was changed; you can keep going.';
  const s = box([row({ status: 'paused_at_ceiling', note, capUsd: 0.5, ceilingUsd: 1.5, spendUsd: 1.52 })]);
  assert.ok(s.current?.kind === 'paused');
  if (s.current?.kind !== 'paused') return;
  assert.equal(s.current.minUsd, 1.5);
  assert.equal(s.current.suggestUsd, 3);
  assert.match(overrideProblem(s.current, '1.5') ?? '', /more than \$1\.50/);
  assert.match(overrideProblem(s.current, '1') ?? '', /more than \$1\.50/);
  assert.equal(overrideProblem(s.current, '1.51'), null);
  assert.equal(overrideProblem(s.current, '3'), null);
  assert.match(overrideProblem(s.current, '0') ?? '', /above \$0|more than/);
  assert.match(overrideProblem(s.current, 'abc') ?? '', /amount/i);
  assert.equal(overrideProblem(s.current, ''), '', 'empty: nothing to say yet, but not allowed');
});

test('the cap pause keeps its rule: any amount above $0', async () => {
  const { overrideProblem } = await import('@/lib/revisions/box-state');
  const s = box([row({ status: 'paused_at_cap', note: 'This photo fix is estimated at $0.80, above the $0.50 cap for carousels. Allow a higher amount to run it.', capUsd: 0.5, ceilingUsd: 1.5 })]);
  if (s.current?.kind !== 'paused') return assert.fail('paused');
  assert.equal(s.current.minUsd, null);
  assert.equal(s.current.suggestUsd, 0.8);
  assert.equal(overrideProblem(s.current, '0.3'), null);
  assert.match(overrideProblem(s.current, '0') ?? '', /above \$0/);
});

test('after an ask-back the Done line names the original request, not the reply', () => {
  const ask = row({ status: 'asking', question: 'Which slide?', instruction: 'Make the headline shorter' });
  const reply = row({ status: 'applied', parentId: ask.id, instruction: 'slide 3', part: slide3 });
  const s = box([reply, ask]);
  assert.ok(s.current?.kind === 'applied');
  assert.equal(s.current?.kind === 'applied' && s.current.summary, 'Done: “Make the headline shorter” (slide 3).');
  assert.equal(s.parts[0]!.latest.instruction, 'Make the headline shorter');
});

test('notes from the action routes get the same plain treatment as rows', async () => {
  const { plainPostNote } = await import('@/lib/revisions/box-state');
  assert.equal(plainPostNote(true, 'Undid the last revision of slide 3.'), 'Undid the last revision of slide 3.');
  const raw = plainPostNote(false, 'Restoring slide 3 failed and its content did not change: TypeError: x is undefined.');
  assert.doesNotMatch(raw, /TypeError|undefined/);
  assert.match(raw, /nothing was changed/i);
  assert.equal(plainPostNote(false, 'That question was already answered.'), 'That question was already answered.');
  assert.match(plainPostNote(false, undefined), /didn’t work/);
});

test('Restore original takes two clicks: the first arms it, the second runs it', async () => {
  const { restoreClick } = await import('@/lib/revisions/box-state');
  assert.equal(restoreClick(null, 'slide:3'), 'arm');
  assert.equal(restoreClick('slide:5', 'slide:3'), 'arm');
  assert.equal(restoreClick('slide:3', 'slide:3'), 'run');
});

test('the box uses the server\'s instruction limit', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('components/social-hub/post/RevisionBox.tsx', 'utf8');
  assert.match(src, /import \{[^}]*INSTRUCTION_MAX_CHARS[^}]*\} from '@\/lib\/revisions\/types'/);
  assert.doesNotMatch(src, /=\s*1000\b/);
  // types.ts is safe in the browser: type-only imports.
  const types = readFileSync('lib/revisions/types.ts', 'utf8');
  for (const m of types.matchAll(/^import\s+(type\s+)?/gm)) assert.ok(m[1], 'lib/revisions/types.ts must import types only');
});

// ── Fix round 2: an earlier allowance raises the limit the row hit ─────────────

test('a ceiling pause after an earlier allowance counts that allowance as the limit', async () => {
  const { overrideProblem } = await import('@/lib/revisions/box-state');
  // The engine logs the base ceiling (1.5) but ran with max(ceiling, override) = 3.
  const note = 'Paused at the $3.00 ceiling for carousels after spending $3.02. Nothing was changed; you can keep going.';
  const s = box([row({ status: 'paused_at_ceiling', note, capUsd: 0.5, ceilingUsd: 1.5, overrideUsd: 3, spendUsd: 3.02 })]);
  if (s.current?.kind !== 'paused') return assert.fail('paused');
  assert.equal(s.current.minUsd, 3);
  assert.equal(s.current.suggestUsd, 6);
  assert.match(overrideProblem(s.current, '2.50') ?? '', /more than \$3\.00/);
  assert.match(overrideProblem(s.current, '3') ?? '', /more than \$3\.00/);
  assert.equal(overrideProblem(s.current, '3.01'), null);
});

test('a ceiling pause with no earlier allowance is unchanged', () => {
  const s = box([row({ status: 'paused_at_ceiling', note: 'Paused.', capUsd: 0.5, ceilingUsd: 1.5, overrideUsd: null })]);
  if (s.current?.kind !== 'paused') return assert.fail('paused');
  assert.equal(s.current.minUsd, 1.5);
  assert.equal(s.current.suggestUsd, 3);
});

test('a cap pause after an earlier allowance needs more than that allowance', async () => {
  const { overrideProblem } = await import('@/lib/revisions/box-state');
  // Estimate unreadable: the fallback must not be the base cap, which would only pause again.
  const s = box([row({ status: 'paused_at_cap', note: 'Over the cap.', capUsd: 0.5, ceilingUsd: 1.5, overrideUsd: 0.8 })]);
  if (s.current?.kind !== 'paused') return assert.fail('paused');
  assert.equal(s.current.minUsd, 0.8);
  assert.equal(s.current.suggestUsd, 1.6);
  assert.match(overrideProblem(s.current, '0.6') ?? '', /more than \$0\.80/);
  // With a readable estimate, the estimate is still the suggestion.
  const e = box([row({ status: 'paused_at_cap', note: 'This photo fix is estimated at $1.20, above the $0.80 cap for carousels. Allow a higher amount to run it.', capUsd: 0.5, overrideUsd: 0.8 })]);
  assert.equal(e.current?.kind === 'paused' && e.current.suggestUsd, 1.2);
  // No earlier allowance: unchanged (any amount above $0, the estimate or the cap suggested).
  const plain = box([row({ status: 'paused_at_cap', note: 'Over the cap.', capUsd: 0.5, overrideUsd: null })]);
  assert.equal(plain.current?.kind === 'paused' && plain.current.minUsd, null);
  assert.equal(plain.current?.kind === 'paused' && plain.current.suggestUsd, 0.5);
});

test('a row swept after a worker restart shows as failed with its note, and the box takes a new request again', async () => {
  const { RESTARTED_NOTE } = await import('@/lib/revisions/store');
  const stuck = box([row({ id: 'r1', status: 'running', startedAt: '2026-10-29T09:00:00Z' })]);
  assert.equal(stuck.canSubmit, false);
  assert.equal(stuck.polling, true);
  const swept = box([row({ id: 'r1', status: 'failed', note: RESTARTED_NOTE, startedAt: '2026-10-29T09:00:00Z', finishedAt: '2026-10-29T14:00:00Z' })]);
  assert.deepEqual(swept.current, { kind: 'failed', id: 'r1', note: RESTARTED_NOTE });
  assert.equal(swept.canSubmit, true);
  assert.equal(swept.polling, false);
});

test('after an answer, the running panel quotes the original sentence, not the one-word reply', () => {
  const ask = row({ id: 'a', status: 'asking', instruction: 'make it better', question: 'Which part?', createdAt: new Date(NOW.getTime() - 120_000).toISOString() });
  const reply = row({ id: 'b', status: 'running', instruction: 'Orange', parentId: 'a', startedAt: new Date(NOW.getTime() - 20_000).toISOString(), createdAt: new Date(NOW.getTime() - 60_000).toISOString() });
  const s = box([ask, reply]);
  assert.equal(s.current?.kind, 'revising');
  assert.equal(s.current!.kind === 'revising' ? s.current.instruction : '', 'make it better');
});

/* ── One-box revisions: a message and its change rows ── */

test('a message being read shows "Reading your request" and polls', () => {
  const m = row({ kind: 'message', status: 'running', startedAt: NOW.toISOString() });
  const s = revisionBoxState([m], { vertical: 'carousels', lock: null, now: NOW });
  assert.equal(s.current?.kind, 'revising');
  assert.match(s.current?.kind === 'revising' ? s.current.hint : '', /Reading your request/);
  assert.equal(s.polling, true);
});

test('a planned message with changes still running shows progress, not the change rows on their own', () => {
  const m = row({ kind: 'message', status: 'planned', instruction: 'fix 3 and 4' });
  const a = row({ kind: 'change', messageId: m.id, status: 'applied', part: slide3, instruction: 'Fix the typo.' });
  const b = row({ kind: 'change', messageId: m.id, status: 'running', part: { kind: 'slide', key: '4' }, instruction: 'Name Nvidia.' });
  const s = revisionBoxState([m, a, b], { vertical: 'carousels', lock: null, now: NOW });
  assert.equal(s.current?.kind, 'revising');
  assert.equal(s.current?.kind === 'revising' ? s.current.instruction : '', 'fix 3 and 4');
  assert.match(s.current?.kind === 'revising' ? s.current.hint : '', /Making 2 changes, 1 done so far/);
  assert.equal(s.canSubmit, false);
});

test('a finished message lists each change, what was left out, and offers Undo all', () => {
  const m = row({ kind: 'message', status: 'planned', instruction: 'fix 3, 4 and 5', note: 'Not changed: a song (Carousels have no music).' });
  const a = row({ kind: 'change', messageId: m.id, status: 'applied', part: slide3, instruction: 'Fix the typo.' });
  const b = row({ kind: 'change', messageId: m.id, status: 'applied', part: { kind: 'slide', key: '4' }, instruction: 'Name Nvidia.' });
  const c = row({ kind: 'change', messageId: m.id, status: 'failed', part: { kind: 'slide', key: '5' }, instruction: 'New photo.', note: 'No photo passed the checks.' });
  const s = revisionBoxState([m, a, b, c], { vertical: 'carousels', lock: null, now: NOW });
  assert.equal(s.current?.kind, 'applied');
  if (s.current?.kind !== 'applied') return;
  assert.equal(s.current.summary, 'Made 2 of 3 changes for “fix 3, 4 and 5”.');
  assert.deepEqual(s.current.changes?.map((l) => [l.label, l.state]), [['slide 3', 'done'], ['slide 4', 'done'], ['slide 5', 'not_made']]);
  assert.equal(s.current.changes?.[2].note, 'No photo passed the checks.');
  assert.equal(s.current.skipped, 'Not changed: a song (Carousels have no music).');
  assert.equal(s.current.undoMessageId, m.id);
  assert.deepEqual(s.parts.map((p) => p.label).sort(), ['slide 3', 'slide 4'], 'each changed part keeps its own Undo');
  assert.equal(s.canSubmit, true);
});

test('a message whose every change failed reads as failed; one paused change shows its allowance control', () => {
  const m = row({ kind: 'message', status: 'planned' });
  const a = row({ kind: 'change', messageId: m.id, status: 'failed', part: slide3, note: 'The words did not pass the checks.' });
  let s = revisionBoxState([m, a], { vertical: 'carousels', lock: null, now: NOW });
  assert.equal(s.current?.kind, 'failed');
  assert.match(s.current?.kind === 'failed' ? s.current.note : '', /slide 3: The words did not pass the checks\./);

  const m2 = row({ kind: 'message', status: 'planned' });
  const p = row({ kind: 'change', messageId: m2.id, status: 'paused_at_cap', part: slide3, capUsd: 0.2, note: 'This photo fix is estimated at $0.40, above the $0.20 cap.' });
  s = revisionBoxState([m, a, m2, p], { vertical: 'carousels', lock: null, now: NOW });
  assert.equal(s.current?.kind, 'paused');
  assert.equal(s.current?.kind === 'paused' ? s.current.revisionId : '', p.id);
});

test('one change in place: no Undo all (the part’s own Undo does it)', () => {
  const m = row({ kind: 'message', status: 'planned' });
  const a = row({ kind: 'change', messageId: m.id, status: 'applied', part: slide3 });
  const s = revisionBoxState([m, a], { vertical: 'carousels', lock: null, now: NOW });
  assert.equal(s.current?.kind === 'applied' ? s.current.undoMessageId : 'x', null);
});
