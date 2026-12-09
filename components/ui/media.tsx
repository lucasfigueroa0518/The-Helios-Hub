'use client';

/**
 * One media language for every list, card and post page (DECISIONS.md 3–8).
 * Thumb: length and stack. PostCard: framed. MediaFrame: length pill, dots with
 * arrows on hover, plays muted on hover. MediaSpread: every slide side by side.
 * Before media exists: the title, faint, with the state in a pill and a sheen while making.
 * Behaviour matches components/social-hub/content/CardMedia.tsx; nothing is added.
 */
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Play, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { fmtLength, Ghost, GHOST, img, type Frame, type HxMedia, type Shape } from './media-base';
import { Badge, type BadgeState, TypeMark, type TypeKey } from './parts';

export { fromHubMedia, fmtLength, MediaSpread, type Frame, type HxMedia, type MediaState, type Shape } from './media-base';

const touchOnly = () => typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches;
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
