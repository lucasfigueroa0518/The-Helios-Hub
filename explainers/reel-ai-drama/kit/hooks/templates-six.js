// The six hooks, drawn (2026-12-17 build): draw(c, t, plan, R), as templates.js. Ported from the approved lab scenes
// (hk/lab/hooks2.js story 1, hooks3.js story 2, round 5): real photos under the documentary grade, the camera punch, light,
// streak, grain and vignette of the cinematic five; Pragmatica Extended and Roboto in paper white with one orange detail.
// Every time is the plan's: a lab time goes through the plan's map (warp), so the picture lands on this line's words.
// Text sits in the middle of the frame (never below y 1500), shrinks to fit, and comes from the plan only: names from the
// inventory, words from the labels and the charged words. A label that's missing draws nothing.
// Helpers come from templates.js and are only used inside functions (an import cycle with templates.js).

import * as T5 from './templates.js';
import { warp } from './plan-six.js';

const W = 1080;
const H = 1920;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, x) => a + (b - a) * x;
/** How far an event that starts at `a` has come, over `d` seconds, eased. */
const at = (t, a, d = 0.3) => T5.EZ.out5((t - a) / d);
const isLogoM = (m) => m?.kind === 'logo' || (m?.flags ?? []).includes('logo');

function bg(c) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
}
const flat = (c) => c.setTransform(1, 0, 0, 1, 0, 0);
const text = (c, s, x, y, size, color, o) => { if (s) T5.cText(c, s, x, y, size, color, o); };
/** The largest size up to `max` at which `s` fits `width`. */
const fit = (c, s, max, width, font) => T5.fitSize(c, s, max, width, font === 'Rob' ? T5.ROB : T5.PRAG);

/** A picture filling the frame, a little oversized for the camera; a logo stands whole on a dark desk instead. */
function full(c, R, id, o = {}) {
  const m = R.media[id];
  if (isLogoM(m)) {
    surface(c, R, false);
    pool(c, W / 2, 960, 700, 1, '190,210,255');
    chip(c, R, id, W / 2, 960, 260);
    return;
  }
  T5.cPhoto(c, R, id, -40, -40, W + 80, H + 80, { z: o.z ?? 1.1, place: o.place ?? [0.5, 0.4], grade: o.grade ?? 'documentary', blur: o.blur ?? 0, extra: o.extra ?? '', alpha: o.alpha ?? 1 });
}
/** A logo on a white chip, as it is. */
function chip(c, R, id, cx, cy, size, alpha = 1) {
  if (!id || alpha <= 0) return;
  c.save();
  c.globalAlpha *= alpha;
  T5.cLogoChip(c, R.soft(id), cx, cy, size);
  c.restore();
}
/** A logo whole on white in a box. */
function logoIn(c, im, x, y, w, h, pad = 0.78) {
  c.fillStyle = '#fff';
  c.fillRect(x, y, w, h);
  if (im) T5.contain(c, im, x + (w * (1 - pad)) / 2, y + (h * (1 - pad)) / 2, w * pad, h * pad);
}
/** A photo print: thin paper border, soft shadow, slight rotation, the name on its chin. A logo prints whole on white. */
function print(c, R, id, cx, cy, w, h, rot = 0, o = {}) {
  c.save();
  c.translate(cx, cy);
  c.rotate(rot);
  c.globalAlpha *= o.alpha ?? 1;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.6)';
  c.shadowBlur = 40;
  c.shadowOffsetY = 18;
  c.fillStyle = o.paper ?? '#EFE8DD';
  c.fillRect(-w / 2 - 14, -h / 2 - 14, w + 28, h + 28 + (o.chin ?? 0));
  c.restore();
  if (isLogoM(R.media[id])) logoIn(c, R.soft(id), -w / 2, -h / 2, w, h);
  else T5.cPhoto(c, R, id, -w / 2, -h / 2, w, h, { grade: o.grade ?? 'documentary', z: o.z ?? 1.05, place: [0.5, 0.4] });
  if (o.label) text(c, o.label, 0, h / 2 + 34, fit(c, o.label, 26, w + 10, 'Rob'), '#2a2420', { font: 'Rob', weight: 700, ls: 4, shadow: 'transparent' });
  c.restore();
}
/** Key light: a warm pool on dark, like one lamp over a desk. */
function pool(c, cx, cy, r, a = 1, col = '255,214,170') {
  const rg = c.createRadialGradient(cx, cy, 0, cx, cy, r);
  rg.addColorStop(0, `rgba(${col},${0.22 * a})`);
  rg.addColorStop(0.55, `rgba(${col},${0.07 * a})`);
  rg.addColorStop(1, `rgba(${col},0)`);
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = rg;
  c.fillRect(cx - r, cy - r, r * 2, r * 2);
  c.restore();
}
/** A dark desk: a wood-dark gradient and the paper texture, clearly a graphic. */
function surface(c, R, warm = true) {
  const lg = c.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, warm ? '#1b1410' : '#12161b');
  lg.addColorStop(1, warm ? '#0b0806' : '#07090b');
  c.fillStyle = lg;
  c.fillRect(-200, -200, W + 400, H + 400);
  const paper = R.soft('tex:paper');
  if (paper) {
    c.save();
    c.globalAlpha = 0.1;
    c.globalCompositeOperation = 'overlay';
    c.fillStyle = c.createPattern(paper, 'repeat');
    c.fillRect(-200, -200, W + 400, H + 400);
    c.restore();
  }
}
const dateline = (c, s, y, a = 1) => text(c, s, W / 2, y, fit(c, s, 30, 900, 'Rob'), 'rgba(254,249,243,0.9)', { font: 'Rob', weight: 500, ls: 7, alpha: a });
/** The name card of a shot (name and role on the photo, no band). */
function card(c, t, shot, t0, y) {
  if (shot && !shot.logo) T5.cNameCard(c, t, t0, shot.name, shot.role, y);
}

// ── Redacted ────────────────────────────────────────────────────────────────────────────────────
function redacted(c, t, P, R) {
  const tc = P.tc;
  const s2 = P.shots[1]?.t ?? Infinity;
  const dk = P.dk;
  bg(c);
  T5.cCamera(c, t, tc, 1.03 + 0.02 * t);
  const cur = t < s2 ? P.shots[0] : t < dk ? P.shots[1] : null;
  full(c, R, cur ? cur.asset : P.back, { z: 1.08 + 0.03 * t, place: [0.5, 0.36], grade: cur === P.shots[0] ? 'cool' : 'documentary', blur: t > dk ? 6 * at(t, dk, 0.5) : 0 });
  c.fillStyle = `rgba(0,0,0,${0.35 * at(t, dk, 0.5)})`;
  c.fillRect(-100, -100, W + 200, H + 200);
  flat(c);
  if (t < s2) card(c, t, P.shots[0], 0.08);
  else if (t < dk) card(c, t, P.shots[1], s2 + 0.02);
  const k = at(t, dk, 0.45);
  if (k > 0) {
    T5.cCamera(c, t, tc, 1.03 + 0.02 * t);
    c.save();
    c.translate(W / 2, lerp(H + 600, 1060, k));
    c.rotate(-0.025 * (1 - k) - 0.008);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.7)';
    c.shadowBlur = 60;
    c.shadowOffsetY = 24;
    c.fillStyle = '#F3EDE3';
    c.fillRect(-430, -360, 860, 720);
    c.restore();
    const paper = R.soft('tex:paper');
    if (paper) {
      c.globalAlpha = 0.5;
      c.globalCompositeOperation = 'multiply';
      c.drawImage(paper, -430, -360, 860, 720);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    let top = -250;
    if (P.header) {
      text(c, P.header, -370, -290, fit(c, P.header, 24, 740, 'Rob'), '#6b5f55', { font: 'Rob', weight: 700, align: 'left', ls: 4, shadow: 'transparent' });
      c.fillStyle = '#c9bfb2';
      c.fillRect(-370, -260, 740, 2);
      top = -200;
    }
    // The words flow and wrap; the whole block shrinks until it and the charged line fit inside the paper (to y 300).
    let lay = [];
    for (let sz = 84; sz >= 36; sz -= 4) {
      lay = [];
      let x = -370;
      let y = top + sz * 0.5;
      const lh = sz * 1.22;
      for (const w of P.quote) {
        c.font = `700 ${sz}px ${T5.PRAG}`;
        const tw = Math.min(740, c.measureText(w.text).width);
        if (x > -370 && x + tw > 370) { x = -370; y += lh; }
        lay.push([w.text, w.t, x, y, sz, tw, false]);
        x += tw + sz * 0.3;
      }
      const hs = fit(c, P.hot, Math.round(sz * 1.4), 740);
      c.font = `700 ${hs}px ${T5.PRAG}`;
      const hy = P.quote.length ? y + lh * 0.5 + hs * 0.75 : top + hs * 0.6;
      lay.push([P.hot, tc, -370, hy, hs, Math.min(740, c.measureText(P.hot).width), true]);
      if (hy + hs * 0.5 <= 300) break;
    }
    for (const [w, ws, wx, wy, sz, tw, hot] of lay) {
      text(c, w, wx, wy, hot ? sz : fit(c, w, sz, 740), hot ? T5.ORANGE5 : '#1c1714', { align: 'left', shadow: 'transparent' });
      // The bar: on until its word, then ripped off to the right with a jagged edge.
      const r = clamp((t - ws) / (hot ? 0.12 : 0.16));
      if (r >= 1) continue;
      const hh = sz * 0.58;
      const off = T5.EZ.inq(r) * 900;
      const rr = T5.crng(Math.round(wx + wy + 999));
      c.save();
      c.translate(off, -off * 0.04);
      c.fillStyle = '#0d0b0a';
      c.beginPath();
      c.moveTo(wx - 12, wy - hh);
      c.lineTo(wx + tw + 14, wy - hh);
      for (let j = 0; j <= 6; j++) c.lineTo(wx + tw + 14 + (rr() - 0.5) * 16, wy - hh + (j / 6) * hh * 2);
      c.lineTo(wx - 12, wy + hh);
      c.closePath();
      c.fill();
      c.restore();
    }
    c.restore();
  }
  T5.cFinish(c, R, t, tc, 1240);
}

// ── Deadline ────────────────────────────────────────────────────────────────────────────────────
const hms = (s, suffix) => {
  const v = ((s % 86400) + 86400) % 86400;
  let h = Math.floor(v / 3600);
  if (suffix) h = ((h + 11) % 12) + 1;
  return `${h}:${String(Math.floor((v % 3600) / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}${suffix ? ` ${suffix}` : ''}`;
};
function deadline(c, t, P, R) {
  const tc = P.tc;
  const s2 = P.shots[1]?.t ?? Infinity;
  bg(c);
  T5.cCamera(c, t, tc, 1.03 + 0.02 * t);
  const first = t < s2;
  const id = first ? P.shots[0].asset : t < tc ? (P.shots[1] ?? P.shots[0]).asset : P.after;
  full(c, R, id, { z: 1.12 + 0.05 * clamp((t - Math.min(s2, tc)) / 3), place: [0.5, 0.36], grade: first ? 'cool' : 'documentary' });
  flat(c);
  if (first) card(c, t, P.shots[0], 0.1);
  else if (t < P.band) card(c, t, P.shots[1], s2 + 0.05);
  const B = P.board;
  const k = B ? at(t, P.band, 0.3) : 0;
  if (k > 0) {
    c.fillStyle = `rgba(6,6,7,${0.6 * k})`;
    c.fillRect(0, 900, W, 520);
    if (B.kind === 'clock') {
      // The clock races to the deadline, then crawls through the last seconds; it stops on the hit.
      const x = clamp((t - P.band) / Math.max(0.01, tc - P.band));
      const left = Math.max(0, Math.round(90 * Math.pow(1 - x, 1.7)));
      const label = hms(B.target - left, B.suffix);
      text(c, label, W / 2, 1100 + 30 * (1 - k), fit(c, label, 150, 980), left === 0 ? T5.ORANGE5 : T5.PAPER5, { alpha: k, ls: 2 });
    } else {
      // A station board: the new step drops in, the old one falls away; the last one, on the hit, in orange.
      const fl = B.flips;
      let i = 0;
      fl.forEach((f, j) => { if (t >= f.t) i = j; });
      const dd = t - fl[i].t;
      const e = T5.EZ.back(clamp(dd / 0.16), 2);
      const lastOne = i === fl.length - 1;
      c.save();
      c.beginPath();
      c.rect(0, 1000, W, 190);
      c.clip();
      if (t >= fl[0].t) {
        if (i > 0 && dd < 0.16) text(c, fl[i - 1].text, W / 2, 1095 + 160 * T5.EZ.inq(dd / 0.16), fit(c, fl[i - 1].text, 130, 980), T5.PAPER5, { alpha: k * (1 - dd / 0.16) });
        text(c, fl[i].text, W / 2, 1095 - 160 * (1 - e), fit(c, fl[i].text, 130, 980), lastOne && t >= tc ? T5.ORANGE5 : T5.PAPER5, { alpha: k, ls: 2 });
      }
      c.restore();
      const n = fl.length;
      const bw = Math.min(100, (800 - 20 * (n - 1)) / n);
      for (let j = 0; j < n; j++) {
        c.fillStyle = t >= fl[j].t ? (j === n - 1 ? T5.ORANGE5 : T5.PAPER5) : 'rgba(254,249,243,0.2)';
        c.fillRect(W / 2 - (n * bw + (n - 1) * 20) / 2 + j * (bw + 20), 1215, bw, 10);
      }
    }
  }
  if (t >= tc && P.big) text(c, P.big, W / 2, B ? 1290 : 1100, fit(c, P.big, B ? 72 : 110, 940), T5.ORANGE5, { alpha: clamp((t - tc) / 0.15), blur: 40, shadow: 'rgba(0,0,0,0.85)' });
  T5.cFinish(c, R, t, tc, 1240);
}

// ── Vote ────────────────────────────────────────────────────────────────────────────────────────
function vote(c, t, P, R) {
  const tc = P.tc;
  bg(c);
  T5.cCamera(c, t, tc, 1.0);
  const cols = P.columns;
  const n = cols.length;
  const alive = cols.filter((x) => x.out == null);
  const final = at(t, tc, 0.35);
  cols.forEach((col, i) => {
    const lit = at(t, col.on, 0.25);
    const dead = col.out != null ? at(t, col.out, 0.2) : 0;
    let x = (i * W) / n;
    let w = W / n;
    if (t >= tc) {
      if (col.out != null) return;
      const j = alive.indexOf(col);
      x = lerp(x, (j * W) / alive.length, final);
      w = lerp(W / n, W / alive.length, final);
    }
    c.save();
    c.beginPath();
    c.rect(x + 4, -100, w - 8, H + 200);
    c.clip();
    if (col.logo) {
      const lg = c.createLinearGradient(0, 0, 0, H);
      lg.addColorStop(0, '#1d2128');
      lg.addColorStop(1, '#0b0c0e');
      c.fillStyle = lg;
      c.fillRect(x, -100, w, H + 200);
    } else T5.cPhoto(c, R, col.asset, x, 0, w, H, { z: 1.1, place: [0.5, 0.36], grade: i % 2 ? 'cool' : 'warm', alpha: 0.35 + 0.65 * lit });
    pool(c, x + w / 2, 520, 520, lit * (1 - dead));
    c.fillStyle = `rgba(0,0,0,${0.55 * (1 - lit) + 0.72 * dead + (t < tc ? 0.15 : 0)})`;
    c.fillRect(x, -100, w, H + 200);
    c.restore();
    if (t < tc + 0.3) {
      const fa = t >= tc ? 1 - clamp((t - tc) / 0.3) : 1;
      if (col.logo) chip(c, R, col.asset, x + w / 2, 640, Math.min(170, w - 40), (0.3 + 0.7 * lit) * (1 - 0.75 * dead) * fa);
      if (col.name) text(c, col.name, x + w / 2, 790, fit(c, col.name, 52, w - 28), T5.PAPER5, { ls: 3, alpha: (0.3 + 0.7 * lit) * (1 - 0.7 * dead) * fa });
      if (dead > 0) {
        c.fillStyle = `rgba(255,94,26,${dead * fa})`;
        c.fillRect(x + w / 2 - 80 * dead, 788, 160 * dead, 5);
        // The stamp: the knocked-out word from the script, or the box alone when there is none.
        const s = col.stamp;
        const size = s ? fit(c, s, 54, w - 70) : 0;
        c.save();
        c.font = `700 ${size || 54}px ${T5.PRAG}`;
        const bw = s ? Math.min(w - 30, c.measureText(s).width + 50) : 120;
        c.translate(x + w / 2, 910);
        c.rotate(-0.12);
        c.scale(lerp(1.6, 1, T5.EZ.out5(dead)), lerp(1.6, 1, T5.EZ.out5(dead)));
        if (s) {
          c.strokeStyle = `rgba(255,94,26,${dead * fa})`;
          c.lineWidth = 5;
          c.strokeRect(-bw / 2, -40, bw, 80);
          text(c, s, 0, 2, size, T5.ORANGE5, { alpha: dead * fa, ls: 6 });
        }
        c.restore();
      }
    }
  });
  flat(c);
  // The prize: the people (or companies) they're fighting over, as prints, falling away on the hit.
  const pk = at(t, P.prizeAt, 0.35);
  if (pk > 0 && t < tc + 0.6) {
    const np = P.prize.length;
    P.prize.forEach((p, i) => print(c, R, p.asset, W / 2 + (i - (np - 1) / 2) * 310, 1220 + 120 * (1 - pk) + (t >= tc ? 900 * T5.EZ.inq((t - tc) / 0.6) : 0), 250, 300, (i - (np - 1) / 2) * 0.04 - (np === 1 ? 0.03 : 0), { alpha: pk, chin: 50, label: p.name }));
  }
  if (t >= tc && P.big) text(c, P.big, W / 2, 960, fit(c, P.big, 120, 940), T5.ORANGE5, { alpha: clamp((t - tc) / 0.2), blur: 40, shadow: 'rgba(0,0,0,0.85)' });
  T5.cFinish(c, R, t, tc, 820);
}

// ── Then / Now ──────────────────────────────────────────────────────────────────────────────────
function thenNow(c, t, P, R) {
  const tc = P.tc;
  const T = (x) => warp(P.map, x);
  bg(c);
  const cut = T(0.67);
  if (t < cut) {
    T5.cCamera(c, t, tc, 1.04 + 0.03 * t);
    if (P.thenIsLogo) {
      surface(c, R, false);
      pool(c, W / 2, 1100, 700, 1, '190,210,255');
      flat(c);
      chip(c, R, P.then, W / 2, 1100, 220, at(t, 0.05, 0.25));
    } else {
      full(c, R, P.then, { z: 1.1, place: [0.5, 0.45], grade: 'cool' });
      flat(c);
      chip(c, R, P.thenLogo, W / 2, 1100, 220, at(t, 0.05, 0.25));
    }
    dateline(c, P.dateline, 680, at(t, 0.1));
  } else if (t < tc) {
    T5.cCamera(c, t, tc, 1 + 0.08 * clamp((t - cut) / Math.max(0.1, tc - cut)));
    surface(c, R, true);
    pool(c, W / 2, 900, 600, 1);
    const s = 1 + 0.15 * at(t, T(1.64), 0.5);
    print(c, R, P.subject, W / 2, 740, 330 * s, 400 * s, -0.03, { grade: 'mono' });
    text(c, P.name, W / 2, 1050, fit(c, P.name, 40, 900), T5.PAPER5, { ls: 8, alpha: at(t, T(0.99), 0.3) });
    text(c, P.role, W / 2, 1105, fit(c, P.role, 36, 900, 'Rob'), 'rgba(254,249,243,0.75)', { font: 'Rob', weight: 400, alpha: at(t, T(1.19), 0.3) });
    text(c, P.figure, W / 2, 1215, fit(c, P.figure, 110, 940), T5.PAPER5, { alpha: at(t, T(1.64), 0.25) });
    text(c, P.sub, W / 2, 1295, fit(c, P.sub, 32, 900, 'Rob'), 'rgba(254,249,243,0.7)', { font: 'Rob', weight: 700, ls: 8, alpha: at(t, T(2.29), 0.3) });
    // The count: six marks filling, one on each tick, under its words.
    const mk = P.count ? at(t, T(3.46), 0.2) : 0;
    if (mk > 0) {
      for (let i = 0; i < 6; i++) {
        c.fillStyle = t >= T(3.46 + i * 0.09) ? T5.ORANGE5 : 'rgba(254,249,243,0.2)';
        c.fillRect(W / 2 - 290 + i * 100, 1360, 80, 12);
      }
      text(c, P.count, W / 2, 1415, fit(c, P.count, 34, 900, 'Rob'), T5.ORANGE5, { font: 'Rob', weight: 700, ls: 8, alpha: mk });
    }
  } else {
    // Now: the hard pull-back reveals what it became.
    const d = t - tc;
    T5.cCamera(c, t, tc, 1);
    full(c, R, P.now, { z: lerp(2.2, 1.04, T5.EZ.out5(d / 0.6)), place: [0.5, 0.42], grade: 'documentary' });
    flat(c);
    c.fillStyle = `rgba(0,0,0,${0.55 * clamp((d - 0.15) / 0.3)})`;
    c.fillRect(0, 920, W, 470);
    chip(c, R, P.nowLogo, W / 2, 1060, 220, clamp((d - 0.15) / 0.25));
    text(c, P.big, W / 2, P.nowLogo ? 1250 : 1150, fit(c, P.big, 96, 940), T5.ORANGE5, { alpha: clamp((d - 0.2) / 0.2) });
  }
  T5.cFinish(c, R, t, tc, 1000);
}

// ── Table ───────────────────────────────────────────────────────────────────────────────────────
const SEATS = [[W / 2, 1150], [210, 800], [870, 800], [W / 2, 560]];
function table(c, t, P, R) {
  const tc = P.tc;
  const T = (x) => warp(P.map, x);
  bg(c);
  const hubAt = P.seats[0]?.t ?? T(1.06);
  if (t < hubAt) {
    T5.cCamera(c, t, tc, 1.05 + 0.03 * t);
    full(c, R, P.place, { z: 1.15, place: [0.5, 0.5], grade: 'warm' });
    flat(c);
    dateline(c, P.dateline, 1130, at(t, 0.1));
    text(c, P.title, W / 2, 1210, fit(c, P.title, 60, 940), T5.PAPER5, { alpha: at(t, T(0.67)) });
    T5.cFinish(c, R, t, tc, 1000);
    return;
  }
  T5.cCamera(c, t, tc, 1.0 + 0.04 * clamp((t - hubAt) / 2.4));
  surface(c, R, true);
  pool(c, W / 2, 960, 820, 1);
  const d = t - tc;
  const jolt = t >= tc ? Math.exp(-d * 9) * Math.sin(d * 60) * 10 : 0;
  // The cords first, under the prints: orange threads from the one seat to every other, snapping taut on the hit.
  if (t >= tc - 0.02) {
    P.seats.slice(1).forEach((_, i) => {
      const [x, y] = SEATS[i + 1];
      const s = T5.EZ.out5((d - i * 0.05) / 0.18);
      c.save();
      c.strokeStyle = T5.ORANGE5;
      c.lineWidth = 6;
      c.shadowColor = 'rgba(255,94,26,0.6)';
      c.shadowBlur = 20;
      c.beginPath();
      c.moveTo(SEATS[0][0], SEATS[0][1]);
      c.lineTo(lerp(SEATS[0][0], x, s), lerp(SEATS[0][1], y, s));
      c.stroke();
      c.restore();
    });
  }
  P.seats.forEach((s, i) => {
    const a = at(t, s.t, 0.32);
    if (a <= 0) return;
    const [x, y] = SEATS[i];
    const px = x + (1 - a) * (i % 2 ? -260 : 260) + (i ? jolt : 0);
    const py = y + (1 - a) * 120;
    print(c, R, s.asset, px, py, 240, 295, (i - 1.5) * 0.05 * (1 - 0.6 * a), { grade: i === 0 && t >= T(2.75) ? 'warm' : 'documentary', chin: 60, label: s.name });
    if (s.tag && t >= tc) text(c, s.tag, x, y + 252, fit(c, s.tag, 32, 300, 'Rob'), T5.ORANGE5, { font: 'Rob', weight: 700, ls: 6, alpha: clamp((d - 0.2 - i * 0.08) / 0.15) });
  });
  flat(c);
  if (t >= tc && P.big) text(c, P.big, W / 2, 1440, fit(c, P.big, 96, 940), T5.ORANGE5, { alpha: clamp(d / 0.15), blur: 40, shadow: 'rgba(0,0,0,0.85)' });
  T5.cFinish(c, R, t, tc, 900);
}

// ── Fork ────────────────────────────────────────────────────────────────────────────────────────
function fork(c, t, P, R) {
  const tc = P.tc;
  const s2 = P.shots[1]?.t ?? Infinity;
  bg(c);
  if (t < P.open) {
    T5.cCamera(c, t, tc, 1.04 + 0.03 * t);
    const first = t < s2;
    full(c, R, (first ? P.shots[0] : P.shots[1]).asset, { z: 1.12, place: [0.5, 0.36], grade: first ? 'warm' : 'documentary' });
    flat(c);
    if (first) card(c, t, P.shots[0], 0.1);
    else card(c, t, P.shots[1], s2 + 0.03);
    T5.cFinish(c, R, t, tc, 1000);
    return;
  }
  // The fork: two futures side by side; the weight swings on each word, then on the hit the road not taken goes dark.
  T5.cCamera(c, t, tc, 1.0);
  const sw = P.swings;
  const splitAt = (tt) => {
    const n = sw.filter((s) => tt >= s).length;
    const ln = (n % 2 ? 0.62 : 0.38) + 0.04 * Math.sin(tt * 9);
    return lerp(W / 2, ln * W, at(tt, sw[n - 1] ?? P.open, 0.18));
  };
  const split = t >= tc ? lerp(splitAt(tc - 0.001), W * 0.14, T5.EZ.out5((t - tc) / 0.45)) : splitAt(t);
  const open = at(t, P.open, 0.35);
  c.save();
  c.beginPath();
  c.moveTo(-100, -100);
  c.lineTo(split + 120, -100);
  c.lineTo(split - 120, H + 100);
  c.lineTo(-100, H + 100);
  c.clip();
  T5.cPhoto(c, R, P.left, Math.max(0, split - 120) / 2 - (W + 80) / 2 + 60, -40, W + 80, H + 80, { z: 1.1, place: [0.5, 0.36], grade: 'warm', extra: t >= tc ? `brightness(${lerp(1, 0.6, T5.EZ.out((t - tc) / 0.4))})` : '' });
  c.restore();
  c.save();
  c.beginPath();
  c.moveTo(split + 120, -100);
  c.lineTo(W + 100, -100);
  c.lineTo(W + 100, H + 100);
  c.lineTo(split - 120, H + 100);
  c.clip();
  T5.cPhoto(c, R, P.right, split + (W - split) / 2 - (W + 80) / 2, -40, W + 80, H + 80, { z: 1.15, place: [0.5, 0.36], grade: 'cool' });
  c.restore();
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.strokeStyle = `rgba(255,200,150,${0.8 * open})`;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(split + 120, 0);
  c.lineTo(split - 120, H);
  c.stroke();
  c.restore();
  flat(c);
  const lx = Math.max(160, split / 2);
  const rx = Math.min(W - 160, split + (W - split) / 2);
  const lw = Math.max(260, Math.min(2 * lx, split) - 30);
  const rw = Math.max(260, Math.min(2 * (W - rx), W - split) - 30);
  if (t < tc + 0.3) {
    const a = open * (t >= tc ? 1 - (t - tc) / 0.3 : 1);
    chip(c, R, P.chips[0], lx, 600, 170, a);
    text(c, P.options[0], lx, 740, fit(c, P.options[0], 40, lw), T5.PAPER5, { ls: 3, alpha: a * at(t, P.optionAt?.[0] ?? P.open, 0.25) });
  }
  chip(c, R, P.chips[1], rx, 600, 170, open);
  text(c, P.options[1], rx, 740, fit(c, P.options[1], 40, rw), T5.PAPER5, { ls: 3, alpha: open * at(t, P.optionAt?.[1] ?? P.open, 0.25) });
  // The one choosing stands between the two roads until he picks one.
  const d = t - tc;
  if (t < tc) print(c, R, P.subject, W / 2, 1040, 300, 360, 0, { grade: 'documentary', alpha: at(t, P.open, 0.3) });
  else {
    print(c, R, P.subject, W / 2, 1040 - 30 * T5.EZ.out5(d / 0.3), 300, 360, 0, { grade: 'warm' });
    text(c, P.big, W / 2, 1330, fit(c, P.big, 84, 940), T5.ORANGE5, { alpha: clamp((d - 0.1) / 0.2), blur: 40, shadow: 'rgba(0,0,0,0.85)' });
  }
  T5.cFinish(c, R, t, tc, 1300);
}

/** id → draw(c, t, plan, R). */
export const TEMPLATES_SIX = { redacted, deadline, vote, then_now: thenNow, table, fork };
/** Plate images each hook loads (assets/kit/hooks/plates/<name>.webp, noise*.png). */
export const PLATES_NEEDED_SIX = { redacted: [], deadline: [], vote: [], then_now: [], table: [], fork: [] };
/** Kit textures each hook draws with (assets/kit/textures/<name>.png). */
export const TEXTURES_NEEDED_SIX = { redacted: ['grain', 'paper'], deadline: ['grain'], vote: ['grain'], then_now: ['grain', 'paper'], table: ['grain', 'paper'], fork: ['grain'] };
