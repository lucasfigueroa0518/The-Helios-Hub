/**
 * Targeted Revisions: what the post view's revision box shows, from the item's revision rows.
 * Pure (no IO, type-only imports), so the browser component stays thin and every state is tested
 * (tests/revisions-box.test.ts). The read route sends `BoxRow`s (toBoxRow), newest first.
 */
import type { Vertical } from '@/lib/social-hub/types';

import { BOX_HINTS, canChangeText } from './box-hints';
import type { Attachment, SetAside, Snapshot } from './kit';
import { VERTICAL_LABELS } from './labels';
import type { FixKind, PartRef, RevisionRow, RevisionStatus } from './types';

/** A kit-path message can also wait for the person's OK on its cost estimate (CONTRACT §7). */
export type BoxStatus = RevisionStatus | 'waiting_ok';

/**
 * The columns Core adds to RevisionRow (CONTRACT §7). Declared here as optional so the box compiles
 * before and after Core's types land; once RevisionRow has them the intersection is a no-op.
 */
export type KitRowFields = {
  snapshot: Snapshot | null;
  afterFiles: string[] | null;
  estimateUsd: number | null;
  okUsd: number | null;
  okBy: string | null;
  attachments: Attachment[];
  setAside: SetAside[];
};

/** The fields of a revision row the box needs; never the refs, who asked, before/after or the model's reading. */
export type BoxRow = {
  id: string;
  status: BoxStatus;
  instruction: string;
  question: string | null;
  note: string | null;
  part: PartRef | null;
  fixKind: FixKind | null;
  stageTag: string | null;
  spendUsd: number;
  capUsd: number | null;
  ceilingUsd: number | null;
  overrideUsd: number | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  parentId: string | null;
  undoneAt: string | null;
  /** 'message': what a person typed; 'change': one change planned from it (messageId); null: a request from before one-box revisions. */
  kind: 'message' | 'change' | 'gap' | null;
  messageId: string | null;
  // ---- Revisions that do anything (kit path). Absent on rows from the old path. ----
  /** The files before the message's first change (`snapshot.files`); non-null marks a kit-path message. */
  beforeFiles?: string[] | null;
  /** The files after the final render. */
  afterFiles?: string[] | null;
  estimateUsd?: number | null;
  attachments?: Attachment[];
  setAside?: SetAside[];
  /** The two answers the agent offered with its one question. */
  choices?: [string, string] | null;
  /** An Undo was asked for and the type's worker has not run it yet (explainers, AI Drama). */
  undoPending?: boolean;
  /** Why the worker's Undo of this message did not happen (kept apart from `note`). */
  undoFailed?: string | null;
  /** What an estimate waiting for an OK pays for (the agent's plan `okLines`). */
  okLines?: OkLine[];
};

/** One paid step of an estimate waiting for an OK: what it does, about what it costs. */
export type OkLine = { what: string; usd: number };

/** The paid steps of the estimate a message waits on, wherever the agent stored them (`plan.okLines`). */
export function okLinesOf(plan: unknown): OkLine[] {
  const raw = (plan as { okLines?: unknown } | null)?.okLines;
  if (!Array.isArray(raw)) return [];
  return raw.filter((l): l is OkLine => !!l && typeof (l as OkLine).what === 'string' && typeof (l as OkLine).usd === 'number' && (l as OkLine).usd > 0);
}

/** How a worker Undo that did not happen is added to the message's note; the box shows it on its own line. */
export const UNDO_FAILED_MARK = 'Undo did not happen: ';
const UNDO_FAILED_SEP = `\n\n${UNDO_FAILED_MARK}`;

/** The note with why the worker's Undo did not happen (an earlier such reason is replaced). */
export function withUndoFailure(note: string | null, why: string): string {
  const own = splitUndoFailure(note).note;
  return `${own ?? ''}${UNDO_FAILED_SEP}${why}`;
}

/** A note split into the message's own note and why its worker Undo did not happen. */
export function splitUndoFailure(note: string | null): { note: string | null; undoFailed: string | null } {
  if (!note) return { note, undoFailed: null };
  const i = note.lastIndexOf(UNDO_FAILED_SEP);
  if (i < 0) return { note, undoFailed: null };
  return { note: note.slice(0, i) || null, undoFailed: note.slice(i + UNDO_FAILED_SEP.length).trim() || null };
}

/** The two choices of an `ask`, wherever Core stored them (`plan.choices`), or null. */
export function choicesOf(plan: unknown): [string, string] | null {
  const c = (plan as { choices?: unknown } | null)?.choices;
  if (!Array.isArray(c) || c.length !== 2) return null;
  const [a, b] = c;
  return typeof a === 'string' && typeof b === 'string' && a.trim() && b.trim() ? [a.trim(), b.trim()] : null;
}

export function toBoxRow(r: RevisionRow & Partial<KitRowFields>): BoxRow {
  const split = splitUndoFailure(r.note);
  return {
    undoPending: r.kind === 'message' && Boolean(r.undoneBy) && !r.undoneAt && r.status !== 'undone',
    undoFailed: split.undoFailed,
    beforeFiles: r.snapshot ? r.snapshot.files : null,
    afterFiles: r.afterFiles ?? null,
    estimateUsd: r.estimateUsd ?? null,
    attachments: r.attachments ?? [],
    setAside: r.setAside ?? [],
    choices: choicesOf(r.plan),
    okLines: okLinesOf(r.plan),
    id: r.id,
    status: r.status,
    instruction: r.instruction,
    question: r.question,
    note: split.note,
    part: r.part,
    fixKind: r.fixKind,
    stageTag: r.stageTag,
    spendUsd: r.spendUsd,
    capUsd: r.capUsd,
    ceilingUsd: r.ceilingUsd,
    overrideUsd: r.overrideUsd,
    createdAt: r.createdAt,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    parentId: r.parentId,
    undoneAt: r.undoneAt,
    kind: r.kind,
    messageId: r.messageId,
  };
}

/** Newest first: created time, then id (two rows in one millisecond keep a stable order). */
export function newestFirst<T extends { createdAt: string; id: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * The one ref each type's revision verbs read (`need(t, key)` in lib/publishing/actions/<type>.ts; a
 * test pins the two together). The box sends only this ref, so the log keeps the content's id, not
 * a slot's or an attempt's.
 */
export const REVISION_REF_KEY: Record<Vertical, string> = {
  carousels: 'postId',
  reels: 'videoJobId',
  explainers: 'jobId',
  stories: 'setId',
  last_few_days: 'lfdPostId',
  ai_events: 'aiEventsPostId',
  field_notes: 'fieldNotesPostId',
  reel_ai_drama: 'jobId',
  // SS-1: every Stories-format type revises a set (lib/publishing/actions/stories.ts).
  ai_trivia: 'setId',
  real_or_ai: 'setId',
  // Wild Card revises one wild_card.posts row (lib/publishing/actions/wild-card.ts reads the same key).
  wild_card: 'wildCardPostId',
};

/** The refs a post's revision box sends, or null when the post has no such ref (the box is not shown). */
export function revisionRefs(vertical: Vertical, refs: Readonly<Record<string, string>>): Record<string, string> | null {
  const key = REVISION_REF_KEY[vertical];
  const value = refs[key];
  return value ? { [key]: value } : null;
}

/** Why the box is disabled for this post, or null. Published (or posting) and rejected posts can't be revised. */
export function lockReason(post: { status: string; stateId?: string | null }): string | null {
  if (post.status === 'published' || post.status === 'publishing' || post.stateId === 'published') return 'Published posts can’t be revised.';
  if (post.stateId === 'rejected') return 'Rejected posts can’t be revised.';
  return null;
}

const STAGE_NAMES: Record<string, string> = { copy: 'the words', frame: 'the picture', video: 'the video', caption: 'the caption' };

/** A part in plain words: "slide 3", "frame 2", "the words". */
export function partLabel(part: PartRef): string {
  const kind = part.kind.replace(/_/g, ' ').trim();
  const key = part.key.replace(/_/g, ' ').trim();
  if (part.kind === 'stage') return STAGE_NAMES[part.key] ?? `the ${key}`;
  if (!key) return kind || 'this part';
  if (!kind) return key;
  return `${kind} ${key}`;
}

/** Signs of a raw error (an exception name, a code, a stack line, a JSON blob) a person must not be shown. */
const TECHNICAL = /\b(?:\w*Error|exception|ECONN\w*|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|undefined|null|NaN|stack|fetch failed|status code|errno|syscall)\b|[{}[\]<>`]|\bat \S+ \(|\bengine\b/i;

const FALLBACK: Partial<Record<RevisionStatus, string>> = {
  failed: 'The change couldn’t be made, so the original was kept. Try again, or say it a different way.',
  blocked: 'That change couldn’t pass the post’s checks, so nothing was changed. Try saying it a different way.',
  paused_at_cap: 'This change would cost more than its usual limit. Allow a higher amount to run it.',
  paused_at_ceiling: 'This change reached its spending limit and paused. Nothing was changed; you can keep going.',
};

/** The row's note as a person should read it: the engine's plain note, or a plain stand-in when it carries a raw error. */
export function plainNote(status: RevisionStatus, note: string | null): string {
  const text = note?.trim() ?? '';
  const sentBack = /The post was sent back to review and stays there\./.test(text) ? ' The post was sent back to review.' : '';
  if (text && /could not roll back|could not be logged or rolled back/i.test(text)) {
    return `The change failed and could not be fully undone, so the post may still show the revised version. Someone has been notified.${sentBack}`;
  }
  if (!text) return FALLBACK[status] ?? 'Something went wrong. Try again in a moment.';
  if (!TECHNICAL.test(text)) return text;
  return `${FALLBACK[status] ?? 'Something went wrong. Try again in a moment.'}${sentBack}`;
}

/** The dollar amounts in a note, in order ("$0.80" → 0.8). */
function amounts(note: string | null): number[] {
  return [...(note ?? '').matchAll(/\$\s?(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n > 0);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The amount the "Allow up to" control starts at. At the cap: the estimate the note names (its first
 * amount), else the cap. At the ceiling: twice the ceiling (a continued revision re-runs from the
 * start, so it needs room above the ceiling it hit). Null when nothing is known.
 */
export function suggestOverrideUsd(r: Pick<BoxRow, 'status' | 'note' | 'capUsd'> & Partial<Pick<BoxRow, 'ceilingUsd' | 'overrideUsd'>>): number | null {
  const limit = limitHit(r);
  if (r.status === 'paused_at_ceiling') return limit ? round2(limit * 2) : null;
  if (r.status !== 'paused_at_cap') return null;
  const estimate = /estimated at/i.test(r.note ?? '') ? amounts(r.note)[0] : undefined;
  if (estimate) return estimate;
  // After an earlier allowance the base cap would only pause again: suggest past what was allowed.
  if (r.overrideUsd && r.overrideUsd > 0) return limit ? round2(limit * 2) : null;
  return r.capUsd && r.capUsd > 0 ? r.capUsd : null;
}

/**
 * The limit the run actually hit. The engine logs the BASE cap and ceiling (markRunning) but runs with
 * max(base, override) (engine.ts), so a row continued once carries its allowance in `overrideUsd`.
 */
function limitHit(r: Partial<Pick<BoxRow, 'status' | 'capUsd' | 'ceilingUsd' | 'overrideUsd'>>): number | null {
  const base = r.status === 'paused_at_ceiling' ? r.ceilingUsd : r.status === 'paused_at_cap' ? r.capUsd : null;
  const limit = Math.max(base ?? 0, r.overrideUsd ?? 0);
  return limit > 0 ? limit : null;
}

function minutesAgo(since: string | null, now: Date): string {
  const t = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(t)) return '';
  const mins = Math.floor((now.getTime() - t) / 60_000);
  if (mins < 1) return 'less than a minute ago';
  if (mins === 1) return '1 minute ago';
  if (mins < 90) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  return `${hours} hour${hours === 1 ? '' : 's'} ago`;
}

export type Current =
  | { kind: 'revising'; id: string; instruction: string; queued: boolean; hint: string }
  /** An Undo the type's worker will run (explainers, AI Drama put the post back from the worker's disk). */
  | { kind: 'undoing'; id: string; instruction: string; hint: string }
  | {
      kind: 'asking';
      id: string;
      instruction: string;
      question: string;
      replyTo: string;
      /** The two answers offered as buttons; null: a free-text reply only. */
      choices: [string, string] | null;
      /** The clear changes already made before the question (audit 2026-12-13 A7: they had no Undo). */
      changes?: KitChange[];
      /** The message whose changes Undo takes back; null when nothing is in place. */
      undoMessageId?: string | null;
    }
  | {
      /** The estimate is over $2: the changes already made stay; the person's OK resumes the rest. */
      kind: 'waiting_ok';
      id: string;
      messageId: string;
      instruction: string;
      estimateUsd: number | null;
      /** What the estimate pays for, one line per paid step (empty for a message from before they were kept). */
      lines: OkLine[];
      /** Already spent on this message; the estimate includes it. */
      spentUsd: number;
      /** What was already changed while waiting (clear, free changes). */
      changes: KitChange[];
      /** Why the last "Don't, and undo" did not happen (a worker Undo), in plain words (audit 2026-12-13 A7). */
      undoFailed?: string | null;
    }
  | {
      kind: 'applied';
      id: string;
      summary: string;
      /** A box message's changes, one line each (absent for a request from before one-box revisions). */
      changes?: ChangeLine[];
      /** What the editor left out and why, in plain words. */
      skipped?: string | null;
      /** The message whose changes "Undo all" takes back; null when fewer than two are still in place. */
      undoMessageId?: string | null;
      /** Present on a message made by a kit: Before | After, the changes in words, set-aside rules, cost, one Undo. */
      kit?: KitReview;
      /** Why the last Undo of this message did not happen (a worker Undo), in plain words. */
      undoFailed?: string | null;
    }
  | {
      kind: 'blocked' | 'failed';
      id: string;
      note: string;
      /** A kit message that failed part-way can still be undone as a whole. */
      undoMessageId?: string | null;
      /** Why the last Undo of this message did not happen (a worker Undo), in plain words. */
      undoFailed?: string | null;
    }
  | {
      kind: 'paused';
      id: string;
      revisionId: string;
      at: 'cap' | 'ceiling';
      note: string;
      suggestUsd: number | null;
      /** The allowed amount must be MORE than this (the ceiling it paused at); null: anything above $0. */
      minUsd: number | null;
      needsAmount: boolean;
      notified: boolean;
    };

/** One change a kit message reported, in plain words (the change row's `instruction`). */
export type KitChange = { id: string; what: string; undone: boolean };

/** What the review screen shows under a finished kit message. */
export type KitReview = {
  messageId: string;
  before: string[];
  after: string[];
  changes: KitChange[];
  /** "House rule set aside: …" lines. */
  setAside: string[];
  /** What the final check says still isn't as asked, one plain line each (empty when it all matched). */
  misses: string[];
  costUsd: number;
  cost: string;
  /** Undo restores the whole message; offered while it is in place. */
  canUndo: boolean;
};

/** One change a box message made, as the box lists it. */
export type ChangeLine = { id: string; label: string; instruction: string; state: 'done' | 'undone' | 'not_made'; note: string | null };

export type PartControl = {
  part: PartRef;
  label: string;
  /** Revisions of this part that are in place now. */
  applied: number;
  latest: { id: string; instruction: string };
  canUndo: boolean;
  /** More than one revision is in place: "Restore original" goes back past all of them at once. */
  canRestore: boolean;
};

export type BoxState = {
  /** Why the box is disabled (published, rejected), or null. */
  lock: string | null;
  /** The newest request, as the box shows it; null when there is none (or it was undone). */
  current: Current | null;
  /** Parts with revisions in place, newest change first: their Undo / Restore original. */
  parts: PartControl[];
  /** Ask the server again shortly: a request is queued or running. */
  polling: boolean;
  /** The main text area takes a new request. */
  canSubmit: boolean;
  /** The text area's prompt, with the type's own name. */
  prompt: string;
  /** A sample sentence for this type (the placeholder), and what can be changed, in the type's words. */
  example: string;
  canChange: string;
  /** One line for screen readers when the state changes. */
  announce: string;
};

const partKey = (p: PartRef) => `${p.kind}\u0000${p.key}`;

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * Why the typed amount can't be allowed, or null when it can. '' (empty, nothing to say yet) still
 * blocks the button. At the ceiling the amount must be above it: re-running up to the same ceiling
 * would only pause again after spending the same again.
 */
export function overrideProblem(cur: Pick<Extract<Current, { kind: 'paused' }>, 'minUsd'>, raw: string): string | null {
  const text = raw.replace(/^\s*\$/, '').trim();
  if (!text) return '';
  const n = Number(text);
  if (!Number.isFinite(n)) return 'Enter an amount in dollars, like 2.50.';
  if (cur.minUsd != null && round2(n) <= cur.minUsd) return `Allow more than ${money(cur.minUsd)}, the limit it already reached.`;
  if (round2(n) <= 0) return 'Enter an amount above $0.';
  return null;
}

/** The typed amount in dollars (rounded to cents) when it can be allowed, else null. */
export function allowedAmount(cur: Pick<Extract<Current, { kind: 'paused' }>, 'minUsd'>, raw: string): number | null {
  return overrideProblem(cur, raw) === null ? round2(Number(raw.replace(/^\s*\$/, '').trim())) : null;
}

/** A note an action route answered with, made safe to show (same rules as a row's note). */
export function plainPostNote(ok: boolean, note: string | null | undefined): string {
  const text = note?.trim() ?? '';
  if (!text) return ok ? 'Done.' : 'That didn’t work. Try again in a moment.';
  if (!TECHNICAL.test(text)) return text;
  return ok ? 'Done.' : 'That didn’t work, and nothing was changed. Try again in a moment.';
}

/** Restore original drops every revision of a part at once: the first click arms it, a second click on the same part runs it. */
export function restoreClick(armed: string | null, key: string): 'arm' | 'run' {
  return armed === key ? 'run' : 'arm';
}

/** The words a request stands for: after an ask-back, the original request (the reply only clarified it). */
function askedFor(r: BoxRow, byId: ReadonlyMap<string, BoxRow>): string {
  const parent = r.parentId ? byId.get(r.parentId) : undefined;
  return parent?.instruction ?? r.instruction;
}

/** A message made by a kit has a snapshot (CONTRACT §7); old-path rows never do. */
export const isKitMessage = (r: BoxRow): boolean => r.kind === 'message' && r.beforeFiles != null;

/** A dollar amount in plain words: "free", "under $0.01", "$0.12". */
export function costText(n: number): string {
  if (!(n > 0)) return 'Free';
  return n < 0.01 ? 'Under $0.01' : money(n);
}

export function setAsideLine(s: SetAside): string {
  const rule = s.rule.trim().replace(/[.\s]+$/, '');
  const where = s.where.trim();
  return `House rule set aside: ${rule}${where ? ` (${where})` : ''}.`;
}

function kitChangesOf(changes: readonly BoxRow[]): KitChange[] {
  return [...changes].reverse().map((c) => ({ id: c.id, what: c.instruction, undone: c.status === 'undone' || c.undoneAt != null }));
}

/** Why a worker Undo did not happen, safe to show (raw errors get a plain stand-in). */
function undoFailedText(m: BoxRow): string | null {
  const t = m.undoFailed?.trim();
  if (!t) return null;
  return TECHNICAL.test(t) ? 'Undo didn’t happen, and the post was not changed. Try again in a moment.' : `Undo didn’t happen: ${t}`;
}

/** A finished kit message: its changes, what was set aside, the real cost, one Undo. */
function kitReviewOf(m: BoxRow, changes: readonly BoxRow[]): KitReview {
  const lines = kitChangesOf(changes);
  return {
    messageId: m.id,
    before: m.beforeFiles ?? [],
    after: m.afterFiles ?? [],
    changes: lines,
    setAside: (m.setAside ?? []).map(setAsideLine),
    misses: missesOf(m.note),
    costUsd: m.spendUsd,
    cost: costText(m.spendUsd),
    canUndo: m.status === 'applied' && !m.undoneAt && !m.undoPending,
  };
}

/**
 * What the agent's finish note says still misses (agent.ts finishNote: "Still not as asked: a; b."), one line each.
 * The note's other parts each start with a fixed phrase, so the list ends where the next one starts.
 */
export function missesOf(note: string | null | undefined): string[] {
  const m = /Still not as asked: ([\s\S]*?)\.(?= House rules set aside:| The post was sent back| Cost \$|$)/.exec(note ?? '');
  if (!m) return [];
  return m[1]!.split('; ').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/^not done: /, 'Not checked: '));
}

function kitMessageOf(m: BoxRow, changes: readonly BoxRow[], byId: ReadonlyMap<string, BoxRow>): Current | null {
  if (m.status === 'applied') {
    const kit = kitReviewOf(m, changes);
    const n = kit.changes.length;
    const made = n === 1 ? '1 change' : `${n} changes`;
    return {
      kind: 'applied',
      id: m.id,
      summary: !n
        ? `Nothing needed changing for “${askedFor(m, byId)}”.`
        : kit.misses.length
          ? `Partly done: ${made} for “${askedFor(m, byId)}”, but some of it isn’t as you asked yet.`
          : `Done: ${made} for “${askedFor(m, byId)}”.`,
      kit,
      undoMessageId: n ? m.id : null,
      undoFailed: undoFailedText(m),
    };
  }
  if (m.status === 'failed' || m.status === 'blocked') {
    // Agent runs log their change rows only when they finish, so a run that failed part-way has none: the snapshot is what says it may have changed the post.
    return { kind: m.status, id: m.id, note: plainNote(m.status, m.note), undoMessageId: m.id, undoFailed: undoFailedText(m) };
  }
  return null;
}

/** A planned box message, from its change rows: still running, paused on one, or how it ended. */
function messageOf(m: BoxRow, changes: readonly BoxRow[], now: Date, byId: ReadonlyMap<string, BoxRow>): Current | null {
  const oldestFirst = [...changes].reverse();
  const total = oldestFirst.length;
  if (!total) {
    return m.note ? { kind: 'failed', id: m.id, note: plainNote('failed', m.note) } : { kind: 'applied', id: m.id, summary: `Nothing needed changing for “${m.instruction}”.` };
  }
  const waiting = oldestFirst.filter((c) => c.status === 'requested' || c.status === 'running');
  if (waiting.length) {
    const ago = minutesAgo(m.createdAt, now);
    const done = total - waiting.length;
    const hint = `${total === 1 ? 'Making 1 change' : `Making ${total} changes, ${done} done so far`}${ago ? `, asked ${ago}` : ''}. You can close this and come back.`;
    return { kind: 'revising', id: m.id, instruction: m.instruction, queued: false, hint };
  }
  const paused = oldestFirst.find((c) => c.status === 'paused_at_cap' || c.status === 'paused_at_ceiling');
  if (paused) return currentOf(paused, now, byId);

  const lines: ChangeLine[] = oldestFirst.map((c) => ({
    id: c.id,
    label: c.part ? partLabel(c.part) : 'this post',
    instruction: c.instruction,
    state: c.status === 'applied' ? 'done' : c.status === 'undone' ? 'undone' : 'not_made',
    note: c.status === 'failed' || c.status === 'blocked' ? plainNote(c.status, c.note) : null,
  }));
  const made = lines.filter((l) => l.state !== 'not_made').length;
  if (!made) {
    const why = lines.map((l) => `${l.label}: ${l.note ?? 'not made'}`).join(' ');
    return { kind: 'failed', id: m.id, note: why };
  }
  const inPlace = lines.filter((l) => l.state === 'done').length;
  const summary = made === total
    ? `Done: ${total === 1 ? '1 change' : `${total} changes`} for “${m.instruction}”.`
    : `Made ${made} of ${total} changes for “${m.instruction}”.`;
  return {
    kind: 'applied',
    id: m.id,
    summary,
    changes: lines,
    skipped: m.note ? plainNote('failed', m.note) : null,
    undoMessageId: inPlace >= 2 ? m.id : null,
  };
}

function currentOf(r: BoxRow, now: Date, byId: ReadonlyMap<string, BoxRow>): Current | null {
  switch (r.status) {
    case 'requested':
    case 'running': {
      const ago = minutesAgo(r.startedAt ?? r.createdAt, now);
      const hint = r.status === 'requested'
        ? `Waiting to start${ago ? `, asked ${ago}` : ''}. You can close this and come back.`
        : r.kind === 'message'
          ? `Reading your request (started ${ago || 'just now'}). You can close this and come back.`
          : `Started ${ago || 'just now'}. Most changes take a few minutes. You can close this and come back.`;
      return { kind: 'revising', id: r.id, instruction: askedFor(r, byId), queued: r.status === 'requested', hint };
    }
    case 'asking':
      return { kind: 'asking', id: r.id, instruction: askedFor(r, byId), question: r.question?.trim() || 'Can you say a bit more about what to change?', replyTo: r.id, choices: r.choices ?? null };
    case 'waiting_ok':
      return { kind: 'waiting_ok', id: r.id, messageId: r.id, instruction: askedFor(r, byId), estimateUsd: r.estimateUsd ?? null, lines: r.okLines ?? [], spentUsd: r.spendUsd, changes: [] };
    case 'applied':
      return { kind: 'applied', id: r.id, summary: `Done: “${askedFor(r, byId)}”${r.part ? ` (${partLabel(r.part)})` : ''}.` };
    case 'blocked':
    case 'failed':
      return { kind: r.status, id: r.id, note: plainNote(r.status, r.note) };
    case 'paused_at_cap':
    case 'paused_at_ceiling': {
      const at = r.status === 'paused_at_cap' ? 'cap' : 'ceiling';
      // The amount must be MORE than the limit the run hit (base or an earlier allowance, whichever is higher).
      // A cap pause with no earlier allowance keeps its rule: any amount above $0.
      const minUsd = at === 'ceiling' || (r.overrideUsd ?? 0) > 0 ? limitHit(r) : null;
      return { kind: 'paused', id: r.id, revisionId: r.id, at, note: plainNote(r.status, r.note), suggestUsd: suggestOverrideUsd(r), minUsd, needsAmount: at === 'ceiling', notified: at === 'ceiling' };
    }
    default:
      return null;
  }
}

const ANNOUNCE: Record<Current['kind'], string> = {
  revising: 'Revising…',
  undoing: 'Undoing…',
  asking: 'A question about your change.',
  waiting_ok: 'This change needs your OK before it goes on.',
  applied: 'Done. The change is in place.',
  blocked: 'The change was not made.',
  failed: 'The change was not made.',
  paused: 'The change is paused.',
};

function currentFor(newest: BoxRow, changes: readonly BoxRow[], now: Date, byId: ReadonlyMap<string, BoxRow>): Current | null {
  if (newest.undoPending) {
    return { kind: 'undoing', id: newest.id, instruction: askedFor(newest, byId), hint: 'Putting the post back as it was before this change. It takes a minute or two; you can close this and come back.' };
  }
  if (newest.status === 'planned') return messageOf(newest, changes, now, byId);
  if (newest.status === 'asking' && isKitMessage(newest)) {
    const made = kitChangesOf(changes);
    const base = currentOf(newest, now, byId);
    if (base?.kind === 'asking' && made.length) return { ...base, changes: made, undoMessageId: made.some((c) => !c.undone) ? newest.id : null };
  }
  if (newest.status === 'waiting_ok') return { kind: 'waiting_ok', id: newest.id, messageId: newest.id, instruction: askedFor(newest, byId), estimateUsd: newest.estimateUsd ?? null, lines: newest.okLines ?? [], spentUsd: newest.spendUsd, changes: kitChangesOf(changes), undoFailed: undoFailedText(newest) };
  if (isKitMessage(newest)) {
    const kit = kitMessageOf(newest, changes, byId);
    if (kit) return kit;
  }
  return currentOf(newest, now, byId);
}

export function revisionBoxState(rows: readonly BoxRow[], opts: { vertical: Vertical; lock?: string | null; now?: Date }): BoxState {
  const now = opts.now ?? new Date();
  const lock = opts.lock ?? null;
  const prompt = `Describe everything that’s off in this ${VERTICAL_LABELS[opts.vertical]} post, in your words. List as many changes as you like.`;
  const example = BOX_HINTS[opts.vertical].example;
  const canChange = canChangeText(opts.vertical);
  if (lock) return { lock, current: null, parts: [], polling: false, canSubmit: false, prompt, example, canChange, announce: lock };

  const sorted = newestFirst(rows);
  const byId = new Map(sorted.map((r) => [r.id, r]));
  // The box follows what the person typed: change rows are shown under their message, never on their own.
  // An answered question is history: its reply row (newer) is what the box shows. Gap rows are a developer to-do, never shown.
  const newest = sorted.find((r) => r.kind !== 'change' && r.kind !== 'gap');
  const changesOf = (id: string) => sorted.filter((r) => r.kind === 'change' && r.messageId === id);
  const current = !newest ? null : currentFor(newest, changesOf(newest.id), now, byId);

  const groups = new Map<string, BoxRow[]>();
  for (const r of sorted) {
    if (r.status !== 'applied' || !r.part) continue;
    const k = partKey(r.part);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const parts: PartControl[] = [...groups.values()].map((applied) => {
    const latest = applied[0]!;
    return {
      part: latest.part!,
      label: partLabel(latest.part!),
      applied: applied.length,
      latest: { id: latest.id, instruction: askedFor(latest, byId) },
      canUndo: true,
      canRestore: applied.length > 1,
    };
  });

  const polling = current?.kind === 'revising' || current?.kind === 'undoing';
  return {
    lock: null,
    current,
    parts,
    polling,
    canSubmit: current?.kind !== 'revising' && current?.kind !== 'undoing' && current?.kind !== 'asking' && current?.kind !== 'waiting_ok',
    prompt,
    example,
    canChange,
    announce: !current ? '' : current.kind === 'applied' && current.kit?.misses.length ? 'Partly done. Some of it isn’t as you asked yet.' : ANNOUNCE[current.kind],
  };
}

// ---- Attachments: an image or a link the person adds to their message (G1) ----

export const MAX_ATTACHMENTS = 4;
/** Same as the upload route's cap (app/api/social-hub/actions/revision-attachment/handler.ts): under Vercel's 4.5 MB body limit. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** The link as it will be sent (a bare "example.com/a" gets https), or null when it isn't a web address. */
export function normalizeLink(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const u = new URL(withScheme);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Why a typed link can't be added, or null (empty: nothing to say yet). */
export function linkProblem(raw: string, have: readonly Attachment[]): string | null {
  if (!raw.trim()) return '';
  if (have.length >= MAX_ATTACHMENTS) return `You can add up to ${MAX_ATTACHMENTS} things to one message.`;
  const url = normalizeLink(raw);
  if (!url) return 'That doesn’t look like a web address. Paste the full link.';
  if (have.some((a) => a.url === url)) return 'That link is already added.';
  return null;
}

/** Why a chosen file can't be added, or null. */
export function imageProblem(file: { type: string; size: number }, have: readonly Attachment[]): string | null {
  if (have.length >= MAX_ATTACHMENTS) return `You can add up to ${MAX_ATTACHMENTS} things to one message.`;
  if (!file.type.startsWith('image/')) return 'Only pictures can be added. Paste a link for anything else.';
  if (file.size > MAX_IMAGE_BYTES) return 'That picture is over 4 MB. Try a smaller one, or a screenshot of it.';
  return null;
}

/** A chip's words: the file's name, or the link's address without the scheme. */
export function attachmentLabel(a: Attachment): string {
  if (a.name?.trim()) return a.name.trim();
  return a.url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

/** The attachment a route answered with (bare, or wrapped in `attachment`), or null when it isn't one. */
export function attachmentFrom(out: unknown): Attachment | null {
  const o = ((out as { attachment?: unknown } | null)?.attachment ?? out) as Partial<Attachment> | null;
  if (!o || typeof o.id !== 'string' || typeof o.url !== 'string' || (o.kind !== 'image' && o.kind !== 'link')) return null;
  return { id: o.id, kind: o.kind, url: o.url, ...(typeof o.name === 'string' ? { name: o.name } : {}) };
}

// ---- Before | After on a finished kit message (CONTRACT §9) ----

const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;
const extOf = (url: string) => url.split(/[?#]/)[0] ?? '';

export type BeforeAfterSlide = {
  /** 1-based position among the frames shown. */
  n: number;
  /** The frame's still, or its clip when `video`. */
  src: string;
  /** The frame is a clip: `src` plays, `poster` is its still (when the post keeps one). */
  video?: boolean;
  poster?: string;
  /** Changed, new or removed: marked on screen. */
  mark: 'changed' | 'new' | 'removed' | null;
};

export type BeforeAfterPlan =
  | { mode: 'slides'; before: BeforeAfterSlide[]; after: BeforeAfterSlide[]; changedCount: number }
  | { mode: 'video'; before: string | null; after: string | null }
  | { mode: 'none' };

/** A file's frame: its path without the query, the kit's `.rev<id>` version mark and the extension (`03-story.rev2.mp4` → `03-story`). */
const frameOf = (f: string) => extOf(f).replace(/\.rev[A-Za-z0-9]+(?=\.[A-Za-z0-9]+$)/, '').replace(/\.[A-Za-z0-9]+$/, '');

type Frame = { key: string; files: string[]; video: string | null; still: string | null };

function framesOf(files: readonly string[]): Frame[] {
  const by = new Map<string, Frame>();
  for (const f of files) {
    const isVideo = VIDEO_EXT.test(extOf(f));
    if (!isVideo && !IMAGE_EXT.test(extOf(f))) continue;
    const key = frameOf(f);
    const fr = by.get(key) ?? { key, files: [], video: null, still: null };
    fr.files.push(f);
    if (isVideo) fr.video ??= f;
    else fr.still ??= f;
    by.set(key, fr);
  }
  return [...by.values()];
}

/**
 * What to draw from a message's `snapshot.files` and `after_files`. A post that is one video (with at most a contact
 * sheet or still beside it: Explainers, AI Drama, text on screen) shows the video before and after. Any other post
 * shows every frame in order, a clip as a player (with its still as the poster), so nothing a change made is hidden:
 * a Stories set's changed still and changed clip both show (live 2026-12-13: an unchanged first clip hid the frames
 * the change made). A frame is marked when its files differ: changed, or new / removed when it is on one side only.
 */
export function beforeAfterPlan(beforeFiles: readonly string[], afterFiles: readonly string[]): BeforeAfterPlan {
  const b = framesOf(beforeFiles);
  const a = framesOf(afterFiles);
  if (!b.length && !a.length) return { mode: 'none' };
  // Frames of clips carry their own still (a Stories or AI Trivia frame: 03-story.mp4 + 03-story.jpg). A post whose
  // videos are not such frames is one video (the reel, maybe its raw clip, a contact sheet or still beside it).
  const hasVideo = [...b, ...a].some((f) => f.video);
  const clipFrames = [...b, ...a].some((f) => f.video && f.still);
  if (hasVideo && !clipFrames) return { mode: 'video', before: b.find((f) => f.video)?.video ?? null, after: a.find((f) => f.video)?.video ?? null };
  // The same number of frames: frame i before is frame i after (a type may render into a new folder, so names can
  // differ). Different numbers: a frame matches by name, and one on a side only is new or removed.
  const byIndex = b.length === a.length;
  const bBy = new Map(b.map((f) => [f.key, f]));
  const aBy = new Map(a.map((f) => [f.key, f]));
  const same = (x: Frame, y: Frame) => x.files.length === y.files.length && x.files.every((f) => y.files.includes(f));
  const slides = (own: Frame[], others: Frame[], otherBy: Map<string, Frame>, gone: 'new' | 'removed'): BeforeAfterSlide[] => {
    const otherFiles = new Set(others.flatMap((f) => f.files));
    return own.map((f, i) => {
      const o = byIndex ? others[i] : otherBy.get(f.key);
      const mark = o ? (same(f, o) ? null : 'changed') : f.files.every((x) => otherFiles.has(x)) ? null : gone;
      const base = { n: i + 1, mark } as const;
      return f.video ? { ...base, src: f.video, video: true, ...(f.still ? { poster: f.still } : {}) } : { ...base, src: f.still! };
    });
  };
  const before = slides(b, a, aBy, 'removed');
  const after = slides(a, b, bBy, 'new');
  return { mode: 'slides', before, after, changedCount: after.filter((x) => x.mark).length };
}
