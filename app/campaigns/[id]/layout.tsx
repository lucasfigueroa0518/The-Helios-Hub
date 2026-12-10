import type { ReactNode } from 'react';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import '@/app/campaigns/[id]/css/campaign.css';
import '@/app/campaigns/[id]/css/draft.css';

export default function CampaignLayout({ children }: { children: ReactNode }) {
  return <div className="hx ox-root">{children}</div>;
}
