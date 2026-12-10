'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';

import { regenerateToken, updateProject, type ActionState } from '@/app/dashboards/(admin)/(main)/projects/actions';
import ClientCombobox from '@/components/dashboards/admin/ClientCombobox';
import DeckUploadZone from '@/components/dashboards/admin/DeckUploadZone';
import { StatusTrack, SwitchRow } from '@/components/dashboards/admin/form-bits';
import { Button } from '@/components/ui/Button';
import { Field, Input, Panel, Textarea } from '@/components/ui/parts';
import { formatDate } from '@/lib/dashboards/utils';

type Client = { id: string; name: string };

type Project = {
  id: string;
  name: string;
  status: string;
  startDate: Date;
  targetEndDate: Date;
  completedAt: Date | null;
  accessToken: string;
  githubRepo: string;
  githubBranch: string;
  aboutText: string | null;
  deckPdfUrl: string | null;
  cronEnabled: boolean;
  mvpDelivered: boolean;
  client: Client;
};

type SaveState = ActionState & { savedAt?: number };

export default function EditProjectForm({ project, clients }: { project: Project; clients: Client[] }) {
  // "Changes saved." only after a save that worked (it used to show after failed saves too).
  const [state, action, isPending] = useActionState<SaveState, FormData>(async (prev, fd) => {
    const r = await updateProject(project.id, prev, fd);
    return r.error || r.fieldErrors ? r : { savedAt: Date.now() };
  }, {});
  const [saved, setSaved] = useState(false);
  const [urlCopied, setUrlCopied] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [tokenRegenPending, setTokenRegenPending] = useState(false);
  const [currentToken, setCurrentToken] = useState(project.accessToken);
  // The origin is read after mount: reading window during render broke hydration.
  const [origin, setOrigin] = useState('');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (!state.savedAt) return;
    setSaved(true);
    const t = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(t);
  }, [state.savedAt]);

  const fe = state?.fieldErrors ?? {};
  const bad = (e?: string) => (e ? true : undefined);

  async function handleRegenerate() {
    if (tokenRegenPending) return;
    setTokenRegenPending(true);
    setShowConfirm(false);
    try {
      const result = await regenerateToken(project.id);
      setCurrentToken(result.newToken);
    } finally {
      setTokenRegenPending(false);
    }
  }

  async function copyUrl() {
    await navigator.clipboard.writeText(`${window.location.origin}/d/${currentToken}`);
    setUrlCopied(true);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setUrlCopied(false), 2000);
  }

  return (
    <div className="dbx-stack">
      <Panel label="Dashboard URL">
        <div className="dbx-acts dbx-acts--nowrap">
          <code className="dbx-url">{`${origin}/d/${currentToken}`}</code>
          <Button size="sm" onClick={() => void copyUrl()}>{urlCopied ? 'Copied!' : 'Copy'}</Button>
        </div>
        <div className="dbx-acts">
          {showConfirm ? (
            <>
              <span className="dbx-note">Rotating the token will invalidate the current URL.</span>
              <Button size="sm" className="dbx-danger" onClick={() => void handleRegenerate()} disabled={tokenRegenPending}>
                Yes, rotate
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShowConfirm(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setShowConfirm(true)} loading={tokenRegenPending}>
              {tokenRegenPending ? 'Rotating…' : 'Regenerate token'}
            </Button>
          )}
        </div>
      </Panel>

      <form action={action} className="dbx-stack">
        <Panel label="About this project *">
          <p className="dbx-note">Client-facing copy on the dashboard. Save changes to update it.</p>
          <Textarea
            id="aboutText"
            name="aboutText"
            aria-label="About this project"
            required
            rows={8}
            defaultValue={project.aboutText ?? ''}
            placeholder="What we're building, who it's for, and what success looks like."
            aria-invalid={bad(fe.aboutText)}
          />
          {fe.aboutText ? <p className="dbx-err">{fe.aboutText}</p> : null}
        </Panel>

        <Panel label="Project deck (PDF)">
          <p className="dbx-note">Optional. If uploaded, clients can download the original proposal from About this project.</p>
          <DeckUploadZone projectId={project.id} currentUrl={project.deckPdfUrl} />
        </Panel>

        <Panel label="Project details">
          {state?.error && <p className="dbx-err" role="alert">{state.error}</p>}
          {saved && <p className="dbx-ok" role="status">Changes saved.</p>}

          <Field label="Project name *" id="name" error={fe.name}>
            <Input id="name" name="name" type="text" required defaultValue={project.name} aria-invalid={bad(fe.name)} />
          </Field>

          <Field label="Client *" id="clientName" error={fe.clientId}>
            <ClientCombobox
              clients={clients}
              defaultClientId={project.client.id}
              defaultClientName={project.client.name}
              error={fe.clientId}
            />
          </Field>

          <Field label="GitHub repo" id="githubRepo" error={fe.githubRepo}>
            <Input id="githubRepo" name="githubRepo" type="text" defaultValue={project.githubRepo} placeholder="owner/repo" aria-invalid={bad(fe.githubRepo)} />
          </Field>

          <Field label="Default branch" id="githubBranch" error={fe.githubBranch}>
            <Input id="githubBranch" name="githubBranch" type="text" defaultValue={project.githubBranch} placeholder="main" aria-invalid={bad(fe.githubBranch)} />
          </Field>

          <div className="dbx-pair">
            <Field label="Start date *" id="startDate" error={fe.startDate}>
              <Input id="startDate" name="startDate" type="date" required defaultValue={formatDate(project.startDate)} aria-invalid={bad(fe.startDate)} />
            </Field>
            <Field label="Target end date *" id="targetEndDate" error={fe.targetEndDate}>
              <Input id="targetEndDate" name="targetEndDate" type="date" required defaultValue={formatDate(project.targetEndDate)} aria-invalid={bad(fe.targetEndDate)} />
            </Field>
          </div>

          <StatusTrack defaultValue={project.status} />

          <SwitchRow name="cronEnabled" title="AI update cron" note="Generate updates automatically on schedule" defaultChecked={project.cronEnabled} />
          <SwitchRow
            name="mvpDelivered"
            title="MVP Delivered"
            note="When on, replaces the countdown with “MVP Delivered” + “Continuous improvements ongoing”."
            defaultChecked={project.mvpDelivered}
          />

          <Field label="Completed on (when status is Complete)" id="completedAt">
            <Input id="completedAt" name="completedAt" type="date" defaultValue={project.completedAt ? formatDate(project.completedAt) : ''} />
          </Field>
        </Panel>

        <div className="dbx-acts">
          <Button type="submit" variant="primary" loading={isPending}>
            {isPending ? 'Saving…' : 'Save changes'}
          </Button>
          <Link href="/dashboards" className="hx-btn hx-btn--ghost">
            Back to projects
          </Link>
        </div>
      </form>
    </div>
  );
}
