import type { Metadata } from 'next';

/* The client view's look (Roboto, dashboards.css) loads in d/layout.tsx only; admin pages are on the hub design
   system (migration 10), so they no longer pay for either. */
export const metadata: Metadata = {
  title: 'Helios Dashboards',
  robots: { index: false, follow: false },
  icons: { icon: '/icon.png', apple: '/icon.png' },
};

export default function DashboardsRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
