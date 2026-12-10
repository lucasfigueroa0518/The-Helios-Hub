import type { ReactNode } from 'react';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import '@/app/hub/css/campaigns.css';
// Queue/Inboxes and Analytics/Conversations load their own sheets (their pages), so no hub page pays for another's.
import { HubNav } from '@/app/hub/hub-nav';

export default function HubLayout({ children }: { children: ReactNode }) {
  return (
    <div className="hub-shell">
      <HubNav />
      <div className="hx ox-root">{children}</div>
    </div>
  );
}
