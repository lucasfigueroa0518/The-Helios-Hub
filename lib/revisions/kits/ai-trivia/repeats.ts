/**
 * The repeat check for a revision's trivia check. A set's own question is already in the earlier list (it was pulled
 * from the pool for this set, and a game day may hold it too), so checking the set against every earlier question
 * found it repeating itself and refused every edit (revisions 839ca0a4, 66113390). Here the set's own pool keys are
 * left out first; everything else follows the nightly check (lib/stories/trivia/repeats.ts checkRepeat, unchanged):
 * plain repeats are caught in code, and the model reads the questions on the theme plus close ones from other themes.
 */
import { checkRepeat, type Earlier, type RepeatCheck } from '@/lib/stories/trivia/repeats';
import type { TriviaPoolPayload } from '@/lib/stories/trivia/types';

import type { TriviaText } from '../stories/deps';

/** This set's own questions: its pool keys (current, and any a swap took or replaced) and the cell its question is on. */
export type TriviaOwn = { keys: string[]; cellId: string | null };

/** The revised question against every earlier question that is not this set's own. */
export function revisionRepeat(all: readonly Earlier[], text: TriviaText, own: TriviaOwn): RepeatCheck {
  const mine = new Set(own.keys);
  const others = all.filter((e) => !mine.has(e.key));
  // Written after everything (a revision comes after the set was made), so every other question counts. n = -1 gives it
  // a key no real question has, so checkRepeat drops nothing else as "itself" (the own keys are already out).
  const p = {
    kind: 'trivia',
    q: { cellId: own.cellId ?? '', n: -1, question: text.question, options: text.options, correct: text.correct, answerLine: text.answerLine, sources: text.sources },
    writtenOn: '\uffff',
  } as unknown as TriviaPoolPayload;
  return checkRepeat(others, p);
}
