'use client';

/**
 * One media language for every list, card and post page (DECISIONS.md 3–8).
 * Thumb: length and stack. PostCard: framed. MediaFrame: length pill, dots with
 * arrows on hover, plays muted on hover. MediaSpread: every slide side by side.
 * Before media exists: the title, faint, with the state in a pill and a sheen while making.
 * Behaviour matches components/social-hub/content/CardMedia.tsx; nothing is added.
 */
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, CircleAlert, CircleDashed, LoaderCircle, Play, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import type { HubMedia } from '@/lib/social-hub/types';

import { Badge, type BadgeState, TypeMark, type TypeKey } from './parts';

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
const touchOnly = () => typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches;
const img = (src: string | null, remote?: boolean, alt = '') =>
  // eslint-disable-next-line @next/next/no-img-element
  src ? <img src={src} alt={alt} loading="lazy" decoding="async" {...(remote ? { referrerPolicy: 'no-referrer' as const } : {})} /> : null;

const GHOST: Record<MediaState, { icon: typeof Play; label: string }> = {
  idle: { icon: CircleDashed, label: 'Not made yet' },
  making: { icon: LoaderCircle, label: 'Making' },
  failed: { icon: CircleAlert, label: 'Failed' },
};

function Ghost({ state, title }: { state: MediaState; title?: string }) {
  const g = GHOST[state];
  return (
    <span className={clsx('hx-ghost', `hx-ghost--${state}`)}>
      <span className="hx-ghost__title">{title}</span>
      <span className="hx-ghost__state"><g.icon className={state === 'making' ? 'hx-spin' : undefined} aria-hidden="true" />{g.label}</span>
    </span>
  );
}

function Open({ href, children }: { href?: string; children: ReactNode }) {
  return href ? <Link href={href} className="hx-media__open" tabIndex={-1} aria-hidden="true">{children}</Link> : <span className="hx-media__open">{children}</span>;
}

/* ---------- Media frame (cards) ---------- */
export function MediaFrame({ media, shape, title, href, className, 'data-state': forced }: {
  media: HxMedia;
  shape: Shape;
  /** Shown faintly while there is no media. */
  title?: string;
  href?: string;
  className?: string;
  'data-state'?: string;
}) {
  const cls = clsx('hx-media', shape === 'feed' && 'hx-media--feed', media.kind === 'none' && 'hx-media--none', className);
  if (media.kind === 'video' && media.src) return <VideoFrame media={media} src={media.src} className={cls} href={href} forced={forced} />;
  if (media.kind === 'series' && media.frames.length > 1) return <SeriesFrame frames={media.frames} className={cls} href={href} forced={forced} />;
  const still = media.kind === 'video' ? media.poster ?? null : media.kind === 'image' ? media.src : media.kind === 'series' ? media.frames[0]?.src ?? null : null;
  return (
    <div className={cls} data-state={forced}>
      <Open href={href}>{media.kind === 'none' ? <Ghost state={media.state} title={title} /> : img(still)}</Open>
      {media.kind === 'video' ? <Length sec={media.durationSec} /> : null}
    </div>
  );
}

function Length({ sec }: { sec?: number | null }) {
  return <span className="hx-media__len"><Play aria-hidden="true" />{sec ? fmtLength(sec) : null}</span>;
}

function VideoFrame({ media, src, className, href, forced }: { media: Extract<HxMedia, { kind: 'video' }>; src: string; className: string; href?: string; forced?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [len, setLen] = useState<number | null>(media.durationSec ?? null);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  // Metadata can load before hydration attaches onLoadedMetadata; read it once on mount too.
  useEffect(() => {
    const v = ref.current;
    if (!len && v && v.readyState >= 1 && Number.isFinite(v.duration)) setLen(v.duration);
  }, [len]);
  const play = () => void ref.current?.play().catch(() => undefined);
  const stop = () => {
    const v = ref.current;
    if (!v) return;
    v.pause();
    v.currentTime = 0;
    setMuted(true);
  };
  return (
    <div
      className={className}
      data-state={forced}
      onMouseEnter={() => { if (!touchOnly()) play(); }}
      onMouseLeave={() => { if (!touchOnly()) stop(); }}
      onClickCapture={(e) => {
        if (!touchOnly() || (e.target as HTMLElement).closest('button')) return;
        e.preventDefault();
        const v = ref.current;
        if (v) (v.paused ? play() : v.pause());
      }}
    >
      <Open href={href}>
        <video ref={ref} src={media.poster ? src : `${src}#t=0.5`} poster={media.poster ?? undefined} muted playsInline loop preload="metadata"
          onLoadedMetadata={(e) => { if (!len && Number.isFinite(e.currentTarget.duration)) setLen(e.currentTarget.duration); }} />
      </Open>
      <button type="button" className="hx-media__sound" aria-label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted((m) => !m)}>
        {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      </button>
      <Length sec={len} />
    </div>
  );
}

function SeriesFrame({ frames, className, href, forced }: { frames: Frame[]; className: string; href?: string; forced?: string }) {
  const [i, setI] = useState(0);
  const start = useRef<number | null>(null);
  const go = (d: number) => setI((n) => Math.min(frames.length - 1, Math.max(0, n + d)));
  return (
    <div
      className={className}
      data-state={forced}
      onTouchStart={(e) => { start.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => {
        const s = start.current;
        start.current = null;
        const end = e.changedTouches[0]?.clientX;
        if (s != null && end != null && Math.abs(end - s) > 40) go(end < s ? 1 : -1);
      }}
    >
      <Open href={href}>
        {/* One strip that slides over; a slide loads once it is at most one step ahead. */}
        <span className="hx-media__track" style={{ transform: `translateX(-${i * 100}%)` }}>
          {frames.map((f, n) => <span key={`${n}-${f.src}`}>{img(n <= i + 1 ? f.src : null, f.remote)}</span>)}
        </span>
      </Open>
      {i > 0 ? <button type="button" className="hx-media__arrow hx-media__arrow--prev" aria-label="Previous slide" onClick={() => go(-1)}><ChevronLeft aria-hidden="true" /></button> : null}
      {i < frames.length - 1 ? <button type="button" className="hx-media__arrow hx-media__arrow--next" aria-label="Next slide" onClick={() => go(1)}><ChevronRight aria-hidden="true" /></button> : null}
      <span className="hx-media__dots" aria-hidden="true">{frames.map((f, n) => <i key={`${n}-${f.src}`} className={n === i ? 'is-on' : undefined} />)}</span>
    </div>
  );
}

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

/* ---------- Opened post (side by side) ---------- */
export function MediaSpread({ media, shape, title, height = 420 }: { media: HxMedia; shape: Shape; title: string; height?: number }) {
  const style = { '--hx-spread-h': `${height}px` } as CSSProperties;
  const cls = clsx('hx-spread', shape === 'feed' && 'hx-spread--feed');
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
          : media.kind === 'none' ? <Ghost state={media.state} title={title} />
          : img(media.kind === 'video' ? media.poster ?? null : media.src, media.kind === 'image' ? media.remote : false, title)}
      </div>
    </div>
  );
}
