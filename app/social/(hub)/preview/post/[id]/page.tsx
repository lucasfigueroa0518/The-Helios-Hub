import { redirect } from 'next/navigation';

import { PREVIEW_BASE, type RawSearchParams } from '@/lib/social-hub/links';
import { assertPreviewAllowed } from '@/lib/social-hub/preview';
import { postLanding } from '@/lib/social-hub/views/post-landing';
import { FIXTURE_NOW, previewDataset } from '@/tests/fixtures/social-hub/preview-dataset';

export const dynamic = 'force-dynamic';

/** Fixture mirror of /social/post/[id]: a redirect to the list the post opens over (migration 3). */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<RawSearchParams> }) {
  assertPreviewAllowed();
  const from = (await searchParams).from;
  redirect(postLanding(previewDataset(), PREVIEW_BASE, (await params).id, typeof from === 'string' ? from : undefined, FIXTURE_NOW));
}
