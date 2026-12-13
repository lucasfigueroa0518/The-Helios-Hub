'use client';

import { CircleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export type DataNote = { text: string; severity: 'failed' | 'info' };

const LONG_ID = /\b([0-9a-f]{8})(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b([0-9a-f]{8})[0-9a-f]{8,}\b/gi;

/** Long ids shortened to 8 characters in monospace. */
function NoteText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LONG_ID)) {
    parts.push(text.slice(last, m.index));
    parts.push(<code key={m.index} title={m[0]}>{m[1] ?? m[2]}…</code>);
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

/** Click (no hover) opens the notes in the float card; Esc or a click outside closes it. Red only for real failures. */
export function DataNotesBadge({ notes }: { notes: DataNote[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const failed = notes.some((n) => n.severity === 'failed');
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const label = `${notes.length} data ${notes.length === 1 ? 'note' : 'notes'}`;
  return (
    <span ref={ref} className="hx-pop hx-pop--left sh-notes">
      <button type="button" className={`hx-btn hx-btn--icon hx-btn--ghost sh-notes__btn${failed ? ' sh-notes__btn--failed' : ''}`} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <CircleAlert aria-hidden="true" />
      </button>
      {open ? (
        <div className="hx-menu sh-notes__card" role="dialog" aria-label="Data notes">
          <ul>
            {notes.map((n, i) => <li key={`${i}-${n.text}`} className={n.severity === 'failed' ? 'is-failed' : undefined}><NoteText text={n.text} /></li>)}
          </ul>
        </div>
      ) : null}
    </span>
  );
}
