/**
 * The bookings follow the pool list for every type (D7/D9/D12, Tommy 2026-12-15), lib/content-type/pool-follow.ts:
 * a made post's own row (postMoveId) is found by its content, a time-sensitive type swaps within a day only, and Wild
 * Card follows the list too ("do not keep oldest approval first"), never past a post's good_until. PGlite with the real
 * schema files, and a stub for Wild Card's own table; no live database.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { followPoolOrder, type FollowDb } from '@/lib/content-type/pool-follow';
import { postMoveId } from '@/lib/social-hub/queue';

import { openHubTestDb } from './fixtures/social-hub/pglite';

const NOW = new Date('2026-12-10T12:00:00Z');

test('a non-evergreen type: a made post row and an idea swap bookings in list order, within their day only', async () => {
  const { pg, query } = await openHubTestDb();
  const db: FollowDb = {
    query: query as never,
    transaction: (fn) => pg.transaction(async (tx) => fn(async (text, params) => ({ rows: (await tx.query(text, params as unknown[])).rows as never[] }))),
  };
  const item = async (native: string, idea: string | null) =>
    String((await query(`INSERT INTO social_hub.content_items (vertical, format, native_ref, idea_ref) VALUES ('carousels', 'feed', $1, $2) RETURNING id`, [native, idea])).rows[0]!.id);
  const book = async (itemId: string, day: string, slot: string, at: string) =>
    String((await query(`INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source) VALUES ($1, 'carousels', $2, $3, $4, 'scheduled', 'auto') RETURNING id`, [itemId, day, slot, at])).rows[0]!.id);
  const storyItem = await item('post-s', 'story-1');
  const looseItem = await item('post-loose', null);
  const otherDay = await item('post-other', 'story-2');
  const morning = await book(storyItem, '2026-12-12', 'morning', '2026-12-12T14:00:00Z');
  const afternoon = await book(looseItem, '2026-12-12', 'afternoon', '2026-12-12T19:30:00Z');
  const later = await book(otherDay, '2026-12-13', 'morning', '2026-12-13T14:00:00Z');
  const post = postMoveId('carousels', 'carousels:post-loose');
  // The post row (a carousel with no story) dragged above the story's idea, and the other day's idea above both.
  const out = await followPoolOrder('carousels', ['carousels:story:story-2', post, 'carousels:story:story-1'], null, 'test', NOW, db);
  assert.deepEqual(out, { moved: 2 });
  const at = async (id: string) => (await query(`SELECT ny_date::text AS d, slot FROM social_hub.schedule WHERE id = $1`, [id])).rows[0];
  assert.deepEqual(await at(afternoon), { d: '2026-12-12', slot: 'morning' }, 'the post row takes the day’s first slot');
  assert.deepEqual(await at(morning), { d: '2026-12-12', slot: 'afternoon' });
  assert.deepEqual(await at(later), { d: '2026-12-13', slot: 'morning' }, 'a time-sensitive post never moves to another day');
});

test('Wild Card follows the list too, never past a post’s good_until', async () => {
  const bookings = [
    { id: '00000000-0000-4000-8000-00000000000a', ny_date: '2026-12-11', slot: 't0720', publish_at: '2026-12-11T17:00:00Z', ref: null, native_ref: 'a', item: 'item-a' },
    { id: '00000000-0000-4000-8000-00000000000b', ny_date: '2026-12-12', slot: 't0720', publish_at: '2026-12-12T17:00:00Z', ref: null, native_ref: 'b', item: 'item-b' },
    { id: '00000000-0000-4000-8000-00000000000c', ny_date: '2026-12-13', slot: 't0720', publish_at: '2026-12-13T17:00:00Z', ref: null, native_ref: 'c', item: 'item-c' },
  ];
  const writes: unknown[][] = [];
  const db: FollowDb = {
    query: async (text) => {
      if (/FROM social_hub\.schedule s/.test(text)) return { rows: bookings };
      if (/FROM wild_card\.posts/.test(text)) return { rows: [{ item: 'item-a', good_until: '2026-12-11' }, { item: 'item-b', good_until: null }, { item: 'item-c', good_until: null }] };
      return { rows: [] };
    },
    transaction: async (fn) => fn(async (text, params) => {
      if (/^\s*SELECT/.test(text)) return db.query(text, params);
      if (/SET ny_date = \$2::date/.test(text)) writes.push(params ?? []);
      return { rows: [{ id: 'x' }] };
    }),
  };
  const row = (id: string) => postMoveId('wild_card', `wild_card:${id}`);
  // c dragged to the top, a (good until 12-11) to the bottom: a keeps its slot, c and b are dealt the other two.
  const out = await followPoolOrder('wild_card', [row('c'), row('b'), row('a')], null, 'test', NOW, db);
  assert.deepEqual(out, { moved: 2 });
  assert.deepEqual(writes.map((p) => [p[0], p[1]]), [[bookings[2]!.id, '2026-12-12'], [bookings[1]!.id, '2026-12-13']]);
});

/* ── Review fixes: Stories sets kept in step (M2), the top move's 2-hour guard (S4), one transaction (S5) ── */

type Pg = Awaited<ReturnType<typeof openHubTestDb>>;
const pgFollow = ({ pg }: Pg, extra: Partial<FollowDb> = {}, fail?: RegExp): FollowDb => ({
  query: async (text, params) => ({ rows: (await pg.query(text, params as unknown[])).rows as never[] }),
  transaction: (fn) => pg.transaction(async (tx) => fn(async (text, params) => {
    if (fail?.test(text)) throw new Error('swap failed');
    return { rows: (await tx.query(text, params as unknown[])).rows as never[] };
  })),
  ...extra,
});

async function storySet(h: Pg, series: string, day: string, minute: number | null, slot: string, at: string): Promise<{ set: string; booking: string; row: string }> {
  const set = String((await h.query(
    `INSERT INTO stories.sets (series, ny_date, status, trigger, style, publish_at, slot_minute) VALUES ($1, $2, 'scheduled', 'auto', 'polished', $3, $4) RETURNING id`,
    [series, day, at, minute],
  )).rows[0]!.id);
  const item = String((await h.query(`INSERT INTO social_hub.content_items (vertical, format, native_ref) VALUES ('stories', 'story', $1) RETURNING id`, [set])).rows[0]!.id);
  const booking = String((await h.query(
    `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source, legacy_id) VALUES ($1, 'stories', $2, $3, $4, 'scheduled', 'auto', $5) RETURNING id`,
    [item, day, slot, at, set],
  )).rows[0]!.id);
  return { set, booking, row: postMoveId('stories', `stories:${set}`) };
}
const setAt = async (h: Pg, id: string) =>
  (await h.query(`SELECT ny_date::text AS d, publish_at, slot_minute FROM stories.sets WHERE id = $1`, [id])).rows[0] as { d: string; publish_at: Date; slot_minute: number | null };
const bookingAt = async (h: Pg, id: string) =>
  (await h.query(`SELECT ny_date::text AS d, slot, publish_at FROM social_hub.schedule WHERE id = $1`, [id])).rows[0] as { d: string; slot: string; publish_at: Date };

test('Stories (M2): a drag swaps two sets of one series; each set’s own time (what the Stories worker posts from) moves with its booking', async () => {
  const h = await openHubTestDb();
  const a = await storySet(h, 'morning_download', '2026-12-12', 540, 't0540:morning_download', '2026-12-12T14:05:00Z');
  const b = await storySet(h, 'morning_download', '2026-12-12', 1080, 't1080:morning_download', '2026-12-12T23:05:00Z');
  const out = await followPoolOrder('stories', [b.row, a.row], null, 'test', NOW, pgFollow(h));
  assert.deepEqual(out, { moved: 2 });
  assert.equal((await bookingAt(h, b.booking)).slot, 't0540:morning_download');
  const sb = await setAt(h, b.set);
  assert.deepEqual([sb.d, new Date(sb.publish_at).toISOString(), sb.slot_minute], ['2026-12-12', '2026-12-12T14:05:00.000Z', 540], 'b’s set takes a’s time and minute');
  const sa = await setAt(h, a.set);
  assert.deepEqual([sa.d, new Date(sa.publish_at).toISOString(), sa.slot_minute], ['2026-12-12', '2026-12-12T23:05:00.000Z', 1080]);
});

test('Stories (M2): a set never swaps into another series’ slot, and never takes the next slot of another series', async () => {
  const h = await openHubTestDb();
  const md = await storySet(h, 'morning_download', '2026-12-12', null, 'morning_download', '2026-12-12T14:05:00Z');
  const fvp = await storySet(h, 'free_vs_paid', '2026-12-12', null, 'free_vs_paid', '2026-12-12T23:05:00Z');
  let asked = 0;
  const reschedule = (async () => (asked++, { ok: true, note: '', scheduleId: '', publishAt: '2026-12-12T13:00:00Z' })) as never;
  const out = await followPoolOrder('stories', [fvp.row, md.row], { nyDate: '2026-12-12', slot: 't0480:morning_download' }, 'test', NOW, pgFollow(h, { reschedule }));
  assert.deepEqual(out, { moved: 0 }, 'each series keeps its own slots');
  assert.equal(asked, 0, 'the free_vs_paid set is not moved into a Morning Download slot');
  assert.equal((await bookingAt(h, fvp.booking)).slot, 'free_vs_paid');
  assert.equal(new Date((await setAt(h, md.set)).publish_at).toISOString(), '2026-12-12T14:05:00.000Z');
});

async function carousel(h: Pg, native: string, day: string, slot: string, at: string): Promise<string> {
  const item = String((await h.query(`INSERT INTO social_hub.content_items (vertical, format, native_ref) VALUES ('carousels', 'feed', $1) RETURNING id`, [native])).rows[0]!.id);
  return String((await h.query(`INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source) VALUES ($1, 'carousels', $2, $3, $4, 'scheduled', 'auto') RETURNING id`, [item, day, slot, at])).rows[0]!.id);
}
/** A stand-in for rescheduleItem: moves the booking to the asked slot at `at`. */
const moveTo = (at: string, calls: string[] = []) => (async (q: (t: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>, input: { itemId: string; nyDate: string; slot: string }) => {
  calls.push(input.slot);
  const { rows } = await q(`UPDATE social_hub.schedule SET ny_date = $2::date, slot = $3, publish_at = $4 WHERE content_item_id = $1::uuid AND status = 'scheduled' RETURNING id`, [input.itemId, input.nyDate, input.slot, at]);
  return { ok: true, note: 'moved', scheduleId: String(rows[0]!.id), publishAt: at };
}) as never;

test('top move (S4): only when the card’s booking and the slot it takes are both more than 2 hours out', async () => {
  const soon = new Date('2026-12-12T13:00:00Z');
  // The top card's own booking is within 2 hours: it stays.
  const h1 = await openHubTestDb();
  const near = await carousel(h1, 'p-near', '2026-12-12', 't1400', '2026-12-12T14:30:00Z');
  const calls: string[] = [];
  const r1 = await followPoolOrder('carousels', [postMoveId('carousels', 'carousels:p-near')], { nyDate: '2026-12-12', slot: 't1800' }, 'test', soon, pgFollow(h1, { reschedule: moveTo('2026-12-12T22:00:00Z', calls) }));
  assert.deepEqual([r1, calls], [{ moved: 0 }, []]);
  assert.equal((await bookingAt(h1, near)).slot, 't1400');
  // The slot it would take is within 2 hours: the move is rolled back.
  const h2 = await openHubTestDb();
  const far = await carousel(h2, 'p-far', '2026-12-12', 't1800', '2026-12-12T23:00:00Z');
  const r2 = await followPoolOrder('carousels', [postMoveId('carousels', 'carousels:p-far')], { nyDate: '2026-12-12', slot: 't0900' }, 'test', soon, pgFollow(h2, { reschedule: moveTo('2026-12-12T14:00:00Z') }));
  assert.deepEqual(r2, { moved: 0 });
  assert.equal((await bookingAt(h2, far)).slot, 't1800', 'the booking stays where it was');
  // Both far enough: it moves.
  const r3 = await followPoolOrder('carousels', [postMoveId('carousels', 'carousels:p-far')], { nyDate: '2026-12-12', slot: 't2000' }, 'test', soon, pgFollow(h2, { reschedule: moveTo('2026-12-12T20:00:00Z') }));
  assert.deepEqual(r3, { moved: 1 });
  assert.equal((await bookingAt(h2, far)).slot, 't2000');
});

test('one transaction (S5): a failed swap rolls the top card’s move back', async () => {
  const h = await openHubTestDb();
  const top = await carousel(h, 'p-top', '2026-12-13', 't1800', '2026-12-13T23:00:00Z');
  const x = await carousel(h, 'p-x', '2026-12-12', 't0900', '2026-12-12T14:00:00Z');
  const y = await carousel(h, 'p-y', '2026-12-12', 't1800', '2026-12-12T23:00:00Z');
  const order = ['p-top', 'p-y', 'p-x'].map((p) => postMoveId('carousels', `carousels:${p}`));
  const db = pgFollow(h, { reschedule: moveTo('2026-12-13T16:00:00Z') }, /slot = \$3, publish_at = \$4::timestamptz, error = NULL/);
  await assert.rejects(followPoolOrder('carousels', order, { nyDate: '2026-12-13', slot: 't1200' }, 'test', NOW, db), /swap failed/);
  assert.equal((await bookingAt(h, top)).slot, 't1800', 'the top move did not stay on its own');
  assert.deepEqual([(await bookingAt(h, x)).slot, (await bookingAt(h, y)).slot], ['t0900', 't1800']);
});
