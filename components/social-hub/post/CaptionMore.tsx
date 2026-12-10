'use client';

import { useState } from 'react';

/** The post's caption, three lines until "more" opens the rest (review drawer, 2026-12-10). */
export function CaptionMore({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <p className={`sh-review__cap${open ? ' is-open' : ''}`}>
      {text}
      {!open && text.length > 140 ? (
        <button type="button" className="sh-review__more" onClick={() => setOpen(true)}>more</button>
      ) : null}
    </p>
  );
}
