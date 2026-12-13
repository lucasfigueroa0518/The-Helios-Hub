import { loadSiteStats } from '@/lib/home/loadSiteStats';

/** Streams in under "Last 7 days" (Suspense in app/page.tsx), so it never holds up the page. */
export async function HomeSiteStats() {
  const stats = await loadSiteStats().catch(() => []);
  if (stats.length === 0) return null;
  return (
    <dl className="hub-home__site">
      {stats.map((s) => (
        <div key={s.label}><dt>{s.label}</dt><dd className="hx-num">{s.value}</dd></div>
      ))}
    </dl>
  );
}
