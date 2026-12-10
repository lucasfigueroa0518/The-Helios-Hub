'use client';

import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useState, type ReactNode } from 'react';

import { SegmentedNav } from '@/components/hub-shell/SegmentedNav';

const TABS = [
  { id: 'projects', label: 'Projects', href: '/dashboards' },
  { id: 'tokens', label: 'Tokens', href: '/dashboards/tokens' },
] as const;

function tabIdFromPath(pathname: string) {
  if (pathname.startsWith('/dashboards/tokens')) return 'tokens';
  return 'projects';
}

/** Projects | Tokens, then the page on the ground (no card around it). Email and Sign out are one quiet line. */
export default function AdminHeader({ email, children }: { email: string; children: ReactNode }) {
  const pathname = usePathname() || '/dashboards';
  const [leaving, setLeaving] = useState(false);

  return (
    <div className="hub-shell">
      <nav className="hub-nav-row" aria-label="Dashboards sections">
        <SegmentedNav tabs={TABS} activeId={tabIdFromPath(pathname)} ariaLabel="Dashboards sections" />
      </nav>
      <main className="app-shell">
        <div className="hx dbx-bar">
          <span />
          <span className="dbx-who">
            <span>{email}</span>
            <button
              type="button"
              className="hx-btn hx-btn--ghost hx-btn--sm"
              disabled={leaving}
              onClick={() => {
                setLeaving(true);
                void signOut({ callbackUrl: '/' });
              }}
            >
              Sign out
            </button>
          </span>
        </div>
        {children}
      </main>
    </div>
  );
}
