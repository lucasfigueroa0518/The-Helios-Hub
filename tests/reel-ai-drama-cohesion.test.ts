/** One story per reel (MD-158–161): the question a script holds, the close question the editor reads, and the wording that carries them. Offline: no model. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { CLOSE_NOTE, questionProblems, validateStoryNotes } from '@/lib/reel-ai-drama/writing/validate';

const DIR = path.join(process.cwd(), 'explainers', 'reel-ai-drama');
const read = (...p: string[]) => fs.readFileSync(path.join(DIR, ...p), 'utf8');

test('a fresh script states its story question: one sentence, or two when it moved from the brief', () => {
  assert.match(questionProblems({})[0]!, /question is missing/);
  assert.match(questionProblems({ question: '  ' })[0]!, /question is missing/);
  assert.deepEqual(questionProblems({ question: 'Will the founders give him control?' }), []);
  assert.deepEqual(questionProblems({ question: 'Will the lab survive the price war? The facts show no risk to it, so the question is why the giants followed.' }), []);
  assert.match(questionProblems({ question: 'One. Two. Three.' })[0]!, /3 sentences/);
});

test('a story note may name the close question; a line the script lacks is still flagged', () => {
  const ok = validateStoryNotes({ tell_back: 'x', notes: [{ lines: [CLOSE_NOTE], note: 'The reel already answered it.' }] }, { lineIds: ['L1', 'L2'] });
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.value!.notes, [{ lines: ['close'], note: 'The reel already answered it.' }]);
  const bad = validateStoryNotes({ tell_back: 'x', notes: [{ lines: ['L9'], note: 'n' }] }, { lineIds: ['L1', 'L2'] });
  assert.match(bad.problems[0]!, /names L9, which the script doesn't have \(lines run L1–L2, and `close` is the close question\)/);
});

test('the prompts name what the code sends: what held, the retelling, the close question, the question field', () => {
  const writer = read('prompts', 'writer.md');
  assert.match(writer, /\*\*What held\*\*/);
  assert.match(writer, /`question` — the story question this script asks and answers/);
  assert.match(writer, /what the beat does for the story's question/);
  const revise = read('prompts', 'writer-revise.md');
  assert.match(revise, /the story editor's\s+retelling/);
  assert.match(revise, /Cut or sharpen before you add/);
  assert.match(revise, /when a note names `close`/);
  const editor = read('prompts', 'story-editor.md');
  assert.match(editor, /the close question that plays after the last line/);
  assert.doesNotMatch(editor, /the length and the close question to others/);
  assert.match(read('prompts', 'director.md'), /A name used only to describe something else/);
});

test('the principles hold one question from hook to close, with no wording left that pulls against it', () => {
  const p = read('craft', 'principles.md');
  assert.match(p, /as the one question the story asks/);
  assert.match(p, /the question the\s+hook opens is still the episode's/);
  assert.match(p, /The hook's promise is the story's question/);
  assert.match(p, /the ending answers the question the hook opened/);
  assert.match(p, /about what the ending means \(must 5\)/);
  assert.match(p, /never in a line whose only job is the credit/);
  assert.match(p, /a handle goes with the name, never in its place/);
  assert.match(p, /a picture is never a reason to add a beat/);
  for (const gone of [/the ending pays off the tension the hook opened/, /The ending pays the hook's promise;/, /favor moments the visual inventory can show\./, /Name people with their role the first time/]) {
    assert.doesNotMatch(p, gone);
  }
});
