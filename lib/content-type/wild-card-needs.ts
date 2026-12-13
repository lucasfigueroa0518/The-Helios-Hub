import type { HubPost } from '@/lib/social-hub/types';
import { SETTING_DEFAULTS } from '@/lib/wild-card/db/types';

/**
 * Wild Card's Needs you (hub-wiring decision 5; hub-contract.md §Needs you): any post waiting for review, or approved
 * unposted posts fewer than the Wild Card slots in the next `cover_days` days. Pure: the pool screen counts with it.
 * A waiting post already reads as Needs you on its own row (madeRowState); this adds the stock shortage.
 */

export const WILD_CARD_COVER_DAYS = SETTING_DEFAULTS.coverDays;

const LIVE: ReadonlySet<HubPost['status']> = new Set(['ready', 'scheduled', 'publishing']);

/** Approved and not yet posted (a booked one still counts: it covers its slot). Archived posts are cancelled. */
export function wildCardApprovedStock(posts: readonly HubPost[]): number {
  return posts.filter((p) => p.vertical === 'wild_card' && LIVE.has(p.status) && Boolean(p.approval.approvedAt)).length;
}

/** Posts waiting for review (not archived, not approved). */
export function wildCardWaiting(posts: readonly HubPost[]): number {
  return posts.filter((p) => p.vertical === 'wild_card' && p.status === 'ready' && !p.approval.approvedAt).length;
}

export type WildCardNeeds = { needsYou: boolean; waiting: number; approved: number; slotsAhead: number };

/** The rule. `slotsPerDay` is the type's slots a day averaged over the coming week (poolSlotsPerDay). */
export function wildCardNeeds(posts: readonly HubPost[], slotsPerDay: number, coverDays: number = WILD_CARD_COVER_DAYS): WildCardNeeds {
  const waiting = wildCardWaiting(posts);
  const approved = wildCardApprovedStock(posts);
  const slotsAhead = Math.round(Math.max(0, slotsPerDay) * Math.max(0, coverDays));
  return { needsYou: waiting > 0 || approved < slotsAhead, waiting, approved, slotsAhead };
}

/** The pool's runway line for Wild Card: the stock, not the ideas, is what fills the slots. */
export function wildCardRunwayLine(n: WildCardNeeds, coverDays: number = WILD_CARD_COVER_DAYS): string {
  const stock = `${n.approved} approved ${n.approved === 1 ? 'post' : 'posts'} for the ${n.slotsAhead} Wild Card ${n.slotsAhead === 1 ? 'slot' : 'slots'} in the next ${coverDays} days`;
  if (!n.needsYou) return stock;
  return n.waiting ? `Needs you: ${n.waiting} waiting for review · ${stock}` : `Needs you: ${stock}`;
}
