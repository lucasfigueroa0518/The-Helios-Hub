/** Shared by the Conversations list and its thread drawer. */
export function formatWhen(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

export function replyStatusLabel(status: string | null, waitingSeconds?: number | null): string {
  if (waitingSeconds != null) return `Reply in ${formatCountdown(waitingSeconds)}`;
  if (!status) return 'No auto-reply';
  if (status === 'awaiting_human') return 'Your window';
  if (status === 'queued') return 'Queued';
  if (status === 'drafting') return 'Sending';
  if (status === 'sent') return 'Sent';
  if (status === 'scheduled') return 'Follow-up scheduled';
  if (status === 'failed') return 'Failed';
  if (status === 'skipped') return 'Skipped';
  if (status === 'cancelled') return 'Cancelled';
  return status;
}

/** Quiet state (brand/style.md): only a waiting thread (Needs you) and a failure carry colour. */
export function replyChipClass(status: string | null, waiting?: boolean): string {
  if (waiting) return 'hx-badge hx-badge--needs';
  if (status === 'failed') return 'hx-badge hx-badge--failed';
  return 'hx-badge';
}

/** Whole seconds left in the human window, or null once it has passed. */
export function secondsRemaining(expiresAt: string | null, now: number): number | null {
  if (!expiresAt) return null;
  const left = Math.ceil((Date.parse(expiresAt) - now) / 1000);
  return left > 0 ? left : null;
}

export function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
