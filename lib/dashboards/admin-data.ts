import { differenceInCalendarDays } from 'date-fns';

import { dbQuery } from '@/lib/db';
import {
  findClientById,
  findProjectById,
  listClients,
  type ProjectRecord,
} from '@/lib/dashboards/repository';
import type { AdminClient, AdminProject, ProjectStatus } from '@/lib/dashboards/types';

export async function getAllClients(): Promise<AdminClient[]> {
  return listClients();
}

/** A row of the admin project list: only what /dashboards shows (no readme, about text, deck or sync columns). */
export type AdminProjectListItem = Pick<AdminProject, 'id' | 'name' | 'status' | 'accessToken' | 'githubRepo' | 'daysRemaining' | 'lastUpdateAt'> & {
  client: Pick<AdminClient, 'name'>;
};

export async function getAdminProjects(): Promise<AdminProjectListItem[]> {
  const { rows } = await dbQuery<{
    id: string;
    name: string;
    status: ProjectStatus;
    target_end_date: Date;
    access_token: string;
    github_repo: string;
    client_name: string;
    last_update_at: Date | null;
  }>(
    `SELECT p.id, p.name, p.status, p.target_end_date, p.access_token, p.github_repo,
            c.name AS client_name,
            (
              SELECT cu.generated_at
              FROM dashboards.context_updates cu
              WHERE cu.project_id = p.id
              ORDER BY cu.generated_at DESC
              LIMIT 1
            ) AS last_update_at
     FROM dashboards.projects p
     JOIN dashboards.clients c ON c.id = p.client_id
     ORDER BY p.created_at DESC`,
  );

  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    accessToken: p.access_token,
    githubRepo: p.github_repo,
    client: { name: p.client_name },
    daysRemaining: differenceInCalendarDays(p.target_end_date, new Date()),
    lastUpdateAt: p.last_update_at,
  }));
}

export async function getAdminProject(
  id: string,
): Promise<(ProjectRecord & { client: AdminClient }) | null> {
  const project = await findProjectById(id);
  if (!project) return null;
  const client = await findClientById(project.clientId);
  if (!client) return null;
  return {
    ...project,
    deckPdfUrl:
      project.deckPdfUrl
      ?? (project.deckStoragePath
        ? `/api/dashboards/deck/${project.accessToken}`
        : null),
    client,
  };
}
