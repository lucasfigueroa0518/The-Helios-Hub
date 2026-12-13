import type { ActionOutcome, ActionTarget, ContentActions } from '@/lib/publishing/actions/types';
import type { IdeaState, PostFormatHub, Q, RunKind, WildCardIdeaRow, WildCardPostRow } from '@/lib/wild-card/db/types';
import type { NewSeed } from '@/lib/wild-card/db/seeds';

/**
 * The Wild Card hub routes' logic (planning/Wild Card/hub-contract.md §Owners C; hub-wiring decisions 5, 8, 9, 11, 12, 15).
 * Pure over injected deps, so tests prove every rule with stubs. A route only writes rows: a seed (wild_card.seeds) or
 * a run (wild_card.runs, kind make_now) for the worker to claim, or a review change. It never runs the engine, never
 * calls a model and never opens a browser. Approve and Archive go through the type's content actions
 * (lib/publishing/actions/wild-card.ts), which also write the spine approval, so the pool and the hub act alike.
 */

export type Result = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): Result => ({ status: 200, body });
const no = (status: number, error: string): Result => ({ status, body: { error } });

export const TOPIC_MAX = 600;
export const NOTES_MAX = 2000;
export const REASON_MAX = 200;
export const MAX_IMAGES = 6;
/** The whole upload, under Vercel's 4.5 MB request limit (the form shrinks photos before sending). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const oneLine = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const block = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** A post id from the body: the post's uuid, or a Wild Card ref object. */
export function postIdOf(body: Record<string, unknown>): string | null {
  const raw = typeof body.postId === 'string' ? body.postId : typeof body.wildCardPostId === 'string' ? body.wildCardPostId : '';
  return UUID.test(raw.trim()) ? raw.trim().toLowerCase() : null;
}

/** An idea id from the body: the idea's uuid or its queue id `wild_card:idea:<uuid>`. */
export function ideaIdOf(body: Record<string, unknown>): string | null {
  const raw = (typeof body.ideaId === 'string' ? body.ideaId : '').trim().replace(/^wild_card:idea:/, '');
  return UUID.test(raw) ? raw.toLowerCase() : null;
}

// ── Seed ────────────────────────────────────────────────────────────────────

export type SeedImage = { type: string; bytes: Uint8Array };
export type SeedInput = { topic: unknown; link?: unknown; format?: unknown; notes?: unknown; images?: SeedImage[] };
export type SeedDeps = {
  q: Q;
  newId: () => string;
  upload: (objectPath: string, body: Buffer, contentType: string) => Promise<void>;
  insertSeed: (q: Q, s: NewSeed) => Promise<string>;
};

/** The bucket path of a seed's image n (1-based), hub-contract.md §Names. */
export const seedImagePath = (seedId: string, n: number, ext: string): string => `wild-card/seeds/${seedId}/${n}.${ext}`;

/** Checks a seed before anything is stored; null when it is fine. */
export function seedRefusal(input: SeedInput): string | null {
  const topic = block(input.topic);
  if (!topic) return 'Say what the post is about.';
  if (topic.length > TOPIC_MAX) return `The topic is ${topic.length - TOPIC_MAX} characters over the ${TOPIC_MAX} limit.`;
  const link = oneLine(input.link);
  if (link && !/^https?:\/\/\S+$/i.test(link)) return 'The link must start with http:// or https://';
  const format = oneLine(input.format);
  if (format && format !== 'photo' && format !== 'carousel') return 'The format is a photo, a carousel, or blank for the agent to pick.';
  if (block(input.notes).length > NOTES_MAX) return `The notes are over the ${NOTES_MAX}-character limit.`;
  const images = input.images ?? [];
  if (images.length > MAX_IMAGES) return `Add at most ${MAX_IMAGES} images.`;
  if (images.some((i) => !IMAGE_TYPES[i.type])) return 'Images must be JPEG, PNG or WebP.';
  if (images.reduce((n, i) => n + i.bytes.byteLength, 0) > MAX_UPLOAD_BYTES) return 'The images are too large together (4 MB at most).';
  return null;
}

/** Decision 11: topic (required), link, format (blank = the agent picks), notes, images. Images go up first, under the seed's id. */
export async function handleSeed(deps: SeedDeps, input: SeedInput, by: string | null): Promise<Result> {
  const refusal = seedRefusal(input);
  if (refusal) return no(400, refusal);
  const id = deps.newId();
  const imagePaths: string[] = [];
  try {
    for (const [i, img] of (input.images ?? []).entries()) {
      const path = seedImagePath(id, i + 1, IMAGE_TYPES[img.type]!);
      await deps.upload(path, Buffer.from(img.bytes), img.type);
      imagePaths.push(path);
    }
  } catch (error) {
    return no(502, `An image could not be stored, so nothing was seeded: ${error instanceof Error ? error.message : String(error)}`);
  }
  const format = oneLine(input.format);
  const seedId = await deps.insertSeed(deps.q, {
    id,
    topic: block(input.topic),
    link: oneLine(input.link) || null,
    format: (format || null) as PostFormatHub | null,
    notes: block(input.notes) || null,
    imagePaths,
    createdBy: by,
  });
  return ok({ id: seedId });
}

// ── Make it ─────────────────────────────────────────────────────────────────

export type MakeDeps = {
  q: Q;
  getIdea: (q: Q, id: string) => Promise<WildCardIdeaRow | null>;
  moveIdeaState: (q: Q, id: string, from: IdeaState[], to: IdeaState) => Promise<boolean>;
  insertRun: (q: Q, r: { kind: RunKind; ref?: string | null; payload?: Record<string, unknown> }) => Promise<string>;
};

/** The idea states Make it takes: waiting in the pool, or a make that failed (decision 15; never retried on its own). */
export const MAKEABLE: readonly IdeaState[] = ['pooled', 'failed'];

/** Decision 15: Make it queues one make_now run for the worker, spending from seed_cap_usd. The click is the approval. */
export async function handleMakeNow(deps: MakeDeps, body: Record<string, unknown>, by: string | null): Promise<Result> {
  const ideaId = ideaIdOf(body);
  if (!ideaId) return no(400, 'Unknown idea.');
  const idea = await deps.getIdea(deps.q, ideaId);
  if (!idea) return no(404, 'This idea is gone.');
  if (!MAKEABLE.includes(idea.state)) {
    const why: Partial<Record<IdeaState, string>> = {
      make_requested: 'This idea is already queued to be made.',
      making: 'This idea is being made now.',
      made: 'This idea already made a post.',
      cut: 'The critic cut this idea.',
      expired: 'This idea left the pool.',
    };
    return no(409, why[idea.state] ?? 'This idea can’t be made now.');
  }
  // The state move is the lock: a second click finds it already moved and queues nothing.
  if (!(await deps.moveIdeaState(deps.q, ideaId, [...MAKEABLE], 'make_requested'))) return no(409, 'This idea was just queued by another click.');
  let runId: string;
  try {
    runId = await deps.insertRun(deps.q, { kind: 'make_now', ref: ideaId, payload: { by } });
  } catch (error) {
    // No run was queued: the idea goes back where it was, so it is not stuck as "queued" with nothing to make it.
    await deps.moveIdeaState(deps.q, ideaId, ['make_requested'], idea.state).catch(() => false);
    return no(500, `“Make it” could not be queued, so nothing changed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return ok({ runId, note: 'Queued. The Wild Card worker makes it in about 10–15 minutes; it waits for your approval.' });
}

// ── Review: approve, archive, unarchive ─────────────────────────────────────

export type ReviewDeps = {
  q: Q;
  actions: () => Promise<Pick<ContentActions, 'approve' | 'reject'>>;
  getPost: (q: Q, id: string) => Promise<WildCardPostRow | null>;
  setReviewState: (q: Q, id: string, state: 'waiting', reason: null, by: string | null) => Promise<void>;
  today: () => string;
};

const asResult = (out: ActionOutcome): Result => (out.ok ? ok({ note: out.note }) : no(out.status ?? 409, out.note));
const target = (postId: string): ActionTarget => ({ wildCardPostId: postId });

/** Decision 5: approve into the stock (review state and the spine approval, in the type's action). */
export async function handleApprove(deps: ReviewDeps, body: Record<string, unknown>, by: string | null): Promise<Result> {
  const postId = postIdOf(body);
  if (!postId) return no(400, 'Unknown post.');
  const actions = await deps.actions();
  if (!actions.approve) return no(500, 'Wild Card approval is not wired.');
  return asResult(await actions.approve(target(postId), by ?? 'unknown'));
}

/** Decision 8: archive with an optional one-line reason; it won't post and any waiting slot opens. */
export async function handleArchive(deps: ReviewDeps, body: Record<string, unknown>, by: string | null): Promise<Result> {
  const postId = postIdOf(body);
  if (!postId) return no(400, 'Unknown post.');
  const reason = oneLine(body.reason);
  if (reason.length > REASON_MAX) return no(400, `Keep the reason to one line (${REASON_MAX} characters).`);
  const actions = await deps.actions();
  if (!actions.reject) return no(500, 'Wild Card archive is not wired.');
  return asResult(await actions.reject(target(postId), by ?? 'unknown', reason ? { note: reason } : undefined));
}

/** Back to waiting for review. A posted post, or one whose moment has passed, stays archived. */
export async function handleUnarchive(deps: ReviewDeps, body: Record<string, unknown>, by: string | null): Promise<Result> {
  const postId = postIdOf(body);
  if (!postId) return no(400, 'Unknown post.');
  const post = await deps.getPost(deps.q, postId);
  if (!post) return no(404, 'This post is gone.');
  if (post.reviewState !== 'archived') return no(409, 'This post is not archived.');
  if (post.postedAt) return no(409, 'This post already posted.');
  if (post.goodUntil && post.goodUntil < deps.today()) return no(409, `Its moment passed on ${post.goodUntil}, so it stays archived.`);
  await deps.setReviewState(deps.q, postId, 'waiting', null, by);
  return ok({ note: 'Back in the stock, waiting for your review.' });
}

// ── Frames ──────────────────────────────────────────────────────────────────

/** Frame n (0-based) of a post's frames jsonb, or null. */
export function framePathOf(frames: unknown, n: number): string | null {
  if (!Array.isArray(frames) || !Number.isInteger(n) || n < 0) return null;
  const f = frames[n] as { path?: unknown } | undefined;
  return f && typeof f.path === 'string' && f.path.startsWith('wild-card/') ? f.path : null;
}
