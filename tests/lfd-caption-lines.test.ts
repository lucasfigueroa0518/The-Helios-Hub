// tests/lfd-caption-lines.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import {
  checkLfdCaptionLines,
  LFD_CAPTION_INSTRUCTIONS,
  LFD_CAPTION_MODEL,
  LFD_CAPTION_VERSION,
  lfdCaptionSystem,
  writeLfdCaptionLines,
} from '@/lib/lfd/caption-lines';
import type { Ready } from '@/lib/lfd/types';
import { readHeliosVoice } from '@/lib/social/voice/voice';

const ready = (i: number): Ready => ({
  pick: { key: `k${i}`, refs: [`r${i}`], origin: 'reels', headline: `H${i}`, sourceName: `Outlet ${i}`, url: `https://o${i}.com/a`, body: '', publishedAt: null, net: 1, blockbuster: 0, firstSeen: null, alsoFrom: [], major: null, builder: null, eventDate: null, lane: 'rundown' },
  copy: { key: `k${i}`, setup: '', headline: `Story ${i} Just Dropped`, highlight: '', names: [], body: `Body ${i} sentence one. Two`, photo: { kind: 'logo', query: 'q', subjects: [], alts: [] } },
  photo: { src: `https://img/${i}.jpg`, credit: `Credit ${i}`, kind: 'scene' },
});

const VALID = {
  recaps: [
    { emoji: '🧺', recap: 'A robot folded a full load of laundry on its own this week.' },
    { emoji: '🤖', recap: 'Anthropic also put out a new Claude model.' },
  ],
};
const recap = (i: number, patch: Record<string, string>) => ({ recaps: VALID.recaps.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

function stub(reply: unknown | Error, opts: { noUsage?: boolean } = {}) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const create = async (p: Anthropic.MessageCreateParamsNonStreaming) => {
    calls.push(p);
    if (reply instanceof Error) throw reply;
    return {
      id: 'm', type: 'message', role: 'assistant', model: LFD_CAPTION_MODEL, stop_reason: 'end_turn', stop_sequence: null,
      ...(opts.noUsage ? {} : { usage: { input_tokens: 2000, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 3000 } }),
      content: [{ type: 'text', text: JSON.stringify(reply) }],
    } as unknown as Anthropic.Message;
  };
  return { create, calls };
}

const two = [0, 1].map(ready);

test('valid recaps pass through: one emoji and one line per story', async () => {
  const s = stub(VALID);
  const res = await writeLfdCaptionLines(two, s.create);
  assert.deepEqual(res.lines, VALID);
  assert.ok(res.costUsd > 0, 'the call is priced');
  assert.equal(s.calls.length, 1);
});

test('recaps are trimmed and inner whitespace collapses', () => {
  const lines = checkLfdCaptionLines(recap(0, { emoji: ' 🧺 ', recap: '  Line one\n spans.  ' }), 2);
  assert.deepEqual(lines.recaps[0], { emoji: '🧺', recap: 'Line one spans.' });
});

test('a recap count that differs from the story count gives null', async () => {
  const res = await writeLfdCaptionLines([0, 1, 2].map(ready), stub(VALID).create);
  assert.equal(res.lines, null);
  assert.match(res.reason ?? '', /2 recaps for 3 stories/);
  assert.ok(res.costUsd > 0, 'a rejected reply still cost money');
  assert.doesNotThrow(() => checkLfdCaptionLines(VALID), 'no story count: no count check');
});

test('the emoji field must be exactly one emoji', () => {
  for (const emoji of ['', '🧺🔥', 'x', '🧺 a']) assert.throws(() => checkLfdCaptionLines(recap(0, { emoji }), 2), /exactly one emoji/, emoji);
  assert.doesNotThrow(() => checkLfdCaptionLines(recap(0, { emoji: '❤️' }), 2), 'a variation selector is still one emoji');
  assert.doesNotThrow(() => checkLfdCaptionLines(recap(0, { emoji: '👩‍💻' }), 2), 'a ZWJ sequence is still one emoji');
});

test('two recaps may not share an emoji', () => {
  assert.throws(() => checkLfdCaptionLines(recap(1, { emoji: '🧺' }), 2), /share an emoji/);
});

test('a recap with an emoji, Helios, a dash, a link or a hashtag gives null', () => {
  assert.throws(() => checkLfdCaptionLines(recap(0, { recap: 'Laundry robot 🔥 arrived.' }), 2), /has an emoji/);
  assert.throws(() => checkLfdCaptionLines(recap(0, { recap: 'Helios saw a laundry robot.' }), 2), /names Helios/);
  assert.throws(() => checkLfdCaptionLines(recap(0, { recap: 'A robot — folding laundry.' }), 2), /dash/);
  assert.throws(() => checkLfdCaptionLines(recap(0, { recap: 'From 2024–2026.' }), 2), /dash/);
  assert.throws(() => checkLfdCaptionLines(recap(0, { recap: 'See https://x.com now.' }), 2), /link or hashtag/);
  assert.throws(() => checkLfdCaptionLines(recap(0, { recap: 'A #robot folded laundry.' }), 2), /link or hashtag/);
});

test('an empty recap or a malformed reply gives null', async () => {
  assert.equal((await writeLfdCaptionLines(two, stub(recap(0, { recap: '  ' })).create)).lines, null);
  assert.equal((await writeLfdCaptionLines([ready(0)], stub({ recaps: [] }).create)).lines, null);
  assert.equal((await writeLfdCaptionLines([ready(0)], stub({ opener: 'Swipe' }).create)).lines, null);
  assert.equal((await writeLfdCaptionLines([ready(0)], stub('not an object').create)).lines, null);
});

test('create throws gives null', async () => {
  const res = await writeLfdCaptionLines([ready(0)], stub(new Error('budget')).create);
  assert.equal(res.lines, null);
  assert.equal(res.costUsd, 0);
  assert.match(res.reason ?? '', /budget/);
});

test('system is the cached voice + instructions; the stories are in the user message', async () => {
  const s = stub(VALID);
  await writeLfdCaptionLines(two, s.create);
  const p = s.calls[0]! as Anthropic.MessageCreateParamsNonStreaming & { output_config?: { effort?: string; format?: { type: string; schema: { required: string[] } } } };
  assert.equal(p.model, 'claude-sonnet-5-5');
  assert.equal(p.output_config?.effort, 'low');
  assert.equal(p.output_config?.format?.type, 'json_schema');
  assert.deepEqual(p.output_config?.format?.schema.required, ['recaps']);
  const system = p.system as Array<{ text: string; cache_control?: unknown }>;
  assert.equal(system.length, 1);
  assert.ok(system[0]!.cache_control, 'the system prefix carries the cache breakpoint');
  assert.equal(system[0]!.text, lfdCaptionSystem());
  assert.ok(system[0]!.text.startsWith(readHeliosVoice()), 'the shared voice leads the prefix');
  assert.ok(system[0]!.text.includes(LFD_CAPTION_INSTRUCTIONS));
  assert.ok(system[0]!.text.includes(LFD_CAPTION_VERSION));
  assert.ok(!system[0]!.text.includes('Story 0 Just Dropped'), 'stories stay out of the cached prefix');
  const user = String(p.messages[0]!.content);
  assert.match(user, /Story 0 Just Dropped/);
  assert.match(user, /Body 1 sentence one/);
});

test('the instructions are plain product copy: no em dashes', () => {
  assert.doesNotMatch(LFD_CAPTION_INSTRUCTIONS, /—/);
});

test('a reply with no usage never throws: the recaps still come back, priced at 0', async () => {
  const res = await writeLfdCaptionLines(two, stub(VALID, { noUsage: true }).create);
  assert.ok(res.lines, res.reason);
  assert.ok(Number.isFinite(res.costUsd));
  const bad = await writeLfdCaptionLines(two, stub(recap(0, { recap: 'Helios says hi.' }), { noUsage: true }).create);
  assert.equal(bad.lines, null);
});

test('lfd-caption-v4 (2026-11-28): the model writes only emoji recaps; no opener, question or Helios line', () => {
  assert.equal(LFD_CAPTION_VERSION, 'lfd-caption-v4');
  assert.match(LFD_CAPTION_INSTRUCTIONS, /exactly one entry per story/);
  assert.doesNotMatch(LFD_CAPTION_INSTRUCTIONS, /opener|question/i);
});
