import { CircleCheck } from 'lucide-react';
import Link from 'next/link';

import { InfoPop } from '@/components/social-hub/cost/InfoPop';
import { CopyBrief } from '@/components/social-hub/health/CopyBrief';
import { ToneWord } from '@/components/social-hub/health/hx';
import { ListRow } from '@/components/ui/parts';
import { FIXED_AFTER, type Problem } from '@/lib/social-hub/health/problems';
import { addDays } from '@/lib/social-hub/time';

/** "Oct 3" from a night key. */
const shortDay = (night: string) => new Date(`${night}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

const DOT: Record<Problem['tone'], string> = { current: 'failed', healed: 'short', warning: 'short', quiet: 'none' };

/** Problems and Fixed as row cards (server-rendered; only Copy for Claude and the ⓘ run in the browser). */
export function ProblemsList({ problems, fixed, briefs, base, nights }: { problems: Problem[]; fixed: Problem[]; briefs: Record<string, string>; base: string; nights: string[] }) {
  return (
    <>
      <section aria-labelledby="h-problems">
        <div className="sh-ops-sechead is-start">
          <h2 id="h-problems" className="hx-section-title">Problems</h2>
          <InfoPop title="What's in Problems?" label="What is this?">
            Each row is one kind of failure. Every time the same thing goes wrong (same type, same stage, same reason), it&apos;s counted on the same row instead of being listed again.
            <dl>
              <dt>Dot</dt><dd>Red broke something last night · yellow healed or heads-up · grey quiet lately</dd>
              <dt>Strip</dt><dd>The last 14 nights; a tick marks each night it happened</dd>
              <dt>Count</dt><dd>Times in the window, and when it first appeared</dd>
              <dt>Back again</dt><dd>It returned after a quiet stretch, so a fix didn&apos;t hold</dd>
              <dt>Healed</dt><dd>The system recovered on its own (e.g. retried)</dd>
              <dt>Fixed</dt><dd>Quiet for 7 nights after a change. It moves to Fixed.</dd>
            </dl>
          </InfoPop>
        </div>
        <p className="sh-ops-sub">What keeps going wrong, newest first.</p>
        {problems.length === 0 ? (
          <p className="sh-ops-sheet sh-ops-none">Nothing new last night.</p>
        ) : (
          <ul className="hx-list sh-ops-issues">
            {problems.map((p) => (
              <ListRow
                key={p.key}
                pos={<span className={`sh-ops-dot is-${DOT[p.tone]}${p.tone === 'current' ? ' is-pulse' : ''}`} aria-hidden="true" />}
                title={(
                  <>
                    {p.title}
                    {p.state === 'open' && p.backAgain ? <ToneWord tone="failed">Back again</ToneWord> : p.tone === 'healed' ? <span className="sh-ops-tone">Healed</span> : null}
                  </>
                )}
                meta={(
                  <>
                    {p.latest.rawError ? <><span>{clip(p.latest.rawError, 90)}</span><span aria-hidden="true"> · </span></> : null}
                    <Link className="sh-ops-link" href={`${base}/health/night/${p.lastSeen}`}>See items</Link>
                    <span aria-hidden="true"> · </span>
                    <CopyBrief text={briefs[p.key] ?? ''} />
                  </>
                )}
                state={(
                  <span className="sh-ops-iss__state">
                    <span className="sh-ops-strip" role="img" aria-label={`Happened on ${p.count} of the last ${nights.length} nights`}>
                      {nights.map((n) => (
                        <i key={n} className={p.nights.includes(n) ? (p.latest.severity === 'failed' ? 'is-failed' : 'is-short') : undefined} />
                      ))}
                    </span>
                    <span className="sh-ops-count"><b>{p.count}×</b>first {shortDay(p.firstSeen)}</span>
                  </span>
                )}
              />
            ))}
          </ul>
        )}
      </section>

      {fixed.length > 0 && (
        <section aria-labelledby="h-fixed">
          <div className="sh-ops-sechead"><h2 id="h-fixed" className="hx-section-title">Fixed</h2></div>
          <p className="sh-ops-sub">Problems that stopped happening. Proof the fixes worked.</p>
          <ul className="hx-list sh-ops-fixedlist">
            {fixed.map((p) => (
              <ListRow
                key={p.key}
                pos={<CircleCheck className="sh-ops-ok" aria-hidden="true" />}
                title={p.title}
                meta={p.state === 'almost'
                  ? `Quiet ${p.quietNights} nights · 1 more to confirm`
                  : `Fixed ${shortDay(addDays(p.lastSeen, FIXED_AFTER))} · quiet ${p.quietNights} nights · was ${p.count}×`}
                state={<span className="hx-row__note">{p.state === 'almost' ? 'Almost' : 'Fixed'}</span>}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
