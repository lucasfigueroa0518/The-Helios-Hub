'use client';

import { useHubParams } from '@/components/social-hub/nav/HubNav';
import { typeStyle } from '@/components/social-hub/ui/marks';
import { VERTICALS } from '@/lib/social-hub/verticals';
import type { Vertical } from '@/lib/social-hub/types';

/** Narrow the month to some content types (pills: choosing, not doing). Empty param = all. */
export function TypeToggles({ shown }: { shown: Vertical[] }) {
  const { set, latest } = useHubParams();
  const all = shown.length === VERTICALS.length;
  const toggle = (v: Vertical) => {
    // Read the newest choice (a click may still be in flight), so fast clicks add up instead of replacing each other.
    const raw = latest().get('types');
    const picked = raw ? VERTICALS.filter((x) => raw.split(',').includes(x.id)).map((x) => x.id) : [];
    const shown = picked.length ? picked : VERTICALS.map((x) => x.id);
    const all = shown.length === VERTICALS.length;
    // From "All types", a click means "show me this one" (the filter-chip expectation); after that, clicks add and remove.
    const next = all ? [v] : shown.includes(v) ? shown.filter((x) => x !== v) : [...shown, v];
    set({ types: next.length === 0 || next.length === VERTICALS.length ? null : VERTICALS.filter((x) => next.includes(x.id)).map((x) => x.id).join(',') });
  };
  return (
    <div className="sh-types" role="group" aria-label="Content types shown">
      <button type="button" className="sh-types__opt" aria-pressed={all} onClick={() => set({ types: null })}>All types</button>
      {VERTICALS.map((v) => {
        return (
          <button key={v.id} type="button" className="sh-types__opt" aria-pressed={!all && shown.includes(v.id)} onClick={() => toggle(v.id)} style={typeStyle(v.id)}>
            <span className="sh-board__dot" aria-hidden="true" />
            <span className="sh-pill__full">{v.label}</span>
            <span className="sh-pill__short">{v.short}</span>
          </button>
        );
      })}
    </div>
  );
}
