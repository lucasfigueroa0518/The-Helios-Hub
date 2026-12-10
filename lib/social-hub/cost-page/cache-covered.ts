import type { Vertical } from '@/lib/social-hub/types';

/**
 * Which types record cache tokens. Its own file so the Cost page's client code (model.ts) doesn't pull in
 * caching.ts and, through it, the server-only AI Drama SQL reader. caching.ts re-exports both.
 */

/** Only Explainers, the Stories-format types (one engine, SS-1) and AI Drama Reels record cache tokens today (spec §7). */
export const CACHE_COVERED: readonly Vertical[] = ['explainers', 'stories', 'ai_trivia', 'real_or_ai', 'reel_ai_drama'];

/** The covered types the Cost page's type filter selects: both for "All types", none for Reels/Carousels. */
export function cacheCovered(vertical: Vertical | null): Vertical[] {
  return CACHE_COVERED.filter((v) => !vertical || v === vertical);
}
