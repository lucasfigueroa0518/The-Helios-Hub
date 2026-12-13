import Link from 'next/link';
import { ArrowRight, ImageIcon, Music2, TriangleAlert } from 'lucide-react';

import { RunsRefresh } from '@/components/social-hub/content/RunsRefresh';
import { RunTodayButton } from '@/components/social-hub/content/HubControls';
import { TodayStrip } from '@/components/social-hub/content/TodayStrip';
import { DataNotes } from '@/components/social-hub/DataNotes';
import { HubLink } from '@/components/social-hub/nav/HubNav';
import { PostLink } from '@/components/social-hub/nav/PostLink';
import { PageHead } from '@/components/social-hub/ui/PageHead';
import { Badge, EmptyState, ListRow, TypeMark } from '@/components/ui/parts';
import type { AllProgress } from '@/lib/content-type/progress';
import type { RunMisses } from '@/lib/content-type/run-misses';
import type { HubDataset } from '@/lib/social-hub/dataset';
import { firstDeadline } from '@/lib/social-hub/health/approvals';
import { clock, dayWord, plural, relative, when } from '@/lib/social-hub/views/format';
import { addDays } from '@/lib/social-hub/time';
import type { LibrariesModel } from '@/lib/social-hub/views/libraries';
import { offerer } from '@/lib/social-hub/views/offer';
import { poolStale, poolSummaries, type PoolSummary } from '@/lib/social-hub/views/pools';
import { allQuotaCandidates } from '@/lib/social-hub/views/day-rank';
import { inFlightKey, inFlightRuns, runningSummary } from '@/lib/social-hub/views/run-for';
import { contentModel } from '@/lib/social-hub/views/today';
import { typeHref, verticalInfo } from '@/lib/social-hub/verticals';

/**
 * Content (BRIEFS.md §1): the morning check. What needs a person, what's
 * going out today, then how full the tank is.
 *
 * Look-ahead tabs (2026-11-15): Today and the next AHEAD_DAYS days, the window made-ahead types fill
 * (lib/social-hub/lead.ts), so a person can review and approve them early. `?ahead=1|2`; not `?day`,
 * which old links use for the calendar. Run now fills today, so it shows on Today only.
 */
export const AHEAD_DAYS = 2;

/** `?ahead=` → 0 (today) … AHEAD_DAYS; anything else is today. */
export function aheadParam(value: string | undefined): number {
  const n = value && /^\d$/.test(value) ? Number(value) : 0;
  return n >= 0 && n <= AHEAD_DAYS ? n : 0;
}

export function ContentScreen({ dataset, base, now, libraries, progress, misses, controls = true, ahead = 0 }: { dataset: HubDataset; base: string; now: Date; libraries: LibrariesModel; progress?: AllProgress; misses?: RunMisses; controls?: boolean; /** Days after today shown in the strip (0: today). */ ahead?: number }) {
  const runs: AllProgress = progress ?? { carousels: [], stories: [], explainers: [], last_few_days: [], ai_events: [], field_notes: [] };
  const inFlight = Object.values(runs).some((items) => items.length > 0);
  const summary = runningSummary(runs);
  const m = contentModel(dataset, now);
  const o = offerer(dataset, now);
  const day = addDays(m.today, ahead);
  const later = ahead > 0;
  // Every type's quota candidates for the day: what holds its slots, then the top of its ranking (Promote / Demote applied);
  // a later day shows only what is made or booked for it.
  const today = allQuotaCandidates(dataset, now, later ? day : undefined);
  // The count is today's cards still waiting on approval, so it matches the cards' Needs you badges (2026-10-13).
  const waiting = today.flatMap((c) => (c.post && o.offer(c.post).state.id === 'needs_you' ? [c.post] : []));
  const toApprove = waiting.length;
  // The soonest of those deadlines (a slot's time, else the type's last window today), so the morning check says how long there is.
  const first = firstDeadline(waiting, now);
  const dateLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(',', '');
  const dayName = later ? dayWord(day, now) : 'Today';
  // "Tomorrow · Mon Nov 16"; a day two out is already a date ("Tue Nov 17"), so no second copy.
  const todayLabel = dayName === dateLabel(day) ? undefined : dateLabel(day);
  const stripTitle = !later ? 'Today’s Content' : dayName === 'Tomorrow' ? 'Tomorrow’s Content' : `Content for ${dayName}`;
  const booked = today.filter((c) => c.locked).length;
  // Comment bot (lib/comments): replies waiting for a tap, linking to the post with the most.
  const withReplies = dataset.posts.filter((p) => p.repliesWaiting).sort((x, y) => (y.repliesWaiting ?? 0) - (x.repliesWaiting ?? 0));
  const replies = { total: withReplies.reduce((n, p) => n + (p.repliesWaiting ?? 0), 0), first: withReplies[0] ?? null };
  const tabs = Array.from({ length: AHEAD_DAYS + 1 }, (_, i) => ({ i, label: i === 0 ? 'Today' : dayWord(addDays(m.today, i), now) }));

  return (
    <div className="hx sh-home">
      <PageHead
        title={dayName}
        aside={todayLabel}
        after={<DataNotes dataset={dataset} />}
        actions={controls && !later ? <RunTodayButton /> : undefined}
        meta={(
          <>
            {later ? <><strong>{booked}</strong> of {today.length} slots booked</> : <><strong>{m.plan.filled}</strong> of {m.plan.slots} slots filled</>}
            {' · '}
            {toApprove ? <><span className="sh-needs-count">{toApprove} to approve</span>{first ? ` · first by ${clock(first.toISOString())}` : null}</> : 'nothing to approve'}
            {summary.length ? <> · <strong>{summary.join(' · ')}</strong></> : null}
            {replies.total ? <> · <PostLink id={replies.first!.id} label={`${replies.total} comment replies need you. Open the post`}><Badge state="needs">{plural(replies.total, 'reply', 'replies')} waiting</Badge></PostLink></> : null}
          </>
        )}
      />
      <nav className="hx-seg sh-home__days" aria-label="Day">
        {tabs.map((t) => (
          <HubLink key={t.i} className="hx-seg__opt" href={t.i ? `${base}?ahead=${t.i}` : base} aria-current={t.i === ahead ? 'page' : undefined} history="replace">{t.label}</HubLink>
        ))}
      </nav>
      {/* The preview reads fixtures: nothing to poll, and the API would answer 401. */}
      {controls ? <RunsRefresh active={inFlight} known={inFlightKey(runs)} runs={inFlightRuns(runs)} /> : null}

      <section className="sh-section" aria-labelledby="today-strip">
        <div className="sh-section__head">
          <h2 className="sh-title" id="today-strip">{stripTitle}<span className="sh-count">{today.length}</span></h2>
          <Link className="sh-out" href={later ? `${base}/calendar?week=${weekOf(day)}` : `${base}/calendar`}>Calendar <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        {today.length === 0 ? (
          later ? (
            <EmptyState title={`No slots on ${dateLabel(day)}`}>The calendar has nothing scheduled that day.</EmptyState>
          ) : (
            <EmptyState title="No candidates for today yet">
              {m.next ? <>Next post: {when(m.next.publishAt, now)}. </> : null}
              {controls ? 'Run now makes what today’s quotas still need.' : null}
            </EmptyState>
          )
        ) : (
          <TodayStrip candidates={today} o={o} now={now} runs={runs} misses={misses} controls={controls} day={later ? day : undefined} label={stripTitle} />
        )}
      </section>

      <section className="sh-section" aria-labelledby="pools">
        <div className="sh-section__head">
          <h2 className="sh-title" id="pools">Idea pools</h2>
        </div>
        <ul className="hx-list sh-home__pools">
          {poolSummaries(dataset.ideas, dataset.posts, dataset.adjustments).map((p) => <PoolRow key={p.vertical} pool={p} base={base} now={now} running={runs[p.vertical as keyof AllProgress] ?? []} />)}
        </ul>
      </section>

      <section className="sh-section" aria-labelledby="libraries">
        <div className="sh-section__head">
          <h2 className="sh-title" id="libraries">Libraries</h2>
        </div>
        <ul className="hx-list">
          <LibraryRow
              href={`${base}/content/library/music`}
              icon={<Music2 aria-hidden="true" />}
              title="Music pool"
              line={libraries.music.present
                ? `${plural(libraries.music.songs.length, 'trending sound')} for Text on Screen${libraries.music.lastIngest?.finishedAt ? ` · refreshed ${relative(libraries.music.lastIngest.finishedAt, now)}` : ''}`
                : 'Not set up on this database yet.'}
            />
            <LibraryRow
              href={`${base}/content/library/photos`}
              icon={<ImageIcon aria-hidden="true" />}
              title="Photo bank"
              line={libraries.photos.present
                ? `${plural(libraries.photos.stored, 'photo')} · ${libraries.photos.reusable.toLocaleString('en-US')} reusable · +${libraries.photos.addedLast7d} this week`
                : 'Starts filling once photo capture is switched on.'}
            />
        </ul>
      </section>
    </div>
  );
}

/** One pool as a one-line row card (pick 14): its type, big, with the idea count in grey; the refill line on the right, failed-toned once refills stop. */
function PoolRow({ pool, base, now, running }: { pool: PoolSummary; base: string; now: Date; running: NonNullable<AllProgress[keyof AllProgress]> }) {
  const info = verticalInfo(pool.vertical);
  return (
    <ListRow
      href={typeHref(pool.vertical, base)}
      title={<><TypeMark type={pool.vertical} label={info.label} /><span className="sh-home__count">{plural(pool.open, 'idea')}</span></>}
      state={running.length ? (
        <span role="status"><Badge state="making">{running.some((r) => r.state === 'running') ? 'Running' : 'Queued'}{running.length > 1 ? ` · ${running.length}` : ''}</Badge></span>
      ) : poolStale(pool.lastRefill, now, pool.vertical) ? (
        // A pool that stopped refilling is a pipeline problem: say so in the failed tone, not quiet grey (critique 2026-10-08).
        <span className="hx-row__note hx-row__note--failed"><TriangleAlert aria-hidden="true" />No refill in {relative(pool.lastRefill, now).replace(/ ago$/, '')}</span>
      ) : (
        <span className="hx-row__note">{pool.lastRefill ? `Refilled ${relative(pool.lastRefill, now)}` : 'No refill recorded'}</span>
      )}
      actions={<ArrowRight aria-hidden="true" />}
    />
  );
}

function LibraryRow({ href, icon, title, line }: { href: string; icon: React.ReactNode; title: string; line: string }) {
  return <ListRow href={href} pos={icon} title={title} meta={line} actions={<ArrowRight aria-hidden="true" />} />;
}

/** The Monday that starts `nyDate`'s calendar week (the calendar's `?week=`). */
function weekOf(nyDate: string): string {
  const dow = new Date(`${nyDate}T12:00:00Z`).getUTCDay();
  return addDays(nyDate, -((dow + 6) % 7));
}
