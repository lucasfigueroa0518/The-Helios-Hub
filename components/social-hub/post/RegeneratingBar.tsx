'use client';

import { useEffect, useState } from 'react';

import { regeneratingLine } from '@/lib/content-type/pool-rules';
import { elapsedSeconds, type RunSnapshot } from '@/lib/content-type/run-status';

/**
 * The bar a post shows while it regenerates (D6): "Regenerating · this post is unavailable until the new version is
 * ready", the time so far (ticking once a second) and the type's usual time from past runs, when there is one. The post
 * panel and the full post page both draw it. Plain text in the page's own run line; no new colour or motion.
 */
export function RegeneratingBar({ run, usualSeconds, className = 'pl-run' }: {
  run: Pick<RunSnapshot, 'state' | 'requestedAt' | 'startedAt'>;
  usualSeconds?: number | null;
  className?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const line = regeneratingLine(elapsedSeconds(run, now), usualSeconds);
  return (
    <p className={className} role="status">
      {line.head}
      {line.time ? <span className="pl-meta"> · {line.time}</span> : null}
    </p>
  );
}
