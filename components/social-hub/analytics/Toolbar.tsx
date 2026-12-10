'use client';

import { CalendarRange } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { useHubParams } from '@/components/social-hub/nav/HubNav';
import { Menu } from '@/components/social-hub/ui/Menu';
import { addDays } from '@/lib/social-hub/time';
import { shortDate } from '@/lib/social-hub/views/format';

const RANGES = [
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
  { id: 'all', label: 'All' },
];

/**
 * One quiet row above the answer (DESIGN.md: never a filter form first):
 * the range as a track, a custom range in a popover, the metric that ranks things.
 * Every change keeps the scroll position and starts the table at page 1.
 */
export function Toolbar({ range, from, to, today, metric, metrics, extra }: {
  range: string;
  from: string | null;
  to: string;
  /** The last day there can be data for: the end can't go past it. */
  today: string;
  metric: string;
  metrics: Array<{ value: string; label: string }>;
  extra?: React.ReactNode;
}) {
  const { set } = useHubParams();
  const [open, setOpen] = useState(false);
  // Prefilled from the range on screen (All has no start: the end's 30 days stand in).
  const [f, setF] = useState(from ?? addDays(to, -29));
  const [t, setT] = useState(to);
  const sent = useRef(false);
  useEffect(() => {
    // Each time the popover opens it starts from the range on screen, and can send once.
    if (!open) return;
    sent.current = false;
    setF(from ?? addDays(to, -29));
    setT(to);
  }, [open, from, to]);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const valid = /^\d{4}-\d{2}-\d{2}$/.test(f) && /^\d{4}-\d{2}-\d{2}$/.test(t) && f <= t && t <= today;

  return (
    <div className="sh-toolbar sh-ax-toolbar">
      <div className="sh-toolbar__group">
        <div className="hx-pop hx-pop--left" ref={root}>
          <div className="hx-seg" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button key={r.id} type="button" className="hx-seg__opt" aria-pressed={range === r.id} onClick={() => set({ range: r.id === '30d' ? null : r.id, from: null, to: null, page: null })}>
                {r.label}
              </button>
            ))}
            <button type="button" className="hx-seg__opt" aria-pressed={range === 'custom'} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
              <CalendarRange size={13} aria-hidden="true" />
              {range === 'custom' && from ? `${shortDate(from)} – ${shortDate(to)}` : 'Custom'}
            </button>
          </div>
          {open ? (
            <div className="hx-menu sh-ax-popover" role="dialog" aria-label="Custom range">
              <div className="hx-field">
                <label className="hx-field__label" htmlFor={`${id}-from`}>From</label>
                <input id={`${id}-from`} className="hx-input" type="date" value={f} max={t || today} onChange={(e) => setF(e.target.value)} />
              </div>
              <div className="hx-field">
                <label className="hx-field__label" htmlFor={`${id}-to`}>To</label>
                <input id={`${id}-to`} className="hx-input" type="date" value={t} min={f || undefined} max={today} onChange={(e) => setT(e.target.value)} />
              </div>
              <button
                type="button"
                className="hx-btn hx-btn--primary"
                disabled={!valid}
                onClick={() => {
                  if (sent.current) return;
                  sent.current = true;
                  setOpen(false);
                  set({ range: 'custom', from: f, to: t, page: null });
                }}
              >
                Show this range
              </button>
              {!valid && f ? <span className="hx-field__hint">{t > today ? `The end can be ${shortDate(today)} at the latest.` : 'The start has to be on or before the end.'}</span> : null}
            </div>
          ) : null}
        </div>
        {extra}
      </div>
      <Menu label="Ranked by" trigger="hx-btn hx-btn--sm" value={metric} options={metrics} onSelect={(value) => set({ metric: value === 'views' ? null : value, sort: null, page: null })} />
    </div>
  );
}
