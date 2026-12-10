/**
 * Helios Hub parts (brand/README.md, layer 2). Styles: components/ui/hx.css.
 * Render inside an element with the `hx` class. Every part shows every state on /design.
 */
import clsx from 'clsx';
import { CircleAlert, CircleCheck, Clock, Hand, Inbox, LoaderCircle, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties, InputHTMLAttributes, LiHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

import { tokens } from '@/brand/tokens';

/* ---------- Button: its own file (ActionBar ships it without the rest of this file) ---------- */
export { Button } from './Button';

/* ---------- State badge (loud only when urgent) ---------- */
export type BadgeState = 'needs' | 'making' | 'scheduled' | 'published' | 'idea' | 'failed';
const BADGE_ICON: Record<BadgeState, LucideIcon | null> = {
  needs: Hand,
  making: LoaderCircle,
  scheduled: Clock,
  published: CircleCheck,
  idea: null,
  failed: CircleAlert,
};
export function Badge({ state, children }: { state: BadgeState; children: ReactNode }) {
  const Icon = BADGE_ICON[state];
  return (
    <span className={clsx('hx-badge', (state === 'needs' || state === 'failed') && `hx-badge--${state}`)}>
      {Icon ? <Icon className={state === 'making' ? 'hx-spin' : undefined} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/* ---------- Type mark ---------- */
export type TypeKey = keyof (typeof tokens)['type-hue'];
export function TypeMark({ type, label }: { type: TypeKey; label: string }) {
  return (
    <span className="hx-mark" style={{ '--hx-mark': `var(--hx-type-hue-${type.replace(/_/g, '-')})` } as CSSProperties}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

/* ---------- Panel: the title sits outside; the sheet holds only content ---------- */
export function Panel({ label, action, className, children }: { label?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={clsx('hx-panel', className)}>
      {label || action ? (
        <header className="hx-panel__head">
          {label ? <h3 className="hx-panel__label">{label}</h3> : <span />}
          {action}
        </header>
      ) : null}
      <div className="hx-panel__body">{children}</div>
    </section>
  );
}

/* ---------- List row (separate cards) ---------- */
export function ListRow({ pos, title, meta, state, actions, next, titleIcon: TitleIcon, href, ...rest }: {
  /** The row's number, or a quiet icon. Left out, the column goes. */
  pos?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  state?: ReactNode;
  actions?: ReactNode;
  /** Up next: the position turns orange. */
  next?: boolean;
  titleIcon?: LucideIcon;
  /** The whole row opens this page; actions then hold only its arrow. */
  href?: string;
  'data-state'?: string;
} & Omit<LiHTMLAttributes<HTMLLIElement>, 'title'>) {
  const cls = clsx('hx-row', next && 'hx-row--next', pos == null && 'hx-row--nopos', href && 'hx-row--link');
  const body = (
    <>
      {pos != null ? <span className="hx-row__pos">{pos}</span> : null}
      <div className="hx-row__text">
        <div className="hx-row__title">{TitleIcon ? <TitleIcon aria-hidden="true" /> : null}<span>{title}</span></div>
        {meta ? <div className="hx-row__meta">{meta}</div> : null}
      </div>
      <span className="hx-row__state">{state}</span>
      <span className="hx-row__acts">{actions}</span>
    </>
  );
  if (href) return <li className="hx-list__item" {...rest}><Link href={href} className={cls}>{body}</Link></li>;
  return <li className={cls} {...rest}>{body}</li>;
}

/* ---------- Number tile (label first) + sparkline ---------- */
export function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 56).toFixed(1)},${(16 - ((v - min) / span) * 14).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 56 18" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function NumberTile({ label, value, delta, up, trend }: { label: string; value: string; delta: string; up: boolean; trend?: number[] }) {
  return (
    <div className="hx-tile">
      <div className="hx-tile__label"><span>{label}</span>{trend ? <Sparkline values={trend} /> : null}</div>
      <div className="hx-tile__value">{value}</div>
      <div className="hx-tile__delta"><b className={up ? 'is-up' : 'is-down'}>{delta}</b> vs previous period</div>
    </div>
  );
}

/* ---------- Menu (with icons): its own file, like Button ---------- */
export { Menu, MenuItem, MenuSeparator } from './Menu';

/* ---------- Toast (dark) ---------- */
export function Toast({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="hx-toast" role="status">
      <span className="hx-toast__msg">{children}</span>
      {action ? <button type="button" className="hx-toast__action" onClick={onAction}>{action}</button> : null}
    </div>
  );
}

/* ---------- Text field (sunken well) ---------- */
export function Field({ label, hint, error, id, children }: { label: string; hint?: string; error?: string; id: string; children: ReactNode }) {
  return (
    <div className="hx-field">
      <label className="hx-field__label" htmlFor={id}>{label}</label>
      {children}
      {error ? <span className="hx-field__hint hx-field__hint--error" id={`${id}-msg`}>{error}</span> : hint ? <span className="hx-field__hint" id={`${id}-msg`}>{hint}</span> : null}
    </div>
  );
}
export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { 'data-state'?: string }) {
  return <input className={clsx('hx-input', className)} {...rest} />;
}
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx('hx-input', className)} {...rest} />;
}

/* ---------- Confirm card: the question, the cost, and today's spend as a line ---------- */
export { ConfirmCard } from './ConfirmCard';

/* ---------- Empty, loading, error ---------- */
export function EmptyState({ title, children, icon: Icon = Inbox, error }: { title: string; children?: ReactNode; icon?: LucideIcon; error?: boolean }) {
  return (
    <div className={clsx('hx-empty', error && 'hx-empty--error')} role={error ? 'alert' : undefined}>
      <Icon aria-hidden="true" />
      <div className="hx-empty__title">{title}</div>
      {children}
    </div>
  );
}
export function Skeleton({ width = '100%', height = 12 }: { width?: number | string; height?: number }) {
  return <span className="hx-skel hx-sheen" style={{ width, height }} aria-hidden="true" />;
}
