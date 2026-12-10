import { notFound, redirect } from 'next/navigation';

import { SOCIAL_HUB_FLAGS } from '@/lib/social-hub/flags';
import { HUB_BASE, type RawSearchParams } from '@/lib/social-hub/links';
import { loadForPage } from '@/lib/social-hub/live';
import { timeHub, withHubTiming } from '@/lib/social-hub/server-timing';
import { postLanding } from '@/lib/social-hub/views/post-landing';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * /social/post/[id] on a direct visit, a refresh or a shared link. Posts open in the drawer only
 * (migration 3): this sends you to the list the post belongs over, with it open. A click in a list
 * never comes here; it is intercepted into the drawer (@drawer/(.)post).
 */
export default function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<RawSearchParams> }) {
  return withHubTiming(async () => {
    if (!SOCIAL_HUB_FLAGS.views.post) notFound();
    const session = await getSession();
    if (!session) redirect('/');
    const loaded = await timeHub('dataset', () => loadForPage(session.email));
    const { id } = await params;
    const from = (await searchParams).from;
    if ('error' in loaded) redirect(`${HUB_BASE}?open=${encodeURIComponent(decodeURIComponent(id))}`);
    redirect(postLanding(loaded, HUB_BASE, id, typeof from === 'string' ? from : undefined, new Date()));
  });
}
