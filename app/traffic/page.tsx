import { redirect } from 'next/navigation';

import { TrafficPerformance } from '@/app/traffic/traffic-performance';
import { getSession } from '@/lib/session';
import { resolveTrafficRange } from '@/lib/traffic/format';
import { loadTrafficSummary } from '@/lib/traffic/summary';

export default async function TrafficPage() {
  const session = await getSession();
  if (!session) redirect('/');
  // Start the default view (the API's defaults) with the page instead of after hydration. Not awaited: the shell
  // still paints at once. JSON round trip = the exact shape /api/traffic/summary returns; a failure falls back to it.
  const initialSummary = loadTrafficSummary({ range: resolveTrafficRange({ period: '7d', from: null, to: null }), environment: 'production', filters: [] })
    .then((summary) => JSON.parse(JSON.stringify(summary)) as typeof summary)
    .catch(() => null);
  return <TrafficPerformance initialSummary={initialSummary} />;
}
