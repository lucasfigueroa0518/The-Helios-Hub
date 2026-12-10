import { format } from 'date-fns';
import { Plus } from 'lucide-react';
import Link from 'next/link';

import CopyUrlButton from '@/app/dashboards/(admin)/CopyUrlButton';
import { ensureDashboardTokens } from '@/app/dashboards/(admin)/(main)/access';
import { EmptyState, ListRow } from '@/components/ui/parts';
import { getAdminProjects } from '@/lib/dashboards/admin-data';

export const dynamic = 'force-dynamic';

const STATUS_WORD: Record<string, string> = {
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  COMPLETE: 'Complete',
  ARCHIVED: 'Archived',
};

export default async function AdminProjectsPage() {
  // The token check and the project list don't depend on each other: run them together.
  const projectsLoad = getAdminProjects();
  projectsLoad.catch(() => {}); // a blocked visitor never awaits it
  const blocked = await ensureDashboardTokens();
  if (blocked) return blocked;
  const projects = await projectsLoad;

  return (
    <div className="hx dbx">
      <header className="dbx-head">
        <div>
          <h1 className="hx-title">Projects</h1>
          <p className="hx-num">
            {projects.length} project{projects.length !== 1 ? 's' : ''}
          </p>
        </div>
        <Link href="/dashboards/projects/new" className="hx-btn hx-btn--primary">
          <Plus aria-hidden="true" />
          New project
        </Link>
      </header>

      {projects.length === 0 ? (
        <EmptyState title="No projects yet">
          <Link href="/dashboards/projects/new" className="hx-btn hx-btn--primary">
            Create your first project
          </Link>
        </EmptyState>
      ) : (
        <ul className="hx-list">
          {projects.map((p) => {
            const days =
              p.status === 'COMPLETE'
                ? null
                : p.daysRemaining > 0
                  ? `${p.daysRemaining}d left`
                  : `${Math.abs(p.daysRemaining)}d overdue`;
            const meta = [
              p.client.name,
              STATUS_WORD[p.status] ?? p.status,
              days,
              p.lastUpdateAt ? `updated ${format(p.lastUpdateAt, 'MMM d, yyyy')}` : null,
              p.githubRepo || null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <ListRow
                key={p.id}
                title={
                  <Link href={`/dashboards/projects/${p.id}`} className="dbx-row-title">
                    {p.name}
                  </Link>
                }
                meta={<span className="hx-num">{meta}</span>}
                actions={
                  <>
                    <CopyUrlButton token={p.accessToken} />
                    <Link href={`/dashboards/projects/${p.id}`} className="hx-btn hx-btn--sm">
                      Edit
                    </Link>
                  </>
                }
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
