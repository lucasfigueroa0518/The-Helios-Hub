import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * One shared hover card (also on keyboard focus): above the element, centered, clamped to the viewport; below it when
 * there's no room above. Hides on scroll and Escape. Used by the night rows and the readiness tiles.
 */
export function useHoverCard<T>(width: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ data: T; el: HTMLElement; on: boolean } | null>(null);
  // Keep the last card's content while it hides.
  const hide = useCallback(() => setActive((a) => (a && a.on ? { ...a, on: false } : a)), []);
  const show = useCallback((data: T, el: HTMLElement) => setActive({ data, el, on: true }), []);

  useLayoutEffect(() => {
    const tip = ref.current;
    if (!tip || !active?.on) return;
    const r = active.el.getBoundingClientRect();
    const x = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
    const above = r.top - tip.offsetHeight - 10;
    tip.style.left = `${x}px`;
    tip.style.top = `${above < 8 ? r.bottom + 10 : above}px`;
  }, [active, width]);

  const on = Boolean(active?.on);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('scroll', hide, { passive: true, capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [on, hide]);

  return { ref, active, on, show, hide };
}
