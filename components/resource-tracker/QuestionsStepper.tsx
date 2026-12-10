'use client';

import { Children, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Shows one day's questions at a time (latest first), with earlier/later arrows. The lists are server-drawn children. */
export function QuestionsStepper({ days, children }: { days: Array<{ title: string; sub: string }>; children: ReactNode }) {
  const lists = Children.toArray(children);
  const [at, setAt] = useState(days.length - 1);
  const day = days[at];
  if (!day) return null;
  return (
    <section className="rt-sec" aria-labelledby="rt-questions-title">
      <header className="rt-head">
        <div>
          <h3 id="rt-questions-title" className="rt-head__title">{day.title}</h3>
          <p className="rt-head__sub">{day.sub}</p>
        </div>
        <div className="rt-head__tools">
          <button type="button" className="hx-btn hx-btn--icon hx-btn--ghost" aria-label="Earlier day" disabled={at <= 0} onClick={() => setAt((i) => Math.max(0, i - 1))}><ChevronLeft /></button>
          <button type="button" className="hx-btn hx-btn--icon hx-btn--ghost" aria-label="Later day" disabled={at >= days.length - 1} onClick={() => setAt((i) => Math.min(days.length - 1, i + 1))}><ChevronRight /></button>
        </div>
      </header>
      <div className="rt-sheet">{lists[at]}</div>
    </section>
  );
}
