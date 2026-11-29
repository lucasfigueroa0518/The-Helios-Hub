/**
 * The opener off (settings opener_on false, 2026-11-28; inactive, never deleted): BRIEF.md says Off, the skeleton
 * starts at frame 2, the lint takes frames 2–8 with their beats, and nothing draws an opener or its sounds.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { briefOpenerVoice, lintStoryboard, noOpenerFrame } from '../explainers/lint/lint-storyboard.mjs';
import { briefMarkdown, OFF_OPENER_BRIEF, skeletonWithoutOpener } from '@/lib/explainers/render/workspace';
import { DEFAULT_SETTINGS } from '@/lib/explainers/settings';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const TOPIC = { title: 'Webhooks', scope: 'Explain webhooks.', source_url: null, source_text: null, term: 'webhook' };
const withoutFrameOne = (sb: string) => sb.replace(/^## Frame 1\b[\s\S]*?(?=^## Frame 2\b)/m, '');

test('the opener is off by default, and BRIEF.md says Off', () => {
  assert.equal(DEFAULT_SETTINGS.opener_on, false);
  const off = briefMarkdown(TOPIC as never, null, null, { openerOn: false });
  assert.ok(off.includes(OFF_OPENER_BRIEF));
  assert.equal(briefOpenerVoice(off), 'off');
  assert.equal(briefOpenerVoice(briefMarkdown(TOPIC as never, null, null, { openerOn: true })), 'silent', 'on keeps the silent opener');
});

test('the skeleton without the opener starts at frame 2 and keeps every other frame', () => {
  const skeleton = read('explainers/recipe/storyboard-skeleton.md');
  const off = skeletonWithoutOpener(skeleton);
  assert.doesNotMatch(off, /^## Frame 1\b/m);
  for (const n of [2, 3, 4, 5, 6, 7, 8]) assert.match(off, new RegExp(`^## Frame ${n}\\b`, 'm'));
});

test('the lint takes frames 2–8 with their own beats when the opener is off', () => {
  const good = read('explainers/lint/fixtures/good/STORYBOARD.md');
  const brief = briefMarkdown(TOPIC as never, null, null, { openerOn: false });
  const sb = withoutFrameOne(good);
  assert.equal(noOpenerFrame(brief, [{ number: 2 }]), true);
  const on = lintStoryboard({ storyboard: good }).violations.map((v: { rule: string }) => v.rule);
  const off = lintStoryboard({ storyboard: sb, brief }).violations as { rule: string; severity: string }[];
  assert.ok(!off.some((v) => v.rule === 'frame_count'), 'seven frames is the full sheet without the opener');
  assert.ok(!off.some((v) => v.rule === 'beat_type'), 'frame 2 is still the quick definition');
  assert.ok(!off.some((v) => v.rule.startsWith('opener')));
  // Without the brief marker, a storyboard that starts at frame 2 still reads as opener-off.
  assert.ok(!lintStoryboard({ storyboard: sb }).violations.some((v: { rule: string }) => v.rule === 'frame_count'));
  assert.ok(!on.includes('frame_count'));
});

test('with no frame 1, no opener is drawn and no opener sound is placed', async () => {
  const O: any = await import('../explainers/world-kit/openers/sound.mjs');
  const S: any = await import('../explainers/world-kit/opener-sfx.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opener-off-'));
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'STORYBOARD.md'), withoutFrameOne(read('explainers/lint/fixtures/good/STORYBOARD.md')));
  assert.equal(O.ensureOpener(root), null);
  assert.equal(fs.existsSync(path.join(root, 'assets', 'opener.json')), false);
  const placed = S.placeOpenerSfx(root);
  assert.equal(placed.ok, true);
  assert.deepEqual(placed.sfx, []);
});
