import '@/app/reels/reels.css';
import '@/app/explainers/explainers.css';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { SettingsForm, TAB_KEYS } from '@/app/explainers/settings/settings-form';
import { Section } from '@/app/reels/ui';
import { explainersDb } from '@/lib/explainers/connection';
import { loadSettingsView } from '@/lib/explainers/overview';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Advanced settings · Explainers',
  robots: { index: false, follow: false },
};

/**
 * Explainers' advanced settings: models, voice, idea and pool knobs, Mode. The Settings tab (/explainers?tab=settings)
 * keeps the short list (TAB_KEYS); the tab's State owns auto-render and the Calendar owns how many a day.
 */
export default async function ExplainersAdvancedSettingsPage() {
  // Started with the session check (not after it); nothing renders until the session passes.
  const loading = explainersDb()
    .then(loadSettingsView)
    .catch((error) => ({ error: error instanceof Error ? error.message : String(error) }));
  const session = await getSession();
  if (!session) redirect('/');
  const loaded = await loading;

  return (
    <div className="rh">
      <div className="rh__inner">
        <header className="rh__head">
          <div>
            <p className="rh__kicker"><Link href="/explainers?tab=settings">Explainers settings</Link></p>
            <h1 className="rh__title">Advanced settings</h1>
          </div>
        </header>
        {'error' in loaded ? (
          <p className="rh-empty">Could not load settings: {loaded.error}</p>
        ) : (
          <>
            <SettingsForm initial={loaded.settings} hide={[...TAB_KEYS, 'auto_render', 'daily_render_cap']} />
            <div className="ex-settings">
              <Section title="Theme brief">
                <p className="rh-muted">
                  {loaded.settings.theme_brief_version} · E-14 · read-only. New versions are added, never edited.
                </p>
                <pre className="ex-brief">{loaded.themeBrief}</pre>
              </Section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
