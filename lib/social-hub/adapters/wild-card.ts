import { attemptStatus, boardDate, cancelNote, historyByMedia, iso, latest, nyDateFor, scheduleStatus, slotCategory, slotText, text } from '@/lib/social-hub/adapters/common';
import { hubId } from '@/lib/social-hub/ids';
import { foldLifecycle } from '@/lib/social-hub/lifecycle';
import type { WildCardHubIdeaRow, WildCardHubPostRow, WildCardRead } from '@/lib/social-hub/queries/wild-card';
import type { FactorValue, HubIdea, HubPost, HubStatus, IdeaState, MetricSnapshot, NativeField } from '@/lib/social-hub/types';

/**
 * Wild Card posts and ideas for the hub (planning/Wild Card/hub-contract.md, hub-wiring decisions 1–8). A post is one
 * wild_card.posts row through its life (waiting → approved → scheduled → posting → published), under the id
 * `wild_card:<post id>`; a revise changes the same row, so the id never changes. Archived posts stay visible and read
 * as rejected: they never post. The ideas are the ranked idea pool (wild_card.ideas), best rank first.
 */

const VERTICAL = 'wild_card' as const;

/** The idea's queue id (lib/content-type/idea-queue.ts IDEA_ID). */
export const wildCardIdeaHubId = (ideaId: string): string => `${VERTICAL}:idea:${ideaId}`;

/** The idea id inside a queue id, or null when it is not a Wild Card idea. */
export function wildCardIdeaOf(hubIdeaId: string): string | null {
  const m = /^wild_card:idea:([0-9a-f-]{36})$/i.exec(hubIdeaId);
  return m ? m[1]!.toLowerCase() : null;
}

const SOURCE_LABEL: Record<string, string> = { night: 'The night', seed: 'Your seed', make_now: 'Make it', backlog: 'Local backlog' };
const FORMAT_LABEL: Record<string, string> = { photo: 'Photo', carousel: 'Carousel' };

type Context = { slot: string | null; approvedAt: string | null };

const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []);

export function wildCardTitle(row: Pick<WildCardHubPostRow, 'title' | 'caption'>): string {
  const title = text(row.title) ?? text(row.caption?.split('\n')[0]);
  return title ? `Wild Card · ${title.length > 80 ? `${title.slice(0, 79)}…` : title}` : 'Wild Card post';
}

/** Frames through /api/wild-card/frames (a short signed URL; the bucket stays private). `v` changes when a revise stores a new frame. */
export function wildCardSlides(row: Pick<WildCardHubPostRow, 'id' | 'frames' | 'title' | 'caption'>) {
  const frames = Array.isArray(row.frames) ? row.frames : [];
  return frames.map((f, i) => ({
    src: `/api/wild-card/frames/${row.id}/${i}?v=${encodeURIComponent((f?.path ?? '').split('/').pop() ?? '')}`,
    alt: `${wildCardTitle(row)}, frame ${i + 1}`,
    photo: null,
    layout: null,
    headline: null,
    body: null,
  }));
}

/** What the review screen flags: the reviewer's open flags, and the date a moment post stops being good. */
export function wildCardReviewNotes(row: Pick<WildCardHubPostRow, 'flags' | 'good_until'>): string[] {
  return [...listOf(row.flags), ...(row.good_until ? [`Good until ${row.good_until.slice(0, 10)}`] : [])];
}

function nativeFields(row: WildCardHubPostRow, ctx: Context): NativeField[] {
  return [
    { group: 'content', label: 'Format', value: FORMAT_LABEL[row.format] ?? row.format },
    { group: 'content', label: 'Made by', value: SOURCE_LABEL[row.source] ?? row.source },
    { group: 'content', label: 'Good until', value: row.good_until ? row.good_until.slice(0, 10) : 'Evergreen' },
    { group: 'production', label: 'Frames', value: String(Array.isArray(row.frames) ? row.frames.length : 0) },
    { group: 'production', label: 'Cost', value: row.cost_usd == null ? '—' : `$${Number(row.cost_usd).toFixed(2)}` },
    { group: 'scheduling', label: 'Posting slot', value: ctx.slot ? slotText(ctx.slot) : '—' },
    { group: 'scheduling', label: 'Review', value: row.review_state === 'archived' ? `Archived${row.archive_reason ? `: ${row.archive_reason}` : ''}` : ctx.approvedAt ? 'Approved' : 'Needs approval' },
  ];
}

function factorValues(row: WildCardHubPostRow, ctx: Context): Record<string, FactorValue> {
  const frames = Array.isArray(row.frames) ? row.frames.length : 0;
  return {
    format: { kind: 'category', key: row.format, label: FORMAT_LABEL[row.format] ?? row.format },
    source: { kind: 'category', key: row.source, label: SOURCE_LABEL[row.source] ?? row.source },
    frames: { kind: 'category', key: String(frames), label: `${frames} ${frames === 1 ? 'frame' : 'frames'}` },
    moment: row.good_until ? { kind: 'category', key: 'moment', label: 'Tied to a moment' } : { kind: 'category', key: 'evergreen', label: 'Evergreen' },
    slot: slotCategory(ctx.slot, {}),
  };
}

function shell(row: WildCardHubPostRow, ctx: Context) {
  const archived = row.review_state === 'archived';
  return {
    vertical: VERTICAL,
    format: 'feed' as const,
    name: wildCardTitle(row),
    description: text(row.caption),
    slot: ctx.slot ? { id: ctx.slot, label: slotText(ctx.slot) } : null,
    pipelineHref: '/wild-card',
    media: { kind: 'slides' as const, slides: wildCardSlides(row) },
    costMicros: row.cost_usd == null ? null : Math.round(Number(row.cost_usd) * 1_000_000),
    costNote: null,
    native: nativeFields(row, ctx),
    factorValues: factorValues(row, ctx),
    // Approval is always required (decision 5). An archived post reads as rejected everywhere: it never posts.
    approval: {
      required: true,
      approvedAt: archived ? null : ctx.approvedAt,
      note: archived ? `Archived (rejected)${row.archive_reason ? `: ${row.archive_reason}` : ''}` : ctx.approvedAt ? 'Approved' : null,
    },
    idea: row.idea_id ? { id: wildCardIdeaHubId(row.idea_id), label: text(row.title) ?? 'Wild Card idea' } : null,
    generatedAt: iso(row.updated_at ?? row.created_at),
    versions: [],
    sources: [],
    costItemKey: `${VERTICAL}:${row.id}`,
    reviewNotes: wildCardReviewNotes(row),
  };
}

/** A post with no spine row yet: waiting, approved and waiting for a slot, archived, or posted. */
function bareStatus(row: WildCardHubPostRow): { status: HubStatus; note: string } {
  if (row.posted_at) return { status: 'published', note: 'Posted' };
  if (row.review_state === 'archived') return { status: 'cancelled', note: row.archive_reason ? `Archived: ${row.archive_reason}` : 'Archived' };
  if (row.review_state === 'approved') return { status: 'ready', note: 'Approved, waiting for a Wild Card slot' };
  return { status: 'ready', note: 'Waiting for review' };
}

export function wildCardPosts(read: WildCardRead): HubPost[] {
  const history = historyByMedia(read.insights);
  const byId = new Map(read.posts.map((p) => [p.id, p]));
  const posts: HubPost[] = [];

  for (const row of read.attempts) {
    const post = byId.get(row.post_id);
    if (!post) continue;
    const status = attemptStatus(row.status);
    const snapshots: MetricSnapshot[] = row.media_id ? history.get(row.media_id) ?? [] : [];
    const finished = iso(row.finished_at);
    const approvedAt = row.trigger === 'force' ? iso(row.requested_at) : iso(row.approved_at) ?? iso(post.approved_at);
    posts.push({
      ...shell(post, { slot: row.slot, approvedAt }),
      id: hubId(VERTICAL, 'attempt', row.attempt_id),
      status,
      statusNote: status === 'failed' ? text(row.error) : null,
      postedAt: status === 'published' ? finished : null,
      publishAt: iso(row.publish_at),
      nyDate: nyDateFor(status === 'published' ? finished : null, row.publish_at, row.requested_at),
      permalink: row.permalink,
      metrics: latest(snapshots),
      history: snapshots,
      refs: { attemptId: row.attempt_id, wildCardPostId: row.post_id, ...(row.schedule_id ? { scheduleId: row.schedule_id } : {}) },
    });
  }
  for (const row of read.schedules) {
    const post = byId.get(row.post_id);
    if (!post) continue;
    const status: HubStatus = scheduleStatus(row.status);
    posts.push({
      ...shell(post, { slot: row.slot, approvedAt: iso(row.approved_at) ?? iso(post.approved_at) }),
      id: hubId(VERTICAL, 'schedule', row.schedule_id),
      status,
      statusNote: status === 'cancelled' ? cancelNote(row.error) : status === 'failed' ? text(row.error) : null,
      postedAt: null,
      publishAt: iso(row.publish_at),
      nyDate: row.ny_date.slice(0, 10),
      permalink: null,
      metrics: {},
      history: [],
      refs: { scheduleId: row.schedule_id, wildCardPostId: row.post_id },
    });
  }
  // Every post as content: the lifecycle view keeps it only when nothing live holds it.
  for (const row of read.posts) {
    const { status, note } = bareStatus(row);
    posts.push({
      ...shell(row, { slot: null, approvedAt: iso(row.approved_at) }),
      id: hubId(VERTICAL, 'post', row.id),
      status,
      statusNote: note,
      postedAt: iso(row.posted_at),
      publishAt: null,
      // Stock waits for a slot, so it has no day of its own until it is booked or posted.
      nyDate: boardDate({ postedAt: row.posted_at }),
      permalink: null,
      metrics: {},
      history: [],
      refs: { wildCardPostId: row.id },
    });
  }
  return foldLifecycle(VERTICAL, posts);
}

// ── The idea pool ──────────────────────────────────────────────────────────

/** The idea's state on the pool screen, from its own state and its post's. */
function ideaState(row: WildCardHubIdeaRow, post: WildCardHubPostRow | undefined): { state: IdeaState; why: string | null } {
  switch (row.state) {
    case 'cut':
      return { state: 'retired', why: 'Cut by the critic' };
    case 'expired':
      return { state: 'retired', why: row.moment_until ? 'Its moment passed' : 'Ranked past the pool' };
    case 'failed':
      return { state: 'idea_only', why: 'The last make failed' };
    case 'make_requested':
      return { state: 'idea_only', why: 'Make it requested' };
    case 'making':
      return { state: 'idea_only', why: 'Being made' };
    case 'made': {
      if (!post) return { state: 'content_ready', why: 'Made' };
      if (post.posted_at) return { state: 'published', why: 'Posted' };
      if (post.review_state === 'archived') return { state: 'retired', why: post.archive_reason ? `Post archived: ${post.archive_reason}` : 'Post archived' };
      return { state: 'content_ready', why: post.review_state === 'approved' ? 'Approved, waiting for a slot' : 'Post made, waiting for review' };
    }
    default:
      return { state: 'idea_only', why: null };
  }
}

function ideaRun(row: WildCardHubIdeaRow): HubIdea['run'] {
  if (!row.run_id || !row.run_state) return null;
  const state = row.run_state === 'queued' ? 'queued' : row.run_state === 'running' ? 'running' : row.run_state === 'failed' ? 'failed' : null;
  if (!state) return null;
  // A failed run shows only while the idea still says so (a later night may have made it since).
  if (state === 'failed' && row.state !== 'failed') return null;
  return { state, stage: null, error: text(row.run_error), requestedAt: iso(row.run_created_at) ?? '', startedAt: iso(row.run_started_at) };
}

/**
 * The ranked idea pool. The queue sorts by score, best first, so the critic's rank (1 = best) is carried as its
 * negative; the pool's number column shows the position (`pool.order: 'rank'`).
 */
export function wildCardIdeas(read: Pick<WildCardRead, 'ideas' | 'posts'>): HubIdea[] {
  const posts = new Map(read.posts.map((p) => [p.id, p]));
  return read.ideas.map((row) => {
    const post = row.post_id ? posts.get(row.post_id) : undefined;
    const { state, why } = ideaState(row, post);
    const made = Boolean(post) && state !== 'retired';
    return {
      id: wildCardIdeaHubId(row.id),
      vertical: VERTICAL,
      title: text(row.says) ?? text(row.hook) ?? 'Wild Card idea',
      score: row.rank == null ? null : -Number(row.rank),
      scoreLabel: 'Critic rank',
      breakdown: row.rank == null ? null : { formula: 'The night’s critic ranks the pooled ideas and tonight’s new ones together.', parts: [{ label: 'Rank', points: null, detail: `${row.rank}${text(row.rank_why) ? `: ${row.rank_why}` : ''}` }] },
      state,
      hasContent: made,
      versionCount: made ? 1 : 0,
      generatedAt: made ? iso(post!.created_at) : null,
      createdAt: iso(row.created_at),
      detail: [text(row.hook), text(row.source), row.moment_until ? `Good until ${row.moment_until.slice(0, 10)}` : 'Evergreen', why].filter(Boolean).join(' · '),
      yours: Boolean(row.seed_id),
      link: row.link && /^https:\/\//.test(row.link) ? row.link : null,
      run: ideaRun(row),
    };
  });
}
