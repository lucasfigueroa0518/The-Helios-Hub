/**
 * The social worker's revisions step (scripts/social_worker.ts, each tick):
 * claim the oldest `requested` rows one at a time. A box message is read by the editor
 * (lib/revisions/editor.ts, one Sonnet call): it either asks one question back (`asking`) or
 * queues one change row per change asked for and ends `planned`. A change row, and a row
 * continued past its cap or ceiling, carries its interpretation and goes straight to the
 * engine (lib/revisions/engine.ts runRevision).
 *
 * Only rows a person queued from the hub are ever touched (CLAUDE.md Rule 2:
 * no sweeps). A claimed row never stays `running`: every failure before the
 * engine ends it `failed` with a plain note, and the engine owns it after.
 * `complete` is injected; tests stub it, only the worker script wires the live call.
 */
import type { Query } from '@/lib/social/store/pg';

import { hasAnyCap, noCapNote } from './caps';
import { runRevision } from './engine';
import { planEdits, type Complete, type EarlierMessage, type Skipped, type ThreadTurn } from './editor';
import { VERTICAL_LABELS, descriptionFor } from './registry';
import { addSpend, claimNextRequested, createChange, failStaleRunning, getRequest, markAsking, markEnded, markPlanned, recentForItem, type ClaimFilter } from './store';
import type { RevisionRow } from './types';

export type RevisionWorkerDeps = {
  q: Query;
  complete: Complete;
  notify: (msg: string) => Promise<void>;
  now: () => Date;
  /** Rows handled per tick (default 3), so revisions never starve the rest of the loop. */
  max?: number;
  log?: Log;
  /** Which verticals this worker claims (default: all). The social worker excludes explainers; helios-explainers takes only them. */
  filter?: ClaimFilter;
};

const LOCKED = new Set(['published', 'rejected']);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A change runs for minutes; a row of this worker's still `running` after this long has no live process behind it. */
export const STALE_RUNNING_MS = 2 * 60 * 60 * 1000;

type Log = (message: string, fields?: Record<string, unknown>) => void;

/**
 * A worker's start-up, before its loop: `recover` (the explainers worker's job-folder repair,
 * recoverSceneRedos) first, so the workspace is put back before any row is ended; then every row
 * this worker owns (`filter`) that is still `running` is ended `failed` with a plain note: the
 * process that ran it is gone. Rows are never requeued (a half-run may already have made its one
 * guarded write). `query` null: no sweep (e.g. the revisions log is not reachable from this worker).
 * The sweep never throws (a failure is logged and start-up goes on); `recover` keeps its own behaviour.
 */
export async function startUpRevisions(o: {
  recover?: () => Promise<unknown>;
  query: (() => Promise<Query>) | null;
  filter: ClaimFilter;
  log: Log;
}): Promise<string[]> {
  if (o.recover) await o.recover();
  if (!o.query) return [];
  try {
    const ids = await failStaleRunning(await o.query(), { filter: o.filter });
    if (ids.length) o.log('revisions_restart_swept', { ids });
    return ids;
  } catch (e) {
    o.log('revisions_restart_sweep_failed', { error: errText(e) });
    return [];
  }
}

/** Claims and handles up to `max` requested rows. Returns how many it claimed. */
export async function claimAndRunRevisions(deps: RevisionWorkerDeps): Promise<number> {
  const max = deps.max ?? 3;
  let n = 0;
  // Belt and braces beside the start-up sweep: this worker's rows stuck `running` for hours.
  const stale = await failStaleRunning(deps.q, { filter: deps.filter, olderThanMs: STALE_RUNNING_MS });
  if (stale.length) deps.log?.('revisions_stale_swept', { ids: stale });
  while (n < max) {
    const row = await claimNextRequested(deps.q, deps.filter);
    if (!row) break;
    n += 1;
    await handle(deps, row);
  }
  return n;
}

/** The box conversation this message closes, oldest first: each earlier message and the question it got. */
async function threadOf(q: Query, row: RevisionRow): Promise<ThreadTurn[]> {
  const chain: RevisionRow[] = [];
  let parentId = row.parentId;
  // A reply chain is short; the bound only guards a malformed loop.
  for (let i = 0; parentId && i < 20; i += 1) {
    const parent = await getRequest(q, parentId);
    if (!parent) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  const turns: ThreadTurn[] = [];
  for (const r of chain) {
    turns.push({ who: 'person', text: r.instruction });
    if (r.question) turns.push({ who: 'editor', text: r.question });
  }
  turns.push({ who: 'person', text: row.instruction });
  return turns;
}

const OUTCOME: Partial<Record<RevisionRow['status'], string>> = {
  asking: 'asked a question',
  planned: 'changes made',
  applied: 'changed',
  undone: 'changed, then undone',
  failed: 'not made',
  blocked: 'not made',
};

/** Earlier messages on this post, not in this conversation, so "look at my previous requests" can be read. */
async function earlierOf(q: Query, row: RevisionRow, thread: ThreadTurn[]): Promise<EarlierMessage[]> {
  const inThread = new Set(thread.filter((t) => t.who === 'person').map((t) => t.text));
  const rows = await recentForItem(q, row.itemId, 30);
  return rows
    .filter((r) => r.id !== row.id && r.kind !== 'change' && !inThread.has(r.instruction))
    .slice(0, 6)
    .reverse()
    .map((r) => ({ text: r.instruction, outcome: OUTCOME[r.status] ?? r.status }));
}

/** The note on a message whose editor left things out: what, and why, in the person's words. */
function skippedNote(skipped: Skipped[]): string | null {
  if (!skipped.length) return null;
  return `Not changed: ${skipped.map((s) => `${s.what} (${s.why.replace(/\.+$/, '')})`).join('; ')}.`;
}

async function handle(deps: RevisionWorkerDeps, row: RevisionRow): Promise<void> {
  const { q } = deps;
  const label = VERTICAL_LABELS[row.vertical];
  let spent = 0;
  const fail = (note: string) => markEnded(q, row.id, 'failed', note, 0);
  try {
    // A change row (planned from a message) or a row continued past its cap or ceiling already carries
    // its interpretation: run it as planned, without paying the editor again.
    if (row.interpretation) {
      await runRevision({ q, notify: deps.notify, now: deps.now }, row);
      deps.log?.(row.kind === 'change' ? 'revision_change_ran' : 'revision_continued', { id: row.id, vertical: row.vertical });
      return;
    }
    const desc = descriptionFor(row.vertical);
    if (!desc) return await fail(`Revisions are not available for ${label} yet.`);
    // No approved cap: nothing could run, so never pay the editor to find that out.
    if (!hasAnyCap(row.vertical)) return await fail(noCapNote(row.vertical));
    const snapshot = await desc.load(q, row.refs);
    if (!snapshot) return await fail(`This ${label} post could not be found, so nothing was changed.`);
    if (LOCKED.has(snapshot.status)) return await fail(`This ${label} post is ${snapshot.status} and can no longer be revised.`);

    const thread = await threadOf(q, row);
    const earlier = await earlierOf(q, row, thread);
    const out = await planEdits({ complete: deps.complete }, { snapshot, thread, earlier });
    spent = out.costUsd;
    await addSpend(q, row.id, out.costUsd);
    if (out.status === 'ask') {
      await markAsking(q, row.id, out.question);
      deps.log?.('revision_asking', { id: row.id, vertical: row.vertical });
      return;
    }
    // Every change is queued (and logged with its error labels) before the message is marked planned;
    // this worker and its next ticks claim them in order and run each through the engine.
    for (const c of out.changes) await createChange(q, row, c);
    await markPlanned(q, row.id, out.raw, skippedNote(out.skipped));
    deps.log?.('revision_planned', { id: row.id, vertical: row.vertical, changes: out.changes.length, skipped: out.skipped.length });
  } catch (e) {
    const why = errText(e);
    deps.log?.('revision_failed', { id: row.id, error: why, spentUsd: spent });
    try {
      // Only a row still `running` is ours to end; one the engine already ended keeps its outcome.
      if ((await getRequest(q, row.id))?.status === 'running') {
        await markEnded(q, row.id, 'failed', `The revision could not start: ${why}. Nothing was changed.`, 0);
      }
    } catch (err) {
      deps.log?.('revision_fail_failed', { id: row.id, error: errText(err) });
    }
  }
}
