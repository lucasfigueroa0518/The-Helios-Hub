import type { ReactNode } from 'react';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import '@/app/hub/css/campaigns.css';
import '@/app/hub/css/queue-inboxes.css';
import '@/app/hub/css/analytics-conversations.css';
import { HubNav } from '@/app/hub/hub-nav';

export default function HubLayout({ children }: { children: ReactNode }) {
  return (
    <div className="hub-shell">
      <HubNav />
      <div className="hx ox-root">{children}</div>
    </div>
  );
}
