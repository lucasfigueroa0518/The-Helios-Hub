import type { ReactNode } from 'react';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import '@/app/website-hub-hx.css';

export const metadata = {
  title: 'Traffic',
  robots: { index: false, follow: false },
};

export default function TrafficLayout({ children }: { children: ReactNode }) {
  return children;
}
