'use client';

/**
 * The idea queue's one browser-side write (idea pool standard, 2026-10-21): a move on the queue, posted to its own route
 * (app/api/content-type/idea-queue). A hub control (tests/social-hub-scope.test.ts): the page's read code reaches the
 * network only through the controls it names.
 */

export type QueueBody =
  | { vertical: string; action: 'pin' | 'unpin' | 'archive'; ideaId: string }
  | ({ vertical: string; action: 'place'; ideaId: string; aboveId: string | null; belowId: string | null; up: boolean } & Follow)
  | ({ vertical: string; action: 'reorder-pins'; order: string[] } & Follow);

/** Evergreen pools: the order the person now sees and the next slot, so the schedule follows (pool-follow.ts). */
type Follow = { poolOrder?: string[]; nextSlot?: { nyDate: string; slot: string } | null };

/** Answers the route's note (a move that stood but whose schedule could not follow), or null. */
export async function postQueue(body: QueueBody): Promise<string | null> {
  // keepalive: the pool screen flushes a pending archive on pagehide, so the request must outlive the tab.
  const res = await fetch('/api/content-type/idea-queue', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as { error?: string; note?: string | null };
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json.note ?? null;
}
