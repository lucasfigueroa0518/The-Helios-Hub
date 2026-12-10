/** The small confirm card a costly action opens (brand/style.md, Confirming). Its own file so a page that needs
 * only this part doesn't ship the rest of parts.tsx. Styles: components/ui/hx.css (.hx-confirm, .hx-meter). */
import type { CSSProperties, ReactNode } from 'react';

const usd = (n: number) => `$${n.toFixed(2)}`;
export function ConfirmCard({ question, note, cost, spent, budget, unknownCost = 'Cost not known yet', label = question, onEscape, children }: {
  question: string;
  /** What happens, in words (the hub's post actions: "It won't post, and its slot opens…"). With a note and no
   * `cost`, the card shows the note and, where a daily cap applies, only today's spend on the line. */
  note?: ReactNode;
  /** What this action will cost, in dollars; null when there is no estimate yet. */
  cost?: number | null;
  /** Spent today before this action, and today's cap. Leave out where no daily cap applies: the card shows the cost alone. */
  spent?: number | null;
  budget?: number | null;
  /** Said instead of the cost when there is no estimate. */
  unknownCost?: string;
  label?: string;
  /** Esc inside the card. */
  onEscape?: () => void;
  /** The confirm and cancel buttons. */
  children: ReactNode;
}) {
  const line = spent != null && budget != null && budget > 0;
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / (budget as number)) * 100)).toFixed(1)}%`;
  const costWords = cost != null ? `About ${usd(cost)}` : note != null && cost === undefined ? null : unknownCost;
  return (
    <div className="hx-confirm" role="dialog" aria-label={label} onKeyDown={onEscape ? (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onEscape(); } } : undefined}>
      <p className="hx-confirm__q">{question}</p>
      {note != null ? <p className="hx-confirm__note">{note}</p> : null}
      {costWords != null || line ? (
        <div className="hx-meter" style={line ? ({ '--hx-meter-spent': pct(spent), '--hx-meter-cost': pct(cost ?? 0) } as CSSProperties) : undefined}>
          {line ? <span className="hx-meter__bar" aria-hidden="true" /> : null}
          <span>{costWords}{costWords != null && line ? ' · ' : null}{line ? <>{usd(spent)} of today&apos;s {usd(budget)} used</> : null}</span>
        </div>
      ) : null}
      <div className="hx-confirm__acts">{children}</div>
    </div>
  );
}
