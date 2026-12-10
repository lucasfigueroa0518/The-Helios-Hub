import { redirect } from 'next/navigation';

import { NetworkingCalendar, type EventsResponse } from '@/app/events/networking-calendar';
import { internalEventsFilter } from '@/lib/networking/internal-filter';
import { eventCounts, latestIngestRun, listKeptEvents } from '@/lib/networking/repository';
import { getSession } from '@/lib/session';

export const metadata = {
  title: 'Networking',
  robots: { index: false, follow: false },
};

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

/** The default view (both metros, next 90 days, no filters), read here so the calendar arrives with the page. */
async function readDefaultView(): Promise<EventsResponse | null> {
  const now = new Date();
  const filter = internalEventsFilter(
    new URLSearchParams({ from: now.toISOString(), to: new Date(now.getTime() + NINETY_DAYS_MS).toISOString() })
  );
  try {
    const [events, counts, ingest] = await Promise.all([
      listKeptEvents(filter),
      eventCounts({ metros: filter.metros, from: filter.from, to: filter.to }),
      latestIngestRun(),
    ]);
    // Same JSON shape the browser gets from /api/networking/events.
    return JSON.parse(JSON.stringify({ events, counts, ingest })) as EventsResponse;
  } catch {
    return null; // the client falls back to its own fetch and shows the error there
  }
}

export default async function NetworkingPage() {
  const session = await getSession();
  if (!session) redirect('/');
  const initial = await readDefaultView();
  return <NetworkingCalendar initial={initial} />;
}
