'use client';

import Link from 'next/link';
import { useState } from 'react';

import { money, perUnit } from '@/components/social-hub/cost/format';
import { hue } from '@/components/social-hub/health/hx';
import type { WorthModel } from '@/lib/social-hub/cost-page/model';
import type { HubMetrics, MetricKey, Vertical } from '@/lib/social-hub/types';
import { isStoryVertical } from '@/lib/social-hub/story-types';

export type WorthPost = { id: string; vertical: Vertical; name: string; costMicros: number; metrics: HubMetrics };

const RANKED = 8;

/** Cost per interaction by type (left); the selected type's kinds (right), and its posts ranked by cost per kind. */
export function WorthDrill({ byType, posts, base }: { byType: WorthModel['byType']; posts: WorthPost[]; base: string }) {
  const [vertical, setVertical] = useState<Vertical | null>(byType[0]?.vertical ?? null);
  const type = byType.find((t) => t.vertical === vertical) ?? null;
  const [kind, setKind] = useState<MetricKey | null>(null);
  const [open, setOpen] = useState(false);
  const activeKind = type?.kinds.find((k) => k.key === kind) ?? type?.kinds[type.kinds.length - 1] ?? null;
  const ranked = activeKind && type
    ? posts
      .filter((p) => p.vertical === type.vertical)
      .map((p) => {
        const n = p.metrics[activeKind.key] ?? 0;
        return { post: p, per: n > 0 ? Math.round(p.costMicros / n) : null };
      })
      .sort((a, b) => (a.per ?? Infinity) - (b.per ?? Infinity))
      .slice(0, RANKED)
    : [];

  return (
    <div className="sh-cost-worth">
      <section className="hx-panel">
        <header className="hx-panel__head"><h3 className="hx-panel__label">Cost per interaction</h3></header>
        <div className="hx-panel__body sh-cost-list">
        {byType.map((t) => (
          <button
            key={t.vertical}
            type="button"
            className="sh-cost-list__r"
            aria-pressed={t.vertical === vertical}
            onClick={() => { setVertical(t.vertical); setKind(null); setOpen(false); }}
          >
            <span className="sh-cost-list__name">
              <span className="hx-mark" style={hue(t.vertical)}><i aria-hidden="true" />{t.label}</span> <span className="sh-ops-meta">· {t.interactions.toLocaleString('en-US')} {isStoryVertical(t.vertical) ? 'replies, shares, follows, profile visits' : 'interactions'}</span>
            </span>
            <span className="hx-num">{perUnit(t.cpiMicros)}</span>
          </button>
        ))}
        </div>
      </section>
      <section className="hx-panel">
        <header className="hx-panel__head"><h3 className="hx-panel__label">{type ? `${type.label} · by kind` : 'By kind'}</h3></header>
        <div className="hx-panel__body sh-cost-list">
        {!type || type.kinds.length === 0 ? (
          <p className="sh-ops-none">No published posts with interactions in this range.</p>
        ) : (
          <>
            {type.kinds.map((k) => (
              <button key={k.key} type="button" className="sh-cost-list__r" aria-pressed={activeKind?.key === k.key} onClick={() => setKind(k.key)}>
                <span>{k.label}</span>
                <span className="hx-num">{perUnit(k.cpiMicros)}</span>
              </button>
            ))}
            {activeKind && (
              <p className="sh-cost-list__more">
                <button type="button" className="sh-ops-link" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                  See posts ranked by cost per {activeKind.label.toLowerCase()}
                </button>
              </p>
            )}
            {open && (
              <ol className="sh-cost-ranked">
                {ranked.map(({ post, per }) => (
                  <li key={post.id}>
                    <Link href={`${base}/post/${encodeURIComponent(post.id)}`} prefetch={false} className="sh-cost-ranked__name">{post.name}</Link>
                    <span className="sh-ops-meta hx-num">{money(post.costMicros, 1)}</span>
                    <span className="hx-num">{perUnit(per)}</span>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
        </div>
      </section>
    </div>
  );
}
