'use client';

import type { ReactNode } from 'react';
import { Badge, flashClass, PostThumb } from '@/components/content-type/pool/bits';
import type { TypeCard } from '@/lib/content-type/model';
import type { PoolMade, PoolPostRow } from '@/lib/content-type/pool-view';
import { POOL_STATE_WORDS, type PoolRowState } from '@/lib/content-type/pool-rules';
import type { HubPost } from '@/lib/social-hub/types';
import { displayName } from '@/lib/social-hub/views/format';

/**
 * The made mark (one pool, slotting 2026-11-29 R7): the made post's thumbnail and state badge, in the row's badge
 * column. On an idea row it is a button of its own that opens the post panel (the row opens the idea panel).
 */
export function MadeMark({ made, post, card, onOpen }: { made: PoolMade; post: HubPost | null; card: TypeCard | null; onOpen?: () => void }) {
  const inner = (
    <>
      {post ? <PostThumb post={post} thumb={card?.thumb ?? null} remote={card?.remote} /> : null}
      <Badge state={made.state} />
    </>
  );
  if (!onOpen) return <span className="pl-mark">{inner}</span>;
  return (
    <button
      type="button"
      className="pl-mark pl-mark--btn"
      aria-label={`Made: ${made.stateWord}. Open the post`}
      title={made.when ? `${made.when}. Open the post` : 'Open the post'}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {inner}
    </button>
  );
}

/**
 * A made post with no idea row in the pool (Stories sets, Last Few Days, AI Events, Carousels without a story, Field
 * Notes date posts, Wild Card posts, a post whose idea left the queue): the same card as an idea's (one list, D9/D12),
 * with its place, title, a meta line (when it posts or posted, made N d ago, archives in N d) and the made mark. A click
 * opens the post panel; press and hold drags it like any card (D2), and its booking follows where it lands (D7). It has
 * no Pin, Archive or Make it, and a primary Review button only when it needs you. Only a post being made never drags.
 */
/** `state`: the post's state with its own live run read in (Regenerating, D6); defaults to the row's. */
export function PostRow({ row, state, card, handle, flash, onOpen }: { row: PoolPostRow; state?: PoolRowState; card: TypeCard | null; handle?: ReactNode; flash?: number; onOpen: () => void }) {
  const title = displayName(row.post);
  const shown = state ?? row.made.state;
  // Only a post being made never drags; a regenerating one stays draggable (D6).
  const making = shown === 'making';
  return (
    <div
      className={`pl-row pl-row--post${row.upNext ? ' is-up' : ''}${flashClass(flash)}`}
      tabIndex={0}
      aria-label={title}
      {...(making ? { 'data-no-drag': '' } : {})}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
      }}
    >
      <span className="pl-row__grip">{making ? null : handle}</span>
      <span className="pl-row__pos">{row.position}</span>
      <span className="pl-row__main">
        <span className="pl-row__title"><span>{title}</span></span>
        <span className="pl-row__meta">{row.meta.join(' · ')}</span>
      </span>
      <span className="pl-row__badge"><MadeMark made={shown === row.made.state ? row.made : { ...row.made, state: shown, stateWord: POOL_STATE_WORDS[shown] }} post={row.post} card={card} /></span>
      <span className="pl-row__num" title={row.number ? 'Score' : undefined}>{row.number ?? ''}</span>
      <span className="pl-row__acts">
        {shown === 'needs_you' ? (
          <button type="button" className="pl-btn pl-btn--primary pl-btn--sm" onClick={(e) => { e.stopPropagation(); onOpen(); }}>Review</button>
        ) : null}
      </span>
    </div>
  );
}
