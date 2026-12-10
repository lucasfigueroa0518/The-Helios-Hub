import type { CSSProperties } from 'react';
import { boardTileArt } from '@/lib/trello/swatches';

/**
 * A Trello board's thumbnail, the same everywhere (direction D, 2026-12-10): the board's gradient, its first lists
 * as columns of card stubs, and the name inside over a soft fade. Static markup, safe on server and client.
 */
export function BoardFace({ name, accent, counts, starred = false }: { name: string; accent: string; /** Open cards per list, first lists first. */ counts: number[]; starred?: boolean }) {
  const lists = counts.slice(0, 4);
  return (
    <span className="hx-board-face" style={{ '--board-art': boardTileArt(accent) } as CSSProperties}>
      {lists.length ? (
        <span className="hx-board-face__lists" aria-hidden="true">
          {lists.map((n, i) => (
            <span key={i} className="hx-board-face__list">{Array.from({ length: Math.min(n, 2) }, (_, j) => <i key={j} />)}</span>
          ))}
        </span>
      ) : null}
      {starred ? <span className="hx-board-face__star" aria-label="Starred">★</span> : null}
      <span className="hx-board-face__name">{name}</span>
    </span>
  );
}
