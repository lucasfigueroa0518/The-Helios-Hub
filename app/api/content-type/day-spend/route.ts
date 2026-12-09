import { NextResponse } from 'next/server';

import { readDaySpend } from '@/lib/content-type/day-spend';
import { hasDaySpend } from '@/lib/content-type/day-spend-types';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Today's spend against the daily cap, read when a Make it card opens (components/content-type/pool/PoolScreen.tsx). */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const type = new URL(request.url).searchParams.get('type');
  if (!hasDaySpend(type)) return NextResponse.json({ error: 'Unknown type' }, { status: 400 });
  return NextResponse.json({ spend: await readDaySpend(type) });
}
