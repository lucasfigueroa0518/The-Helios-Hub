import { Suspense, type ReactNode } from 'react';

import { HubNavProvider } from '@/components/social-hub/nav/HubNav';
import { HubTabs } from '@/components/social-hub/nav/HubTabs';

import '../../social-hub.css';
import './hub-content.css';
import './hub-post.css';
// hub-home.css (Today's cards) loads with the two Content pages that draw them (page.tsx, preview/page.tsx).
// The design system's parts (ActionBar is on them everywhere, migration 2). Analytics, Calendar, Health/Cost and the
// opened post load their own stylesheets (hub-analytics-hx.css, hub-calendar(-hx).css, hub-ops-hx.css, post-view.css), so no
// page pays for another's.
import '@/brand/tokens.css';
import '@/components/ui/hx.css';

/** Social Hub shell: four places (Content · Calendar · Analytics · Health), pending-aware navigation. Route group, so `/social/render` stays outside it (SH-57). */
export default function SocialHubLayout({ children, drawer }: { children: ReactNode; drawer: ReactNode }) {
  return (
    <div className="sh">
      <Suspense fallback={<div className="sh-hubbar" />}>
        <HubTabs />
      </Suspense>
      <Suspense>
        <HubNavProvider>{children}</HubNavProvider>
      </Suspense>
      {drawer}
    </div>
  );
}
