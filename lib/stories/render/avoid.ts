/**
 * Text keeps off the photo's subject (RA-28). A text stack marked `data-avoid` (the subject in frame pixels, JSON
 * {top, bottom, left, right}) and `data-band` ("top,bottom": the band it may use) is moved, after the text fit, into
 * the empty space above or below the subject:
 *
 *   clear    its blocks share no column with the subject: it stays where the slide put it
 *   whole    it fits in one empty band: the slide's own side (`data-prefer`, top or bottom) when that fits, else the other
 *   split    `data-split` stacks only: the first block above the subject and the rest below. `data-split="1,2"` lists the
 *            head sizes to try in order (the first block alone, then the first two); empty means 1
 *   optional a stack that fits none of those sheds its `data-optional` children (the web game's call to action) and
 *            tries again, so an extra line never pushes the stack onto the subject
 *   least    nothing fits: the side with more room (the intake check makes this rare: layout.ts hasRoom)
 *
 * Self-contained on purpose (no imports, no closures): the renderer passes its source into headless Chromium, as it
 * does text-fit.ts. Offsets, not screen rectangles, so a scaled preview places it the same.
 */
export type AvoidResult = { placed: 'clear' | 'top' | 'bottom' | 'split' | 'least'; overlapPx: number; dropped?: number };

export function avoidSubject(root: ParentNode): AvoidResult[] {
  const PAD = 24;
  const out: AvoidResult[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-avoid]'))) {
    const s = JSON.parse(el.dataset.avoid ?? '{}') as { top: number; bottom: number; left: number; right: number };
    const [bandTop, bandBottom] = (el.dataset.band ?? '').split(',').map(Number) as [number, number];
    const frame = el.offsetParent as HTMLElement | null;
    if (!frame || ![s.top, s.bottom, s.left, s.right, bandTop, bandBottom].every(Number.isFinite)) continue;
    const frameH = frame.offsetHeight;
    const above = s.top - PAD - bandTop;
    const below = bandBottom - (s.bottom + PAD);
    const atTop = () => {
      el.style.top = `${bandTop}px`;
      el.style.bottom = 'auto';
    };
    const atBottom = () => {
      el.style.top = 'auto';
      el.style.bottom = `${frameH - bandBottom}px`;
    };
    const prefer = el.dataset.prefer === 'bottom' ? 'bottom' : 'top';
    const heads = (el.dataset.split ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const place = (): AvoidResult['placed'] | null => {
      const kids = (Array.from(el.children) as HTMLElement[]).filter((k) => k.style.display !== 'none');
      const crosses = kids.some((k) => el.offsetLeft + k.offsetLeft < s.right && s.left < el.offsetLeft + k.offsetLeft + k.offsetWidth);
      if (!crosses) return 'clear';
      const h = el.offsetHeight;
      const fitsTop = h <= above;
      const fitsBottom = h <= below;
      if (fitsTop && (prefer === 'top' || !fitsBottom)) {
        atTop();
        return 'top';
      }
      if (fitsBottom) {
        atBottom();
        return 'bottom';
      }
      if (el.dataset.split !== undefined && kids.length > 1) {
        const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
        for (const k of heads.length ? heads : [1]) {
          if (k >= kids.length) continue;
          const headH = kids.slice(0, k).reduce((sum, c) => sum + c.offsetHeight, 0) + gap * (k - 1);
          const restH = h - headH - gap;
          if (headH <= above && restH <= below) {
            el.style.top = `${bandTop}px`;
            el.style.bottom = `${frameH - bandBottom}px`;
            el.style.justifyContent = 'flex-start';
            kids[k]!.style.marginTop = 'auto';
            return 'split';
          }
        }
      }
      return null;
    };
    let placed = place();
    let dropped = 0;
    if (!placed) {
      const optional = (Array.from(el.children) as HTMLElement[]).filter((k) => k.dataset.optional !== undefined);
      if (optional.length) {
        for (const o of optional) o.style.display = 'none';
        dropped = optional.length;
        placed = place();
      }
    }
    if (placed) {
      out.push({ placed, overlapPx: 0, ...(dropped ? { dropped } : {}) });
      continue;
    }
    if (above >= below) atTop();
    else atBottom();
    out.push({ placed: 'least', overlapPx: Math.round(el.offsetHeight - Math.max(0, above, below)), ...(dropped ? { dropped } : {}) });
  }
  return out;
}
