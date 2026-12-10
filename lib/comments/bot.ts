/**
 * The comment bot's loop (plan: claude.ai artifact "Comment bot plan", Lucas's calls 2026-12-10). Runs on helios-social
 * every minute: polls for new comments every 5 minutes on posts from the last 14 days, drafts each once with the comment
 * lab's two cached calls (lib/personality/lab.ts), auto-sends laughs and thank-yous, queues the rest for a tap, and sends at
 * most one reply a minute, never overnight (New York time). Drafting stops at the day's cap ($2) and logs every call to
 * comments.cost_events. Everything it touches is injected, so tests run it offline.
 */
import { runComment, type Create } from '@/lib/personality/lab';
import type { LabPost } from '@/lib/personality/posts';
import type { Route } from '@/lib/personality/prompts';

import type { CommentRow, CommentSource, CommentStore, DraftOutcome } from './types';

export const POLL_EVERY_MS = 5 * 60_000;
export const SEND_GAP_MS = 60_000;
export const LOOKBACK_DAYS = 14;
/** Auto replies wait this long, so a person can still stop one. */
export const AUTO_HOLD_MS = 15 * 60_000;
/** Replies go out 8:00 AM to 10:00 PM New York time. */
export const SEND_HOURS_NY = { start: 8, end: 22 } as const;
/** Laughs (a joke gets emoji, no model writes it) and thank-yous (`nice`) may send on their own. */
export const AUTO_ROUTES: readonly Route[] = ['joke', 'nice'];
/** What one comment can cost at most (router + writer with search), kept free under the cap before drafting it. */
export const DRAFT_RESERVE_USD = 0.06;
const DRAFTS_PER_TICK = 10;
const MAX_SEND_ATTEMPTS = 3;
const MAX_COMMENT_CHARS = 1000;

export function nyHour(at: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(at));
}

export const inSendHours = (at: Date) => {
  const h = nyHour(at);
  return h >= SEND_HOURS_NY.start && h < SEND_HOURS_NY.end;
};

/** The lab's view of a live post: it only ever sees the copy and the caption; a live post has only its caption. */
function labPost(row: CommentRow): LabPost {
  return { id: row.mediaId, type: 'Samples', date: '', permalink: row.permalink, caption: row.postCaption ?? '', copy: row.postCaption ?? '' } as LabPost;
}

/** Route and write one comment, and decide where it goes. */
export async function draftOne(create: Create, row: CommentRow, autoSend: boolean, now: Date): Promise<DraftOutcome> {
  const result = await runComment(create, { comment: row.body.slice(0, MAX_COMMENT_CHARS), post: labPost(row) });
  const { decision } = result;
  const draft = result.fields?.reply?.trim() || null;
  const base = { route: decision.route, energy: decision.energy, depth: decision.depth, reason: decision.reason, draft, flags: result.flags, usd: result.usd };
  if (result.error) return { ...base, state: 'failed', auto: false, sendAfter: null, error: result.error };
  if (!draft) return { ...base, state: 'silent', auto: false, sendAfter: null, error: null };
  const auto = autoSend && AUTO_ROUTES.includes(decision.route) && result.flags.length === 0;
  return auto
    ? { ...base, state: 'queued', auto: true, sendAfter: new Date(now.getTime() + AUTO_HOLD_MS), error: null }
    : { ...base, state: 'waiting', auto: false, sendAfter: null, error: null };
}

export type TickDeps = {
  store: CommentStore;
  source: CommentSource;
  /** Made on first use, so a tick with nothing to draft never builds a client. */
  create: () => Create;
  now?: () => Date;
  log?: (message: string, fields?: Record<string, unknown>) => void;
};

export type TickReport = { enabled: boolean; polled: boolean; fetched: number; drafted: number; capped: boolean; sent: number; errors: string[] };

export async function tick(deps: TickDeps): Promise<TickReport> {
  const now = deps.now?.() ?? new Date();
  const log = deps.log ?? (() => {});
  const { store, source } = deps;
  const report: TickReport = { enabled: false, polled: false, fetched: 0, drafted: 0, capped: false, sent: 0, errors: [] };
  const settings = await store.settings(source.platform);
  if (!settings.enabled) return report;
  report.enabled = true;

  // 1. Fetch, every 5 minutes.
  const lastPoll = settings.lastPollAt ? Date.parse(settings.lastPollAt) : 0;
  if (now.getTime() - lastPoll >= POLL_EVERY_MS) {
    report.polled = true;
    let pollError: string | null = null;
    try {
      const own = (await source.ownUsername())?.toLowerCase() ?? null;
      const posts = await source.recentPosts(new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000));
      for (const post of posts) {
        const found = (await source.comments(post.mediaId)).filter((c) => c.body.trim() && (!own || c.author?.toLowerCase() !== own));
        if (found.length) report.fetched += await store.insertComments(source.platform, post, found);
      }
    } catch (error) {
      pollError = error instanceof Error ? error.message : String(error);
      report.errors.push(`poll: ${pollError}`);
    }
    await store.markPolled(source.platform, now, pollError);
  }

  // 2. Draft, until the day's cap.
  const pending = await store.toDraft(source.platform, DRAFTS_PER_TICK);
  if (pending.length) {
    let spent = await store.spentToday(now);
    let create: Create | null = null;
    for (const row of pending) {
      if (spent + DRAFT_RESERVE_USD > settings.capUsd) {
        report.capped = true;
        log('comments_cap_reached', { spentUsd: Number(spent.toFixed(4)), capUsd: settings.capUsd });
        break;
      }
      create ??= deps.create();
      const outcome = await draftOne(create, row, settings.autoSend, now).catch((error): DraftOutcome => ({
        route: 'error', energy: null, depth: null, reason: '', draft: null, flags: [], state: 'failed', auto: false, sendAfter: null,
        error: error instanceof Error ? error.message : String(error), usd: 0,
      }));
      await store.saveDraft(row.id, outcome);
      spent += outcome.usd;
      report.drafted += 1;
      if (outcome.error) report.errors.push(`draft ${row.id}: ${outcome.error}`);
    }
  }

  // 3. Send at most one, at most once a minute, never overnight.
  if (inSendHours(now)) {
    const last = await store.lastSentAt(source.platform);
    if (!last || now.getTime() - last.getTime() >= SEND_GAP_MS) {
      const next = await store.nextToSend(source.platform, now);
      const text = next?.replyText?.trim() || next?.draft?.trim();
      if (next && text) {
        try {
          const replyId = await source.reply(next.externalId, text);
          await store.markSent(next.id, replyId, now);
          report.sent = 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const retry = next.attempts + 1 < MAX_SEND_ATTEMPTS ? new Date(now.getTime() + POLL_EVERY_MS) : null;
          await store.markSendFailed(next.id, message, retry);
          report.errors.push(`send ${next.id}: ${message}`);
        }
      }
    }
  }
  return report;
}
