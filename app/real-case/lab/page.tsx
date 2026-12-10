import { redirect } from 'next/navigation';

import { explainersDb } from '@/lib/explainers/connection';
import { labData, type LabData } from '@/lib/real-case/lab';
import { ensureRealCaseSchema } from '@/lib/real-case/schema';
import { getSession } from '@/lib/session';

import { RealCaseLab } from './real-case-lab';
import './lab.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'AI News Explained lab', robots: { index: false, follow: false } };

/** The AI News Explained lab (planning/Real Case Reels RC-10): local, nothing publishes. */
export default async function Page() {
  if (process.env.NODE_ENV !== 'development' && !(await getSession())) redirect('/');
  // The first data starts here with the page, as GET /api/real-case/lab builds it. If it fails, the lab fetches as before.
  const initial = await explainersDb()
    .then(async (db) => {
      await ensureRealCaseSchema(db);
      return JSON.parse(JSON.stringify(await labData(db))) as LabData;
    })
    .catch(() => null);
  return <RealCaseLab initial={initial} />;
}
