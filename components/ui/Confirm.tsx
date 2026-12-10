'use client';

import { Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button, ConfirmCard } from './parts';

/**
 * Make it → a small card asks, with the cost and today's spend. Esc, Cancel or a
 * click outside closes it. On phones the card sits at the bottom of the screen.
 */
export function ConfirmButton({ label = 'Make it', question = 'Make this now?', cost, spent, budget, onConfirm, defaultOpen = false, align = 'start' }: {
  label?: string;
  question?: string;
  cost: number;
  spent: number;
  budget: number;
  onConfirm?: () => void;
  defaultOpen?: boolean;
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(defaultOpen);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span ref={ref} className={`hx-confirm-anchor${align === 'end' ? ' hx-confirm-anchor--end' : ''}`}>
      <Button variant="primary" icon={Sparkles} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{label}</Button>
      {open ? (
        <ConfirmCard question={question} cost={cost} spent={spent} budget={budget}>
          <Button variant="primary" size="sm" autoFocus={!defaultOpen} onClick={() => { setOpen(false); onConfirm?.(); }}>{label}</Button>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
        </ConfirmCard>
      ) : null}
    </span>
  );
}
