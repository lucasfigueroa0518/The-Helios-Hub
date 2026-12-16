/**
 * Wild Card on the calendar (lib/wild-card/hub/schedule.ts) and the type's Approve / Unschedule actions
 * (lib/publishing/actions/wild-card.ts): approving books the next open Wild Card template slot, in the pool list's order
 * (D12: a dragged post at its drag, the rest newest made first; no longer oldest approved first);
 * Paused books nothing; the fill skips posts past good_until and books a dated post only through its date; Approve
 * refuses a post past good_until; Unschedule sends the post back to waiting. A stub query over the spine tables; no
 * database.
 *
 * Run: env -u DATABASE_URL -u DIRECT_DATABASE_URL -u ANTHROPIC_API_KEY npx tsx --test tests/wild-card-schedule.test.ts
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { wildCardActions } from '@/lib/publishing/actions/wild-card';
import type { WildCardPublishStore } from '@/lib/publishing/drivers/wild-card';
import type { Query } from '@/lib/social/store/pg';
import { SETTING_DEFAULTS, type WildCardPostRow } from '@/lib/wild-card/db/types';
import { approveWildCardPost, fillWildCardSlots, WILD_CARD_APPROVED_PAUSED_NOTE, WILD_CARD_NO_SLOT_NOTE } from '@/lib/wild-card/hub/schedule';

// 10:00 AM New York on Thursday 2026-12-10: today's 12:00 slot is still open.
const NOW = new Date('2026-12-10T15:00:00Z');
const rng = () => 0;

type Post = { id: string; item: string | null; approvedAt: string; goodUntil: string | null; state?: string; madeAt?: string; rank?: number };
type Booking = { id: string; item: string; nyDate: string; slot: string; publishAt: string; status: string };

/** The spine tables the fill touches. `slots`: weekdays (0 = Sunday) with a 12:00 Wild Card slot; default every day. */
/** `drags`: the pool's drag keys on post rows, by post id (social_hub.idea_adjustments `place` rows on postMoveId). */
function spine(o: { posts: Post[]; slots?: number[]; settings?: Record<string, unknown>; template?: boolean; drags?: Record<string, number> }) {
  const bookings: Booking[] = [];
  const items = new Map<string, string>();
  const sql: string[] = [];
  const q = (async (text: string, params: unknown[] = []) => {
    sql.push(text);
    if (/FROM social_hub\.settings WHERE key = 'slot_source'/.test(text)) return { rows: o.template === false ? [] : [{ value: 'template' }] };
    if (/FROM social_hub\.slot_template/.test(text)) return { rows: (o.slots ?? [0, 1, 2, 3, 4, 5, 6]).map((weekday) => ({ weekday, vertical: 'wild_card', start_minute: 720, series: null, feed_mode: null })) };
    if (/FROM social_hub\.slot_override/.test(text)) return { rows: [] };
    if (/FROM wild_card\.settings/.test(text)) return { rows: Object.entries(o.settings ?? { auto_run: true, publishing_live: false }).map(([key, value]) => ({ key, value })) };
    if (/FROM wild_card\.posts p/.test(text)) {
      const today = String(params[0]);
      const booked = new Set(bookings.filter((b) => b.status === 'scheduled').map((b) => b.item));
      return {
        rows: o.posts
          // $2: Live (no approval needed, D1) books posts still waiting for review too; an archived one never.
          .filter((p) => ((p.state ?? 'approved') === 'approved' || (params[1] === true && p.state === 'waiting')) && (!p.goodUntil || p.goodUntil >= today) && !(p.item && booked.has(p.item)))
          // UNBOOKED_APPROVED_SQL: newest made first.
          .sort((a, b) => (b.madeAt ?? '').localeCompare(a.madeAt ?? '') || a.id.localeCompare(b.id))
          .map((p) => ({ id: p.id, content_item_id: p.item, good_until: p.goodUntil, made_at: p.madeAt ?? null, idea_id: null, score: p.rank == null ? null : -p.rank })),
      };
    }
    if (/FROM social_hub\.idea_adjustments/.test(text)) {
      return { rows: Object.entries(o.drags ?? {}).map(([id, key]) => ({ idea_id: `wild_card:made:wild_card:${id}`, kind: 'place', sort_key: key })) };
    }
    if (/INSERT INTO social_hub\.content_items/.test(text)) {
      const id = `item-for-${params[2]}`;
      items.set(String(params[2]), id);
      return { rows: [{ id }] };
    }
    if (/SELECT content_item_id::text AS id FROM wild_card\.posts/.test(text)) {
      const p = o.posts.find((x) => x.id === params[0]);
      return { rows: p ? [{ id: p.item ?? items.get(p.id) ?? null }] : [] };
    }
    if (/INSERT INTO social_hub\.schedule/.test(text) && !/'cancelled'/.test(text)) {
      const b: Booking = { id: `slot-${bookings.length + 1}`, item: String(params[0]), nyDate: String(params[3]), slot: String(params[4]), publishAt: String(params[5]), status: 'scheduled' };
      if (bookings.some((x) => x.status === 'scheduled' && (x.item === b.item || (x.nyDate === b.nyDate && x.slot === b.slot)))) throw Object.assign(new Error('taken'), { code: '23505' });
      bookings.push(b);
      return { rows: [{ id: b.id, publish_at: b.publishAt }] };
    }
    if (/WHERE content_item_id = \$1 AND status IN \('scheduled', 'publishing'\) LIMIT 1/.test(text)) {
      const b = bookings.find((x) => x.item === params[0] && x.status === 'scheduled');
      return { rows: b ? [{ id: b.id, ny_date: b.nyDate, publish_at: b.publishAt }] : [] };
    }
    if (/SELECT ny_date::text AS ny_date, slot FROM social_hub\.schedule/.test(text)) {
      return { rows: bookings.filter((b) => b.status === 'scheduled').map((b) => ({ ny_date: b.nyDate, slot: b.slot })) };
    }
    if (/vertical = 'wild_card' AND status IN/.test(text)) return { rows: bookings.map((b) => ({ publish_at: b.publishAt })) };
    return { rows: [] }; // the other feed types' booked times
  }) as unknown as Query;
  return { q, bookings, sql };
}

const P = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;

test('fill: approved posts take the open Wild Card slots in the pool list’s order, one a day, starting today', async () => {
  // Newest made first (the pool's post-row order), whatever the approval order.
  const s = spine({ posts: [{ id: P(2), item: 'i2', approvedAt: '2026-12-08T10:00:00Z', goodUntil: null, madeAt: '2026-12-01T00:00:00Z' }, { id: P(1), item: 'i1', approvedAt: '2026-12-09T10:00:00Z', goodUntil: null, madeAt: '2026-12-05T00:00:00Z' }] });
  const out = await fillWildCardSlots(s.q, { now: NOW, rng });
  assert.equal(out.state, 'approval');
  assert.deepEqual(out.booked.map((b) => [b.postId, b.nyDate]), [[P(1), '2026-12-10'], [P(2), '2026-12-11']]);
  assert.deepEqual(s.bookings.map((b) => b.slot), ['t0720', 't0720']);
  assert.deepEqual(out.unbooked, []);
  // A second pass books nothing more: both already hold a slot.
  assert.equal((await fillWildCardSlots(s.q, { now: NOW, rng })).booked.length, 0);
  assert.equal(s.bookings.length, 2);
  // A person dragged the older post above the newer one: it books first.
  const dragged = spine({ drags: { [P(2)]: 1 }, posts: [{ id: P(2), item: 'i2', approvedAt: '2026-12-08T10:00:00Z', goodUntil: null, madeAt: '2026-12-01T00:00:00Z' }, { id: P(1), item: 'i1', approvedAt: '2026-12-09T10:00:00Z', goodUntil: null, madeAt: '2026-12-05T00:00:00Z' }] });
  assert.deepEqual((await fillWildCardSlots(dragged.q, { now: NOW, rng })).booked.map((b) => [b.postId, b.nyDate]), [[P(2), '2026-12-10'], [P(1), '2026-12-11']]);
});

// Review S3: the fill orders as the pool list does: drag, else the idea's score (critic rank), then made-at.
test('fill: undragged posts book in the list’s order (critic rank first), even after the lower-ranked one is edited', async () => {
  const s = spine({ posts: [
    { id: P(1), item: 'i1', approvedAt: '2026-12-08T10:00:00Z', goodUntil: null, madeAt: '2026-12-01T00:00:00Z', rank: 1 },
    // Rank 2, and edited today: its made-at is the newest, but the list still shows it second.
    { id: P(2), item: 'i2', approvedAt: '2026-12-09T10:00:00Z', goodUntil: null, madeAt: '2026-12-10T14:00:00Z', rank: 2 },
  ] });
  assert.deepEqual((await fillWildCardSlots(s.q, { now: NOW, rng })).booked.map((b) => [b.postId, b.nyDate]), [[P(1), '2026-12-10'], [P(2), '2026-12-11']]);
});

test('fill: a dated post is booked only through its good_until; a post past it is never booked; Paused books nothing', async () => {
  // Slots only on Mondays (12-14, 12-21): a post good until 12-12 has no slot it can take.
  const s = spine({
    slots: [1],
    posts: [
      { id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: '2026-12-12' },
      { id: P(2), item: 'i2', approvedAt: '2026-12-02T00:00:00Z', goodUntil: '2026-12-09' },
      { id: P(3), item: null, approvedAt: '2026-12-03T00:00:00Z', goodUntil: null },
    ],
  });
  const out = await fillWildCardSlots(s.q, { now: NOW, rng });
  assert.deepEqual(out.booked.map((b) => [b.postId, b.nyDate, b.itemId]), [[P(3), '2026-12-14', `item-for-${P(3)}`]], 'the evergreen post takes Monday; the passed one is not even a candidate');
  assert.deepEqual(out.unbooked, [P(1)]);

  const paused = spine({ posts: [{ id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: null }], settings: { auto_run: false } });
  const p = await fillWildCardSlots(paused.q, { now: NOW, rng });
  assert.equal(p.state, 'paused');
  assert.equal(paused.bookings.length, 0);
  assert.ok(!paused.sql.some((t) => /FROM wild_card\.posts p/.test(t)), 'Paused reads no candidates');

  const legacy = spine({ template: false, posts: [{ id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: null }] });
  const l = await fillWildCardSlots(legacy.q, { now: NOW, rng });
  assert.equal(legacy.bookings.length, 0, 'Wild Card books template slots only');
  assert.deepEqual(l.unbooked, [P(1)]);
});

test('fill (D1): Approval books approved posts only; Live books a post waiting for review too; an archived post never', async () => {
  const posts = [
    { id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: null, madeAt: '2026-12-05T00:00:00Z' },
    { id: P(2), item: 'i2', approvedAt: '2026-12-02T00:00:00Z', goodUntil: null, madeAt: '2026-12-04T00:00:00Z', state: 'waiting' },
    { id: P(3), item: 'i3', approvedAt: '2026-12-03T00:00:00Z', goodUntil: null, madeAt: '2026-12-03T00:00:00Z', state: 'archived' },
  ];
  const approval = spine({ posts });
  const a = await fillWildCardSlots(approval.q, { now: NOW, rng });
  assert.equal(a.state, 'approval');
  assert.deepEqual(a.booked.map((b) => b.postId), [P(1)]);
  const live = spine({ posts, settings: { auto_run: true, publishing_live: true } });
  const l = await fillWildCardSlots(live.q, { now: NOW, rng });
  assert.equal(l.state, 'live');
  assert.deepEqual(l.booked.map((b) => b.postId).sort(), [P(1), P(2)].sort());
  assert.ok(!l.booked.some((b) => b.postId === P(3)), 'archived never books');
});

test('approve: the post takes the next open slot unless posts above it in the list are waiting; Paused keeps it in the pool', async () => {
  const s = spine({ slots: [4], posts: [{ id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: null, madeAt: '2026-12-09T00:00:00Z' }, { id: P(2), item: 'i2', approvedAt: '2026-12-10T14:59:00Z', goodUntil: null, madeAt: '2026-12-01T00:00:00Z' }] });
  // Thursdays only (12-10, 12-17): the post above it in the list takes today's slot, the newly approved one the next.
  const mine = await approveWildCardPost(s.q, P(2), { now: NOW, rng });
  assert.equal(mine.booked, true);
  assert.match(mine.note, /2026-12-17/);
  assert.deepEqual(s.bookings.map((b) => [b.item, b.nyDate]), [['i1', '2026-12-10'], ['i2', '2026-12-17']]);
  const again = await approveWildCardPost(s.q, P(2), { now: NOW, rng });
  assert.match(again.note, /keeps its Wild Card slot on 2026-12-17/);

  const full = spine({ slots: [4], posts: [{ id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: null, madeAt: '2026-12-09T00:00:00Z' }, { id: P(2), item: 'i2', approvedAt: '2026-12-02T00:00:00Z', goodUntil: null, madeAt: '2026-12-08T00:00:00Z' }, { id: P(3), item: 'i3', approvedAt: '2026-12-10T00:00:00Z', goodUntil: null, madeAt: '2026-12-01T00:00:00Z' }] });
  assert.deepEqual(await approveWildCardPost(full.q, P(3), { now: NOW, rng }), { booked: false, note: WILD_CARD_NO_SLOT_NOTE });

  const paused = spine({ posts: [{ id: P(1), item: 'i1', approvedAt: '2026-12-01T00:00:00Z', goodUntil: null }], settings: { auto_run: false, publishing_live: true } });
  assert.deepEqual(await approveWildCardPost(paused.q, P(1), { now: NOW, rng }), { booked: false, note: WILD_CARD_APPROVED_PAUSED_NOTE });
  assert.equal(paused.bookings.length, 0);
  assert.ok(paused.sql.some((t) => /INSERT INTO social_hub\.schedule[\s\S]*'cancelled'/.test(t)), 'approved while Paused writes the D18 hold');
});

function row(over: Partial<WildCardPostRow> = {}): WildCardPostRow {
  return {
    id: P(1), ideaId: null, seedId: null, source: 'night', format: 'photo', brief: null, post: null, caption: 'c', frames: [], goodUntil: null,
    reviewState: 'waiting', archiveReason: null, approvedAt: null, archivedAt: null, postedAt: null, contentItemId: 'item-1', costUsd: 0, createdAt: '2026-12-01T00:00:00Z', ...over,
  };
}

function actions(post: WildCardPostRow) {
  const calls: string[] = [];
  const q = (async (text: string) => {
    if (/social_hub\.approvals/.test(text)) calls.push('spine-approve');
    if (/UPDATE social_hub\.schedule SET status = 'cancelled'/.test(text)) calls.push('unschedule');
    if (/SELECT \(SELECT count\(\*\)/.test(text)) return { rows: [{ n: 0 }] };
    return { rows: [] };
  }) as unknown as Query;
  const store: WildCardPublishStore = {
    readSettings: async () => ({ ...SETTING_DEFAULTS, autoRun: true }),
    getPost: async () => post,
    setReviewState: async (_q, _id, state) => { calls.push(`review:${state}`); },
    markPosted: async () => {},
  };
  const a = wildCardActions({
    query: async () => q,
    store: async () => store,
    placeItem: async () => ({ ok: true, note: '' }) as never,
    rescheduleItem: async () => ({ ok: true, note: '' }) as never,
    approveSlot: async (_q, postId) => (calls.push(`slot:${postId}`), { booked: true, nyDate: '2026-12-17', publishAt: '', note: 'Approved. It posts in the Wild Card slot on 2026-12-17.' }),
    sendBackForReview: async (_q, postId) => { calls.push(`back:${postId}`); },
    today: () => '2026-12-10',
  });
  return { a, calls };
}

test('Approve: review state, spine approval, then the slot; a post past good_until is refused with a plain note', async () => {
  const ok = actions(row());
  const out = await ok.a.approve!({ wildCardPostId: P(1) }, 'lucas');
  assert.deepEqual(out, { ok: true, note: 'Approved. It posts in the Wild Card slot on 2026-12-17.' });
  assert.deepEqual(ok.calls, ['review:approved', 'spine-approve', `slot:${P(1)}`]);

  const passed = actions(row({ goodUntil: '2026-12-09' }));
  const refused = await passed.a.approve!({ wildCardPostId: P(1) }, 'lucas');
  assert.equal(refused.ok, false);
  assert.equal((refused as { status?: number }).status, 409);
  assert.match(refused.note, /good until 2026-12-09, so it can’t be approved/);
  assert.deepEqual(passed.calls, [], 'nothing is written');
  assert.equal((await actions(row({ goodUntil: '2026-12-10' })).a.approve!({ wildCardPostId: P(1) }, 'lucas')).ok, true, 'its last day still counts');
});

test('Unschedule: the slot is cancelled, the approval withdrawn, and the post goes back to waiting', async () => {
  const u = actions(row({ reviewState: 'approved' }));
  const out = await u.a.unschedule!({ wildCardPostId: P(1) }, 'lucas');
  assert.equal(out.ok, true);
  assert.deepEqual(u.calls, ['unschedule', 'spine-approve', `back:${P(1)}`]);
});

test('fill: a post held by Pause (pulled, approved while Paused, or passed while Paused) waits for a person (D17/D18)', async () => {
  const { UNBOOKED_APPROVED_SQL } = await import('@/lib/wild-card/hub/schedule');
  for (const reason of ['paused', 'paused-hold', 'paused-passed']) assert.ok(UNBOOKED_APPROVED_SQL.includes(`'${reason}'`), reason);
  assert.match(UNBOOKED_APPROVED_SQL, /ORDER BY s\.created_at DESC, s\.id DESC LIMIT 1/, 'judged by the latest row, so a person placing it clears the hold');
});
