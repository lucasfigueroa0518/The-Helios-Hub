import { redirect } from 'next/navigation';

import { SeoPerformance } from '@/app/seo/seo-performance';
import { loadSeoSummary } from '@/lib/seo/load-summary';
import { getSession } from '@/lib/session';

export default async function SeoPerformancePage() {
  const session = await getSession();
  if (!session) redirect('/');
  // The default view (3 months, web), drawn on the server so the page opens on numbers, not a spinner.
  // If the read fails, the client fetches it as before and shows the error there.
  const initialSummary = await loadSeoSummary(new URLSearchParams({ period: '3m', type: 'web' })).catch(() => null);
  return <SeoPerformance initialSummary={initialSummary} />;
}
