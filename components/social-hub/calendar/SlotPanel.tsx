'use client';

import { Lock } from 'lucide-react';
import { useState } from 'react';

import { DayTimePicker, Floating, type SlimPost } from '@/components/social-hub/calendar/SlotCard';
import { PostLink } from '@/components/social-hub/nav/PostLink';
import { typeStyle } from '@/components/social-hub/ui/marks';
import { clockLabel } from '@/lib/social-hub/slots/times';
import type { FeedMode } from '@/lib/social-hub/slots/types';
import { chipNames, laterNote, type BoardCard, type BoardColumn } from '@/lib/social-hub/views/week';
import { WEEKDAY_LONG } from '@/lib/social-hub/views/week-edit';
import { isStoryVertical } from '@/lib/social-hub/story-types';

/** A slot's detail panel (opens on click), split from SlotCard so the week board's first load doesn't carry it. */
export default function SlotPanel({ card, column, anchor, flip, editable, dayOptions, timesFor, onClose, onMode, onMove, onRemove, onReset }: {
  card: BoardCard<SlimPost>;
  column: BoardColumn;
  anchor: HTMLElement;
  flip: boolean;
  editable: boolean;
  /** Days a card can move to: index and label. */
  dayOptions: Array<{ day: number; label: string }>;
  /** The start times a day can still take. */
  timesFor: (day: number) => number[];
  onClose: (refocus: boolean) => void;
  onMode: (m: FeedMode) => void;
  onMove: (to: number, minute: number) => void;
  onRemove: () => void;
  onReset: () => void;
}) {
  const names = chipNames(card.vertical, card.series, card.city);
  const when = new Date(`${column.nyDate}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const [to, setTo] = useState(card.day);
  const [minute, setMinute] = useState(card.startMinute);
  const canEdit = editable && !card.locked;
  const what = isStoryVertical(card.vertical) ? `Story · ${names.full}` : names.full;
  const later = laterNote(card);
  return (
    <Floating anchor={anchor} flip={flip} label={what} onClose={onClose}>
      <p className="sh-board__when">{when} · {clockLabel(card.startMinute)}</p>
      <p className="sh-board__status">{card.locked && card.status !== 'posted' ? <Lock size={12} aria-hidden="true" /> : null}<strong>{card.statusText}</strong></p>
      {later ? <p className="sh-subtle">{later}</p> : null}
      {card.booked ? (
        <div className="sh-board__post">
          {card.booked.thumb ? <img src={card.booked.thumb} alt="" width={36} height={36} /> : <span className="sh-board__thumb" style={typeStyle(card.vertical)} aria-hidden="true" />}
          <span className="sh-board__post-name">{card.booked.name}</span>
          <PostLink id={card.booked.id} className="sh-link sh-board__post-open">Open post →</PostLink>
        </div>
      ) : null}
      {card.feedMode ? (
        <div className="sh-board__field">
          <div className="sh-pills" role="group" aria-label="Posts as">
            {(['trial', 'main'] as const).map((m) => (
              <button key={m} type="button" className="sh-pill" aria-pressed={card.feedMode === m} disabled={!canEdit} onClick={() => { if (card.feedMode !== m) onMode(m); }}>
                {m === 'trial' ? 'Trial' : 'Main feed'}
              </button>
            ))}
          </div>
          <p className="sh-subtle">
            {card.feedMode === 'trial'
              ? 'Trial reel: shown to non-followers first; it reaches your followers only if it does well.'
              : 'Main feed: posted to your profile and your followers’ feed.'}
          </p>
        </div>
      ) : null}
      {card.mine ? (
        <p className="sh-board__source">
          You changed this slot for this date.{' '}
          {editable ? <button type="button" className="sh-board__lnk" onClick={onReset}>Reset day</button> : null}
        </p>
      ) : <p className="sh-board__source sh-muted">Comes from the schedule (every {WEEKDAY_LONG[column.weekday]}).</p>}
      {canEdit ? (
        <div className="sh-board__move">
          <DayTimePicker
            dayLabel="Move to"
            days={dayOptions}
            day={to}
            minute={minute}
            times={timesFor(to)}
            onDay={(d) => { setTo(d); const open = timesFor(d); if (!open.includes(minute) && open.length) setMinute(open[0]!); }}
            onMinute={setMinute}
          />
          <button type="button" className="sh-btn" disabled={to === card.day && minute === card.startMinute} onClick={() => onMove(to, minute)}>Move</button>
        </div>
      ) : null}
      {canEdit ? (
        <div className="sh-board__panel-foot">
          <button type="button" className="sh-btn sh-btn--danger" onClick={onRemove}>Remove</button>
        </div>
      ) : !editable ? <p className="sh-subtle">Editing starts when the calendar is switched on.</p> : null}
    </Floating>
  );
}
