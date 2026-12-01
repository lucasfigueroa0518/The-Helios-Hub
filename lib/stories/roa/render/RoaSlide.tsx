import { readFileSync } from 'node:fs';
import path from 'node:path';

import { FRAME_H, SAFE_BOTTOM, SAFE_TOP } from '@/lib/stories/render/types';
import type { RoaQuestionData, RoaRevealData, SubjectRect } from '@/lib/stories/roa/types';

/**
 * One Real or AI? slide, 1080×1920, a still JPEG through the Stories renderer (CONTRACT §4 Owner B, RA-8, RA-12):
 * the Instagram story-editor look (highlight boxes), set in the Helios pair shared with "Are you smarter than AI?"
 * (RA-25: Pragmatica Extended for the question and the verdict, Roboto for the rest). roa.css owns every rule.
 * Everything level, all type inside the safe band.
 *
 *   question  the photo full-bleed, not dimmed, and "Real or AI?" in Classic text (R6). Nothing else.
 *   reveal    the same photo slightly dimmed; "REAL" in a white highlight box or "AI" in an orange one, at the top, with
 *             the proof (the credit) small under it. Nothing else (Lucas 2026-12-01: the Story's job is to send people
 *             to the game, so the prompt / effort / camera payoff is no longer drawn; the game's own reveal keeps it).
 *             No tells and no pen circle.
 *             a set's last reveal also carries the web game's call to action (`cta`, the "Challenge" design Lucas picked
 *             2026-12-01) at the bottom, over a dark fade: "Think you'd get all 5?" in white boxes, the site's Real or AI?
 *             mark (a blue REAL card and a sunset AI card) with the wordmark, and an orange pill with the CTA and a 🔗
 *             (drawn, so it needs no emoji font on the worker). Code places it from the subject (ctaLayout): when the
 *             space is short the dare goes first, then the mark; the pill always stays.
 *
 * Text never covers the subject (RA-28): with a `subject` (layout.ts), each stack carries `data-avoid` and the renderer
 * moves it into the empty space (lib/stories/render/avoid.ts). The question and the verdict prefer the top, the call to
 * action the bottom.
 *
 * Every element carries `data-el` (the tests count them). Every text leaf is `.tv-text` with `data-ink` (the contrast
 * check reads them). Text regions carry `data-fit-min` (the renderer's text fit) and `data-safe` (its safe-zone check).
 */
export const QUESTION_LABEL = 'Real or AI?';
export const VERDICT: Record<RoaRevealData['truth'], string> = { real: 'REAL', ai: 'AI' };
/** What each slide may show, in order. */
export const QUESTION_ELEMENTS = ['photo', 'label'] as const;
export const REVEAL_ELEMENTS = ['photo', 'verdict', 'proof', 'dare', 'brand', 'cta'] as const;
/** The dare above the call to action (the "Challenge" design). */
export const DARE = ['Think you’d', 'get all 5?'] as const;
/** The reveal's dim: "slightly", so the photo still reads. */
export const REVEAL_DIM = 0.3;
/** The text column (the same gutters as AI Trivia), and the band it stays inside. */
const GUTTER = 72;
const BAND_TOP = SAFE_TOP + 12;
const BAND_BOTTOM = FRAME_H - SAFE_BOTTOM - 12;
/**
 * With the call to action, code places both stacks from the subject (no guessing in the renderer): heights are set a
 * little high on purpose (a two-line proof, the dare on two lines) so the stacks can never meet.
 */
const PAD = 24;
const GAP = 30;
const VERDICT_H = 300;
export const CTA_H = { full: 560, brand: 300, pill: 130 } as const;
export type CtaFit = keyof typeof CTA_H;
export type CtaLayout = { verdictTop: number; cta: CtaFit; ctaBottom: number };

/**
 * Where the verdict goes and how much of the call to action fits. The verdict sits at the top when there is room above
 * the subject, else just below it; the CTA always sits at the bottom of the band, as much of it as the space left holds
 * (the dare, the mark and the pill; the mark and the pill; the pill alone). With no subject: verdict top, all of the CTA.
 */
export function ctaLayout(subject: SubjectRect | undefined): CtaLayout {
  const ctaBottom = FRAME_H - BAND_BOTTOM;
  if (!subject) return { verdictTop: BAND_TOP, cta: 'full', ctaBottom };
  const above = subject.top - PAD - BAND_TOP;
  const below = BAND_BOTTOM - (subject.bottom + PAD);
  const fit = (room: number): CtaFit => (room >= CTA_H.full ? 'full' : room >= CTA_H.brand ? 'brand' : 'pill');
  // Room above the subject for the verdict: it stays on top.
  if (above >= VERDICT_H) return { verdictTop: BAND_TOP, cta: fit(below), ctaBottom };
  if (below >= VERDICT_H + GAP + CTA_H.pill) return { verdictTop: subject.bottom + PAD, cta: fit(below - VERDICT_H - GAP), ctaBottom };
  // No room anywhere (the intake check makes this rare): the verdict on top, the pill alone.
  return { verdictTop: BAND_TOP, cta: 'pill', ctaBottom };
}

export type RoaSlideData = RoaQuestionData | RoaRevealData;

/* ── The styles: roa.css, read once ─────────────────────────────── */

let cssCache: string | null = null;

export function roaCss(): string {
  if (cssCache) return cssCache;
  cssCache = readFileSync(path.join(process.cwd(), 'lib/stories/roa/render/roa.css'), 'utf8');
  return cssCache;
}

/* ── The slide ──────────────────────────────────────────────────── */

function Photo({ data, dim }: { data: RoaSlideData; dim: number }) {
  const focus = data.photo.focus ?? { x: 0.5, y: 0.5 };
  const pos = `${Math.round(focus.x * 100)}% ${Math.round(focus.y * 100)}%`;
  return (
    <div className="tv-bg rs-photo" data-el="photo" data-decor="true">
      <img src={data.photo.src} alt="" style={{ objectPosition: pos }} />
      {dim > 0 ? <div className="tv-dim" style={{ background: `rgba(6,6,8,${dim})` }} /> : null}
    </div>
  );
}

/** The renderer's cue to keep this stack off the subject (RA-28); nothing when the subject is unknown. */
function avoid(subject: SubjectRect | undefined, prefer: 'top' | 'bottom', split: boolean | string = false, band: [number, number] = [BAND_TOP, BAND_BOTTOM]): Record<string, string> {
  if (!subject) return {};
  return { 'data-avoid': JSON.stringify(subject), 'data-band': `${band[0]},${band[1]}`, 'data-prefer': prefer, ...(split !== false ? { 'data-split': split === true ? '' : split } : {}) };
}

function Question({ data }: { data: RoaQuestionData }) {
  return (
    <>
      <Photo data={data} dim={0} />
      <div className="rs-stack" style={{ top: BAND_TOP, left: GUTTER, right: GUTTER }} {...avoid(data.subject, 'top')}>
        <div className="tv-line rs-label" data-el="label" data-safe="true" data-fit-min={64}>
          <span className="tv-hl tv-box--soft tv-text" data-ink="#FFFFFF">
            {QUESTION_LABEL}
          </span>
        </div>
      </div>
    </>
  );
}

/** The site's Real or AI? mark (FreeToolsPopup): a blue REAL card and a sunset AI card, tilted. Decoration only. */
function Mark() {
  return (
    <span className="rs-mark" aria-hidden="true">
      <span className="rs-mcard rs-mcard--real"><b>REAL</b></span>
      <span className="rs-mcard rs-mcard--ai"><b>AI</b></span>
    </span>
  );
}

/** 🔗, drawn: two linked chain links. The worker's Chromium has no emoji font, so a typed emoji would be a box. */
function LinkEmoji() {
  return (
    <span className="rs-link" aria-hidden="true">
      <svg viewBox="0 0 64 64" width="100%" height="100%">
        <defs>
          <linearGradient id="rs-link-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#E9EEF3" />
            <stop offset="1" stopColor="#7C8A97" />
          </linearGradient>
        </defs>
        <g transform="rotate(-45 32 32)" fill="none" strokeLinecap="round">
          <rect x="2" y="20" width="34" height="24" rx="12" stroke="#2F3A45" strokeWidth="12" />
          <rect x="2" y="20" width="34" height="24" rx="12" stroke="url(#rs-link-g)" strokeWidth="6.5" />
          <rect x="28" y="20" width="34" height="24" rx="12" stroke="#2F3A45" strokeWidth="12" />
          <rect x="28" y="20" width="34" height="24" rx="12" stroke="url(#rs-link-g)" strokeWidth="6.5" />
          <path d="M 36 20 A 12 12 0 0 1 36 44" stroke="#2F3A45" strokeWidth="12" />
          <path d="M 36 20 A 12 12 0 0 1 36 44" stroke="url(#rs-link-g)" strokeWidth="6.5" />
        </g>
      </svg>
    </span>
  );
}

function Reveal({ data }: { data: RoaRevealData }) {
  const cta = data.cta?.trim();
  const at = cta ? ctaLayout(data.subject) : null;
  return (
    <>
      <Photo data={data} dim={REVEAL_DIM} />
      {cta ? <div className="rs-fade" data-decor="true" /> : null}
      <div className="rs-stack" style={{ top: at ? at.verdictTop : BAND_TOP, left: GUTTER, right: GUTTER }} {...(at ? {} : avoid(data.subject, 'top'))}>
        <div className="tv-line rs-verdict" data-el="verdict" data-safe="true" data-fit-min={96}>
          <span className={`tv-hl ${data.truth === 'real' ? 'tv-box--white' : 'tv-box--orange'} tv-text`} data-ink={data.truth === 'real' ? '#000000' : '#FFFFFF'}>
            {VERDICT[data.truth]}
          </span>
        </div>
        <div className="tv-line rs-proof" data-el="proof" data-safe="true" data-fit-min={26}>
          <span className="tv-hl tv-box--soft tv-text" data-ink="#FFFFFF">
            {data.proof}
          </span>
        </div>
      </div>
      {cta && at ? (
        <div className="rs-stack rs-stack--bottom rs-game" style={{ bottom: at.ctaBottom, left: GUTTER, right: GUTTER }}>
          {at.cta === 'full' ? (
            <div className="tv-line rs-dare" data-el="dare" data-safe="true" data-fit-min={56}>
              <span className="tv-hl tv-box--white tv-text" data-ink="#000000">
                {DARE[0]}
                <br />
                {DARE[1]}
              </span>
            </div>
          ) : null}
          {at.cta !== 'pill' ? (
            <div className="rs-brand" data-el="brand" data-safe="true">
              <Mark />
              <span className="rs-word tv-text" data-ink="#FFFFFF">Real or <em>AI?</em></span>
            </div>
          ) : null}
          <div className="tv-line rs-cta" data-el="cta" data-safe="true" data-fit-min={34}>
            <span className="rs-pill tv-text" data-ink="#FFFFFF">
              {cta}
              <LinkEmoji />
            </span>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function RoaSlide({ data }: { data: RoaSlideData }) {
  const reveal = data.role === 'roa_reveal';
  return (
    <div className={`st-frame rs-frame ${reveal ? 'rs--reveal' : 'rs--question'}`} data-role={data.role} data-round={data.round}>
      <style dangerouslySetInnerHTML={{ __html: roaCss() }} />
      {reveal ? <Reveal data={data} /> : <Question data={data} />}
    </div>
  );
}
