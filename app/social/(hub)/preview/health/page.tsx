import { HealthScreen } from '@/components/social-hub/health/HealthScreen';
import { dayHealthModel } from '@/lib/social-hub/health/day/model';
import { PREVIEW_BASE, toParams, type RawSearchParams } from '@/lib/social-hub/links';
import { assertPreviewAllowed } from '@/lib/social-hub/preview';
import { previewDayHealth } from '@/tests/fixtures/social-hub/health-day-fixture';

import '@/app/social/(hub)/hub-ops-hx.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Health · Preview · Social Hub', robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  assertPreviewAllowed();
  const windowDays = toParams(await searchParams).nights === '30' ? 30 : 14;
  return <HealthScreen model={dayHealthModel({ ...previewDayHealth(), windowDays })} base={PREVIEW_BASE} />;
}
