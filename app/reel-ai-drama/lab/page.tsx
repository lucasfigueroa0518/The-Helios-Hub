import '@/app/reels/reels.css';
import { redirect } from 'next/navigation';

import { labRoute } from '@/lib/reel-ai-drama/production/routes';
import { getSession } from '@/lib/session';

import { ReelAiDramaLab } from './reel-ai-drama-lab';
import './lab.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reel AI Drama lab', robots: { index: false, follow: false } };

/** The Reel AI Drama lab (planning/AI Mini Docs MD-30): the ranked pool, development, jobs. The hub's advanced view (/reel-ai-drama/lab; ?tab=settings opens its Settings, AI Drama's advanced settings). */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (process.env.NODE_ENV !== 'development' && !(await getSession())) redirect('/');
  const { tab } = await searchParams;
  // The first data starts here with the page, through the same handler GET /api/reel-ai-drama/lab uses.
  // If it fails, the lab fetches as before.
  const initial = await labRoute()
    .then((res) => (res.ok ? (res.json() as Promise<unknown>) : null))
    .catch(() => null);
  return <ReelAiDramaLab initialTab={tab} initial={initial} />;
}
