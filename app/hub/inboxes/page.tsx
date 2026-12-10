import { redirect } from 'next/navigation';

import { InboxesHub } from '@/app/hub/inboxes-hub';
import { getSession } from '@/lib/session';
import '@/app/hub/css/queue-inboxes.css';

export default async function HubInboxesPage() {
  const session = await getSession();
  if (!session) redirect('/');
  return <InboxesHub />;
}
