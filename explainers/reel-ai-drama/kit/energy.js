// The energy layer's picture for Reel AI Drama frames (energy.mjs plans it; mount.mjs wires it into every frame after
// the hook, the close excepted). It draws from the frame's runtime score (assets/frames/<id>.energy.js) on the same
// moments the layer's sounds land on:
//   land      a frame's start lands from a little closer (the transition in)
//   arrive    a cut inside the frame: a punch in that settles, a soft flash
//   preturn   the last 0.6 s before an act turn: a slow push in, the edges darken
//   turn      the act turn lands hard: a bigger punch, a flash, a short calm shake
//   reset     the mid-reel reset: a landing from closer and a light sweeping across
//   reveal    the peak: a warm glow blooms below the caption band, a small punch
//   beat      the music's beat: a small bump
//   count     a counting number: a small bump
// It only scales and nudges the whole frame and lays soft light over it: no blur, trail, colour split or copy of the
// picture, so words and cards are never ghosted, smeared or doubled. The camera never goes wider than the frame (zoom ≥ 1
// and every nudge inside the zoom's margin). Motion starts from the Explainers layer's toned-down level (−25%).
// Pure: energyAt(t, score) is a function of t; energyLayer(host, score) returns the render(t) mount.mjs calls.

const W = 1080;
const H = 1920;
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const easeOut = (u) => 1 - Math.pow(1 - clamp01(u), 3);
const easeIn = (u) => Math.pow(clamp01(u), 2);
const f4 = (n) => (Math.round(n * 10000) / 10000).toString();

/** Zoom fractions and lengths (s) per moment; Explainers' hook.js levels × 0.75. */
export const LAND = { zoom: 0.03, dur: 0.35 };
export const PUNCH = { zoom: 0.0225, dur: 0.3, flash: 0.06, flashDur: 0.15 };
export const TURN = { zoom: 0.06, dur: 0.5, flash: 0.2, flashDur: 0.25, shake: 6, shakeDur: 0.3 };
export const PRETURN = { zoom: 0.02, vig: 0.25 };
export const RESET = { zoom: 0.05, dur: 0.45, sweep: 0.16, sweepDur: 0.5 };
export const REVEAL = { zoom: 0.015, dur: 0.3, glow: 0.22, glowDur: 0.7, at: { x: 540, y: 1150, r: 620 } };
export const BUMP = { zoom: 0.007, dur: 0.16 };
/** What a frame's look may be told: the only properties energyAt returns. */
export const OUTPUTS = ['zoom', 'dx', 'dy', 'flash', 'vig', 'sweep', 'sweepAt', 'glow'];

const after = (t, m, dur) => (t >= m.t && t < m.t + dur ? (t - m.t) / dur : null);

/** The layer at frame time t: { zoom ≥ 1, dx, dy (px, inside the zoom's margin), flash, vig, sweep, sweepAt, glow (0–1) }. */
export function energyAt(t, S) {
  let zoom = 1;
  let shake = 0;
  let flash = 0;
  let vig = 0;
  let sweep = 0;
  let sweepAt = 0;
  let glow = 0;
  for (const m of S?.moments ?? []) {
    let u;
    switch (m.kind) {
      case 'land':
        if ((u = after(t, m, LAND.dur)) != null) zoom *= 1 + LAND.zoom * (1 - easeOut(u));
        break;
      case 'arrive':
        if ((u = after(t, m, PUNCH.dur)) != null) zoom *= 1 + PUNCH.zoom * (1 - easeOut(u));
        if ((u = after(t, m, PUNCH.flashDur)) != null) flash = Math.max(flash, PUNCH.flash * (1 - u));
        break;
      case 'preturn': {
        const to = m.to ?? m.t + 0.6;
        if (t >= m.t && t < to) {
          const p = easeIn((t - m.t) / (to - m.t));
          zoom *= 1 + PRETURN.zoom * p;
          vig = Math.max(vig, PRETURN.vig * p);
        }
        break;
      }
      case 'turn':
        if ((u = after(t, m, TURN.dur)) != null) zoom *= 1 + TURN.zoom * (1 - easeOut(u));
        if ((u = after(t, m, TURN.flashDur)) != null) flash = Math.max(flash, TURN.flash * (1 - u));
        if ((u = after(t, m, TURN.shakeDur)) != null) shake = Math.max(shake, TURN.shake * (1 - u) * (1 - u));
        break;
      case 'reset':
        if ((u = after(t, m, RESET.dur)) != null) zoom *= 1 + RESET.zoom * (1 - easeOut(u));
        if ((u = after(t, m, RESET.sweepDur)) != null) { sweep = RESET.sweep * Math.sin(Math.PI * u); sweepAt = u; }
        break;
      case 'reveal':
        if ((u = after(t, m, REVEAL.dur)) != null) zoom *= 1 + REVEAL.zoom * (1 - easeOut(u));
        if ((u = after(t, m, REVEAL.glowDur)) != null) glow = Math.max(glow, REVEAL.glow * (u < 0.25 ? easeOut(u / 0.25) : 1 - easeOut((u - 0.25) / 0.75)));
        break;
      case 'beat':
      case 'count':
        if ((u = after(t, m, BUMP.dur)) != null) zoom *= 1 + BUMP.zoom * (1 - easeOut(u));
        break;
      default:
    }
  }
  // the shake: a steady per-frame jitter (no randomness), never past the zoom's margin
  const f = Math.round(t * 30);
  const margin = ((zoom - 1) * Math.min(W, H)) / 2;
  const k = Math.min(shake, margin);
  const dx = k * Math.sin(f * 2.39);
  const dy = k * 0.7 * Math.cos(f * 3.71);
  return { zoom: Math.max(1, zoom), dx, dy, flash: clamp01(flash), vig: clamp01(vig), sweep: clamp01(sweep), sweepAt, glow: clamp01(glow) };
}

/**
 * Wire the layer into a frame: `host` is the frame's world (its picture and words, scaled as one), the light lies on
 * an overlay beside it. Returns render(t).
 */
export function energyLayer(host, S) {
  const doc = host.ownerDocument;
  const over = doc.createElement('div');
  over.setAttribute('data-energy', '');
  over.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
  const layer = (css) => { const el = doc.createElement('div'); el.style.cssText = `position:absolute;inset:0;opacity:0;${css}`; over.append(el); return el; };
  const flash = layer('background:#FEF9F3;mix-blend-mode:screen;');
  const vig = layer('background:radial-gradient(ellipse at 50% 55%, rgba(0,0,0,0) 45%, rgba(0,0,0,0.9) 100%);');
  const glow = layer(`background:radial-gradient(circle at ${REVEAL.at.x}px ${REVEAL.at.y}px, rgba(255,214,176,0.95) 0, rgba(255,94,26,0.35) ${Math.round(REVEAL.at.r * 0.55)}px, rgba(255,94,26,0) ${REVEAL.at.r}px);mix-blend-mode:screen;`);
  const sweep = layer('left:-60%;width:60%;background:linear-gradient(100deg, rgba(254,249,243,0) 0%, rgba(254,249,243,0.9) 50%, rgba(254,249,243,0) 100%);mix-blend-mode:screen;');
  host.after(over);
  host.style.transformOrigin = '50% 50%';
  return (t) => {
    const e = energyAt(t, S);
    host.style.transform = e.zoom === 1 && !e.dx && !e.dy ? '' : `translate(${f4(e.dx)}px, ${f4(e.dy)}px) scale(${f4(e.zoom)})`;
    flash.style.opacity = f4(e.flash);
    vig.style.opacity = f4(e.vig);
    glow.style.opacity = f4(e.glow);
    sweep.style.opacity = f4(e.sweep);
    sweep.style.transform = `translateX(${f4(e.sweepAt * W * 2.6)}px)`;
  };
}
