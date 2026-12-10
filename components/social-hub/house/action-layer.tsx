'use client';

import { Archive, Ban, CalendarClock, CalendarPlus, CalendarX, Check, RefreshCw, Send, type LucideIcon } from 'lucide-react';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

import { menuSide, type MenuSide } from '@/components/social-hub/house/menu-side';
import { Button } from '@/components/ui/Button';
import { ConfirmCard } from '@/components/ui/ConfirmCard';
import { MenuItem } from '@/components/ui/Menu';
import { fetchDaySpend } from '@/lib/content-type/day-spend-client';
import { hasDaySpend } from '@/lib/content-type/day-spend-types';
import type { DaySpend } from '@/lib/content-type/day-spend';
import type { OfferedAction, PostPlan, SlotChoice } from '@/lib/social-hub/views/actions';

/**
 * What ActionBar opens: the More menu, the confirm card and the slot picker. Its own chunk, loaded when the bar is
 * first hovered, focused or pressed, so a page that only shows the bar doesn't ship them (CLAUDE.md, Same or faster).
 */

/** The icon each action carries in the More menu (menu A, with icons). */
const ICON: Record<PostPlan['action'], LucideIcon> = {
  approveCarousel: Check,
  approveTrialReel: Check,
  approveContent: Check,
  hardPublish: Send,
  hardRegenerate: RefreshCw,
  reject: Ban,
  archive: Archive,
  place: CalendarPlus,
  reschedule: CalendarClock,
  unschedule: CalendarX,
};

/** Closes on a press outside `root` or on Escape. */
function useDismiss(root: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [root, close]);
}

/** The More menu's list; a turned-off item says why under it. Hangs from whichever edge of the trigger has room. */
export function MoreList({ actions, root, onPick, onClose, onSide }: {
  actions: OfferedAction[];
  root: RefObject<HTMLDivElement | null>;
  onPick: (a: OfferedAction) => void;
  onClose: () => void;
  onSide: (side: MenuSide) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useDismiss(root, onClose);
  useLayoutEffect(() => {
    const place = () => {
      if (root.current && list.current) onSide(menuSide(root.current.getBoundingClientRect(), list.current.offsetWidth, clipBox(root.current)));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [root, onSide]);
  return (
    <div ref={list} className="hx-menu" role="menu" aria-label="More actions">
      {actions.map((a) => (
        <Fragment key={a.key}>
          <MenuItem icon={ICON[a.plan.action]} danger={a.danger} disabled={Boolean(a.disabled)} title={a.disabled ?? undefined} onClick={() => onPick(a)}>
            {a.label}
          </MenuItem>
          {a.disabled ? <span className="sh-actions__why sh-actions__why--menu">{a.disabled}</span> : null}
        </Fragment>
      ))}
    </div>
  );
}

/**
 * The small confirm card under the bar (brand/style.md, Confirming). A rerun on a type with a daily cap also draws
 * today's spend, read when the card opens. In a scrolling strip the card would be clipped: it floats fixed at the
 * bar (`onFloat` sets the anchor's position) and follows the bar as the page scrolls.
 */
export function Confirm({ action, anchor, align, onRun, onClose, onFloat }: {
  action: OfferedAction;
  anchor: RefObject<HTMLDivElement | null>;
  align: 'start' | 'end';
  onRun: (a: OfferedAction) => void;
  onClose: () => void;
  onFloat: (style: CSSProperties | null) => void;
}) {
  const [spend, setSpend] = useState<DaySpend | null>(null);
  useDismiss(anchor, onClose);

  useLayoutEffect(() => {
    const el = anchor.current;
    if (!el || !clipBox(el).clipped) return undefined;
    const place = () => {
      const box = el.getBoundingClientRect();
      onFloat(align === 'end'
        ? ({ '--hx-float-top': `${box.bottom + 10}px`, '--hx-float-right': `${window.innerWidth - box.right}px` } as CSSProperties)
        : ({ '--hx-float-top': `${box.bottom + 10}px`, '--hx-float-left': `${box.left}px` } as CSSProperties));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      onFloat(null);
    };
  }, [anchor, align, onFloat]);

  useEffect(() => {
    const vertical = action.plan.body.vertical;
    if (action.plan.action !== 'hardRegenerate' || typeof vertical !== 'string' || !hasDaySpend(vertical)) return undefined;
    const ctl = new AbortController();
    fetchDaySpend(vertical, ctl.signal).then(setSpend, () => setSpend(null));
    return () => ctl.abort();
  }, [action]);

  return (
    <ConfirmCard question={action.confirmTitle ?? `${action.label}?`} note={action.plan.confirm} spent={spend?.spentUsd} budget={spend?.capUsd} onEscape={onClose}>
      <Button
        variant={action.danger ? 'secondary' : 'primary'}
        size="sm"
        autoFocus
        onClick={() => {
          onClose();
          onRun(action);
        }}
      >
        {action.label}
      </Button>
      <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
    </ConfirmCard>
  );
}

/** The slot picker: a choice, not a yes/no, so it stays a dialog. Opens as it mounts. */
export function Picker({ action, onRun, onClose }: {
  action: OfferedAction;
  onRun: (a: OfferedAction, extra: Record<string, string>) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [choice, setChoice] = useState<SlotChoice | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const free = choice?.state === 'free';
  return (
    <dialog ref={dialog} className="hx hx-dialog sh-picker" aria-labelledby={titleId} onClose={onClose}>
      <h2 className="hx-dialog__title" id={titleId}>{action.confirmTitle ?? 'Pick a slot'}</h2>
      <p className="hx-dialog__note">Pick one of today’s remaining windows.</p>
      {action.slots ? <SlotPicker slots={action.slots} value={choice} onChange={setChoice} /> : null}
      <div className="hx-dialog__acts">
        <Button variant="ghost" onClick={() => dialog.current?.close()}>Cancel</Button>
        <Button
          variant="primary"
          disabled={!free}
          onClick={() => {
            dialog.current?.close();
            if (choice) onRun(action, { nyDate: choice.nyDate, slot: choice.slot });
          }}
        >
          {free ? `${action.key === 'reschedule' ? 'Move' : 'Schedule'} for ${choice.dayLabel} ${choice.label.toLowerCase()}` : 'Pick a free window'}
        </Button>
      </div>
    </dialog>
  );
}

/** Today's remaining windows for the type; taken ones are shown unavailable. */
function SlotPicker({ slots, value, onChange }: { slots: SlotChoice[]; value: SlotChoice | null; onChange: (s: SlotChoice) => void }) {
  const days = [...new Set(slots.map((s) => s.nyDate))];
  if (days.length === 0) return <p className="sh-subtle">No windows left today. Post now or Reject instead.</p>;
  return (
    <div className="sh-picker__days" role="radiogroup" aria-label="Windows">
      {days.map((day) => {
        const mine = slots.filter((s) => s.nyDate === day);
        return (
          <div key={day} className="sh-picker__day">
            <span className="sh-picker__label">{mine[0]!.dayLabel}</span>
            <div className="sh-pills">
              {mine.map((s) => (
                <button
                  key={s.slot}
                  type="button"
                  role="radio"
                  aria-checked={value?.nyDate === s.nyDate && value.slot === s.slot}
                  className="sh-pill"
                  aria-pressed={value?.nyDate === s.nyDate && value.slot === s.slot}
                  disabled={s.state !== 'free'}
                  onClick={() => onChange(s)}
                  title={s.state === 'taken' ? 'Taken' : s.state === 'current' ? 'Where it is now' : undefined}
                >
                  {s.label} <span className="sh-muted">{s.range}</span>{s.state === 'current' ? ' · now' : s.state === 'taken' ? ' · taken' : ''}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The visible span left by any scrolling or clipping boxes around `el`, and whether there are any (a card would be cut off inside one). */
function clipBox(el: HTMLElement): { left: number; right: number; clipped: boolean } {
  let clipped = false;
  let left = 0;
  let right = window.innerWidth;
  const clips = (value: string) => value === 'auto' || value === 'hidden' || value === 'scroll' || value === 'clip';
  for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (!clips(style.overflowX) && !clips(style.overflowY)) continue;
    if (node !== document.body) clipped = true;
    const box = node.getBoundingClientRect();
    left = Math.max(left, box.left);
    right = Math.min(right, box.right);
  }
  return { left, right, clipped };
}
