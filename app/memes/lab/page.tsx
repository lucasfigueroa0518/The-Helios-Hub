import { redirect } from 'next/navigation';

import { GET as runsGet } from '@/app/api/memes/runs/route';
import { GET as storiesGet } from '@/app/api/memes/stories/route';
import { getSession } from '@/lib/session';
import { REASON_TAGS, WORKED_TAGS } from '@/lib/memes/api';
import { BRIEF_BATCH_CAP_USD } from '@/lib/memes/brief-from-body';
import { MEME_SPEND_CAP_USD } from '@/lib/memes/cost';

import { MemeLab } from './meme-lab';
import './lab.css';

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
export const metadata = { title: 'Meme lab', robots: { index: false, follow: false } };

/** The meme lab (planning/Memes/BUILD_PLAN.md M5): isolated, nothing publishes (ME-21, ME-22). */
export default async function Page() {
  // Local grading while Google sign-in is down. Production still redirects to login.
  if (process.env.NODE_ENV !== 'development' && !(await getSession())) redirect('/');
  const [initialStories, initialRuns] = await Promise.all([startWith<unknown[]>(storiesGet), startWith<unknown[]>(runsGet)]);
  return <MemeLab initialStories={initialStories} initialRuns={initialRuns} reasonTags={REASON_TAGS} workedTags={WORKED_TAGS} capUsd={MEME_SPEND_CAP_USD} briefCapUsd={BRIEF_BATCH_CAP_USD} />;
}
