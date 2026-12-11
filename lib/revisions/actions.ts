/**
 * Targeted Revisions verbs for the user-action layer (lib/publishing/actions):
 * `revise` queues one `requested` row and returns at once (the social worker
 * interprets and runs it, lib/revisions/worker.ts); `undoRevision` walks a
 * part back one revision, or to the pipeline's original with `original: true`;
 * `continueRevision` re-queues a row paused at its cap or ceiling with a raised
 * allowance. Any hub user may revise (no role check).
 *
 * Each content type's action file passes its spine query and how to find the
 * post's spine item from its refs (the revisions log is keyed by that item).
 */
import type { ActionFn, ActionInput, ActionOutcome, ActionTarget, ContentActions } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import { findContentItem } from '@/lib/social-hub/spine';
import type { Vertical } from '@/lib/social-hub/types';

import { REVISION_REF_KEY } from './box-state';
import { hasAnyCap, noCapNote } from './caps';
import { continueAfterCeiling, okMessage, restoreOriginal, undoMessage, undoRevision, type EngineDeps } from './engine';
import type { Attachment } from './kit';
import { VERTICAL_LABELS, descriptionFor, kitFor } from './registry';
import { createRequest, getRequest, recentForItem } from './store';
import { INSTRUCTION_MAX_CHARS, type PartRef } from './types';

const LOCKED = new Set(['published', 'rejected']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReviseDeps = {
  vertical: Vertical;
  query: () => Promise<Query>;
  itemOf: (q: Query, target: ActionTarget) => Promise<string | null>;
  /**
   * The post's spine item for a READ (the revision box's poll): a lookup that never writes. Default:
   * `social_hub.content_items` through `query`, by the type's revision ref (native_ref is the id text,
   * so lower case). The verbs' `itemOf` upserts the item and is only for the write paths.
   */
  findItem?: (q: Query, target: ActionTarget) => Promise<string | null>;
  /** Engine notices (undo and restore send none today); defaults to the console. */
  notify?: (msg: string) => Promise<void>;
  now?: () => Date;
};

const bad = (note: string): ActionOutcome => ({ ok: false, note, status: 400 });
const GONE: ActionOutcome = { ok: false, note: 'The post is gone.', status: 409 };
const conflict = (o: { ok: boolean; note: string }): ActionOutcome => (o.ok ? o : { ...o, status: 409 });

/** What the revise verb also takes on a type with a kit (G1): images uploaded through revision-attachment, or links. */
export type RevisionInput = ActionInput & { attachments?: Attachment[] };
export const MAX_ATTACHMENTS = 6;

/** A well-formed attachment list (https only, short ids and names), or null. */
export function parseAttachments(v: unknown): Attachment[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_ATTACHMENTS) return null;
  const out: Attachment[] = [];
  for (const a of v) {
    const o = a as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return null;
    if (typeof o.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(o.id)) return null;
    if (o.kind !== 'image' && o.kind !== 'link') return null;
    if (typeof o.url !== 'string' || o.url.length > 2000 || !/^https:\/\//i.test(o.url)) return null;
    if (o.name !== undefined && (typeof o.name !== 'string' || o.name.length > 200)) return null;
    out.push({ id: o.id, kind: o.kind, url: o.url, ...(typeof o.name === 'string' ? { name: o.name } : {}) });
  }
  return out;
}

const BUSY_NOTE: Record<string, string> = {
  requested: 'Another change to this post is still being made. Wait for it to finish, then send this one.',
  running: 'Another change to this post is still being made. Wait for it to finish, then send this one.',
  undo_requested: 'An Undo on this post is still running. Wait for it to finish, then send this one.',
  waiting_ok: 'Another change to this post is waiting for an OK on its cost. OK it or Undo it first.',
  asking: 'A change to this post is waiting on your answer to its question. Answer it first.',
};

/**
 * The status of a message on this post that is still in flight, or null: queued or running (or an Undo that runs
 * on the worker), waiting for an OK, or a kit message that ran and ended on an open question (an answered
 * question has a reply row; `parentId` is the question being answered now, so it doesn't count).
 */
export async function busyMessage(q: Query, itemId: string, parentId: string | null): Promise<string | null> {
  const { rows } = await q(
    `SELECT CASE WHEN r.undone_by IS NOT NULL AND r.undone_at IS NULL THEN 'undo_requested' ELSE r.status END AS status
       FROM revisions.requests r
      WHERE r.item_id = $1 AND r.kind = 'message' AND ($2::uuid IS NULL OR r.id <> $2::uuid)
        AND (r.status IN ('requested', 'running', 'waiting_ok')
             OR (r.undone_by IS NOT NULL AND r.undone_at IS NULL)
             OR (r.status = 'asking' AND r.plan ? 'agent'
                 AND NOT EXISTS (SELECT 1 FROM revisions.requests c WHERE c.parent_id = r.id)))
      ORDER BY r.created_at DESC LIMIT 1`,
    [itemId, parentId],
  );
  return rows.length ? String((rows[0] as { status: unknown }).status) : null;
}

/** The revision verbs, plus `okRevision` (revisions that do anything: OK a message waiting on its estimate). */
export type RevisionVerbs = Pick<ContentActions, 'revise' | 'undoRevision' | 'continueRevision' | 'revisions'> & { okRevision: ActionFn };

const validPart = (p: PartRef | undefined): p is PartRef =>
  !!p && typeof p.kind === 'string' && typeof p.key === 'string' && p.kind.trim() !== '' && p.key.trim() !== '';

export function reviseVerbs(deps: ReviseDeps): RevisionVerbs {
  const label = VERTICAL_LABELS[deps.vertical];
  const engine = (q: Query): EngineDeps => ({
    q,
    notify: deps.notify ?? (async (msg) => console.log(`[revisions] ${msg}`)),
    now: deps.now ?? (() => new Date()),
  });

  return {
    async revise(t, by, input) {
      const instruction = typeof input?.instruction === 'string' ? input.instruction.trim() : '';
      if (!instruction) return bad('Say what to change.');
      if (instruction.length > INSTRUCTION_MAX_CHARS) return bad(`Keep it under ${INSTRUCTION_MAX_CHARS} characters.`);
      if (input?.parentId !== undefined && !UUID.test(input.parentId)) return bad('That question is not on this post.');

      const attachments = parseAttachments((input as RevisionInput | undefined)?.attachments);
      if (!attachments) return bad(`Attach up to ${MAX_ATTACHMENTS} images or https links.`);

      // A type with a kit runs the agent (no caps: the cost is shown, and over $2 it waits for an OK, D2/D9).
      const kit = kitFor(deps.vertical);
      const desc = kit ? null : descriptionFor(deps.vertical);
      if (!kit && !desc) return { ok: false, note: `Revisions are not available for ${label} yet.`, status: 409 };
      if (!kit && attachments.length) return bad(`${label} can’t take attachments yet.`);
      // Refused here, not after a paid interpreter call: with no approved cap nothing could run.
      if (!kit && !hasAnyCap(deps.vertical)) return { ok: false, note: noCapNote(deps.vertical), status: 409 };

      const q = await deps.query();
      const itemId = await deps.itemOf(q, t);
      if (!itemId) return GONE;
      const snap = kit ? await kit.load(q, t) : await desc!.load(q, t);
      if (!snap) return GONE;
      if (LOCKED.has(snap.status)) return { ok: false, note: `This ${label} post is ${snap.status} and can no longer be revised.`, status: 409 };

      if (input?.parentId) {
        const parent = await getRequest(q, input.parentId);
        if (!parent || parent.itemId !== itemId || parent.status !== 'asking') return bad('That question is not open on this post.');
        // One reply per question, so two replies cannot start two paid runs.
        const { rows } = await q(`SELECT 1 FROM revisions.requests WHERE parent_id = $1 LIMIT 1`, [parent.id]);
        if (rows.length) return { ok: false, note: 'That question was already answered.', status: 409 };
      }
      // A6: one message at a time per post, here and not only in the box, so two paid runs never edit the same post.
      const busy = await busyMessage(q, itemId, input?.parentId ?? null);
      if (busy) return { ok: false, note: BUSY_NOTE[busy] ?? BUSY_NOTE.running!, status: 409 };
      await createRequest(q, { vertical: deps.vertical, refs: t, itemId, by, instruction, parentId: input?.parentId ?? null, kind: 'message', attachments });
      return { ok: true, note: 'Revising…' };
    },

    async undoRevision(t, by, input) {
      if (input?.messageId !== undefined) {
        if (!UUID.test(input.messageId)) return bad('Say which revision to undo.');
        const q = await deps.query();
        const itemId = await deps.itemOf(q, t);
        if (!itemId) return GONE;
        return conflict(await undoMessage(engine(q), itemId, input.messageId, by));
      }
      const part = input?.part;
      if (!validPart(part)) return bad('Say which part to undo.');
      const q = await deps.query();
      const itemId = await deps.itemOf(q, t);
      if (!itemId) return GONE;
      const p = { kind: part.kind, key: part.key };
      const out = input?.original ? await restoreOriginal(engine(q), itemId, p, by) : await undoRevision(engine(q), itemId, p, by);
      return conflict(out);
    },

    /** OK a kit message waiting on its cost estimate: `{ messageId }`; the worker resumes it. */
    async okRevision(t, by, input) {
      const id = input?.messageId;
      if (!id || !UUID.test(id)) return bad('Say which revision to OK.');
      const q = await deps.query();
      const itemId = await deps.itemOf(q, t);
      if (!itemId) return GONE;
      return conflict(await okMessage(engine(q), itemId, id, by));
    },

    async continueRevision(t, by, input) {
      const id = input?.revisionId;
      if (!id || !UUID.test(id)) return bad('Say which revision to continue.');
      const usd = input?.overrideUsd;
      if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0) return bad('The allowed amount must be a positive number.');
      const q = await deps.query();
      const itemId = await deps.itemOf(q, t);
      if (!itemId) return GONE;
      const row = await getRequest(q, id);
      if (!row || row.itemId !== itemId) return { ok: false, note: 'That revision is not on this post.', status: 404 };
      return conflict(await continueAfterCeiling(engine(q), id, by, usd));
    },

    /**
     * The post's rows, newest first, for the post view's revision box. Reads only: a post that is not
     * on the spine yet has no revisions ([]), and looking it up never creates its item.
     */
    async revisions(t) {
      const q = await deps.query();
      const find = deps.findItem ?? ((qq: Query, tt: ActionTarget) => {
        const ref = tt[REVISION_REF_KEY[deps.vertical]];
        return ref ? findContentItem(qq, deps.vertical, ref.toLowerCase()) : Promise.resolve(null);
      });
      const itemId = await find(q, t);
      return itemId ? recentForItem(q, itemId) : [];
    },
  };
}
