import { OpenPostFromQuery } from '@/components/social-hub/post/OpenPostFromQuery';
import type { RawSearchParams } from '@/lib/social-hub/links';

/** No drawer on this hub list, unless a post's address sent you here with `?open=` (migration 3). */
export default async function NoDrawer({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const { open } = await searchParams;
  return typeof open === 'string' && open ? <OpenPostFromQuery id={open} /> : null;
}
