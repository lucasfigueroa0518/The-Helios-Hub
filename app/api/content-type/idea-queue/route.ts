import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';

import { parseQueueAction, recordQueueAction } from '@/lib/content-type/idea-queue';
import { followPoolOrder } from '@/lib/content-type/pool-follow';
import { getSession } from '@/lib/session';
import { HUB_DATA_TAG, loadHubDataset } from '@/lib/social-hub/views/cached-dataset';
import { noteHubDataChanged } from '@/lib/social-hub/views/cache-tags';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Body: `{ vertical, action: 'pin' | 'unpin' | 'archive', ideaId }`, a drag
 * `{ vertical, action: 'place', ideaId, aboveId, belowId, up }`, or
 * `{ vertical, action: 'reorder-pins', order }`. Moves this card in the type's queue (an idea, or a made post's own row by
 * its move id: postMoveId). A drag also sends `poolOrder` and `nextSlot`, and the bookings follow.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  let move;
  try {
    move = parseQueueAction(await request.json().catch(() => null));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
  try {
    await recordQueueAction(move, session.email, await loadHubDataset());
    // Every type (D7/D9): the schedule follows the pool's new order (bookings swap; nothing is made again).
    let note: string | null = null;
    if ((move.action === 'place' || move.action === 'reorder-pins') && move.poolOrder?.length) {
      await followPoolOrder(move.vertical, move.poolOrder, move.nextSlot ?? null, session.email).catch((e: unknown) => {
        note = `Moved, but the schedule could not follow: ${e instanceof Error ? e.message : String(e)}`;
      });
    }
    noteHubDataChanged();
    revalidateTag(HUB_DATA_TAG);
    return NextResponse.json({ ok: true, note });
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === 'number' ? (error as { status: number }).status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });
  }
}
