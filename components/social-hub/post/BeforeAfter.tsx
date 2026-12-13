'use client';

import { Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/Button';
import { img } from '@/components/ui/media-base';
import { Segmented } from '@/components/ui/Segmented';
import { beforeAfterPlan, type BeforeAfterSlide } from '@/lib/revisions/box-state';

const MARK: Record<NonNullable<BeforeAfterSlide['mark']>, string> = { changed: 'Changed', new: 'New', removed: 'Removed' };

type Listen = 'off' | 'before' | 'after';
const LISTEN: Array<{ value: Listen; label: string }> = [
  { value: 'off', label: 'Muted' },
  { value: 'before', label: 'Hear before' },
  { value: 'after', label: 'Hear after' },
];

/**
 * Before | After for a finished revision: a post that is one video shows two players that start together, with one
 * of them heard at a time (a music or voice change is judged by ear, and two soundtracks at once can't be); any
 * other post shows every frame in order, a clip as a player, with the changed ones marked. Files come from the
 * message's snapshot and its after-render file list. Nothing here fetches; the browser loads only what is on screen.
 */
export function BeforeAfter({ before, after, label = 'post' }: { before: readonly string[]; after: readonly string[]; label?: string }) {
  const plan = beforeAfterPlan(before, after);
  const left = useRef<HTMLVideoElement>(null);
  const right = useRef<HTMLVideoElement>(null);
  const [listen, setListen] = useState<Listen>('off');
  useEffect(() => {
    if (left.current) left.current.muted = listen !== 'before';
    if (right.current) right.current.muted = listen !== 'after';
  }, [listen]);
  if (plan.mode === 'none') return null;

  if (plan.mode === 'video') {
    const playBoth = () => {
      for (const v of [left.current, right.current]) {
        if (!v) continue;
        v.currentTime = 0;
        void v.play().catch(() => undefined);
      }
    };
    return (
      <figure className="sh-ba" aria-label={`Before and after: ${label}`}>
        <div className="sh-ba__cols">
          <div className="sh-ba__col">
            <figcaption className="sh-ba__head">Before</figcaption>
            {plan.before ? <video ref={left} className="sh-ba__video" src={plan.before} controls muted playsInline preload="metadata" /> : <p className="sh-ba__none">No video before.</p>}
          </div>
          <div className="sh-ba__col">
            <figcaption className="sh-ba__head">After</figcaption>
            {plan.after ? <video ref={right} className="sh-ba__video" src={plan.after} controls muted playsInline preload="metadata" /> : <p className="sh-ba__none">No video after.</p>}
          </div>
        </div>
        {plan.before && plan.after ? (
          <div className="sh-ba__controls">
            <Button variant="ghost" size="sm" icon={Play} onClick={playBoth}>Play both from the start</Button>
            <Segmented label="Sound" options={LISTEN} value={listen} onChange={setListen} />
          </div>
        ) : null}
      </figure>
    );
  }

  const column = (name: 'Before' | 'After', slides: BeforeAfterSlide[]) => (
    <div className="sh-ba__col">
      <figcaption className="sh-ba__head">{name}</figcaption>
      <ol className="sh-ba__slides" aria-label={`${name}, frames in order`}>
        {slides.map((s) => (
          <li key={`${s.n}:${s.src}`} className="sh-ba__slide" data-mark={s.mark ?? undefined}>
            <span className="sh-ba__frame">
              {s.video ? (
                <video src={s.src} poster={s.poster} controls muted playsInline preload="none" aria-label={`${name}, frame ${s.n} (a clip)`} />
              ) : (
                img(s.src, false, `${name}, frame ${s.n}`)
              )}
            </span>
            <span className="sh-ba__cap">
              {s.n}
              {s.mark ? <span className="sh-ba__mark">{MARK[s.mark]}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <figure className="sh-ba" aria-label={`Before and after: ${label}`}>
      <div className="sh-ba__cols">
        {column('Before', plan.before)}
        {column('After', plan.after)}
      </div>
    </figure>
  );
}
