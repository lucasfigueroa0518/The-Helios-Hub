import { NextResponse, type NextRequest } from 'next/server';

import { emptyGameStats, gamesOverview, gameStats, liveGameQuery } from '@/lib/resource-tracker/game-stats';
import { parseGame, parseRange } from '@/lib/resource-tracker/types';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Resource Tracker: the two daily web games (site Supabase, read-only). `game=stai|roa` returns one game's players,
 * results and per-question / per-picture detail; anything else returns both games side by side.
 */
export async function GET(request: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const range = parseRange(request.nextUrl.searchParams.get('range'));
  const game = parseGame(request.nextUrl.searchParams.get('game'));
  try {
    const q = liveGameQuery();
    return NextResponse.json(game === 'both' ? await gamesOverview(q, range, new Date()) : await gameStats(q, range, new Date(), { game }));
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    if (game !== 'both') return NextResponse.json(emptyGameStats(game, range, true, error));
    return NextResponse.json({ range, configured: true, error, stai: emptyGameStats('stai', range, true), roa: emptyGameStats('roa', range, true), players: 0, playedBoth: 0 });
  }
}
