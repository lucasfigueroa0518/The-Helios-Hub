/**
 * Targeted Revisions engine: runs one claimed revision, and undoes or restores a part.
 *
 * The worker claims a row and stores the interpretation before calling runRevision.
 * The engine never deletes rendered files: it only records paths in before/after,
 * and descriptions keep every version on disk.
 *
 * Review rule: any change to an approved or scheduled post (revise, undo, restore)
 * first sends it back to review via description.unschedule. Nothing here re-approves.
 */
import type { Query } from '@/lib/social/store/pg';

import { withUndoFailure } from './box-state';
import { CeilingReached, capFor, createCostMeter, noCapNote } from './caps';
import type { LoadedPost, RevisionKit } from './kit';
import { VERTICAL_LABELS, descriptionFor, kitFor } from './registry';
import {
  changesOf,
  getRequest,
  laterChangedMessage,
  latestApplied,
  listForItem,
  markApplied,
  markChangesUndone,
  markEnded,
  markMessageUndone,
  markRunning,
  markUndone,
  okWaiting,
  releasePendingUndo,
  requestMessageUndo,
  requeueWithOverride,
  unmarkMessageUndone,
  unmarkUndone,
} from './store';
import { RevisionFailure, type ContentTypeDescription, type CostMeter, type PartRef, type PartState, type PostSnapshot, type RevisionResult, type RevisionRow } from './types';

export type EngineDeps = { q: Query; notify: (msg: string) => Promise<void>; now: () => Date };
export type EngineOutcome = { ok: boolean; note: string };

const LOCKED: ReadonlyArray<PostSnapshot['status']> = ['published', 'rejected'];
const SEND_BACK: ReadonlyArray<PostSnapshot['status']> = ['approved', 'scheduled'];

const usd = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`;
const partName = (p: PartRef) => `${p.kind} ${p.key}`;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function safeNotify(deps: EngineDeps, msg: string) {
  try {
    await deps.notify(msg);
  } catch (e) {
    console.error('[revisions] notify failed:', errText(e));
  }
}

/** unschedule that never throws. */
async function sendBackToReview(desc: ContentTypeDescription, q: Query, refs: RevisionRow['refs']): Promise<EngineOutcome> {
  try {
    return await desc.unschedule(q, refs);
  } catch (e) {
    return { ok: false, note: errText(e) };
  }
}

/** What a run has done so far, so a failure at any point can be cleaned up honestly. */
type RunState = {
  desc: ContentTypeDescription | null;
  meter: CostMeter | null;
  /** Set once revise reported new content on the post; cleared once that content is logged or rolled back. */
  revisedBefore: PartState | null;
  sentBack: boolean;
};

/** Runs one revision. `row` is already claimed (status `running`) with its interpretation stored. */
export async function runRevision(deps: EngineDeps, row: RevisionRow): Promise<void> {
  const st: RunState = { desc: null, meter: null, revisedBefore: null, sentBack: false };
  try {
    await runSteps(deps, row, st);
  } catch (e) {
    // Anything unexpected: never leave the row `running` or revised content unlogged.
    const spent = st.meter?.spent ?? 0;
    const why = `The revision stopped on an unexpected error: ${errText(e)}.`;
    if (st.revisedBefore) return endWithRollback(deps, row, st, why, spent);
    await markEnded(deps.q, row.id, 'failed', `${why} The original was kept.${reviewSuffix(st)}`, spent);
  }
}

const reviewSuffix = (st: RunState) => (st.sentBack ? ' The post was sent back to review and stays there.' : '');

/**
 * Restores the part's `before` and ends the row `failed`. If the restore itself fails,
 * the row still ends `failed` with a loud note and a notification goes out.
 */
async function endWithRollback(deps: EngineDeps, row: RevisionRow, st: RunState, why: string, spent: number): Promise<void> {
  const before = st.revisedBefore!;
  const part = row.interpretation!.part;
  try {
    await st.desc!.restore({ q: deps.q, refs: row.refs, part, state: before });
    st.revisedBefore = null;
    await markEnded(deps.q, row.id, 'failed', `${why} The original was restored.${reviewSuffix(st)}`, spent);
  } catch (e) {
    const label = VERTICAL_LABELS[row.vertical];
    const loud = `${why} The engine could not roll back (${errText(e)}); the post may still carry the revised content.`;
    await markEnded(deps.q, row.id, 'failed', `${loud}${reviewSuffix(st)}`, spent);
    await safeNotify(deps, `Needs attention: a ${label} revision of ${partName(part)} failed and could not roll back; the post may still carry the revised content.`);
  }
}

async function runSteps(deps: EngineDeps, row: RevisionRow, st: RunState): Promise<void> {
  const { q } = deps;
  const label = VERTICAL_LABELS[row.vertical];
  const fail = (note: string, cost = 0) => markEnded(q, row.id, 'failed', note, cost);

  const interp = row.interpretation;
  if (!interp) return fail('This revision has no interpretation, so nothing was changed.');
  const desc = descriptionFor(row.vertical);
  if (!desc) return fail(`Revisions are not available for ${label} yet.`);
  st.desc = desc;

  // Refusals and cap pauses happen before anything touches the post (no unschedule, no spend).
  const snap = await desc.load(q, row.refs);
  if (!snap) return fail(`This ${label} post could not be found, so nothing was changed.`);
  if (LOCKED.includes(snap.status)) return fail(`This ${label} post is ${snap.status} and can no longer be revised.`);
  if (!desc.fixKinds.includes(interp.fixKind)) {
    return fail(`${label} does not offer a ${interp.fixKind} fix, so nothing was changed.`);
  }
  const cap = capFor(row.vertical, interp.fixKind);
  if (!cap) return fail(noCapNote(row.vertical, interp.fixKind));

  const override = row.overrideUsd ?? 0;
  const effectiveCap = Math.max(cap.capUsd, override);
  const ceiling = Math.max(cap.ceilingUsd, override);
  await markRunning(q, row.id, interp, cap.capUsd, cap.ceilingUsd);

  const estimate = desc.estimate(interp.fixKind);
  if (estimate > effectiveCap) {
    return markEnded(
      q,
      row.id,
      'paused_at_cap',
      `This ${interp.fixKind} fix is estimated at ${usd(estimate)}, above the ${usd(effectiveCap)} cap for ${label}. Allow a higher amount to run it.`,
      0,
    );
  }
  const meter = createCostMeter(ceiling);
  st.meter = meter;

  // Back to review before any content changes, so a scheduled post never goes out half-revised.
  if (SEND_BACK.includes(snap.status)) {
    const back = await sendBackToReview(desc, q, row.refs);
    if (!back.ok) return fail(`The post could not be sent back to review (${back.note}), so nothing was changed.`);
    st.sentBack = true;
  }

  const pauseAtCeiling = async () => {
    await markEnded(
      q,
      row.id,
      'paused_at_ceiling',
      `Paused at the ${usd(ceiling)} ceiling for ${label} after spending ${usd(meter.spent)}. Nothing was changed; you can keep going.${reviewSuffix(st)}`,
      meter.spent,
    );
    await safeNotify(
      deps,
      `A ${label} revision of ${partName(interp.part)} reached its ${usd(ceiling)} ceiling (spent ${usd(meter.spent)}) and is paused. Open the post to keep going.`,
    );
  };

  let result: RevisionResult;
  try {
    result = await desc.revise({ q, refs: row.refs, interpretation: interp, meter });
  } catch (e) {
    // The description's own note, already accurate (it may say the original could NOT be kept).
    if (e instanceof RevisionFailure) return fail(`${e.message}${reviewSuffix(st)}`, meter.spent);
    if (e instanceof CeilingReached || meter.spent > ceiling) return pauseAtCeiling();
    return fail(`The ${interp.fixKind} fix failed and the original was kept: ${errText(e)}.${reviewSuffix(st)}`, meter.spent);
  }
  if (result.ok) st.revisedBefore = result.before;

  if (meter.spent > ceiling) {
    // The description swallowed CeilingReached. Never keep work done past the ceiling.
    if (st.revisedBefore) {
      return endWithRollback(deps, row, st, `The revision went past the ${usd(ceiling)} ceiling for ${label}.`, meter.spent);
    }
    return pauseAtCeiling();
  }
  if (!result.ok) return markEnded(q, row.id, result.reason, `${result.note}${reviewSuffix(st)}`, meter.spent);

  // The post may have changed while revise ran.
  const now = await desc.load(q, row.refs);
  if (!now || LOCKED.includes(now.status)) {
    const what = now ? `became ${now.status}` : 'disappeared';
    return endWithRollback(deps, row, st, `The post ${what} while the revision ran, so it was not kept.`, meter.spent);
  }
  if (SEND_BACK.includes(now.status)) {
    const back = await sendBackToReview(desc, q, row.refs);
    if (!back.ok) {
      return endWithRollback(deps, row, st, `The post was approved during the revision and could not be sent back to review (${back.note}).`, meter.spent);
    }
    st.sentBack = true;
  }

  const applied = await markApplied(q, row.id, { before: result.before, after: result.after, costUsd: meter.spent });
  if (applied) {
    st.revisedBefore = null;
    return;
  }
  // The row left `running` underneath us: someone else owns its status now, so do not
  // overwrite it, but do not leave an unlogged change on the post either.
  try {
    await desc.restore({ q, refs: row.refs, part: interp.part, state: result.before });
    st.revisedBefore = null;
    console.error(`[revisions] ${row.id} was no longer running; the revision was rolled back.`);
  } catch (e) {
    st.revisedBefore = null;
    await safeNotify(
      deps,
      `Needs attention: a ${label} revision of ${partName(interp.part)} could not be logged or rolled back (${errText(e)}); the post may still carry the revised content.`,
    );
  }
}

/** Shared guard for undo and restore: the type exists and the post is not locked. */
async function editable(q: Query, row: RevisionRow): Promise<{ desc: ContentTypeDescription; snap: PostSnapshot } | EngineOutcome> {
  const label = VERTICAL_LABELS[row.vertical];
  const desc = descriptionFor(row.vertical);
  if (!desc) return { ok: false, note: `Revisions are not available for ${label} yet.` };
  const snap = await desc.load(q, row.refs);
  if (!snap) return { ok: false, note: `This ${label} post could not be found.` };
  if (LOCKED.includes(snap.status)) return { ok: false, note: `This ${label} post is ${snap.status} and can no longer be changed.` };
  return { desc, snap };
}

/**
 * After the undo rows are claimed: send an approved/scheduled post back to review, then
 * restore `state`. On any failure the claims are released and nothing is reported as done.
 */
async function reviewThenRestore(
  q: Query,
  g: { desc: ContentTypeDescription; snap: PostSnapshot },
  row: RevisionRow,
  part: PartRef,
  state: PartState,
  claimed: string[],
): Promise<EngineOutcome | null> {
  const release = async () => {
    for (const id of claimed) await unmarkUndone(q, id);
  };
  let sentBack = false;
  if (SEND_BACK.includes(g.snap.status)) {
    const back = await sendBackToReview(g.desc, q, row.refs);
    if (!back.ok) {
      await release();
      return { ok: false, note: `The post could not be sent back to review (${back.note}), so nothing changed.` };
    }
    sentBack = true;
  }
  try {
    await g.desc.restore({ q, refs: row.refs, part, state });
  } catch (e) {
    await release();
    const review = sentBack ? ' The post was sent back to review and stays there.' : '';
    return { ok: false, note: `Restoring ${partName(part)} failed and its content did not change: ${errText(e)}.${review}` };
  }
  return null;
}

/**
 * Reverts the latest applied revision of `part` (restores its `before`) and marks it undone.
 * Calling it again walks back one more. Sends an approved/scheduled post back to review first;
 * never re-approves.
 */
export async function undoRevision(deps: EngineDeps, itemId: string, part: PartRef, by: string): Promise<EngineOutcome> {
  const { q } = deps;
  const latest = await latestApplied(q, itemId, part);
  if (!latest || !latest.before) return { ok: false, note: `There is nothing to undo on ${partName(part)}.` };
  const guard = await editable(q, latest);
  if (!('desc' in guard)) return guard;

  // Claim the undo first so two undos cannot both restore the same row.
  if (!(await markUndone(q, latest.id, by))) {
    return { ok: false, note: `That revision of ${partName(part)} was already undone; nothing changed.` };
  }
  const failed = await reviewThenRestore(q, guard, latest, part, latest.before, [latest.id]);
  return failed ?? { ok: true, note: `Undid the last revision of ${partName(part)}.` };
}

/**
 * Undoes every change one box message made that is still in place, newest first (each through
 * undoRevision, so review and restore rules are the same as a part's Undo). A part changed again
 * by a later message is left alone: undoing under that later change would drop it too. Stops at
 * the first failure and says how far it got.
 */
export async function undoMessage(deps: EngineDeps, itemId: string, messageId: string, by: string): Promise<EngineOutcome> {
  const message = await getRequest(deps.q, messageId);
  if (!message || message.itemId !== itemId || message.kind !== 'message') return { ok: false, note: 'That revision is not on this post.' };
  // A kit message (revisions that do anything): Undo restores its snapshot, the whole message at once.
  if (message.snapshot || (message.status === 'waiting_ok' && kitFor(message.vertical))) return undoKitMessage(deps, message, by);
  const applied = newestAppliedFirst((await changesOf(deps.q, messageId)).filter((r) => r.status === 'applied' && r.part));
  if (!applied.length) return { ok: false, note: 'Nothing from that revision is still in place.' };

  let undone = 0;
  const kept: string[] = [];
  for (const r of applied) {
    const latest = await latestApplied(deps.q, itemId, r.part!);
    if (latest?.id !== r.id) {
      kept.push(partName(r.part!));
      continue;
    }
    const out = await undoRevision(deps, itemId, r.part!, by);
    if (!out.ok) {
      const done = undone ? `Undid ${undone} of ${applied.length} changes, then stopped: ` : '';
      return { ok: false, note: `${done}${out.note}` };
    }
    undone += 1;
  }
  const keptNote = kept.length ? ` Left ${kept.join(', ')} as is: a later revision changed ${kept.length === 1 ? 'it' : 'them'} again.` : '';
  if (!undone) return { ok: false, note: `Nothing was undone.${keptNote}` };
  return { ok: true, note: `Undid ${undone === 1 ? '1 change' : `${undone} changes`}.${keptNote}` };
}

/** A description's refusal that holds until another fix is undone (whole-item types' `made` check), not a transient failure. */
const REFUSED_UNTIL_UNDONE = /undo that fix first/i;

/** Newest applied first: the order the revisions were put in place (finished), then created, then id. */
function newestAppliedFirst(rows: RevisionRow[]): RevisionRow[] {
  const key = (r: RevisionRow) => [r.finishedAt ?? '', r.createdAt, r.id] as const;
  return [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i += 1) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? 1 : -1;
    return 0;
  });
}

/**
 * Puts `part` back to the pipeline's original by walking its applied revisions NEWEST -> OLDEST:
 * each step restores that row's `before` (whole-item types such as text on screen and explainers
 * can only go back one revision at a time; per-part types recompute their derived fields each step)
 * and the last step lands on the first row's `before`, the original. Every row is claimed first; an
 * approved/scheduled post is sent back to review ONCE before the first step. The walk stops at the
 * first failure: that row and the older ones are released (still applied) and the note says how many
 * were undone and why it stopped. Running it again picks up from there. Never re-approves.
 */
export async function restoreOriginal(deps: EngineDeps, itemId: string, part: PartRef, by: string): Promise<EngineOutcome> {
  const { q } = deps;
  const chain = newestAppliedFirst(
    (await listForItem(q, itemId)).filter((r) => r.status === 'applied' && r.part?.kind === part.kind && r.part?.key === part.key),
  );
  if (chain.length === 0) return { ok: false, note: `${partName(part)} is already the original.` };
  const guard = await editable(q, chain[0]);
  if (!('desc' in guard)) return guard;

  const release = async (rows: RevisionRow[]) => {
    for (const r of rows) await unmarkUndone(q, r.id);
  };
  const claimed: RevisionRow[] = [];
  for (const r of chain) if (await markUndone(q, r.id, by)) claimed.push(r);
  if (claimed.length === 0) return { ok: false, note: `Those revisions of ${partName(part)} were already undone; nothing changed.` };
  if (claimed.length !== chain.length) {
    // Someone undid one of them meanwhile: walking around it could skip a step of the chain.
    await release(claimed);
    return { ok: false, note: `The revisions of ${partName(part)} changed while restoring, so nothing changed. Try again.` };
  }

  let sentBack = false;
  if (SEND_BACK.includes(guard.snap.status)) {
    const back = await sendBackToReview(guard.desc, q, chain[0].refs);
    if (!back.ok) {
      await release(claimed);
      return { ok: false, note: `The post could not be sent back to review (${back.note}), so nothing changed.` };
    }
    sentBack = true;
  }
  const review = sentBack ? ' The post was sent back to review and stays there.' : '';

  for (let i = 0; i < chain.length; i += 1) {
    const r = chain[i];
    try {
      if (!r.before) throw new Error('This revision has no record of what came before it');
      await guard.desc.restore({ q, refs: r.refs, part, state: r.before });
    } catch (e) {
      await release(chain.slice(i));
      const why = errText(e).replace(/\.+$/, '');
      if (i === 0) return { ok: false, note: `Restoring ${partName(part)} failed and its content did not change: ${why}.${review}` };
      // A later fix to another part refuses until it is undone: trying again alone would stop at the same place.
      const next = REFUSED_UNTIL_UNDONE.test(why)
        ? ' The older ones are still in place. Undo the fix it names first, then use Restore original again.'
        : ' The older ones are still in place; Restore original again picks up from there.';
      return { ok: false, note: `Undid ${i} of ${chain.length} revisions of ${partName(part)}, then stopped: ${why}.${next}${review}` };
    }
  }
  return { ok: true, note: `Restored the original ${partName(part)}.` };
}

/**
 * The user's go-ahead on a row paused at its cap or ceiling: raise its allowance to
 * `overrideUsd` and queue it again. The worker re-runs it from the start.
 */
export async function continueAfterCeiling(deps: EngineDeps, id: string, by: string, overrideUsd: number): Promise<EngineOutcome> {
  if (!Number.isFinite(overrideUsd) || overrideUsd <= 0) return { ok: false, note: 'The allowed amount must be a positive number.' };
  const note = `Continued by ${by}, allowing up to ${usd(overrideUsd)}.`;
  if (!(await requeueWithOverride(deps.q, id, overrideUsd, note))) {
    return { ok: false, note: 'Only a paused revision can be continued; nothing changed.' };
  }
  return { ok: true, note };
}

// ---- Kit messages (revisions that do anything, CONTRACT §5) ----

/**
 * Types whose Undo runs on their own worker (the explainers job folder, the AI Drama project folder; Wild Card's
 * revisions all run on the Wild Card worker, which owns its working files): their Undo is asked for here and run by the
 * worker that claims the type (runPendingUndo, from its revisions tick). Every other type undoes right here, on the hub.
 */
export const WORKER_UNDO: ReadonlySet<RevisionRow['vertical']> = new Set(['explainers', 'reel_ai_drama', 'wild_card']);

export const CHANGED_AFTER_NOTE = 'This post changed after that revision, so Undo would overwrite it.';

/**
 * True when the post's files moved on after the message (a pipeline rebuild, a meme placed, a manual edit):
 * a file the message left is gone, or a file is there that neither the message nor the snapshot had.
 * A post already back at its snapshot's files is fine (a failed run that put itself back). A message with
 * no after-files (it never rendered) has nothing to compare, so it is not refused.
 */
export function changedAfterMessage(message: Pick<RevisionRow, 'afterFiles' | 'snapshot'>, files: readonly string[]): boolean {
  const after = message.afterFiles;
  if (!after) return false;
  const before = message.snapshot?.files ?? [];
  const now = new Set(files);
  const beforeSet = new Set(before);
  if (beforeSet.size === now.size && [...beforeSet].every((f) => now.has(f))) return false;
  const afterSet = new Set(after);
  return after.some((f) => !now.has(f)) || files.some((f) => !afterSet.has(f) && !beforeSet.has(f));
}

/** What both Undo paths check before touching the post: no later message on top, the post is there and editable, and unchanged since. */
async function undoGuard(q: Query, kit: RevisionKit, message: RevisionRow): Promise<{ post: LoadedPost } | EngineOutcome> {
  const label = VERTICAL_LABELS[message.vertical];
  const later = await laterChangedMessage(q, message);
  if (later) return { ok: false, note: `A later revision (“${later.instruction.slice(0, 80)}”) changed this post again. Undo that one first.` };
  const post = await kit.load(q, message.refs);
  if (!post) return { ok: false, note: `This ${label} post could not be found.` };
  if (post.status === 'published' || post.status === 'rejected') return { ok: false, note: `This ${label} post is ${post.status} and can no longer be changed.` };
  if (changedAfterMessage(message, post.files)) return { ok: false, note: CHANGED_AFTER_NOTE };
  return { post };
}

/** Sends an approved/scheduled post back to review, then restores the snapshot. Never throws. */
async function putBackSnapshot(q: Query, kit: RevisionKit, message: RevisionRow, post: LoadedPost): Promise<{ ok: boolean; note: string; sentBack: boolean }> {
  let sentBack = false;
  if (post.status === 'approved' || post.status === 'scheduled') {
    let back: EngineOutcome;
    try {
      back = await kit.unschedule(q, message.refs);
    } catch (e) {
      back = { ok: false, note: errText(e) };
    }
    if (!back.ok) return { ok: false, note: `The post could not be sent back to review (${back.note}), so nothing changed.`, sentBack };
    sentBack = true;
  }
  try {
    await kit.restore(q, message.refs, message.snapshot!);
  } catch (e) {
    const review = sentBack ? ' The post was sent back to review and stays there.' : '';
    return { ok: false, note: `Putting the post back failed and it did not change: ${errText(e)}.${review}`, sentBack };
  }
  return { ok: true, note: `Undid that revision: the post is back as it was before it.${sentBack ? ' It was sent back to review.' : ''}`, sentBack };
}

/**
 * Undo of a kit message: puts the post back to the snapshot taken before its first change, and marks the
 * message and its change rows undone. Refused while the message runs, when a later message changed the
 * post again (restoring under it would drop that one too: undo the later one first), and when the post's
 * files changed after the message (a pipeline write Undo would overwrite). A `waiting_ok` message
 * with no snapshot made no change: it just ends undone ("Don't, and undo these"). Approved or scheduled posts
 * go back to review first; nothing re-approves. Rows and files are never deleted. For WORKER_UNDO types the
 * Undo is only asked for here; the type's worker runs it (runPendingUndo).
 */
async function undoKitMessage(deps: EngineDeps, message: RevisionRow, by: string): Promise<EngineOutcome> {
  const { q } = deps;
  const label = VERTICAL_LABELS[message.vertical];
  if (message.status === 'undone') return { ok: false, note: 'That revision was already undone; nothing changed.' };
  if (message.status === 'running' || message.status === 'requested') return { ok: false, note: 'That revision is still running. Undo it once it finishes.' };
  if (message.undoneBy && !message.undoneAt) return { ok: false, note: 'That revision is already being undone.' };

  if (!message.snapshot) {
    // Only a waiting message gets here: nothing was changed, so ending it is the whole undo.
    const { rows } = await q(
      `UPDATE revisions.requests SET status = 'undone', undone_at = now(), undone_by = $2, finished_at = COALESCE(finished_at, now())
        WHERE id = $1 AND status = 'waiting_ok' AND snapshot IS NULL RETURNING id`,
      [message.id, by],
    );
    return rows.length ? { ok: true, note: 'Stopped that revision; nothing had been changed.' } : { ok: false, note: 'That revision changed meanwhile; nothing was undone. Try again.' };
  }

  const kit = kitFor(message.vertical);
  if (!kit) return { ok: false, note: `Revisions are not available for ${label} yet.` };
  const guard = await undoGuard(q, kit, message);
  if (!('post' in guard)) return guard;

  if (WORKER_UNDO.has(message.vertical)) {
    if (!(await requestMessageUndo(q, message.id, by))) return { ok: false, note: 'That revision can’t be undone now; nothing changed.' };
    return { ok: true, note: 'Undoing that revision. The post goes back in a minute or two.' };
  }

  // Claim first, so two Undos can't both restore.
  const prior = await markMessageUndone(q, message.id, by);
  if (!prior) return { ok: false, note: 'That revision can’t be undone now; nothing changed.' };
  const out = await putBackSnapshot(q, kit, message, guard.post);
  if (!out.ok) {
    await unmarkMessageUndone(q, message.id, prior);
    return { ok: false, note: out.note };
  }
  await markChangesUndone(q, message.id, by);
  return { ok: true, note: out.note };
}

/**
 * The worker side of a WORKER_UNDO type's Undo. `row` is already claimed (claimPendingUndo: status `undone`,
 * `prior` its status before). Runs the same checks as the hub (a later message, the post's state, files
 * changed since) on this machine, then restores. On any refusal or failure the message goes back to `prior`
 * with why added to its note, so the box shows it. Never throws.
 */
export async function runPendingUndo(deps: EngineDeps, row: RevisionRow, prior: RevisionRow['status']): Promise<EngineOutcome> {
  const { q } = deps;
  const label = VERTICAL_LABELS[row.vertical];
  const by = row.undoneBy ?? 'someone';
  const giveBack = async (note: string): Promise<EngineOutcome> => {
    try {
      await releasePendingUndo(q, row.id, prior, withUndoFailure(row.note, note));
    } catch (e) {
      console.error(`[revisions] ${row.id}: the Undo did not happen and the message could not be put back: ${errText(e)}`);
    }
    return { ok: false, note };
  };
  try {
    const kit = kitFor(row.vertical);
    if (!kit) return await giveBack(`Revisions are not available for ${label} yet.`);
    const guard = await undoGuard(q, kit, row);
    if (!('post' in guard)) return await giveBack(guard.note);
    const out = await putBackSnapshot(q, kit, row, guard.post);
    if (!out.ok) return await giveBack(out.note);
    await markChangesUndone(q, row.id, by);
    return { ok: true, note: out.note };
  } catch (e) {
    return giveBack(`Undo stopped on an unexpected error: ${errText(e)}. The post may need a look.`);
  }
}

/**
 * A person's OK on a kit message waiting for it (`waiting_ok`): OK'd up to its estimate, queued again; the
 * worker resumes the run from where it paused.
 */
export async function okMessage(deps: EngineDeps, itemId: string, messageId: string, by: string): Promise<EngineOutcome> {
  const message = await getRequest(deps.q, messageId);
  if (!message || message.itemId !== itemId || message.kind !== 'message') return { ok: false, note: 'That revision is not on this post.' };
  if (message.status !== 'waiting_ok') return { ok: false, note: 'That revision is not waiting for an OK; nothing changed.' };
  const amount = message.estimateUsd ?? 0;
  const note = `OK'd by ${by} up to ${usd(amount)}. Carrying on…`;
  if (!(await okWaiting(deps.q, message.id, by, note))) return { ok: false, note: 'That revision is not waiting for an OK; nothing changed.' };
  return { ok: true, note };
}
