import { redirect } from 'next/navigation';

import { readDigests } from '@/lib/news-ranker/lab/digests';
import { labDb } from '@/lib/news-ranker/lab/live';
import { labState, type LabState } from '@/lib/news-ranker/lab/results';
import { getSession } from '@/lib/session';

import { NewsRankerLab } from './lab';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'News Ranker lab', robots: { index: false, follow: false } };

/** News Ranker lab (planning/MD-LFD Revisions/CONTRACT.md §Lab): local, read-only on intake, $1 cap. */
export default async function Page() {
  if (process.env.NODE_ENV !== 'development' && !(await getSession())) redirect('/');
  // The first state starts here with the page, as GET /api/news-ranker/lab builds it (JSON round trip: same shape). If it fails, the lab fetches as before.
  const initial = await labDb()
    .then(async (db) => JSON.parse(JSON.stringify({ ...(await labState(db, null)), digests: readDigests() })) as LabState)
    .catch(() => null);
  return <NewsRankerLab initial={initial} />;
}
