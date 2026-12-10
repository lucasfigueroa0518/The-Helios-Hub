import { redirect } from 'next/navigation';

import { CalendarView, GameView, TrackerError, TrackerFrame, type Resource } from '@/app/resource-tracker/resource-tracker';
import { liveNetworkingQuery } from '@/lib/networking/repository';
import { calendarStats } from '@/lib/resource-tracker/calendar-stats';
import { gameStats, liveGameQuery } from '@/lib/resource-tracker/game-stats';
import { parseRange } from '@/lib/resource-tracker/types';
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

  let body: React.ReactNode;
  if (resource === 'game') {
    const data = await gameStats(liveGameQuery(), range, now).catch((err: unknown) => ({
      range, configured: true, error: err instanceof Error ? err.message : String(err), days: [], topPlayers: [], questions: {},
      totals: { players: 0, plays: 0, finishRate: null, returningShare: null, beatAiShare: null }, viewsNote: null,
    }));
    body = <GameView data={data} />;
  } else {
    try {
      body = <CalendarView data={await calendarStats(liveNetworkingQuery, range, now)} />;
    } catch (err) {
      body = <TrackerError message={err instanceof Error ? err.message : String(err)} />;
    }
  }
  return <TrackerFrame resource={resource} range={range}>{body}</TrackerFrame>;
}
