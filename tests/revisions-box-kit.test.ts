/**
 * Revisions that do anything: the box's kit-path states (waiting for OK, asking with two choices, a finished
 * message with Before | After, set-aside rules, cost and one Undo), attachments, and the before/after plan.
 * Offline: fixture rows only; the old-path rows keep rendering as before (tests/revisions-box*.test.ts).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { RevisionBoxView, type RevisionBoxViewProps } from '@/components/social-hub/post/RevisionBox';
import {
  attachmentFrom, attachmentLabel, beforeAfterPlan, choicesOf, costText, missesOf, imageProblem, linkProblem, normalizeLink, revisionBoxState, toBoxRow, MAX_ATTACHMENTS,
  type BoxRow,
} from '@/lib/revisions/box-state';
import type { Vertical } from '@/lib/social-hub/types';

void AppRouterContext;
(globalThis as { React?: unknown }).React = React;
const NOW = new Date('2026-12-10T15:00:00Z');
const noop = () => {};

let seq = 0;
function row(over: Partial<BoxRow>): BoxRow {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`, status: 'requested', instruction: 'Make the headline shorter', question: null, note: null,
    part: null, fixKind: null, stageTag: null, spendUsd: 0, capUsd: null, ceilingUsd: null, overrideUsd: null,
    createdAt: new Date(NOW.getTime() - (100 - seq) * 1000).toISOString(), startedAt: null, finishedAt: null, parentId: null, undoneAt: null, kind: null, messageId: null, ...over,
  };
}

const slideFiles = (n: number, tag = 'a') => Array.from({ length: n }, (_, i) => `https://cdn.test/${tag}/slide-${i + 1}.png`);
const kitMessage = (over: Partial<BoxRow> = {}) =>
  row({ kind: 'message', status: 'applied', beforeFiles: slideFiles(3), afterFiles: [...slideFiles(3).slice(0, 1), 'https://cdn.test/b/slide-2.png', slideFiles(3)[2]!], spendUsd: 0.12, ...over });
const changeRow = (messageId: string, what: string, over: Partial<BoxRow> = {}) => row({ kind: 'change', status: 'applied', messageId, instruction: what, ...over });

function view(rows: BoxRow[], extra: Partial<RevisionBoxViewProps> = {}, vertical: Vertical = 'carousels'): string {
  const props: RevisionBoxViewProps = {
    state: revisionBoxState(rows, { vertical, now: NOW }),
    busy: null, note: null, text: '', reply: '', amount: '', armed: null,
    onText: noop, onArm: noop, onReply: noop, onAmount: noop, onSubmit: noop, onAnswer: noop, onContinue: noop, onUndo: noop, onUndoAll: noop,
    ...extra,
  };
  return renderToStaticMarkup(React.createElement(RevisionBoxView, props));
}

// ---- finished kit message ----

test('a finished kit message: changes in words, set-aside rules, real cost, one Undo', () => {
  const m = kitMessage({ setAside: [{ rule: 'Headlines stay under six words', where: 'slide 2' }] });
  const rows = [m, changeRow(m.id, 'Slide 2 now says the launch date'), changeRow(m.id, 'The caption is shorter')];
  const s = revisionBoxState(rows, { vertical: 'carousels', now: NOW });
  assert.equal(s.current?.kind, 'applied');
  assert.equal(s.canSubmit, true);
  const html = view(rows);
  assert.match(html, /Done: 2 changes/);
  assert.match(html, /Slide 2 now says the launch date/);
  assert.match(html, /House rule set aside: Headlines stay under six words \(slide 2\)\./);
  assert.match(html, /Cost: \$0\.12\./);
  assert.equal((html.match(/>Undo</g) ?? []).length, 1, 'one Undo for the whole message');
  assert.doesNotMatch(html, /Restore original|Changes made/, 'per-change undo is gone');
});

test('a kit message with changes shows Before | After; only the changed slide is marked', () => {
  const m = kitMessage();
  const html = view([m, changeRow(m.id, 'Slide 2 swapped')]);
  assert.match(html, /class="sh-ba"/);
  assert.match(html, />Before</);
  assert.match(html, />After</);
  assert.equal((html.match(/class="sh-ba__mark">Changed</g) ?? []).length, 2, 'slide 2 is marked on each side');
});

test('the Undo of a kit message is a single click on the message id (no arming)', () => {
  const m = kitMessage();
  const s = revisionBoxState([m, changeRow(m.id, 'x')], { vertical: 'carousels', now: NOW });
  assert.equal(s.current?.kind === 'applied' ? s.current.kit?.messageId : null, m.id);
  assert.equal(s.current?.kind === 'applied' ? s.current.undoMessageId : null, m.id);
});

test('an undone kit message is no longer shown as current', () => {
  const m = kitMessage({ status: 'undone', undoneAt: NOW.toISOString() });
  assert.equal(revisionBoxState([m], { vertical: 'carousels', now: NOW }).current, null);
});

test('no change rows: nothing needed changing, no Undo', () => {
  const html = view([kitMessage({ beforeFiles: [], afterFiles: [] })]);
  assert.match(html, /Nothing needed changing/);
  assert.doesNotMatch(html, />Undo</);
});

test('a free message says Free; tiny costs say Under $0.01', () => {
  assert.equal(costText(0), 'Free');
  assert.equal(costText(0.004), 'Under $0.01');
  assert.equal(costText(1.256), '$1.26');
});

test('a kit message that failed part-way can still be undone as a whole', () => {
  const m = kitMessage({ status: 'failed', note: 'Stopped after the changes it could make.' });
  const s = revisionBoxState([m, changeRow(m.id, 'Slide 1 fixed')], { vertical: 'carousels', now: NOW });
  assert.equal(s.current?.kind, 'failed');
  assert.match(view([m, changeRow(m.id, 'Slide 1 fixed')]), /Undo what was changed/);
});

// ---- waiting for OK ----

test('waiting_ok: the estimate, the changes already made, an OK button; no new request meanwhile', () => {
  const m = row({ kind: 'message', status: 'waiting_ok', instruction: 'Make slide 4 a new picture', estimateUsd: 2.4 });
  const rows = [m, changeRow(m.id, 'Slide 1 headline fixed')];
  const s = revisionBoxState(rows, { vertical: 'carousels', now: NOW });
  assert.equal(s.current?.kind, 'waiting_ok');
  assert.equal(s.canSubmit, false);
  assert.equal(s.polling, false, 'waiting for a person, not for the worker');
  const html = view(rows);
  assert.match(html, /data-state="waiting_ok"/);
  assert.match(html, /about \$2\.40/);
  assert.match(html, /Slide 1 headline fixed/);
  assert.match(html, />OK, spend up to \$2\.40</);
  assert.doesNotMatch(html, /<textarea/);
});

test('waiting_ok with no estimate still says what it needs', () => {
  const html = view([row({ kind: 'message', status: 'waiting_ok', instruction: 'Redo the video' })]);
  assert.match(html, /more than \$2/);
  assert.match(html, />OK, go ahead</);
});

test('waiting_ok: what the estimate pays for, line by line, and what was already spent (live 2026-12-13: a bare $81.16)', () => {
  const m = row({ kind: 'message', status: 'waiting_ok', instruction: 'Louder music; book 4 weeks ahead', estimateUsd: 10.15, spendUsd: 0.11, okLines: [{ what: 'Rebuild scenes 4, 5 and 7', usd: 9.99 }, { what: 'Record one changed line', usd: 0.05 }] });
  const html = view([m]);
  assert.match(html, /about \$10\.15, with the \$0\.11 spent so far/);
  assert.match(html, /Rebuild scenes 4, 5 and 7: about \$9\.99/);
  assert.match(html, /Record one changed line: about \$0\.05/);
  assert.match(html, /Don’t, and undo</, 'no list of changes, so no "these"');
  assert.deepEqual(toBoxRow({ ...(m as object), plan: { okLines: [{ what: 'x', usd: 1 }, { what: 'free', usd: 0 }, { nope: 1 }] }, snapshot: null } as never).okLines, [{ what: 'x', usd: 1 }]);
});

test('a finished kit message whose check still misses says so: partly done, each miss listed (audit 2026-12-13)', () => {
  const note = 'Changed: frame 5 uses the green design; story 2 has a new photo. Still not as asked: frame 5 is still orange; not done: look at the latest render. Cost $0.42.';
  assert.deepEqual(missesOf(note), ['frame 5 is still orange', 'Not checked: look at the latest render']);
  assert.deepEqual(missesOf('Changed: x. House rules set aside: r (w). Cost $0.10.'), []);
  assert.deepEqual(missesOf('Changed: x. Still not as asked: a. House rules set aside: r (w). The post was sent back to review. Cost $0.10.'), ['a']);
  const m = kitMessage({ note });
  const rows = [m, changeRow(m.id, 'Frame 5 uses the green design')];
  const s = revisionBoxState(rows, { vertical: 'stories', now: NOW });
  assert.equal(s.announce, 'Partly done. Some of it isn’t as you asked yet.');
  const html = view(rows, {}, 'stories');
  assert.match(html, /Partly done: 1 change/);
  assert.match(html, /Still not as you asked: frame 5 is still orange/);
  assert.doesNotMatch(html, /Done: 1 change/);
});

// ---- asking ----

test('asking: the one question, its two choices as buttons, and a free-text reply', () => {
  const m = row({ status: 'asking', kind: 'message', question: 'Which slide?', choices: ['Slide 3', 'Slide 5'] });
  const html = view([m]);
  assert.match(html, /Which slide\?/);
  assert.match(html, />Slide 3</);
  assert.match(html, />Slide 5</);
  assert.match(html, />Or say it your way<\/label>/);
  assert.match(html, />Answer<\/button>/);
});

test('asking without choices keeps today’s single free-text reply', () => {
  const html = view([row({ status: 'asking', question: 'Which slide?' })]);
  assert.match(html, />Your answer<\/label>/);
  assert.doesNotMatch(html, /Pick an answer/);
});

test('choicesOf reads exactly two non-empty strings', () => {
  assert.deepEqual(choicesOf({ choices: [' A ', 'B'] }), ['A', 'B']);
  assert.equal(choicesOf({ choices: ['A'] }), null);
  assert.equal(choicesOf({ choices: ['A', ''] }), null);
  assert.equal(choicesOf(null), null);
});

// ---- old path unchanged ----

test('an old-path message (no snapshot) keeps its “Undo all of these” list', () => {
  const m = row({ kind: 'message', status: 'planned' });
  const html = view([m, row({ kind: 'change', messageId: m.id, status: 'applied', instruction: 'Shorter', part: { kind: 'slide', key: '3' } }), row({ kind: 'change', messageId: m.id, status: 'applied', instruction: 'Bluer', part: { kind: 'slide', key: '4' } })]);
  assert.match(html, /Undo all of these/);
  assert.doesNotMatch(html, /sh-ba/);
});

// ---- attachments ----

test('chips: added pictures and links are shown and removable; Add controls are there when the box can attach', () => {
  const html = view([], {
    attachments: [{ id: 'a1', kind: 'image', url: 'https://cdn.test/u/a.png', name: 'logo.png' }, { id: 'a2', kind: 'link', url: 'https://example.com/page' }],
    onAttachFile: noop, onAttachLink: noop, onRemoveAttachment: noop,
  });
  assert.match(html, /logo\.png/);
  assert.match(html, /example\.com\/page/);
  assert.match(html, /aria-label="Remove logo\.png"/);
  assert.match(html, /Add a picture/);
  assert.match(html, /Add a link/);
});

test('without attach handlers the box has no attach controls (old tests, read-only renders)', () => {
  assert.doesNotMatch(view([]), /Add a picture/);
});

test('links: bare addresses get https; junk, duplicates and the limit are refused in plain words', () => {
  assert.equal(normalizeLink('example.com/a'), 'https://example.com/a');
  assert.equal(normalizeLink('javascript:alert(1)'), null);
  assert.equal(normalizeLink('two words.com'), null);
  assert.equal(normalizeLink('localhost'), null);
  assert.equal(linkProblem('', []), '');
  assert.match(linkProblem('nope', [])!, /web address/);
  assert.match(linkProblem('https://a.com/x', [{ id: '1', kind: 'link', url: 'https://a.com/x' }])!, /already added/);
  const full = Array.from({ length: MAX_ATTACHMENTS }, (_, i) => ({ id: String(i), kind: 'link' as const, url: `https://a.com/${i}` }));
  assert.match(linkProblem('https://b.com', full)!, /up to 4/);
  assert.equal(linkProblem('https://b.com', []), null);
});

test('pictures: only images up to 4 MB (under Vercel\'s 4.5 MB body limit)', () => {
  assert.equal(imageProblem({ type: 'image/png', size: 1000 }, []), null);
  assert.match(imageProblem({ type: 'application/pdf', size: 1000 }, [])!, /Only pictures/);
  assert.equal(imageProblem({ type: 'image/png', size: 4 * 1024 * 1024 }, []), null);
  assert.match(imageProblem({ type: 'image/png', size: 4 * 1024 * 1024 + 1 }, [])!, /4 MB/);
});

test('attachmentFrom accepts the bare route answer or one wrapped in `attachment`; rejects anything else', () => {
  const a = { id: 'x', kind: 'image', url: 'https://cdn.test/x.png', name: 'x.png' };
  assert.deepEqual(attachmentFrom(a), a);
  assert.deepEqual(attachmentFrom({ attachment: a }), a);
  assert.equal(attachmentFrom({ id: 'x' }), null);
  assert.equal(attachmentFrom({ note: 'Could not upload' }), null);
  assert.equal(attachmentLabel({ id: '1', kind: 'link', url: 'https://example.com/' }), 'example.com');
});

test('toBoxRow carries the kit fields: files, estimate, attachments, set-aside, choices', () => {
  const full = {
    id: 'i', vertical: 'carousels', itemId: 'p', refs: { postId: 'secret' }, requestedBy: 'tommy@x.com', instruction: 'x', parentId: null, kind: 'message', messageId: null,
    errorCategory: null, errorDetail: null, plan: { choices: ['Yes', 'No'] }, status: 'waiting_ok', question: null, interpretation: null, stageTag: null, fixKind: null, part: null,
    capUsd: null, ceilingUsd: null, overrideUsd: null, spendUsd: 0.2, before: null, after: null, note: null, createdAt: NOW.toISOString(), startedAt: null, finishedAt: null,
    undoneAt: null, undoneBy: null,
    snapshot: { recipe: { big: 'recipe stays on the server' }, files: ['a.png'] }, afterFiles: ['b.png'], estimateUsd: 3, okUsd: null, okBy: 'tommy@x.com',
    attachments: [{ id: '1', kind: 'link', url: 'https://a.com' }], setAside: [{ rule: 'r', where: 'w' }],
  } as unknown as Parameters<typeof toBoxRow>[0];
  const out = toBoxRow(full);
  assert.deepEqual(out.beforeFiles, ['a.png']);
  assert.deepEqual(out.afterFiles, ['b.png']);
  assert.equal(out.estimateUsd, 3);
  assert.deepEqual(out.choices, ['Yes', 'No']);
  const json = JSON.stringify(out);
  assert.equal(json.includes('recipe stays'), false, 'the recipe never goes to the browser');
  assert.equal(json.includes('tommy@'), false);
  assert.equal(json.includes('secret'), false);
});

// ---- before / after ----

test('slides: aligned in order; a replaced slide is marked on both sides; unchanged ones are not', () => {
  const plan = beforeAfterPlan(slideFiles(3), ['https://cdn.test/a/slide-1.png', 'https://cdn.test/b/slide-2.png', 'https://cdn.test/a/slide-3.png']);
  assert.equal(plan.mode, 'slides');
  if (plan.mode !== 'slides') return;
  assert.deepEqual(plan.before.map((s) => s.mark), [null, 'changed', null]);
  assert.deepEqual(plan.after.map((s) => s.mark), [null, 'changed', null]);
  assert.equal(plan.changedCount, 1);
});

test('a Stories set with video frames shows the stills that changed, not its unchanged first clip (live 2026-12-13)', () => {
  const set = 'sets/59d69d65';
  const before = [`${set}/01-opener.jpg`, `${set}/02-story.jpg`, `${set}/03-story.mp4`, `${set}/03-story.jpg`, `${set}/04-story.mp4`, `${set}/04-story.jpg`, `${set}/05-story.jpg`, `${set}/06-story.jpg`, `${set}/07-closer.jpg`];
  const after = before.map((f) => f.replace('02-story.jpg', '02-story.rev1.jpg').replace('05-story.jpg', '05-story.rev2.jpg'));
  const plan = beforeAfterPlan(before, after);
  assert.equal(plan.mode, 'slides');
  if (plan.mode !== 'slides') return;
  assert.equal(plan.changedCount, 2);
  assert.deepEqual(plan.after.filter((s) => s.mark).map((s) => s.src), [`${set}/02-story.rev1.jpg`, `${set}/05-story.rev2.jpg`]);
  // The clip frames show as clips with their stills, in their places.
  assert.deepEqual(plan.after.filter((s) => s.video).map((s) => [s.n, s.src, s.poster]), [[3, `${set}/03-story.mp4`, `${set}/03-story.jpg`], [4, `${set}/04-story.mp4`, `${set}/04-story.jpg`]]);
  // A changed clip and a changed still in one message both show (audit 2026-12-13: the clip alone hid frame 5).
  const both = beforeAfterPlan(before, before.map((f) => f.replace('03-story.mp4', '03-story.rev3.mp4').replace('03-story.jpg', '03-story.rev3.jpg').replace('05-story.jpg', '05-story.rev3.jpg')));
  if (both.mode !== 'slides') throw new Error('slides');
  assert.deepEqual(both.after.filter((s) => s.mark).map((s) => s.n), [3, 5]);
  assert.deepEqual(beforeAfterPlan(['jobs/j/video.mp4'], ['jobs/j/video.rev4.mp4']), { mode: 'video', before: 'jobs/j/video.mp4', after: 'jobs/j/video.rev4.mp4' });
});

test('slides: an inserted slide marks one slide, not every slide after it; a removed one is marked removed', () => {
  const b = slideFiles(3);
  const inserted = beforeAfterPlan(b, [b[0]!, 'https://cdn.test/n/new.png', b[1]!, b[2]!]);
  if (inserted.mode !== 'slides') throw new Error('slides');
  assert.deepEqual(inserted.after.map((s) => s.mark), [null, 'new', null, null]);
  const removed = beforeAfterPlan(b, [b[0]!, b[2]!]);
  if (removed.mode !== 'slides') throw new Error('slides');
  assert.deepEqual(removed.before.map((s) => s.mark), [null, 'removed', null]);
  assert.deepEqual(removed.after.map((s) => s.mark), [null, null]);
});

test('video: two players from the first video of each list; non-media files are ignored', () => {
  const plan = beforeAfterPlan(['https://cdn.test/v1.mp4?x=1', 'https://cdn.test/v1.json'], ['https://cdn.test/v2.mp4', 'https://cdn.test/thumb.jpg']);
  assert.deepEqual(plan, { mode: 'video', before: 'https://cdn.test/v1.mp4?x=1', after: 'https://cdn.test/v2.mp4' });
  const html = renderToStaticMarkup(React.createElement((require('@/components/social-hub/post/BeforeAfter') as typeof import('@/components/social-hub/post/BeforeAfter')).BeforeAfter, { before: ['https://cdn.test/v1.mp4'], after: ['https://cdn.test/v2.mp4'] }));
  assert.equal((html.match(/<video/g) ?? []).length, 2);
  assert.match(html, /Play both from the start/);
});

test('several clip frames (AI Trivia): every frame in order as a clip with its still, the changed ones marked', () => {
  const b = ['f1.mp4', 'f1.jpg', 'f2.mp4', 'f2.jpg', 'f3.mp4', 'f3.jpg'].map((f) => `https://cdn.test/a/${f}`);
  const a = [b[0]!, b[1]!, b[2]!, b[3]!, 'https://cdn.test/r1/f3.mp4', 'https://cdn.test/r1/f3.jpg'];
  const plan = beforeAfterPlan(b, a);
  if (plan.mode !== 'slides') throw new Error('slides');
  assert.deepEqual(plan.after.map((s) => [s.src, s.video, s.poster, s.mark]), [
    [b[0], true, b[1], null],
    [b[2], true, b[3], null],
    ['https://cdn.test/r1/f3.mp4', true, 'https://cdn.test/r1/f3.jpg', 'changed'],
  ]);
  const same = beforeAfterPlan(b, b);
  if (same.mode !== 'slides') throw new Error('slides');
  assert.equal(same.changedCount, 0);
});

test('two clips changed (AI Trivia): both show, not only the first (audit 2026-12-13)', () => {
  const b = ['t/01.mp4', 't/01.jpg', 't/02.mp4', 't/02.jpg', 't/03.mp4', 't/03.jpg'];
  const plan = beforeAfterPlan(b, b.map((f) => f.replace('01.mp4', '01.reva.mp4').replace('03.mp4', '03.revb.mp4')));
  if (plan.mode !== 'slides') throw new Error('slides');
  assert.deepEqual(plan.after.filter((s) => s.mark).map((s) => s.src), ['t/01.reva.mp4', 't/03.revb.mp4']);
});

test('one video and what sits beside it (Explainers sheet; text on screen still, background and raw clip) shows the video', () => {
  assert.deepEqual(beforeAfterPlan(['jobs/j/video.mp4', 'jobs/j/contact-sheet.jpg'], ['jobs/j/video.rev4.mp4', 'jobs/j/contact-sheet.rev4.jpg']), { mode: 'video', before: 'jobs/j/video.mp4', after: 'jobs/j/video.rev4.mp4' });
  const tos = ['v/reel.mp4', 'v/frame.png', 'v/background.png', 'v/raw.mp4'];
  assert.deepEqual(beforeAfterPlan(tos, ['v/reel.rev9.mp4', 'v/frame.png', 'v/background.png', 'v/raw.rev9.mp4']), { mode: 'video', before: 'v/reel.mp4', after: 'v/reel.rev9.mp4' });
});

test('no media files at all: nothing to draw', () => {
  assert.deepEqual(beforeAfterPlan([], []), { mode: 'none' });
  assert.deepEqual(beforeAfterPlan(['a.json'], ['b.txt']), { mode: 'none' });
});

test('asking after clear changes: the changes are listed with an Undo (audit 2026-12-13 A7)', () => {
  const m = kitMessage({ status: 'asking', question: 'Which photo?', choices: ['The CEO', 'The office'] });
  const rows = [m, changeRow(m.id, 'Headline shortened')];
  const s = revisionBoxState(rows, { vertical: 'carousels', now: NOW });
  assert.equal(s.current?.kind, 'asking');
  const html = view(rows);
  assert.match(html, /Headline shortened/);
  assert.match(html, />Undo these</);
});

test('waiting_ok shows why a "Don’t, and undo" did not happen (audit 2026-12-13 A7)', () => {
  const m = row({ kind: 'message', status: 'waiting_ok', instruction: 'Redo scene 2', estimateUsd: 3.45, undoFailed: 'the post files were busy' });
  const html = view([m]);
  assert.match(html, /Undo didn’t happen: the post files were busy/);
});
