/**
 * The eight prompt-audit fixes (planning/Real or AI/prompt-audit-2026-12-13.md), offline: wording only, no model calls.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { AI_IMAGE_SUFFIX, EYE_LEVEL_LINE, aiImageSuffix } from '@/lib/stories/roa/generate';
import { TRAP_TEXT } from '@/lib/stories/roa/map';
import { ROA_SEED, ROA_WRITE } from '@/lib/stories/roa/prompts';
import { ROA_SCREEN } from '@/lib/stories/roa/questions';

const rule = (n: number) => ROA_WRITE.system.split('\n').find((l) => l.startsWith(`${n}. `)) ?? '';

test('versions bumped', () => {
  assert.equal(ROA_WRITE.id, 'roa-write@6');
  assert.equal(ROA_SEED.id, 'roa-seed@4');
  assert.equal(ROA_SCREEN.version, 'roa-screen@5');
});

test('#1 #3 rule 7 drops "outdoors" and lets a place be the subject; hard parts kept', () => {
  assert.doesNotMatch(rule(7), /outdoors|one clear subject/);
  assert.match(rule(7), /a clear scene or subject/);
  assert.match(rule(7), /No dark or night scenes/);
  assert.match(rule(9), /outdoor scenes only/, 'everyday stays outdoor');
});

test('#2 the staged/impossible aim is scoped to too_perfect and impossible', () => {
  assert.match(ROA_WRITE.system, /For the too_perfect and impossible traps, aim the search words at scenes where reality looks staged/);
});

test('#3 the screen asks for a clear scene or subject', () => {
  const q = JSON.stringify(ROA_SCREEN.questions.clear_subject);
  assert.match(q, /a clear scene or subject a viewer takes in at a glance/);
  assert.doesNotMatch(q, /one clear subject/);
});

test('#4 eye-level line rides on ground scenes, not space; the no-border line on all', () => {
  assert.equal(aiImageSuffix('space'), AI_IMAGE_SUFFIX);
  assert.equal(aiImageSuffix('parks_gardens'), EYE_LEVEL_LINE + AI_IMAGE_SUFFIX);
  assert.doesNotMatch(AI_IMAGE_SUFFIX, /eye level/);
});

test('#5 modern camera, not "of its time"', () => {
  assert.doesNotMatch(ROA_WRITE.system, /of its time/);
  assert.match(ROA_WRITE.system, /taken with a modern phone or camera/);
});

test('#6 amateur trap is an ordinary everyday phone photo', () => {
  assert.doesNotMatch(TRAP_TEXT.amateur, /hobbyist|chose to capture/);
  assert.match(TRAP_TEXT.amateur, /ordinary, good phone photo of an everyday place/);
});

test('#7 a twin prompt adds nothing its search words cannot promise', () => {
  assert.match(rule(3), /write the twin's search words first, then an AI prompt for the scene those words name/);
});

test('#8 short real days prefer everyday and common scenes', () => {
  assert.match(ROA_WRITE.system, /On such days prefer the everyday trap/);
});
