'use client';

import { Badge, flashClass, PostThumb } from '@/components/content-type/pool/bits';
import type { TypeCard } from '@/lib/content-type/model';
import type { PoolMade, PoolPostRow } from '@/lib/content-type/pool-view';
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
      data-no-drag=""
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
 * Notes date posts, a post whose idea left the queue): the same row as an idea's, with its place, title, a meta line
 * (when it posts or posted, made N d ago, archives in N d) and the made mark. It opens the post panel; it has no
 * idea moves (no pin, drag, archive or Make it), and a primary Review button only when it needs you.
 */
/** `hidePos`: in the Needs you band the row's ring place means nothing, so the number is left out. */
export function PostRow({ row, card, flash, onOpen, hidePos }: { row: PoolPostRow; card: TypeCard | null; flash?: number; onOpen: () => void; hidePos?: boolean }) {
  const title = displayName(row.post);
  return (
    <div
      className={`pl-row pl-row--post${flashClass(flash)}`}
      tabIndex={0}
      aria-label={title}
      data-no-drag=""
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
      }}
    >
      <span className="pl-row__grip" />
      <span className="pl-row__pos">{hidePos ? null : row.position}</span>
      <span className="pl-row__main">
        <span className="pl-row__title"><span>{title}</span></span>
        <span className="pl-row__meta">{row.meta.join(' · ')}</span>
      </span>
      <span className="pl-row__badge"><MadeMark made={row.made} post={row.post} card={card} /></span>
      <span className="pl-row__num" title={row.number ? 'Score' : undefined}>{row.number ?? ''}</span>
      <span className="pl-row__acts">
        {row.made.state === 'needs_you' ? (
          <button type="button" className="pl-btn pl-btn--primary pl-btn--sm" onClick={(e) => { e.stopPropagation(); onOpen(); }}>Review</button>
        ) : null}
      </span>
    </div>
  );
}
