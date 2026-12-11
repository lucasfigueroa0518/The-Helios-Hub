/** Postgres for the comment bot (db/comments_schema.sql): the worker's store and the hub's reads and taps. */
import type { BotSettings, CommentRow, CommentState, CommentStore, Platform } from './types';

export type Query = (text: string, params?: unknown[]) => Promise<{ rows: any[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any

const NY_DAY_START = `(date_trunc('day', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York')`;
const COLS = `id, platform, external_id, media_id, permalink, post_caption, author, body, commented_at, route, reason, draft, flags, state, auto,
  send_after, approved_by, reply_text, sent_at, error, attempts, usd`;

const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

export function toRow(r: Record<string, unknown>): CommentRow {
  return {
    id: Number(r.id), platform: r.platform as Platform, externalId: String(r.external_id), mediaId: String(r.media_id),
    permalink: (r.permalink as string | null) ?? null, postCaption: (r.post_caption as string | null) ?? null, author: (r.author as string | null) ?? null,
    body: String(r.body ?? ''), commentedAt: iso(r.commented_at), route: (r.route as string | null) ?? null, reason: (r.reason as string | null) ?? null,
    draft: (r.draft as string | null) ?? null, flags: (r.flags as string[] | null) ?? [], state: r.state as CommentState, auto: Boolean(r.auto),
    sendAfter: iso(r.send_after), approvedBy: (r.approved_by as string | null) ?? null, replyText: (r.reply_text as string | null) ?? null,
    sentAt: iso(r.sent_at), error: (r.error as string | null) ?? null, attempts: Number(r.attempts ?? 0), usd: Number(r.usd ?? 0),
  };
}

function toSettings(r: Record<string, unknown> | undefined, platform: Platform): BotSettings {
  if (!r) return { platform, enabled: false, autoSend: true, capUsd: 2, lastPollAt: null, lastError: null };
  return { platform, enabled: Boolean(r.enabled), autoSend: Boolean(r.auto_send), capUsd: Number(r.daily_cap_usd), lastPollAt: iso(r.last_poll_at), lastError: (r.last_error as string | null) ?? null };
}

export async function readSettings(query: Query, platform: Platform): Promise<BotSettings> {
  const { rows } = await query(`SELECT * FROM comments.settings WHERE platform = $1`, [platform]);
  return toSettings(rows[0], platform);
}

export function pgCommentStore(query: Query): CommentStore {
  return {
    settings: (platform) => readSettings(query, platform),
    async markPolled(platform, at, error) {
      await query(`UPDATE comments.settings SET last_poll_at = $2, last_error = $3, updated_at = now() WHERE platform = $1`, [platform, at, error]);
    },
    async insertComments(platform, post, comments) {
      let added = 0;
      for (const c of comments) {
        const { rows } = await query(
          `INSERT INTO comments.comments (platform, external_id, media_id, permalink, post_caption, post_at, author, body, commented_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (platform, external_id) DO NOTHING RETURNING id`,
          [platform, c.externalId, post.mediaId, post.permalink, post.caption, post.postedAt || null, c.author, c.body, c.commentedAt],
        );
        added += rows.length;
      }
      return added;
    },
    async spentToday() {
      const { rows } = await query(`SELECT coalesce(sum(usd), 0) AS usd FROM comments.cost_events WHERE created_at >= ${NY_DAY_START}`);
      return Number(rows[0]?.usd ?? 0);
    },
    async toDraft(platform, limit) {
      const { rows } = await query(`SELECT ${COLS} FROM comments.comments WHERE platform = $1 AND state = 'new' ORDER BY created_at, id LIMIT $2`, [platform, limit]);
      return rows.map(toRow);
    },
    async saveDraft(id, o) {
      await query(
        `UPDATE comments.comments SET route = $2, energy = $3, depth = $4, reason = $5, draft = $6, flags = $7, state = $8, auto = $9,
           send_after = $10, error = $11, usd = usd + $12, updated_at = now() WHERE id = $1 AND state = 'new'`,
        [id, o.route, o.energy, o.depth, o.reason, o.draft, o.flags, o.state, o.auto, o.sendAfter, o.error, o.usd],
      );
      if (o.usd > 0) await query(`INSERT INTO comments.cost_events (comment_id, component, usd) VALUES ($1, 'draft', $2)`, [id, o.usd]);
    },
    async lastSentAt(platform) {
      const { rows } = await query(`SELECT max(sent_at) AS at FROM comments.comments WHERE platform = $1 AND sent_at IS NOT NULL`, [platform]);
      return rows[0]?.at ? new Date(rows[0].at) : null;
    },
    async nextToSend(platform, now) {
      const { rows } = await query(
        `SELECT ${COLS} FROM comments.comments WHERE platform = $1 AND state = 'queued' AND (send_after IS NULL OR send_after <= $2)
         ORDER BY send_after NULLS FIRST, id LIMIT 1`,
        [platform, now],
      );
      return rows[0] ? toRow(rows[0]) : null;
    },
    async markSent(id, replyId, at) {
      await query(
        `UPDATE comments.comments SET state = 'sent', reply_text = coalesce(reply_text, draft), reply_external_id = $2, sent_at = $3, error = NULL, updated_at = now()
         WHERE id = $1`,
        [id, replyId, at],
      );
    },
    async markSendFailed(id, error, retryAt) {
      await query(
        `UPDATE comments.comments SET attempts = attempts + 1, error = $2, state = CASE WHEN $3::timestamptz IS NULL THEN 'failed' ELSE state END,
           send_after = coalesce($3::timestamptz, send_after), updated_at = now() WHERE id = $1`,
        [id, error, retryAt],
      );
    },
  };
}

/* ---------- Hub reads and taps ---------- */

export async function commentsForPost(query: Query, permalink: string): Promise<CommentRow[]> {
  const { rows } = await query(`SELECT ${COLS} FROM comments.comments WHERE permalink = $1 ORDER BY commented_at DESC NULLS LAST, id DESC LIMIT 200`, [permalink]);
  return rows.map(toRow);
}

/** Replies waiting for a tap, per post permalink. */
export async function waitingByPermalink(query: Query): Promise<Record<string, number>> {
  const { rows } = await query(`SELECT permalink, count(*)::int AS n FROM comments.comments WHERE state = 'waiting' AND permalink IS NOT NULL GROUP BY permalink`);
  return Object.fromEntries(rows.map((r) => [String(r.permalink), Number(r.n)]));
}

export type TapResult = { ok: true; row: CommentRow } | { ok: false; error: string };

/** Approve (optionally edited) a waiting, silent or failed comment, or stop an auto reply that has not gone out. */
export async function tapComment(query: Query, id: number, action: 'approve' | 'skip', by: string, text?: string): Promise<TapResult> {
  if (action === 'approve') {
    const reply = text?.trim();
    const { rows } = await query(
      `UPDATE comments.comments SET state = 'queued', reply_text = coalesce($2, draft), approved_by = $3, approved_at = now(), auto = false,
         send_after = NULL, attempts = 0, error = NULL, updated_at = now()
       WHERE id = $1 AND state IN ('waiting', 'silent', 'failed', 'queued') AND coalesce($2, draft) IS NOT NULL AND coalesce($2, draft) <> ''
       RETURNING ${COLS}`,
      [id, reply || null, by],
    );
    return rows[0] ? { ok: true, row: toRow(rows[0]) } : { ok: false, error: 'This comment can’t be sent now (already sent, or nothing to send).' };
  }
  const { rows } = await query(
    `UPDATE comments.comments SET state = 'skipped', approved_by = $2, approved_at = now(), updated_at = now()
     WHERE id = $1 AND state IN ('new', 'waiting', 'silent', 'failed', 'queued') RETURNING ${COLS}`,
    [id, by],
  );
  return rows[0] ? { ok: true, row: toRow(rows[0]) } : { ok: false, error: 'This comment was already sent.' };
}

export type BotHealth = BotSettings & { spentTodayUsd: number; sentToday: number; waiting: number };

export async function botHealth(query: Query, platform: Platform): Promise<BotHealth> {
  const [settings, spent, counts] = await Promise.all([
    readSettings(query, platform),
    query(`SELECT coalesce(sum(usd), 0) AS usd FROM comments.cost_events WHERE created_at >= ${NY_DAY_START}`),
    query(
      `SELECT count(*) FILTER (WHERE state = 'waiting')::int AS waiting, count(*) FILTER (WHERE sent_at >= ${NY_DAY_START})::int AS sent
       FROM comments.comments WHERE platform = $1`,
      [platform],
    ),
  ]);
  return { ...settings, spentTodayUsd: Number(spent.rows[0]?.usd ?? 0), sentToday: Number(counts.rows[0]?.sent ?? 0), waiting: Number(counts.rows[0]?.waiting ?? 0) };
}

export async function updateSettings(query: Query, platform: Platform, patch: { enabled?: boolean; autoSend?: boolean }): Promise<void> {
  await query(
    `UPDATE comments.settings SET enabled = coalesce($2, enabled), auto_send = coalesce($3, auto_send), updated_at = now() WHERE platform = $1`,
    [platform, patch.enabled ?? null, patch.autoSend ?? null],
  );
}
