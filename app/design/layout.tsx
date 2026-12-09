import { Inter } from 'next/font/google';

import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import './design.css';

const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-inter', display: 'swap' });

export const metadata = { title: 'Design system · The Helios Hub' };

export default function DesignLayout({ children }: { children: React.ReactNode }) {
  return <div className={`hx ds ${inter.variable}`}>{children}</div>;
}
