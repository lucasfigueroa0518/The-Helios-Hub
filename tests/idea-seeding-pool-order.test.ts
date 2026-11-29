/**
 * Where a Text on Screen seed (an idea marked `yours`, no video yet) lands on the pool page: by score among every idea,
 * made or not (slot ring S1/S4, Tommy 2026-11-28: made ideas and the last run's picks no longer lead), and never cut by
 * the 30-idea cap. Offline; real poolList.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { HubIdea } from '@/lib/social-hub/types';
import { poolList } from '@/lib/social-hub/views/pools';

const idea = (id: string, over: Partial<HubIdea> = {}): HubIdea => ({
  id: `reels:idea:${id}`, vertical: 'reels', title: id, score: 3, scoreLabel: 'Net', breakdown: null, state: 'idea_only',
  hasContent: false, versionCount: 0, generatedAt: null, createdAt: null, detail: null, ...over,
} as HubIdea);

const plain = Array.from({ length: 36 }, (_, n) => idea(`plain-${String(n).padStart(2, '0')}`, { score: 4 - n * 0.02 }));
const made = idea('made', { score: 1, state: 'content_ready', hasContent: true, generatedAt: '2026-11-01T10:00:00Z' });
const pick = { ...idea('pick', { score: 2 }), runPick: 0 } as HubIdea;

test('a seed lands by score among made and unmade ideas, and is never cut by the cap', () => {
  const high = idea('seed-high', { score: 3.16, yours: true });
  const low = idea('seed-low', { score: 2.77, yours: true });
  const titles = poolList([...plain, made, pick, high, low], 'reels', 'open').map((i) => i.title);
  assert.equal(titles[0], 'plain-00', 'the best score leads; a made idea or a last-run pick does not jump ahead');
  assert.ok(titles.indexOf('seed-high') < titles.indexOf('seed-low'), 'seeds keep score order');
  assert.ok(titles.indexOf('seed-high') < titles.indexOf('made'), 'a higher-scoring seed is ahead of a low-scoring made idea');
  assert.ok(titles.includes('seed-low'), 'a low-scoring seed below the 30 line is kept (yours is never cut)');
  assert.ok(titles.includes('made'), 'a made idea below the 30 line is kept (made is never cut)');
  assert.ok(!titles.includes('pick'), 'a last-run pick below the line is cut like any plain idea');
});

test('a plain idea with the same score below the 30 line IS cut; only yours is kept', () => {
  const low = { ...idea('same-score', { score: 2.77 }) };
  const titles = poolList([...plain, made, pick, low], 'reels', 'open').map((i) => i.title);
  assert.ok(!titles.includes('same-score'));
});
