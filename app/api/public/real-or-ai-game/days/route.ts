import { NextResponse, type NextRequest } from 'next/server';

import { liveStoriesDb } from '@/lib/stories/db';
import { roaExportResponse } from '@/lib/stories/roa/game-days';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/public/real-or-ai-game/days?after=YYYY-MM-DD: the "Real or AI?" web game's locked days for heliosgroup.ai
 * (the website's docs/real-or-ai/HUB-HANDOFF.md §2), oldest first, at most 60 a call. Bearer HUB_GAME_EXPORT_TOKEN,
 * the same token as the trivia game's export.
 */
export async function GET(request: NextRequest) {
  try {
    const { status, body } = await roaExportResponse(liveStoriesDb, request.headers.get('authorization'), request.nextUrl.searchParams.get('after'), process.env.HUB_GAME_EXPORT_TOKEN);
    return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('real-or-ai-game export failed', err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: 'export failed' }, { status: 500 });
  }
}
