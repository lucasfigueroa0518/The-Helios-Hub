import { ensureDashboardTokens } from '@/app/dashboards/(admin)/(main)/access';
import NewProjectForm from '@/app/dashboards/(admin)/(main)/projects/new/NewProjectForm';
import { getAllClients } from '@/lib/dashboards/admin-data';

export const maxDuration = 60;

export default async function NewProjectPage() {
  const blocked = await ensureDashboardTokens();
  if (blocked) return blocked;
  const clients = await getAllClients();
  return (
    <div className="hx dbx dbx--narrow">
      <header className="dbx-head">
        <div>
          <h1 className="hx-title">New project</h1>
          <p>
          The client dashboard stays current from GitHub on its own. Write the
          project description they should see under About this project. Linking a
          repo pulls activity and writes the first AI summary before you leave
          this page.
          </p>
        </div>
      </header>
      <NewProjectForm clients={clients} />
    </div>
  );
}
