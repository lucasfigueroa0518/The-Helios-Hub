import { CommentBotCard } from '@/components/social-hub/health/CommentBotCard';
import { DayRows } from '@/components/social-hub/health/DayRows';
import { plain } from '@/components/social-hub/health/hx';
import { ProblemsList } from '@/components/social-hub/health/ProblemsList';
import { ReadinessRings } from '@/components/social-hub/health/ReadinessRings';
import { HubLink } from '@/components/social-hub/nav/HubNav';
import { briefFor } from '@/lib/social-hub/health/brief';
import type { DayHealthModel } from '@/lib/social-hub/health/day/model';

/**
 * Health (planning/Social Hub/2026-11-29-health-tab/plan.md): live, one square per type per day. Green: every run
 * that day worked and every slot went out. Red: something didn't. Grey: nothing to do, or a planned no-post.
 */
export function HealthScreen({ model, base, unread = [] }: { model: DayHealthModel; base: string; unread?: string[] }) {
  const days = model.rows[0]?.blocks.map((b) => b.day) ?? [];
  const briefs = Object.fromEntries([...model.problems, ...model.fixed].map((p) => [p.key, briefFor(p)]));
    return (
    <div className="hx sh-ops">
      <header className="sh-ops-hero">
        <h1 className="hx-title sh-ops-big">
          {model.clean ? <span className="sh-ops-good">{plain(model.headline)}</span> : plain(model.headline)}{' '}
          {model.emphasis ? <em>{model.emphasis}</em> : null}
        </h1>
        <p className="sh-ops-meta">{model.eyebrow}</p>
        {model.lede.length ? (
          <ul className="sh-ops-lede sh-ops-lede--list">{model.lede.map((l) => <li key={l}>{l}</li>)}</ul>
        ) : null}
        {model.chips.length > 0 && (
          <p className="sh-ops-chips">
            {model.chips.map((c, i) => (
              <span key={c.id}>{i > 0 ? <span aria-hidden="true"> · </span> : null}<span className={c.bad ? 'is-bad' : undefined}>{plain(c.text)}</span></span>
            ))}
          </p>
        )}
        {unread.length ? <p className="sh-ops-unread">Couldn&apos;t read: {unread.join(', ')}. Those squares may be missing events.</p> : null}
      </header>

      <section aria-labelledby="h-days">
        <div className="sh-ops-sechead">
          <h2 id="h-days" className="hx-section-title">Each type, day by day</h2>
          <nav className="hx-seg" aria-label="Window">
            <HubLink className="hx-seg__opt" href={`${base}/health`} history="replace" aria-current={model.windowDays === 14 ? 'page' : undefined}>14 days</HubLink>
            <HubLink className="hx-seg__opt" href={`${base}/health?nights=30`} history="replace" aria-current={model.windowDays === 30 ? 'page' : undefined}>30 days</HubLink>
          </nav>
        </div>
        <p className="sh-ops-sub">
          One square per day. <b className="sh-ops-key is-worked">Green</b>: every run that day worked and every slot went out.{' '}
          <b className="sh-ops-key is-failed">Red</b>: a run failed or a slot didn&apos;t go out.{' '}
          <b className="sh-ops-key is-none">Grey</b>: nothing to do, or a planned no-post. Today stays outlined until it&apos;s decided. Hover a square to see what happened.
        </p>
        <DayRows rows={model.rows} />
      </section>

      <ProblemsList problems={model.problems} fixed={model.fixed} briefs={briefs} clean={model.clean} nights={days} />

      <ReadinessRings readiness={model.readiness} />

      <CommentBotCard />
    </div>
  );
}
