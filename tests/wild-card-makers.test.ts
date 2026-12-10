/**
 * Offline tests for the post generator's makers (makers-contract.md §5): the writing node's
 * validation and retry, the caption, the reviewer's one-result-per-check rule, the pipeline end to end
 * on the stub with one fix pass, and the post lab page. Nothing here reaches Claude, a network or a
 * database: the model is the stub or a script. The pipeline tests render real frames with Playwright.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import { assembleCharter } from '@/lib/wild-card/generator/assemble';
import { captionFromMessage, writeCaption } from '@/lib/wild-card/generator/caption';
import { stubPictureDeps } from '@/lib/wild-card/generator/images';
import { makePost, orderLine, originalSlides, postFlags } from '@/lib/wild-card/generator/make-post';
import { buildCaptionSystem, claimChecks, factorChecks, INSPIRED_CHECKS, reviewChecks, STANDING_CHECKS, writeSlots } from '@/lib/wild-card/generator/maker-prompts';
import { checksFromUser, slotsFromUser, stubMakersCreate, userText } from '@/lib/wild-card/generator/maker-stub';
import { charterHtml, renderPostLab } from '@/lib/wild-card/generator/post-lab';
import { MAX_FIX_PASSES, type MadeAsset, type Post, type Review, type Words } from '@/lib/wild-card/generator/post-types';
import { closeBrowser, openBrowser } from '@/lib/wild-card/generator/render';
import { completeChecks, expectedChecks, NOT_JUDGED, reviewPost } from '@/lib/wild-card/generator/reviewer';
import { stubCharterInput } from '@/lib/wild-card/generator/stub';
import type { Charter } from '@/lib/wild-card/generator/types';
import { validateCharter } from '@/lib/wild-card/generator/validate';
import { validateWords, writeWords } from '@/lib/wild-card/generator/writer';
import { StepError } from '@/lib/wild-card/ideator/loop';
import type { Brief, PoolCard, WorkingFactor } from '@/lib/wild-card/ideator/types';
import { createSpendTally, SpendCapError, type MessagesCreate } from '@/lib/wild-card/trend/llm';

// ---------- fixtures ----------

/** A real 1×1 PNG. */
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'));

function brief(format: Brief['format'] = 'carousel'): Brief {
  return {
    id: 'lab-2026-12-05-ig:A-idea-1',
    night: '2026-12-05',
    seed: null,
    ideaId: 'idea-1',
    cardPostId: 'ig:A',
    title: 'Where to switch the AI off',
    idea: 'Point: you can switch some AI off.\nWe say, in order:\n- Canva has a switch\n- Google does not\nStance: neutral.',
    format,
    tools: ['Feed slides and carousels'],
    borrowedTrick: 'A question answered by one toggle',
    hook: 'WHERE CAN YOU SWITCH THE AI OFF?',
    cta: 'Comment the tool you want a switch for.',
    facts: [
      { claim: 'Canva added an off switch for its generative AI.', sourceUrl: 'https://example.com/canva' },
      { claim: 'Google says AI Overviews cannot be turned off.', sourceUrl: 'https://example.com/google' },
    ],
    droppedFacts: [],
    forTheMaker: 'Draw the toggle; no screenshots.',
    ourClaim: '',
    proof: 0,
    cover: '',
    factors: structuredClone(FACTORS),
    stands: true,
  };
}

/** Keep, translate and leave. No recognized image: makePost on the stub would bank one under the repo's .wild-card/recognized/. */
const FACTORS: WorkingFactor[] = [
  { what: 'One toggle answers the question', effect: 'The payoff is instant and visual', slide: 2, treatment: 'keep', whyLeave: '', recognized: '' },
  { what: 'A question the viewer already asks', effect: 'They stop because it is their question', slide: 1, treatment: 'translate', whyLeave: '', recognized: '' },
  { what: "The creator's face on every slide", effect: 'Followers trust a face they know', slide: 0, treatment: 'leave', whyLeave: "It is the creator's own face", recognized: '' },
];

function charter(format: Brief['format'] = 'carousel'): Charter {
  const b = brief(format);
  const v = validateCharter(stubCharterInput({ format, facts: b.facts.length, factors: b.factors.map((f) => ({ treatment: f.treatment, recognized: f.recognized })) }), b);
  if (!v.ok) throw new Error(`fixture charter invalid: ${v.errors.join('; ')}`);
  return assembleCharter(v.value, b, { createdAt: '2026-12-05T00:00:00Z', model: 'claude-opus-5-5' }).charter;
}

function card(): PoolCard {
  return {
    postId: 'ig:A',
    input: {
      post: { id: 'ig:A', shortcode: 'A', permalink: 'https://www.instagram.com/p/A/', username: 'page_a', format: 'carousel', takenAt: '2026-12-01T00:00:00Z', caption: 'What if AI came with an off switch?', likes: 1000, comments: 50, views: null, media: [] },
      facts: { postId: 'ig:A', username: 'page_a', followers: 50_000, accountKind: 'creator', usualEngagement: null, timesUsual: 3, isCollab: false, audio: null, ageDays: 3, format: 'carousel', slideCount: 2, durationS: null, score: 3 },
      images: { postId: 'ig:A', files: ['a1.png', 'a2.png'] },
      comments: [],
    },
    runDir: 'runs/A',
  } as unknown as PoolCard;
}

const IMAGES: Anthropic.ImageBlockParam[] = [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from(PNG).toString('base64') } }];

function msg(content: unknown[], over: Partial<Anthropic.Message> = {}): Anthropic.Message {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content,
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null, server_tool_use: null, service_tier: null },
    ...over,
  } as Anthropic.Message;
}
const json = (v: unknown) => msg([{ type: 'text', text: JSON.stringify(v) }]);

function recording(inner: MessagesCreate): { create: MessagesCreate; requests: Anthropic.MessageCreateParamsNonStreaming[] } {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return { requests, create: async (p) => (requests.push(structuredClone(p)), inner(p)) };
}

const goodWords = (c: Charter): Words => ({ slots: writeSlots(c).map((s) => ({ ...s, text: `Words for ${s.element}` })) });
const kind = (p: Anthropic.MessageCreateParamsNonStreaming): string => {
  if ((p.tools ?? []).some((t) => t.name === 'submit_frames')) return 'composer';
  const keys = Object.keys((p as unknown as { output_config?: { format?: { schema?: { properties?: object } } } }).output_config?.format?.schema?.properties ?? {});
  if (keys.includes('slots')) return 'writer';
  if (keys.includes('checks')) return 'reviewer';
  return 'caption';
};

async function tmpDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'wild-card-makers-'));
}

// ---------- writing node ----------

test('validateWords: every slot once, no others, text non-empty; returned in slot order, trimmed', () => {
  const c = charter();
  const slots = writeSlots(c);
  assert.ok(slots.length >= 2, 'the fixture has at least two write slots');
  const ok = validateWords(c, { slots: [...goodWords(c).slots].reverse().map((s) => ({ ...s, text: `  ${s.text} ` })) });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.value.slots.map((s) => [s.frame, s.element, s.text]), slots.map((s) => [s.frame, s.element, `Words for ${s.element}`]));

  const missing = validateWords(c, { slots: goodWords(c).slots.slice(1) });
  assert.ok(!missing.ok && missing.errors.some((e) => /is missing/.test(e)));
  const extra = validateWords(c, { slots: [...goodWords(c).slots, { frame: 1, element: 'hook-line', text: 'No' }] });
  assert.ok(!extra.ok && extra.errors.some((e) => /hook-line is not one of your slots/.test(e)));
  const dup = validateWords(c, { slots: [...goodWords(c).slots, goodWords(c).slots[0]] });
  assert.ok(!dup.ok && dup.errors.some((e) => /more than once/.test(e)));
  const empty = validateWords(c, { slots: goodWords(c).slots.map((s, i) => (i ? s : { ...s, text: '  ' })) });
  assert.ok(!empty.ok && empty.errors.some((e) => /has no text/.test(e)));
  assert.ok(!validateWords(c, {}).ok);
});

test('writeWords: a post whose only words are the hook (G44) makes no call', async () => {
  const c = charter('photo');
  const r = await writeWords({ create: async () => assert.fail('no writer call expected'), charter: c, images: IMAGES, tally: createSpendTally(), capUsd: 5 });
  assert.deepEqual(r.words.slots, []);
  assert.equal(r.stats.costUsd, 0);
});

test('writeWords: cached system, structured output, images after the charter; one retry with the problems', async () => {
  const c = charter();
  let n = 0;
  const { create, requests } = recording(async () => (++n === 1 ? json({ slots: goodWords(c).slots.slice(1) }) : json(goodWords(c))));
  const tally = createSpendTally();
  const r = await writeWords({ create, charter: c, images: IMAGES, tally, capUsd: 5 });
  assert.equal(requests.length, 2);
  assert.equal(r.stats.turns, 2);
  assert.equal(r.stats.model, 'claude-opus-5-5');
  assert.equal(tally.calls, 2);
  const first = requests[0]!;
  assert.equal(first.model, 'claude-opus-5-5');
  const sys = first.system as Anthropic.TextBlockParam[];
  assert.ok(sys[0]!.cache_control, 'the system prompt carries the breakpoint');
  assert.match(sys[0]!.text, /except the hook/);
  const oc = (first as unknown as { output_config: { format: { type: string } } }).output_config;
  assert.equal(oc.format.type, 'json_schema');
  const content = first.messages[0]!.content as Anthropic.ContentBlockParam[];
  assert.equal(content[0]!.type, 'text');
  assert.match((content[0] as Anthropic.TextBlockParam).text, /# Your slots/);
  assert.equal(content[1]!.type, 'image');
  // The retry continues the conversation with the problems.
  const retry = requests[1]!.messages;
  assert.equal(retry.length, 3);
  assert.equal(retry[1]!.role, 'assistant');
  assert.match(JSON.stringify(retry[2]!.content), /is missing/);
  assert.deepEqual(r.words, goodWords(c));
});

test('writeWords: a second bad answer fails with its spend; fix mode sends the orders and the words now; the cap refuses first', async () => {
  const c = charter();
  const bad = recording(async () => json({ slots: [] }));
  await assert.rejects(writeWords({ create: bad.create, charter: c, images: [] }), (e: unknown) => e instanceof StepError && e.stats.turns === 2 && /no valid answer/.test(e.message));

  const fix = recording(async () => json(goodWords(c)));
  await writeWords({ create: fix.create, charter: c, images: [], fix: { words: goodWords(c), orders: ['frame 2 · step-line: say it plainer'] } });
  const text = userText(fix.requests[0]!);
  assert.match(text, /# Fix/);
  assert.match(text, /frame 2 · step-line: say it plainer/);
  assert.match(text, /# The words now/);

  const tally = createSpendTally();
  tally.costUsd = 2;
  await assert.rejects(writeWords({ create: fix.create, charter: c, images: [], tally, capUsd: 1 }), SpendCapError);
});

// ---------- caption ----------

test('writeCaption: the voice in the cached system, the frames as images, plain text back', async () => {
  const c = charter();
  const dir = await tmpDir();
  try {
    const f1 = path.join(dir, 'frame-1.png');
    const f2 = path.join(dir, 'frame-2.png');
    await writeFile(f1, PNG);
    await writeFile(f2, PNG);
    const { create, requests } = recording(async () => msg([{ type: 'text', text: '"A caption."' }]));
    const r = await writeCaption({ create, charter: c, words: goodWords(c), frames: [{ n: 2, png: f2 }, { n: 1, png: f1 }] });
    assert.equal(r.caption, 'A caption.');
    const req = requests[0]!;
    const sys = req.system as Anthropic.TextBlockParam[];
    assert.ok(sys[0]!.cache_control);
    assert.match(sys[0]!.text, /Helios voice/);
    const content = req.messages[0]!.content as Anthropic.ContentBlockParam[];
    assert.equal(content.filter((b) => b.type === 'image').length, 2);
    assert.match((content[0] as Anthropic.TextBlockParam).text, /Words: "Words for/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  assert.throws(() => captionFromMessage(msg([])), /No caption/);
  assert.throws(() => captionFromMessage(msg([{ type: 'text', text: 'x' }], { stop_reason: 'refusal' })), /refused/);
});

// ---------- reviewer ----------

test('completeChecks: one result per factor, charter and standing check, in order; a missing one fails "not judged"', () => {
  const c = charter();
  const expected = expectedChecks(c);
  assert.equal(expected.length, c.glance.carry.length + c.checks.weakSpots.length + c.checks.facts.length + c.checks.landing.length + c.limits.lines.length + STANDING_CHECKS.length + (c.cardPostId ? INSPIRED_CHECKS.length : 0));
  const noCard = { ...c, cardPostId: null };
  assert.equal(reviewChecks(noCard).length, reviewChecks(c).length - (c.cardPostId ? INSPIRED_CHECKS.length : 0), 'a post with no inspiring post skips the checks that compare with it');
  const weak = expected.find((x) => x.group === 'weak_spots')!;
  const got = [
    // reworded case and punctuation still match; a wrong group still matches by text
    { group: 'landing' as const, check: expected[0]!.check.toUpperCase().replace(/\.$/, ''), pass: true, note: '' },
    { group: 'weak_spots' as const, check: weak.check, pass: false, note: '' },
    { group: 'weak_spots' as const, check: weak.check, pass: true, note: 'duplicate, dropped' },
    { group: 'facts' as const, check: 'Something the charter never asked', pass: true, note: '' },
  ];
  const out = completeChecks(c, got);
  assert.equal(out.length, expected.length);
  assert.deepEqual(out.map((x) => x.check), expected.map((x) => x.check));
  assert.equal(out[0]!.pass, true);
  assert.equal(out[0]!.group, 'factor');
  const failed = out.find((x) => x.check === weak.check)!;
  assert.equal(failed.pass, false);
  assert.match(failed.note, /no note/);
  const rest = out.filter((x) => x !== out[0] && x !== failed);
  assert.ok(rest.every((x) => !x.pass && x.note === NOT_JUDGED));
});

test('reviewPost: frames then the inspiring post; a reply missing checks is completed; a malformed one is retried', async () => {
  const c = charter();
  const dir = await tmpDir();
  try {
    const f1 = path.join(dir, 'frame-1.png');
    await writeFile(f1, PNG);
    let n = 0;
    const { create, requests } = recording(async () =>
      ++n === 1
        ? json({ checks: [{ group: 'nope', check: 'x', pass: true, note: '' }], fixes: [] })
        : json({ checks: [{ group: 'standing', check: STANDING_CHECKS[0], pass: true, note: '' }], fixes: [{ to: 'composer', frame: 1, element: null, fix: 'More room.' }] }),
    );
    const r = await reviewPost({ create, charter: c, words: goodWords(c), caption: 'A caption.', frames: [{ n: 1, png: f1 }], images: IMAGES });
    assert.equal(requests.length, 2);
    assert.equal(r.checks.length, expectedChecks(c).length);
    assert.equal(r.checks.filter((x) => x.pass).length, 1);
    assert.equal(r.checks.filter((x) => x.note === NOT_JUDGED).length, r.checks.length - 1);
    assert.deepEqual(r.fixes, [{ to: 'composer', frame: 1, element: null, fix: 'More room.' }]);
    const first = requests[0]!;
    assert.equal(first.model, 'claude-sonnet-5-5');
    assert.ok((first.system as Anthropic.TextBlockParam[])[0]!.cache_control);
    const content = first.messages[0]!.content as Anthropic.ContentBlockParam[];
    assert.match((content[0] as Anthropic.TextBlockParam).text, /# The checks to judge\n[\s\S]*\[standing\] Passes when/);
    assert.equal(content.filter((b) => b.type === 'image').length, 2, 'one frame + one inspiring image');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the reviewer gets the factor checks first, one per carried factor', async () => {
  const c = charter();
  const expected = expectedChecks(c);
  const k = c.glance.carry.length;
  assert.equal(k, 2, 'keep and translate are carried; leave is not');
  assert.deepEqual(expected.slice(0, k), factorChecks(c).map((check) => ({ group: 'factor', check })));
  assert.ok(expected.slice(k).every((x) => x.group !== 'factor'));
  assert.match(expected[0]!.check, /^Passes when ours carries factor 1 as well as the inspiring post does: One toggle answers the question/);
  const { create, requests } = recording(stubMakersCreate({ reviewerFails: 'never' }));
  await reviewPost({ create, charter: c, words: goodWords(c), caption: 'x', frames: [], images: [] });
  const text = userText(requests[0]!);
  assert.match(text, /# The checks to judge\nAnswer every one, by its number\.\n1\. \[factor\] Passes when ours carries factor 1[\s\S]*\n2\. \[factor\] Passes when ours carries factor 2/);
});

test('a charter that claims something gets a caption check for its study, and the caption leads with it (G48)', () => {
  const c = charter();
  assert.deepEqual(claimChecks(c), []);
  const claimed = structuredClone(c);
  claimed.glance.ourClaim = 'Switches help.';
  claimed.glance.proof = 1;
  const checks = claimChecks(claimed);
  assert.deepEqual(checks, [`Passes when the caption's first line opens by naming this study and what it found: ${claimed.glance.facts[0]!.claim}`]);
  assert.ok(expectedChecks(claimed).some((x) => x.group === 'facts' && x.check === checks[0]));
  assert.match(buildCaptionSystem('Voice.'), /When the charter names a study behind our claim, the line's first words name that study and what it found\./);
});

// ---------- stub read-backs, flags ----------

test('stub: slots and checks are read back from the makers\' user messages', async () => {
  const c = charter();
  const create = stubMakersCreate({ reviewerFails: 'never' });
  const w = recording(create);
  const words = await writeWords({ create: w.create, charter: c, images: [] });
  assert.deepEqual(slotsFromUser(userText(w.requests[0]!)), writeSlots(c));
  assert.equal(words.words.slots.length, writeSlots(c).length);
  const r = recording(create);
  const review = await reviewPost({ create: r.create, charter: c, words: words.words, caption: 'x', frames: [], images: [] });
  assert.deepEqual(checksFromUser(userText(r.requests[0]!)), expectedChecks(c).map((e, i) => ({ n: i + 1, ...e })));
  assert.ok(review.checks.every((x) => x.pass));
});

test('orderLine and postFlags: fails, then render issues, then asset fallbacks', () => {
  assert.equal(orderLine({ to: 'writer', frame: 2, element: 'step-line', fix: 'Plainer.' }), 'frame 2 · step-line: Plainer.');
  assert.equal(orderLine({ to: 'composer', frame: null, element: null, fix: 'More room.' }), 'More room.');
  const review: Review = { checks: [{ group: 'factor', check: 'Passes when X.', pass: false, note: 'Frame 1: no.' }, { group: 'standing', check: 'Passes when Y.', pass: true, note: '' }], fixes: [], stats: { model: 'm', turns: 1, searches: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 } };
  const assets: MadeAsset[] = [
    { element: 'brand-logo', tool: 'Logo bank', status: 'fallback', file: null, width: null, height: null, note: 'no reviewed file', frame: null, source: null, costUsd: 0 },
    { element: 'critter', tool: 'Explainers world kit', status: 'fallback', file: null, width: null, height: null, note: 'unknown pose', frame: 3, source: null, costUsd: 0 },
    { element: 'blend-scene', tool: 'AI image generation', status: 'ready', file: '/x.png', width: 10, height: 10, note: '', frame: null, source: 'stub-edit', costUsd: 0.04 },
  ];
  const flags = postFlags(review, [{ frame: 2, element: 'hook-line', kind: 'small-text', message: 'text at 20px' }], assets);
  assert.equal(flags.length, 4);
  assert.match(flags[0]!, /Working factor check failed: Passes when X\. Note: Frame 1: no\./);
  assert.match(flags[1]!, /frame 2 · hook-line \(small-text\)/);
  assert.equal(flags[2], 'Asset fallback · brand-logo · Logo bank: no reviewed file');
  assert.equal(flags[3], 'Asset fallback · critter (frame 3) · Explainers world kit: unknown pose');
  assert.deepEqual(originalSlides(card(), '/repo'), ['/repo/runs/A/a1.png', '/repo/runs/A/a2.png']);
  assert.deepEqual(originalSlides(null, '/repo'), []);
});

// ---------- the pipeline on the stub (real renders) ----------

test('makePost: end to end on the stub; the first review fails one check, the fix pass runs once, post.json written', async () => {
  const c = charter();
  const dir = await tmpDir();
  const browser = await openBrowser();
  try {
    const kinds: string[] = [];
    const inner = stubMakersCreate();
    const create: MessagesCreate = async (p) => (kinds.push(kind(p)), inner(p));
    const tally = createSpendTally();
    const post = await makePost({ create, charter: c, card: card(), outDir: dir, readImage: async () => PNG, tally, browser, pictures: stubPictureDeps({ usdPerCall: 0.01 }) });
    assert.equal(post.id, `${c.id}-post`);
    assert.deepEqual(post.recognized, { added: [], wanted: [] });
    assert.ok(post.assets.every((a) => typeof a.costUsd === 'number' && 'source' in a && 'frame' in a));
    const pictureUsd = post.assets.reduce((sum, a) => sum + a.costUsd, 0);
    assert.ok(post.assets.some((a) => a.element === 'blend-scene'), 'the blended picture was made');
    assert.equal(post.flags.filter((f) => f.startsWith('Asset fallback')).length, post.assets.filter((a) => a.status === 'fallback').length);
    assert.equal(post.composed.rendered.length, c.frames.frames.length);
    for (const f of post.composed.rendered) assert.ok(existsSync(f.png), `frame ${f.n} rendered`);
    assert.ok(post.firstReview, 'the first review is kept');
    assert.equal(post.firstReview!.checks.filter((x) => !x.pass).length, 1);
    assert.ok(post.review.checks.every((x) => x.pass), 'the second review passes');
    assert.equal(kinds.filter((k) => k === 'writer').length, 2, 'writer, then the writer in fix mode');
    assert.equal(kinds.filter((k) => k === 'reviewer').length, 2);
    assert.equal(kinds.filter((k) => k === 'caption').length, 2, 'the words changed, so the caption ran again');
    assert.ok(post.words.slots.some((s) => s.text.startsWith('Fixed words')));
    assert.equal(post.flags.filter((f) => /check failed/.test(f)).length, 0);
    assert.ok(post.caption.length > 0);
    assert.ok(Math.abs(post.costUsd - post.stats.reduce((s, x) => s + x.costUsd, 0) - pictureUsd) < 1e-9, 'pictures count toward the post');
    assert.ok(tally.costUsd > 0);
    const saved = JSON.parse(await readFile(path.join(dir, 'post.json'), 'utf8')) as Post;
    assert.equal(saved.id, post.id);
  } finally {
    await closeBrowser(browser);
    await rm(dir, { recursive: true, force: true });
  }
});

test(`makePost: the fix pass runs at most ${MAX_FIX_PASSES} time; what still fails ships as flags; a clean review runs none`, async () => {
  const c = charter('carousel');
  const dir = await tmpDir();
  const browser = await openBrowser();
  try {
    const always = stubMakersCreate({ reviewerFails: 'always' });
    const kinds: string[] = [];
    const post = await makePost({ create: async (p) => (kinds.push(kind(p)), always(p)), charter: c, card: null, outDir: path.join(dir, 'a'), browser, pictures: stubPictureDeps() });
    assert.equal(kinds.filter((k) => k === 'reviewer').length, 1 + MAX_FIX_PASSES);
    assert.equal(kinds.filter((k) => k === 'writer').length, 1 + MAX_FIX_PASSES);
    assert.equal(post.flags.filter((f) => /check failed/.test(f)).length, 1);

    const never = stubMakersCreate({ reviewerFails: 'never' });
    const kinds2: string[] = [];
    const clean = await makePost({ create: async (p) => (kinds2.push(kind(p)), never(p)), charter: c, card: null, outDir: path.join(dir, 'b'), browser, pictures: stubPictureDeps() });
    assert.equal(clean.firstReview, null);
    assert.equal(kinds2.filter((k) => k === 'reviewer').length, 1);
    assert.equal(kinds2.filter((k) => k === 'writer').length, 1);
  } finally {
    await closeBrowser(browser);
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- the review page ----------

function fakePost(c: Charter, dir: string): Post {
  const stats = { model: 'claude-sonnet-5-5', turns: 1, searches: 0, inputTokens: 1000, outputTokens: 100, costUsd: 0.01 };
  const review: Review = { checks: completeChecks(c, []), fixes: [], stats };
  return {
    id: `${c.id}-post`,
    charterId: c.id,
    briefId: c.briefId,
    cardPostId: c.cardPostId,
    createdAt: '2026-12-05T00:00:00Z',
    charter: c,
    words: goodWords(c),
    assets: [
      { element: 'brand-logo', tool: 'Logo bank', status: 'fallback', file: null, width: null, height: null, note: 'not wired yet', frame: null, source: null, costUsd: 0 },
      { element: 'recognized-image', tool: 'Recognized images', status: 'ready', file: path.join(dir, 'posts', 'b1', 'assets', 'recognized-image.png'), width: 800, height: 800, note: 'found', frame: null, source: 'https://example.com/boyfriend.png', costUsd: 0.02 },
    ],
    recognized: {
      added: [{ name: 'Distracted boyfriend', slug: 'distracted-boyfriend', file: '/repo/.wild-card/recognized/files/distracted-boyfriend.png', sourceUrl: 'https://example.com/boyfriend.png', fromPost: `${c.id}-post`, addedAt: '2026-12-05T00:00:00Z', width: 800, height: 800 }],
      wanted: ['Drake meme'],
    },
    composed: { frames: [], rendered: c.frames.frames.map((f) => ({ n: f.n, png: path.join(dir, 'posts', 'b1', `frame-${f.n}.png`) })), issues: [], attempts: 1, calls: [], stats },
    caption: 'Line one of <the> caption.\n\nLine two.',
    review,
    firstReview: review,
    flags: postFlags(review, []),
    costUsd: 0.05,
    stats: [stats],
  };
}

test('post lab: phone-width carousel with dots, caption fold, inspiring post with its factors, recognized images, asset sources and costs, muted flags, verdicts, charter collapsed, relative paths', () => {
  const c = charter();
  const dir = '/tmp/lab';
  const html = renderPostLab({
    labId: 'stub-posts-x',
    title: 'Post lab',
    pageDir: dir,
    items: [
      { key: c.briefId, charter: c, card: card(), post: fakePost(c, dir) },
      { key: 'b2', charter: { ...c, briefId: 'b2' }, card: null, post: null, error: 'Composer: boom' },
    ],
  });
  assert.equal((html.match(/<article class="item"/g) ?? []).length, 2);
  assert.match(html, /src="posts\/b1\/frame-1\.png"/);
  assert.ok(!html.includes('src="/tmp'), 'image paths are relative to the page');
  assert.match(html, /class="dots"/);
  assert.match(html, /class="more"/);
  assert.match(html, /Line one of &lt;the&gt; caption\./);
  assert.match(html, /class="flags-box"/);
  assert.match(html, /data-v="right"[\s\S]*data-v="partly"[\s\S]*data-v="wrong"/);
  assert.match(html, /<details class="block charter"><summary>The charter<\/summary>/);
  assert.match(html, /Copy all reviews/);
  assert.match(html, /localStorage/);
  assert.match(html, /Composer: boom/);
  assert.match(html, /@page_a/);
  assert.match(html, /First review, before the fix pass/);
  // the factors beside the original's slides
  assert.match(html, /<div class="why"><div class="col-label">Why it works<\/div>/);
  assert.match(html, /class="slide-link" data-slide="2"/);
  // recognized images: added with a strike box, wanted with the drop path; the thumbnail is the post's own copy
  assert.match(html, /Recognized images · 1 added · 1 wanted/);
  assert.match(html, /<input type="checkbox" data-strike="distracted-boyfriend">/);
  assert.match(html, /src="posts\/b1\/assets\/recognized-image\.png"/);
  assert.match(html, /\.wild-card\/recognized\/files\/drake-meme<\/code>|\.wild-card\/recognized\/files\/drake-meme\.png/);
  assert.match(html, /Strike from the recognized bank: /);
  // each asset's source and cost
  assert.match(html, /<th>Source<\/th><th>Cost<\/th>/);
  assert.match(html, /\$0\.020/);
  assert.match(html, /Pictures: \$0\.020/);
  assert.match(charterHtml('# Charter: T\n\n## 1. At a glance\n- a\n  Says: b\nplain'), /<h4>1\. At a glance<\/h4>\n<ul><li>a<div class="sub-line">Says: b<\/div><\/li><\/ul>\n<p>plain<\/p>/);
});
