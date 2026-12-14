/**
 * AI Trivia fixture: one question set (question clip, answer clip) on the Stories test database, a one-question pool,
 * and stubs for the trivia renderer, ffmpeg, storage, the trivia check and writer, the critter direction, the designer
 * and the sound library. Lifted from tests/revisions-kit-ai-trivia.test.ts, which imports it; also the battery harness.
 */
import { createAiTriviaKit } from '@/lib/revisions/kits/ai-trivia';
import type { StoriesKitDeps } from '@/lib/revisions/kits/stories/deps';
import type { FrameData, TriviaCopy } from '@/lib/stories/render/types';
import { claimNextRequested, markReady, requestSet, saveBuild, saveFrameRender } from '@/lib/stories/repository';
import type { TriviaPoolPayload } from '@/lib/stories/trivia/types';

import { editHtmlCases, type KitHarness } from './harness';
import { openStoriesKitDb, realUnschedule, storiesEnv, withoutSetStatus } from './stories-common';

export const SCORE = { hook: 4, clarity: 4, surprise: 4 } as never;
export const COPY: TriviaCopy = {
  question: 'Which company released the first GPT model?',
  options: [{ letter: 'A', text: 'OpenAI' }, { letter: 'B', text: 'Google' }, { letter: 'C', text: 'Meta' }],
  correct: 'A',
  answerLine: 'OpenAI released GPT-1 in 2018.',
};
export const Q = { cellId: 'cell1', question: COPY.question, options: COPY.options as never, correct: 'A' as const, answerLine: COPY.answerLine, sources: ['https://openai.test/gpt1'], writerScore: SCORE };
export const POOL: TriviaPoolPayload[] = [
  { kind: 'trivia', q: { ...Q, cellId: 'cell2', question: 'What does the T in GPT stand for?', options: [{ letter: 'A', text: 'Transformer' }, { letter: 'B', text: 'Token' }, { letter: 'C', text: 'Tensor' }] as never, correct: 'A', answerLine: 'Transformer, the 2017 architecture.' }, jevScore: SCORE, score: 4, writtenOn: '2026-10-27' },
];

export async function seed() {
  const { db, pg, q } = await openStoriesKitDb();
  const { set } = await requestSet(db, { series: 'ai_trivia', nyDate: '2026-10-28', trigger: 'click', style: 'polished' });
  await claimNextRequested(db);
  const frames: FrameData[] = [{ role: 'question', ...COPY } as FrameData, { role: 'answer', ...COPY } as FrameData];
  const rows = await saveBuild(db, set.id, {
    payload: { trivia: { q: Q, scores: { writer: SCORE, jev: SCORE, score: 4 }, factCheck: { verdict: 'pass', problems: [], sources: [] } } },
    frames: frames.map((copy, i) => ({ seq: i + 1, role: copy.role, backdrop: 'black' as const, template: 'trivia', copy, photo: null })),
    candidates: [],
  });
  for (const f of rows) await saveFrameRender(db, f.id, { storagePath: `sets/${set.id}/0${f.seq}-${f.role}.mp4`, jpegBytes: 1000, review: {} });
  await markReady(db, set.id, false);
  return { q, pg, setId: set.id };
}

export function stubs(over: Partial<StoriesKitDeps> = {}) {
  const calls: string[] = [];
  const uploads: string[] = [];
  const ffmpegArgs: string[][] = [];
  const no = (name: string) => async () => {
    throw new Error(`${name} must not be called here`);
  };
  const deps: StoriesKitDeps = {
    renderStill: no('renderStill'),
    composeStoryVideo: no('composeStoryVideo'),
    renderTrivia: async (frames) => (calls.push(`renderTrivia:${frames.length}`), { clips: [{ role: 'question', mp4: Buffer.from('q'), poster: Buffer.from('qp') }, { role: 'answer', mp4: Buffer.from('a'), poster: Buffer.from('ap') }] }),
    ffmpeg: async (args, inputs, output) => {
      const files = Object.fromEntries([...Object.keys(inputs), output].map((k) => [k, `/tmp/${k}`]));
      ffmpegArgs.push(args(files));
      return Buffer.from(output);
    },
    htmlToPng: async () => Buffer.from('png'),
    designHtml: no('designHtml'),
    upload: async (p) => void uploads.push(p),
    sign: async (p) => `https://signed.test/${p}`,
    download: no('download'),
    newId: () => 'r1',
    unschedule: async () => ({ ok: true, note: '' }),
    design: async () => ({ html: '<html></html>' }),
    heldPhotos: no('heldPhotos'),
    sourceText: no('sourceText'),
    factCheck: no('factCheck'),
    rewrite: no('rewrite'),
    findPhoto: no('findPhoto'),
    photoFromUrl: no('photoFromUrl'),
    findClip: no('findClip'),
    passedOver: no('passedOver'),
    triviaCheck: async (_q, i) => (calls.push(`check:${i.text.question}`), { verdict: 'pass', problems: [], sources: [] }),
    triviaRewrite: async (i) => (calls.push(`rewrite:${i.brief}`), { ...i.text, question: 'Which lab released GPT-1 in 2018?' }),
    triviaDirect: async () => ({ spot: 'sign-left', question: [], answer: [] }) as never,
    triviaPool: async () => POOL,
    readSound: async () => Buffer.from('wav'),
    soundLibrary: async () => [
      { id: 'jingle-bright', file: '/sfx/jingle.wav', tags: ['music'], duration: 8 },
      { id: 'whoosh', file: '/sfx/whoosh.wav', tags: ['transition'], duration: 1 },
    ],
    roaPool: no('roaPool'),
    roaPhoto: no('roaPhoto'),
    roaLine: no('roaLine'),
    markPool: async (_q, series, keys, used) => void calls.push(`mark:${series}:${keys.join(',')}:${used}`),
    rand: () => 0.5,
    ...over,
  };
  return { deps, calls, uploads, ffmpegArgs };
}


// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

export const harness: KitHarness = {
  vertical: 'ai_trivia',
  async setup() {
    const { q, pg, setId } = await seed();
    // The live critter direction always gives beats on both clips (a direction without them fails type_checks).
    const { deps, calls, uploads, ffmpegArgs } = stubs({ unschedule: realUnschedule, triviaDirect: async () => ({ spot: 'sign-left', question: [{ at: 2 }], answer: [{ at: 1 }] }) as never });
    return storiesEnv({ vertical: 'ai_trivia', pg, q, setId, kit: createAiTriviaKit(deps), calls: { calls, uploads, ffmpegArgs } });
  },
  tools: {
    browse: {
      happy: { args: { pool: 'items' } },
      badTarget: { args: { pool: 'photos' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool; nothing is locked' },
    },
    set: {
      happy: { args: { path: 'options/2/text', value: 'Anthropic' } },
      badTarget: { args: { path: 'frames/9/question', value: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { path: 'options/2/text' }, errors: ['bad_args'] },
      lockedField: { args: { path: 'frames/1/copy/role', value: 'answer' }, errors: ['bad_args'] },
    },
    time: {
      happy: { args: { op: 'remove', what: 'answer', at_ms: 14_000 } },
      badTarget: { args: { op: 'remove', what: 'frames/9', at_ms: 1000 }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'remove', what: 'answer' }, errors: ['bad_args'] },
      lockedField: { na: 'the clips are only locked once sent to Instagram (recipe.ts writeRecipe); a set in review has none' },
    },
    write: {
      happy: { args: { target: { element: 'question' }, brief: 'name the year' } },
      badTarget: { args: { target: { element: 'frame 9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'question' } }, errors: ['bad_args'] },
      lockedField: { na: 'the question is only locked once sent to Instagram; a set in review has none' },
    },
    score: {
      happy: { args: { op: 'music', pick: 'jingle-bright', level_db: -14 } },
      badTarget: { args: { op: 'music', pick: 'no-such-track', level_db: -14 }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'mix' }, errors: ['bad_args'] },
      lockedField: { na: 'the sound is only locked once sent to Instagram; a set in review has none' },
    },
    design: {
      happy: { args: { target: { path: 'frames/1' }, brief: 'a thin orange rule under the question' } },
      badTarget: { args: { target: { path: 'frames/9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'frames/1' } }, errors: ['bad_args'] },
      lockedField: { na: 'a design layer is only locked on a frame sent to Instagram (common.ts `sent`); a set in review has none' },
    },
    swap_item: {
      happy: { args: { target: { element: 'question' } } },
      badTarget: { args: { target: { element: 'frame 9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { na: 'swap_item needs no topic or pick: with neither it takes the next pool question (ai-trivia.ts remake)' },
      lockedField: { na: 'a question is only locked once sent to Instagram; a set in review has none' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'options/2/text', values: ['Anthropic', 'Microsoft'] },
  notes: {
    wording: { instruction: 'Make option C Anthropic', stageTag: 'check', calls: [{ tool: 'set', input: { path: 'options/2/text', value: 'Anthropic' } }] },
    visual: { instruction: 'Add a thin orange rule under the question', stageTag: 'direct', calls: [{ tool: 'design', input: { target: { path: 'frames/1' }, brief: 'a thin orange rule under the question' } }] },
    remake: {
      instruction: 'Use a different question',
      stageTag: 'pick',
      calls: [{ tool: 'swap_item', input: { target: { element: 'question' } } }],
      expect(_env, _row, now) {
        const q = (now.recipe as { frames: Array<{ copy: TriviaCopy }> }).frames[0]!.copy.question;
        if (q !== POOL[0]!.q.question) throw new Error(`the question is ${q}`);
      },
    },
  },
  paid: { tool: 'write', input: { target: { element: 'question' }, brief: 'name the year' } },
  signBucket: 'stories', // lib/revisions/kits/stories/live.ts upload/sign → lib/stories/storage.ts STORIES_BUCKET
  sampleKey: 'sets/72000000-0000-4000-8000-000000000003/01-question.mp4',
  worker: 'social',
  // The set's live status rides in the recipe (stories/recipe.ts SetRec.status); "back as it was" means its content.
  comparable: withoutSetStatus,
};
