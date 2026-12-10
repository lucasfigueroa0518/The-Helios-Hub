import { Skeleton } from '@/components/ui/parts';

export default function DashboardsLoading() {
  return (
    <div className="hx dbx" role="status" aria-live="polite" aria-busy="true">
      <Skeleton width={180} height={28} />
      <Skeleton width={90} height={12} />
      <Skeleton height={160} />
      <span className="visually-hidden">Loading projects</span>
    </div>
  );
}
