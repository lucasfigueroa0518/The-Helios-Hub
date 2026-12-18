// The plates hooks, drawn (2026-12-17 rebuild from the round-5 lab, hk/lab/hooks5.js): draw(c, t, plan, R), as templates.js.
// Projector Slides: the real carousel projector plate, frame 1 tight on the lens as the lamp strikes, a whip up to the screen,
// every slide clacking in with a jolt and a lamp dip, a push that speeds into the charged words, and on the hit the camera
// goes through the screen. Wall of Screens: the plate's 32 old sets, frame 1 tight on the big centre set with static alive on
// the rest; sets power on outward on their words while the camera pulls back, the rest rush on, and on the charged words every
// set does one thing (one picture across all 32, or the whole wall dying). Real photos under the documentary grade, grain,
// vignette, Pragmatica Extended + Roboto in paper white with one orange detail; text only from the plan, in the middle.

import { H, W, clamp, coverCrop, faceZoom, logoGround } from './plan.js';
import { tvSets } from './plan-plates.js';

const PAPER = '#FEF9F3';
const ORANGE = '#FF5E1A';
const PRAG = '"Pragmatica Extended", sans-serif';
const ROB = 'Roboto, sans-serif';
const lerp = (a, b, x) => a + (b - a) * x;
const E = {
  out: (x) => 1 - Math.pow(1 - clamp(x), 3),
  out5: (x) => 1 - Math.pow(1 - clamp(x), 5),
  inout: (x) => { const y = clamp(x); return y < 0.5 ? 4 * y * y * y : 1 - Math.pow(-2 * y + 2, 3) / 2; },
};
function rng(seed) { let s = Math.floor(Math.abs(seed)) % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const GRADES = {
  documentary: { f: 'grayscale(.45) contrast(1.18) brightness(.8)', a: '#24303a', b: '#7a4a26', o: 0.5 },
  warm: { f: 'grayscale(.4) contrast(1.15) brightness(.82)', a: '#3a2a1e', b: '#8a4a1e', o: 0.5 },
};
const isLogo = (m) => m?.kind === 'logo' || m?.kind === 'headline' || (m?.flags ?? []).includes('logo');

// ── Shared drawing ──────────────────────────────────────────────────────────────────────────────

function contain(c, im, x, y, w, h) {
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const k = Math.min(w / iw, h / ih);
  c.drawImage(im, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k);
}

/** A logo whole on a white plate (a dark ground only under a light mark), never graded: it follows the shape it sits in. */
function logoIn(c, R, id, x, y, w, h, pad = 0.7, alpha = 1) {
  const m = R.media[id] ?? {};
  const b = m.regions?.brightness;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = Number.isFinite(b) && b > 0.8 ? logoGround(m) : '#fff';
  c.fillRect(x, y, w, h);
  const im = R.img(id);
  if (im) contain(c, im, x + (w * (1 - pad)) / 2, y + (h * (1 - pad)) / 2, w * pad, h * pad);
  c.restore();
}

/** A real photo filling a box under a grade, its subject kept in (`z` zooms toward it); a logo goes whole on its ground. */
function photo(c, R, id, x, y, w, h, o = {}) {
  const m = R.media[id] ?? {};
  if (isLogo(m)) return logoIn(c, R, id, x, y, w, h, o.pad ?? 0.7, o.alpha ?? 1);
  const im = R.img(id);
  const { z = 1, place = [0.5, 0.42], grade = 'documentary', blur = 0, alpha = 1, extra = '' } = o;
  const gr = GRADES[grade];
  const crop = coverCrop(m.width ? m : { ...m, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height }, w, h, { zoom: z, place });
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha = alpha;
  c.filter = `${gr ? gr.f : ''} ${blur ? `blur(${blur.toFixed(1)}px)` : ''} ${extra}`.trim() || 'none';
  c.drawImage(im, crop.x * iw, crop.y * ih, crop.w * iw, crop.h * ih, x, y, w, h);
  c.filter = 'none';
  if (gr) {
    const lg = c.createLinearGradient(x, y, x + w * 0.5, y + h);
    lg.addColorStop(0, gr.a);
    lg.addColorStop(1, gr.b);
    c.globalCompositeOperation = 'soft-light';
    c.globalAlpha = gr.o * alpha;
    c.fillStyle = lg;
    c.fillRect(x, y, w, h);
  }
  c.restore();
}

function text(c, s, x, y, size, color, o = {}) {
  c.save();
  c.font = `${o.weight ?? 700} ${size}px ${o.font === 'Rob' ? ROB : PRAG}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (o.ls) c.letterSpacing = `${o.ls}px`;
  c.shadowColor = o.shadow ?? 'rgba(0,0,0,0.55)';
  c.shadowBlur = o.blur ?? 24;
  c.shadowOffsetY = o.dy ?? 4;
  c.fillStyle = color;
  c.globalAlpha = o.alpha ?? 1;
  c.fillText(s, x, y);
  c.restore();
}

function fitSize(c, s, max, width, font = PRAG, weight = 700) {
  c.save();
  c.font = `${weight} ${max}px ${font}`;
  const w = c.measureText(s).width;
  c.restore();
  return w > width ? Math.floor((max * width) / w) : max;
}

/** Text that fits its width: one line, or two balanced lines when one would be smaller than `min`. Never cut. */
function fitLines(c, s, max, width, min) {
  const one = fitSize(c, s, max, width);
  const words = s.split(' ');
  if (one >= min || words.length < 2) return { lines: [s], size: one };
  let best = null;
  for (let k = 1; k < words.length; k++) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
    const size = Math.min(...lines.map((l) => fitSize(c, l, max, width)));
    if (!best || size > best.size) best = { lines, size };
  }
  return best.size > one ? best : { lines: [s], size: one };
}

/** Lines centred on (x, y), each with the same shadow. */
function textLines(c, fit, x, y, color, o = {}) {
  const lh = fit.size * 1.04;
  fit.lines.forEach((l, i) => text(c, l, x, y + (i - (fit.lines.length - 1) / 2) * lh, fit.size, color, o));
}

/** The big word on the hit: orange, in the middle, rising into place. */
function hitText(c, word, d) {
  if (!word) return;
  c.setTransform(1, 0, 0, 1, 0, 0);
  textLines(c, fitLines(c, word, 150, W - 140, 100), W / 2, 960 + lerp(60, 0, E.out5(d / 0.3)), ORANGE, { alpha: E.out(d / 0.18), blur: 40 });
}

/** The camera at zoom Z on (cx, cy): a punch and shake on the hit, `kick` pixels of jolt. */
function cam(c, t, tc, Z, cx, cy, kick = 0) {
  const d = t - tc;
  let z = Z;
  let sx = 0;
  let sy = kick;
  if (d >= 0) z *= 1 + 0.11 * Math.exp(-d * 6);
  else if (d > -0.15) z *= 1 - 0.025 * ((d + 0.15) / 0.15);
  if (d >= 0 && d < 0.45) {
    const a = 26 * Math.exp(-d * 9);
    const r = rng(Math.floor(t * 60) + 11);
    sx = (r() - 0.5) * 2 * a;
    sy += (r() - 0.5) * 2 * a;
  }
  c.setTransform(z, 0, 0, z, W / 2 - cx * z + sx, H / 2 - cy * z + sy);
}

function streak(c, cy, a) {
  if (a <= 0.01) return;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'lighter';
  for (const [h, al, col] of [[220, 0.18, '255,140,60'], [60, 0.45, '255,190,140'], [10, 0.9, '255,245,235']]) {
    const lg = c.createLinearGradient(0, 0, W, 0);
    lg.addColorStop(0, `rgba(${col},0)`);
    lg.addColorStop(0.5, `rgba(${col},${al * a})`);
    lg.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = lg;
    c.fillRect(0, cy - h / 2, W, h);
  }
  const rg = c.createRadialGradient(W / 2, cy, 0, W / 2, cy, 420);
  rg.addColorStop(0, `rgba(255,220,180,${0.55 * a})`);
  rg.addColorStop(1, 'rgba(255,160,90,0)');
  c.fillStyle = rg;
  c.fillRect(0, cy - 420, W, 840);
  c.restore();
}

/** Vignette, the light at the open and on the hit, the streak, moving grain. */
function finish(c, R, t, tc, hitY = H / 2) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  const v = c.createRadialGradient(W / 2, H * 0.52, H * 0.22, W / 2, H * 0.52, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.72)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  const d = t - tc;
  let fl = d >= 0 ? 0.55 * Math.exp(-d * 9) : 0;
  if (t < 0.2) fl = Math.max(fl, 0.22 * Math.exp(-t * 14));
  if (fl > 0.01) {
    c.fillStyle = `rgba(255,236,214,${fl})`;
    c.fillRect(0, 0, W, H);
  }
  streak(c, hitY, d >= 0 ? Math.exp(-d * 3.2) : 0);
  const grain = R.soft('tex:grain');
  if (grain) {
    const r = rng(Math.floor(t * 24) + 1);
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.42;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

function dust(c, t, seed, n, box, o = {}) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = box[0] + ((r() * box[2] + t * (o.vx ?? 8) * (0.5 + r())) % box[2]);
    const y = box[1] + ((((r() * box[3] - t * (o.vy ?? 18) * (0.5 + r())) % box[3]) + box[3]) % box[3]);
    const rad = (o.size ?? 3) * (0.4 + r());
    const a = (o.alpha ?? 0.35) * (0.4 + 0.6 * Math.abs(Math.sin(t * (0.8 + r()) + i)));
    c.fillStyle = `rgba(${o.col ?? '255,220,180'},${a})`;
    c.beginPath();
    c.arc(x, y, rad, 0, 7);
    c.fill();
  }
}

const bg = (c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); };

// ── Projector Slides ────────────────────────────────────────────────────────────────────────────

/** The plate's screen and lens (plates/projector-key: the screen is cut out, so the slide shows through). */
const PSC = [0.0492 * W, 0.08631 * H, 0.9016 * W, 0.40997 * H];
const LENS = [0.497 * W, 0.727 * H];

/** A slide on the screen: its photo (dimmed under a title), its title, or a name with a role, on the picture by shadow only. */
function drawSlide(c, R, s, x, y, w, h, o) {
  if (s.asset) photo(c, R, s.asset, x, y, w, h, { z: (s.again ? 1.32 : 1.04) + 0.03 * o.age, place: [0.5, 0.4], grade: 'warm', blur: o.blur, extra: `${s.title ? 'brightness(.42)' : ''} brightness(${o.bright.toFixed(3)})`, pad: 0.6 });
  else { c.fillStyle = '#0d0b09'; c.fillRect(x, y, w, h); }
  if (s.title) textLines(c, fitLines(c, s.title, 170, w * 0.68, 72), x + w / 2, y + h / 2 + 6, s.hot ? ORANGE : PAPER, { blur: 30 + o.blur * 3, shadow: 'rgba(0,0,0,0.7)' });
  if (s.name) {
    const ny = y + h - (s.role ? 120 : 90);
    const fs = fitSize(c, s.name, 66, w * 0.7);
    for (const [sh, bl] of [['rgba(0,0,0,0.9)', 40], ['rgba(0,0,0,0.6)', 12]]) text(c, s.name, x + w / 2, ny, fs, PAPER, { ls: 2, shadow: sh, blur: bl, dy: 0 });
    if (s.role) {
      const rs = fitSize(c, s.role, 40, w * 0.7, ROB, 500);
      for (const [sh, bl] of [['rgba(0,0,0,0.9)', 30], ['rgba(0,0,0,0.6)', 10]]) text(c, s.role, x + w / 2, ny + fs * 0.5 + 34, rs, 'rgba(254,249,243,0.88)', { font: 'Rob', weight: 500, shadow: sh, blur: bl, dy: 0 });
    }
  }
}

function projectorSlides(c, t, P, R) {
  const [SX, SY, SW, SH] = PSC;
  const tc = P.tc;
  if (t >= tc) {
    // Through the screen: the picture on the charged words fills the frame, and the big word lands.
    const d = t - tc;
    bg(c);
    cam(c, t, tc, 1.02 + 0.02 * d, W / 2, H / 2);
    photo(c, R, P.hit.asset, -40, -40, W + 80, H + 80, { z: 1.12 - 0.04 * clamp(d / 1.5), place: [0.5, 0.4], pad: 0.6 });
    c.fillStyle = 'rgba(0,0,0,0.32)';
    c.fillRect(-40, -40, W + 80, H + 80);
    finish(c, R, t, tc, 1075);
    hitText(c, P.hit.word, d);
    return;
  }
  bg(c);
  let k = -1;
  P.slides.forEach((s, i) => { if (t >= s.t) k = i; });
  const s = P.slides[k];
  const d = k >= 0 ? t - s.t : 9;
  // Tight on the lens, a whip up to the screen, then a push that speeds up into the hit; a jolt on every slide.
  const SCX = SX + SW / 2;
  const SCY = SY + SH / 2 + 40;
  const wp = E.inout(clamp((t - 0.04) / 0.3));
  const push = Math.pow(clamp((t - 0.34) / Math.max(0.1, tc - 0.34)), 2.2);
  const Z = lerp(2.2, 1.12 + 0.13 * push, wp) * (1 + 0.025 * Math.exp(-d / 0.07));
  cam(c, t, tc, Z, lerp(LENS[0], SCX, wp), lerp(LENS[1], SCY, wp), 16 * Math.exp(-d / 0.06));
  let lamp = clamp(t / 0.06) * (0.9 + 0.1 * Math.sin(t * 47) * Math.sin(t * 17));
  if (k >= 0 && d < 0.05) lamp *= 0.25;
  c.save();
  c.beginPath();
  c.rect(SX, SY, SW, SH);
  c.clip();
  c.fillStyle = k < 0 ? `rgba(215,200,170,${0.85 * lamp})` : '#070605';
  c.fillRect(SX, SY, SW, SH);
  if (k >= 0 && d >= 0.05) {
    const q = d - 0.05;
    const sx = Math.exp(-q / 0.08) * 26 * (k % 2 ? 1 : -1);
    const sy = -Math.exp(-q / 0.08) * 18;
    drawSlide(c, R, s, SX + sx, SY + sy, SW, SH, { age: d, blur: Math.max(0, 9 * (1 - q / 0.2)), bright: 1.1 + 0.35 * Math.exp(-q / 0.15) });
  }
  const glow = c.createRadialGradient(SX + SW / 2, SY + SH * 0.52, 40, SX + SW / 2, SY + SH * 0.52, Math.max(SW, SH) * 0.75);
  glow.addColorStop(0, `rgba(255,240,210,${0.1 * lamp})`);
  glow.addColorStop(1, `rgba(0,0,0,${0.5 + 0.4 * (1 - lamp)})`);
  c.fillStyle = glow;
  c.fillRect(SX, SY, SW, SH);
  c.restore();
  c.drawImage(R.plate('projector-key'), 0, 0, W, H);
  // The beam: flickering with the lamp, dust turning in it.
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.beginPath();
  c.moveTo(LENS[0] - 22, LENS[1]);
  c.lineTo(LENS[0] + 22, LENS[1]);
  c.lineTo(SX + SW * 0.97, SY + SH);
  c.lineTo(SX + SW * 0.03, SY + SH);
  c.closePath();
  c.clip();
  const bm = c.createLinearGradient(0, LENS[1], 0, SY + SH);
  bm.addColorStop(0, `rgba(255,225,170,${0.3 * lamp})`);
  bm.addColorStop(1, `rgba(255,215,160,${0.04 * lamp})`);
  c.fillStyle = bm;
  c.fillRect(0, SY, W, H);
  dust(c, t, 7, 120, [0, SY + SH, W, LENS[1] - SY - SH], { vx: 5, vy: 14, size: 2.6, alpha: 0.6 * lamp, col: '255,226,190' });
  c.restore();
  // The lens: a hot core, and an anamorphic flare when the lamp strikes and on every slide.
  c.save();
  c.globalCompositeOperation = 'lighter';
  const fl = Math.max(Math.exp(-t * 6), 0.5 * Math.exp(-d / 0.08)) * 0.9 + 0.25 * lamp;
  const lr = c.createRadialGradient(LENS[0], LENS[1], 0, LENS[0], LENS[1], 220);
  lr.addColorStop(0, `rgba(255,240,215,${Math.min(1, fl)})`);
  lr.addColorStop(1, 'rgba(255,170,90,0)');
  c.fillStyle = lr;
  c.fillRect(LENS[0] - 220, LENS[1] - 220, 440, 440);
  const ls = c.createLinearGradient(LENS[0] - 700, 0, LENS[0] + 700, 0);
  ls.addColorStop(0, 'rgba(255,190,130,0)');
  ls.addColorStop(0.5, `rgba(255,225,190,${Math.min(1, 0.6 * fl)})`);
  ls.addColorStop(1, 'rgba(255,190,130,0)');
  c.fillStyle = ls;
  c.fillRect(LENS[0] - 700, LENS[1] - 5, 1400, 10);
  c.restore();
  finish(c, R, t, tc, 1075);
}

// ── Wall of Screens ─────────────────────────────────────────────────────────────────────────────

function scan(c, x, y, w, h, a) {
  c.fillStyle = `rgba(0,0,0,${a})`;
  for (let yy = y; yy < y + h; yy += 4) c.fillRect(x, yy, w, 1.6);
}

function noise(c, R, k, x, y, w, h) {
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(R.plate(`noise${((k % 4) + 4) % 4}`), x, y, w, h);
  c.restore();
}

/** One set at position n (outward from the hero): static until its word, a roll as it powers on, then its picture. */
function tv(c, R, P, n, t) {
  const S = tvSets();
  const set = P.sets[n];
  const [x, y, w, h] = S.rects[set.i];
  const fr = Math.floor(t * 30);
  let on = set;
  let age = t - set.t;
  if (n === 0) {
    let ch = P.channels[0];
    for (const x2 of P.channels) if (t >= x2.t) ch = x2;
    on = ch;
    age = t - ch.t;
  }
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  if (age < 0) {
    c.fillStyle = '#050605';
    c.fillRect(x, y, w, h);
    c.globalAlpha = 0.16 + 0.08 * Math.sin(t * 9 + n);
    noise(c, R, fr + n, x, y, w, h);
    c.restore();
    return;
  }
  const flipA = P.flip ? t - P.flip.t - n * 0.01 : -1;
  const to = P.flip?.to?.[n];
  const flipped = !!to && flipA >= 0;
  const cur = flipped && flipA >= 0.06 ? to : on;
  const ca = flipped ? flipA : age;
  if (ca < 0.07 && !(flipped && flipA >= 0.07)) {
    noise(c, R, fr + n, x, y, w, h);
    c.restore();
    return;
  }
  const k = ca - 0.07;
  const roll = h * 0.5 * Math.exp(-k / 0.05);
  if (cur.asset) {
    const m = R.media[cur.asset] ?? {};
    if (isLogo(m)) logoIn(c, R, cur.asset, x, y - roll, w, h, 0.55);
    else photo(c, R, cur.asset, x, y - roll, w, h, { z: faceZoom(m, w, h, cur.share ?? 0.42, 2.4) + 0.04 * age, place: [0.5, 0.45], extra: `brightness(${(1 + 1.2 * Math.exp(-k / 0.1)).toFixed(3)})` });
  } else {
    c.fillStyle = '#0b0a09';
    c.fillRect(x, y, w, h);
  }
  if (cur.title) textLines(c, fitLines(c, cur.title, 120, w - 40, 64), x + w / 2, y + h / 2 + 4 - roll, cur.hot ? ORANGE : PAPER, { blur: 18 });
  if (roll > 1) {
    c.fillStyle = '#000';
    c.fillRect(x, y + h - roll, w, 6);
  }
  scan(c, x, y, w, h, 0.2);
  c.restore();
}

function wallOfScreens(c, t, P, R) {
  const S = tvSets();
  const tc = P.tc;
  const d = t - tc;
  bg(c);
  // Tight on the big centre set, pulling back faster and faster to the whole wall; a kick as each set comes on.
  const u = clamp(t / Math.max(0.1, tc - 0.12));
  const wp = t < tc ? E.inout(Math.pow(u, 0.8)) : 1;
  const Z = lerp(2.15, 1.0, wp);
  const lastOn = P.sets.reduce((m, s) => (t >= s.t ? Math.max(m, s.t) : m), -9);
  const kick = 8 * Math.exp(-(t - lastOn) / 0.05);
  cam(c, t, tc, Z * (1 + 0.012 * Math.exp(-(t - lastOn) / 0.06)), lerp(S.hc[0], W / 2, wp), lerp(S.hc[1], H / 2, wp), kick);
  if (t < tc) {
    for (let n = 0; n < P.sets.length; n++) tv(c, R, P, n, t);
  } else if (P.hit.mode === 'unify' && P.hit.asset) {
    // One picture through all 32 sets at once.
    c.save();
    c.beginPath();
    for (const [x, y, w, h] of S.rects) c.rect(x, y, w, h);
    c.clip();
    photo(c, R, P.hit.asset, 0, 0, W, H, { z: 1.05 + 0.03 * d, place: [0.5, 0.4], extra: `brightness(${(1 + 1.4 * Math.exp(-d / 0.12)).toFixed(3)})`, pad: 0.6 });
    c.restore();
    for (const [x, y, w, h] of S.rects) scan(c, x, y, w, h, 0.18);
  } else {
    // Every set dies at once: a burst of static, then dark with the dot of a cooling tube.
    S.rects.forEach(([x, y, w, h], n) => {
      const k = d - (n % 5) * 0.015;
      c.fillStyle = '#060706';
      c.fillRect(x, y, w, h);
      if (k < 0.12) noise(c, R, Math.floor(t * 30) + n, x, y, w, h);
      else {
        const a = Math.exp(-(k - 0.12) / 0.4);
        c.fillStyle = `rgba(235,245,235,${0.8 * a})`;
        c.beginPath();
        c.arc(x + w / 2, y + h / 2, 2.5 + 6 * a, 0, 7);
        c.fill();
      }
    });
  }
  c.drawImage(R.plate('screens-key'), 0, 0, W, H);
  // Light spilling from every lit set onto the wall.
  c.save();
  c.globalCompositeOperation = 'screen';
  const litAt = new Map(P.sets.map((s) => [s.i, s.t]));
  S.rects.forEach(([x, y, w, h], i) => {
    const lit = t >= tc ? (P.hit.mode === 'unify' ? 1 : Math.max(0, 1 - d / 0.25)) : t >= (litAt.get(i) ?? Infinity) ? 1 : 0.15;
    if (lit <= 0) return;
    const rg = c.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, w * 0.95);
    rg.addColorStop(0, `rgba(170,215,190,${0.14 * lit})`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = rg;
    c.fillRect(x - w, y - w, w * 3, h + 2 * w);
  });
  c.restore();
  finish(c, R, t, tc, 1075);
  if (t >= tc) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (P.hit.mode !== 'unify') {
      c.fillStyle = `rgba(0,0,0,${0.45 * E.out(d / 0.3)})`;
      c.fillRect(0, 0, W, H);
    }
    hitText(c, P.hit.word, d);
  }
}

/** id → draw(c, t, plan, R). */
export const TEMPLATES_PLATES = { slide_carousel: projectorSlides, wall_of_screens: wallOfScreens };
/** Plate images each hook loads (assets/kit/hooks/plates/<name>.webp, noise*.png). */
export const PLATES_NEEDED_PLATES = { slide_carousel: ['projector-key'], wall_of_screens: ['screens-key', 'noise0', 'noise1', 'noise2', 'noise3'] };
/** Kit textures each hook draws with (assets/kit/textures/<name>.png). */
export const TEXTURES_NEEDED_PLATES = { slide_carousel: ['grain'], wall_of_screens: ['grain'] };
