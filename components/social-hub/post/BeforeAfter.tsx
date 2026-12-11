'use client';

import { Play } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '@/components/ui/Button';
import { img } from '@/components/ui/media-base';
import { beforeAfterPlan, type BeforeAfterSlide } from '@/lib/revisions/box-state';

const MARK: Record<NonNullable<BeforeAfterSlide['mark']>, string> = { changed: 'Changed', new: 'New', removed: 'Removed' };

/**
 * Before | After for a finished revision: slide posts show every slide in order with the changed ones
 * marked; videos show two players that start together. Files come from the message's snapshot and
 * its after-render file list. Nothing here fetches; the browser loads only what is on screen.
 */
export function BeforeAfter({ before, after, label = 'post' }: { before: readonly string[]; after: readonly string[]; label?: string }) {
  const plan = beforeAfterPlan(before, after);
  const left = useRef<HTMLVideoElement>(null);
  const right = useRef<HTMLVideoElement>(null);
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
        {plan.before && plan.after ? <Button variant="ghost" size="sm" icon={Play} onClick={playBoth}>Play both from the start</Button> : null}
      </figure>
    );
  }

  const column = (name: 'Before' | 'After', slides: BeforeAfterSlide[]) => (
    <div className="sh-ba__col">
      <figcaption className="sh-ba__head">{name}</figcaption>
      <ol className="sh-ba__slides" aria-label={`${name}, slides in order`}>
        {slides.map((s) => (
          <li key={`${s.n}:${s.src}`} className="sh-ba__slide" data-mark={s.mark ?? undefined}>
            <span className="sh-ba__frame">{img(s.src, false, `${name}, slide ${s.n}`)}</span>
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
