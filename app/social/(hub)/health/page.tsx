import { notFound, redirect } from 'next/navigation';

import { HealthScreen } from '@/components/social-hub/health/HealthScreen';
import { LoadError } from '@/components/social-hub/LoadError';
import { SOCIAL_HUB_FLAGS } from '@/lib/social-hub/flags';
import { loadHealthPage } from '@/lib/social-hub/health/load';
import { dayHealthModel } from '@/lib/social-hub/health/day/model';
import { HUB_BASE, toParams, type RawSearchParams } from '@/lib/social-hub/links';
import { timeHub, withHubTiming } from '@/lib/social-hub/server-timing';
import { getSession } from '@/lib/session';

import '@/app/social/(hub)/hub-ops-hx.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Health · Social Hub', robots: { index: false, follow: false } };

export default function Page({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  return withHubTiming(async () => {
    if (!SOCIAL_HUB_FLAGS.views.health) notFound();
    const session = await getSession();
    if (!session) redirect('/');
    const windowNights = toParams(await searchParams).nights === '30' ? 30 : 14;
    const now = new Date();
    const loaded = await timeHub('dataset', () => loadHealthPage(now, windowNights));
    if ('error' in loaded) return <LoadError message={loaded.error} />;
    const { read, readiness, today } = loaded;
    const model = dayHealthModel({ events: read.events, expected: read.expected, publisher: read.publisher, readiness, now, today, windowDays: windowNights });
    return <HealthScreen model={model} base={HUB_BASE} unread={read.unread} />;
  });
}
