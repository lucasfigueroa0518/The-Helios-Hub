// The hooks, drawn. Each is draw(c, t, plan, R): a pure function of t onto one 1080×1920 canvas, so a seek lands the same
// whatever came before and nothing can flicker from leftover DOM state. Times and crops come from plan.js; offscreen canvases
// are caches of what doesn't change. No SVG filters (they show through hidden frames): the CRT's colour split and the tray's
// ripple are drawn. Each hook's look holds until the frame ends.

import { PLATES_NEEDED_PLATES, TEMPLATES_PLATES, TEXTURES_NEEDED_PLATES } from './templates-plates.js';
import { PLATES_NEEDED_SIX, TEMPLATES_SIX, TEXTURES_NEEDED_SIX } from './templates-six.js';
import { PLATES_NEEDED_SCENES, TEMPLATES_SCENES, TEXTURES_NEEDED_SCENES } from './scenes/index.js';
import { BURN_FRAMES, CAPTION_BAND, H, PLATES, SCREENS, W, clamp, coverCrop, fullFrameLook, logoGround, screenTreatments } from './plan.js';

const pr = (t, a, b) => (b <= a ? (t >= b ? 1 : 0) : clamp((t - a) / (b - a)));
const eo = (x) => 1 - Math.pow(1 - x, 3);
const ei = (x) => x * x * x;
const rnd = (s) => { const v = Math.sin(s * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const frameOf = (t) => Math.floor(t * 30);
/** The last item whose `t` has come, by index; 0 before the first. */
const indexAt = (list, t, key = 't') => { let k = 0; list.forEach((x, i) => { if (t >= x[key]) k = i; }); return k; };
const ORANGE = '#ff6a1a';

// ── Shared drawing ──────────────────────────────────────────────────────────────────────────────

function blit(c, im, crop, x, y, w, h) {
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  c.drawImage(im, crop.x * iw, crop.y * ih, crop.w * iw, crop.h * ih, x, y, w, h);
}

/** A picture whole inside a box, on nothing. */
export function contain(c, im, x, y, w, h) {
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const k = Math.min(w / iw, h / ih);
  c.drawImage(im, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k);
}

/** A soft, dim copy of a picture to stand a print on. */
function backdrop(c, R, id) {
  const cached = R.cached(`back-${id}`, 270, 480, (g) => {
    const m = R.media[id];
    g.filter = 'blur(3.5px) brightness(.42) saturate(.8)';
    blit(g, R.img(id), coverCrop(m, 270, 480), -8, -14, 286, 508);
    g.filter = 'none';
  });
  c.imageSmoothingQuality = 'high';
  c.drawImage(cached, 0, 0, W, H);
}

/** A picture as a white-bordered print, centred under the captions, its subject kept in. */
function printAt(c, R, id, { width = 740, cx = W / 2, cy = 940, rot = -0.03, scale = 1, filter = 'none' } = {}) {
  const m = R.media[id];
  const a = Math.min(1.4, Math.max(0.72, (m.width || 1) / (m.height || 1)));
  const w = width * scale;
  const h = Math.min(w / a, 1000);
  const crop = coverCrop(m, w, h, { place: [0.5, 0.42] });
  const B = 28 * scale;
  c.save();
  c.translate(cx, cy);
  c.rotate(rot);
  c.shadowColor = 'rgba(0,0,0,.65)';
  c.shadowBlur = 70;
  c.shadowOffsetY = 34;
  c.fillStyle = '#f4f1ea';
  c.fillRect(-w / 2 - B, -h / 2 - B, w + 2 * B, h + B * 3.2);
  c.shadowColor = 'transparent';
  c.filter = filter;
  blit(c, R.img(id), crop, -w / 2, -h / 2, w, h);
  c.filter = 'none';
  c.restore();
}

/** A picture holding the whole frame the way it can: full-bleed, a print over a backdrop, or a mark on its ground. */
function fullFrame(c, R, id, { zoom = 1, filter = 'none', under = null, rot = -0.03 } = {}) {
  const m = R.media[id];
  const look = fullFrameLook(m);
  if (look === 'cover') {
    c.filter = filter;
    blit(c, R.img(id), coverCrop(m, W, H, { zoom }), 0, 0, W, H);
    c.filter = 'none';
    return;
  }
  if (look === 'logo') {
    c.fillStyle = logoGround(m);
    c.fillRect(0, 0, W, H);
    const size = 720 * zoom;
    contain(c, R.img(id), (W - size) / 2, 900 - size / 2, size, size);
    return;
  }
  backdrop(c, R, under ?? id);
  printAt(c, R, id, { scale: zoom, rot, filter });
}

/** Thin dark rows across a region: the screen a hook is seen through. */
function scanlines(c, R, alpha, period, x = 0, y = 0, w = W, h = H) {
  const name = `scan-${period}`;
  const tile = R.cached(name, 4, period, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 4, Math.round(period / 2));
  });
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = c.createPattern(tile, 'repeat');
  c.fillRect(x, y, w, h);
  c.restore();
}

/** The CRT: colour split, rows, a rolling band, grain and a dark bezel, over a finished scene. */
function crt(c, R, scene, t, { jitter = 0, noise = 0.09 } = {}) {
  const fr = frameOf(t);
  const part = (name, colour) => {
    const o = R.canvas(name);
    const g = o.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.drawImage(scene, 0, 0);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = colour;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    return o;
  };
  const r = part('crt-r', '#f00');
  const gr = part('crt-g', '#0f0');
  const b = part('crt-b', '#00f');
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.drawImage(r, jitter + 6, 0);
  c.drawImage(gr, jitter, 0);
  c.drawImage(b, jitter - 6, 0);
  c.restore();
  scanlines(c, R, 0.34, 6);
  const by = ((fr * 38) % 2300) - 200;
  const band = c.createLinearGradient(0, by, 0, by + 240);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, 'rgba(255,255,255,.1)');
  band.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = band;
  c.fillRect(0, by, W, 240);
  c.save();
  c.globalAlpha = noise;
  c.globalCompositeOperation = 'screen';
  c.imageSmoothingEnabled = false;
  c.drawImage(R.plate(`noise${fr % 4}`), 0, 0, W, H);
  c.restore();
  const v = c.createRadialGradient(W / 2, H / 2, H * 0.34, W / 2, H / 2, H * 0.66);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,.92)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  c.save();
  c.strokeStyle = '#000';
  c.lineWidth = 90;
  c.beginPath();
  c.roundRect(-5, -5, W + 10, H + 10, 130);
  c.stroke();
  c.restore();
}

// ── Flashbulb ───────────────────────────────────────────────────────────────────────────────────

function flashbulb(c, t, P, R) {
  const k = indexAt(P.shots, t);
  const s = P.shots[k];
  const d = Math.max(0, t - s.t);
  const frozen = k === P.freeze;
  const lit = [...P.shots.slice(1).map((x) => [x.t, 1]), ...P.later.map((x) => [x, 0.5])];
  let flash = 0;
  let bloom = 0;
  for (const [at, power] of lit) {
    if (t < at) continue;
    flash = Math.max(flash, power * Math.exp(-(t - at) / 0.06));
    bloom = Math.max(bloom, power * Math.exp(-(t - at) / 0.09));
  }
  const zoom = frozen ? 1.02 + 0.04 * pr(t, s.t, P.duration) : 1.12 - 0.1 * eo(pr(d, 0, 0.25));
  const dx = frozen ? 0 : (rnd(k) - 0.5) * 50;
  const dy = frozen ? 0 : (rnd(k + 9) - 0.5) * 40;
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  c.save();
  c.translate(W / 2 + dx, H / 2 + dy);
  c.scale(zoom, zoom);
  c.translate(-W / 2, -H / 2);
  fullFrame(c, R, s.asset, { filter: frozen ? `grayscale(1) contrast(1.3) brightness(${1 + 1.6 * bloom})` : `brightness(${1 + 2.2 * bloom})` });
  c.restore();
  if (flash > 0.004) {
    c.fillStyle = `rgba(255,255,255,${clamp(flash)})`;
    c.fillRect(0, 0, W, H);
  }
}

// ── Wall of Screens ─────────────────────────────────────────────────────────────────────────────

function drawCell(c, R, q, cell, i, t, kill) {
  const x = q[0] * W - 1;
  const y = q[1] * H - 1;
  const w = q[2] * W + 2;
  const h = q[3] * H + 2;
  const fr = frameOf(t);
  if (t >= kill + 0.16) {
    c.fillStyle = '#060706';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#242424';
    c.beginPath();
    c.arc(x + w / 2, y + h / 2, 1.6, 0, 7);
    c.fill();
    return;
  }
  if (t >= kill) {
    c.save();
    c.imageSmoothingEnabled = false;
    c.drawImage(R.plate(`noise${(fr + i) % 4}`), x, y, w, h);
    c.restore();
    return;
  }
  const m = R.media[cell.asset];
  const ways = screenTreatments(m);
  const way = cell.big ? { ...ways[1], zoom: Math.min(ways[1].zoom, 1.7) } : ways[cell.way];
  c.fillStyle = m.kind === 'logo' ? logoGround(m) : '#1a1a1a';
  c.fillRect(x, y, w, h);
  if (m.kind === 'logo' && way.zoom === 1) contain(c, R.img(cell.asset), x + w * 0.1, y + h * 0.1, w * 0.8, h * 0.8);
  else blit(c, R.img(cell.asset), coverCrop(m, w, h, { zoom: way.zoom, at: way.at, place: [0.5, 0.5] }), x, y, w, h);
  c.fillStyle = `rgba(0,0,0,${0.06 + 0.05 * Math.sin(t * 4.2 + i * 1.7)})`;
  c.fillRect(x, y, w, h);
}

/** What the CRT shows once we're inside: the picture we entered, then each one on its word, the second of a pair set below the first. */
function insideScene(s, t, P, R) {
  s.fillStyle = '#000';
  s.fillRect(0, 0, W, H);
  const first = P.inside[0];
  if (t < first.t) {
    fullFrame(s, R, P.entered, { zoom: 1.05 + 0.1 * pr(t, P.tIn, first.t) });
    return;
  }
  const k = indexAt(P.inside, t);
  const mainAt = k - (k % 2);
  const main = P.inside[mainAt];
  const inset = k % 2 ? P.inside[k] : null;
  const m = R.media[main.asset];
  const kick = 1 + 0.25 * Math.exp(-(t - main.t) / 0.06);
  const insetIn = inset ? eo(pr(t, inset.t, inset.t + 0.35)) : 0;
  if (fullFrameLook(m) === 'logo') {
    const size = (700 - 140 * insetIn) * kick * (1 + 0.04 * pr(t, main.t, main.t + 2));
    const cy = 880 - 90 * insetIn;
    if (logoGround(m) !== '#0b0b0b') {
      s.fillStyle = logoGround(m);
      s.fillRect(0, 0, W, H);
    }
    contain(s, R.img(main.asset), (W - size) / 2, cy - size / 2, size, size);
  } else {
    fullFrame(s, R, main.asset, { zoom: (1.02 + 0.06 * pr(t, main.t, main.t + 2.4)) * Math.min(kick, 1.12) });
  }
  if (inset) {
    const im = R.media[inset.asset];
    const w = 480 * (0.72 + 0.28 * insetIn);
    const h = w * 0.5625;
    const x = (W - w) / 2;
    const y = 1270 - h / 2;
    s.save();
    s.globalAlpha = eo(pr(t, inset.t, inset.t + 0.15));
    s.fillStyle = im.kind === 'logo' ? logoGround(im) : '#111';
    s.beginPath();
    s.roundRect(x, y, w, h, 14);
    s.fill();
    s.clip();
    if (im.kind === 'logo') contain(s, R.img(inset.asset), x + 20, y + 14, w - 40, h - 28);
    else blit(s, R.img(inset.asset), coverCrop(im, w, h), x, y, w, h);
    s.restore();
    s.save();
    s.strokeStyle = 'rgba(255,255,255,.35)';
    s.lineWidth = 3;
    s.beginPath();
    s.roundRect(x, y, w, h, 14);
    s.stroke();
    s.restore();
  }
}

function wallOfScreens(c, t, P, R) {
  const fr = frameOf(t);
  if (t < P.tIn) {
    const q = SCREENS[P.big];
    const cx = (q[0] + q[2] / 2) * W;
    const cy = (q[1] + q[3] / 2) * H;
    const fill = Math.max(1 / q[2], 1 / q[3]) * 1.06;
    let Z = 1 + 0.2 * pr(t, 0, P.tEnter);
    if (t >= P.tEnter) Z = 1.2 + (fill - 1.2) * ei(pr(t, P.tEnter, P.tEnter + 0.55));
    const pull = pr(Z, 1, 1.2);
    const ax = W / 2 + (cx - W / 2) * pull;
    const ay = H / 2 + (cy - H / 2) * pull;
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, H);
    c.save();
    c.setTransform(Z, 0, 0, Z, W / 2 - ax * Z, H / 2 - ay * Z);
    SCREENS.forEach((sq, i) => drawCell(c, R, sq, P.cells[i], i, t, i === P.big ? Infinity : P.kills[i]));
    scanlines(c, R, 0.28, 4);
    c.drawImage(R.plate(PLATES.screens.key), 0, 0, W, H);
    c.restore();
    return;
  }
  const scene = R.canvas('scene');
  const s = scene.getContext('2d');
  insideScene(s, t, P, R);
  const change = P.inside.some((x) => Math.abs(t - x.t) < 0.12);
  const jitter = (rnd(fr) - 0.5) * (change ? 70 : 5);
  const burst = (t < P.inside[0].t && t < P.tIn + 0.1 + 0.25) || P.inside.some((x) => Math.abs(t - x.t) < 0.06);
  crt(c, R, scene, t, { jitter, noise: burst ? 0.9 : 0.09 });
  if (burst) {
    // Static is bright: the captions keep their ground through it.
    c.fillStyle = 'rgba(0,0,0,.72)';
    c.fillRect(0, CAPTION_BAND.top - 20, W, CAPTION_BAND.bottom - CAPTION_BAND.top + 40);
  }
}

// ── Lock-On ─────────────────────────────────────────────────────────────────────────────────────

const LOGO_BOX = { x: 0.13, y: 0.27, w: 0.74, h: 0.42 };

function lockOn(c, t, P, R) {
  const S = P.targets[indexAt(P.targets, t, 'start')];
  const s = indexAt(S.steps, t);
  const step = S.steps[s];
  const d = Math.max(0, t - step.t);
  const locked = t >= S.lock;
  const last = S === P.targets[P.targets.length - 1];
  const drift = locked && last ? 1 + 0.05 * pr(t, S.lock, P.duration) : 1;
  let src;
  let crop;
  let box = S.box;
  if (S.logo) {
    const m = R.media[S.asset];
    src = R.cached(`logo-${S.asset}`, W, H, (g) => {
      g.fillStyle = logoGround(m);
      g.fillRect(0, 0, W, H);
      contain(g, R.img(S.asset), W * 0.15, H * 0.27, W * 0.7, H * 0.42);
    });
    box = LOGO_BOX;
    crop = coverCrop({ width: W, height: H }, W, H, { zoom: (1 / step.h) * drift, at: [0.5, 0.48], place: [0.5, 0.48] });
  } else {
    const m = R.media[S.asset];
    src = R.img(S.asset);
    const whole = coverCrop(m, W, H);
    const z = Math.max(1, whole.h / step.h) * drift;
    crop = coverCrop(m, W, H, { zoom: z, at: [S.box.x + S.box.w / 2, S.box.y + S.box.h / 2], place: [0.5, 0.48] });
  }
  // The de-res after each step: blocks that resolve in a quarter second.
  const B = [72, 48, 28, 16, 8, 1];
  const blk = B[Math.min(5, Math.floor(d / 0.05))];
  const low = R.canvas('low');
  const lw = Math.max(2, Math.ceil(W / blk));
  const lh = Math.max(2, Math.ceil(H / blk));
  low.width = lw;
  low.height = lh;
  const lg = low.getContext('2d');
  lg.imageSmoothingQuality = 'high';
  blit(lg, src, crop, 0, 0, lw, lh);
  c.save();
  c.imageSmoothingEnabled = blk <= 1;
  c.imageSmoothingQuality = 'high';
  const stamped = P.stamp && t >= P.stamp.t && t < P.stamp.until;
  c.filter = stamped ? 'brightness(.42)' : locked ? 'none' : 'grayscale(.85) contrast(1.15) brightness(.9)';
  c.drawImage(low, 0, 0, W, H);
  c.filter = 'none';
  c.restore();
  scanlines(c, R, 0.12, 4);

  if (stamped) {
    const k = 1 + 0.5 * Math.exp(-(t - P.stamp.t) / 0.05);
    c.save();
    c.translate(W / 2, 1270);
    c.scale(k, k);
    let size = 108;
    c.font = `700 ${size}px "Pragmatica Extended", sans-serif`;
    const tw = c.measureText(P.stamp.text).width;
    if (tw > 940) size *= 940 / tw;
    c.font = `700 ${size}px "Pragmatica Extended", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = ORANGE;
    c.fillText(P.stamp.text, 0, 0);
    c.restore();
    return;
  }

  const pulse = P.pulses.reduce((a, at) => (t >= at ? Math.max(a, Math.exp(-(t - at) / 0.14)) : a), 0);
  const L = ((box.x - crop.x) / crop.w) * W - 30;
  const T = ((box.y - crop.y) / crop.h) * H - 30;
  const BW = (box.w / crop.w) * W + 60;
  const BH = (box.h / crop.h) * H + 60;
  const grow = 26 * pulse;
  const x0 = L - grow;
  const y0 = T - grow;
  const x1 = L + BW + grow;
  const y1 = T + BH + grow;
  const arm = 70;
  c.save();
  c.strokeStyle = locked ? ORANGE : '#fff';
  c.lineWidth = 6;
  for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    c.beginPath();
    c.moveTo(x + sx * arm, y);
    c.lineTo(x, y);
    c.lineTo(x, y + sy * arm);
    c.stroke();
  }
  c.restore();
}

// ── Rewind ──────────────────────────────────────────────────────────────────────────────────────

function triangles(c, x, y, size, dir, count) {
  c.fillStyle = '#fff';
  for (let i = 0; i < count; i++) {
    const ox = x + i * size * 0.95;
    c.beginPath();
    c.moveTo(ox + (dir > 0 ? 0 : size), y);
    c.lineTo(ox + (dir > 0 ? size : 0), y + size / 2);
    c.lineTo(ox + (dir > 0 ? 0 : size), y + size);
    c.closePath();
    c.fill();
  }
}

function rewind(c, t, P, R) {
  const fr = frameOf(t);
  const scene = R.canvas('scene');
  const o = scene.getContext('2d');
  const rew = t < P.land;
  o.fillStyle = '#000';
  o.fillRect(0, 0, W, H);
  if (rew) {
    const list = P.rew.length ? P.rew : [{ asset: P.shots[0].asset, t: 0 }];
    fullFrame(o, R, list[indexAt(list, t)].asset, { zoom: 1.04, filter: 'saturate(1.6) contrast(1.1)' });
  } else {
    const k = indexAt(P.shots, t);
    const s = P.shots[k];
    fullFrame(o, R, s.asset, { zoom: 1.02 + 0.06 * pr(t, s.t, P.shots[k + 1]?.t ?? P.duration), under: P.shots[Math.max(0, k - 1)].asset });
  }
  const ff = P.ff && t >= P.ff.from && t < P.ff.to;
  const cut = [...P.cuts, ...P.glitches].some((x) => t >= x && t < x + 0.12);
  const heavy = rew || ff;
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  const bh = heavy || cut ? 24 : 40;
  const roll = (fr * (heavy ? 170 : 30)) % H;
  for (let y = 0; y < H; y += bh) {
    const n = rnd(y * 0.13 + fr);
    const inBand = Math.abs(((y - roll + H) % H) - 260) < (heavy ? 230 : 60) ? 1 : 0;
    const dx = (n - 0.5) * (heavy || cut ? (inBand ? 300 : 30) : (inBand ? 46 : 4));
    c.drawImage(scene, 0, y, W, bh, dx, y, W, bh);
  }
  c.fillStyle = `rgba(255,255,255,${heavy ? 0.09 : 0.05})`;
  for (let y = 0; y < H; y += 6) c.fillRect(0, y, W, 2);
  const by = (fr * (heavy ? 97 : 21)) % H;
  c.fillStyle = `rgba(255,255,255,${heavy ? 0.55 : 0.22})`;
  for (let i = 0; i < (heavy ? 70 : 14); i++) c.fillRect(rnd(i + fr) * W, by + rnd(i * 3) * 50, 40 + rnd(i) * 160, 3);

  // The tape's counter: below the captions, where a deck's readout sits.
  const year = rew && P.topYear != null ? Math.round(P.topYear + (P.landYear - P.topYear) * Math.pow(pr(t, 0, P.land), 0.75)) : P.landYear;
  c.save();
  c.textBaseline = 'alphabetic';
  if (rew) {
    triangles(c, 72, 1330, 62, -1, 2);
    if (year != null) {
      c.font = '700 170px "Pragmatica Extended", sans-serif';
      c.shadowOffsetY = 0;
      c.fillStyle = '#f03';
      c.fillText(String(year), 75, 1560);
      c.fillStyle = '#0af';
      c.fillText(String(year), 65, 1560);
      c.fillStyle = '#fff';
      c.fillText(String(year), 70, 1560);
    }
  } else {
    c.fillStyle = 'rgba(0,0,0,.55)';
    c.beginPath();
    c.roundRect(50, 1486, ff ? 340 : 292, 92, 10);
    c.fill();
    triangles(c, 72, 1505, 50, 1, ff ? 2 : 1);
    if (year != null) {
      c.font = '700 64px "Pragmatica Extended", sans-serif';
      c.fillStyle = '#fff';
      c.fillText(String(year), ff ? 196 : 148, 1554);
    }
  }
  c.restore();
}

// ── Darkroom ────────────────────────────────────────────────────────────────────────────────────

const PAPER = '#efe9df';
/** The picture's window on the print: a real print's border, and a face never larger than this share of it. */
const WINDOW = { x: 50, y: 146, w: 663, h: 690 };
const FACE_MAX = 0.6;

/** The developed picture on a print: bordered, and smaller when the photo is close, so a face is never right up against the viewer. */
function developed(R, id, w, h) {
  return R.cached(`print-${id}`, w, h, (g) => {
    const m = R.media[id];
    let win = { ...WINDOW };
    let crop = coverCrop(m, win.w, win.h, { place: [0.5, 0.42] });
    if (m.face) {
      const share = m.face.h / crop.h;
      if (share > FACE_MAX) {
        const k = Math.max(0.62, FACE_MAX / share);
        win = { w: win.w * k, h: win.h * k, x: win.x + (win.w * (1 - k)) / 2, y: win.y + (win.h * (1 - k)) / 2 };
        crop = coverCrop(m, win.w, win.h, { place: [0.5, 0.42] });
      }
    }
    g.fillStyle = '#cfcfcf';
    g.fillRect(win.x, win.y, win.w, win.h);
    g.filter = 'grayscale(1) contrast(1.35)';
    blit(g, R.img(id), crop, win.x, win.y, win.w, win.h);
    g.filter = 'none';
  });
}

function darkroom(c, t, P, R) {
  const [qx, qy, qw, qh] = PLATES.darkroom.tray;
  const L = qx * W;
  const T = qy * H;
  const w = Math.round(qw * W);
  const h = Math.round(qh * H);
  const paper = R.canvas('paper', w, h);
  const g = paper.getContext('2d');
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  const k = indexAt(P.prints, t);
  P.prints.forEach((p, i) => {
    if (i > k) return;
    const slide = i === 0 ? 0 : (1 - eo(pr(t, p.t, p.t + 0.23))) * 800;
    g.fillStyle = PAPER;
    g.fillRect(slide, 0, w, h);
    g.save();
    g.globalAlpha = Math.pow(pr(t, p.from, p.to), i === 0 ? 1.5 : 0.8);
    g.drawImage(developed(R, p.asset, w, h), slide, 0);
    g.restore();
  });

  // The tray's water over the print: rows pushed side to side, more while it's still developing or just agitated.
  const dev = pr(t, P.prints[0].from, P.done);
  const rock = [...P.agitations, ...P.after].reduce((a, at) => (t >= at ? Math.max(a, Math.exp(-(t - at) / 0.45)) : a), 0);
  const amp = 3 + 4 * (1 - dev) + 6 * rock;
  const tray = R.canvas('tray', w, h);
  const tg = tray.getContext('2d');
  tg.fillStyle = '#2a0705';
  tg.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 6) {
    const dx = amp * Math.sin(y * 0.021 + t * 2.7) + amp * 0.55 * Math.sin(y * 0.0073 - t * 1.6);
    tg.drawImage(paper, 0, y, w, 6, dx, y, w, 6);
  }
  const flashes = [P.done, ...P.prints.slice(1).map((p) => p.to)];
  const lift = flashes.reduce((a, at) => (t >= at ? Math.max(a, 0.55 * Math.exp(-(t - at) / 0.25)) : a), 0);
  tg.save();
  tg.globalCompositeOperation = 'multiply';
  tg.globalAlpha = 1 - lift;
  tg.fillStyle = '#e02a22';
  tg.fillRect(0, 0, w, h);
  tg.restore();

  const cx = L + w / 2;
  const cy = T + h / 2;
  const bump = t >= P.done ? 0.05 * Math.exp(-(t - P.done) / 0.12) : 0;
  const Z = 1 + 0.28 * pr(t, 0, P.duration) + bump;
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  c.save();
  c.setTransform(Z, 0, 0, Z, W / 2 - cx * Z, H / 2 + 40 - cy * Z);
  c.drawImage(tray, L - 1, T - 1, w + 2, h + 2);
  c.drawImage(R.plate(PLATES.darkroom.key), 0, 0, W, H);
  c.restore();
}

// ── Slide Carousel ──────────────────────────────────────────────────────────────────────────────

/** The projector sits this far down so the wall and the whole slide show under the captions. */
const SLIDE_DROP = 300;

function slideCarousel(c, t, P, R) {
  const [qx, qy, qw, qh] = PLATES.projector.screen;
  const L = qx * W;
  const T = qy * H;
  const w = qw * W;
  const h = qh * H;
  const tl = eo(pr(t, P.pullFrom, P.pullTo));
  const after = pr(t, P.pullTo, P.duration);
  const Z = 2.3 + (1 - 2.3) * tl + 0.06 * after;
  const cy = 1500 + (H / 2 - SLIDE_DROP - 1500) * tl - 30 * after;
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  c.save();
  c.setTransform(Z, 0, 0, Z, W / 2 - (W / 2) * Z, H / 2 - cy * Z);
  // The wall carries on above the plate.
  const plate = R.plate(PLATES.projector.key);
  c.drawImage(plate, 0, 0, plate.naturalWidth, 2, 0, -SLIDE_DROP - 400, W, SLIDE_DROP + 402);

  c.save();
  c.beginPath();
  c.rect(L - 1, T - 1, w + 2, h + 2);
  c.clip();
  c.fillStyle = '#070605';
  c.fillRect(L - 1, T - 1, w + 2, h + 2);
  const on = P.slides.findIndex((s) => t >= s.t) >= 0;
  if (on) {
    const k = indexAt(P.slides, t);
    const s = P.slides[k];
    const d = t - s.t;
    if (d >= 0.07) {
      const m = R.media[s.asset];
      const sx = Math.exp(-d / 0.08) * 22 * (k % 2 ? 1 : -1);
      const sy = -Math.exp(-d / 0.08) * 14;
      const blur = Math.max(0, 9 * (1 - d / 0.2));
      const look = `blur(${blur}px) brightness(${1.1 + 0.3 * Math.exp(-d / 0.15)}) contrast(1.05) saturate(.92)`;
      if (fullFrameLook(m) === 'logo') {
        c.fillStyle = logoGround(m);
        c.fillRect(L, T, w, h);
        c.filter = look;
        contain(c, R.img(s.asset), L + w * 0.14 + sx, T + h * 0.12 + sy, w * 0.72, h * 0.76);
      } else {
        c.filter = look;
        const crop = coverCrop(m, w, h, { zoom: 1.03, place: [0.5, 0.42] });
        blit(c, R.img(s.asset), crop, L + sx, T + sy, w, h);
      }
      c.filter = 'none';
    }
  }
  const glow = c.createRadialGradient(L + w / 2, T + h * 0.52, 40, L + w / 2, T + h * 0.52, Math.max(w, h) * 0.75);
  glow.addColorStop(0, 'rgba(255,240,210,.07)');
  glow.addColorStop(1, 'rgba(0,0,0,.5)');
  c.fillStyle = glow;
  c.fillRect(L - 1, T - 1, w + 2, h + 2);
  c.restore();
  c.drawImage(plate, 0, 0, W, H);
  c.restore();
}

// ── Front Page ──────────────────────────────────────────────────────────────────────────────────

/** The page sits this far down: captions run over the press above it, and the headline and photo are whole below them. */
const PAGE_DROP = CAPTION_BAND.bottom + 24;

/** The largest type that sets a headline inside its box, in lines. */
function setHeadline(g, text, x, y, w, h) {
  const words = String(text).split(/\s+/);
  for (let size = 92; size >= 30; size -= 2) {
    g.font = `700 ${size}px Tinos, Georgia, serif`;
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width > w - 28 && line) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    const lead = size * 1.06;
    if (lines.length * lead <= h - 8 && lines.every((l) => g.measureText(l).width <= w - 28)) {
      g.fillStyle = '#141210';
      g.textBaseline = 'top';
      lines.forEach((l, i) => g.fillText(l, x + 14, y + 4 + i * lead));
      return;
    }
  }
}

/** One whole article: paper, headline, photo in place. Made once; a page lands whole. */
function pageCanvas(R, p, i) {
  const { headline: hq, photo: pq, key } = PLATES.frontpage;
  return R.cached(`page-${i}`, W, H, (g) => {
    g.fillStyle = '#e7e3d8';
    g.fillRect(0, 0, W, H);
    setHeadline(g, p.headline, hq[0] * W, hq[1] * H, hq[2] * W, hq[3] * H);
    const x = pq[0] * W - 1;
    const y = pq[1] * H - 1;
    const w = pq[2] * W + 2;
    const h = pq[3] * H + 2;
    const m = R.media[p.asset];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = m.kind === 'logo' ? logoGround(m) : '#111';
    g.fillRect(x, y, w, h);
    if (m.kind === 'logo') {
      g.filter = 'contrast(1.15)';
      contain(g, R.img(p.asset), x + w * 0.2, y + h * 0.06, w * 0.6, h * 0.88);
    } else {
      g.filter = 'grayscale(1) contrast(1.3)';
      blit(g, R.img(p.asset), coverCrop(m, w, h, { place: [0.5, 0.42] }), x, y, w, h);
      g.filter = 'none';
      // Newsprint's halftone over a photo.
      const dot = R.cached('halftone', 8, 8, (d) => {
        d.fillStyle = '#000';
        d.beginPath();
        d.arc(4, 4, 2.1, 0, 7);
        d.fill();
      });
      g.globalAlpha = 0.5;
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = g.createPattern(dot, 'repeat');
      g.fillRect(x, y, w, h);
    }
    g.restore();
    g.drawImage(R.plate(key), 0, 0, W, H);
  });
}

function frontPage(c, t, P, R) {
  const fr = frameOf(t);
  const press = R.plate('press');
  const first = P.pages[0];
  const running = 1 - pr(t, first.land, first.land + 0.3);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  if (running > 0) {
    c.save();
    const z = 1.15 + 0.25 * pr(t, 0, first.land);
    c.translate(W / 2 + (rnd(fr) - 0.5) * 22, H / 2 + (rnd(fr + 3) - 0.5) * 32);
    c.scale(z, z);
    c.translate(-W / 2, -H / 2);
    c.filter = 'blur(1.5px)';
    c.drawImage(press, 0, 0, W, H);
    c.filter = 'none';
    c.restore();
  }
  // Once a page is down the press stays behind it, still and dark, under the captions.
  c.save();
  c.globalAlpha = 1 - running;
  const still = R.cached('press-dim', 270, 480, (g) => {
    g.filter = 'blur(2.5px) brightness(.3)';
    g.drawImage(press, -8, -8, 286, 496);
    g.filter = 'none';
  });
  c.drawImage(still, 0, 0, W, H);
  c.restore();

  // Each page settles at its own angle and offset, a little lower than the one under it, so the pile shows the
  // edges and headlines of the pages beneath (Lucas, 2026-11-07).
  const pose = (i) => {
    const n = P.pages.length;
    const sign = i % 2 ? 1 : -1;
    return { x: sign * (44 + 22 * (i % 3)), y: i * 118 - (n - 1) * 50, rot: sign * (5.5 + 2 * ((i * 7) % 3)) * (Math.PI / 180) };
  };
  const land = (i) => {
    const p = P.pages[i];
    const o = pose(i);
    const Z = 0.84 + 0.02 * eo(pr(t, P.pushes[i], P.pushes[i] + 0.4)) + 0.015 * pr(t, p.land, P.pages[i + 1]?.spin ?? P.duration);
    const shake = Math.exp(-Math.max(0, t - p.land) / 0.05) * 0.035;
    const k = Z + shake;
    c.save();
    c.translate(W / 2 + o.x, PAGE_DROP + o.y);
    c.rotate(o.rot);
    c.scale(k, k);
    c.translate(-W / 2, 0);
    c.shadowColor = 'rgba(0,0,0,.75)';
    c.shadowBlur = 34;
    c.shadowOffsetY = 6;
    c.drawImage(pageCanvas(R, p, i), 0, 0);
    c.restore();
  };
  P.pages.forEach((p, i) => {
    if (t >= p.land) land(i);
    else if (t >= p.spin) {
      const q0 = pr(t, p.spin, p.land);
      const q = eo(q0);
      const o = pose(i);
      const s = 0.04 + 0.82 * q;
      c.save();
      c.translate(W / 2 + o.x * q, PAGE_DROP + o.y + (1 - q) * 520);
      c.rotate((1 - q) * 6 * Math.PI + o.rot);
      c.scale(s, s);
      c.translate(-W / 2, 0);
      c.shadowColor = 'rgba(0,0,0,.8)';
      c.shadowBlur = 60;
      c.shadowOffsetY = 30;
      c.drawImage(pageCanvas(R, p, i), 0, 0);
      c.restore();
    }
  });
}

// ── Burn ────────────────────────────────────────────────────────────────────────────────────────

function burnLayer(g, R, P, i, t) {
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const from = i === 0 ? 0 : P.burns[i - 1].t;
  const to = P.burns[i] ? P.burns[i].t + P.burns[i].d : P.duration;
  fullFrame(g, R, P.shots[i], { zoom: 1.06 + 0.1 * pr(t, from, to), under: P.shots[Math.max(0, i - 1)] });
}

function burn(c, t, P, R) {
  let k = 0;
  P.burns.forEach((b) => { if (t >= b.t + b.d) k++; });
  const b = P.burns[k];
  const on = b && t >= b.t;
  burnLayer(c, R, P, on ? k + 1 : k, t);
  if (!on) return;
  const p = pr(t, b.t, b.t + b.d);
  const n = Math.round(Math.pow(p, 0.85) * (BURN_FRAMES - 1));
  const top = R.canvas('burn-top');
  const y = top.getContext('2d');
  y.globalCompositeOperation = 'source-over';
  burnLayer(y, R, P, k, t);
  y.globalCompositeOperation = 'destination-in';
  y.save();
  y.translate(W / 2, H / 2);
  y.scale(b.flipX, b.flipY);
  y.drawImage(R.burnMask(n), -W / 2, -H / 2, W, H);
  y.restore();
  y.globalCompositeOperation = 'source-over';
  c.drawImage(top, 0, 0);
  c.save();
  c.globalCompositeOperation = 'screen';
  c.translate(W / 2, H / 2);
  c.scale(b.flipX, b.flipY);
  c.drawImage(R.burnFire(n), -W / 2, -H / 2, W, H);
  c.restore();
}

// ── Crime Board ─────────────────────────────────────────────────────────────────────────────────

const CARD_W = 380;
const CARD_B = 18;
const STRING = '#c4161c';

/** A card's size and where its pin goes: in the white border above the photo, never on a face. */
function cardGeom(R, pin) {
  const m = R.media[pin.asset];
  const a = Math.min(1.4, Math.max(0.72, (m.width || 1) / (m.height || 1)));
  const h = Math.min(CARD_W / a, 520);
  const [cx, cy, rot] = pin.slot;
  const d = h / 2 + CARD_B * 0.5;
  return { m, h, cx, cy, rot, px: cx + Math.sin(rot) * d, py: cy - Math.cos(rot) * d };
}

function corkBoard(c, R) {
  const board = R.cached('cork', W, H, (g) => {
    g.fillStyle = '#8E6136';
    g.fillRect(0, 0, W, H);
    g.fillStyle = g.createPattern(R.tex('cork'), 'repeat');
    g.fillRect(0, 0, W, H);
    const v = g.createRadialGradient(W / 2, H * 0.55, 200, W / 2, H * 0.55, 1250);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,.6)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
  });
  c.drawImage(board, 0, 0);
}

function pinnedCard(c, R, g, scale) {
  const crop = coverCrop(g.m, CARD_W, g.h, { place: [0.5, 0.42] });
  c.save();
  c.translate(g.cx, g.cy);
  c.rotate(g.rot);
  c.scale(scale, scale);
  c.shadowColor = 'rgba(0,0,0,.55)';
  c.shadowBlur = 30 * scale;
  c.shadowOffsetY = 16 * scale;
  c.fillStyle = '#f4f1ea';
  c.fillRect(-CARD_W / 2 - CARD_B, -g.h / 2 - CARD_B, CARD_W + 2 * CARD_B, g.h + CARD_B * 2.6);
  c.shadowColor = 'transparent';
  blit(c, R.img(g.asset), crop, -CARD_W / 2, -g.h / 2, CARD_W, g.h);
  c.restore();
}

function pinHead(c, x, y) {
  c.fillStyle = 'rgba(0,0,0,.35)';
  c.beginPath();
  c.ellipse(x + 7, y + 10, 13, 9, 0, 0, Math.PI * 2);
  c.fill();
  const g = c.createRadialGradient(x - 4, y - 5, 2, x, y, 15);
  g.addColorStop(0, '#ff8a80');
  g.addColorStop(0.45, '#d32020');
  g.addColorStop(1, '#6e0b0b');
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, 14, 0, Math.PI * 2);
  c.fill();
}

function stringLine(c, a, b, u) {
  if (u <= 0) return;
  const mx = (a.px + b.px) / 2;
  const my = (a.py + b.py) / 2 + 26 + Math.hypot(b.px - a.px, b.py - a.py) * 0.03;
  const end = (k) => ({ x: (1 - k) * (1 - k) * a.px + 2 * (1 - k) * k * mx + k * k * b.px, y: (1 - k) * (1 - k) * a.py + 2 * (1 - k) * k * my + k * k * b.py });
  const path = () => {
    c.beginPath();
    c.moveTo(a.px, a.py);
    for (let k = 1; k <= 24; k++) {
      const p = end((k / 24) * u);
      c.lineTo(p.x, p.y);
    }
  };
  c.lineCap = 'round';
  c.save();
  c.translate(6, 9);
  c.strokeStyle = 'rgba(0,0,0,.35)';
  c.lineWidth = 6;
  path();
  c.stroke();
  c.restore();
  c.strokeStyle = STRING;
  c.lineWidth = 5;
  path();
  c.stroke();
}

function crimeBoard(c, t, P, R) {
  const geo = P.pins.map((p) => ({ ...cardGeom(R, p), asset: p.asset }));
  const k = indexAt(P.pins, t);
  // The camera sits close on the newest card, glides to the next on its words, then pulls back to the whole board.
  const from = geo[Math.max(0, k - 1)];
  const to = geo[k];
  const glide = k === 0 ? 1 : eo(pr(t, P.pins[k].t - 0.05, P.pins[k].t + 0.3));
  let cx = from.cx + (to.cx - from.cx) * glide;
  let cy = from.cy + (to.cy - from.cy) * glide;
  let z = 1.7;
  const back = eo(pr(t, P.pull, P.pull + 0.75));
  cx += (W / 2 - cx) * back;
  cy += (H * 0.6 - cy) * back;
  z += (1.0 - z) * back + 0.035 * pr(t, P.pull + 0.75, P.duration);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  c.save();
  c.translate(W / 2, H * 0.6);
  c.scale(z, z);
  c.translate(-cx, -cy);
  corkBoard(c, R);
  geo.forEach((g, i) => {
    if (t < P.pins[i].t) return;
    const drop = eo(pr(t, P.pins[i].t, P.pins[i].t + 0.18));
    pinnedCard(c, R, g, 1.12 - 0.12 * drop);
  });
  for (const l of P.links) if (t >= P.pins[l.b].t) stringLine(c, geo[l.a], geo[l.b], eo(pr(t, l.t, l.t + 0.32)));
  geo.forEach((g, i) => {
    if (t >= P.pins[i].t + 0.04) pinHead(c, g.px, g.py);
  });
  c.restore();
}

// ── The cinematic five (Lucas, 2026-12-17): Slot, Decrypt, Bid Storm, Versus, Tower ────────────
// Ported from the approved lab scenes: real photos under the documentary grade, a camera punch and shake on the hit, a light
// flash with an anamorphic streak, moving grain and a vignette; Pragmatica Extended and Roboto in paper white with one orange
// detail. Logos are drawn as they are, on a white chip or plate, never graded or recoloured. Text comes from the plan only.

export const PAPER5 = '#FEF9F3';
export const ORANGE5 = '#FF5E1A';
export const PRAG = '"Pragmatica Extended", sans-serif';
export const ROB = 'Roboto, sans-serif';
const lerp = (a, b, x) => a + (b - a) * x;
export const EZ = {
  out: (x) => 1 - Math.pow(1 - clamp(x), 3),
  out5: (x) => 1 - Math.pow(1 - clamp(x), 5),
  inq: (x) => Math.pow(clamp(x), 3),
  back: (x, k = 1.6) => { const y = clamp(x); return 1 + (k + 1) * Math.pow(y - 1, 3) + k * Math.pow(y - 1, 2); },
  inout: (x) => { const y = clamp(x); return y < 0.5 ? 4 * y * y * y : 1 - Math.pow(-2 * y + 2, 3) / 2; },
};
export function crng(seed) { let s = Math.floor(Math.abs(seed)) % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const GRADES = {
  documentary: { f: 'grayscale(.45) contrast(1.18) brightness(.8)', a: '#24303a', b: '#7a4a26', o: 0.5 },
  cool: { f: 'grayscale(.55) contrast(1.2) brightness(.78)', a: '#1d2c3d', b: '#3d4b5c', o: 0.55 },
  warm: { f: 'grayscale(.4) contrast(1.15) brightness(.82)', a: '#3a2a1e', b: '#8a4a1e', o: 0.5 },
  mono: { f: 'grayscale(1) contrast(1.25) brightness(.78)', a: '#1a1e22', b: '#3a3430', o: 0.4 },
};
const isLogoM = (m) => m?.kind === 'logo' || (m?.flags ?? []).includes('logo');

/** A logo whole on its own ground: never graded. */
function logoFill(c, im, m, x, y, w, h, alpha = 1) {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha = alpha;
  c.fillStyle = logoGround(m);
  c.fillRect(x, y, w, h);
  contain(c, im, x + w * 0.15, y + h * 0.3, w * 0.7, h * 0.4);
  c.restore();
}

/** A real photo in a box under a grade, its subject kept in; a logo goes whole on its ground instead. `soft`: skip if missing. */
export function cPhoto(c, R, id, x, y, w, h, o = {}) {
  const im = o.soft ? R.soft(id) : R.img(id);
  if (!im) return;
  const m = R.media[id] ?? {};
  if (isLogoM(m)) return logoFill(c, im, m, x, y, w, h, o.alpha ?? 1);
  const { z = 1, place = [0.5, 0.42], grade = 'documentary', blur = 0, alpha = 1, extra = '' } = o;
  const gr = GRADES[grade];
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha = alpha;
  c.filter = `${gr ? gr.f : ''} ${blur ? `blur(${blur}px)` : ''} ${extra}`.trim() || 'none';
  blit(c, im, coverCrop(m, w, h, { zoom: z, place }), x, y, w, h);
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

/** A logo on a white rounded chip, as it is. */
export function cLogoChip(c, im, cx, cy, size) {
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.5)';
  c.shadowBlur = 30;
  c.shadowOffsetY = 10;
  c.fillStyle = '#fff';
  c.beginPath();
  c.roundRect(cx - size / 2, cy - size / 2, size, size, size * 0.18);
  c.fill();
  c.restore();
  if (im) contain(c, im, cx - size * 0.37, cy - size * 0.37, size * 0.74, size * 0.74);
}

export function cText(c, s, x, y, size, color, o = {}) {
  c.save();
  c.font = `${o.weight ?? 700} ${size}px ${o.font === 'Rob' ? ROB : PRAG}`;
  c.textAlign = o.align ?? 'center';
  c.textBaseline = o.base ?? 'middle';
  if (o.ls) c.letterSpacing = `${o.ls}px`;
  c.shadowColor = o.shadow ?? 'rgba(0,0,0,0.55)';
  c.shadowBlur = o.blur ?? 24;
  c.shadowOffsetY = o.dy ?? 4;
  c.fillStyle = color;
  c.globalAlpha = o.alpha ?? 1;
  c.fillText(s, x, y);
  c.restore();
}

/** The largest size up to `max` at which `s` fits `width`. */
export function fitSize(c, s, max, width, font = PRAG) {
  c.save();
  c.font = `700 ${max}px ${font}`;
  const w = c.measureText(s).width;
  c.restore();
  return w > width ? Math.floor((max * width) / w) : max;
}

/**
 * A name card (round 5): the name and its short role on the photo, centred in the middle of the frame, with a soft shadow
 * only (no band, box or rule). Both shrink to fit any name.
 */
export function cNameCard(c, t, t0, name, role, y = 1240) {
  const d = t - t0;
  if (d < 0 || !name) return;
  const a = EZ.out(d / 0.25);
  const ra = clamp((d - 0.08) / 0.25);
  const ns = fitSize(c, name, 80, 940);
  const rs = role ? fitSize(c, role, 44, 940, ROB) : 0;
  for (const [sh, bl] of [['rgba(0,0,0,0.9)', 48], ['rgba(0,0,0,0.6)', 14]]) {
    cText(c, name, W / 2, y + lerp(40, 0, EZ.out5(d / 0.3)), ns, PAPER5, { alpha: a, ls: 2, shadow: sh, blur: bl, dy: 0 });
    if (role) cText(c, role, W / 2, y + 78 + lerp(30, 0, EZ.out5((d - 0.08) / 0.3)), rs, PAPER5, { font: 'Rob', weight: 500, alpha: ra, shadow: sh, blur: bl, dy: 0 });
  }
}

/** The camera: a slow push, a punch and shake on the hit, a small kick at the open. */
export function cCamera(c, t, tc, base = 1) {
  let z = base;
  const d = t - tc;
  if (d >= 0) z *= 1 + 0.11 * Math.exp(-d * 6);
  else if (d > -0.15) z *= 1 - 0.025 * ((d + 0.15) / 0.15);
  if (t < 0.3) z *= 1 + 0.045 * Math.exp(-t * 12);
  let sx = 0;
  let sy = 0;
  if (d >= 0 && d < 0.45) {
    const a = 26 * Math.exp(-d * 9);
    const r = crng(Math.floor(t * 60) + 11);
    sx = (r() - 0.5) * 2 * a;
    sy = (r() - 0.5) * 2 * a;
  }
  c.setTransform(z, 0, 0, z, W / 2 - (z * W) / 2 + sx, H / 2 - (z * H) / 2 + sy);
}

function cStreak(c, cy, a) {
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

/** The finish every one of the five ends on: vignette, the light at the open and on the hit, the streak, moving grain. */
export function cFinish(c, R, t, tc, hitY = H / 2) {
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
  cStreak(c, hitY, d >= 0 ? Math.exp(-d * 3.2) : 0);
  const grain = R.soft('tex:grain');
  if (grain) {
    const r = crng(Math.floor(t * 24) + 1);
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.42;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

function cDust(c, t, seed, n, box, o = {}) {
  const r = crng(seed);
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

// Slot: the figure rolls like a drum counter and locks on its words; three reels of real photos spin from frame 1 and lock
// one after another into the jackpot, a warm sweep and the three names on the hit.
function slotFigure(c, t, F) {
  const size = fitSize(c, F.text, 92, 940);
  c.save();
  c.font = `700 ${size}px ${PRAG}`;
  const widths = [...F.text].map((ch) => c.measureText(ch).width);
  c.restore();
  const total = widths.reduce((a, b) => a + b, 0);
  let x = W / 2 - total / 2;
  const fy = 700;
  const row = (120 * size) / 92;
  [...F.text].forEach((ch, i) => {
    const lk = F.locks[i] ?? 0;
    const w = widths[i];
    const digit = /\d/.test(ch);
    c.save();
    c.beginPath();
    c.rect(x - 2, fy - 70, w + 4, 140);
    c.clip();
    if (t < lk - 0.12 && digit) {
      const pos = (t * 26 + i * 0.37) % 10;
      const k = Math.floor(pos);
      const fr = pos - k;
      c.filter = 'blur(5px)';
      for (let j = -1; j <= 1; j++) cText(c, String((k + j + 10) % 10), x + w / 2, fy + (j - fr) * row, size, 'rgba(254,249,243,0.55)', { blur: 0, dy: 0 });
      c.filter = 'none';
    } else {
      const dd = t - (lk - 0.12);
      const off = digit ? (1 - EZ.back(dd / 0.12, 2.4)) * 110 : 0;
      const col = i >= 1 && i <= F.orange ? ORANGE5 : PAPER5;
      cText(c, ch, x + w / 2, fy - off, size, t < lk - 0.12 && !digit ? 'rgba(254,249,243,0.5)' : col);
    }
    c.restore();
    x += w;
  });
}

function stripTile(c, R, id, x, y, w, h, alpha) {
  cPhoto(c, R, id, x, y, w, h, { grade: 'mono', alpha, soft: true });
}

function hookSlot(c, t, P, R) {
  const tc = P.tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#060504';
  c.fillRect(0, 0, W, H);
  if (P.backdrop) cPhoto(c, R, P.backdrop, -80 - Math.min(t, 5) * 14, -40, W + 160, H + 80, { z: 1.25, place: [0.5, 0.5], grade: 'warm', blur: 22, extra: 'brightness(.55)', soft: true });
  cCamera(c, t, tc, 1 + 0.018 * t);
  if (P.figure) slotFigure(c, t, P.figure);
  const top = 760;
  const rh = 640;
  const cw = 336;
  const gap = 16;
  const x0 = (W - (3 * cw + 2 * gap)) / 2;
  const strip = P.strip.length ? P.strip : P.reels.map((r) => r.asset);
  P.reels.forEach((r, i) => {
    const rx = x0 + i * (cw + gap);
    const st = r.stop;
    const settle = 0.16;
    c.save();
    c.beginPath();
    c.rect(rx, top, cw, rh);
    c.clip();
    c.fillStyle = '#000';
    c.fillRect(rx, top, cw, rh);
    if (t < st - settle) {
      const sp = 7.5 + 3 * (t / st);
      const pos = t * sp + i * 0.43;
      const k = Math.floor(pos);
      const fr = pos - k;
      for (let j = -1; j <= 1; j++) {
        const key = strip[(k + j + i * 3 + 90) % strip.length];
        const yy = top + (j + fr) * rh;
        stripTile(c, R, key, rx, yy, cw, rh, 1);
        for (let b = 1; b <= 3; b++) stripTile(c, R, key, rx, yy - b * 60, cw, rh, 0.18);
      }
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(rx, top, cw, rh);
    } else {
      const dd = t - (st - settle);
      const off = (1 - EZ.back(dd / settle, 2.6)) * rh * 0.9;
      cPhoto(c, R, r.asset, rx, top - off, cw, rh, { z: r.zoom, place: [0.5, 0.36], grade: t >= tc ? 'documentary' : 'mono' });
      stripTile(c, R, strip[(i * 2 + 4) % strip.length], rx, top - off + rh, cw, rh, 1);
      const pop = t - st;
      if (pop >= 0 && pop < 0.18) {
        c.fillStyle = `rgba(255,236,214,${0.5 * (1 - pop / 0.18)})`;
        c.fillRect(rx, top, cw, rh);
      }
    }
    const sh = c.createLinearGradient(0, top, 0, top + rh);
    sh.addColorStop(0, 'rgba(0,0,0,0.75)');
    sh.addColorStop(0.22, 'rgba(0,0,0,0)');
    sh.addColorStop(0.78, 'rgba(0,0,0,0)');
    sh.addColorStop(1, 'rgba(0,0,0,0.75)');
    c.fillStyle = sh;
    c.fillRect(rx, top, cw, rh);
    c.restore();
  });
  const lit = t >= tc ? 1 : 0.25 + 0.15 * Math.sin(t * 12);
  c.save();
  c.shadowColor = ORANGE5;
  c.shadowBlur = t >= tc ? 40 : 10;
  c.fillStyle = `rgba(255,94,26,${lit})`;
  c.fillRect(x0 - 30, top + rh / 2 - 2, 3 * cw + 2 * gap + 60, 4);
  c.restore();
  if (t >= tc) {
    const d = t - tc;
    const sx = lerp(-400, W + 400, EZ.inout(d / 0.7));
    c.save();
    c.globalCompositeOperation = 'lighter';
    const lg = c.createLinearGradient(sx - 260, 0, sx + 260, 0);
    lg.addColorStop(0, 'rgba(255,170,90,0)');
    lg.addColorStop(0.5, `rgba(255,200,140,${0.35 * Math.exp(-d)})`);
    lg.addColorStop(1, 'rgba(255,170,90,0)');
    c.fillStyle = lg;
    c.fillRect(0, top, W, rh);
    c.restore();
    cDust(c, d, 8, 70, [0, top - 200, W, rh + 300], { vy: 60, vx: 10, size: 4, alpha: 0.5 * clamp(d / 0.3), col: '255,200,130' });
    P.reels.forEach((r, i) => {
      if (!r.name) return;
      cText(c, r.name, x0 + i * (cw + gap) + cw / 2, top + rh + 44 + lerp(30, 0, EZ.out5((d - i * 0.06) / 0.3)), fitSize(c, r.name, 34, cw - 10), PAPER5, { alpha: clamp((d - i * 0.06) / 0.2), ls: 2, shadow: 'rgba(0,0,0,0.9)', blur: 30, dy: 0 });
    });
  }
  cFinish(c, R, t, tc, top + rh / 2);
}

// Decrypt: one confirmed face resolves from coarse blocks to the photo, a step on each word, faster and faster, under a
// scanning line and a sober read-out; on the hit a lens split snaps into focus and the name comes up as a lower third.
function hookDecrypt(c, t, P, R) {
  const tc = P.tc;
  const id = P.asset;
  const m = R.media[id] ?? {};
  const im = R.img(id);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  cCamera(c, t, tc, 1.02 + 0.03 * t);
  let b = 0;
  let since = 0;
  for (const s of P.steps) if (t >= s.t) { b = s.block; since = t - s.t; }
  if (t >= tc) b = 0;
  const z = 1.15;
  const place = [0.5, 0.4];
  if (b > 0) {
    const ow = Math.max(1, Math.round(W / b));
    const oh = Math.max(1, Math.round(H / b));
    const off = R.canvas(`px-${b}`, ow, oh);
    const o = off.getContext('2d');
    o.clearRect(0, 0, ow, oh);
    o.filter = GRADES.mono.f;
    blit(o, im, coverCrop(m, W, H, { zoom: z, place }), 0, 0, ow, oh);
    o.filter = 'none';
    c.imageSmoothingEnabled = false;
    c.drawImage(off, 0, 0, W, H);
    c.imageSmoothingEnabled = true;
    c.strokeStyle = 'rgba(0,0,0,0.22)';
    c.lineWidth = 2;
    for (let x = 0; x < W; x += W / ow) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, H);
      c.stroke();
    }
    if (since < 0.07) {
      const r = crng(Math.floor(t * 100) + 5);
      for (let i = 0; i < 4; i++) {
        const sy = r() * H;
        const shh = 30 + r() * 120;
        const dx = (r() - 0.5) * 90;
        c.drawImage(c.canvas, 0, sy, W, shh, dx, sy, W, shh);
      }
    }
    const sp = 0.9 + 3.2 * (t / tc);
    const yy = ((t * sp) % 1) * H;
    c.save();
    c.globalCompositeOperation = 'lighter';
    const sg = c.createLinearGradient(0, yy - 160, 0, yy + 6);
    sg.addColorStop(0, 'rgba(255,170,110,0)');
    sg.addColorStop(1, 'rgba(255,214,180,0.35)');
    c.fillStyle = sg;
    c.fillRect(0, yy - 160, W, 166);
    c.fillStyle = 'rgba(255,240,225,0.8)';
    c.fillRect(0, yy, W, 2);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(0, 0, W, H);
  } else {
    const d = t - tc;
    cPhoto(c, R, id, 0, 0, W, H, { z, place, grade: 'documentary' });
    if (d >= 0 && d < 0.22) {
      const k = 1 - d / 0.22;
      c.save();
      c.globalCompositeOperation = 'screen';
      c.globalAlpha = 0.35 * k;
      cPhoto(c, R, id, 22 * k, 0, W, H, { z, place, grade: null, extra: 'sepia(1) hue-rotate(-30deg) saturate(3)' });
      cPhoto(c, R, id, -22 * k, 0, W, H, { z, place, grade: null, extra: 'sepia(1) hue-rotate(170deg) saturate(3)' });
      c.restore();
    }
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (t < tc) {
    const prog = clamp(t / tc);
    cText(c, 'IDENTIFYING', 96, 1330, 30, PAPER5, { font: 'Rob', weight: 500, align: 'left', ls: 8 });
    cText(c, `${String(Math.floor(prog * 100)).padStart(2, '0')}%`, W - 96, 1330, 30, PAPER5, { font: 'Rob', weight: 500, align: 'right', ls: 4 });
    c.fillStyle = 'rgba(254,249,243,0.18)';
    c.fillRect(96, 1365, W - 192, 4);
    c.fillStyle = ORANGE5;
    c.fillRect(96, 1365, (W - 192) * prog, 4);
  }
  cNameCard(c, t, tc + 0.08, P.name, P.role, 1300);
  cFinish(c, R, t, tc, 760);
}

// Bid Storm: glass cards, each a company's logo, land over the place photo, the stack springing down faster and faster; on
// the hit they blast off the frame and the person who ended it is revealed (or the place punches in, when no one is).
function hookStorm(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  cCamera(c, t, tc, 1 + 0.02 * t);
  if (d >= 0 && P.person) cPhoto(c, R, P.person, 0, 0, W, H, { z: 1.05 + 0.03 * d, place: [0.5, 0.38], grade: 'documentary' });
  else if (P.place) cPhoto(c, R, P.place, -60 - Math.min(t, 5) * 16, 0, W + 160, H, { z: 1.15 + (d >= 0 ? 0.03 * d : 0), place: [0.5, 0.5], grade: 'documentary', extra: 'brightness(.85)' });
  if (t < tc && P.dateline) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    const dl = clamp(t / 0.3) * clamp((P.dateline.until - t) / 0.2);
    if (dl > 0) {
      cText(c, P.dateline.place, W / 2, 560, fitSize(c, P.dateline.place, 34, 900, ROB), PAPER5, { font: 'Rob', weight: 500, ls: 6, alpha: dl });
      if (P.dateline.date) cText(c, P.dateline.date, W / 2, 612, fitSize(c, P.dateline.date, 32, 900, ROB), 'rgba(254,249,243,0.8)', { font: 'Rob', weight: 400, alpha: dl });
    }
    cCamera(c, t, tc, 1 + 0.02 * t);
  }
  const arrived = P.arrivals.map((a, i) => ({ ...a, i })).filter((a) => t >= a.t);
  const n = arrived.length;
  const cw = 888;
  const ch = 132;
  const gapY = 16;
  const top = 640;
  const x0 = (W - cw) / 2;
  const last = n ? arrived[n - 1].t : 0;
  arrived.forEach(({ asset, t: s, i }, idx) => {
    const rank = n - 1 - idx;
    let y = top + rank * (ch + gapY);
    let x = x0;
    let a = 1;
    let rot = 0;
    let sc = 1;
    if (rank > 0 && t - last < 0.22) y -= (ch + gapY) * (1 - EZ.back((t - last) / 0.22, 1.2));
    if (rank === 0) {
      const e = EZ.out5((t - s) / 0.2);
      y = lerp(top - 80, top, e);
      a = clamp((t - s) / 0.08);
      sc = lerp(1.06, 1, e);
    }
    if (y > H) return;
    if (d >= 0) {
      const r = crng(i * 13 + 2);
      const ang = Math.atan2(y + ch / 2 - H / 2, (r() - 0.5) * 2);
      const sp = 2600 + r() * 1800;
      x += Math.cos(ang) * sp * d * (r() > 0.5 ? 1 : -1);
      y += Math.sin(ang) * sp * d;
      rot = (r() - 0.5) * 1.6 * d;
      a *= clamp(1 - d / 0.35);
      if (a <= 0) return;
    }
    c.save();
    c.globalAlpha = a;
    c.translate(x + cw / 2, y + ch / 2);
    c.rotate(rot);
    c.scale(sc, sc);
    c.save();
    c.beginPath();
    c.roundRect(-cw / 2, -ch / 2, cw, ch, 22);
    c.clip();
    c.fillStyle = 'rgba(12,12,14,0.62)';
    c.fillRect(-cw / 2, -ch / 2, cw, ch);
    const lg = c.createLinearGradient(0, -ch / 2, 0, ch / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0.10)');
    lg.addColorStop(1, 'rgba(255,255,255,0.02)');
    c.fillStyle = lg;
    c.fillRect(-cw / 2, -ch / 2, cw, ch);
    c.restore();
    c.strokeStyle = 'rgba(254,249,243,0.18)';
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(-cw / 2, -ch / 2, cw, ch, 22);
    c.stroke();
    // The bidder: its logo as it is, on a white plate.
    c.fillStyle = '#fff';
    c.beginPath();
    c.roundRect(-cw / 2 + 28, -46, 340, 92, 14);
    c.fill();
    const im = R.soft(asset);
    if (im) contain(c, im, -cw / 2 + 44, -36, 308, 72);
    c.fillStyle = ORANGE5;
    c.beginPath();
    c.arc(cw / 2 - 52, 0, 9, 0, 7);
    c.fill();
    c.restore();
    if (rank === 0 && t - s < 0.16) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = `rgba(255,200,150,${0.16 * (1 - (t - s) / 0.16)})`;
      c.fillRect(0, 0, W, H);
      c.restore();
    }
  });
  if (d >= 0) cNameCard(c, t, tc + 0.12, P.person ? P.name : P.big, P.person ? P.role : '', 1300);
  cFinish(c, R, t, tc, 1000);
}

// Versus: two sides slide in from the edges on a skewed seam, VS between them; the room between them opens on its words and
// is squeezed on every word after, a breath, and the slam: a shock of light down the closed seam and the figure, if any.
function hookVersus(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#050505';
  c.fillRect(0, 0, W, H);
  cCamera(c, t, tc, 1 + 0.018 * t);
  let k = 0;
  for (const s of P.pushes) if (t >= s) k += EZ.out5((t - s) / 0.09);
  const open = EZ.out5((t - P.open) / 0.25);
  let slit = t < P.open ? 0 : lerp(0, 420, open) * (1 - 0.1 * k);
  if (t > tc - 0.15 && t < tc) slit += 70 * Math.sin((((t - (tc - 0.15)) / 0.15) * Math.PI) / 2);
  if (d >= 0) slit = Math.max(0, slit * (1 - EZ.inq(d / 0.05)));
  const inL = t < 0.3 ? lerp(-W * 0.6, 0, EZ.out5(t / 0.3)) : 0;
  const inR = t < P.tB ? W * 0.7 : t < P.tB + 0.25 ? lerp(W * 0.7, 0, EZ.out5((t - P.tB) / 0.25)) : 0;
  const mid = W / 2;
  const skew = 160;
  const leftEdge = mid - slit / 2;
  const rightEdge = mid + slit / 2;
  if (slit > 1) {
    if (P.room && P.roomLogo) {
      c.fillStyle = '#EFE8DD';
      c.fillRect(0, 0, W, H);
      const L = R.soft(P.room);
      const ly = 720;
      const cx = mid + skew * (1 - (2 * ly) / H);
      const lw = Math.min(300, slit * 0.62);
      if (L && lw > 60) contain(c, L, cx - lw / 2, ly - lw / 2, lw, lw);
    } else if (P.room) cPhoto(c, R, P.room, 0, 0, W, H, { z: 1.3 + 0.05 * k, place: [0.5, 0.5], grade: 'warm' });
    else {
      const glow = c.createRadialGradient(mid, H / 2, 20, mid, H / 2, 700);
      glow.addColorStop(0, '#5a3a22');
      glow.addColorStop(1, '#0d0a08');
      c.fillStyle = glow;
      c.fillRect(0, 0, W, H);
    }
  }
  const panel = (S, sx, grade, place, extra = '') => {
    if (S.logo) {
      const g = c.createRadialGradient(sx + W / 2, H * 0.45, 40, sx + W / 2, H * 0.45, 900);
      g.addColorStop(0, '#24211d');
      g.addColorStop(1, '#0b0b0c');
      c.fillStyle = g;
      c.fillRect(-W, 0, 3 * W, H);
    } else cPhoto(c, R, S.asset, sx, 0, W, H, { z: 1.1, place, grade, extra });
  };
  c.save();
  c.beginPath();
  c.moveTo(inL - W, 0);
  c.lineTo(leftEdge + skew + inL, 0);
  c.lineTo(leftEdge - skew + inL, H);
  c.lineTo(inL - W, H);
  c.closePath();
  c.clip();
  panel(P.left, inL - 200, 'cool', [0.44, 0.45]);
  c.restore();
  if (t >= P.tB) {
    c.save();
    c.beginPath();
    c.moveTo(2 * W + inR, 0);
    c.lineTo(rightEdge + skew + inR, 0);
    c.lineTo(rightEdge - skew + inR, H);
    c.lineTo(2 * W + inR, H);
    c.closePath();
    c.clip();
    panel(P.right, inR + 200, 'warm', [0.56, 0.45], 'brightness(.72) contrast(1.15)');
    c.restore();
  }
  const seamA = t >= P.tB ? 0.5 + 0.08 * k : 0;
  for (const [ex, sgn] of [[leftEdge + inL, -1], [rightEdge + inR, 1]]) {
    if (t < P.tB && sgn > 0) continue;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = `rgba(255,200,150,${seamA})`;
    c.lineWidth = 3;
    c.shadowColor = ORANGE5;
    c.shadowBlur = 30;
    c.beginPath();
    c.moveTo(ex + skew, 0);
    c.lineTo(ex - skew, H);
    c.stroke();
    c.restore();
  }
  const nameIn = (t0) => EZ.out5((t - t0) / 0.3);
  // Each side's name sits on its own photo, in the middle band: the left high, the right low; a logo side shows its mark.
  const label = (S, x, y, t0) => {
    c.save();
    c.globalAlpha = nameIn(t0);
    if (S.logo) {
      cLogoChip(c, R.soft(S.asset), x, y, 150);
      if (S.name) cText(c, S.name, x, y + 140, fitSize(c, S.name, 44, 330), PAPER5, { shadow: 'rgba(0,0,0,0.9)', blur: 40, dy: 0 });
    } else if (S.name) cText(c, S.name, x, y, fitSize(c, S.name, 46, 330), PAPER5, { shadow: 'rgba(0,0,0,0.9)', blur: 40, dy: 0 });
    c.restore();
  };
  label(P.left, 240 + inL, P.left.logo ? 700 : 760, 0.05);
  if (t >= P.tB) label(P.right, W - 210 + inR, 1260, P.tB + 0.05);
  if (t >= P.vsAt && t < tc) cText(c, 'VS', mid, 1060, 110, ORANGE5, { alpha: EZ.out5((t - P.vsAt) / 0.15) });
  if (d >= 0) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = `rgba(255,230,200,${Math.exp(-d * 4)})`;
    c.lineWidth = 6 + 60 * Math.exp(-d * 6);
    c.shadowColor = ORANGE5;
    c.shadowBlur = 80;
    c.beginPath();
    c.moveTo(mid + skew, 0);
    c.lineTo(mid - skew, H);
    c.stroke();
    c.restore();
    cDust(c, d, 4, 60, [mid - 300, 0, 600, H], { vy: 260, vx: 40, size: 3, alpha: 0.7 * Math.exp(-d * 2), col: '255,200,140' });
    if (P.stamp) {
      const s = EZ.out5(d / 0.25);
      c.save();
      c.translate(mid, 1060);
      c.scale(lerp(1.35, 1, s), lerp(1.35, 1, s));
      cText(c, P.stamp, 0, 0, fitSize(c, P.stamp, 220, 900), ORANGE5, { blur: 50, shadow: 'rgba(0,0,0,0.8)' });
      c.restore();
    }
  }
  cFinish(c, R, t, tc, 1060);
}

// Tower: thick printed cards, each a person or a logo, drop and stack under one hard key light; the tower wobbles, one card
// is tugged out three times and on the hit it shoots out and everything above it falls.
function hookTower(c, t, P, R) {
  const tc = P.tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#0d0d0f';
  c.fillRect(0, 0, W, H);
  cCamera(c, t, tc, 1.1 + 0.02 * t);
  const key = c.createRadialGradient(W / 2, 520, 40, W / 2, 1100, 1100);
  key.addColorStop(0, 'rgba(255,214,170,0.30)');
  key.addColorStop(0.5, 'rgba(160,120,90,0.10)');
  key.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = key;
  c.fillRect(0, 0, W, H);
  c.save();
  c.globalCompositeOperation = 'lighter';
  const cone = c.createLinearGradient(0, 0, 0, 1500);
  cone.addColorStop(0, 'rgba(255,220,180,0.10)');
  cone.addColorStop(1, 'rgba(255,220,180,0)');
  c.fillStyle = cone;
  c.beginPath();
  c.moveTo(W / 2 - 120, 0);
  c.lineTo(W / 2 + 120, 0);
  c.lineTo(W / 2 + 620, 1500);
  c.lineTo(W / 2 - 620, 1500);
  c.fill();
  c.restore();
  cDust(c, t, 2, 50, [W / 2 - 450, 0, 900, 1500], { vy: 12, vx: 6, size: 2.5, alpha: 0.35 });
  const base = 1300;
  const fl = c.createLinearGradient(0, base, 0, H);
  fl.addColorStop(0, '#1b1916');
  fl.addColorStop(1, '#070707');
  c.fillStyle = fl;
  c.fillRect(0, base, W, H - base);
  const bw = 780;
  const bh = 196;
  const wob = t >= P.wobbleFrom && t < tc ? Math.sin((t - P.wobbleFrom) * 16) * 0.01 * clamp((t - P.wobbleFrom) / 0.3) : 0;
  let pullX = 0;
  for (const s of P.tugs) if (t >= s) pullX += 64 * EZ.out5((t - s) / 0.07);
  c.save();
  c.filter = 'blur(26px)';
  c.fillStyle = 'rgba(0,0,0,0.75)';
  c.beginPath();
  c.ellipse(W / 2, base + 14, bw * 0.58, 30, 0, 0, 7);
  c.fill();
  c.restore();
  const paper = R.soft('tex:paper');
  P.cards.forEach((b, i) => {
    let x = W / 2 - bw / 2;
    let y = base - (i + 1) * bh;
    let rot = 0;
    let sx = 1;
    let sy = 1;
    if (t < b.land) {
      const fall = 0.24;
      const p = clamp((t - (b.land - fall)) / fall);
      if (p <= 0) return;
      y -= 900 * (1 - EZ.inq(p));
      rot = (1 - p) * (i % 2 ? 0.12 : -0.12);
    } else {
      const dd = t - b.land;
      if (dd < 0.18) {
        const s = Math.sin((dd / 0.18) * Math.PI) * Math.exp(-dd * 8);
        sy = 1 - 0.12 * s;
        sx = 1 + 0.05 * s;
      }
    }
    if (i === P.pulled) x += pullX;
    if (t >= tc) {
      const d = t - tc;
      const r = crng(i * 7 + 3);
      if (i === P.pulled) x += 3200 * d;
      else if (i > P.pulled) {
        y += 0.5 * 5600 * d * d;
        x += (r() - 0.3) * 520 * d;
        rot = (r() - 0.5) * 5 * d;
      } else {
        const dd = Math.max(0, d - 0.1);
        const side = i % 2 ? 1 : -1;
        y += 0.5 * 3000 * dd * dd * (i === 0 ? 0.25 : 1);
        x += side * 460 * dd;
        rot = side * 1.9 * dd;
      }
      y = Math.min(y, base - bh * 0.5 + i * 24);
    }
    c.save();
    c.translate(W / 2, base);
    c.rotate(wob * (i + 1));
    c.translate(-W / 2, -base);
    c.translate(x + bw / 2, y + bh / 2);
    c.rotate(rot);
    c.scale(sx, sy);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.7)';
    c.shadowBlur = 40;
    c.shadowOffsetY = 22;
    c.fillStyle = '#2a2420';
    c.beginPath();
    c.roundRect(-bw / 2, -bh / 2, bw, bh, 8);
    c.fill();
    c.restore();
    c.save();
    c.beginPath();
    c.roundRect(-bw / 2, -bh / 2, bw, bh - 14, 8);
    c.clip();
    c.fillStyle = '#e9dfcd';
    c.fillRect(-bw / 2, -bh / 2, bw, bh);
    if (paper) {
      c.globalCompositeOperation = 'multiply';
      c.globalAlpha = 0.5;
      c.fillStyle = c.createPattern(paper, 'repeat');
      c.fillRect(-bw / 2, -bh / 2, bw, bh);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    const lit = c.createLinearGradient(0, -bh / 2, 0, bh / 2);
    lit.addColorStop(0, 'rgba(255,240,220,0.25)');
    lit.addColorStop(1, 'rgba(0,0,0,0.25)');
    c.fillStyle = lit;
    c.fillRect(-bw / 2, -bh / 2, bw, bh);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(-bw / 2, bh / 2 - 14, bw, 14);
    if (b.mark) {
      // A mark card: one big word from the script on a dark plate (orange when it is the card pulled).
      const px = -bw / 2 + 30;
      const py = -bh / 2 + 16;
      const pw = bw - 60;
      const ph = bh - 46;
      c.fillStyle = '#16120f';
      c.fillRect(px, py, pw, ph);
      cText(c, b.mark, 0, py + ph / 2 + 4, fitSize(c, b.mark, 96, pw - 60), i === P.pulled ? ORANGE5 : PAPER5, { shadow: 'transparent', blur: 0, dy: 0 });
    } else if (b.logo) {
      // A logo card: the mark as it is, on a white plate across the card.
      const px = -bw / 2 + 30;
      const py = -bh / 2 + 16;
      const pw = bw - 60;
      const ph = bh - 46;
      c.fillStyle = '#fff';
      c.fillRect(px - 6, py - 6, pw + 12, ph + 12);
      const im = R.soft(b.asset);
      if (im) contain(c, im, px + pw * 0.2, py + ph * 0.1, pw * 0.6, ph * 0.8);
    } else {
      const px = bw / 2 - 310;
      const py = -bh / 2 + 16;
      const pw = 290;
      const ph = bh - 46;
      c.fillStyle = '#fff';
      c.fillRect(px - 6, py - 6, pw + 12, ph + 12);
      cPhoto(c, R, b.asset, px, py, pw, ph, { z: b.zoom, place: [0.5, 0.42], grade: 'documentary' });
      if (b.label) cText(c, b.label, -bw / 2 + 36, -6, fitSize(c, b.label, b.label.length > 8 ? 46 : 56, 400), '#1a1512', { align: 'left', shadow: 'rgba(0,0,0,0)', blur: 0 });
    }
    if (i === P.pulled && !b.mark && t >= P.tugs[0] && t < tc) {
      c.fillStyle = ORANGE5;
      c.fillRect(-bw / 2 + 36, 34, 120, 6);
    }
    c.restore();
  });
  if (t >= tc) cDust(c, t - tc, 31, 80, [0, base - 300, W, 400], { vy: 50, vx: 30, size: 7, alpha: 0.22 * Math.exp(-(t - tc) * 1.2), col: '210,190,170' });
  cFinish(c, R, t, tc, 1000);
}

export const TEMPLATES = { flashbulb, wall_of_screens: wallOfScreens, lock_on: lockOn, rewind, darkroom, slide_carousel: slideCarousel, front_page: frontPage, burn, crime_board: crimeBoard, slot: hookSlot, decrypt: hookDecrypt, storm: hookStorm, versus: hookVersus, tower: hookTower };

/** The plate images each hook needs loaded before it draws. */
export const PLATES_NEEDED = {
  flashbulb: [],
  wall_of_screens: [PLATES.screens.key, 'noise0', 'noise1', 'noise2', 'noise3'],
  lock_on: [],
  rewind: [],
  darkroom: [PLATES.darkroom.key],
  slide_carousel: [PLATES.projector.key],
  front_page: [PLATES.frontpage.key, 'press'],
  burn: [],
  crime_board: [],
  slot: [],
  decrypt: [],
  storm: [],
  versus: [],
  tower: [],
};

/** Kit textures each hook draws with (assets/kit/textures/<name>.png). */
export const TEXTURES_NEEDED = { crime_board: ['cork'], slot: ['grain'], decrypt: ['grain'], storm: ['grain'], versus: ['grain'], tower: ['grain', 'paper'] };

/** The template for a hook: the plates pair and the six first (their own files), then the ones above. Looked up at draw time. */
export const templateFor = (id) => TEMPLATES_SCENES[id] ?? TEMPLATES_PLATES[id] ?? TEMPLATES_SIX[id] ?? TEMPLATES[id];
/** The plates a hook loads before it draws. */
export const plateNames = (id) => PLATES_NEEDED_SCENES[id] ?? PLATES_NEEDED_PLATES[id] ?? PLATES_NEEDED_SIX[id] ?? PLATES_NEEDED[id] ?? [];
/** The kit textures a hook draws with. */
export const textureNames = (id) => TEXTURES_NEEDED_SCENES[id] ?? TEXTURES_NEEDED_PLATES[id] ?? TEXTURES_NEEDED_SIX[id] ?? TEXTURES_NEEDED[id] ?? [];
