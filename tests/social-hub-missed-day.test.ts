/**
 * A made post shows on the day it was meant to go out (Tommy 2026-12-04). A Field Notes post made on Dec 1 was
 * booked for Fri Dec 4; at its slot the publisher's sweep (not Live) cancelled the booking `slot-passed`, and
 * Today then read "Not made yet" while the finished post sat in review out of sight. Offline, no model calls.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { fieldNotesPosts } from '@/lib/social-hub/adapters/field-notes';
import type { FieldNotesPostRow, FieldNotesRead, FieldNotesScheduleRow } from '@/lib/social-hub/queries/field-notes';
import { cardTimeLine } from '@/lib/social-hub/views/card-time';
import { quotaCandidates } from '@/lib/social-hub/views/day-rank';

const POST = 'b9dcbc8a-08c5-4923-bdaf-0b75b1262450';
/** Fri 2026-12-04, 11:30 AM New York: after the 10:12 slot passed. */
const FRI = new Date('2026-12-04T16:30:00Z');

const row: FieldNotesPostRow = {
  post_id: POST, run_id: null as unknown as string, tip_id: null, tip_ids: [], tips: [], seq: 7, slug: 'field-notes-2026-12-01',
  ny_date: '2026-12-01', status: 'review', caption: 'How to try', created_at: '2026-12-01T07:02:36Z', updated_at: '2026-12-01T07:02:36Z',
  published_at: null, approved_by: null, subject: 'Open source tools', branch: null, source_url: null, source_label: null,
  render: { slides: [{ kind: 'cover', headline: 'Six tools', body: null }] }, render_version: 1, slide_count: 6, has_slide_objects: true,
  fit_problems: [], render_problems: [],
};

const booking = (ny: string, publishAt: string, status: string, error: string | null, id: string): FieldNotesScheduleRow => ({
  schedule_id: id, post_id: POST, ny_date: ny, slot: 't0600', publish_at: publishAt, status, source: 'auto', error, approved_at: null,
});

const read = (schedules: FieldNotesScheduleRow[]) => ({
  posts: [row], attempts: [], schedules, insights: [], tips: [], latestRun: null, requireApproval: true, publishingLive: false,
}) as unknown as FieldNotesRead;

const S1 = '0dbb74a1-225a-49e7-ae56-6f12b1a4c24b';
const S0 = '1dbb74a1-225a-49e7-ae56-6f12b1a4c24b';

test('a made post whose slot today passed in Approval still has today’s card, and says the slot passed', () => {
  const posts = fieldNotesPosts(read([
    booking('2026-12-02', '2026-12-02T19:30:00Z', 'cancelled', 'slot-passed', S0),
    booking('2026-12-04', '2026-12-04T15:12:00Z', 'cancelled', 'slot-passed', S1),
  ]));
  const cards = quotaCandidates({ posts, ideas: [] }, 'field_notes', FRI);
  assert.deepEqual(cards.map((c) => [c.post?.id ?? null, c.locked]), [[`field_notes:${POST}`, false]]);
  assert.equal(cardTimeLine(cards[0]!.post!, FRI), '10:12 AM slot passed');
  // Only on the day of its last missed booking: not on Dec 2 any more, not on the day it was made.
  assert.equal(quotaCandidates({ posts, ideas: [] }, 'field_notes', new Date('2026-12-08T16:30:00Z'))[0]?.post ?? null, null);
});

test('a person’s unschedule is not a missed slot: the post leaves that day', () => {
  const posts = fieldNotesPosts(read([booking('2026-12-04', '2026-12-04T15:12:00Z', 'cancelled', 'Unscheduled by a person', S1)]));
  assert.equal(quotaCandidates({ posts, ideas: [] }, 'field_notes', FRI)[0]?.post ?? null, null);
});
