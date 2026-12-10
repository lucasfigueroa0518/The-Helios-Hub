'use client';

/**
 * One media language for every list, card and post page (DECISIONS.md 3–8).
 * Thumb: length and stack. PostCard: framed. MediaFrame: length pill, dots with
 * arrows on hover, plays muted on hover. MediaSpread: every slide side by side.
 * Before media exists: the title, faint, with the state in a pill and a sheen while making.
 * Behaviour matches components/social-hub/content/CardMedia.tsx; nothing is added.
 */
import type { HxMedia, Shape } from './media-base';
import { MediaFrame } from './MediaFrame';
import { Badge, type BadgeState, TypeMark, type TypeKey } from './parts';

export { fromHubMedia, fmtLength, MediaSpread, type Frame, type HxMedia, type MediaState, type Shape } from './media-base';
export { MediaFrame } from './MediaFrame';
export { Thumb } from './Thumb';

/* ---------- Post card (framed) ---------- */
export function PostCard({ media, shape, type, typeLabel, time, title, state, hint, href }: {
  media: HxMedia;
  shape: Shape;
  type: TypeKey;
  typeLabel: string;
  time: string;
  title: string;
  state?: { state: BadgeState; label: string };
  /** Shown when there is no state, e.g. "Make it builds this card." */
  hint?: string;
  href?: string;
}) {
  return (
    <article className="hx-card">
      <MediaFrame media={media} shape={shape} title={title} href={href} />
      <div className="hx-card__meta">
        <TypeMark type={type} label={typeLabel} />
        <span className="hx-card__time">{time}</span>
        <span className="hx-card__title">{title}</span>
        {state ? <Badge state={state.state}>{state.label}</Badge> : hint ? <span className="hx-card__hint">{hint}</span> : null}
      </div>
    </article>
  );
}
