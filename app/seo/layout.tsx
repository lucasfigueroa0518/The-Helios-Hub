import type { ReactNode } from 'react';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import '@/app/website-hub-hx.css';

export const metadata = {
  title: 'SEO Hub',
  robots: { index: false, follow: false },
};

export default function SeoLayout({ children }: { children: ReactNode }) {
  return children;
}
