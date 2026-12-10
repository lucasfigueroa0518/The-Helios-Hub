import { notFound } from 'next/navigation';

import { ensureDashboardTokens } from '@/app/dashboards/(admin)/(main)/access';
import BackgroundHealth from '@/app/dashboards/(admin)/(main)/projects/[id]/BackgroundHealth';
import DeleteProjectButton from '@/app/dashboards/(admin)/(main)/projects/[id]/DeleteProjectButton';
import EditProjectForm from '@/app/dashboards/(admin)/(main)/projects/[id]/EditProjectForm';
import { getAdminProject, getAllClients } from '@/lib/dashboards/admin-data';
import { latestUpdateGeneratedAt } from '@/lib/dashboards/repository';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export default async function EditProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const blocked = await ensureDashboardTokens();
  if (blocked) return blocked;
  const { id } = await params;
  // The last update time only needs the id, so it runs with the project and clients reads.
  const [project, clients, lastUpdateAt] = await Promise.all([
    getAdminProject(id),
    getAllClients(),
    latestUpdateGeneratedAt(id),
  ]);

  if (!project) notFound();

  return (
    <div className="hx dbx dbx--narrow">
      <header className="dbx-head">
        <div>
          <h1 className="hx-title">{project.name}</h1>
          <p>{project.client.name}</p>
        </div>
      </header>
      <div className="dbx-stack">
        <details className="dbx-fold" open>
          <summary>Background updates</summary>
          <div className="dbx-stack">
            <BackgroundHealth
              githubRepo={project.githubRepo}
              githubLastSyncAt={project.githubLastSyncAt}
              lastSyncError={project.lastSyncError}
              cronEnabled={project.cronEnabled}
              cronStatus={project.cronStatus}
              lastUpdateAt={lastUpdateAt}
            />
            <DeleteProjectButton projectId={project.id} projectName={project.name} />
          </div>
        </details>
        <EditProjectForm project={project} clients={clients} />
      </div>
    </div>
  );
}
