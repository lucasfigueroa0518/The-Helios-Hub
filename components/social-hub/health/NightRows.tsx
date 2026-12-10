'use client';

import Link from 'next/link';
import { useId } from 'react';

import { hue, isStreak, plain, ToneWord } from '@/components/social-hub/health/hx';
import { useHoverCard } from '@/components/social-hub/health/useHoverCard';
import type { HealthBlock, HealthRow } from '@/lib/social-hub/health/view';

/** "Sep 30" for the axis. */
const axisDay = (night: string) => new Date(`${night}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** One block per night per type; one shared hover card that also opens on keyboard focus. */
export function NightRows({ rows, base }: { rows: HealthRow[]; base: string }) {
  const tipId = useId();
  const tip = useHoverCard<{ key: string; block: HealthBlock }>(250);
  const nights = rows[0]?.blocks.map((b) => b.night) ?? [];
  const active = tip.active?.data;
  const card = active?.block.card;

  return (
    <div className="sh-ops-sheet sh-ops-rows">
      {rows.map((row) => (
        <div key={row.id} className={`sh-ops-row${row.id === 'publisher' ? ' is-publisher' : ''}`}>
          <div className="sh-ops-row__name">
            {row.colorVar ? <span className="hx-mark" style={hue(row.id)}><i aria-hidden="true" />{row.label}</span> : row.label}
          </div>
          <div className="sh-ops-blocks">
            {row.blocks.map((b, i) => {
              const key = `${row.id}|${b.night}`;
              const show = (e: { currentTarget: HTMLElement }) => tip.show({ key, block: b }, e.currentTarget);
              return (
                <Link
                  key={b.night}
                  href={`${base}/health/night/${b.night}`}
                  // Night pages are force-dynamic; 14-30 blocks per row would each prefetch one.
                  prefetch={false}
                  className={`sh-ops-b is-${b.tone}${i === row.blocks.length - 1 ? ' is-last' : ''}`}
                  aria-label={`${b.card.title}: ${b.card.status}`}
                  aria-describedby={tip.on && active?.key === key ? tipId : undefined}
                  onMouseEnter={show}
                  onFocus={show}
                  onMouseLeave={tip.hide}
                  onBlur={tip.hide}
                />
              );
            })}
          </div>
          <div className="sh-ops-row__status">
            <b className={`is-${row.status}`}>{row.statusWord}</b>
            {row.sub ? <span className={isStreak(row.sub) ? 'sh-ops-streak' : undefined}>{plain(row.sub)}</span> : null}
          </div>
        </div>
      ))}
      {nights.length > 0 && (
        <div className="sh-ops-axis" aria-hidden="true">
          <span />
          <span><span>{axisDay(nights[0]!)}</span><span>{axisDay(nights[nights.length - 1]!)}</span></span>
          <span />
        </div>
      )}

      <div ref={tip.ref} id={tipId} role="tooltip" className={`sh-ops-tip${tip.on ? ' is-on' : ''}`} aria-hidden={!tip.on}>
        {card && active ? (
          <>
            <div className="sh-ops-tip__hd">
              <span>{card.title}</span>
              <ToneWord tone={active.block.tone}>{card.status}</ToneWord>
            </div>
            {card.lines.map(([label, value]) => (
              <div key={label} className="sh-ops-tip__kv"><span>{label}</span><span>{value}</span></div>
            ))}
            {card.why ? <div className={`sh-ops-tip__why${active.block.tone === 'worked' ? ' is-good' : ''}`}>{plain(card.why)}</div> : null}
            <div className="sh-ops-tip__ft">Click to open this night</div>
          </>
        ) : null}
      </div>
    </div>
  );
}
