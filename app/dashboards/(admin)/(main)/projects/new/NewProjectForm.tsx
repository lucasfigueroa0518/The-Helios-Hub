'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { createProject, type ActionState } from '@/app/dashboards/(admin)/(main)/projects/actions';
import ClientCombobox from '@/components/dashboards/admin/ClientCombobox';
import { StatusTrack, SwitchRow } from '@/components/dashboards/admin/form-bits';
import { Button } from '@/components/ui/Button';
import { Field, Input, Panel, Textarea } from '@/components/ui/parts';
import { formatDate } from '@/lib/dashboards/utils';

type Client = { id: string; name: string };

export default function NewProjectForm({ clients }: { clients: Client[] }) {
  const [state, action, isPending] = useActionState<ActionState, FormData>(createProject, {});
  const fe = state?.fieldErrors ?? {};
  const today = formatDate(new Date());
  const bad = (e?: string) => (e ? true : undefined);

  return (
    <form action={action} className="dbx-stack">
      {state?.error && <p className="dbx-err" role="alert">{state.error}</p>}

      <Panel>
        <Field label="Project name *" id="name" error={fe.name}>
          <Input id="name" name="name" type="text" required placeholder="Q3 Content Engine" aria-invalid={bad(fe.name)} />
        </Field>

        <Field label="Client *" id="clientName" error={fe.clientId}>
          <ClientCombobox clients={clients} error={fe.clientId} />
        </Field>

        <Field
          label="About this project *"
          id="aboutText"
          error={fe.aboutText}
          hint="Write the client-facing description. It appears under About This Project on their dashboard. A PDF deck can be added after create."
        >
          <Textarea
            id="aboutText"
            name="aboutText"
            required
            rows={8}
            placeholder="What we're building, who it's for, and what success looks like."
            aria-invalid={bad(fe.aboutText)}
          />
        </Field>

        <Field
          label="GitHub repo"
          id="githubRepo"
          error={fe.githubRepo}
          hint="The cloud worker syncs this repo daily. Store a PAT for the owner under Tokens."
        >
          <Input
            id="githubRepo"
            name="githubRepo"
            type="text"
            placeholder="owner/repo or https://github.com/owner/repo"
            aria-invalid={bad(fe.githubRepo)}
          />
        </Field>

        <Field label="Default branch" id="githubBranch" error={fe.githubBranch}>
          <Input id="githubBranch" name="githubBranch" type="text" defaultValue="main" placeholder="main" aria-invalid={bad(fe.githubBranch)} />
        </Field>

        <div className="dbx-pair">
          <Field label="Start date *" id="startDate" error={fe.startDate}>
            <Input id="startDate" name="startDate" type="date" required defaultValue={today} aria-invalid={bad(fe.startDate)} />
          </Field>
          <Field label="Target end date *" id="targetEndDate" error={fe.targetEndDate}>
            <Input id="targetEndDate" name="targetEndDate" type="date" required aria-invalid={bad(fe.targetEndDate)} />
          </Field>
        </div>

        <StatusTrack />

        <SwitchRow
          name="mvpDelivered"
          title="MVP Delivered"
          note="When on, replaces the countdown with “MVP Delivered” + “Continuous improvements ongoing”."
        />
      </Panel>

      <div className="dbx-acts">
        <Button type="submit" variant="primary" loading={isPending}>
          {isPending ? 'Syncing GitHub and writing the first update…' : 'Create project'}
        </Button>
        <Link href="/dashboards" className="hx-btn hx-btn--ghost">
          Cancel
        </Link>
      </div>
      {isPending && <p className="dbx-note">First GitHub sync and AI summary run now so the client dashboard is not empty.</p>}
    </form>
  );
}
