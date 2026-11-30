/**
 * The slot ring on Field Notes (planning/Social Hub/2026-11-28-slotting, CONTRACT.md Acceptance), offline: pure selector
 * and stub queries, no model, no web_search, no database.
 *
 *  - selectTips orders tips with the ring (ringForNight): pins, drags at their key, score; the multi-tip post rules run
 *    after it (contract rule 5). A tip is never made content on its own, so `made` is false and ties keep the given
 *    order (newest publish date first, as before).
 *  - Evergreen: an eligible tip competes whatever its age inside its own expiry rule.
 *  - A made post waiting on its date (in review, unapproved) is not made again: its day counts as filled for the clock,
 *    and its tips (drafted) are never selectable for another post.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { fieldNotesTarget } from '@/lib/field-notes/clock';
import { selectTips, type SelectInput } from '@/lib/field-notes/sources/select';
import type { TipCandidate } from '@/lib/field-notes/sources/candidate';
import { fieldNotesFilledDates, listSelectableTips } from '@/lib/field-notes/store';
import { nightQueue } from '@/lib/social-hub/queue';
import { ringRule } from '@/lib/social-hub/ring';

const NOW = new Date('2026-11-28T07:00:00Z');
const cand = (id: string, score: number, publishedAt = '2026-11-01T00:00:00Z'): SelectInput['scored'][number] => ({
  id,
  candidate: { sourceUrl: `https://docs.example.com/${id}`, sourceKind: 'docs', sourceLabel: id, publishedAt, item: {} as TipCandidate['item'], untrustedContent: `${id} subject\n\nhow it works` },
  score, answers: {}, usd: 0, questionSetVersion: '', leaf: null, want: null, tier: null, purposes: [], fresh: null,
}) as never;
const pick = (scored: SelectInput['scored'], input: Partial<SelectInput>, n: number) =>
  selectTips({ scored, now: NOW, tipExpiryDays: 30, ...input }, n).map((s) => s.candidate.sourceLabel).join('');

test('Field Notes is evergreen in the ring', () => {
  assert.equal(ringRule('field_notes').freshness, 'evergreen');
});

test('selectTips: the ring order (score; pins in the order pinned; a drag at its key; archived gone)', () => {
  const scored = [cand('a', 0.9), cand('b', 0.8), cand('c', 0.7), cand('d', 0.6), cand('e', 0.5)];
  assert.equal(pick(scored, {}, 3), 'abc', 'by score');
  const queue = nightQueue([
    { ideaId: 'e', kind: 'pin' },
    { ideaId: 'd', kind: 'place', sortKey: 0.85 },
    { ideaId: 'a', kind: 'archive' },
  ]);
  assert.equal(pick(scored, { queue }, 4), 'edbc');
});

test('selectTips: equal scores keep the newest publish date first (no tip is made content, so no made tie-break)', () => {
  const scored = [cand('old', 0.7, '2026-10-01T00:00:00Z'), cand('new', 0.7, '2026-11-20T00:00:00Z')];
  assert.equal(pick(scored, {}, 2), 'newold');
});

test('selectTips: a pinned tip leads even when it scores lowest, and the post rules still run after the ring', () => {
  const scored = [cand('a', 0.9), cand('b', 0.8), cand('z', 0.1)];
  assert.equal(pick(scored, { queue: nightQueue([{ ideaId: 'z', kind: 'pin' }]) }, 2), 'za');
  // The AI gate's 0 is the post's own rule: never on a post, pinned or not.
  assert.equal(pick([cand('a', 0.9), cand('n', 0)], { queue: nightQueue([{ ideaId: 'n', kind: 'pin' }]) }, 2), 'a');
});

test('an unapproved made post waiting on its date fills that date: the clock makes no second post for it', async () => {
  const seen: string[] = [];
  const q = (async (text: string) => (seen.push(text), { rows: [{ d: '2026-11-30' }] })) as never;
  const filled = await fieldNotesFilledDates(q, ['2026-11-28', '2026-11-29', '2026-11-30']);
  assert.match(seen[0]!, /field_notes\.posts p WHERE ny_date = ANY\(\$1::date\[\]\) AND status IN \('review', 'published'\)/, 'a post in review counts');
  assert.equal(fieldNotesTarget('2026-11-28', (d) => d === '2026-11-30', filled), null, 'its day is filled');
  assert.equal(fieldNotesTarget('2026-11-28', (d) => d === '2026-11-29' || d === '2026-11-30', filled), '2026-11-29', 'the next date is made instead (one post a day)');
});

test('the tips on a made post are never selectable for another post (only waiting candidates are)', async () => {
  const seen: string[] = [];
  const q = (async (text: string) => (seen.push(text), { rows: [] })) as never;
  await listSelectableTips(q);
  assert.match(seen[0]!, /status = 'candidate'/);
});
