import { redirect } from 'next/navigation';

import { GET as simsGet } from '@/app/api/memes/lfd-sims/route';
import { getSession } from '@/lib/session';

import { LfdLab } from './lfd-lab';
import '../lab/lab.css';
import './lfd-lab.css';

export const dynamic = 'force-dynamic';

/** Runs an API GET handler with the page, so the first data comes with the HTML. Null means "fetch as before". */
async function startWith<T>(get: () => Promise<Response>): Promise<T | null> {
  try {
    const res = await get();
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}
export const metadata = { title: 'Last Few Days lab', robots: { index: false, follow: false } };

/** The Last Few Days lab (LFD lab plan): simulated posts with memes, local only, nothing publishes. */
export default async function Page() {
  if (process.env.NODE_ENV !== 'development' && !(await getSession())) redirect('/');
  return <LfdLab initial={await startWith<{ sims: unknown[]; estimateUsd: number }>(simsGet)} />;
}
