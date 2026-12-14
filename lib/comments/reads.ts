/** The comment bot's reads that hub pages use. SELECT only: hub read code imports this, never store.ts (tests/social-hub-scope.test.ts). */
import type { Query } from './store';

/** Replies waiting for a tap, per post permalink. */
export async function waitingByPermalink(query: Query): Promise<Record<string, number>> {
  const { rows } = await query(`SELECT permalink, count(*)::int AS n FROM comments.comments WHERE state = 'waiting' AND permalink IS NOT NULL GROUP BY permalink`);
  return Object.fromEntries(rows.map((r) => [String(r.permalink), Number(r.n)]));
}
