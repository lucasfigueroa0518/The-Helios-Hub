'use client';

import { useId } from 'react';

import { hue } from '@/components/social-hub/health/hx';
import { useHoverCard } from '@/components/social-hub/health/useHoverCard';
import { readinessCard, type Readiness, type ReadinessCard } from '@/lib/social-hub/health/readiness';
import { verticalInfo } from '@/lib/social-hub/verticals';

/** Publish readiness: one number tile per type (label first), with a hover card (also on keyboard focus) that explains the number. */
export function ReadinessRings({ readiness }: { readiness: Readiness[] }) {
  const tipId = useId();
  const tip = useHoverCard<ReadinessCard>(260);
  const rated = readiness.filter((r) => r.rate !== null);
  if (!rated.length) return null;
  const card = tip.active?.data;

  return (
    <section className="hx-tiles sh-ops-ready" aria-label="Publish readiness">
      {rated.map((r) => {
        const c = readinessCard(r);
        const show = (e: { currentTarget: HTMLElement }) => tip.show(c, e.currentTarget);
        return (
          <div
            key={r.vertical}
            className="hx-tile sh-ops-tile"
            tabIndex={0}
            aria-describedby={tip.on && card?.title === c.title ? tipId : undefined}
            onMouseEnter={show}
            onFocus={show}
            onMouseLeave={tip.hide}
            onBlur={tip.hide}
          >
            <div className="hx-tile__label"><span className="hx-mark" style={hue(r.vertical)}><i aria-hidden="true" />{verticalInfo(r.vertical).label}</span></div>
            <div className="hx-tile__value">{c.rate}</div>
            <div className="hx-tile__delta">approved as-is</div>
          </div>
        );
      })}

      <div ref={tip.ref} id={tipId} role="tooltip" className={`sh-ops-tip sh-ops-tip--ready${tip.on ? ' is-on' : ''}`} aria-hidden={!tip.on}>
        {card ? (
          <>
            <div className="sh-ops-tip__hd"><span>{card.title}</span><span className="hx-num">{card.rate}</span></div>
            {card.lines.map(([label, value]) => (
              <div key={label} className="sh-ops-tip__kv"><span>{label}</span><span>{value}</span></div>
            ))}
            <div className={`sh-ops-tip__why${card.meets ? ' is-good' : ''}`}>{card.note}</div>
            <div className="sh-ops-tip__ft">Share of this type&rsquo;s drafts you approved without changes.</div>
          </>
        ) : null}
      </div>
    </section>
  );
}
