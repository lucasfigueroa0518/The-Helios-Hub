import assert from 'node:assert/strict';
import test from 'node:test';

import { approvedBooking, RING_WAIT_NOTE } from '@/lib/explainers/publish/schedule';
import { approvedDramaBooking, DRAMA_RING_WAIT_NOTE } from '@/lib/reel-ai-drama/publish/schedule';

// Slot ring 2026-11-29 R1: Approve never books a night render whose own day has passed; the ring does.
const JOB = '0b5d3c1e-8f0a-4a7e-9c11-2f3d4e5f6a7b';
const NOW = new Date('2026-11-29T20:00:00Z'); // 3 PM New York, 2026-11-29

function db(target: string | null, active: { id: string; publish_at: string } | null) {
  const seen: string[] = [];
  return {
    seen,
    async query(text: string) {
      seen.push(text);
      if (/AS d FROM (explainers|reel_ai_drama)\.jobs/.test(text)) return { rows: [{ d: target }] } as never;
      if (/FROM (explainers|reel_ai_drama)\.jobs WHERE id/.test(text)) return { rows: [{ id: JOB, topic_id: null, pitch_id: null }] } as never;
      if (/content_items/.test(text)) return { rows: [{ id: 'item-1' }] } as never;
      if (/FROM social_hub\.schedule WHERE content_item_id/.test(text)) return { rows: active ? [active] : [] } as never;
      return { rows: [] } as never;
    },
  };
}

for (const [name, fn, note] of [
  ['explainers', approvedBooking, RING_WAIT_NOTE],
  ['reel_ai_drama', approvedDramaBooking, DRAMA_RING_WAIT_NOTE],
] as const) {
  test(`${name}: approving a render whose day passed waits for the ring`, async () => {
    const d = db('2026-11-27', null);
    const out = await (fn as typeof approvedBooking)(d as never, JOB, NOW);
    assert.deepEqual(out, { scheduled: false, note });
    assert.ok(!d.seen.some((q) => /INSERT INTO social_hub\.schedule|bookSlot/i.test(q)), 'nothing booked');
  });
  test(`${name}: a passed render that already holds a slot keeps it`, async () => {
    const d = db('2026-11-27', { id: 's1', publish_at: '2026-11-30T18:00:00Z' });
    const out = await (fn as typeof approvedBooking)(d as never, JOB, NOW);
    assert.deepEqual(out, { scheduled: true, id: 's1', publishAt: '2026-11-30T18:00:00.000Z' });
  });
}
