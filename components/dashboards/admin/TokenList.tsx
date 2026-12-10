'use client';

import { formatDistanceToNow } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { EmptyState, ListRow } from '@/components/ui/parts';

export type TokenListItem = {
  id: string;
  githubHandle: string;
  tokenSuffix: string;
  addedByEmail: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
};

const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true });

export default function TokenList({ tokens }: { tokens: TokenListItem[] }) {
  const router = useRouter();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  async function onDelete(id: string) {
    if (busy.current) return;
    if (!confirm('Delete this GitHub PAT? Sync for repos owned by that handle will stop until a new token is added.')) {
      return;
    }
    busy.current = true;
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/dashboards/tokens/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? 'Delete failed.');
        return;
      }
      router.refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      busy.current = false;
      setDeletingId(null);
    }
  }

  if (tokens.length === 0) {
    return (
      <EmptyState title="No tokens stored yet">Add your GitHub PAT above to enable project sync.</EmptyState>
    );
  }

  return (
    <div className="dbx-stack">
      {error ? <p className="dbx-err" role="alert">{error}</p> : null}
      <ul className="hx-list">
        {tokens.map((t) => (
          <ListRow
            key={t.id}
            title={
              <a href={`https://github.com/${t.githubHandle}`} target="_blank" rel="noopener noreferrer" className="dbx-row-title">
                @{t.githubHandle}
              </a>
            }
            meta={
              <>
                <span className="dbx-mono">github_pat_••••{t.tokenSuffix}</span>
                {` · added by ${t.addedByEmail} · ${t.lastUsedAt ? `used ${ago(t.lastUsedAt)}` : 'never used'} · ${
                  t.expiresAt ? `expires ${ago(t.expiresAt)}` : 'never expires'
                }`}
              </>
            }
            actions={
              <button
                type="button"
                className="hx-btn hx-btn--sm dbx-danger"
                onClick={() => void onDelete(t.id)}
                disabled={deletingId !== null}
              >
                {deletingId === t.id ? 'Deleting…' : 'Delete'}
              </button>
            }
          />
        ))}
      </ul>
    </div>
  );
}
