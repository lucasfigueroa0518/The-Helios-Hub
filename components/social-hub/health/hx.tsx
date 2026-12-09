/**
 * Small design-system helpers shared by Health and Cost (migration 7). No 'use client' and no icon imports, so
 * server and client parts both use them without shipping anything extra.
 */
import type { CSSProperties, ReactNode } from 'react';

import type { Tone } from '@/lib/social-hub/health/types';

/** The type dot's hue (`hx-mark`), from a vertical id. */
export const hue = (vertical: string): CSSProperties =>
  ({ '--hx-mark': `var(--hx-type-hue-${vertical.replace(/_/g, '-')})` }) as CSSProperties;

/** Model text carries emoji and glyphs as icons (🔥, ✦, ✓); the design system bans them, so the page draws the words only. */
export const plain = (text: string) => text.replace(/^(?:\p{Extended_Pictographic}|✦)️?\s*/u, '').replace(/\s*✓$/u, '');
export const isStreak = (text: string) => /^\p{Extended_Pictographic}/u.test(text);

/** A state word: Failed is the solid red badge; the rest are quiet text (green worked, amber short, grey didn't run). */
export function ToneWord({ tone, children }: { tone: Tone; children: ReactNode }) {
  return tone === 'failed'
    ? <span className="hx-badge hx-badge--failed">{children}</span>
    : <span className={`sh-ops-tone is-${tone}`}>{children}</span>;
}
