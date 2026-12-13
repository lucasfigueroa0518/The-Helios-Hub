import { Suspense } from 'react';

import '@/components/ui/hx.css';
import '@/components/hub-home/home.css';

import { HomeSiteStats } from '@/components/hub-home/HomeSiteStats';
import { HubHome } from '@/components/hub-home/HubHome';
import { LoginForm } from '@/app/login-form';
import { loadHome } from '@/lib/home/loadHome';
import { loadSocialHome } from '@/lib/home/loadSocialHome';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await getSession();

  if (session) {
    const [data, social] = await Promise.all([
      loadHome(session.userId, session.email),
      loadSocialHome(new Date()),
    ]);
    return <HubHome data={data} social={social} site={<Suspense fallback={null}><HomeSiteStats /></Suspense>} />;
  }

  return (
    <Suspense
      fallback={(
        <div className="login-page">
          <div className="login-page__atmosphere" aria-hidden="true" />
          <p className="login-page__loading">Loading…</p>
        </div>
      )}
    >
      <LoginForm />
    </Suspense>
  );
}
