'use client';

import { Send } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Badge, Button, EmptyState, ListRow, Textarea } from '@/components/ui/parts';
import type { CommentRow } from '@/lib/comments/types';

/**
 * Comments on a posted post, with the bot's draft replies (lib/comments). Send, edit or skip each one; the worker sends
 * at most one a minute and none overnight. Loaded after the drawer opens, so it adds nothing to the page load.
 */
export function CommentsSection({ permalink }: { permalink: string }) {
  const [rows, setRows] = useState<CommentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/social-hub/comments?permalink=${encodeURIComponent(permalink)}`)
      .then(async (r) => ((await r.json()) as { comments?: CommentRow[]; error?: string }))
      .then((b) => { if (live) b.comments ? setRows(b.comments) : setError(b.error ?? 'Couldn’t load comments.'); })
      .catch(() => live && setError('Couldn’t load comments.'));
    return () => { live = false; };
  }, [permalink]);

  const waiting = rows?.filter((r) => r.state === 'waiting').length ?? 0;
  return (
    <section className="sh-post__numbers" aria-labelledby="post-comments">
      <h3 className="sh-post__h" id="post-comments">Comments{waiting ? <> <Badge state="needs">{waiting} need you</Badge></> : null}</h3>
      {error ? <EmptyState title="Comments didn’t load" error>{error}</EmptyState> : null}
      {!error && rows === null ? <p className="sh-subtle">Loading comments…</p> : null}
      {rows && rows.length === 0 ? <EmptyState title="No comments yet">New comments show up here within 5 minutes.</EmptyState> : null}
      {rows && rows.length ? (
        <ul className="hx-list">
          {rows.map((row) => <CommentItem key={row.id} row={row} onChange={(next) => setRows((all) => all?.map((r) => (r.id === next.id ? next : r)) ?? null)} />)}
        </ul>
      ) : null}
    </section>
  );
}

const STATE_WORD: Record<CommentRow['state'], string> = {
  new: 'Drafting', waiting: 'Needs you', silent: 'No reply suggested', queued: 'Sending soon', sent: 'Sent', skipped: 'Skipped', failed: 'Failed',
};

function CommentItem({ row, onChange }: { row: CommentRow; onChange: (row: CommentRow) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(row.replyText ?? row.draft ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = row.state === 'waiting' || row.state === 'silent' || row.state === 'failed' || row.state === 'queued';

  async function tap(action: 'approve' | 'skip') {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/social-hub/comments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: row.id, action, text: action === 'approve' && editing ? text : undefined }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { comment?: CommentRow; error?: string } | null;
    setBusy(false);
    if (body?.comment) {
      setEditing(false);
      onChange(body.comment);
    } else setError(body?.error ?? 'That didn’t go through. Try again.');
  }

  const reply = row.replyText ?? row.draft;
  const badge = row.state === 'waiting' ? <Badge state="needs">Needs you</Badge>
    : row.state === 'failed' ? <Badge state="failed">Failed</Badge>
    : row.state === 'sent' ? <Badge state="published">Sent</Badge>
    : <Badge state={row.state === 'queued' || row.state === 'new' ? 'making' : 'idea'}>{row.state === 'queued' && row.auto ? 'Auto, sending soon' : STATE_WORD[row.state]}</Badge>;
  return (
    <ListRow
      title={<>{row.body}</>}
      meta={(
        <>
          <span>@{row.author ?? 'someone'}</span>
          {editing ? (
            <Textarea aria-label="Reply" value={text} rows={3} onChange={(e) => setText(e.target.value)} />
          ) : reply ? <span> · Reply: {reply}</span> : null}
          {error || row.error ? <span> · {error ?? row.error}</span> : null}
        </>
      )}
      state={badge}
      actions={open ? (
        <>
          {row.state !== 'queued' ? (
            <Button variant="primary" size="sm" icon={Send} loading={busy} disabled={busy || !(editing ? text.trim() : reply)} onClick={() => tap('approve')}>Send</Button>
          ) : null}
          {row.state !== 'queued' ? <Button size="sm" disabled={busy} onClick={() => setEditing((e) => !e)}>{editing ? 'Cancel' : reply ? 'Edit' : 'Write'}</Button> : null}
          <Button size="sm" disabled={busy} onClick={() => tap('skip')}>{row.state === 'queued' ? 'Stop' : 'Skip'}</Button>
        </>
      ) : undefined}
    />
  );
}
