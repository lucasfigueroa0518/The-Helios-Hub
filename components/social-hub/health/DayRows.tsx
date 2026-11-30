'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import type { DayBlock, DayRow } from '@/lib/social-hub/health/day/model';

/** "Nov 29" for the axis. */
const axisDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const TIP_WIDTH = 320;

/** One square per day per type; one shared hover card (also on keyboard focus) listing what happened that day. */
export function DayRows({ rows }: { rows: DayRow[] }) {
  const tipId = useId();
  const tipRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ key: string; block: DayBlock; el: HTMLElement; on: boolean } | null>(null);
  const hide = useCallback(() => setActive((a) => (a && a.on ? { ...a, on: false } : a)), []);

  useLayoutEffect(() => {
    const tip = tipRef.current;
    if (!tip || !active?.on) return;
    const r = active.el.getBoundingClientRect();
    const x = Math.max(8, Math.min(r.left + r.width / 2 - TIP_WIDTH / 2, window.innerWidth - TIP_WIDTH - 8));
    const above = r.top - tip.offsetHeight - 10;
    tip.style.left = `${x}px`;
    tip.style.top = `${above < 8 ? r.bottom + 10 : above}px`;
  }, [active]);

  const on = Boolean(active?.on);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('scroll', hide, { passive: true, capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [on, hide]);

  const days = rows[0]?.blocks.map((b) => b.day) ?? [];
  const block = active?.block;

  return (
    <div className="sh-ops-panel sh-ops-rows">
      {rows.map((row, ri) => (
        <div key={row.id} className="sh-ops-row">
          <div className="sh-ops-row__name">
            {row.colorVar ? <i className="sh-ops-mark" style={{ background: `var(${row.colorVar})` }} aria-hidden /> : null}
            {row.label}
          </div>
          <div className="sh-ops-blocks">
            {row.blocks.map((b, i) => {
              const key = `${row.id}|${b.day}`;
              const show = (e: { currentTarget: HTMLElement }) => setActive({ key, block: b, el: e.currentTarget, on: true });
              return (
                <span
                  key={b.day}
                  tabIndex={0}
                  role="img"
                  className={`sh-ops-b is-${b.tone}${i === row.blocks.length - 1 ? ' is-last' : ''}`}
                  style={{ animationDelay: `${ri * 60 + i * 28}ms` }}
                  aria-label={`${b.title}: ${b.status}`}
                  aria-describedby={on && active?.key === key ? tipId : undefined}
                  onMouseEnter={show}
                  onFocus={show}
                  onMouseLeave={hide}
                  onBlur={hide}
                />
              );
            })}
          </div>
          <div className="sh-ops-row__status">
            <b className={`is-${row.status}`}>{row.statusWord}</b>
            {row.sub ? <span className={row.sub.startsWith('🔥') ? 'sh-ops-streak' : undefined}>{row.sub}</span> : null}
          </div>
        </div>
      ))}
      {days.length > 0 && (
        <div className="sh-ops-axis" aria-hidden>
          <span />
          <span><span>{axisDay(days[0]!)}</span><span>Today</span></span>
          <span />
        </div>
      )}

      <div ref={tipRef} id={tipId} role="tooltip" className={`sh-ops-tip sh-ops-tip--day${on ? ' is-on' : ''}`} aria-hidden={!on}>
        {block ? (
          <>
            <div className="sh-ops-tip__hd">
              <span>{block.title}</span>
              <span className={`sh-ops-pill is-${block.tone}`}>{block.status}</span>
            </div>
            {block.lines.length ? (
              <ul className="sh-ops-tip__events">
                {block.lines.map((l, i) => <li key={i} className={`is-${l.outcome}`}>{l.text}</li>)}
              </ul>
            ) : (
              <div className="sh-ops-tip__why">No runs and no slots this day.</div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
