import type { ReactNode } from 'react';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import '@/app/events/networking-hx.css';

export default function EventsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="hub-shell">
      <div className="hx nw-root">{children}</div>
    </div>
  );
}
