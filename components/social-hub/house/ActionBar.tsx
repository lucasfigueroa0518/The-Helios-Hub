'use client';

import Link from 'next/link';
import { ArrowUpRight, Check, MoreHorizontal } from 'lucide-react';
import { lazy, Suspense, useCallback, useRef, useState, type CSSProperties } from 'react';

import type { MenuSide } from '@/components/social-hub/house/menu-side';
import { useHubRefresh } from '@/components/social-hub/nav/useHubRefresh';
import { Button } from '@/components/ui/Button';
import type { ActionMenu, OfferedAction } from '@/lib/social-hub/views/actions';

// What the bar opens (More menu, confirm card, slot picker) is its own chunk: fetched on the bar's first hover, focus
// or press, so it is there by the click and never on the page-load path.
const loadLayer = () => import('@/components/social-hub/house/action-layer');
const MoreList = lazy(() => loadLayer().then((m) => ({ default: m.MoreList })));
const Confirm = lazy(() => loadLayer().then((m) => ({ default: m.Confirm })));
const Picker = lazy(() => loadLayer().then((m) => ({ default: m.Picker })));

/**
 * Actions on a post (MATRICES.md §2), wherever it appears: one primary, a
 * secondary, the rest under More. Each posts to a flagged hub action route;
 * anything expensive or irreversible confirms with its consequence first, in the
 * small confirm card under the bar (brand/style.md, Confirming); a rerun on a type
 * with a daily cap also draws today's spend, read when the card opens.
 * Pending shows on the button; the outcome note stays inline; then the hub
 * refreshes (the route revalidates the shared read). Parts: components/ui
 * (Button, Menu, ConfirmCard); the slot picker stays a dialog (a choice, not a yes/no).
 */
export function ActionBar({ menu, compact = false, showOffNote = true, variant = 'bar', readOnly = false, align = variant === 'card' ? 'start' : 'end' }: { menu: ActionMenu; compact?: boolean; showOffNote?: boolean; /** `card`: Today's Content, primary full width over a 2-column grid. */ variant?: 'bar' | 'card' | 'check'; /** Shown but not clickable (the preview page). */ readOnly?: boolean; /** Which edge the confirm card lines up with: the bar's own alignment. */ align?: 'start' | 'end' }) {
  const { pending, refresh } = useHubRefresh();
  const held = useRef<string | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const moreRoot = useRef<HTMLDivElement>(null);
  const [float, setFloat] = useState<CSSProperties | null>(null);
  const [moreSide, setMoreSide] = useState<MenuSide>('right');
  const [confirming, setConfirming] = useState<OfferedAction | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [picking, setPicking] = useState<OfferedAction | null>(null);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  const closeConfirm = useCallback(() => setConfirming(null), []);
  const closePicker = useCallback(() => setPicking(null), []);

  async function run(action: OfferedAction, extra: Record<string, string> = {}) {
    const plan = action.plan;
    setBusy(action.key);
    setNote(null);
    try {
      const res = await fetch(plan.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...plan.body, ...extra }) });
      const out = (await res.json().catch(() => ({}))) as { note?: string };
      setNote({ ok: res.ok, text: out.note ?? (res.ok ? 'Done.' : 'That didn’t work. Try again in a moment.') });
      if (res.ok) refresh();
    } catch {
      setNote({ ok: false, text: 'Couldn’t reach the hub. Check your connection and try again.' });
    } finally {
      setBusy(null);
    }
  }

  function start(action: OfferedAction) {
    setMoreOpen(false);
    if (action.slots) {
      setPicking(action);
      return;
    }
    if (action.plan.confirm) setConfirming(action);
    else void run(action);
  }

  if (busy) held.current = busy;
  else if (!pending) held.current = null;
  const mark = busy ?? (pending ? held.current : null);

  const button = (action: OfferedAction, primary: boolean) => variant === 'check' ? (
    <Button
      key={action.key}
      variant="primary"
      size="icon"
      icon={Check}
      className="sh-check"
      aria-label={action.label}
      title={action.label}
      disabled={readOnly || Boolean(action.disabled) || (mark != null && mark !== action.key)}
      loading={mark === action.key}
      aria-expanded={action.plan.confirm ? confirming?.key === action.key : undefined}
      onClick={() => start(action)}
    />
  ) : (
    <Button
      key={action.key}
      variant={primary ? 'primary' : 'secondary'}
      size={compact ? 'sm' : 'md'}
      disabled={readOnly || Boolean(action.disabled) || (mark != null && mark !== action.key)}
      loading={mark === action.key}
      aria-expanded={action.plan.confirm ? confirming?.key === action.key : undefined}
      onClick={() => start(action)}
    >
      {action.label}
    </Button>
  );

  const reasons = [menu.primary, ...menu.secondary].filter((a): a is OfferedAction => Boolean(a?.disabled)).map((a) => a.disabled!);
  const hasButtons = Boolean(menu.primary || menu.secondary.length || menu.more.length);
  if (!hasButtons && !(showOffNote && menu.offNote) && menu.links.length === 0) return null;

  return (
    <div className={`hx sh-actions${compact ? ' sh-actions--compact' : ''}${variant === 'card' ? ' sh-actions--card' : ''}${variant === 'check' ? ' sh-actions--check' : ''}`} onPointerEnter={loadLayer} onPointerDown={loadLayer} onFocus={loadLayer}>
      <div ref={anchor} className={`hx-confirm-anchor sh-actions__anchor${align === 'end' ? ' hx-confirm-anchor--end' : ''}${float ? ' hx-confirm-anchor--float' : ''}`} style={float ?? undefined}>
        <div className="sh-actions__row">
          {menu.primary ? button(menu.primary, true) : null}
          {menu.secondary.map((a) => button(a, false))}
          {menu.links.map((l) => (
            <Link key={l.href + l.label} href={l.href} className={`hx-btn hx-btn--ghost${compact ? ' hx-btn--sm' : ''}`}>
              {l.label}
              <ArrowUpRight aria-hidden="true" />
            </Link>
          ))}
          {menu.more.length ? (
            <div className={`hx-pop${moreSide === 'left' ? ' hx-pop--left' : ''}`} ref={moreRoot}>
              <Button size="icon" variant="ghost" icon={MoreHorizontal} aria-haspopup="menu" aria-expanded={moreOpen} aria-label="More actions" onClick={() => setMoreOpen((v) => !v)} disabled={busy != null} />
              {moreOpen ? (
                <Suspense fallback={null}>
                  <MoreList actions={menu.more} root={moreRoot} onPick={start} onClose={closeMore} onSide={setMoreSide} />
                </Suspense>
              ) : null}
            </div>
          ) : null}
        </div>
        {confirming ? (
          <Suspense fallback={null}>
            <Confirm key={confirming.key} action={confirming} anchor={anchor} align={align} onRun={run} onClose={closeConfirm} onFloat={setFloat} />
          </Suspense>
        ) : null}
      </div>
      {reasons.length ? <p className="sh-actions__why">{reasons[0]}</p> : null}
      {showOffNote && menu.offNote ? <p className="sh-actions__why">{menu.offNote}</p> : null}
      {note ? <p className={`sh-actions__note${note.ok ? '' : ' sh-actions__note--failed'}`} role="status">{note.text}</p> : null}
      {picking ? (
        <Suspense fallback={null}>
          <Picker action={picking} onRun={run} onClose={closePicker} />
        </Suspense>
      ) : null}
    </div>
  );
}
