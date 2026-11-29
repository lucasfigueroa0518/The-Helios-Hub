// The close (EX3-95, narrated since 2026-11-28): the last frame, built by code, never by a worker.
// A white screen; the Helios logo, on the brand's warm halo,
// animates in and "AI 101" writes itself beneath it in the kit's print handwriting, the two centred on
// the screen together. The reel's call to action (one line of cta-bank.js, picked by code) is only
// said: the voice says it and the captions show it, never written on the graphic (Lucas, 2026-11-29).
// Its timing and sounds are close-timing.js's CLOSE and CLOSE_EVENTS.
//
// A project's close module is written by code (frames.mjs writeClose) with the job's line baked in:
//   import { closeFrame } from '../kit/close.js';
//   export default closeFrame("<the line>");

import { T, el, g, scope, handwrite, handwriteWidth } from './draw.js';
import { GROUNDS } from './core.js';
import { seg, E } from './motion.js';
import { CLOSE } from './close-timing.js';
import { CTA_BANK } from './cta-bank.js';

export const GROUND = 'white';
/** The words under the logo. */
export const WORDMARK = 'AI 101';
/** The wordmark's width on screen, and the gap between the logo and its cap line. */
const WORD_W = 640;
const GAP = 70;
/** The wordmark's cap height. */
export const WORD_SIZE = Math.min(84, WORD_W / Math.max(1, handwriteWidth(WORDMARK, 1)));
/** The logo, about 40% of the screen wide. The logo and the wordmark together (top of the logo to
 *  the bottom of the wordmark's ink) are centred on the screen (Lucas, 2026-10-13), below the
 *  caption band, so the call to action's captions sit on clear white above them. */
const LOGO_W = 440;
/** Helios-logo.png's transparent margin above the circle, as a share of its width (measured). */
const LOGO_PAD = 0.0205;
/** Half the pen line below a baseline (handwrite's stroke, weight 1.25), for a cap height. */
const inkBelow = (size) => (size * 0.08 * 1.25) / 2;

/** Where everything sits: the logo { cx, cy, w } and the wordmark's baseline, centred together. */
export function closeLayout() {
  const blockH = LOGO_W * (1 - LOGO_PAD) + GAP + WORD_SIZE + inkBelow(WORD_SIZE);
  const top = 960 - blockH / 2;
  const logo = { cx: 540, cy: top - LOGO_W * LOGO_PAD + LOGO_W / 2, w: LOGO_W };
  const wordBaseline = top + LOGO_W * (1 - LOGO_PAD) + GAP + WORD_SIZE;
  return { logo, wordBaseline, blockTop: top, blockH };
}

const DEFAULT = closeLayout();
/** The logo { cx, cy, w }. */
export const LOGO = DEFAULT.logo;
/** The wordmark's baseline. */
export const WORD_BASELINE = DEFAULT.wordBaseline;

/** The halo's outer radius, as a multiple of the circle's. */
export const HALO_R = 1.32;
/**
 * The brand's halo (helios-design-system: "a halo around the whole mark is fine"): a warm sun glow
 * that starts at the circle's edge and fades out. The mark's white HELIOS runs to the circle's edge,
 * so on the white close its H and S read as cut (jobs 87/88, 2026-11-24); on the halo they read whole.
 * Drawn behind the mark, never over it.
 */
export function halo(cx, cy, w) {
  const r = (w / 2) * HALO_R;
  const edge = 1 / HALO_R; // where the circle ends, as a share of the halo's radius
  const stops = [[0, 0.5], [edge * 0.97, 0.5], [edge, 0.45], [edge + (1 - edge) * 0.45, 0.18], [1, 0]]
    .map(([o, op]) => el('stop', { offset: o.toFixed(3), 'stop-color': T.orange, 'stop-opacity': op })).join('');
  return el('defs', {}, el('radialGradient', { id: 'f08-halo', cx: '50%', cy: '50%', r: '50%' }, stops)) + el('circle', { 'data-role': 'halo', cx, cy, r: r.toFixed(1), fill: 'url(#f08-halo)' });
}

/** The close's white comes up from the ground of the frame before it over these seconds (with the
 *  logo), so the cut never pops from paper to pure white. */
export const GROUND_RAMP = 0.4;

/** The close for a reel whose voice says the call to action `line` (a cta-bank.js line; kept on the
 *  frame as `cta`, never drawn). `from` is the ground of the frame before it (paper unless said). */
export function closeFrame(line = CTA_BANK[0], { from = 'paper' } = {}) {
  const fromFill = (GROUNDS[from] ?? GROUNDS.paper).fill;
  const L = closeLayout();
  return {
    ground: GROUND,
    shots: [],
    cta: line,
    draw(t) {
      scope('f08-', GROUND);
      const [in0, in1] = CLOSE.logoIn;
      const u = seg(t, in0, in1, E.spring);
      const s = 0.55 + 0.45 * u; // spring overshoots past 1 and settles
      const a = seg(t, in0, in0 + 0.12, E.linear);
      const { cx, cy, w } = L.logo;
      const logo = g({ 'data-role': 'logo', opacity: a.toFixed(3), transform: `translate(${cx} ${cy}) scale(${s.toFixed(4)}) translate(${-cx} ${-cy})` }, [halo(cx, cy, w), el('image', { href: 'assets/Helios-logo.png', x: cx - w / 2, y: cy - w / 2, width: w, height: w })].join(''));
      const [w0, w1] = CLOSE.write;
      const words = handwrite(WORDMARK, cx, L.wordBaseline, WORD_SIZE, seg(t, w0, w1, E.linear), { color: T.ink, align: 'center', weight: 1.25, role: 'wordmark' });
      const left = 1 - seg(t, 0, GROUND_RAMP, E.inOut);
      const was = left > 0.001 && fromFill !== GROUNDS[GROUND].fill ? el('rect', { 'data-role': 'ground-ramp', x: 0, y: 0, width: 1080, height: 1920, fill: fromFill, opacity: left.toFixed(3) }) : '';
      return [was, logo, words].join('');
    },
  };
}

export default closeFrame();
