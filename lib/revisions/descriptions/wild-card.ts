/**
 * Targeted Revisions for Wild Card (hub-wiring decision 7; hub-contract.md §Owners C). A note on the caption, one frame
 * or the whole post remakes only what it touches, with Undo, through the shared revision engine.
 *
 * - The caption's wording is changed here and now: the interpreter gives the exact new caption, no model runs ($0).
 * - A frame (or the whole post) is never remade on the social worker: `revise` queues one wild_card.runs row of kind
 *   `revise` (ref = the post id, payload `{ instruction, part }`), which the Wild Card worker claims and runs
 *   (lib/wild-card/hub revisePost: writer, composer, reviewer as the note needs), under its own revise spend.
 *   Revised frames get fresh file names, so Undo puts the old frames array back and the old JPEGs still exist.
 *   The queued run's id is kept in the revision's captured `before` copy (`reviseRunId`), so Undo acts on exactly that
 *   run: a queued one is withdrawn, a running one is marked undone (revisePost then writes nothing), a finished one is
 *   undone from the version it kept (undoRevise). A direct caption edit has no run: Undo restores the captured copy.
 *
 * Part keys: `caption`/`caption`, `frame`/`<n>` (1-based, how people say it), `post`/`all` for the whole post.
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import type { FrameRef, Q, RunKind } from '@/lib/wild-card/db/types';

import type { ContentTypeDescription, FixKind, PartRef, PartState, PostSnapshot } from '../types';

export const WILD_CARD_STAGE_TAGS = ['ideas', 'brief', 'architect', 'writer', 'composer', 'reviewer', 'caption'] as const;
export const WILD_CARD_FIX_KINDS: readonly FixKind[] = ['wording', 'photo', 'layout'];
/** What one queued remake usually costs (hub-wiring decision 7: about $0.10–0.80). Caption wording is free. */
export const WILD_CARD_REVISE_ESTIMATE_USD: Record<'wording' | 'photo' | 'layout', number> = { wording: 0.3, photo: 0.8, layout: 0.5 };
export const CAPTION_MAX = 2200;

export type PostRow = { id: string; caption: string; frames: FrameRef[] | null; review_state: string; posted_at: string | null; content_item_id: string | null };

export type WildCardRevisionDeps = {
  insertRun: (q: Q, r: { kind: RunKind; ref?: string | null; payload?: Record<string, unknown> }) => Promise<string>;
  logReview: (q: Q, postId: string, action: 'revise', reason?: string | null, by?: string | null) => Promise<void>;
  updatePost: (q: Q, id: string, patch: { caption?: string; frames?: FrameRef[] }) => Promise<void>;
  unschedule: (q: Query, postId: string) => Promise<{ ok: boolean; note: string }>;
  /** lib/wild-card/hub/undo.ts undoRevise: puts back the version a finished revise run replaced. */
  undoRevise: (q: Q, runId: string) => Promise<void>;
};

/**
 * Undo of one queued remake, in one statement: a queued run is withdrawn (skipped, so the worker never claims it); a
 * running one keeps running but is marked undone (payload.undoneAt), and revisePost re-reads its run before writing
 * and writes nothing. No row when the run is neither queued nor running (or was already undone).
 */
export const WITHDRAW_REVISE_SQL = `UPDATE wild_card.runs SET
    state = CASE WHEN state = 'queued' THEN 'skipped' ELSE state END,
    stop_reason = CASE WHEN state = 'queued' THEN 'undone' ELSE stop_reason END,
    finished_at = CASE WHEN state = 'queued' THEN now() ELSE finished_at END,
    payload = payload || jsonb_build_object('undoneAt', now())
  WHERE id = $1::uuid AND kind = 'revise' AND state IN ('queued', 'running') AND NOT payload ? 'undoneAt'
  RETURNING id::text AS id`;

const postIdOf = (refs: ActionTarget) => refs.wildCardPostId ?? '';
const asQ = (q: Query): Q => q as unknown as Q;
const frameNo = (part: PartRef) => (part.kind === 'frame' && /^\d+$/.test(part.key) ? Number(part.key) : 0);
const blocked = (note: string) => ({ ok: false as const, reason: 'blocked' as const, note });

async function readPost(q: Query, postId: string): Promise<PostRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return null;
  const { rows } = await q(
    `SELECT id::text AS id, caption, frames, review_state, posted_at::text AS posted_at, content_item_id::text AS content_item_id
       FROM wild_card.posts WHERE id = $1::uuid`,
    [postId],
  );
  return (rows[0] as PostRow | undefined) ?? null;
}

/** Spine status for the engine: approved / scheduled come from the item's approval and waiting slot, as Carousels. */
export async function statusOf(q: Query, post: PostRow): Promise<PostSnapshot['status']> {
  if (post.posted_at) return 'published';
  if (post.review_state === 'archived') return 'rejected';
  const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'wild_card' AND native_ref = $1`, [post.id])).rows[0]?.id as string | undefined;
  if (!item) return post.review_state === 'approved' ? 'approved' : 'review';
  const slot = await q(`SELECT 1 FROM social_hub.schedule WHERE content_item_id = $1 AND status IN ('scheduled', 'publishing') LIMIT 1`, [item]);
  if (slot.rows.length) return 'scheduled';
  const ok = await q(`SELECT 1 FROM social_hub.approvals WHERE content_item_id = $1 AND decision = 'approved'`, [item]);
  return ok.rows.length || post.review_state === 'approved' ? 'approved' : 'review';
}

/** The state Undo puts back: the caption and the whole frames array (a remake may touch any frame). */
const stateOf = (post: PostRow): PartState => ({ copy: { caption: post.caption, frames: post.frames ?? [] }, files: (post.frames ?? []).map((f) => f.path) });

export function createWildCardDescription(deps: WildCardRevisionDeps): ContentTypeDescription {
  return {
    vertical: 'wild_card',
    label: 'Wild Card',
    stageTags: WILD_CARD_STAGE_TAGS,
    fixKinds: WILD_CARD_FIX_KINDS,
    argsGuide: {
      wording: 'For the caption (part caption/caption): args.value is the exact new caption, whole. For a frame or the whole post no args are needed; the instruction says what to change.',
      photo: 'No args are needed; the instruction says what picture the frame should have.',
      layout: 'No args are needed; the instruction says what to move or how the frame should be laid out.',
    },

    async load(q, refs) {
      const post = await readPost(q, postIdOf(refs));
      if (!post) return null;
      const frames = post.frames ?? [];
      return {
        vertical: 'wild_card',
        refs,
        status: await statusOf(q, post),
        parts: [
          { ref: { kind: 'caption', key: 'caption' }, text: post.caption },
          ...frames.map((f, i) => ({ ref: { kind: 'frame', key: String(i + 1) }, text: `Frame ${i + 1} of ${frames.length}`, layout: f.path.split('/').pop() })),
          { ref: { kind: 'post', key: 'all' }, text: `The whole ${frames.length > 1 ? 'carousel' : 'photo post'}` },
        ],
      };
    },

    estimate(fix) {
      return fix === 'wording' || fix === 'photo' || fix === 'layout' ? WILD_CARD_REVISE_ESTIMATE_USD[fix] : 0;
    },

    async revise({ q, refs, interpretation }) {
      const post = await readPost(q, postIdOf(refs));
      if (!post) return blocked('The post is gone.');
      const before = stateOf(post);
      const { part, fixKind, instruction } = interpretation;

      if (part.kind === 'caption') {
        if (fixKind !== 'wording') return blocked('The caption only takes a wording change.');
        const value = interpretation.args?.value?.trim();
        if (!value) return blocked('Say the new caption.');
        if (value.length > CAPTION_MAX) return blocked(`The caption is ${value.length - CAPTION_MAX} characters over Instagram’s ${CAPTION_MAX} limit.`);
        await deps.updatePost(asQ(q), post.id, { caption: value });
        await deps.logReview(asQ(q), post.id, 'revise', `Caption: ${instruction}`.slice(0, 300), null);
        return { ok: true, before, after: { copy: { caption: value, frames: post.frames ?? [] }, files: before.files } };
      }

      const frames = post.frames ?? [];
      const n = frameNo(part);
      if (part.kind === 'frame' && (n < 1 || n > frames.length)) return blocked(`This post has ${frames.length} ${frames.length === 1 ? 'frame' : 'frames'}.`);
      if (part.kind !== 'frame' && part.kind !== 'post') return blocked('Name the caption, a frame, or the whole post.');
      // The coordinator's shape: the worker reads exactly payload.instruction and payload.part (null = the whole post).
      const runPart: PartRef | null = part.kind === 'frame' ? { kind: 'frame', key: String(n) } : null;
      const runId = await deps.insertRun(asQ(q), { kind: 'revise', ref: post.id, payload: { instruction, part: runPart } });
      await deps.logReview(asQ(q), post.id, 'revise', `${runPart ? `Frame ${n}` : 'Whole post'} (${fixKind}): ${instruction}`.slice(0, 300), null);
      // The run id rides in the captured copy, so Undo of this revision undoes exactly this run.
      return { ok: true, before: { ...before, copy: { ...(before.copy as object), reviseRunId: runId } }, after: { copy: { queuedRun: runId, part: runPart }, files: [] } };
    },

    async restore({ q, refs, state }) {
      const postId = postIdOf(refs);
      const copy = (state.copy ?? {}) as { caption?: unknown; frames?: unknown; reviseRunId?: unknown };
      const runId = typeof copy.reviseRunId === 'string' && /^[0-9a-f-]{36}$/i.test(copy.reviseRunId) ? copy.reviseRunId : null;
      if (runId) {
        // Queued: withdrawn. Running: marked undone, so the worker writes nothing when it finishes.
        if ((await q(WITHDRAW_REVISE_SQL, [runId])).rows.length) return;
        // Finished: put back the whole version it replaced (post, caption, frames), kept on the run.
        const { rows } = await q(
          `SELECT state, payload ? 'previous' AS has_previous, payload ? 'undoneAt' AS undone FROM wild_card.runs WHERE id = $1::uuid AND kind = 'revise'`,
          [runId],
        );
        const run = rows[0] as { state?: string; has_previous?: boolean; undone?: boolean } | undefined;
        if (run?.state === 'done' && run.has_previous && !run.undone) await deps.undoRevise(asQ(q), runId);
        // A run that failed, was skipped or is already undone never changed the post: nothing to put back.
        if (run) return;
      }
      // A direct caption edit (or a run that is gone): the captured copy.
      await deps.updatePost(asQ(q), postId, {
        ...(typeof copy.caption === 'string' ? { caption: copy.caption } : {}),
        ...(Array.isArray(copy.frames) ? { frames: copy.frames as FrameRef[] } : {}),
      });
    },

    async unschedule(q, refs) {
      const postId = postIdOf(refs);
      const out = await deps.unschedule(q, postId);
      if (!out.ok) return out;
      // Decision 5: a revised post is reviewed again (revise, then approve or archive).
      await (await import('@/lib/wild-card/db/posts')).sendBackForReview(q, postId);
      return out;
    },
  };
}

export const wildCardDescription: ContentTypeDescription = createWildCardDescription({
  insertRun: async (q, r) => (await import('@/lib/wild-card/db/runs')).insertRun(q, r),
  logReview: async (q, postId, action, reason, by) => (await import('@/lib/wild-card/db/posts')).logReview(q, postId, action, reason ?? null, by ?? null),
  updatePost: async (q, id, patch) => (await import('@/lib/wild-card/db/posts')).updatePost(q, id, patch),
  async unschedule(q, postId) {
    const item = (await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = 'wild_card' AND native_ref = $1`, [postId])).rows[0]?.id as string | undefined;
    if (!item) return { ok: true, note: 'It had no slot.' };
    const { unscheduleItem } = await import('@/lib/social/overnight/schedule');
    return unscheduleItem(q, item);
  },
  undoRevise: async (q, runId) => (await import('@/lib/wild-card/hub/undo')).undoRevise({ q, runId }),
});
