/**
 * Offline tests for the Trend node's judge, rank, interpret, report and comparison page.
 * Nothing here reaches Jev, Claude or any paid service: every model call is a stub.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import { answerDistance, renderComparePage, writeComparePage } from '@/lib/wild-card/trend/compare';
import { buildInterpretSystem, interpretPost, isGenericOnly, loadInterpretSpec, parseCardRules, unmarked, validateInterpretCard } from '@/lib/wild-card/trend/interpret';
import { buildHaikuRequest, haikuOutputSchema, judgeWithHaiku, parseHaikuAnswers } from '@/lib/wild-card/trend/judge/haiku';
import { judgeWithJev, mapJevAnswers, renderJevQuestions, type JevRawResult, type TrendJevAsk } from '@/lib/wild-card/trend/judge/jev';
import type { JudgeInput } from '@/lib/wild-card/trend/judge/post';
import { buildJudgePrefix, JUDGE_STANDING_INSTRUCTION, loadContentStrategy, parseContentStrategy, whatWeWantCard } from '@/lib/wild-card/trend/judge/prefix';
import { judgeQuestions, NO_MEME_TEMPLATE, NONE_OF_THESE, QUESTION_SET_VERSION, SAME_TOPIC_P_KEY, type JudgeQuestion } from '@/lib/wild-card/trend/judge/questions';
import { claudeCostUsd, createSpendTally, SpendCapError } from '@/lib/wild-card/trend/llm';
import { bucketValues, evaluateGates, gateFromProbability, rankJudgements, usefulness } from '@/lib/wild-card/trend/rank';
import { renderRunReport, writeRunReport } from '@/lib/wild-card/trend/report';
import type { FactSheet, InterpretCard, Judgement, Post, PostImages, Ranked } from '@/lib/wild-card/trend/types';

// ---------- fixtures ----------

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const readImage = async () => PNG;
const STRATEGY = loadContentStrategy();
const SMALL_CARDS = { capabilityCard: '# What the hub can make\n\nTool A.', houseLooksCard: '# How our posts look\n\nLook A.' };
const PREFIX = buildJudgePrefix({ strategyMarkdown: STRATEGY, ...SMALL_CARDS });
const MEMES = ['Drake Hotline Bling', 'Two Buttons'];

function post(id: string, username = 'page_a', format: Post['format'] = 'photo'): Post {
  return {
    id,
    shortcode: id.replace('ig:', ''),
    permalink: `https://www.instagram.com/p/${id.replace('ig:', '')}/`,
    username,
    source: 'watchlist',
    lane: username,
    format,
    takenAt: '2026-12-01T00:00:00Z',
    caption: 'You have been using ChatGPT wrong',
    likes: 1000,
    comments: 50,
    views: null,
    followers: 50_000,
    durationS: format === 'reel' ? 8 : null,
    isPaid: false,
    isCollab: false,
    audio: format === 'reel' ? 'original' : null,
    accountKind: 'creator',
    media: [{ kind: 'image', url: null, file: `media/${id}-0.jpg` }],
    thumbnailUrl: null,
  };
}

function facts(id: string, over: Partial<FactSheet> = {}): FactSheet {
  return {
    postId: id,
    username: 'page_a',
    followers: 50_000,
    accountKind: 'creator',
    usualEngagement: 400,
    timesUsual: 2.5,
    isCollab: false,
    audio: null,
    ageDays: 3,
    format: 'photo',
    slideCount: 1,
    durationS: null,
    score: 80,
    ...over,
  };
}

const images = (id: string, n = 2): PostImages => ({ postId: id, files: Array.from({ length: n }, (_, i) => `media/${id}-${i}.jpg`) });

const judgeInput = (id: string, format: Post['format'] = 'photo'): JudgeInput => ({
  post: post(id, 'page_a', format),
  facts: facts(id, { format }),
  images: images(id),
  comments: [{ text: 'this is so me', likes: 12 }],
});

/** A full, clean answer set: passes every gate, middling buckets. */
function answers(over: Record<string, number | string> = {}): Record<string, number | string> {
  return {
    carried_content: 8,
    carried_format: 6,
    carried_taste: 5,
    carried_circumstance: 3,
    content_fits: 0.9,
    pop_moment: 0.8,
    format_travels: 0.4,
    taste_ours: 0.6,
    personal: 0.1,
    make_content: 0.5,
    make_format: 0.75,
    make_taste: 0.5,
    overall_useful: 7,
    rights_repost: 0.1,
    off_1: 0.05,
    off_2: 0.05,
    off_3: 0.05,
    off_4: 0.05,
    off_5: 0.9,
    off_6: 0.05,
    off_7: 0.05,
    truth_claims: 0.9,
    ...over,
  };
}

function judgement(postId: string, over: Record<string, number | string> = {}, judge: Judgement['judge'] = 'jev'): Judgement {
  return { postId, judge, model: 'stub', answers: answers(over), inputTokens: 0, outputTokens: 0, costUsd: 0 };
}

// ---------- prefix ----------

test('prefix: deterministic, carries the standing instruction, the cards and all 7 rules, no examples or citations', () => {
  assert.equal(buildJudgePrefix({ strategyMarkdown: STRATEGY, ...SMALL_CARDS }), PREFIX);
  assert.ok(PREFIX.includes(JUDGE_STANDING_INSTRUCTION));
  assert.ok(PREFIX.includes('Tool A.') && PREFIX.includes('Look A.'));
  const w = parseContentStrategy(STRATEGY);
  assert.equal(w.offLimits.length, 7);
  for (const rule of w.offLimits) assert.ok(PREFIX.includes(rule));
  assert.ok(!PREFIX.includes('e.g.'));
  assert.ok(!PREFIX.includes('*('));
  assert.ok(!PREFIX.includes('ChatGPT Wrapped'));
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(whatWeWantCard(STRATEGY)), 'no dates in the card');
});

test('prefix: a strategy doc missing its rules fails loudly', () => {
  assert.throws(() => parseContentStrategy(STRATEGY.replace(/## Off limits[\s\S]*/, '')), /Off limits/);
});

// ---------- questions ----------

test('questions: same keys for both judges; same_topic skipped with no titles; speaking on reels only', () => {
  const photo = judgeQuestions({ format: 'photo', weekCardTitles: [], memeTemplateNames: MEMES });
  const keys = photo.map((q) => q.key);
  assert.ok(!keys.includes('same_topic'));
  assert.ok(!keys.includes('speaking'));
  assert.deepEqual(Object.keys(renderJevQuestions(photo)), keys);
  assert.deepEqual(Object.keys((haikuOutputSchema(photo) as { properties: object }).properties), keys);
  assert.deepEqual((haikuOutputSchema(photo) as { required: string[] }).required, keys);

  const reel = judgeQuestions({ format: 'reel', weekCardTitles: ['Card one', 'Card one', ' '], memeTemplateNames: MEMES });
  const same = reel.find((q) => q.key === 'same_topic')!;
  assert.deepEqual(same.options, ['Card one', NONE_OF_THESE]);
  assert.ok(reel.some((q) => q.key === 'speaking'));
  assert.deepEqual(reel.find((q) => q.key === 'meme_template')!.options, [...MEMES, NO_MEME_TEMPLATE]);
  for (let i = 1; i <= 7; i++) assert.ok(reel.some((q) => q.key === `off_${i}`));
  assert.ok(QUESTION_SET_VERSION.length > 0);
  for (const q of reel) assert.ok(!/\b(e\.g\.|for example|such as)\b/i.test(q.text), `${q.key} has an example`);
});

test('questions: default meme options come from the lib/memes catalog', () => {
  const opts = judgeQuestions({ format: 'photo', weekCardTitles: [] }).find((q) => q.key === 'meme_template')!.options!;
  assert.ok(opts.length > 10);
  assert.equal(opts.at(-1), NO_MEME_TEMPLATE);
});

// ---------- Jev ----------

function cannedJev(questions: JudgeQuestion[]): JevRawResult {
  const out: JevRawResult['answers'] = {};
  for (const q of questions) {
    if (q.kind === 'score') out[q.key] = { type: 'score', score: 6.3 };
    else if (q.kind === 'yesno') out[q.key] = { type: 'noul', noul: 0.12 };
    else out[q.key] = { type: 'choice', choice: q.options!.at(-1)!, probabilities: { [q.options!.at(-1)!]: 0.7, [q.options![0]!]: 0.3 } };
  }
  return { answers: out, usage: { input_tokens: 20_000, output_tokens: 0 }, model: 'jev-1.2' };
}

test('jev: maps scores (index 0 = 1), probabilities and choices; same_topic gets its probability', () => {
  const qs = judgeQuestions({ format: 'reel', weekCardTitles: ['Card one'], memeTemplateNames: MEMES });
  const a = mapJevAnswers(qs, cannedJev(qs));
  assert.equal(a.carried_content, 7.3);
  assert.equal(a.content_fits, 0.12);
  assert.equal(a.same_topic, NONE_OF_THESE);
  assert.equal(a[SAME_TOPIC_P_KEY], 0.3);
  assert.equal(a.meme_template, NO_MEME_TEMPLATE);
  const bad = cannedJev(qs);
  bad.answers.overall_useful = { type: 'noul', noul: 0.5 };
  assert.throws(() => mapJevAnswers(qs, bad), /overall_useful/);
});

test('jev: one call per post with prefix, text and images; cost tallied; cap refuses the next call', async () => {
  const qs = judgeQuestions({ format: 'photo', weekCardTitles: [], memeTemplateNames: MEMES });
  const seen: unknown[] = [];
  const ask: TrendJevAsk = async (request, meta) => {
    seen.push({ request, meta });
    return cannedJev(qs);
  };
  const tally = createSpendTally();
  const j = await judgeWithJev(judgeInput('ig:A'), { ask, prefix: PREFIX, questions: qs, readImage, tally, capUsd: 0.0005 });
  assert.equal(j.judge, 'jev');
  assert.equal(j.model, 'jev-1.2');
  assert.equal(j.costUsd, (20_000 * 0.042) / 1e6);
  assert.equal(tally.calls, 1);
  const { request, meta } = seen[0] as { request: { state: { instructions: string; post: string; images: unknown[] }; questions: object }; meta: { version: string } };
  assert.equal(request.state.instructions, PREFIX);
  assert.match(request.state.post, /Fact sheet/);
  assert.equal(request.state.images.length, 2);
  assert.deepEqual(Object.keys(request.questions), qs.map((q) => q.key));
  assert.equal(meta.version, QUESTION_SET_VERSION);
  // 0.00084 spent ≥ the 0.0005 cap: the next call is refused before it is made.
  await assert.rejects(judgeWithJev(judgeInput('ig:B'), { ask, prefix: PREFIX, questions: qs, readImage, tally, capUsd: 0.0005 }), SpendCapError);
  assert.equal(seen.length, 1);
});

// ---------- Haiku ----------

function message(text: string, usage: Partial<Anthropic.Usage>): Anthropic.Message {
  return {
    id: 'msg_stub',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [{ type: 'text', text, citations: null }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null, server_tool_use: null, service_tier: null, ...usage },
  } as Anthropic.Message;
}

function haikuJson(qs: JudgeQuestion[], over: Record<string, unknown> = {}): string {
  const out: Record<string, unknown> = {};
  for (const q of qs) out[q.key] = q.kind === 'score' ? 7 : q.kind === 'yesno' ? 0.2 : q.options!.at(-1);
  return JSON.stringify({ ...out, ...over });
}

test('haiku: cached system prefix, effort low, schema output, images first', async () => {
  const qs = judgeQuestions({ format: 'photo', weekCardTitles: [], memeTemplateNames: MEMES });
  const req = (await buildHaikuRequest(judgeInput('ig:A'), { prefix: PREFIX, questions: qs, readImage })) as unknown as {
    model: string;
    system: { text: string; cache_control?: { type: string; ttl?: string } }[];
    messages: { content: { type: string }[] }[];
    output_config: { effort: string; format: { type: string; schema: { required: string[] } } };
  };
  assert.equal(req.model, 'claude-haiku-5-5');
  assert.equal(req.system.length, 1);
  assert.equal(req.system[0]!.text, PREFIX);
  assert.deepEqual(req.system[0]!.cache_control, { type: 'ephemeral', ttl: '5m' });
  assert.equal(req.output_config.effort, 'low');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.deepEqual(req.output_config.format.schema.required, qs.map((q) => q.key));
  assert.deepEqual(req.messages[0]!.content.map((b) => b.type), ['image', 'image', 'text', 'text']);
});

test('haiku: parses a canned structured reply and prices it with cache reads and writes', async () => {
  const qs = judgeQuestions({ format: 'photo', weekCardTitles: [], memeTemplateNames: MEMES });
  const create = async () => message(haikuJson(qs, { content_fits: 1.2, overall_useful: 7.6 }), { input_tokens: 2000, cache_read_input_tokens: 9000, output_tokens: 800 });
  const tally = createSpendTally();
  const j = await judgeWithHaiku(judgeInput('ig:A'), { create, prefix: PREFIX, questions: qs, readImage, tally });
  assert.equal(j.judge, 'haiku');
  assert.equal(j.answers.content_fits, 1);
  assert.equal(j.answers.overall_useful, 8);
  assert.equal(j.inputTokens, 11_000);
  // 2000 × $0.10 + 9000 × $0.01 + 800 × $0.50, per million.
  assert.ok(Math.abs(j.costUsd - 690e-6) < 1e-12);
  assert.equal(tally.calls, 1);
  // A first call writes the prefix at 1.25× input (5-minute TTL).
  const write = claudeCostUsd('claude-haiku-5-5', { input_tokens: 0, cache_creation_input_tokens: 9000, cache_creation: { ephemeral_5m_input_tokens: 9000, ephemeral_1h_input_tokens: 0 } });
  assert.ok(Math.abs(write - 9000 * 0.1 * 1.25 / 1e6) < 1e-12);
  assert.throws(() => parseHaikuAnswers(qs, haikuJson(qs, { meme_template: 'Not a meme' })), /meme_template/);
  assert.throws(() => parseHaikuAnswers(qs, '{"carried_content": 3}'), /expected a number|not an option/);
});

// ---------- rank ----------

test('rank: every gate, and the 0.35–0.65 band fails closed', () => {
  assert.equal(gateFromProbability(0.34), 'pass');
  assert.equal(gateFromProbability(0.35), 'unsure');
  assert.equal(gateFromProbability(0.65), 'unsure');
  assert.equal(gateFromProbability(0.66), 'fail');
  assert.equal(gateFromProbability(undefined), 'unsure');

  const photo = { format: 'photo' as const, ageDays: 3 };
  assert.equal(evaluateGates(judgement('x'), photo).failedGate, null, 'off_5 and truth_claims are flags, not gates');
  for (const key of ['off_1', 'off_2', 'off_3', 'off_6', 'off_7']) {
    assert.equal(evaluateGates(judgement('x', { [key]: 0.9 }), photo).failedGate, key);
    const unsure = evaluateGates(judgement('x', { [key]: 0.5 }), photo);
    assert.equal(unsure.failedGate, key);
    assert.equal(unsure.gates[key], 'unsure');
  }
  // The private-person and reposting gates are weak bars: only a near-certain yes cuts.
  for (const key of ['off_4', 'rights_repost']) {
    assert.equal(evaluateGates(judgement('x', { [key]: 0.95 }), photo).failedGate, key);
    assert.equal(evaluateGates(judgement('x', { [key]: 0.9 }), photo).failedGate, null);
    assert.equal(evaluateGates(judgement('x', { [key]: 0.5 }), photo).gates[key], 'pass');
  }
  // speaking gates reels only
  assert.equal(evaluateGates(judgement('x', { speaking: 0.9 }), photo).failedGate, null);
  assert.equal(evaluateGates(judgement('x', { speaking: 0.9 }), { format: 'reel', ageDays: 3 }).failedGate, 'speaking');
  assert.equal(evaluateGates(judgement('x'), { format: 'reel', ageDays: 3 }).failedGate, 'speaking', 'a reel with no speaking answer fails closed');
  // same_topic: by label (Haiku) or by probability (Jev)
  assert.equal(evaluateGates(judgement('x', { same_topic: NONE_OF_THESE }), photo).failedGate, null);
  assert.equal(evaluateGates(judgement('x', { same_topic: 'Card one' }), photo).failedGate, 'same_topic');
  assert.equal(evaluateGates(judgement('x', { same_topic: NONE_OF_THESE, [SAME_TOPIC_P_KEY]: 0.45 }), photo).gates.same_topic, 'unsure');
  // pop_moment: only on posts older than 7 days, unsure counts against
  assert.equal(evaluateGates(judgement('x', { pop_moment: 0.9 }), { format: 'photo', ageDays: 7 }).failedGate, null);
  assert.equal(evaluateGates(judgement('x', { pop_moment: 0.5 }), { format: 'photo', ageDays: 8 }).failedGate, 'pop_moment');
  assert.equal(evaluateGates(judgement('x', { pop_moment: 0.2 }), { format: 'photo', ageDays: 20 }).failedGate, null);
});

test('rank: bucket math and the usefulness blend on a hand-checked example', () => {
  const j = judgement('x');
  const fresh = bucketValues(j, 3);
  // content 0.8 × 0.9 × 0.5; format 0.6 × max(0.4, 0.8) × 0.75; taste 0.5 × 0.6 × 0.5
  assert.ok(Math.abs(fresh.content - 0.36) < 1e-9);
  assert.ok(Math.abs(fresh.format - 0.36) < 1e-9);
  assert.ok(Math.abs(fresh.taste - 0.15) < 1e-9);
  // 0.5 × (7 − 1)/9 + 0.5 × min(1, 0.87)
  assert.ok(Math.abs(usefulness(7, fresh) - (0.5 * (6 / 9) + 0.5 * 0.87)) < 1e-9);
  // Older than 7 days: pop_moment no longer lifts Format (0.6 × 0.4 × 0.75).
  assert.ok(Math.abs(bucketValues(j, 10).format - 0.18) < 1e-9);
  // The bucket half is capped at 1.
  assert.equal(usefulness(10, { content: 0.9, format: 0.9, taste: 0.9 }), 1);
  assert.equal(usefulness(1, { content: 0, format: 0, taste: 0 }), 0);
});

test('rank: 15 picks, at most 3 per page, score breaks ties, gated posts logged', () => {
  const ids = Array.from({ length: 22 }, (_, i) => `ig:P${String(i).padStart(2, '0')}`);
  const fs: FactSheet[] = ids.map((id, i) => facts(id, { username: i < 6 ? 'big_page' : `page_${i}`, score: 100 - i }));
  const js = ids.map((id, i) => judgement(id, { overall_useful: i < 6 ? 10 : 5 }));
  js[21] = judgement(ids[21]!, { off_3: 0.9 });
  const { ranked, rejections } = rankJudgements('jev', js, fs);
  const picked = ranked.filter((r) => r.picked);
  assert.equal(picked.length, 15);
  assert.equal(picked.filter((r) => fs.find((f) => f.postId === r.postId)!.username === 'big_page').length, 3);
  // big_page's 4th post still has a rank, but is not picked.
  const fourth = ranked.find((r) => r.postId === 'ig:P03')!;
  assert.equal(fourth.rank, 4);
  assert.equal(fourth.picked, false);
  // Equal usefulness: the higher score ranks first.
  assert.ok(ranked.find((r) => r.postId === 'ig:P06')!.rank! < ranked.find((r) => r.postId === 'ig:P07')!.rank!);
  assert.deepEqual(rejections.map((r) => [r.postId, r.stage, r.reason]), [['ig:P21', 'gates', 'off_3']]);
  assert.equal(ranked.find((r) => r.postId === 'ig:P21')!.rank, null);
});

test('rank: personal + carried by circumstance goes to Ask us, ranked but never picked', () => {
  const fs = [facts('ig:A'), facts('ig:B', { username: 'b' }), facts('ig:C', { username: 'c' })];
  const js = [
    judgement('ig:A', { personal: 0.8, carried_circumstance: 8 }),
    judgement('ig:B', { personal: 0.8, carried_circumstance: 6 }),
    judgement('ig:C', { personal: 0.6, carried_circumstance: 9 }),
  ];
  const { ranked } = rankJudgements('jev', js, fs);
  const a = ranked.find((r) => r.postId === 'ig:A')!;
  assert.equal(a.lane, 'ask-us');
  assert.equal(a.picked, false);
  assert.equal(a.rank, 1);
  assert.deepEqual(ranked.filter((r) => r.lane === 'main').map((r) => r.picked), [true, true]);
});

// ---------- interpret ----------

const GOOD_CARD = {
  hook_words: 'You have been using ChatGPT wrong',
  hook_type: 'bold claim',
  skeleton: '1 claim → 2–6 one tip per slide with a before/after prompt → 7 "save this"',
  look: 'Black slides, huge white sans headline, one screenshot per slide',
  tone: 'Deadpan, slightly smug',
  why_it_worked: ['Comments are people tagging friends: "this is so me"', 'Score 80 at 2.5× the page usual'],
  borrow_how: 'The before/after prompt pair on one slide',
  borrow_what_angle: 'Prompting habits most people get wrong',
  borrow_what_facts: ['ChatGPT has 800 million weekly users.'],
  audience_fit: 'Getting better at AI tools they already use',
};

test('interpret: rejects a generic card and empty fields; marks facts "check before use"', () => {
  const generic = validateInterpretCard({ ...GOOD_CARD, tone: 'Engaging', look: 'High quality and eye-catching', why_it_worked: ['Relatable'], skeleton: '' });
  assert.equal(generic.ok, false);
  if (!generic.ok) {
    assert.ok(generic.errors.some((e) => e.startsWith('tone')));
    assert.ok(generic.errors.some((e) => e.startsWith('look')));
    assert.ok(generic.errors.some((e) => e.startsWith('why_it_worked[0]')));
    assert.ok(generic.errors.some((e) => e === 'skeleton is empty'));
  }
  assert.equal(validateInterpretCard({ ...GOOD_CARD, hook_type: 'vibes' }).ok, false);
  assert.equal(validateInterpretCard({ ...GOOD_CARD, why_it_worked: [] }).ok, false);
  const good = validateInterpretCard(GOOD_CARD);
  assert.equal(good.ok, true);
  if (good.ok) assert.equal(good.card.borrowWhat, 'Prompting habits most people get wrong\nFact: ChatGPT has 800 million weekly users · check before use');
  assert.equal(isGenericOnly('Very relatable and engaging!'), true);
  assert.equal(isGenericOnly('Relatable: comments tag friends'), false);
});

test('interpret: card rules come from interpret.md without the example column', () => {
  const rules = parseCardRules(loadInterpretSpec());
  assert.match(rules, /- Hook: /);
  assert.match(rules, /- Audience fit: /);
  assert.ok(!rules.includes('Example'));
  assert.ok(!rules.includes('- Format:'), 'code fills the format');
  assert.ok(!rules.includes("You've been using ChatGPT wrong"), 'no made-up example');
});

test('interpret: cached system, one retry after a failed check, costs summed', async () => {
  const system = buildInterpretSystem(parseCardRules(loadInterpretSpec()), whatWeWantCard(STRATEGY));
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const replies = [JSON.stringify({ ...GOOD_CARD, tone: 'engaging' }), JSON.stringify(GOOD_CARD)];
  const create = async (params: Anthropic.MessageCreateParamsNonStreaming) => {
    calls.push(params);
    return { ...message(replies[calls.length - 1]!, { input_tokens: 5000, cache_read_input_tokens: 2000, output_tokens: 1000 }), model: 'claude-opus-5-5' } as Anthropic.Message;
  };
  const input = { ...judgeInput('ig:A', 'carousel'), judgement: judgement('ig:A', { asset_text: 0.97, meme_template: NO_MEME_TEMPLATE }) };
  input.facts = facts('ig:A', { format: 'carousel', slideCount: 7 });
  const res = await interpretPost(input, { create, system, readImage });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 2);
  const sys = calls[0]!.system as { text: string; cache_control?: object }[];
  assert.equal(sys[0]!.text, system);
  assert.ok(sys[0]!.cache_control);
  assert.equal((calls[1]!.messages.at(-1)!.content as string).includes('tone'), true);
  if (res.ok) {
    const card: InterpretCard = res.card;
    assert.equal(card.format, 'Carousel, 7 slides');
    // (5000 × $4 + 2000 × $0.20 + 1000 × $20) per million, twice.
    assert.ok(Math.abs(card.costUsd - 2 * (5000 * 4 + 2000 * 0.2 + 1000 * 20) / 1e6) < 1e-12);
  }
  const user = calls[0]!.messages[0]!.content as { type: string; text?: string }[];
  assert.match(user.at(-1)!.text!, /Contains text: 97%/);
});

// ---------- report and comparison page ----------

function fixture() {
  const ids = ['ig:A', 'ig:B', 'ig:C'];
  const posts = ids.map((id, i) => post(id, `page_${i}`, i === 2 ? 'reel' : 'photo'));
  const fs = ids.map((id, i) => facts(id, { username: `page_${i}`, format: posts[i]!.format, score: 90 - i }));
  const imgs = ids.map((id) => images(id));
  const jev = ids.map((id, i) => judgement(id, { overall_useful: 9 - i, speaking: 0.1, same_topic: NONE_OF_THESE }));
  const haiku = ids.map((id, i) => ({ ...judgement(id, { overall_useful: 4 + i, speaking: 0.8, off_2: 0.5, same_topic: NONE_OF_THESE }, 'haiku'), costUsd: 0.002 }));
  const jevRanked = rankJudgements('jev', jev, fs, { pickCount: 2 });
  const haikuRanked = rankJudgements('haiku', haiku, fs, { pickCount: 2 });
  return { ids, posts, fs, imgs, jev, haiku, jevRanked, haikuRanked };
}

test('report: renders a small run without throwing', async () => {
  const f = fixture();
  const card: InterpretCard = { postId: 'ig:A', format: 'Photo', hook: { words: 'Hi <b>', type: 'bold claim' }, skeleton: 's', look: 'l', tone: 't', whyItWorked: ['w'], borrowHow: 'h', borrowWhat: 'x', audienceFit: 'a', model: 'stub', costUsd: 0.05 };
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-report-'));
  try {
    const input = {
      runId: 'run-1',
      runDir: dir,
      stageCounts: [{ stage: 'collected', count: 400 }, { stage: 'judged', count: 3 }, { stage: 'picked', count: 2 }],
      rejections: [...f.jevRanked.rejections, { postId: 'ig:Z', stage: 'rules' as const, reason: 'paid' }],
      posts: f.posts,
      facts: f.fs,
      images: f.imgs,
      judgements: [...f.jev, ...f.haiku],
      ranked: f.jevRanked.ranked,
      cards: [card],
      cost: { scrapeCreatorsCredits: 120, jevUsd: 0.04, haikuUsd: 0.1, interpretUsd: 0.9 },
    };
    const html = renderRunReport(input);
    assert.match(html, /<!doctype html>/);
    assert.match(html, /Hi &lt;b&gt;/);
    assert.match(html, /src="media\/ig%3AA-0\.jpg"/);
    assert.match(html, /paid/);
    const file = await writeRunReport(input);
    assert.equal(await readFile(file, 'utf8'), html);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('compare: renders both judges side by side with pick buttons and export', async () => {
  const f = fixture();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wc-compare-'));
  try {
    const input = {
      runId: 'run-1',
      runDir: dir,
      posts: f.posts,
      facts: f.fs,
      images: f.imgs,
      jev: { judgements: f.jev, ranked: f.jevRanked.ranked as Ranked[] },
      haiku: { judgements: f.haiku, ranked: f.haikuRanked.ranked as Ranked[] },
    };
    const html = renderComparePage(input);
    assert.match(html, /Jev better/);
    assert.match(html, /Haiku better/);
    assert.match(html, /Both wrong/);
    assert.match(html, /Haiku&#39;s list better/);
    assert.match(html, /Export picks/);
    assert.match(html, /localStorage/);
    assert.match(html, /Where they disagree most/);
    assert.match(html, /\$0\.0060/, "Haiku's total cost");
    const custom = renderComparePage({ ...input, picksStore: { save: '(p) => window.parent.postMessage(p, "*")', load: '() => null' } });
    assert.ok(!custom.includes('localStorage'));
    await writeComparePage(input);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  assert.equal(answerDistance('overall_useful', 10, 1), 1);
  assert.equal(answerDistance('content_fits', 0.9, 0.4), 0.5);
  assert.equal(answerDistance('meme_template', 'none', 'Two Buttons'), 1);
});

test('interpret: a fact keeps one "check before use" mark, never the writer\'s own as well', () => {
  assert.equal(unmarked('Russia is 16,376,870 km² (check before use)'), 'Russia is 16,376,870 km²');
  assert.equal(unmarked('Antarctica is 1,400,000 km² (a commenter says 14 million; check before use).'), 'Antarctica is 1,400,000 km² (a commenter says 14 million)');
  assert.equal(unmarked('ChatGPT has 800 million weekly users.'), 'ChatGPT has 800 million weekly users');
});
