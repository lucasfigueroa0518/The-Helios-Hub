import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';
import type { EarlierMessage, ThreadTurn } from '@/lib/revisions/editor';
import type { Attachment, Gap, ReportedChange, SetAside, Snapshot } from '@/lib/revisions/kit';
import type { ErrorCategory, Interpretation, PartRef, PartState, RequestKind, RevisionRow, Vertical } from '@/lib/revisions/types';

const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const num = (v: unknown) => (v == null ? null : Number(v));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRow(r: any): RevisionRow {
  return {
    id: r.id,
    vertical: r.vertical,
    itemId: r.item_id,
    refs: r.refs ?? {},
    requestedBy: r.requested_by ?? null,
    instruction: r.instruction,
    parentId: r.parent_id ?? null,
    kind: r.kind ?? null,
    messageId: r.message_id ?? null,
    errorCategory: r.error_category ?? null,
    errorDetail: r.error_detail ?? null,
    plan: r.plan ?? null,
    status: r.status,
    question: r.question ?? null,
    interpretation: r.interpretation ?? null,
    stageTag: r.stage_tag ?? null,
    fixKind: r.fix_kind ?? null,
    part: r.part ?? null,
    capUsd: num(r.cap_usd),
    ceilingUsd: num(r.ceiling_usd),
    overrideUsd: num(r.override_usd),
    spendUsd: Number(r.spend_usd ?? 0),
    before: r.before ?? null,
    after: r.after ?? null,
    note: r.note ?? null,
    createdAt: iso(r.created_at) as string,
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
    undoneAt: iso(r.undone_at),
    undoneBy: r.undone_by ?? null,
    snapshot: r.snapshot ?? null,
    afterFiles: r.after_files ?? null,
    estimateUsd: num(r.estimate_usd),
    okUsd: num(r.ok_usd),
    okBy: r.ok_by ?? null,
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
    setAside: Array.isArray(r.set_aside) ? r.set_aside : [],
  };
}

export async function createRequest(
  q: Query,
  a: {
    vertical: Vertical;
    refs: ActionTarget;
    itemId: string;
    by: string | null;
    instruction: string;
    parentId?: string | null;
    kind?: RequestKind | null;
    /** What the person attached in the box (G1); kit messages only. */
    attachments?: readonly Attachment[];
  },
): Promise<RevisionRow> {
  const { rows } = await q(
    `INSERT INTO revisions.requests (vertical, item_id, refs, requested_by, instruction, parent_id, kind, attachments)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8::jsonb) RETURNING *`,
    [a.vertical, a.itemId, JSON.stringify(a.refs), a.by, a.instruction, a.parentId ?? null, a.kind ?? null, JSON.stringify(a.attachments ?? [])],
  );
  return toRow(rows[0]);
}

/**
 * One change the editor planned from a box message: queued `requested` with its interpretation and its
 * error labels already set, so the worker hands it straight to the engine (no second editor call).
 */
export async function createChange(
  q: Query,
  message: RevisionRow,
  c: { interpretation: Interpretation; errorCategory: ErrorCategory; errorDetail: string },
): Promise<RevisionRow> {
  const it = c.interpretation;
  const { rows } = await q(
    `INSERT INTO revisions.requests
       (vertical, item_id, refs, requested_by, instruction, kind, message_id, interpretation, part, fix_kind, stage_tag, error_category, error_detail)
     VALUES ($1, $2, $3::jsonb, $4, $5, 'change', $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12) RETURNING *`,
    [
      message.vertical,
      message.itemId,
      JSON.stringify(message.refs),
      message.requestedBy,
      it.instruction,
      message.id,
      JSON.stringify(it),
      JSON.stringify(it.part),
      it.fixKind,
      it.stageTag,
      c.errorCategory,
      c.errorDetail,
    ],
  );
  return toRow(rows[0]);
}

/** A box message the editor has split into its changes: `planned`, with the editor's raw output and a note for anything it left out. */
export async function markPlanned(q: Query, id: string, plan: unknown, note: string | null): Promise<void> {
  await q(`UPDATE revisions.requests SET status = 'planned', plan = $2::jsonb, note = $3, finished_at = now() WHERE id = $1`, [id, JSON.stringify(plan), note]);
}

/** The change rows planned from a message, oldest first. */
export async function changesOf(q: Query, messageId: string): Promise<RevisionRow[]> {
  const { rows } = await q(`SELECT * FROM revisions.requests WHERE message_id = $1 AND kind IS DISTINCT FROM 'gap' ORDER BY created_at, id`, [messageId]);
  return rows.map(toRow);
}

/**
 * Which rows a worker claims: `only` one vertical, or every vertical but the `exclude` one. Explainer
 * revisions run in helios-explainers (only: 'explainers'); the social worker claims the rest.
 */
export type ClaimFilter = { only?: Vertical; exclude?: Vertical | Vertical[] };

/** The verticals a filter leaves out, as the text[] the claim SQL compares against (null: none). */
const excludeList = (x: Vertical | Vertical[] | undefined): string[] | null => (x === undefined ? null : Array.isArray(x) ? x : [x]);

/** Oldest `requested` row (within `filter`) -> `running`, exactly once (single UPDATE, row-locked, SKIP LOCKED). */
export async function claimNextRequested(q: Query, filter: ClaimFilter = {}): Promise<RevisionRow | null> {
  const { rows } = await q(
    `UPDATE revisions.requests SET status = 'running', started_at = now()
      WHERE id = (SELECT id FROM revisions.requests WHERE status = 'requested'
                     AND ($1::text IS NULL OR vertical = $1) AND ($2::text[] IS NULL OR vertical <> ALL($2::text[]))
                   ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
        AND status = 'requested'
      RETURNING *`,
    [filter.only ?? null, excludeList(filter.exclude)],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

/**
 * The note on a row a worker's start-up found `running`: the process that ran it died (deploy, OOM,
 * systemd). It may have died after the type's guarded write but before markApplied, so the note never
 * claims the post is unchanged.
 */
export const RESTARTED_NOTE =
  'The worker restarted while this change ran, so it did not finish. Check the post: it may have been sent back to review, and in rare cases the change may already be on it.';
/** The note on a row still `running` long after any change takes (the per-tick sweep). */
export const STALE_RUNNING_NOTE = 'This change did not finish in time. Check the post: in rare cases the change may already be on it.';

/**
 * Ends rows left `running` by a process that is gone: `failed`, finished now, with a plain note. Only
 * the rows `filter` gives this worker (the same filter its claims use), and with `olderThanMs` only
 * rows started longer ago than that. Never requeues: a half-run may already have made its one guarded
 * write, so running it again could apply it twice. Returns the ended rows' ids.
 */
export async function failStaleRunning(
  q: Query,
  o: { filter?: ClaimFilter; olderThanMs?: number; note?: string } = {},
): Promise<string[]> {
  const note = o.note ?? (o.olderThanMs !== undefined ? STALE_RUNNING_NOTE : RESTARTED_NOTE);
  const { rows } = await q(
    `UPDATE revisions.requests SET status = 'failed', finished_at = now(), note = $3
      WHERE status = 'running'
        AND ($1::text IS NULL OR vertical = $1) AND ($2::text[] IS NULL OR vertical <> ALL($2::text[]))
        AND ($4::double precision IS NULL OR started_at IS NULL OR started_at < now() - make_interval(secs => $4::double precision))
      RETURNING id`,
    [o.filter?.only ?? null, excludeList(o.filter?.exclude), note, o.olderThanMs !== undefined ? o.olderThanMs / 1000 : null],
  );
  return rows.map((r) => String(r.id));
}

export async function markAsking(q: Query, id: string, question: string): Promise<void> {
  await q(`UPDATE revisions.requests SET status = 'asking', question = $2, finished_at = now() WHERE id = $1`, [id, question]);
}

export async function markRunning(q: Query, id: string, interpretation: Interpretation, capUsd: number, ceilingUsd: number): Promise<void> {
  await q(
    `UPDATE revisions.requests
        SET status = 'running', interpretation = $2::jsonb, cap_usd = $3, ceiling_usd = $4,
            part = $5::jsonb, fix_kind = $6, stage_tag = $7,
            started_at = COALESCE(started_at, now())
      WHERE id = $1`,
    [
      id,
      JSON.stringify(interpretation),
      capUsd,
      ceilingUsd,
      interpretation.part ? JSON.stringify(interpretation.part) : null,
      interpretation.fixKind ?? null,
      interpretation.stageTag ?? null,
    ],
  );
}

export async function markApplied(
  q: Query,
  id: string,
  a: { before: PartState; after: PartState; costUsd: number },
): Promise<boolean> {
  const { rows } = await q(
    `UPDATE revisions.requests
        SET status = 'applied', before = $2::jsonb, after = $3::jsonb,
            spend_usd = spend_usd + $4, finished_at = now()
      WHERE id = $1 AND status = 'running'
      RETURNING id`,
    [id, JSON.stringify(a.before), JSON.stringify(a.after), a.costUsd],
  );
  return rows.length > 0;
}

export async function markEnded(
  q: Query,
  id: string,
  status: 'blocked' | 'failed' | 'paused_at_cap' | 'paused_at_ceiling',
  note: string,
  costUsd: number,
): Promise<void> {
  await q(
    `UPDATE revisions.requests SET status = $2, note = $3, spend_usd = spend_usd + $4, finished_at = now() WHERE id = $1`,
    [id, status, note, costUsd],
  );
}

/** applied -> undone. Returns false (and changes nothing) when the row is not `applied`. */
export async function markUndone(q: Query, id: string, by: string): Promise<boolean> {
  const { rows } = await q(
    `UPDATE revisions.requests SET status = 'undone', undone_at = now(), undone_by = $2 WHERE id = $1 AND status = 'applied' RETURNING id`,
    [id, by],
  );
  return rows.length > 0;
}

/** Puts back an undo whose restore failed: undone -> applied. */
export async function unmarkUndone(q: Query, id: string): Promise<boolean> {
  const { rows } = await q(
    `UPDATE revisions.requests SET status = 'applied', undone_at = NULL, undone_by = NULL WHERE id = $1 AND status = 'undone' RETURNING id`,
    [id],
  );
  return rows.length > 0;
}

/** The item's newest rows first, at most `limit` (the post view's revision box polls this; a plain read). */
export async function recentForItem(q: Query, itemId: string, limit = 50): Promise<RevisionRow[]> {
  const { rows } = await q(`SELECT * FROM revisions.requests WHERE item_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, [itemId, limit]);
  return rows.map(toRow);
}

export async function listForItem(q: Query, itemId: string): Promise<RevisionRow[]> {
  const { rows } = await q(`SELECT * FROM revisions.requests WHERE item_id = $1 ORDER BY created_at, id`, [itemId]);
  return rows.map(toRow);
}

const partMatch = `part->>'kind' = $2 AND part->>'key' = $3`;

export async function latestApplied(q: Query, itemId: string, part: PartRef): Promise<RevisionRow | null> {
  const { rows } = await q(
    `SELECT * FROM revisions.requests WHERE item_id = $1 AND ${partMatch} AND status = 'applied'
      ORDER BY finished_at DESC, created_at DESC, id DESC LIMIT 1`,
    [itemId, part.kind, part.key],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

/**
 * The part as the pipeline made it: the `before` of the earliest row that ever applied for it.
 * Undone rows count, since undoing a revision does not change what the original was.
 */
export async function originalOf(q: Query, itemId: string, part: PartRef): Promise<PartState | null> {
  const { rows } = await q(
    `SELECT before FROM revisions.requests WHERE item_id = $1 AND ${partMatch} AND status IN ('applied', 'undone') AND before IS NOT NULL
      ORDER BY finished_at ASC, created_at ASC, id ASC LIMIT 1`,
    [itemId, part.kind, part.key],
  );
  return rows[0]?.before ?? null;
}

/**
 * A paused row (at its cap or its ceiling) goes back to `requested` with a raised override,
 * so the worker re-runs it from the start. spend_usd keeps what earlier attempts spent.
 */
export async function requeueWithOverride(q: Query, id: string, overrideUsd: number, note: string): Promise<boolean> {
  const { rows } = await q(
    `UPDATE revisions.requests
        SET status = 'requested', override_usd = $2, note = $3, finished_at = NULL
      WHERE id = $1 AND status IN ('paused_at_cap', 'paused_at_ceiling')
      RETURNING id`,
    [id, overrideUsd, note],
  );
  return rows.length > 0;
}

export async function setOverride(q: Query, id: string, overrideUsd: number): Promise<void> {
  await q(`UPDATE revisions.requests SET override_usd = $2 WHERE id = $1`, [id, overrideUsd]);
}

export async function getRequest(q: Query, id: string): Promise<RevisionRow | null> {
  const { rows } = await q(`SELECT * FROM revisions.requests WHERE id = $1`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}

/** Logs what the interpreter decided on a claimed row (the engine sets the caps when it runs). */
export async function setInterpretation(q: Query, id: string, interpretation: Interpretation): Promise<void> {
  await q(
    `UPDATE revisions.requests SET interpretation = $2::jsonb, part = $3::jsonb, fix_kind = $4, stage_tag = $5 WHERE id = $1`,
    [id, JSON.stringify(interpretation), JSON.stringify(interpretation.part), interpretation.fixKind, interpretation.stageTag],
  );
}

/** Adds a cost that was spent outside the engine's meter (the interpreter's call). */
export async function addSpend(q: Query, id: string, usd: number): Promise<void> {
  if (!(usd > 0)) return;
  await q(`UPDATE revisions.requests SET spend_usd = spend_usd + $2 WHERE id = $1`, [id, usd]);
}

// ---- Kit messages (revisions that do anything, CONTRACT §7) ----

/** The box conversation this message closes, oldest first: each earlier message and the question it got. */
export async function threadOf(q: Query, row: RevisionRow): Promise<ThreadTurn[]> {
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
  waiting_ok: 'waiting for an OK on its cost',
};

/** Earlier messages on this post, not in this conversation, so "look at my previous requests" can be read. */
export async function earlierOf(q: Query, row: RevisionRow, thread: ThreadTurn[]): Promise<EarlierMessage[]> {
  const inThread = new Set(thread.filter((t) => t.who === 'person').map((t) => t.text));
  const rows = await recentForItem(q, row.itemId, 30);
  return rows
    .filter((r) => r.id !== row.id && r.kind !== 'change' && r.kind !== 'gap' && !inThread.has(r.instruction))
    .slice(0, 6)
    .reverse()
    .map((r) => ({ text: r.instruction, outcome: OUTCOME[r.status] ?? r.status }));
}

/** Stores the snapshot taken before a message's first change (once; a resumed run keeps the first). */
export async function saveSnapshot(q: Query, id: string, snap: Snapshot): Promise<void> {
  await q(`UPDATE revisions.requests SET snapshot = COALESCE(snapshot, $2::jsonb) WHERE id = $1`, [id, JSON.stringify(snap)]);
}

/** The agent's running state (conversation and engine bookkeeping), kept so an OK can resume it. */
export async function savePlan(q: Query, id: string, plan: unknown, spendUsd: number): Promise<void> {
  await q(`UPDATE revisions.requests SET plan = $2::jsonb, spend_usd = $3 WHERE id = $1`, [id, JSON.stringify(plan), spendUsd]);
}

export type ToolCallLog = { messageId: string; seq: number; tool: string; args: unknown; ok: boolean; summary: string; spendUsd: number };

/** One tool call of an agent run (the review screen's "what it did" list). Never deleted. */
export async function logToolCall(q: Query, c: ToolCallLog): Promise<void> {
  await q(
    `INSERT INTO revisions.tool_calls (message_id, seq, tool, args, ok, summary, spend_usd)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
    [c.messageId, c.seq, c.tool, JSON.stringify(c.args ?? {}), c.ok, c.summary.slice(0, 2000), c.spendUsd],
  );
}

export type ToolCallRow = { seq: number; tool: string; args: unknown; ok: boolean; summary: string | null; spendUsd: number; createdAt: string };

/** A message's tool calls, in order. */
export async function toolCallsOf(q: Query, messageId: string): Promise<ToolCallRow[]> {
  const { rows } = await q(`SELECT * FROM revisions.tool_calls WHERE message_id = $1 ORDER BY seq`, [messageId]);
  return rows.map((r) => ({
    seq: Number(r.seq),
    tool: String(r.tool),
    args: r.args ?? {},
    ok: Boolean(r.ok),
    summary: (r.summary as string | null) ?? null,
    spendUsd: Number(r.spend_usd ?? 0),
    createdAt: iso(r.created_at) as string,
  }));
}

/** One change an agent run reported: an `applied` change row (the error trends log); before/after/part stay null. */
export async function createReportedChange(q: Query, message: RevisionRow, c: ReportedChange): Promise<RevisionRow> {
  const { rows } = await q(
    `INSERT INTO revisions.requests
       (vertical, item_id, refs, requested_by, instruction, kind, message_id, stage_tag, error_category, error_detail, status, started_at, finished_at)
     VALUES ($1, $2, $3::jsonb, $4, $5, 'change', $6, $7, $8, $9, 'applied', now(), now()) RETURNING *`,
    [message.vertical, message.itemId, JSON.stringify(message.refs), message.requestedBy, c.what, message.id, c.stageTag, c.errorCategory, c.what.slice(0, 300)],
  );
  return toRow(rows[0]);
}

/** A gap an agent run reported: an `applied` row of kind 'gap' with the details in `plan`. */
export async function createGap(q: Query, message: RevisionRow, g: Gap): Promise<RevisionRow> {
  const { rows } = await q(
    `INSERT INTO revisions.requests
       (vertical, item_id, refs, requested_by, instruction, kind, message_id, plan, status, started_at, finished_at)
     VALUES ($1, $2, $3::jsonb, $4, $5, 'gap', $6, $7::jsonb, 'applied', now(), now()) RETURNING *`,
    [message.vertical, message.itemId, JSON.stringify(message.refs), message.requestedBy, g.words, message.id, JSON.stringify(g)],
  );
  return toRow(rows[0]);
}

/** A running kit message pauses for a person's OK on `estimateUsd` (its plan is saved for the resume). */
export async function markWaitingOk(q: Query, id: string, a: { estimateUsd: number; note: string; plan: unknown; spendUsd: number }): Promise<void> {
  await q(
    `UPDATE revisions.requests SET status = 'waiting_ok', estimate_usd = $2, note = $3, plan = $4::jsonb, spend_usd = $5, finished_at = now()
      WHERE id = $1 AND status = 'running'`,
    [id, a.estimateUsd, a.note, JSON.stringify(a.plan), a.spendUsd],
  );
}

/** A person's OK: waiting_ok -> requested with ok_usd = the estimate; the worker resumes it. False when it was not waiting. */
export async function okWaiting(q: Query, id: string, by: string, note: string): Promise<boolean> {
  // Not while its Undo waits for the worker (undone_by set, undone_at not yet): the OK would resume what is being undone.
  const { rows } = await q(
    `UPDATE revisions.requests SET status = 'requested', ok_usd = estimate_usd, ok_by = $2, note = $3, finished_at = NULL
      WHERE id = $1 AND status = 'waiting_ok' AND undone_by IS NULL RETURNING id`,
    [id, by, note],
  );
  return rows.length > 0;
}

/** Ends a running kit message. `spendUsd` is the message's total (set, not added). */
export async function finishMessage(
  q: Query,
  id: string,
  a: {
    status: 'applied' | 'asking' | 'blocked' | 'failed';
    note: string;
    question?: string | null;
    plan: unknown;
    afterFiles?: string[] | null;
    setAside?: SetAside[];
    spendUsd: number;
  },
): Promise<void> {
  await q(
    `UPDATE revisions.requests
        SET status = $2, note = $3, question = COALESCE($4, question), plan = $5::jsonb,
            after_files = COALESCE($6::jsonb, after_files), set_aside = $7::jsonb, spend_usd = $8, finished_at = now()
      WHERE id = $1 AND status = 'running'`,
    [id, a.status, a.note, a.question ?? null, JSON.stringify(a.plan), a.afterFiles ? JSON.stringify(a.afterFiles) : null, JSON.stringify(a.setAside ?? []), a.spendUsd],
  );
}

/** Statuses a kit message can be undone from (it made changes or may have). */
const MESSAGE_UNDOABLE = ['applied', 'asking', 'failed', 'blocked', 'waiting_ok'];

/** Claims a kit message's Undo: -> undone. Returns the status it had (to release on failure), or null when it can't be undone. */
export async function markMessageUndone(q: Query, id: string, by: string): Promise<RevisionRow['status'] | null> {
  const { rows } = await q(
    `UPDATE revisions.requests r SET status = 'undone', undone_at = now(), undone_by = $2
       FROM (SELECT id, status FROM revisions.requests WHERE id = $1 FOR UPDATE) old
      WHERE r.id = old.id AND old.status = ANY($3::text[]) AND r.snapshot IS NOT NULL AND r.undone_by IS NULL
      RETURNING old.status AS prior`,
    [id, by, MESSAGE_UNDOABLE],
  );
  return rows[0] ? (rows[0].prior as RevisionRow['status']) : null;
}

/** Puts back a message Undo whose restore failed. */
export async function unmarkMessageUndone(q: Query, id: string, prior: RevisionRow['status']): Promise<void> {
  await q(`UPDATE revisions.requests SET status = $2, undone_at = NULL, undone_by = NULL WHERE id = $1 AND status = 'undone'`, [id, prior]);
}

/** A message Undo also takes back its change rows (the trends log counts them as undone). */
export async function markChangesUndone(q: Query, messageId: string, by: string): Promise<void> {
  await q(
    `UPDATE revisions.requests SET status = 'undone', undone_at = now(), undone_by = $2 WHERE message_id = $1 AND kind = 'change' AND status = 'applied'`,
    [messageId, by],
  );
}

/**
 * A later kit message on the same post that changed it and is not undone (restoring under it would drop its changes).
 * A blocked message changed nothing and a failed one put the post back, so neither holds an earlier Undo
 * (audit 2026-12-13 A7: a refused second try blocked Undo of a real first change).
 */
export async function laterChangedMessage(q: Query, message: RevisionRow): Promise<RevisionRow | null> {
  const { rows } = await q(
    `SELECT * FROM revisions.requests
      WHERE item_id = $1 AND kind = 'message' AND id <> $2 AND snapshot IS NOT NULL AND status NOT IN ('undone', 'blocked', 'failed')
        AND (created_at, id) > ($3::timestamptz, $2::uuid)
      ORDER BY created_at, id LIMIT 1`,
    [message.itemId, message.id, message.createdAt],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

// ---- Undo on the worker (explainers, AI Drama: the restore needs the worker's disk) ----
// No new status: a requested Undo is `undone_by` set while `undone_at` is still null and the status is
// what it was. The worker that claims the type sets undone_at (status `undone`) when it starts the restore,
// and on failure puts the status back, clears both and adds why to the note.

/** Asks the type's worker to Undo a kit message. False when it can't be undone now (or an Undo is already asked). */
export async function requestMessageUndo(q: Query, id: string, by: string): Promise<boolean> {
  const { rows } = await q(
    `UPDATE revisions.requests SET undone_by = $2
      WHERE id = $1 AND kind = 'message' AND status = ANY($3::text[]) AND snapshot IS NOT NULL AND undone_by IS NULL AND undone_at IS NULL
      RETURNING id`,
    [id, by, MESSAGE_UNDOABLE],
  );
  return rows.length > 0;
}

/** The oldest asked-for Undo (within `filter`) -> `undone`, exactly once. Returns the row and the status it had. */
export async function claimPendingUndo(q: Query, filter: ClaimFilter = {}): Promise<{ row: RevisionRow; prior: RevisionRow['status'] } | null> {
  const { rows } = await q(
    `UPDATE revisions.requests r SET status = 'undone', undone_at = now()
       FROM (SELECT id, status FROM revisions.requests
              WHERE kind = 'message' AND undone_by IS NOT NULL AND undone_at IS NULL AND snapshot IS NOT NULL
                AND status = ANY($3::text[])
                AND ($1::text IS NULL OR vertical = $1) AND ($2::text[] IS NULL OR vertical <> ALL($2::text[]))
              ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED) old
      WHERE r.id = old.id
      RETURNING r.*, old.status AS prior`,
    [filter.only ?? null, excludeList(filter.exclude), MESSAGE_UNDOABLE],
  );
  return rows[0] ? { row: toRow(rows[0]), prior: rows[0].prior as RevisionRow['status'] } : null;
}

/** A worker Undo that did not happen: the message is put back as it was, with `note` (it says why). */
export async function releasePendingUndo(q: Query, id: string, prior: RevisionRow['status'], note: string): Promise<void> {
  await q(
    `UPDATE revisions.requests SET status = $2, undone_at = NULL, undone_by = NULL, note = $3 WHERE id = $1 AND status = 'undone'`,
    [id, prior, note],
  );
}
