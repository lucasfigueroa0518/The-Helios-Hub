'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { useIsMobile } from '@/app/components/mobile-filter-menu';
import { Button } from '@/components/ui/Button';
import { Field, Input, Panel } from '@/components/ui/parts';
import { Segmented } from '@/components/ui/Segmented';

type CreatedMeta = {
  id: string;
  githubHandle: string;
  tokenSuffix: string;
};

export default function AddTokenForm({ prefillHandle = '' }: { prefillHandle?: string }) {
  const router = useRouter();
  const isMobile = useIsMobile();
  const [handle, setHandle] = useState(prefillHandle);
  const [token, setToken] = useState('');
  const [neverExpires, setNeverExpires] = useState(true);
  const [expiresAt, setExpiresAt] = useState('');
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedMeta | null>(null);
  const busy = useRef(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setCreated(null);
    try {
      const res = await fetch('/api/dashboards/tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          githubHandle: handle.trim(),
          token,
          expiresAt: neverExpires ? null : expiresAt || null,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        id?: string;
        githubHandle?: string;
        tokenSuffix?: string;
      };
      if (!res.ok) {
        setError(data.error ?? 'Failed to save token.');
        return;
      }
      setCreated({ id: data.id!, githubHandle: data.githubHandle!, tokenSuffix: data.tokenSuffix! });
      setToken('');
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save token.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <details className="dbx-fold" open={!isMobile}>
      <summary>Add GitHub PAT</summary>
      <Panel label="Add GitHub PAT">
        <form onSubmit={onSubmit} className="dbx-stack">
          <p className="dbx-note">
            Classic PAT with <code className="dbx-mono">repo</code> scope. The full token is encrypted at rest and never
            shown again.
          </p>

          {created && (
            <p className="dbx-ok" role="status">
              Added @{created.githubHandle}. Token ends in <span className="dbx-mono">{created.tokenSuffix}</span>. You
              won&apos;t see the full token again.{' '}
              <a href="/dashboards" className="dbx-link">Continue to projects</a>
            </p>
          )}
          {error && <p className="dbx-err" role="alert">{error}</p>}

          <Field label="GitHub handle" id="pat-handle">
            <Input
              id="pat-handle"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              required
              autoComplete="off"
              placeholder="your-github-username"
            />
          </Field>

          <Field label="Personal access token" id="pat-token">
            <div className="dbx-acts dbx-acts--nowrap">
              <Input
                id="pat-token"
                type={show ? 'text' : 'password'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                required
                autoComplete="off"
                placeholder="github_pat_… or ghp_…"
              />
              <Button size="sm" onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</Button>
            </div>
          </Field>

          <div className="hx-field">
            <span className="hx-field__label">Expires</span>
            <div className="dbx-acts">
              <Segmented
                label="Expires"
                options={[
                  { value: 'never', label: 'Never expires' },
                  { value: 'date', label: 'Set a date' },
                ]}
                value={neverExpires ? 'never' : 'date'}
                onChange={(v) => {
                  setNeverExpires(v === 'never');
                  if (v === 'never') setExpiresAt('');
                }}
              />
              {!neverExpires && (
                <Input
                  type="date"
                  aria-label="Expiry date"
                  className="dbx-date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  required
                />
              )}
            </div>
          </div>

          <div className="dbx-acts">
            <Button type="submit" variant="primary" loading={pending}>
              {pending ? 'Saving…' : 'Save token'}
            </Button>
          </div>
        </form>
      </Panel>
    </details>
  );
}
