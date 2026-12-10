import { Panel } from '@/components/ui/parts';

type Tone = 'ok' | 'wait' | 'error' | 'paused' | 'run';

const LABEL: Record<Tone, string> = {
  ok: 'Healthy',
  wait: 'Waiting',
  error: 'Needs attention',
  paused: 'Paused',
  run: 'Running',
};

function StatusRow({ title, tone, detail }: { title: string; tone: Tone; detail: string }) {
  return (
    <div className="dbx-split">
      <div>
        <p className="dbx-split__title">{title}</p>
        <p className="dbx-split__note">{detail}</p>
      </div>
      <span className={`dbx-state dbx-state--${tone === 'run' ? 'ok' : tone}`}>
        <i aria-hidden="true" />
        {LABEL[tone]}
      </span>
    </div>
  );
}

function formatUtc(date: Date): string {
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()} at ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

export default function BackgroundHealth({
  githubRepo,
  githubLastSyncAt,
  lastSyncError,
  cronEnabled,
  cronStatus,
  lastUpdateAt,
}: {
  githubRepo: string;
  githubLastSyncAt: Date | null;
  lastSyncError: string | null;
  cronEnabled: boolean;
  cronStatus: string;
  lastUpdateAt: Date | null;
}) {
  const running = cronStatus === 'RUNNING';

  let syncTone: Tone = 'wait';
  let syncDetail: string;
  if (!githubRepo) {
    syncTone = 'wait';
    syncDetail =
      'No GitHub repo linked. The daily cloud worker has nothing to sync until one is added.';
  } else if (lastSyncError) {
    syncTone = 'error';
    syncDetail = lastSyncError;
  } else if (running) {
    syncTone = 'run';
    syncDetail = 'The cloud worker is syncing this repo now.';
  } else if (githubLastSyncAt) {
    syncTone = 'ok';
    syncDetail = `Last synced ${formatUtc(githubLastSyncAt)}. Next daily pass after 09:00 UTC.`;
  } else {
    syncTone = 'wait';
    syncDetail =
      'Not synced yet. The cloud worker runs a daily pass after 09:00 UTC, and also picks up a new project shortly after it is created.';
  }

  let aiTone: Tone = 'wait';
  let aiDetail: string;
  if (!cronEnabled) {
    aiTone = 'paused';
    aiDetail = 'Automatic summaries are paused. The worker still syncs GitHub, but will not write a client-facing update.';
  } else if (running) {
    aiTone = 'run';
    aiDetail = 'The cloud worker is generating a client-facing summary now.';
  } else if (lastUpdateAt) {
    aiTone = 'ok';
    aiDetail = `Last summary ${formatUtc(lastUpdateAt)}. A new one is written when the daily pass finds fresh activity (at most every 47 hours).`;
  } else {
    aiTone = 'wait';
    aiDetail =
      'No summary yet. The first one appears after the worker finds GitHub activity for this project.';
  }

  return (
    <Panel>
      <p className="dbx-note">
        GitHub sync and AI summaries run on the always-on cloud worker. They are not triggered from this page.
      </p>
      <StatusRow title="GitHub sync" tone={syncTone} detail={syncDetail} />
      <StatusRow title="AI context update" tone={aiTone} detail={aiDetail} />
    </Panel>
  );
}
