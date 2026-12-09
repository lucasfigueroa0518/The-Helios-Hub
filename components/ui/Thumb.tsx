/**
 * The list thumbnail: length and stack (DECISIONS.md 3–8). Its own file with no 'use client', so a server row draws it
 * without shipping media.tsx (migration 6), as MediaFrame was split out in migration 4.
 */
import clsx from 'clsx';
import { Play } from 'lucide-react';

import { fmtLength, GHOST, img, type HxMedia, type Shape } from './media-base';

/* ---------- Thumbnail (length and stack) ---------- */
export function Thumb({ media, shape }: { media: HxMedia; shape: Shape }) {
  const series = media.kind === 'series' && media.frames.length > 1;
  const src = media.kind === 'video' ? media.poster ?? null : media.kind === 'image' ? media.src : media.kind === 'series' ? media.frames[0]?.src ?? null : null;
  const remote = media.kind === 'image' ? media.remote : media.kind === 'series' ? media.frames[0]?.remote : false;
  const G = media.kind === 'none' ? GHOST[media.state] : null;
  return (
    <span className={clsx('hx-thumb', shape === 'feed' && 'hx-thumb--feed', series && 'hx-thumb--series', media.kind === 'none' && `hx-thumb--none hx-thumb--${media.state}`)} aria-hidden="true">
      <span className="hx-thumb__img">{G ? <G.icon className={media.kind === 'none' && media.state === 'making' ? 'hx-spin' : undefined} /> : img(src, remote)}</span>
      {media.kind === 'video' ? <span className="hx-thumb__chip">{media.durationSec ? fmtLength(media.durationSec) : <Play />}</span> : null}
      {series ? <span className="hx-thumb__chip">{media.frames.length}</span> : null}
    </span>
  );
}

