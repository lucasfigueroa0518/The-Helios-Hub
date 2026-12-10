import { redirect } from 'next/navigation';
import { AnalyticsHub } from '@/app/hub/analytics-hub';
import { getSession } from '@/lib/session';
import '@/app/hub/css/analytics-conversations.css';

export default async function HubAnalyticsPage() {
  const session = await getSession();
  if (!session) redirect('/');
  return <AnalyticsHub />;
}
