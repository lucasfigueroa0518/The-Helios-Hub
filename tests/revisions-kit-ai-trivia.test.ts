/**
 * Revisions that do anything: the AI Trivia kit on PGlite (openLocalStoriesDb). Offline: the trivia renderer, ffmpeg,
 * storage, the trivia check, the rewrite, the critter direction, the designer and the sound library are stubs.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createAiTriviaKit, TRIVIA_CHECK_USD, TRIVIA_DIRECT_USD, TRIVIA_SWAP_USD, triviaCopyChecks } from '@/lib/revisions/kits/ai-trivia';
import { clipArgs, editProblems } from '@/lib/revisions/kits/ai-trivia/edit';
import type { StoriesKitDeps } from '@/lib/revisions/kits/stories/deps';
import { readRecipe } from '@/lib/revisions/kits/stories/recipe';
import type { Query } from '@/lib/social/store/pg';
import { openLocalStoriesDb } from '@/lib/stories/local-db';
import type { FrameData, TriviaCopy } from '@/lib/stories/render/types';
import { claimNextRequested, markReady, requestSet, saveBuild, saveFrameRender } from '@/lib/stories/repository';
import type { TriviaPoolPayload } from '@/lib/stories/trivia/types';

const SCORE = { hook: 4, clarity: 4, surprise: 4 } as never;
const COPY: TriviaCopy = {
  question: 'Which company released the first GPT model?',
  options: [{ letter: 'A', text: 'OpenAI' }, { letter: 'B', text: 'Google' }, { letter: 'C', text: 'Meta' }],
  correct: 'A',
  answerLine: 'OpenAI released GPT-1 in 2018.',
};
const Q = { cellId: 'cell1', question: COPY.question, options: COPY.options as never, correct: 'A' as const, answerLine: COPY.answerLine, sources: ['https://openai.test/gpt1'], writerScore: SCORE };
const POOL: TriviaPoolPayload[] = [
  { kind: 'trivia', q: { ...Q, cellId: 'cell2', question: 'What does the T in GPT stand for?', options: [{ letter: 'A', text: 'Transformer' }, { letter: 'B', text: 'Token' }, { letter: 'C', text: 'Tensor' }] as never, correct: 'A', answerLine: 'Transformer, the 2017 architecture.' }, jevScore: SCORE, score: 4, writtenOn: '2026-10-27' },
];

async function seed() {
  const { db } = await openLocalStoriesDb();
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
  const q: Query = async (text, params) => ({ rows: (await db.query(text, params)).rows as never[] });
  return { q, setId: set.id };
}

function stubs(over: Partial<StoriesKitDeps> = {}) {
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

async function ctxOf(kit: RevisionKit, q: Query, setId: string): Promise<KitCtx> {
  const post = await kit.load(q, { setId });
  assert.ok(post);
  return { q, refs: { setId }, post, meter: createCostMeter(2), attachments: [], now: () => new Date() };
}
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};
const copyOf = async (q: Query, setId: string, i: number) => (await readRecipe(q, setId))!.frames[i]!.copy as TriviaCopy;

test('coverage: every ai_trivia leaf is makeable by a tool the kit has', () => {
  const kit = createAiTriviaKit(stubs().deps);
  for (const leaf of TYPE_LEAVES.ai_trivia) assert.ok(LEAF_TOOLS[leaf]!.some((t) => kit.tools[t]), `leaf ${leaf}`);
});

test('set writes one option on both clips and the payload; restore puts it back', async () => {
  const { q, setId } = await seed();
  const kit = createAiTriviaKit(stubs().deps);
  const before = await readRecipe(q, setId);
  const snap = await kit.snapshot(q, { setId });
  const r = ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'options/2/text', value: 'Anthropic' }));
  assert.equal(r.factsChanged, true);
  for (const i of [0, 1]) {
    const c = await copyOf(q, setId, i);
    assert.equal(c.options[2]!.text, 'Anthropic');
    assert.equal(c.options[0]!.text, 'OpenAI');
    assert.equal(c.question, COPY.question);
  }
  await kit.restore(q, { setId }, snap);
  assert.deepEqual(await readRecipe(q, setId), before);
});

test('hard checks: "!" and an answer that is not an option; 4 options is soft only', () => {
  assert.ok(triviaCopyChecks({ ...COPY, question: 'Who made GPT!' }).hard.length);
  assert.ok(triviaCopyChecks({ ...COPY, correct: 'D' }).hard.length);
  const four = triviaCopyChecks({ ...COPY, options: [...COPY.options, { letter: 'D', text: 'Apple' }] });
  assert.equal(four.hard.length, 0);
  assert.ok(four.soft.some((s) => /3 options/.test(s.rule)));
  assert.ok(editProblems({ answer_cut_ms: 4000 }).length, 'the reveal survives a trim');
});

test('factCheck runs the trivia check (stubbed) and a failure is hard', async () => {
  const { q, setId } = await seed();
  const kit = createAiTriviaKit(stubs({ triviaCheck: async () => ({ verdict: 'fail', problems: ['two answers are true'], sources: [] }) }).deps);
  const res = await kit.factCheck(await ctxOf(kit, q, setId));
  assert.ok(res.hard.some((h) => /two answers/.test(h)));
});

test('write rewrites through the trivia writer; swap_item takes a new pool question and marks it used', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createAiTriviaKit(s.deps);
  ok(await kit.tools.write!.run(await ctxOf(kit, q, setId), { target: { element: 'question' }, brief: 'name the year' }));
  assert.equal((await copyOf(q, setId, 1)).question, 'Which lab released GPT-1 in 2018?');
  const snap = await kit.snapshot(q, { setId });
  ok(await kit.tools.swap_item!.run(await ctxOf(kit, q, setId), { target: { element: 'question' } }));
  assert.equal((await copyOf(q, setId, 0)).question, 'What does the T in GPT stand for?');
  assert.ok(s.calls.includes('mark:ai_trivia:trivia:cell2:true'), s.calls.join(' | '));
  await kit.restore(q, { setId }, snap);
  assert.ok(s.calls.includes('mark:ai_trivia:trivia:cell2:false'), 'Undo opens the pool question again');
});

test('score adds music and a sound effect; time trims; render rebuilds both clips under new keys with the pass', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createAiTriviaKit(s.deps);
  const before = (await readRecipe(q, setId))!;
  ok(await kit.tools.score!.run(await ctxOf(kit, q, setId), { op: 'music', pick: 'jingle-bright', level_db: -14 }));
  const sfx = ok(await kit.tools.score!.run(await ctxOf(kit, q, setId), { op: 'sfx', pick: 'whoosh', target: { at_ms: 11_000 } }));
  assert.ok(sfx.setAside?.length);
  ok(await kit.tools.time!.run(await ctxOf(kit, q, setId), { op: 'remove', what: 'answer', at_ms: 14_000 }));
  const ctx = await ctxOf(kit, q, setId);
  const out = await kit.render(ctx, [{ element: 'sound', what: 'sound' }]);
  assert.ok(s.calls.includes('renderTrivia:2'));
  const after = (await readRecipe(q, setId))!;
  for (const [i, f] of after.frames.entries()) {
    assert.match(f.storage_path!, /\.revr1\.mp4$/);
    assert.notEqual(f.storage_path, before.frames[i]!.storage_path);
  }
  assert.equal(out.images.length, 2);
  const answerPass = s.ffmpegArgs.find((a) => a.includes('/tmp/clip') && a.join(' ').includes('/tmp/sfx0'));
  assert.ok(answerPass, 'the effect at 11 s lands in the answer clip');
  assert.ok(answerPass!.join(' ').includes('-t 4.000'), 'the answer clip is cut to 4 s');
});

test('clipArgs keeps the question clip whole when nothing is set but the overlay', () => {
  const args = clipArgs({ role: 'question', edit: {}, overlay: { from_ms: 2000, to_ms: 5000 } }, { clip: 'c', overlay: 'o', 'out.mp4': 'out' });
  assert.ok(args.join(' ').includes("between(t,2.000,5.000)"));
  assert.ok(args.includes('-t') && args[args.indexOf('-t') + 1] === '10.000');
});

test('find and voice are not for this type, in its own words', async () => {
  const kit = createAiTriviaKit(stubs().deps);
  const ctx = {} as never; // a tool the type lacks reads nothing
  const find = await kit.tools.find!.run(ctx, { target: {}, query: 'x' });
  assert.ok(find.ok === false && find.error === 'not_for_this_type' && find.note === 'AI Trivia shows no photos or clips.');
  const voice = await kit.tools.voice!.run(ctx, { target: {} });
  assert.ok(voice.ok === false && voice.error === 'not_for_this_type' && voice.note === 'AI Trivia has no voiceover.');
  assert.ok(kit.tools.find!.notForThisType && kit.tools.voice!.notForThisType, 'not counted as coverage');
});

test('S5: swap_item is priced for its worst case (three trivia checks and the critter direction), never below it', async () => {
  const { q, setId } = await seed();
  const pool: TriviaPoolPayload[] = [2, 3, 4].map((n) => ({ ...POOL[0]!, q: { ...POOL[0]!.q, cellId: `cell${n}`, question: `Question ${n}: what does the T in GPT stand for?` } }));
  let checks = 0;
  const s = stubs({
    triviaPool: async () => pool,
    // The first two fail their check; each check charges what the live one can (TRIVIA_CHECK_USD).
    triviaCheck: async (_q, _i, m) => (m.spend(TRIVIA_CHECK_USD), ++checks < 3 ? { verdict: 'fail', problems: ['two answers are true'], sources: [] } : { verdict: 'pass', problems: [], sources: [] }),
    triviaDirect: async (_i, m) => (m.spend(TRIVIA_DIRECT_USD), { spot: 'sign-left', question: [], answer: [] }) as never,
  });
  const kit = createAiTriviaKit(s.deps);
  const ctx = await ctxOf(kit, q, setId);
  const est = kit.tools.swap_item!.estimateUsd({ target: { element: 'question' } }, ctx.post);
  assert.equal(est, TRIVIA_SWAP_USD);
  assert.ok(est >= 3 * TRIVIA_CHECK_USD + TRIVIA_DIRECT_USD - 1e-9, `priced ${est}`);
  ok(await kit.tools.swap_item!.run(ctx, { target: { element: 'question' } }));
  assert.equal(checks, 3);
  assert.ok(ctx.meter.spent <= est + 1e-9, `spent ${ctx.meter.spent} against an estimate of ${est}`);
});
