/**
 * Offline tests for the Wild Card ideator's three calls, the tool loop, the client tools and the stub.
 * Nothing here reaches Claude, a network or a database: every model call is scripted or stubbed, and
 * the hub sources are stand-ins. hub-live.ts is only read as text (the no-writes check).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import { critique } from '@/lib/wild-card/ideator/critic';
import { lastTurnNote, runToolLoop, SEARCHES_USED_NOTE, StepError, type ToolLoopOptions } from '@/lib/wild-card/ideator/loop';
import sharp from 'sharp';

import { downscaleImage, hubRowLine, makeClientTools } from '@/lib/wild-card/ideator/lookups';
import { capabilityNames, ruleKeys, webSearchTool } from '@/lib/wild-card/ideator/prompts';
import { runIdeator } from '@/lib/wild-card/ideator/run';
import { poolIdsFromUser, stubFactorsInput, stubIdeatorCreate, stubIdeatorSources } from '@/lib/wild-card/ideator/stub';
import { CARD_IMAGE_MAX_EDGE, MAX_IMAGES_PER_CARD, MAX_OPEN_CARDS, type Idea, type IdeatorOptions, type IdeatorSources, type PoolCard } from '@/lib/wild-card/ideator/types';
import { parseFactors, validateBrief, validateCritic, validateIdeas } from '@/lib/wild-card/ideator/validate';
import { claudeCostUsd, createSpendTally, SpendCapError, WEB_SEARCH_USD, type MessagesCreate } from '@/lib/wild-card/trend/llm';
import type { Post } from '@/lib/wild-card/trend/types';

// ---------- fixtures ----------

const MODEL = 'claude-sonnet-5-5';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const NOW = new Date('2026-12-04T03:00:00Z');
const NIGHT = '2026-12-04';
const TOOL = capabilityNames()[0]!;

function poolCard(id: string, files = [`media/${id}-0.png`]): PoolCard {
  const post = {
    id,
    shortcode: id,
    permalink: `https://www.instagram.com/p/${id}/`,
    username: `page_${id}`,
    source: 'watchlist',
    lane: `page_${id}`,
    format: 'carousel',
    takenAt: '2026-12-01T00:00:00Z',
    caption: 'You have been using ChatGPT wrong',
    likes: 1000,
    comments: 50,
    views: null,
    followers: 50_000,
    durationS: null,
    isPaid: false,
    isCollab: false,
    audio: null,
    accountKind: 'creator',
    media: [],
    thumbnailUrl: null,
  } as unknown as Post;
  return {
    postId: id,
    input: {
      post,
      facts: { postId: id, username: post.username, followers: 50_000, accountKind: 'creator', usualEngagement: null, timesUsual: 3, isCollab: false, audio: null, ageDays: 3, format: 'carousel', slideCount: files.length, durationS: null, score: 3 },
      images: { postId: id, files },
      comments: [],
    },
    runDir: `runs/${id}`,
    judgement: { postId: id, judge: 'haiku', model: 'claude-haiku-5-5', answers: {}, inputTokens: 0, outputTokens: 0, costUsd: 0 },
    questionSet: 'q1',
    card: {
      postId: id,
      format: 'carousel',
      hook: { words: 'POV: your boss found ChatGPT', type: 'relatable pain' },
      skeleton: 'Three slides escalate; the last lands the twist.',
      look: 'Flat colour slides, one line of white text.',
      tone: 'dry',
      whyItWorked: ['The first line names a boss everyone has had'],
      borrowHow: 'Keep the escalation, tell it about a new AI tool.',
      borrowWhat: 'The escalating-requests structure',
      audienceFit: 'People who use ChatGPT at work.',
      model: 'claude-opus-5-5',
      costUsd: 0,
    },
    strength: 0.8,
    addedAt: '2026-12-01T03:00:00Z',
    rescoredAt: '2026-12-04T03:00:00Z',
    thumb: null,
    note: null,
  };
}

function options(over: Partial<IdeatorOptions> = {}): IdeatorOptions {
  return {
    create: stubIdeatorCreate(),
    sources: stubIdeatorSources(),
    pool: [poolCard('ig:A'), poolCard('ig:B')],
    dontCopy: [],
    briefLog: [],
    night: NIGHT,
    now: NOW,
    seed: null,
    readImage: async () => PNG,
    rootDir: '/repo',
    ...over,
  };
}

/** Records every request; each is a deep copy, so later pushes can't change what was sent. */
function recording(inner: MessagesCreate): { create: MessagesCreate; requests: Anthropic.MessageCreateParamsNonStreaming[] } {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    requests,
    create: async (p) => {
      requests.push(structuredClone(p));
      return inner(p);
    },
  };
}

function msg(content: unknown[], stop: Anthropic.StopReason, searches = 0): Anthropic.Message {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: MODEL,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: {
      input_tokens: 1000,
      output_tokens: 100,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      server_tool_use: searches ? { web_search_requests: searches } : null,
      service_tier: null,
    },
  } as Anthropic.Message;
}

function scripted(responses: Anthropic.Message[]) {
  return recording(async () => {
    const next = responses.shift();
    if (!next) throw new Error('script ran out');
    return next;
  });
}

const echo = (id: string) => ({ type: 'tool_use', id, name: 'echo', input: { x: 1 } });
const submit = (id: string, answer: string) => ({ type: 'tool_use', id, name: 'submit', input: { answer } });
const search = (id: string) => [
  { type: 'server_tool_use', id, name: 'web_search', input: { query: 'q' } },
  { type: 'web_search_tool_result', tool_use_id: id, content: [{ type: 'web_search_result', title: 't', url: 'https://example.com', encrypted_content: 'x', page_age: null }] },
];

function loopOptions(create: MessagesCreate, over: Partial<ToolLoopOptions<string>> = {}): ToolLoopOptions<string> {
  return {
    create,
    model: MODEL,
    system: 'System text.',
    tools: [webSearchTool(2), { name: 'echo', input_schema: { type: 'object' } }, { name: 'submit', input_schema: { type: 'object' } }],
    firstUser: [{ type: 'text', text: 'Go.' }],
    runClientTool: async () => ({ content: 'echoed', isError: false, note: 'echoed' }),
    submitTool: 'submit',
    validateSubmit: (input) =>
      (input as { answer?: string }).answer === 'good' ? { ok: true, value: 'good' } : { ok: false, errors: ['answer is not good'] },
    searchBudget: 2,
    maxTurns: 6,
    maxTokens: 1000,
    label: 'Test loop',
    ...over,
  };
}

const lastUser = (p: Anthropic.MessageCreateParamsNonStreaming) => p.messages[p.messages.length - 1]!;
const blocks = (m: Anthropic.MessageParam) => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content) as Array<Record<string, unknown>>;
const texts = (m: Anthropic.MessageParam) => blocks(m).filter((b) => b.type === 'text').map((b) => b.text as string);
const toolNames = (p: Anthropic.MessageCreateParamsNonStreaming) => (p.tools ?? []).map((t) => t.name);
const outputFormat = (p: Anthropic.MessageCreateParamsNonStreaming) => (p as unknown as { output_config?: { format?: unknown } }).output_config?.format;

// ---------- a full stubbed night ----------

test('runIdeator: a full stubbed night brainstorms, critiques and writes a brief that stands', async () => {
  const rec = recording(stubIdeatorCreate());
  const tally = createSpendTally();
  const night = await runIdeator(options({ create: rec.create, tally }));
  assert.deepEqual(night.failures, []);
  assert.equal(night.brainstorm?.ideas.length, 3);
  assert.deepEqual(night.brainstorm?.ideas.map((i) => i.id), ['idea-1', 'idea-2', 'idea-3']);
  assert.deepEqual(night.brainstorm?.ideas.map((i) => i.cardPostId), ['ig:A', 'ig:B', 'ig:A']);
  assert.ok(night.brainstorm?.calls.some((c) => c.name === 'open_card' && c.ok));
  assert.ok(night.brainstorm?.calls.some((c) => c.name === 'hub_lookup' && c.ok && c.note === '2 rows'));
  assert.ok(night.brainstorm?.calls.some((c) => c.name === 'web_search' && c.note === '1 results'));
  assert.equal(night.critic?.winner, 'idea-1');
  assert.deepEqual(night.critic?.cuts.map((c) => [c.ideaId, c.reason]), [['idea-3', 'overlap']]);
  assert.equal(night.briefs.length, 1);
  assert.equal(night.brief?.id, `${NIGHT}-idea-1`);
  assert.equal(night.brief?.cardPostId, 'ig:A');
  assert.equal(night.brief?.stands, true);
  assert.equal(night.brief?.facts.length, 1);
  assert.deepEqual(night.brief?.factors.map((f) => f.treatment), ['keep', 'translate', 'leave']);
  assert.equal(night.brief?.factors[1]!.recognized, 'Distracted boyfriend');
  assert.ok(night.brainstorm?.ideas.every((i) => i.factors.length === 3));
  assert.equal(night.searches, 1);
  assert.equal(rec.requests.length, 4); // brainstorm ×2, critic, brief
  // Opus only on the idea being made: the brief. The brainstorm and the critic stay on Sonnet.
  assert.deepEqual(rec.requests.map((p) => p.model), [MODEL, MODEL, MODEL, 'claude-opus-5-5']);
  assert.equal(night.briefs[0]!.stats.model, 'claude-opus-5-5');
  const sum = (night.brainstorm?.stats.costUsd ?? 0) + (night.critic?.stats.costUsd ?? 0) + night.briefs[0]!.stats.costUsd;
  assert.ok(Math.abs(night.costUsd - sum) < 1e-12);
  assert.ok(Math.abs(tally.costUsd - night.costUsd) < 1e-12);
  // The brief writer gets the searches the brainstorm left, and the card's post images.
  const briefReq = rec.requests[3]!;
  const firstBriefUser = briefReq.messages[0]!.content as Anthropic.ContentBlockParam[];
  assert.ok(firstBriefUser.some((b) => b.type === 'image'));
  assert.match((firstBriefUser[0] as Anthropic.TextBlockParam).text, /of the post follow, in order/);
  const ws = briefReq.tools!.find((t) => t.name === 'web_search') as unknown as { max_uses: number };
  assert.equal(ws.max_uses, 9);
});

test('every request: cached system, no thinking or tool_choice; tool loops use top-level caching, stable tools, no output format', async () => {
  const rec = recording(stubIdeatorCreate());
  await runIdeator(options({ create: rec.create }));
  for (const p of rec.requests) {
    const system = p.system as Anthropic.TextBlockParam[];
    assert.ok(Array.isArray(system) && system.length === 1);
    assert.equal(system[0]!.cache_control?.type, 'ephemeral');
    assert.equal('thinking' in p, false);
    assert.equal('tool_choice' in p, false);
    if (p.tools?.length) {
      assert.deepEqual((p as unknown as { cache_control?: unknown }).cache_control, { type: 'ephemeral' });
      assert.equal(outputFormat(p), undefined);
    }
    if (toolNames(p).includes('web_search')) assert.equal(outputFormat(p), undefined);
  }
  const brainstormReqs = rec.requests.filter((p) => toolNames(p).includes('submit_ideas'));
  assert.equal(brainstormReqs.length, 2);
  assert.equal(JSON.stringify(brainstormReqs[0]!.tools), JSON.stringify(brainstormReqs[1]!.tools));
  assert.equal(JSON.stringify(brainstormReqs[0]!.system), JSON.stringify(brainstormReqs[1]!.system));
  const critic = rec.requests.find((p) => !p.tools?.length)!;
  assert.ok(outputFormat(critic));
});

test('seeded night with an empty pool: ideas carry no card and the brief says so', async () => {
  const rec = recording(stubIdeatorCreate());
  const night = await runIdeator(options({ create: rec.create, pool: [], seed: 'AI agents that book travel' }));
  assert.deepEqual(night.failures, []);
  assert.ok(night.brainstorm?.ideas.every((i) => i.cardPostId === null));
  assert.equal(night.brainstorm?.calls.some((c) => c.name === 'open_card'), false);
  assert.equal(night.brief?.cardPostId, null);
  assert.equal(night.brief?.seed, 'AI agents that book travel');
  const briefReq = rec.requests.find((p) => toolNames(p).includes('submit_brief'))!;
  assert.match(texts(briefReq.messages[0]!).join('\n'), /No card: the idea comes from Lucas's topic\./);
});

test('a brief that does not stand: the next idea in the ranking is tried once', async () => {
  const run = async (standing: boolean[]) => {
    const base = stubIdeatorCreate();
    let n = 0;
    const create: MessagesCreate = async (p) => {
      const m = await base(p);
      if (toolNames(p).includes('submit_brief')) {
        const use = m.content[0] as Anthropic.ToolUseBlock;
        (use.input as { stands: boolean }).stands = standing[n++] ?? false;
      }
      return m;
    };
    return { night: await runIdeator(options({ create })), briefCalls: () => n };
  };
  const second = await run([false, true]);
  assert.equal(second.night.briefs.length, 2);
  assert.deepEqual(second.night.briefs.map((b) => b.brief.ideaId), ['idea-1', 'idea-2']);
  assert.equal(second.night.brief?.ideaId, 'idea-2');

  const neither = await run([false, false, false]);
  assert.equal(neither.briefCalls(), 2);
  assert.equal(neither.night.brief, null);
  assert.deepEqual(neither.night.failures, []);
});

test('SpendCapError: refused before a call over the cap, and it propagates out of the night', async () => {
  const before = recording(stubIdeatorCreate());
  const full = createSpendTally();
  full.costUsd = 0.5;
  await assert.rejects(runIdeator(options({ create: before.create, tally: full, capUsd: 0.5 })), SpendCapError);
  assert.equal(before.requests.length, 0);

  const mid = recording(stubIdeatorCreate());
  await assert.rejects(runIdeator(options({ create: mid.create, tally: createSpendTally(), capUsd: 0.05 })), SpendCapError);
  assert.equal(mid.requests.length, 2); // the brainstorm's two turns; the critic is refused
});

test('a failed step is recorded and the night returns what it has (its spend still counted)', async () => {
  const create: MessagesCreate = async (p) => {
    if (outputFormat(p)) return msg([{ type: 'text', text: 'not json', citations: null }], 'end_turn');
    return stubIdeatorCreate()(p);
  };
  const night = await runIdeator(options({ create }));
  assert.equal(night.failures.length, 1);
  assert.equal(night.failures[0]!.step, 'critic');
  assert.equal(night.critic, null);
  assert.equal(night.brief, null);
  assert.ok(night.costUsd > (night.brainstorm?.stats.costUsd ?? 0));
});

test('pillar titles: the brief log joins as "Wild Card"; a failed read is noted and the critic still runs', async () => {
  const rec = recording(stubIdeatorCreate());
  const sources: IdeatorSources = {
    hubLookup: stubIdeatorSources().hubLookup,
    pillarTitles: async () => {
      throw Object.assign(new Error('carousels could not be read'), { partial: [{ pillar: 'Field Notes', title: 'Partial title', state: 'posted', date: null }] });
    },
  };
  const briefLog = [
    { id: '2026-12-01-idea-2', night: '2026-12-01', title: 'Recent Wild Card brief', cardPostId: null },
    { id: '2026-11-01-idea-1', night: '2026-11-01', title: 'Old Wild Card brief', cardPostId: null },
  ];
  const night = await runIdeator(options({ create: rec.create, sources, briefLog }));
  assert.equal(night.failures.length, 0);
  assert.match(night.warnings[0] ?? '', /Pillar titles: carousels could not be read/);
  assert.ok(night.brief);
  const criticText = texts(rec.requests.find((p) => outputFormat(p))!.messages[0]!).join('\n');
  assert.match(criticText, /## Wild Card\n- Recent Wild Card brief \(posted\)/);
  assert.doesNotMatch(criticText, /Old Wild Card brief/);
  assert.match(criticText, /Partial title/);
});

// ---------- the tool loop ----------

test('loop: pause_turn sends the assistant content back as is, with no extra user text', async () => {
  const paused = msg([...search('srv_1')], 'pause_turn', 1);
  const s = scripted([paused, msg([submit('t1', 'good')], 'tool_use')]);
  const r = await runToolLoop(loopOptions(s.create));
  assert.equal(r.value, 'good');
  assert.equal(r.stats.turns, 2);
  assert.equal(r.stats.searches, 1);
  const second = s.requests[1]!;
  assert.equal(second.messages.length, 2);
  assert.equal(second.messages[1]!.role, 'assistant');
  assert.deepEqual(second.messages[1]!.content, paused.content);
});

test('loop: assistant content (thinking included) goes back unchanged and earlier messages are never edited', async () => {
  const first = msg([{ type: 'thinking', thinking: 'hmm', signature: 'sig' }, { type: 'text', text: 'Looking.', citations: null }, echo('t1')], 'tool_use');
  const s = scripted([first, msg([echo('t2')], 'tool_use'), msg([submit('t3', 'good')], 'tool_use')]);
  await runToolLoop(loopOptions(s.create));
  assert.deepEqual(s.requests[1]!.messages[1]!.content, first.content);
  assert.deepEqual(s.requests[2]!.messages.slice(0, 3), s.requests[1]!.messages);
  const results = blocks(lastUser(s.requests[1]!));
  assert.equal(results[0]!.type, 'tool_result');
  assert.equal(results[0]!.tool_use_id, 't1');
});

test('loop: the submit check sees every link the searches returned so far (G48)', async () => {
  let seen: string[] = [];
  const s = scripted([msg([...search('srv_1'), echo('t1')], 'tool_use', 1), msg([submit('t2', 'good')], 'tool_use')]);
  await runToolLoop(
    loopOptions(s.create, {
      validateSubmit: (_input, searched) => {
        seen = [...searched];
        return { ok: true, value: 'good' };
      },
    }),
  );
  assert.deepEqual(seen, ['https://example.com']);
});

test('loop: once the searches are used up, a note follows the tool results', async () => {
  const s = scripted([msg([...search('srv_1'), echo('t1')], 'tool_use', 1), msg([...search('srv_2'), echo('t2')], 'tool_use', 1), msg([submit('t3', 'good')], 'tool_use')]);
  await runToolLoop(loopOptions(s.create, { searchBudget: 2 }));
  assert.equal(texts(lastUser(s.requests[1]!)).includes(SEARCHES_USED_NOTE), false);
  const after = blocks(lastUser(s.requests[2]!));
  assert.equal(after[0]!.type, 'tool_result');
  assert.deepEqual(after.at(-1), { type: 'text', text: SEARCHES_USED_NOTE });
});

test('loop: once the searches are used up, the call ends within two more requests', async () => {
  const looping = recording(async () => msg([...search('srv'), echo('t')], 'tool_use', 1));
  await assert.rejects(runToolLoop(loopOptions(looping.create, { searchBudget: 1, maxTurns: 10 })), (err: unknown) => err instanceof StepError && err.stats.turns === 3);
  assert.equal(looping.requests.length, 3);
  assert.ok(texts(lastUser(looping.requests[2]!)).includes(lastTurnNote('submit')));
});

test('loop: the last allowed request carries the last-turn note', async () => {
  const s = scripted([msg([echo('t1')], 'tool_use'), msg([echo('t2')], 'tool_use'), msg([submit('t3', 'good')], 'tool_use')]);
  await runToolLoop(loopOptions(s.create, { maxTurns: 3 }));
  assert.equal(texts(lastUser(s.requests[1]!)).includes(lastTurnNote('submit')), false);
  assert.ok(texts(lastUser(s.requests[2]!)).includes(lastTurnNote('submit')));
});

test('loop: an invalid submit gets an error result listing the problems; the valid one returns', async () => {
  const s = scripted([msg([submit('t1', 'bad')], 'tool_use'), msg([submit('t2', 'good')], 'tool_use')]);
  const r = await runToolLoop(loopOptions(s.create));
  assert.equal(r.value, 'good');
  const result = blocks(lastUser(s.requests[1]!))[0]!;
  assert.equal(result.type, 'tool_result');
  assert.equal(result.is_error, true);
  assert.match(String(result.content), /answer is not good/);
  assert.deepEqual(r.calls.map((c) => [c.name, c.ok]), [['submit', false], ['submit', true]]);
});

test('loop: a third invalid submit throws', async () => {
  const s = scripted([msg([submit('t1', 'bad')], 'tool_use'), msg([submit('t2', 'bad')], 'tool_use'), msg([submit('t3', 'bad')], 'tool_use')]);
  await assert.rejects(runToolLoop(loopOptions(s.create)), (err: unknown) => err instanceof StepError && /failed the check 3 times/.test(err.message));
});

test('loop: end_turn without a submit asks for it; the turn cap throws with the spend attached', async () => {
  const s = scripted([msg([{ type: 'text', text: 'Done thinking.', citations: null }], 'end_turn'), msg([submit('t1', 'good')], 'tool_use')]);
  await runToolLoop(loopOptions(s.create));
  assert.deepEqual(texts(lastUser(s.requests[1]!)), ['Call submit with your answer.']);

  const looping = recording(async () => msg([echo('t')], 'tool_use'));
  await assert.rejects(runToolLoop(loopOptions(looping.create, { maxTurns: 4 })), (err: unknown) => err instanceof StepError && err.stats.turns === 4);
  assert.equal(looping.requests.length, 4);
});

test('loop: max_tokens and refusal throw', async () => {
  await assert.rejects(runToolLoop(loopOptions(scripted([msg([], 'max_tokens')]).create)), /max_tokens/);
  await assert.rejects(runToolLoop(loopOptions(scripted([msg([], 'refusal')]).create)), /refused/);
});

test('cost: web searches are billed at WEB_SEARCH_USD on top of tokens', () => {
  assert.equal(WEB_SEARCH_USD, 0.01);
  assert.equal(claudeCostUsd(MODEL, { input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 3 } }), 0.03);
  const tokens = claudeCostUsd(MODEL, { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000 });
  assert.ok(Math.abs(tokens - (2 + 1 + 0.1)) < 1e-9);
  const both = claudeCostUsd(MODEL, { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000, server_tool_use: { web_search_requests: 2 } });
  assert.ok(Math.abs(both - (tokens + 0.02)) < 1e-9);
});

// ---------- critic ----------

const IDS = ['idea-1', 'idea-2', 'idea-3'];
const RULE = ruleKeys()[0]!;
const goodCritic = () => ({
  cuts: [{ idea_id: 'idea-3', reason: 'rule', rule: RULE, detail: 'Breaks the rule.' }],
  ranking: [
    { idea_id: 'idea-2', why: 'Stronger hook.' },
    { idea_id: 'idea-1', why: 'Fine.' },
  ],
  winner: 'idea-2',
  why: 'Our audience would stop for it.',
});

test('validateCritic: accepts a clean answer and catches a missing id, a wrong winner and a rule on a non-rule cut', () => {
  const ok = validateCritic(goodCritic(), IDS, ruleKeys());
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.winner, 'idea-2');
    assert.equal(ok.value.cuts[0]!.rule, RULE);
  }

  const missing = goodCritic();
  missing.ranking.pop();
  missing.ranking[0] = { idea_id: 'idea-2', why: 'x' };
  const m = validateCritic(missing, IDS, ruleKeys());
  assert.ok(!m.ok && m.errors.some((e) => /idea-1 is neither cut nor ranked/.test(e)));

  const winner = { ...goodCritic(), winner: 'idea-1' };
  const w = validateCritic(winner, IDS, ruleKeys());
  assert.ok(!w.ok && w.errors.some((e) => /not the first idea in your ranking/.test(e)));

  const ruleOnOverlap = goodCritic();
  ruleOnOverlap.cuts[0] = { idea_id: 'idea-3', reason: 'overlap', rule: RULE, detail: 'Same topic.' };
  const r = validateCritic(ruleOnOverlap, IDS, ruleKeys());
  assert.ok(!r.ok && r.errors.some((e) => /rule is set on a cut whose reason is overlap/.test(e)));

  const noRule = goodCritic();
  noRule.cuts[0] = { idea_id: 'idea-3', reason: 'rule', rule: '', detail: 'Breaks a rule.' };
  assert.equal(validateCritic(noRule, IDS, ruleKeys()).ok, false);

  const allCut = { cuts: IDS.map((id) => ({ idea_id: id, reason: 'unmakeable', rule: '', detail: 'No tool.' })), ranking: [], winner: '', why: '' };
  const c = validateCritic(allCut, IDS, ruleKeys());
  assert.ok(c.ok && c.value.winner === null);

  const twice = { ...goodCritic(), cuts: [...goodCritic().cuts, { idea_id: 'idea-1', reason: 'overlap', rule: '', detail: 'x' }] };
  const t = validateCritic(twice, IDS, ruleKeys());
  assert.ok(!t.ok && t.errors.some((e) => /idea-1 appears 2 times/.test(e)));
});

test('critique: a failed check gets one retry with the problems listed', async () => {
  const bad = { ...goodCritic(), winner: 'idea-1' };
  const first = msg([{ type: 'thinking', thinking: 'weighing', signature: 's' }, { type: 'text', text: JSON.stringify(bad), citations: null }], 'end_turn');
  const s = scripted([first, msg([{ type: 'text', text: JSON.stringify(goodCritic()), citations: null }], 'end_turn')]);
  const ideas = (validateIdeas(stubIdeasInput(), { poolIds: new Set(['ig:A']), seeded: false })) as { ok: true; value: Idea[] };
  const r = await critique({ create: s.create, model: MODEL, ideas: ideas.value, pillars: [] });
  assert.equal(r.winner, 'idea-2');
  assert.equal(r.stats.turns, 2);
  assert.equal(s.requests.length, 2);
  const retry = s.requests[1]!;
  assert.deepEqual(retry.messages[1]!.content, first.content);
  assert.match(texts(retry.messages[2]!).join('\n'), /failed the check[\s\S]*not the first idea in your ranking/);
  assert.equal(retry.tools, undefined);
  assert.ok(outputFormat(retry));

  const twiceBad = scripted([msg([{ type: 'text', text: JSON.stringify(bad), citations: null }], 'end_turn'), msg([{ type: 'text', text: JSON.stringify(bad), citations: null }], 'end_turn')]);
  await assert.rejects(critique({ create: twiceBad.create, model: MODEL, ideas: ideas.value, pillars: [] }), (err: unknown) => err instanceof StepError && err.stats.turns === 2);
});

// ---------- ideas and brief checks ----------

function stubIdeasInput(n = 3, card = 'ig:A') {
  return {
    ideas: Array.from({ length: n }, (_, i) => ({
      card_post_id: card,
      borrowed_trick: 'The escalation',
      says: `Idea ${i + 1}`,
      source: 'A lookup',
      source_urls: ['https://example.com/a'],
      format: 'carousel',
      tools: [TOOL],
      hook: ['Hook'],
      cta: 'Save it',
      facts: ['A fact', '  '],
      why_it_works: 'Because.',
      factors: card ? stubFactorsInput() : [],
    })),
  };
}

test('validateIdeas: counts, pool ids, seeded empty cards and links', () => {
  const ok = validateIdeas(stubIdeasInput(), { poolIds: new Set(['ig:A']), seeded: false });
  assert.ok(ok.ok && ok.value[2]!.id === 'idea-3' && ok.value[0]!.facts.length === 1);
  const two = validateIdeas(stubIdeasInput(2), { poolIds: new Set(['ig:A']), seeded: false });
  assert.ok(!two.ok && /2 ideas/.test(two.errors[0]!));
  const notInPool = validateIdeas(stubIdeasInput(3, 'ig:Z'), { poolIds: new Set(['ig:A']), seeded: false });
  assert.ok(!notInPool.ok && notInPool.errors.some((e) => /not in tonight's pool/.test(e)));
  const empty = stubIdeasInput(3, '');
  assert.equal(validateIdeas(empty, { poolIds: new Set(), seeded: false }).ok, false);
  const seeded = validateIdeas(empty, { poolIds: new Set(), seeded: true });
  assert.ok(seeded.ok && seeded.value.every((i) => i.cardPostId === null));
  const badUrl = stubIdeasInput();
  badUrl.ideas[1]!.source_urls = ['ftp://example.com/x'];
  const u = validateIdeas(badUrl, { poolIds: new Set(['ig:A']), seeded: false });
  assert.ok(!u.ok && u.errors.some((e) => /idea 2: source_urls/.test(e)));
});

test('validateBrief: title length, fact links, required fields, id', () => {
  const idea = (validateIdeas(stubIdeasInput(), { poolIds: new Set(['ig:A']), seeded: false }) as { ok: true; value: Idea[] }).value[0]!;
  const input = {
    title: 'A plain title',
    idea: 'Point: p\nWe say, in order:\n- a\nStance: s',
    format: 'photo',
    tools: [TOOL],
    borrowed_trick: 'x',
    cover: 'Theirs: the product as it is. Ours: our subject as it is.',
    hook: ['h'],
    cta: 'c',
    facts: [{ claim: 'c1', source_url: 'https://example.com/1' }],
    dropped_facts: [{ claim: 'd1', why: 'no source' }],
    for_the_maker: '',
    factors: stubFactorsInput(),
    stands: true,
  };
  const ok = validateBrief(input, { night: NIGHT, seed: null, idea });
  assert.ok(ok.ok && ok.value.id === `${NIGHT}-idea-1` && ok.value.cardPostId === 'ig:A');
  assert.equal(ok.value.factors.length, 3);
  const noFactors = validateBrief({ ...input, factors: [] }, { night: NIGHT, seed: null, idea, slides: 3 });
  assert.ok(!noFactors.ok && noFactors.errors.some((e) => /0 factors/.test(e)));
  const long = validateBrief({ ...input, title: 'one two three four five six seven eight nine ten eleven twelve thirteen' }, { night: NIGHT, seed: null, idea });
  assert.ok(!long.ok && /13 words/.test(long.errors[0]!));
  const badFact = validateBrief({ ...input, facts: [{ claim: 'c', source_url: 'example.com' }] }, { night: NIGHT, seed: null, idea });
  assert.ok(!badFact.ok && /source_url/.test(badFact.errors[0]!));
  const noTools = validateBrief({ ...input, tools: [], hook: [' '] }, { night: NIGHT, seed: null, idea });
  assert.ok(!noTools.ok && noTools.errors.some((e) => /tools is empty/.test(e)) && noTools.errors.some((e) => /hook has an empty part/.test(e)));
  // The hook is every word on the first frame (G44): parts kept one per line; none when it has no words; never a bare string.
  const parts = validateBrief({ ...input, hook: ['Top line', '  Bottom   line '] }, { night: NIGHT, seed: null, idea });
  assert.ok(parts.ok && parts.value.hook === 'Top line\nBottom line');
  const wordless = validateBrief({ ...input, hook: [] }, { night: NIGHT, seed: null, idea });
  assert.ok(wordless.ok && wordless.value.hook === '');
  const asText = validateBrief({ ...input, hook: 'h' }, { night: NIGHT, seed: null, idea });
  assert.ok(!asText.ok && asText.errors.some((e) => /hook must be a list/.test(e)));
  const prose = validateBrief({ ...input, idea: 'What it says' }, { night: NIGHT, seed: null, idea });
  assert.ok(!prose.ok && prose.errors.some((e) => /"Point:"/.test(e)) && prose.errors.some((e) => /"Stance:"/.test(e)));
});

test('validateBrief: a claim is proved by a study its own searches returned; a brief with a card names its cover (G48, G49)', () => {
  const idea = (validateIdeas(stubIdeasInput(), { poolIds: new Set(['ig:A']), seeded: false }) as { ok: true; value: Idea[] }).value[0]!;
  const input = {
    title: 'A plain title',
    idea: 'Point: p\nWe say, in order:\n- a\nStance: s',
    format: 'photo',
    tools: [TOOL],
    borrowed_trick: 'x',
    cover: 'Theirs: the product as it is. Ours: our subject as it is.',
    hook: ['h'],
    cta: 'c',
    facts: [{ claim: 'c1', source_url: 'https://example.com/1' }],
    dropped_facts: [],
    for_the_maker: '',
    factors: stubFactorsInput(),
    stands: true,
  };
  const at = { night: NIGHT, seed: null, idea };
  const plain = validateBrief({ ...input, our_claim: '', proof: 0 }, at);
  assert.ok(plain.ok && plain.value.ourClaim === '' && plain.value.proof === 0 && plain.value.cover === input.cover);
  const study = { claim: 'A 2024 university study found x', source_url: 'https://www.example.org/study/?utm_source=feed' };
  const claimed = { ...input, facts: [...input.facts, study], our_claim: 'x helps', proof: 2 };
  const proved = validateBrief(claimed, { ...at, searched: new Set(['https://example.org/study']) });
  assert.ok(proved.ok && proved.value.ourClaim === 'x helps' && proved.value.proof === 2, 'the same page, whatever its www, slash or tracking tags');
  const unsearched = validateBrief(claimed, { ...at, searched: new Set(['https://example.org/other']) });
  assert.ok(!unsearched.ok && unsearched.errors.some((e) => /none of your web searches returned/.test(e)));
  assert.ok(!validateBrief(claimed, at).ok, 'no searches, no proof');
  const unproved = validateBrief({ ...claimed, proof: 0 }, at);
  assert.ok(unproved.ok && unproved.value.ourClaim === 'x helps' && unproved.value.proof === 0 && unproved.value.stands, 'no study fits: the claim stands without one, never forced (G56)');
  const noClaim = validateBrief({ ...input, proof: 1 }, at);
  assert.ok(!noClaim.ok && noClaim.errors.some((e) => /our_claim is empty/.test(e)));
  const past = validateBrief({ ...claimed, proof: 3 }, at);
  assert.ok(!past.ok && past.errors.some((e) => /has 2 facts/.test(e)));
  const half = validateBrief({ ...claimed, proof: 1.5 }, at);
  assert.ok(!half.ok && half.errors.some((e) => /not a whole number/.test(e)));
  const noCover = validateBrief({ ...input, cover: '' }, at);
  assert.ok(!noCover.ok && noCover.errors.some((e) => /cover is empty/.test(e)));
});

// ---------- working factors ----------

function factor(over: Record<string, unknown> = {}) {
  return { what: 'The punchline lands on the last slide', effect: 'You swipe to the end to get it', slide: 2, treatment: 'keep', why_leave: '', recognized: '', ...over };
}

function factorErrors(v: unknown, a: { hasCard: boolean; slides: number | null } = { hasCard: true, slides: 5 }) {
  const errors: string[] = [];
  const value = parseFactors(v, a, '', errors);
  return { errors, value };
}

test('parseFactors: snake_case maps to camelCase and a good list passes', () => {
  const { errors, value } = factorErrors([factor(), factor({ treatment: 'leave', why_leave: 'Their face is theirs', slide: 0 }), factor({ treatment: 'translate', recognized: 'Drake meme' })]);
  assert.deepEqual(errors, []);
  assert.deepEqual(value[1], { what: 'The punchline lands on the last slide', effect: 'You swipe to the end to get it', slide: 0, treatment: 'leave', whyLeave: 'Their face is theirs', recognized: '' });
  assert.equal(value[2]!.recognized, 'Drake meme');
  assert.deepEqual(factorErrors([], { hasCard: false, slides: null }).errors, []);
});

test('parseFactors: one failure per rule', () => {
  const has = (v: unknown, re: RegExp, a?: { hasCard: boolean; slides: number | null }) => {
    const { errors } = factorErrors(v, a);
    assert.ok(errors.some((e) => re.test(e)), `${re} not in ${JSON.stringify(errors)}`);
  };
  has(undefined, /factors is missing/);
  has([factor()], /1 factors; name 2 to 4/);
  has([factor(), factor(), factor(), factor(), factor()], /5 factors; name 2 to 4/);
  has([factor(), factor()], /no inspiring post; send an empty list/, { hasCard: false, slides: null });
  has([factor({ treatment: 'leave', why_leave: 'a' }), factor({ treatment: 'leave', why_leave: 'b' })], /every factor is leave/);
  has([factor(), factor({ treatment: 'leave' })], /why_leave needs one line/);
  has([factor(), factor({ why_leave: 'not ours' })], /why_leave is set on a factor we keep/);
  has([factor(), factor({ treatment: 'leave', why_leave: 'x', recognized: 'Drake meme' })], /recognized must be empty/);
  has([factor(), factor({ slide: 6 })], /slide 6 is past the post's last slide \(5\)/);
  has([factor(), factor({ slide: 1.5 })], /slide 1.5 is not a whole number/);
  has([factor(), factor({ slide: -1 })], /slide -1 is not a whole number/);
  has([factor(), factor({ what: ' ' })], /what is empty/);
  has([factor(), factor({ effect: Array.from({ length: 26 }, () => 'word').join(' ') })], /effect has 26 words/);
  has([factor(), factor({ treatment: 'borrow' })], /treatment "borrow" is not one of/);
  // an unknown slide count skips only the upper bound
  assert.deepEqual(factorErrors([factor(), factor({ slide: 40 })], { hasCard: true, slides: null }).errors, []);
});

test('validateIdeas: factors are checked against the card; a seeded idea has none', () => {
  const pool = new Set(['ig:A']);
  const missing = stubIdeasInput();
  delete (missing.ideas[0] as Record<string, unknown>).factors;
  const m = validateIdeas(missing, { poolIds: pool, seeded: false });
  assert.ok(!m.ok && m.errors.some((e) => /idea 1: factors is missing/.test(e)));
  const far = stubIdeasInput();
  (far.ideas[0]!.factors[1] as Record<string, unknown>).slide = 4;
  const short = validateIdeas(far, { poolIds: pool, seeded: false, slides: new Map([['ig:A', 3]]) });
  assert.ok(!short.ok && short.errors.some((e) => /idea 1: factor 2: slide 4 is past the post's last slide \(3\)/.test(e)), JSON.stringify(short));
  const seeded = validateIdeas(stubIdeasInput(3, ''), { poolIds: new Set(), seeded: true });
  assert.ok(seeded.ok && seeded.value.every((i) => i.factors.length === 0));
});

test('downscaleImage: a big slide comes back within CARD_IMAGE_MAX_EDGE; small or unreadable bytes pass unchanged', async () => {
  const big = new Uint8Array(await sharp({ create: { width: 3000, height: 1500, channels: 3, background: { r: 200, g: 120, b: 40 } } }).png().toBuffer());
  const out = await downscaleImage(big);
  const meta = await sharp(Buffer.from(out)).metadata();
  assert.equal(Math.max(meta.width ?? 0, meta.height ?? 0), CARD_IMAGE_MAX_EDGE);
  assert.equal(meta.format, 'jpeg');
  const small = new Uint8Array(await sharp({ create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer());
  assert.equal(await downscaleImage(small), small);
  assert.equal(await downscaleImage(PNG), PNG);
});

// ---------- client tools ----------

test('open_card: whole card + every slide up to MAX_IMAGES_PER_CARD from rootDir/runDir; unknown id and the open limit are errors', async () => {
  const read: string[] = [];
  const files = ['a-0.png', 'a-1.png', 'bad.png', ...Array.from({ length: MAX_IMAGES_PER_CARD }, (_, i) => `a-${i + 3}.png`)];
  const pool = ['ig:A', 'ig:B', 'ig:C', 'ig:D', 'ig:E', 'ig:F'].map((id) => poolCard(id, id === 'ig:A' ? files : [`${id}.png`]));
  const tools = makeClientTools({
    pool,
    sources: stubIdeatorSources(),
    rootDir: '/repo',
    readImage: async (file) => {
      read.push(file);
      if (file.endsWith('bad.png')) throw new Error('missing');
      return PNG;
    },
  });
  const first = await tools.run('open_card', { post_id: 'ig:A' });
  assert.equal(first.isError, false);
  const content = first.content as unknown as Array<Record<string, unknown>>;
  assert.equal(content[0]!.type, 'text');
  assert.match(String(content[0]!.text), /Card ig:A[\s\S]*Borrow, how:[\s\S]*Caption: You have been using ChatGPT wrong/);
  assert.match(String(content[0]!.text), /Image 3 of the post could not be read/);
  assert.equal(content.filter((b) => b.type === 'image').length, MAX_IMAGES_PER_CARD - 1);
  assert.deepEqual(read, files.slice(0, MAX_IMAGES_PER_CARD).map((f) => path.join('/repo', 'runs/ig:A', f)));

  const unknown = await tools.run('open_card', { post_id: 'ig:NOPE' });
  assert.equal(unknown.isError, true);
  assert.equal(unknown.content, "No card ig:NOPE in tonight's pool.");

  for (const id of ['ig:B', 'ig:C', 'ig:D', 'ig:E']) assert.equal((await tools.run('open_card', { post_id: id })).isError, false);
  assert.equal(tools.opened.length, MAX_OPEN_CARDS);
  const over = await tools.run('open_card', { post_id: 'ig:F' });
  assert.equal(over.isError, true);
  assert.match(String(over.content), /opened 5 cards/);
  assert.equal((await tools.run('open_card', { post_id: 'ig:A' })).isError, false); // re-opening costs nothing
});

test('hub_lookup: limit clamped, empty query is null, row lines, "No rows.", and a failed lookup is an error result', async () => {
  const asked: Array<[string, string | null, number]> = [];
  const tools = makeClientTools({
    pool: [],
    rootDir: '/repo',
    sources: {
      pillarTitles: async () => [],
      hubLookup: async (source, query, limit) => {
        asked.push([source, query, limit]);
        if (source === 'drama') throw new Error('no explainers handle');
        if (source === 'events') return [];
        return [
          { title: 'T1', detail: 'D1', date: '2026-12-01T10:00:00Z', url: 'https://example.com/1' },
          { title: 'T2', detail: '', date: null, url: null },
        ];
      },
    },
  });
  const r = await tools.run('hub_lookup', { source: 'news', query: '  ', limit: 99 });
  assert.equal(r.isError, false);
  assert.equal(r.content, '- T1 — D1 (2026-12-01) https://example.com/1\n- T2');
  assert.deepEqual(asked[0], ['news', null, 15]);
  await tools.run('hub_lookup', { source: 'trivia', query: 'gpt', limit: 0 });
  assert.deepEqual(asked[1], ['trivia', 'gpt', 1]);
  assert.equal((await tools.run('hub_lookup', { source: 'events', query: '', limit: 5 })).content, 'No rows.');
  const failed = await tools.run('hub_lookup', { source: 'drama', query: '', limit: 5 });
  assert.equal(failed.isError, true);
  assert.equal(failed.content, 'Lookup failed: no explainers handle');
  assert.equal((await tools.run('nope', {})).isError, true);
  assert.equal(hubRowLine({ title: 'A', detail: 'B', date: null, url: 'https://x.y' }), '- A — B https://x.y');
});

// ---------- stub and live sources ----------

test('stub: pool ids are read back from the brainstorm user message', () => {
  const text = "# Tonight's pool (2 cards)\n\n★ ig:A · carousel · trick: x · worked: y\nig:B · photo · trick: x · worked: y\n\n# Don't copy\n\nig:Z · photo · trick: x";
  assert.deepEqual(poolIdsFromUser(text), ['ig:A', 'ig:B']);
});

test('hub-live.ts holds no write keywords', async () => {
  const source = await readFile(path.join(process.cwd(), 'lib/wild-card/ideator/hub-live.ts'), 'utf8');
  assert.doesNotMatch(source, /\b(INSERT|UPDATE|DELETE|SET|CREATE|ALTER|DROP|TRUNCATE)\b/);
  assert.match(source, /SELECT/);
});
