'use client';

import { useEffect, useRef, useState } from 'react';

import { deleteProject } from '@/app/dashboards/(admin)/(main)/projects/actions';
import { Button } from '@/components/ui/Button';
import { Input, Panel } from '@/components/ui/parts';

export default function DeleteProjectButton({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);

  const canDelete = confirmText.trim() === projectName.trim() && !deleting;

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  function close() {
    if (deleting) return;
    setOpen(false);
    setConfirmText('');
    setError(null);
  }

  async function handleDelete() {
    if (!canDelete || busy.current) return;
    busy.current = true;
    setDeleting(true);
    setError(null);
    const result = await deleteProject(projectId);
    if (result?.error) {
      setError(result.error);
      setDeleting(false);
      busy.current = false;
    }
  }

  return (
    <Panel>
      <div className="dbx-split">
        <div>
          <p className="dbx-split__title">Delete dashboard</p>
          <p className="dbx-split__note">
            Permanently delete this dashboard, its AI updates, synced GitHub activity, access token, and uploaded deck.
            This cannot be undone.
          </p>
        </div>
        <Button size="sm" className="dbx-danger" onClick={() => setOpen(true)}>
          Delete dashboard
        </Button>
      </div>

      <dialog
        ref={dialogRef}
        className="hx-dialog"
        aria-labelledby="del-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <h3 className="hx-dialog__title" id="del-title">Delete this dashboard?</h3>
        <p className="hx-dialog__note">
          This permanently removes the client dashboard for <b>{projectName}</b>, along with all AI updates, synced GitHub
          events, its access token, and any uploaded deck. The client&apos;s link will stop working immediately. This
          cannot be undone.
        </p>
        <div className="hx-field">
          <label className="hx-field__label" htmlFor="del-confirm">
            Type <b>{projectName}</b> to confirm
          </label>
          <Input
            id="del-confirm"
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleDelete();
              }
            }}
            disabled={deleting}
            autoFocus
            placeholder={projectName}
          />
        </div>
        {error && <p className="dbx-err" role="alert">Error: {error}</p>}
        <div className="hx-dialog__acts">
          <Button size="sm" onClick={close} disabled={deleting}>
            Cancel
          </Button>
          <Button size="sm" className="dbx-danger" onClick={() => void handleDelete()} disabled={!canDelete} loading={deleting}>
            {deleting ? 'Deleting…' : 'Delete dashboard'}
          </Button>
        </div>
      </dialog>
    </Panel>
  );
}
