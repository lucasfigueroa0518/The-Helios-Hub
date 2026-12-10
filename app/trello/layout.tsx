import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getSession } from '@/lib/session';

import '@/components/ui/hx.css';
import './trello.css';
import './trello-dark-theme.css';

export const metadata: Metadata = {
  title: 'Trello',
  robots: { index: false, follow: false },
};

export default async function TrelloLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect('/');

  return <div className="trello-root hx tr-hx">{children}</div>;
}
