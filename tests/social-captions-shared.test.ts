import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CAPTION_EMOJI_MAX, countEmoji } from '@/lib/social/captions/emoji';
import { CAPTION_VERSION as EXPLAINER_CAPTION_VERSION } from '@/lib/explainers/caption';
import { LFD_CAPTION_VERSION } from '@/lib/lfd/caption-lines';
import * as heliosContext from '@/lib/social/captions/helios-context';
import { HELIOS_CONTEXT, HELIOS_NAME } from '@/lib/social/captions/helios-context';

test('HELIOS_CONTEXT names the four readers and excludes training', () => {
  for (const re of [/forward-deployed/, /agentic marketing and sales/, /Founder/, /Operator/, /Technical lead/]) assert.match(HELIOS_CONTEXT, re);
  assert.doesNotMatch(HELIOS_CONTEXT, /train|upskill/i);
});

test('caption voice (2026-12-13): CAPTION_SHARED_RULES is gone; HELIOS_CONTEXT feeds only the Fact-checker', async () => {
  assert.ok(!('CAPTION_SHARED_RULES' in heliosContext));
  const { COPY_SKILL } = await import('@/lib/reels/copy/skill');
  const { copyStaticSystem } = await import('@/lib/reels/copy/assemble');
  const { captionerSystem } = await import('@/lib/social/captioner/prompt');
  const { FACTCHECK_SYSTEM } = await import('@/lib/social/factcheck/prompt');
  const { readHeliosVoice } = await import('@/lib/social/voice/voice');
  assert.ok(FACTCHECK_SYSTEM.includes(HELIOS_CONTEXT));
  for (const [name, text] of Object.entries({ COPY_SKILL, reels: copyStaticSystem(), carousels: captionerSystem() })) {
    assert.ok(!text.includes(HELIOS_CONTEXT), name);
    assert.doesNotMatch(text, /recent closing|include_build_line|builder_read/i, name);
  }
  assert.ok(copyStaticSystem().startsWith(readHeliosVoice()));
  assert.ok(captionerSystem().includes(readHeliosVoice()));
});

test('caption emoji counter', () => {
  assert.equal(CAPTION_EMOJI_MAX, 2);
  assert.equal(countEmoji('No emoji here.'), 0);
  assert.equal(countEmoji('🚀 Launch. Which would you pick? 👇'), 2);
  assert.equal(countEmoji('👩‍💻 one joined emoji, ❤️ one with a selector, 👍🏽 one with a skin tone'), 3);
});

test('HELIOS_NAME: one case-sensitive brand check for every caption type', () => {
  assert.equal(HELIOS_NAME.source, '\\bHelios\\b');
  assert.equal(HELIOS_NAME.flags, '', 'case-sensitive and stateless (no g flag)');
  assert.ok(HELIOS_NAME.test('At Helios we build.'));
  assert.ok(!HELIOS_NAME.test('at helios we build.'));
  assert.ok(!HELIOS_NAME.test('the heliosphere'));
});

test('prompt registries name the caption versions in code', () => {
  const explainers = readFileSync('planning/Explainer Reels/DECISIONS.md', 'utf8');
  const current = explainers.split('\n').find((l) => l.startsWith('| Post caption | `lib/explainers/caption.ts`'));
  assert.ok(current?.includes(`\`${EXPLAINER_CAPTION_VERSION}\``), current);
  const lfd = readFileSync('docs/superpowers/specs/2026-10-13-last-few-days-design.md', 'utf8');
  assert.match(lfd, new RegExp(`\\| Caption \\| \`lib/lfd/caption-lines\\.ts\` \\| \`${LFD_CAPTION_VERSION}\` \\|`));
});

test('copy fix: Reels keep paragraphs to one or two sentences and cut secondary facts; Explainers v15 writes short lines', async () => {
  const { CAPTION_INSTRUCTIONS } = await import('@/lib/explainers/caption');
  const { COPY_SKILL } = await import('@/lib/reels/copy/skill');
  assert.match(COPY_SKILL, /one or two sentences/);
  assert.match(COPY_SKILL, /[Cc]ut (a|the) secondary (fact|detail)|cut secondary (facts|details)/);
  // Explainers caption v15 (2026-11-28) writes a prompt for the viewer's AI, not paragraphs: short sentences, one part per line.
  assert.match(CAPTION_INSTRUCTIONS, /short sentences, one part per line/);
});

test('lfd-caption-v4: one emoji per recap line, recaps carry none, and code owns the hook and the Helios line', async () => {
  const { LFD_CAPTION_INSTRUCTIONS } = await import('@/lib/lfd/caption-lines');
  assert.match(LFD_CAPTION_INSTRUCTIONS, /emoji: one emoji that fits that story/);
  assert.match(LFD_CAPTION_INSTRUCTIONS, /has no emoji/);
  assert.match(LFD_CAPTION_INSTRUCTIONS, /Code writes everything around them/);
  assert.ok(!LFD_CAPTION_INSTRUCTIONS.includes(HELIOS_CONTEXT), 'LFD no longer carries the Helios context');
});
