'use client';

import Link from 'next/link';
import { X } from 'lucide-react';
import type { ConversationThread } from '@/lib/drafting/conversations';
import { formatCountdown, formatWhen, replyStatusLabel, secondsRemaining } from '@/app/hub/conversations/format';

export type ThreadDrawerProps = {
  thread: ConversationThread;
  now: number;
  replyText: string;
  replySending: boolean;
  replyError: string | null;
  duplicateWarning: 'sent' | 'in_flight' | null;
  onClose: () => void;
  onReplyText: (value: string) => void;
  onSend: () => void;
  onCancelDuplicate: () => void;
};

function roleLabel(
  role: ConversationThread['messages'][number]['role'],
  sequenceNumber?: number | null,
): string {
  if (role === 'outbound') {
    return sequenceNumber && sequenceNumber > 1
      ? `You (follow-up ${sequenceNumber})`
      : 'You (outbound)';
  }
  if (role === 'inbound') return 'Lead';
  if (role === 'scheduled_followup') return 'Scheduled follow-up';
  if (role === 'human_reply') return 'You (replied)';
  return 'You (auto-reply)';
}

/** The conversation thread drawer (loaded on first open). */
export function ThreadDrawer({
  thread, now, replyText, replySending, replyError, duplicateWarning, onClose, onReplyText, onSend, onCancelDuplicate,
}: ThreadDrawerProps) {
  return (
    <div className="ox-cv-scrim" role="presentation" onClick={onClose}>
      <div
        className="ox-cv-sheet"
        role="dialog"
        aria-label="Conversation thread"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ox-cv-sheet__head">
          <div>
            <h2 className="ox-cv-sheet__title">{thread.lead_name || thread.lead_email}</h2>
            <p className="ox-cv-sheet__sub">
              {thread.lead_company ? `${thread.lead_company} · ` : ''}
              <Link href={thread.campaign_href}>{thread.campaign_name}</Link>
            </p>
          </div>
          <button type="button" className="hx-btn hx-btn--ghost hx-btn--icon" aria-label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <div className="ox-cv-sheet__body">
          {thread.reply_suppressed ? (
            <p className="hx-muted ox-cv-flush">Auto-replies suppressed for this thread (hard stop).</p>
          ) : null}
          {thread.lead_category ? (
            <p className="hx-muted ox-cv-flush">
              Smartlead category: <strong>{thread.lead_category}</strong>
            </p>
          ) : null}
          {thread.messages.map((message) => (
            <article key={message.id} className={message.role === 'inbound' ? 'ox-cv-msg ox-cv-msg--in' : 'ox-cv-msg'}>
              <div className="ox-cv-msg__head">
                <span className="ox-cv-strong">{roleLabel(message.role, message.sequence_number)}</span>
                <span className="hx-muted ox-cv-small">{formatWhen(message.at)}</span>
              </div>
              {message.subject ? (
                <p className="ox-cv-flush">
                  <strong>Subject:</strong> {message.subject}
                </p>
              ) : null}
              {message.role === 'auto_reply' || message.role === 'scheduled_followup' ? (
                <p className="hx-muted ox-cv-flush ox-cv-small">
                  {message.disposition ? `Disposition: ${message.disposition}` : null}
                  {message.disposition && message.status ? ' · ' : null}
                  {message.status ? `Status: ${replyStatusLabel(message.status)}` : null}
                  {message.defer_until ? ` · follow-up ${message.defer_until}` : ''}
                  {message.defer_reason ? ` · ${message.defer_reason}` : ''}
                  {message.error_message ? ` · ${message.error_message}` : ''}
                </p>
              ) : null}
              <pre className="ox-cv-msg__body">{message.body_text?.trim() || '(no body yet)'}</pre>
            </article>
          ))}

          {thread.can_reply ? (
            <section className="ox-cv-reply">
              {(() => {
                const left = secondsRemaining(thread.human_window_expires_at, now);
                if (!thread.fallback_enabled) {
                  return (
                    <p className="hx-muted ox-cv-flush">
                      This campaign replies by hand only — nothing goes out until you send it.
                    </p>
                  );
                }
                if (left !== null) {
                  return (
                    <p className="ox-cv-flush">
                      <strong>{formatCountdown(left)}</strong> to reply yourself before the
                      automated reply goes out.
                    </p>
                  );
                }
                return (
                  <p className="hx-muted ox-cv-flush">
                    The reply window has passed. Anything you send now is an extra message on
                    this thread.
                  </p>
                );
              })()}

              <textarea
                className="hx-input"
                rows={5}
                value={replyText}
                placeholder="Write your reply…"
                aria-label="Your reply"
                onChange={(e) => onReplyText(e.target.value)}
              />

              {duplicateWarning ? (
                <p className="ox-cv-error ox-cv-flush">
                  {duplicateWarning === 'sent'
                    ? 'The automated reply already went out on this thread.'
                    : 'The automated reply is going out right now.'}
                  {' '}Send yours anyway?
                </p>
              ) : null}
              {replyError ? <p className="ox-cv-error ox-cv-flush">{replyError}</p> : null}

              <div className="ox-cv-acts">
                <button
                  type="button"
                  className="hx-btn hx-btn--primary"
                  disabled={replySending || !replyText.trim()}
                  onClick={onSend}
                >
                  {replySending
                    ? 'Sending…'
                    : duplicateWarning
                      ? 'Send anyway'
                      : 'Send reply'}
                </button>
                {duplicateWarning ? (
                  <button type="button" className="hx-btn hx-btn--ghost" onClick={onCancelDuplicate}>
                    Cancel
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
