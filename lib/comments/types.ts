/** The comment bot's shapes (db/comments_schema.sql). Platform-neutral: Instagram is the only source today. */

export type Platform = 'instagram';
export const PLATFORMS: readonly Platform[] = ['instagram'];

export type CommentState = 'new' | 'waiting' | 'silent' | 'queued' | 'sent' | 'skipped' | 'failed';

/** A post the bot watches, as the platform reports it. */
export type PostRef = { mediaId: string; permalink: string | null; caption: string | null; postedAt: string };

/** A comment as the platform reports it. */
export type RawComment = { externalId: string; author: string | null; body: string; commentedAt: string | null };

export type CommentRow = {
  id: number;
  platform: Platform;
  externalId: string;
  mediaId: string;
  permalink: string | null;
  postCaption: string | null;
  author: string | null;
  body: string;
  commentedAt: string | null;
  route: string | null;
  reason: string | null;
  draft: string | null;
  flags: string[];
  state: CommentState;
  auto: boolean;
  sendAfter: string | null;
  approvedBy: string | null;
  replyText: string | null;
  sentAt: string | null;
  error: string | null;
  attempts: number;
  usd: number;
};

export type BotSettings = { platform: Platform; enabled: boolean; autoSend: boolean; capUsd: number; lastPollAt: string | null; lastError: string | null };

/** What a platform must do for the bot. */
export interface CommentSource {
  platform: Platform;
  /** Our own handle, so the bot never answers itself. */
  ownUsername(): Promise<string | null>;
  recentPosts(since: Date): Promise<PostRef[]>;
  comments(mediaId: string): Promise<RawComment[]>;
  /** Posts the reply; returns the platform's id for it. */
  reply(externalId: string, text: string): Promise<string>;
}

export type DraftOutcome = {
  route: string;
  energy: string | null;
  depth: string | null;
  reason: string;
  draft: string | null;
  flags: string[];
  state: Extract<CommentState, 'waiting' | 'silent' | 'queued' | 'failed'>;
  auto: boolean;
  sendAfter: Date | null;
  error: string | null;
  usd: number;
};

export interface CommentStore {
  settings(platform: Platform): Promise<BotSettings>;
  markPolled(platform: Platform, at: Date, error: string | null): Promise<void>;
  /** Inserts the new ones only (dedupe on platform + external id); returns how many were new. */
  insertComments(platform: Platform, post: PostRef, comments: RawComment[]): Promise<number>;
  spentToday(now: Date): Promise<number>;
  toDraft(platform: Platform, limit: number): Promise<CommentRow[]>;
  saveDraft(id: number, outcome: DraftOutcome): Promise<void>;
  lastSentAt(platform: Platform): Promise<Date | null>;
  nextToSend(platform: Platform, now: Date): Promise<CommentRow | null>;
  markSent(id: number, replyId: string, at: Date): Promise<void>;
  markSendFailed(id: number, error: string, retryAt: Date | null): Promise<void>;
}
