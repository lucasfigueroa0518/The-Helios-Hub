import { Skeleton } from '@/components/ui/parts';

/** Skeleton shapes for a loading hub page: a page head, then a few rows. Uses only hx parts (also rendered by
 * /traffic and /seo). The visually-hidden label keeps the screen-reader message. */
export function HubLoadingSpinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="hx-list ox-loading" role="status" aria-live="polite" aria-busy="true">
      <Skeleton width="34%" height={28} />
      <Skeleton width="52%" height={14} />
      <Skeleton height={54} />
      <Skeleton height={54} />
      <Skeleton height={54} />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}
