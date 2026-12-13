'use client';

import { CircleAlert, CircleCheck, Link2, Loader, MessageCircleQuestion, Paperclip, Pause, RotateCcw, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { useHubRefresh } from '@/components/social-hub/nav/useHubRefresh';
import { BeforeAfter } from '@/components/social-hub/post/BeforeAfter';
import { Button } from '@/components/ui/Button';
import { allowedAmount, attachmentFrom, attachmentLabel, imageProblem, linkProblem, normalizeLink, overrideProblem, plainPostNote, restoreClick, revisionBoxState, type BoxRow, type BoxState, type PartControl } from '@/lib/revisions/box-state';
import type { Attachment } from '@/lib/revisions/kit';
// The server's own limit; types.ts has type-only imports, so it is safe in the browser.
import { INSTRUCTION_MAX_CHARS, type PartRef } from '@/lib/revisions/types';
import type { Vertical } from '@/lib/social-hub/types';

/** The hub's own flagged routes (Targeted Revisions); the box calls nothing else. */
const REVISE = '/api/social-hub/actions/revise';
const UNDO = '/api/social-hub/actions/undo-revision';
const CONTINUE = '/api/social-hub/actions/continue-revision';
const READ = '/api/social-hub/actions/revisions';
const ATTACH = '/api/social-hub/actions/revision-attachment';
const OK = '/api/social-hub/actions/ok-revision';

const POLL_MS = 4000;

type Note = { ok: boolean; text: string };
type Busy = null | 'submit' | 'reply' | 'continue' | 'ok' | 'attach' | 'undo-all' | `undo:${string}` | `restore:${string}`;

const usd = (n: number) => `$${n.toFixed(2)}`;
/** How long the box waits for its changes before offering Try again. */
const LOAD_TIMEOUT_MS = 45_000;
const LOAD_FAILED = 'Couldn’t load this post’s changes, so Revise isn’t ready.';

export type RevisionBoxViewProps = {
  dock?: boolean;
  state: BoxState;
  busy: Busy;
  note: Note | null;
  text: string;
  reply: string;
  amount: string;
  /** The part whose Restore original is armed (`kind:key`): the next click on it runs. */
  armed: string | null;
  onArm: (key: string | null) => void;
  onText: (v: string) => void;
  onReply: (v: string) => void;
  onAmount: (v: string) => void;
  onSubmit: () => void;
  onAnswer: () => void;
  onContinue: () => void;
  onUndo: (p: PartControl, original: boolean) => void;
  /** Undo every change one box message made. */
  onUndoAll: (messageId: string) => void;
  /** Answer the one question with one of its two choices. */
  onChoose?: (choice: string) => void;
  /** OK the estimate of a message that is waiting for it. */
  onOk?: (messageId: string) => void;
  /** What the person added to the message being typed (an image or a link). */
  attachments?: Attachment[];
  onAttachFile?: (file: File) => void;
  /** Resolves true when the link was added (the field then clears). */
  onAttachLink?: (raw: string) => Promise<boolean> | void;
  onRemoveAttachment?: (id: string) => void;
};

/**
 * Targeted Revisions in the post view: say what's off in your own words; only that part is redone,
 * logged and undoable. The worker does the work; this box asks, waits ("Revising…"), answers the
 * system's question, lets a person allow more spend when a change pauses, and undoes. The states
 * come from revisionBoxState (lib/revisions/box-state.ts); this file only draws them and posts.
 */
export function RevisionBox({ vertical, refs, lock, initialRows = null, dock = false }: { vertical: Vertical; refs: Record<string, string>; lock: string | null; /** Tests and the first paint. */ initialRows?: BoxRow[] | null; /** Pinned in the review drawer's footer: one line that grows, no heading. */ dock?: boolean }) {
  const { refresh } = useHubRefresh();
  const [rows, setRows] = useState<BoxRow[]>(initialRows ?? []);
  const [loaded, setLoaded] = useState(initialRows != null);
  /** Why the first load failed (the box shows it with Try again instead of loading forever), or null. */
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [text, setText] = useState('');
  const [reply, setReply] = useState('');
  const [amount, setAmount] = useState('');
  const [armed, setArmed] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [now, setNow] = useState(() => new Date());
  const refsKey = JSON.stringify(refs);
  const wasActive = useRef(false);

  const state = revisionBoxState(rows, { vertical, lock, now });
  // The rows say when a request is queued or running (a submit's row is there as soon as its POST returns).
  const active = !lock && state.polling;

  const load = useCallback(
    async (alsoRefresh = false) => {
      const qs = new URLSearchParams({ vertical, ...(JSON.parse(refsKey) as Record<string, string>), ...(alsoRefresh ? { refresh: '1' } : {}) });
      try {
        // A read that hangs counts as failed, so the box never waits on it forever.
        const res = await fetch(`${READ}?${qs.toString()}`, { cache: 'no-store', signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
        const out = (await res.json().catch(() => ({}))) as { rows?: BoxRow[]; note?: string };
        if (res.ok && Array.isArray(out.rows)) {
          setRows(out.rows);
          setLoaded(true);
          setLoadFailed(null);
          setNow(new Date());
          return out.rows;
        }
        const why = out.note ? plainPostNote(false, out.note) : LOAD_FAILED;
        if (!res.ok && out.note) setNote({ ok: false, text: why });
        setLoadFailed(why);
      } catch {
        // A missed poll is retried on the next tick and the box keeps what it showed; a first load that never
        // arrived says so (2026-12-13: the box could sit on "Loading changes..." with no way out).
        setLoadFailed(LOAD_FAILED);
      }
      return null;
    },
    [vertical, refsKey],
  );

  useEffect(() => {
    if (!lock) void load();
  }, [lock, load]);

  // Poll every few seconds while a request is queued or running and the tab is visible; stop at the end.
  useEffect(() => {
    if (!active) return;
    const tick = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [active, load]);

  // A request just ended (applied, blocked, failed, paused, asking): refresh the post so the revised preview shows.
  useEffect(() => {
    if (wasActive.current && !active) {
      void load(true).then(() => refresh());
    }
    wasActive.current = active;
  }, [active, load, refresh]);

  // The paused control starts at the suggested amount: the estimate (else the cap) at the cap, twice the ceiling at the ceiling.
  const pausedId = state.current?.kind === 'paused' ? state.current.id : null;
  const suggested = state.current?.kind === 'paused' ? state.current.suggestUsd : null;
  useEffect(() => {
    setAmount(pausedId && suggested ? String(suggested) : '');
  }, [pausedId, suggested]);

  async function post(endpoint: string, body: Record<string, unknown>, kind: Busy): Promise<boolean> {
    setBusy(kind);
    setNote(null);
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vertical, refs, ...body }) });
      const out = (await res.json().catch(() => ({}))) as { note?: string };
      // A started request is shown by the status panel ("Revising…"), so its "ok" note would only linger under the box.
      // Failures and undo / restore results are shown; route notes can carry raw errors, so they get the rows' plain treatment.
      const startedOne = res.ok && (kind === 'submit' || kind === 'reply' || kind === 'continue');
      setNote(startedOne ? null : { ok: res.ok, text: plainPostNote(res.ok, out.note) });
      return res.ok;
    } catch {
      setNote({ ok: false, text: 'Couldn’t reach the hub. Check your connection and try again.' });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    const instruction = text.trim();
    if (!instruction || !state.canSubmit || busy) return;
    if (await post(REVISE, { instruction, ...(attachments.length ? { attachments } : {}) }, 'submit')) {
      setText('');
      setAttachments([]);
      await load();
    }
  }

  async function answer() {
    if (state.current?.kind !== 'asking' || !reply.trim() || busy) return;
    if (await post(REVISE, { instruction: reply.trim(), parentId: state.current.replyTo }, 'reply')) {
      setReply('');
      await load();
    }
  }

  async function keepGoing() {
    if (state.current?.kind !== 'paused' || busy) return;
    const n = allowedAmount(state.current, amount);
    if (n == null) return;
    if (await post(CONTINUE, { revisionId: state.current.revisionId, overrideUsd: n }, 'continue')) {
      await load();
    }
  }

  async function choose(choice: string) {
    if (state.current?.kind !== 'asking' || busy) return;
    if (await post(REVISE, { instruction: choice, parentId: state.current.replyTo }, 'reply')) {
      setReply('');
      await load();
    }
  }

  async function okIt(messageId: string) {
    if (busy) return;
    if (await post(OK, { target: refs, messageId }, 'ok')) await load();
  }

  /** Sends the picture or link to the hub's storage; the chip shows what came back. */
  async function addAttachment(request: () => Promise<Response>): Promise<boolean> {
    setBusy('attach');
    setNote(null);
    try {
      const res = await request();
      const out = (await res.json().catch(() => ({}))) as { note?: string };
      const added = res.ok ? attachmentFrom(out) : null;
      if (added) setAttachments((list) => [...list, added]);
      else setNote({ ok: false, text: plainPostNote(false, out.note) });
      return added != null;
    } catch {
      setNote({ ok: false, text: 'Couldn’t reach the hub. Check your connection and try again.' });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function attachFile(file: File) {
    const problem = imageProblem(file, attachments);
    if (problem) {
      setNote({ ok: false, text: problem });
      return;
    }
    const body = new FormData();
    body.append('file', file);
    await addAttachment(() => fetch(ATTACH, { method: 'POST', body }));
  }

  async function attachLink(raw: string): Promise<boolean> {
    const problem = linkProblem(raw, attachments);
    const url = normalizeLink(raw);
    if (problem || !url) {
      setNote({ ok: false, text: problem || 'Paste a link first.' });
      return false;
    }
    return addAttachment(() => fetch(ATTACH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) }));
  }

  async function undo(p: PartControl, original: boolean) {
    if (busy) return;
    setArmed(null);
    const part: PartRef = { kind: p.part.kind, key: p.part.key };
    if (await post(UNDO, { part, ...(original ? { original: true } : {}) }, `${original ? 'restore' : 'undo'}:${p.part.kind}:${p.part.key}`)) {
      await load(true);
      refresh();
    }
  }

  async function undoAll(messageId: string) {
    if (busy) return;
    setArmed(null);
    if (await post(UNDO, { messageId }, 'undo-all')) {
      await load(true);
      refresh();
    }
  }

  if (!loaded && !lock) {
    const retry = () => {
      setLoadFailed(null);
      void load();
    };
    return (
      <section className={`sh-revise${dock ? ' sh-revise--dock' : ''}`} aria-label="Revise this post">
        <h3 className="sh-post__h">Revise</h3>
        {loadFailed ? (
          <div role="alert" className="sh-revise__line">
            <CircleAlert size={16} aria-hidden="true" className="sh-revise__icon" />
            <span>{loadFailed}</span>
            <Button variant="ghost" size="sm" icon={RotateCcw} onClick={retry}>Try again</Button>
          </div>
        ) : (
          <p className="sh-muted">Loading changes…</p>
        )}
      </section>
    );
  }

  return (
    <RevisionBoxView
      dock={dock}
      state={state}
      busy={busy}
      note={note}
      text={text}
      reply={reply}
      amount={amount}
      armed={armed}
      onArm={setArmed}
      onText={(v) => {
        setNote(null);
        setText(v);
      }}
      onReply={setReply}
      onAmount={setAmount}
      onSubmit={() => void submit()}
      onAnswer={() => void answer()}
      onContinue={() => void keepGoing()}
      onUndo={(p, original) => void undo(p, original)}
      onUndoAll={(messageId) => void undoAll(messageId)}
      onChoose={(c) => void choose(c)}
      onOk={(id) => void okIt(id)}
      attachments={attachments}
      onAttachFile={(f) => void attachFile(f)}
      onAttachLink={attachLink}
      onRemoveAttachment={(id) => setAttachments((list) => list.filter((a) => a.id !== id))}
    />
  );
}

/** Cmd/Ctrl+Enter sends. */
function sendOnModEnter(send: () => void) {
  return (e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send();
    }
  };
}

/** The box drawn from its state (no fetch; tests render every state with this). */
export function RevisionBoxView(p: RevisionBoxViewProps) {
  const { state, busy } = p;
  const id = useId();
  const textId = `${id}-text`;
  const countId = `${id}-count`;
  const canId = `${id}-can`;
  const replyId = `${id}-reply`;
  const amountId = `${id}-amount`;
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const attachments = p.attachments ?? [];
  const cur = state.current;
  const disabled = Boolean(state.lock);
  const problem = cur?.kind === 'paused' ? overrideProblem(cur, p.amount) : null;
  const amount = cur?.kind === 'paused' ? allowedAmount(cur, p.amount) : null;

  let status: ReactNode = null;
  if (cur?.kind === 'revising') {
    status = (
      <div className="sh-revise__status" data-state="revising">
        <p className="sh-revise__line"><Loader size={16} aria-hidden="true" className="sh-revise__icon sh-spin" /><span><strong>Revising…</strong> “{cur.instruction}”</span></p>
        <p className="sh-revise__hint">{cur.hint}</p>
      </div>
    );
  } else if (cur?.kind === 'undoing') {
    status = (
      <div className="sh-revise__status" data-state="undoing">
        <p className="sh-revise__line"><Loader size={16} aria-hidden="true" className="sh-revise__icon sh-spin" /><span><strong>Undoing…</strong> “{cur.instruction}”</span></p>
        <p className="sh-revise__hint">{cur.hint}</p>
      </div>
    );
  } else if (cur?.kind === 'asking') {
    status = (
      <div className="sh-revise__status" data-state="asking">
        <p className="sh-revise__line"><MessageCircleQuestion size={16} aria-hidden="true" className="sh-revise__icon" /><span><strong>One question first.</strong> {cur.question}</span></p>
        <p className="sh-revise__hint">You asked: “{cur.instruction}”</p>
        {cur.changes?.length ? (
          <>
            <p className="sh-revise__hint">Already changed:</p>
            <ul className="sh-revise__made" aria-label="Already changed">
              {cur.changes.map((c) => (
                <li key={c.id} className="sh-revise__made-item"><CircleCheck size={14} aria-hidden="true" className="sh-revise__tick" /><span>{c.what}</span></li>
              ))}
            </ul>
            {cur.undoMessageId ? (
              <Button variant="ghost" size="sm" icon={Undo2} onClick={() => p.onUndoAll(cur.undoMessageId!)} disabled={busy != null} loading={busy === 'undo-all'}>Undo these</Button>
            ) : null}
          </>
        ) : null}
        {cur.choices ? (
          <div className="sh-revise__choices" role="group" aria-label="Pick an answer">
            {cur.choices.map((c) => (
              <Button key={c} variant="secondary" onClick={() => p.onChoose?.(c)} disabled={busy != null || !p.onChoose}>{c}</Button>
            ))}
          </div>
        ) : null}
        <label className="sh-revise__label" htmlFor={replyId}>{cur.choices ? 'Or say it your way' : 'Your answer'}</label>
        <div className="sh-revise__inline">
          <input
            id={replyId}
            className="hx-input sh-revise__input"
            value={p.reply}
            maxLength={INSTRUCTION_MAX_CHARS}
            onChange={(e) => p.onReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                p.onAnswer();
              }
            }}
            disabled={busy != null}
          />
          <button type="button" className="hx-btn hx-btn--primary" onClick={p.onAnswer} disabled={busy != null || !p.reply.trim()} data-busy={busy === 'reply' ? '' : undefined}>
            {busy === 'reply' ? <Loader size={14} aria-hidden="true" /> : null}
            Answer
          </button>
        </div>
      </div>
    );
  } else if (cur?.kind === 'waiting_ok') {
    status = (
      <div className="sh-revise__status sh-revise__status--paused" data-state="waiting_ok">
        <p className="sh-revise__line"><Pause size={16} aria-hidden="true" className="sh-revise__icon" /><span><strong>Needs your OK.</strong> {cur.estimateUsd != null ? `Finishing “${cur.instruction}” would bring it to about ${usd(cur.estimateUsd)}${cur.spentUsd > 0 ? `, with the ${usd(cur.spentUsd)} spent so far` : ''}.` : `Finishing “${cur.instruction}” would cost more than $2.`}</span></p>
        {cur.lines.length ? (
          <>
            <p className="sh-revise__hint">What it would pay for:</p>
            <ul className="sh-revise__made" aria-label="What it would pay for">
              {cur.lines.map((l) => (
                <li key={l.what} className="sh-revise__made-item"><span>{l.what}: about {usd(l.usd)}</span></li>
              ))}
            </ul>
          </>
        ) : null}
        {cur.changes.length ? (
          <>
            <p className="sh-revise__hint">Already changed, no cost:</p>
            <ul className="sh-revise__made" aria-label="Already changed">
              {cur.changes.map((c) => (
                <li key={c.id} className="sh-revise__made-item"><CircleCheck size={14} aria-hidden="true" className="sh-revise__tick" /><span>{c.what}</span></li>
              ))}
            </ul>
          </>
        ) : null}
        {cur.undoFailed ? <p className="sh-revise__hint">{cur.undoFailed}</p> : null}
        <div className="sh-revise__choices">
          <Button variant="primary" onClick={() => p.onOk?.(cur.messageId)} disabled={busy != null || !p.onOk} loading={busy === 'ok'}>
            {cur.estimateUsd != null ? `OK, spend up to ${usd(cur.estimateUsd)}` : 'OK, go ahead'}
          </Button>
          <Button variant="ghost" icon={Undo2} onClick={() => p.onUndoAll(cur.messageId)} disabled={busy != null} loading={busy === 'undo-all'}>
            {cur.changes.length ? 'Don’t, and undo these' : 'Don’t, and undo'}
          </Button>
        </div>
      </div>
    );
  } else if (cur?.kind === 'applied' && cur.kit) {
    const kit = cur.kit;
    status = (
      <div className="sh-revise__status sh-revise__status--done" data-state="applied" data-kit="" data-partly={kit.misses.length ? '' : undefined}>
        <p className="sh-revise__line">{kit.misses.length ? <CircleAlert size={16} aria-hidden="true" className="sh-revise__icon" /> : <CircleCheck size={16} aria-hidden="true" className="sh-revise__icon" />}<span>{cur.summary}</span></p>
        {kit.misses.length ? (
          <ul className="sh-revise__made" aria-label="Still not as you asked">
            {kit.misses.map((line) => (
              <li key={line} className="sh-revise__made-item"><CircleAlert size={14} aria-hidden="true" className="sh-revise__tick" /><span>Still not as you asked: {line}</span></li>
            ))}
          </ul>
        ) : null}
        <BeforeAfter before={kit.before} after={kit.after} label="this post" />
        {kit.changes.length ? (
          <ul className="sh-revise__made" aria-label="What changed">
            {kit.changes.map((c) => (
              <li key={c.id} className="sh-revise__made-item" data-state={c.undone ? 'undone' : 'done'}>
                {c.undone ? <Undo2 size={14} aria-hidden="true" className="sh-revise__tick" /> : <CircleCheck size={14} aria-hidden="true" className="sh-revise__tick" />}
                <span>{c.what}{c.undone ? ' (undone)' : null}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {kit.setAside.length ? (
          <ul className="sh-revise__made" aria-label="House rules set aside">
            {kit.setAside.map((line) => (
              <li key={line} className="sh-revise__made-item"><CircleAlert size={14} aria-hidden="true" className="sh-revise__tick" /><span>{line}</span></li>
            ))}
          </ul>
        ) : null}
        <p className="sh-revise__hint">Cost: {kit.cost}.</p>
        {cur.undoFailed ? <p className="sh-revise__hint">{cur.undoFailed}</p> : null}
        {kit.canUndo && cur.undoMessageId ? (
          <div className="sh-revise__choices">
            <Button variant="ghost" size="sm" icon={Undo2} onClick={() => p.onUndoAll(kit.messageId)} disabled={busy != null} loading={busy === 'undo-all'}>
              Undo
            </Button>
          </div>
        ) : null}
      </div>
    );
  } else if (cur?.kind === 'applied') {
    const undoAllId = cur.undoMessageId ?? null;
    status = (
      <div className="sh-revise__status sh-revise__status--done" data-state="applied">
        <p className="sh-revise__line"><CircleCheck size={16} aria-hidden="true" className="sh-revise__icon" /><span>{cur.summary}</span></p>
        {cur.changes?.length ? (
          <ul className="sh-revise__made" aria-label="What changed">
            {cur.changes.map((c) => (
              <li key={c.id} className="sh-revise__made-item" data-state={c.state}>
                {c.state === 'done' ? <CircleCheck size={14} aria-hidden="true" className="sh-revise__tick" /> : c.state === 'undone' ? <Undo2 size={14} aria-hidden="true" className="sh-revise__tick" /> : <CircleAlert size={14} aria-hidden="true" className="sh-revise__tick" />}
                <span>
                  <strong>{c.label[0]!.toUpperCase() + c.label.slice(1)}</strong>: {c.instruction}
                  {c.state === 'undone' ? ' (undone)' : null}
                  {c.note ? <span className="sh-revise__hint"> {c.note}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {cur.skipped ? <p className="sh-revise__hint">{cur.skipped}</p> : null}
        {undoAllId ? (
          <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={() => p.onUndoAll(undoAllId)} disabled={busy != null} data-busy={busy === 'undo-all' ? '' : undefined}>
            {busy === 'undo-all' ? <Loader size={14} aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />}
            Undo all of these
          </button>
        ) : null}
      </div>
    );
  } else if (cur?.kind === 'blocked' || cur?.kind === 'failed') {
    status = (
      <div className="sh-revise__status sh-revise__status--failed" data-state={cur.kind}>
        <p className="sh-revise__line"><CircleAlert size={16} aria-hidden="true" className="sh-revise__icon" /><span>{cur.note}</span></p>
        {cur.undoFailed ? <p className="sh-revise__hint">{cur.undoFailed}</p> : null}
        {cur.undoMessageId ? (
          <div className="sh-revise__choices">
            <Button variant="ghost" size="sm" icon={Undo2} onClick={() => p.onUndoAll(cur.undoMessageId!)} disabled={busy != null} loading={busy === 'undo-all'}>Undo what was changed</Button>
          </div>
        ) : null}
      </div>
    );
  } else if (cur?.kind === 'paused') {
    status = (
      <div className="sh-revise__status sh-revise__status--paused" data-state={`paused-${cur.at}`}>
        <p className="sh-revise__line"><Pause size={16} aria-hidden="true" className="sh-revise__icon" /><span>{cur.note}</span></p>
        {cur.notified ? <p className="sh-revise__hint">A notification was sent.</p> : null}
        <label className="sh-revise__label" htmlFor={amountId}>{cur.needsAmount ? 'To keep going, allow up to (US dollars)' : 'Allow up to (US dollars)'}</label>
        <div className="sh-revise__inline">
          <input
            id={amountId}
            className="hx-input sh-revise__input sh-revise__input--amount"
            inputMode="decimal"
            placeholder={cur.needsAmount ? 'Amount' : undefined}
            value={p.amount}
            onChange={(e) => p.onAmount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                p.onContinue();
              }
            }}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${amountId}-why` : undefined}
            disabled={busy != null}
          />
          <button type="button" className="hx-btn hx-btn--primary" onClick={p.onContinue} disabled={busy != null || amount == null} data-busy={busy === 'continue' ? '' : undefined}>
            {busy === 'continue' ? <Loader size={14} aria-hidden="true" /> : null}
            {cur.needsAmount ? (amount != null ? `Keep going, up to ${usd(amount)}` : 'Keep going') : amount != null ? `Allow up to ${usd(amount)}` : 'Allow up to…'}
          </button>
        </div>
        {problem ? <p className="sh-revise__hint sh-revise__hint--failed" id={`${amountId}-why`}>{problem}</p> : null}
      </div>
    );
  }

  return (
    <section className={`sh-revise${p.dock ? ' sh-revise--dock' : ''}`} aria-labelledby={`${id}-h`} data-disabled={disabled ? '' : undefined}>
      <h3 className="sh-post__h" id={`${id}-h`}>Revise</h3>
      {disabled ? (
        <p className="sh-muted">{state.lock}</p>
      ) : (
        <>
          {status}
          {/* One request at a time: while one is running or asking, its own controls are the box. */}
          {state.canSubmit ? (
            <form
              className="sh-revise__form"
              onSubmit={(e) => {
                e.preventDefault();
                p.onSubmit();
              }}
            >
              <label className="sh-revise__label" htmlFor={textId}>{state.prompt}</label>
              <textarea
                id={textId}
                className="hx-input sh-revise__text"
                rows={p.dock ? 1 : 3}
                maxLength={INSTRUCTION_MAX_CHARS}
                value={p.text}
                placeholder={`For example: ${state.example}`}
                aria-describedby={state.canChange ? `${canId} ${countId}` : countId}
                onChange={(e) => p.onText(e.target.value)}
                onKeyDown={sendOnModEnter(p.onSubmit)}
                disabled={busy != null}
              />
              {p.onAttachFile && p.onAttachLink ? (
                <div className="sh-revise__attach">
                  {attachments.length ? (
                    <ul className="sh-revise__chips" aria-label="Added to this message">
                      {attachments.map((a) => (
                        <li key={a.id} className="sh-revise__chip">
                          {a.kind === 'image' ? <Paperclip size={12} aria-hidden="true" /> : <Link2 size={12} aria-hidden="true" />}
                          <span className="sh-revise__chip-text">{attachmentLabel(a)}</span>
                          <button type="button" className="sh-revise__chip-x" aria-label={`Remove ${attachmentLabel(a)}`} onClick={() => p.onRemoveAttachment?.(a.id)} disabled={busy != null}><X size={12} aria-hidden="true" /></button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="sh-revise__inline">
                    <input ref={fileRef} type="file" accept="image/*" hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onAttachFile?.(f); }} />
                    <Button variant="ghost" size="sm" icon={Paperclip} onClick={() => fileRef.current?.click()} disabled={busy != null} loading={busy === 'attach'}>Add a picture</Button>
                    <Button variant="ghost" size="sm" icon={Link2} onClick={() => setLinkOpen((o) => !o)} disabled={busy != null} aria-expanded={linkOpen}>Add a link</Button>
                  </div>
                  {linkOpen ? (
                    <div className="sh-revise__inline">
                      <input
                        className="hx-input sh-revise__input"
                        type="url"
                        inputMode="url"
                        aria-label="Link to add"
                        placeholder="Paste a link"
                        value={link}
                        onChange={(e) => setLink(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void Promise.resolve(p.onAttachLink?.(link)).then((ok) => { if (ok) { setLink(''); setLinkOpen(false); } });
                          }
                        }}
                        disabled={busy != null}
                      />
                      <Button size="sm" onClick={() => void Promise.resolve(p.onAttachLink?.(link)).then((ok) => { if (ok) { setLink(''); setLinkOpen(false); } })} disabled={busy != null || !link.trim()}>Add</Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="sh-revise__bar">
                {state.canChange ? <span className="sh-revise__can" id={canId}>You can change {state.canChange}.</span> : null}
                <span className="sh-revise__count" id={countId} aria-live="off">{p.text.length}/{INSTRUCTION_MAX_CHARS}</span>
                <button type="submit" className="hx-btn hx-btn--primary" disabled={busy != null || !p.text.trim()} data-busy={busy === 'submit' ? '' : undefined}>
                  {busy === 'submit' ? <Loader size={14} aria-hidden="true" /> : null}
                  Revise
                </button>
              </div>
            </form>
          ) : null}
          {state.parts.length ? (
            <div className="sh-revise__changes">
            <h4 className="sh-revise__sub">Changes made</h4>
            <ul className="sh-revise__parts" aria-label="Changes in place">
              {state.parts.map((part) => {
                const key = `${part.part.kind}:${part.part.key}`;
                return (
                  <li key={key} className="sh-revise__part">
                    <span className="sh-revise__part-name">
                      <CircleCheck size={14} aria-hidden="true" className="sh-revise__tick" />
                      <span className="sh-revise__part-text">
                        <strong>{part.label[0]!.toUpperCase() + part.label.slice(1)}</strong>
                        <span className="sh-revise__part-last">{part.applied === 1 ? '1 change' : `${part.applied} changes`}, last: “{part.latest.instruction}”</span>
                      </span>
                    </span>
                    <span className="sh-revise__part-tools">
                      <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={() => p.onUndo(part, false)} disabled={busy != null} data-busy={busy === `undo:${key}` ? '' : undefined}>
                        {busy === `undo:${key}` ? <Loader size={14} aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />}
                        Undo
                      </button>
                      {part.canRestore && p.armed !== key ? (
                        <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={() => (restoreClick(p.armed, key) === 'run' ? p.onUndo(part, true) : p.onArm(key))} disabled={busy != null} data-busy={busy === `restore:${key}` ? '' : undefined}>
                          {busy === `restore:${key}` ? <Loader size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
                          Restore original
                        </button>
                      ) : null}
                    </span>
                    {/* Restore original drops every change to the part at once, with no redo: a second, explicit click. */}
                    {part.canRestore && p.armed === key ? (
                      <span className="sh-revise__confirm" role="group" aria-label={`Restore the original ${part.label}`}>
                        <span className="sh-revise__hint">This drops all {part.applied} changes to {part.label} and brings back the original.</span>
                        <span className="sh-revise__part-tools">
                          <button type="button" className="hx-btn hx-btn--ghost hx-btn--sm" onClick={() => p.onArm(null)} disabled={busy != null}>Cancel</button>
                          <button type="button" className="hx-btn hx-btn--sm" onClick={() => (restoreClick(p.armed, key) === 'run' ? p.onUndo(part, true) : p.onArm(key))} disabled={busy != null} data-busy={busy === `restore:${key}` ? '' : undefined}>
                            {busy === `restore:${key}` ? <Loader size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
                            Yes, restore the original
                          </button>
                        </span>
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            </div>
          ) : null}
        </>
      )}
      {p.note ? <p className={`sh-actions__note${p.note.ok ? '' : ' sh-actions__note--failed'}`}>{p.note.text}</p> : null}
      <p className="sh-sr" role="status" aria-live="polite">{p.note && !p.note.ok ? p.note.text : state.announce}</p>
    </section>
  );
}
