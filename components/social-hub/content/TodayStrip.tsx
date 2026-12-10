import { ArrowUpRight } from 'lucide-react';

import type { AllProgress, ProgressItem } from '@/lib/content-type/progress';
import { missFor, NO_MISSES, type RunMiss, type RunMisses } from '@/lib/content-type/run-misses';
import { stageLabel } from '@/lib/content-type/run-status';
import { CardMedia } from '@/components/social-hub/content/CardMedia';
import { MakeItButton } from '@/components/social-hub/content/MakeItButton';
import { ActionBar } from '@/components/social-hub/house/ActionBar';
import { PostCard } from '@/components/social-hub/nav/PostCard';
import { PostLink } from '@/components/social-hub/nav/PostLink';
import { isApproveAction } from '@/lib/social-hub/views/card-actions';
import { badgeOf } from '@/components/social-hub/post/badge-of';
import { Ghost, type MediaState } from '@/components/ui/media-base';
import { Badge, TypeMark } from '@/components/ui/parts';
import { verticalInfo } from '@/lib/social-hub/verticals';
import type { Vertical } from '@/lib/social-hub/types';
import type { HubPost } from '@/lib/social-hub/types';
import { ideaRef } from '@/lib/social-hub/run-today';
import { cardTimeLine } from '@/lib/social-hub/views/card-time';
import type { QuotaCandidate } from '@/lib/social-hub/views/day-rank';
import { dayWord, displayName } from '@/lib/social-hub/views/format';
import { leadDaysFor } from '@/lib/social-hub/lead';
import type { StorySeries } from '@/lib/social-hub/slots/types';
import { addDays, nyDateOf } from '@/lib/social-hub/time';
import type { Offerer } from '@/lib/social-hub/views/offer';
import { canMakeCard, runForCandidate, runOnMadeCard } from '@/lib/social-hub/views/run-for';
import { isStoryVertical } from '@/lib/social-hub/story-types';

/**
 * Today's Content (spec 2026-10-13 §2): the day's cards in one row, in posting
 * order. A made card shows the content itself (hover to play or step through)
 * and its buttons; a card not made yet shows its idea and Make it, and says
 * why when today's run for it didn't finish (Phase B, B6).
 *
 * On the design system (migration 4): the framed post card; before media exists, the ghost title with its state
 * in a pill (DECISIONS.md 4, 8).
 *
 * `day` (the look-ahead tabs): a later day's cards. Make it, run chips and run
 * misses are today's, so a later day shows none of them; an empty slot says
 * which night makes it (lib/social-hub/lead.ts).
 */

function RunChip({ run }: { run: ProgressItem | null }) {
  if (!run) return null;
  return <span role="status"><Badge state="making">{run.state === 'running' ? stageLabel(run.stage) : 'Queued'}</Badge></span>;
}

function Mark({ vertical }: { vertical: Vertical }) {
  return <TypeMark type={vertical} label={verticalInfo(vertical).label} />;
}

/** No media yet: the title set faintly where it will go, the state in a pill (pick 8). */
function GhostFrame({ vertical, state, title, label }: { vertical: Vertical; state: MediaState; title: string; label?: string }) {
  return (
    <div className={`hx-media hx-media--none${vertical === 'carousels' ? ' hx-media--feed' : ''}`} aria-hidden="true">
      <span className="hx-media__open"><Ghost state={state} title={title} label={label} /></span>
    </div>
  );
}

export function TodayStrip({ candidates, o, runs, now, misses = NO_MISSES, controls = true, day, label = 'Today’s content' }: { candidates: QuotaCandidate[]; o: Offerer; now: Date; runs: AllProgress; misses?: RunMisses; /** False on the preview page: buttons show but can't be clicked, and Make it is hidden. */ controls?: boolean; /** A later New York day (the look-ahead tabs); omitted for today. */ day?: string; label?: string }) {
  const ahead = Boolean(day && day > nyDateOf(now)!);
  return (
    <ul className="sh-home__cards" aria-label={label}>
      {candidates.map((c, i) => {
        const run = ahead ? null : runForCandidate(c, runs);
        return c.post
          ? <Made key={c.post.id} post={c.post} o={o} now={now} run={ahead ? null : runOnMadeCard(c.post, run)} controls={controls} />
          : ahead
            ? <Ahead key={c.idea?.id ?? `${c.vertical}:${c.series ?? i}`} c={c} day={day!} now={now} making={makingFor(c, day!, runs)} />
            : <Pending key={c.idea?.id ?? `${c.vertical}:${c.series ?? i}`} c={c} run={run} miss={missFor(c, misses, run)} controls={controls} />;
      })}
    </ul>
  );
}

function Made({ post, o, now, run, controls }: { post: HubPost; o: Offerer; now: Date; run: ProgressItem | null; controls: boolean }) {
  const offer = o.offer(post);
  const approve = offer.card.primary && isApproveAction(offer.card.primary) ? offer.card.primary : null;
  // Caption strip (2026-12-10): the card shows the type, its state and one round Approve. The title, slot and every
  // other action live in the post drawer, which the card opens.
  return (
    <PostCard id={post.id} className="hx-card sh-strip-card">
      <CardMedia post={post} />
      <div className="sh-strip">
        <div className="sh-strip__l">
          <Mark vertical={post.vertical} />
          {run ? <RunChip run={run} /> : <Badge state={badgeOf(offer.state)}>{offer.state.label}</Badge>}
          <PostLink id={post.id} className="sh-strip__name">{displayName(post)}, {cardTimeLine(post, now)}</PostLink>
        </div>
        {!run && approve ? (
          <ActionBar menu={{ primary: approve, secondary: [], more: [], links: [], offNote: null }} variant="check" showOffNote={false} readOnly={!controls} />
        ) : post.status === 'published' && post.permalink ? (
          <a className="sh-out" href={post.permalink} target="_blank" rel="noreferrer" aria-label="Open on Instagram"><ArrowUpRight size={16} aria-hidden="true" /></a>
        ) : null}
      </div>
    </PostCard>
  );
}

function Pending({ c, run, miss, controls }: { c: QuotaCandidate; run: ProgressItem | null; miss: RunMiss | null; controls: boolean }) {
  const tag = c.rank == null ? null : `#${c.rank} in the queue${c.tag ? ` · ${c.tag.text}` : ''}`;
  const target = isStoryVertical(c.vertical) ? c.seriesId : c.idea ? ideaRef(c.idea.id) : undefined;
  const title = c.idea?.title ?? (c.series ? `${c.series}: today’s set` : 'Open slot: the next run picks its idea');
  return (
    <li className="hx-card">
      <GhostFrame vertical={c.vertical} state={run ? 'making' : 'idle'} title={title} label={miss && !run ? miss.title : undefined} />
      <div className="hx-card__meta">
        <Mark vertical={c.vertical} />
        <span className="hx-card__time">{tag ?? (c.series ? c.series : 'Open slot')}</span>
        <span className="hx-card__title">{title}</span>
        {miss ? <span className="hx-card__hint" role="status">{miss.title}{miss.detail ? `: ${miss.detail}` : ''}</span> : null}
        {run ? <RunChip run={run} /> : !controls ? <span className="hx-card__hint">Make it builds this card.</span> : canMakeCard(c) ? null : <span className="hx-card__hint">Run now makes it.</span>}
      </div>
      {!run && controls && canMakeCard(c) ? <MakeItButton vertical={c.vertical} target={target} /> : null}
    </li>
  );
}

/** The night (New York date) whose run makes this slot's post: the day minus the type's lead days. */
export function nightFor(c: QuotaCandidate, day: string): string {
  const series = isStoryVertical(c.vertical) ? ((c.seriesId?.split(':').pop() ?? null) as StorySeries | null) : null;
  return addDays(day, -leadDaysFor(c.vertical, series));
}

/** A night render already being made for this later day (Explainers target_date, AI Drama night_date). */
export function makingFor(c: QuotaCandidate, day: string, runs: AllProgress): ProgressItem | null {
  if (c.vertical !== 'explainers' && c.vertical !== 'reel_ai_drama') return null;
  return (runs[c.vertical] ?? []).find((r) => r.forDate?.slice(0, 10) === day && r.state !== 'failed') ?? null;
}

/**
 * What a later day's empty slot says. A night run fills its own day through its lead days (lib/social-hub/lead.ts
 * fillDates), so the LAST night that can make a day is that day's own (it runs after midnight, before the day's slots):
 * a later day is never "not made" yet. Steady state: the night `lead` days before; once that night has passed, the
 * next night (tonight) can still make it. A render already being made for the day says so.
 */
export function aheadLine(c: QuotaCandidate, day: string, now: Date, making: ProgressItem | null): string {
  if (making) return making.state === 'running' ? 'Being made now.' : 'Queued to be made.';
  const night = nightFor(c, day);
  const today = nyDateOf(now)!;
  return night > today ? `${runsOn(night, now)} makes it.` : `${runsOn(addDays(today, 1), now)} can still make it.`;
}

/** A later day's empty slot: nothing to make from here; say which night makes it, or that it is being made. */
function Ahead({ c, day, now, making }: { c: QuotaCandidate; day: string; now: Date; making: ProgressItem | null }) {
  const line = aheadLine(c, day, now, making);
  const title = c.series ? `${c.series}: that day’s set` : 'Open slot';
  return (
    <li className="hx-card">
      <GhostFrame vertical={c.vertical} state={making ? 'making' : 'idle'} title={title} />
      <div className="hx-card__meta">
        <Mark vertical={c.vertical} />
        <span className="hx-card__time">{c.series ?? 'Open slot'}</span>
        <span className="hx-card__title">{title}</span>
        {making ? <RunChip run={making} /> : <span className="hx-card__hint">{line}</span>}
      </div>
    </li>
  );
}

/** A night run still ahead: "Tonight’s run" (just after midnight), else "The run early on Tue Nov 17". */
function runsOn(night: string, now: Date): string {
  const word = dayWord(night, now);
  return word === 'Tomorrow' ? 'Tonight’s run' : `The run early on ${word}`;
}
