import { redirect } from 'next/navigation';

import { CalendarView, GameView, TrackerError, TrackerFrame, type Resource } from '@/app/resource-tracker/resource-tracker';
import { liveNetworkingQuery } from '@/lib/networking/repository';
import { calendarStats } from '@/lib/resource-tracker/calendar-stats';
import { emptyGameStats, gamesOverview, gameStats, liveGameQuery } from '@/lib/resource-tracker/game-stats';
import { parseGame, parseRange } from '@/lib/resource-tracker/types';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Reads the open view's stats on the server (same functions as /api/resource-tracker/*), so the page arrives drawn. */
export default async function ResourceTrackerPage({ searchParams }: { searchParams: Search }) {
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) redirect('/');
  const resource: Resource = one(sp.view) === 'game' ? 'game' : 'calendar';
  const range = parseRange(one(sp.range) ?? '30d');
  const now = new Date();

  const game = parseGame(one(sp.game));
  let body: React.ReactNode;
  if (resource === 'game') {
    // Same reads and fallbacks as /api/resource-tracker/game.
    const q = liveGameQuery();
    const data = await (game === 'both' ? gamesOverview(q, range, now) : gameStats(q, range, now, { game })).catch((err: unknown) => {
      const error = err instanceof Error ? err.message : String(err);
      if (game !== 'both') return emptyGameStats(game, range, true, error);
      return { range, configured: true, error, stai: emptyGameStats('stai', range, true), roa: emptyGameStats('roa', range, true), players: 0, playedBoth: 0 };
    });
    body = <GameView data={data} game={game} />;
  } else {
    try {
      body = <CalendarView data={await calendarStats(liveNetworkingQuery, range, now)} />;
    } catch (err) {
      body = <TrackerError message={err instanceof Error ? err.message : String(err)} />;
    }
  }
  return <TrackerFrame resource={resource} range={range} game={game}>{body}</TrackerFrame>;
}
