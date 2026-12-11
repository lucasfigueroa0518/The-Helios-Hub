import { postsToInstagram, stateOf } from '@/lib/content-type/state';
import type { HubQuery } from '@/lib/social-hub/db';
import { type InsightRow } from '@/lib/social-hub/queries/reels';
import { forVertical, insightRows, type SpineRead } from '@/lib/social-hub/queries/spine';
import type { FrameRef, IdeaState, PostFormatHub, PostSource, ReviewState, RunState } from '@/lib/wild-card/db/types';

/**
 * Wild Card reads for the hub (SELECT only; planning/Wild Card/hub-contract.md §Tables). A post is a wild_card.posts
 * row (a photo or a carousel, frames in the bucket); an idea is a wild_card.ideas row, ranked by the night's critic.
 * Only the columns the hub draws are read: the engine's brief and post jsonb stay in the table, except the title and
 * the review flags. Slots, attempts and insights come from the shared spine read (D48), keyed by the post id.
 */

export type WildCardHubPostRow = {
  id: string;
  idea_id: string | null;
  seed_id: string | null;
  source: PostSource;
  format: PostFormatHub;
  title: string | null;
  caption: string;
  frames: FrameRef[] | null;
  flags: unknown;
  good_until: string | null;
  review_state: ReviewState;
  archive_reason: string | null;
  approved_at: string | null;
  archived_at: string | null;
  posted_at: string | null;
  cost_usd: number | null;
  created_at: string;
  updated_at: string;
};

export type WildCardHubIdeaRow = {
  id: string;
  says: string | null;
  hook: string | null;
  source: string | null;
  link: string | null;
  night: string | null;
  seed_id: string | null;
  rank: number | null;
  rank_why: string | null;
  state: IdeaState;
  moment_until: string | null;
  post_id: string | null;
  created_at: string;
  updated_at: string;
  /** The idea's newest Make it run (wild_card.runs kind make_now, ref = the idea), when there is one. */
  run_id: string | null;
  run_state: RunState | null;
  run_error: string | null;
  run_created_at: string | null;
  run_started_at: string | null;
};

export type WildCardAttemptRow = {
  attempt_id: string;
  post_id: string;
  status: string;
  trigger: string;
  requested_at: string;
  finished_at: string | null;
  media_id: string | null;
  permalink: string | null;
  error: string | null;
  schedule_id: string | null;
  slot: string | null;
  publish_at: string | null;
  approved_at: string | null;
};

export type WildCardScheduleRow = {
  schedule_id: string;
  post_id: string;
  ny_date: string;
  slot: string;
  publish_at: string;
  status: string;
  source: string;
  error: string | null;
  approved_at: string | null;
};

export type WildCardRead = {
  posts: WildCardHubPostRow[];
  ideas: WildCardHubIdeaRow[];
  attempts: WildCardAttemptRow[];
  schedules: WildCardScheduleRow[];
  insights: InsightRow[];
  requireApproval: boolean;
  publishingLive: boolean;
};

/** Posts newest first. Archived posts stay visible (decision 3), so every state is read. */
export const WILD_CARD_POSTS_SQL = `
SELECT p.id::text AS id, p.idea_id::text AS idea_id, p.seed_id::text AS seed_id, p.source, p.format,
       COALESCE(NULLIF(p.brief->>'title', ''), NULLIF(p.post->'words'->>'title', '')) AS title,
       p.caption, p.frames, p.post->'flags' AS flags, p.good_until::text AS good_until, p.review_state, p.archive_reason,
       p.approved_at::text AS approved_at, p.archived_at::text AS archived_at, p.posted_at::text AS posted_at,
       p.cost_usd::float8 AS cost_usd, p.created_at::text AS created_at, p.updated_at::text AS updated_at
  FROM wild_card.posts p
 ORDER BY p.created_at DESC
 LIMIT 300`;

/** Ideas with their newest Make it run; cut and expired ones only from the last 30 days (they show as retired). */
export const WILD_CARD_IDEAS_SQL = `
SELECT i.id::text AS id, i.idea->>'says' AS says, i.idea->>'hook' AS hook, i.idea->>'source' AS source,
       i.idea->'sourceUrls'->>0 AS link, i.night::text AS night, i.seed_id::text AS seed_id, i.rank, i.rank_why, i.state,
       i.moment_until::text AS moment_until, i.post_id::text AS post_id, i.created_at::text AS created_at, i.updated_at::text AS updated_at,
       r.id::text AS run_id, r.state AS run_state, COALESCE(r.payload->>'error', r.stop_reason) AS run_error,
       r.created_at::text AS run_created_at, r.started_at::text AS run_started_at
  FROM wild_card.ideas i
  LEFT JOIN LATERAL (
    SELECT * FROM wild_card.runs r WHERE r.kind = 'make_now' AND r.ref = i.id ORDER BY r.created_at DESC LIMIT 1
  ) r ON true
 WHERE i.state NOT IN ('cut', 'expired') OR i.updated_at > now() - interval '30 days'
 ORDER BY i.rank NULLS LAST, i.created_at DESC
 LIMIT 300`;

export const WILD_CARD_SETTINGS_SQL = `SELECT key, value FROM wild_card.settings WHERE key IN ('require_approval', 'auto_run', 'publishing_live')`;

export async function readWildCard(q: HubQuery, spine: SpineRead): Promise<WildCardRead> {
  const [posts, ideas, settings] = await Promise.all([
    q<WildCardHubPostRow>(WILD_CARD_POSTS_SQL),
    q<WildCardHubIdeaRow>(WILD_CARD_IDEAS_SQL),
    q<{ key: string; value: unknown }>(WILD_CARD_SETTINGS_SQL),
  ]);
  const value = (key: string) => settings.rows.find((r) => r.key === key)?.value;
  const mine = forVertical(spine, 'wild_card');
  return {
    posts: posts.rows,
    ideas: ideas.rows,
    attempts: mine.attempts.filter((a) => a.content_ref).map((a) => ({
      attempt_id: a.attempt_id, post_id: a.content_ref!, status: a.status, trigger: a.trigger,
      requested_at: a.requested_at, finished_at: a.finished_at, media_id: a.media_id, permalink: a.permalink, error: a.error,
      schedule_id: a.schedule_id, slot: a.slot, publish_at: a.publish_at, approved_at: a.approved_at,
    })),
    schedules: mine.schedules.filter((r) => r.content_ref).map((r) => ({
      schedule_id: r.schedule_id, post_id: r.content_ref!, ny_date: r.ny_date, slot: r.slot, publish_at: r.publish_at,
      status: r.status, source: r.source, error: r.error, approved_at: r.approved_at,
    })),
    insights: insightRows(mine.insights, 'wild_card'),
    // Approval is always required for Wild Card (decision 5); a stored false is never read as off.
    requireApproval: true,
    // Live is the state (D16): stateOf(auto_run, publishing_live), each off unless literally true.
    publishingLive: postsToInstagram(stateOf(value('auto_run') === true, value('publishing_live') === true).state),
  };
}

/** No rows: the wild_card schema is not applied on this database yet. */
export const EMPTY_WILD_CARD_READ: WildCardRead = { posts: [], ideas: [], attempts: [], schedules: [], insights: [], requireApproval: true, publishingLive: false };

/** An unapplied wild_card schema shows no Wild Card posts rather than an error on every page (the AI Drama pattern). */
export async function readWildCardIfReady(q: HubQuery, spine: SpineRead): Promise<WildCardRead> {
  const { rows } = await q<{ ok: boolean }>(`SELECT to_regclass('wild_card.posts') IS NOT NULL AS ok`);
  if (!rows[0]?.ok) return EMPTY_WILD_CARD_READ;
  return readWildCard(q, spine);
}
