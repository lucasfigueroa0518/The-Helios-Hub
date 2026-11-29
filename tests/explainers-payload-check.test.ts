import assert from 'node:assert/strict';
import test from 'node:test';

import { checkPayloadLength, payloadLengthFault } from '@/lib/explainers/ideas/evaluate';
import { PAYLOAD_MAX_WORDS, PAYLOAD_REWRITER_INSTRUCTIONS, PAYLOAD_RULE, payloadRewriterUserMessage } from '@/lib/explainers/ideas/generator';

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

const topic = (payload: string) =>
  ({
    id: 't1',
    title: 'What is inference?',
    scope: 'Explain inference.',
    term: 'inference',
    lesson_payload: payload,
    lesson_altitude: 'unfamiliar',
    lesson_map: null,
  }) as never as { lesson_payload: string; lesson_altitude: string };

function deps() {
  const rewrites: Record<string, unknown>[] = [];
  return {
    rewrites,
    deps: {
      db: { query: async () => ({ rows: [], rowCount: 0 }) },
      jev: { ask: async () => assert.fail('the word cap asks no model') },
      settings: { idea_model: 'claude-sonnet-5-5', mode: 'development' },
      themeBrief: 'brief',
      ideaModel: {
        rewritePayload: async (request: Record<string, unknown>) => {
          rewrites.push(request);
          return { payload: 'One claim and why it matters.', usage: { input_tokens: 10, output_tokens: 5 }, model: 'claude-sonnet-5-5' };
        },
      },
    } as never,
  };
}

test('the payload cap is 45 words, stated in the one PAYLOAD_RULE every writer shares (Lucas, 2026-11-28)', () => {
  assert.equal(PAYLOAD_MAX_WORDS, 45);
  assert.match(PAYLOAD_RULE, / It is 45 words or fewer\.$/);
});

test('a payload over the cap is rewritten once, at the same altitude, with the fault named; no model is asked', async () => {
  const t = topic(words(46));
  const d = deps();
  assert.equal(await checkPayloadLength(d.deps, t as never), true);
  assert.equal(d.rewrites.length, 1);
  assert.equal(d.rewrites[0].fault, payloadLengthFault(46));
  assert.match(String(d.rewrites[0].fault), /it is 46 words, over the 45-word cap/);
  assert.equal(d.rewrites[0].altitude, 'unfamiliar');
  assert.equal(t.lesson_payload, 'One claim and why it matters.');
});

test('a payload at the cap stays', async () => {
  const t = topic(words(45));
  const d = deps();
  assert.equal(await checkPayloadLength(d.deps, t as never), false);
  assert.equal(d.rewrites.length, 0);
});

test('the rewriter is told the fault and the altitude to write for (payload-rewriter-v7)', () => {
  const msg = payloadRewriterUserMessage({ title: 'T', scope: 'S', term: 'X', altitude: 'familiar', payload: 'P', mapPosition: null, fault: 'F' });
  assert.match(msg, /\nPrevious payload: P\nFault: F\nAltitude: familiar$/);
  assert.match(PAYLOAD_REWRITER_INSTRUCTIONS, /A check found a fault in the frame's payload; the user message names the fault and the altitude to write for\./);
});

