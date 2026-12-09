/**
 * The media parts with no behaviour of their own: the model, the ghost title (before media exists) and the opened
 * post's spread (every slide side by side). No 'use client', so a server component draws them without shipping JS.
 * The interactive parts (MediaFrame, Thumb, PostCard) are in media.tsx, which re-exports these.
 */
import { CircleAlert, CircleDashed, LoaderCircle, type LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';

import type { HubMedia } from '@/lib/social-hub/types';

export type Frame = { src: string | null; label?: string; video?: string | null; remote?: boolean };
export type MediaState = 'idle' | 'making' | 'failed';
export type HxMedia =
  | { kind: 'video'; src: string | null; poster?: string | null; durationSec?: number | null }
  | { kind: 'series'; frames: Frame[] }
  | { kind: 'image'; src: string | null; remote?: boolean }
  | { kind: 'none'; state: MediaState };
/** 'tall' is 9:16 (reels, stories); 'feed' is 4:5 (carousels, images). */
export type Shape = 'tall' | 'feed';

/** The hub's media model → this one. `making` comes from the post's status. */
export function fromHubMedia(m: HubMedia, opts: { making?: boolean; failed?: boolean } = {}): HxMedia {
  const none: HxMedia = { kind: 'none', state: opts.failed ? 'failed' : opts.making ? 'making' : 'idle' };
  if (m.kind === 'video') return m.src || m.poster ? { kind: 'video', src: m.src, poster: m.poster ?? null } : none;
  if (m.kind === 'slides') {
    const frames = m.slides.map((s) => ({ src: s.src ?? s.photo, label: s.headline ?? undefined, remote: !s.src && !!s.photo }));
    return frames.some((f) => f.src) ? { kind: 'series', frames } : none;
  }
  if (m.kind === 'frames') return m.frames.length ? { kind: 'series', frames: m.frames.map((f) => ({ src: f.src, label: f.label, video: f.video ?? null })) } : none;
  return none;
}

export const fmtLength = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
export const img = (src: string | null, remote?: boolean, alt = '') =>
  // eslint-disable-next-line @next/next/no-img-element
  src ? <img src={src} alt={alt} loading="lazy" decoding="async" {...(remote ? { referrerPolicy: 'no-referrer' as const } : {})} /> : null;

export const GHOST: Record<MediaState, { icon: LucideIcon; label: string }> = {
  idle: { icon: CircleDashed, label: 'Not made yet' },
  making: { icon: LoaderCircle, label: 'Making' },
  failed: { icon: CircleAlert, label: 'Failed' },
};

/** `label` replaces the state's word in the pill ("Not made", a run's miss). */
export function Ghost({ state, title, label }: { state: MediaState; title?: string; label?: string }) {
  const g = GHOST[state];
  return (
    <span className={`hx-ghost hx-ghost--${state}`}>
      <span className="hx-ghost__title">{title}</span>
      <span className="hx-ghost__state"><g.icon className={state === 'making' ? 'hx-spin' : undefined} aria-hidden="true" />{label ?? g.label}</span>
    </span>
  );
}

/* ---------- Opened post (side by side) ---------- */
/** `ghostLabel`: the pill's word when there is no media and nothing is making it (a made post with none stored: "No preview"). */
export function MediaSpread({ media, shape, title, height = 420, ghostLabel }: { media: HxMedia; shape: Shape; title: string; height?: number; ghostLabel?: string }) {
  const style = { '--hx-spread-h': `${height}px` } as CSSProperties;
  const cls = shape === 'feed' ? 'hx-spread hx-spread--feed' : 'hx-spread';
  if (media.kind === 'series') {
    return (
      <ol className={cls} style={style} aria-label={`${title}, ${media.frames.length} slides`}>
        {media.frames.map((f, n) => (
          <li key={`${n}-${f.src}`} className="hx-spread__item">
            {f.video ? <video src={f.video} poster={f.src ?? undefined} muted loop playsInline controls preload="metadata" aria-label={f.label} /> : img(f.src, f.remote, f.label ?? '')}
            {f.label ? <span className="hx-spread__cap">{f.label}</span> : null}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <div className={cls} style={style}>
      <div className="hx-spread__item">
        {media.kind === 'video' && media.src ? <video src={media.src} poster={media.poster ?? undefined} controls playsInline preload="none" aria-label={`${title}, video`} />
          : media.kind === 'none' ? <Ghost state={media.state} title={title} label={media.state === 'idle' ? ghostLabel : undefined} />
          : img(media.kind === 'video' ? media.poster ?? null : media.src, media.kind === 'image' ? media.remote : false, title)}
      </div>
    </div>
  );
}
