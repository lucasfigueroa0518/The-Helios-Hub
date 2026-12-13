import { NextResponse, type NextRequest } from 'next/server';

import { getSession } from '@/lib/session';

import { liveQ } from '../../../deps';
import { framePathOf } from '../../../handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A Wild Card post's frame JPEG through a short signed URL (the bucket stays private); wild_card.posts.frames holds the paths. */
export async function GET(_request: NextRequest, context: { params: Promise<{ postId: string; n: string }> }) {
  if (!(await getSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { postId, n } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  const { rows } = await liveQ(`SELECT frames FROM wild_card.posts WHERE id = $1::uuid`, [postId]);
  const path = framePathOf(rows[0]?.frames, Number(n));
  if (!path) return NextResponse.json({ error: 'No such frame.' }, { status: 404 });
  const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
  return NextResponse.redirect(await mediaBucket(SLIDE_BUCKET).sign(path, 600));
}
