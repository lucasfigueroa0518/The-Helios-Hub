// Departures (scene hook, 2026-12-18; replaces Deadline): an ultimatum, a named hour, days running out. A dark station hall
// (plates/departures-key, generated photoreal set), a huge split-flap departures board under a station clock. Frame 1 is
// tight on the clock as its minute hand jumps; the camera tilts down to the board and each row clatters in letter by letter
// on its words (a company's logo card in its first cells), the clock jumping a minute closer on every row. The last row
// spins, its time ticks in, and on the charged words the answer locks in orange, every flap slams and the hall lights cut
// so only the board glows. Words only from the plan (labels, a clock time, the charged words); no faces. Contract: README.md.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, coverCrop, isLogoMedia, logoGround, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf } from '../plan-plates.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

// ── Drawing helpers (copied per scene, as the contract asks: no shared edits) ─────────────────────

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
  cold: { f: 'grayscale(.35) contrast(1.15) brightness(.85)', a: '#1c2c3c', b: '#4a5a6a', o: 0.45 },
};
const isLogo = (m) => m?.kind === 'logo' || m?.kind === 'headline' || (m?.flags ?? []).includes('logo');

function contain(c, im, x, y, w, h) {
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const k = Math.min(w / iw, h / ih);
  c.drawImage(im, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k);
}

/** A logo whole on its plate (white; a dark ground only under a light mark), never graded. */
function logoIn(c, R, id, x, y, w, h, pad = 0.7, alpha = 1) {
  const m = R.media[id] ?? {};
  const b = m.regions?.brightness;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = Number.isFinite(b) && b > 0.8 ? logoGround(m) : '#fff';
  c.fillRect(x, y, w, h);
  const im = R.soft(id);
  if (im) contain(c, im, x + (w * (1 - pad)) / 2, y + (h * (1 - pad)) / 2, w * pad, h * pad);
  c.restore();
}

/** A real photo filling a box under a grade, its subject kept in; a logo goes whole on its plate. */
function photo(c, R, id, x, y, w, h, o = {}) {
  const m = R.media[id] ?? {};
  if (isLogo(m)) return logoIn(c, R, id, x, y, w, h, o.pad ?? 0.7, o.alpha ?? 1);
  const im = R.soft(id);
  if (!im) return;
  const { z = 1, place = [0.5, 0.42], grade = 'documentary', alpha = 1, extra = '' } = o;
  const gr = GRADES[grade];
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const crop = coverCrop(m.width ? m : { ...m, width: iw, height: ih }, w, h, { zoom: z, place });
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha = alpha;
  c.filter = `${gr ? gr.f : ''} ${extra}`.trim() || 'none';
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
  c.textAlign = o.align ?? 'center';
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

/** The map from the unit square onto a quad [TL, TR, BR, BL] (a plane seen in perspective). */
function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2; const dx2 = x3 - x2; const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2; const dy2 = y3 - y2; const dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1; const b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1; const e = y3 - y0 + h * y3;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; };
}

/** A flat picture (a canvas or image region) laid onto a quad in perspective, in thin vertical strips, on top of the
 *  current transform (so the camera moves it with the plate). */
function mapQuad(c, src, sx, sy, sw, sh, quad, n = 80) {
  const P = homography(quad);
  const ws = sw / n;
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 1) / n;
    const [ax, ay] = P(u0, 0);
    const [bx, by] = P(u1, 0);
    const [cx, cy] = P(u0, 1);
    c.save();
    c.transform((bx - ax) / ws, (by - ay) / ws, (cx - ax) / sh, (cy - ay) / sh, ax, ay);
    c.drawImage(src, sx + i * ws, sy, Math.min(ws * 1.6, sw - i * ws), sh, 0, 0, Math.min(ws * 1.6, sw - i * ws), sh);
    c.restore();
  }
}

/** The camera at zoom Z on (cx, cy), kept inside the plate; a punch and shake on the hit, `kick` pixels of jolt. */
function cam(c, t, tc, Z, cx, cy, kick = 0) {
  const d = t - tc;
  let z = Z;
  let sx = 0;
  let sy = kick;
  if (d >= 0) z *= 1 + 0.1 * Math.exp(-d * 6);
  else if (d > -0.15) z *= 1 - 0.025 * ((d + 0.15) / 0.15);
  if (d >= 0 && d < 0.45) {
    const a = 24 * Math.exp(-d * 9);
    const r = rng(Math.floor(t * 60) + 11);
    sx = (r() - 0.5) * 2 * a;
    sy += (r() - 0.5) * 2 * a;
  }
  const hx = W / 2 / z;
  const hy = H / 2 / z;
  const x = clamp(cx, hx, W - hx);
  const y = clamp(cy, hy, H - hy);
  c.setTransform(z, 0, 0, z, W / 2 - x * z + sx, H / 2 - y * z + sy);
  return { z, x, y };
}

/** Vignette, the light at the open and on the hit, an anamorphic streak, moving grain. */
function finish(c, R, t, tc, o = {}) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  const v = c.createRadialGradient(W / 2, H * 0.52, H * 0.22, W / 2, H * 0.52, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${o.vignette ?? 0.7})`);
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  const d = t - tc;
  let fl = d >= 0 ? (o.flash ?? 0.5) * Math.exp(-d * 9) : 0;
  if (t < 0.2) fl = Math.max(fl, 0.2 * Math.exp(-t * 14));
  if (fl > 0.01) {
    c.fillStyle = `rgba(${o.flashCol ?? '255,236,214'},${fl})`;
    c.fillRect(0, 0, W, H);
  }
  const a = d >= 0 ? Math.exp(-d * 3.2) * (o.streak ?? 1) : 0;
  if (a > 0.01) {
    const cy = o.hitY ?? H / 2;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const [h, al, col] of [[220, 0.16, o.streakCol ?? '255,140,60'], [60, 0.4, '255,190,140'], [10, 0.85, '255,245,235']]) {
      const lg = c.createLinearGradient(0, 0, W, 0);
      lg.addColorStop(0, `rgba(${col},0)`);
      lg.addColorStop(0.5, `rgba(${col},${al * a})`);
      lg.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = lg;
      c.fillRect(0, cy - h / 2, W, h);
    }
    c.restore();
  }
  const grain = R.soft('tex:grain');
  if (grain) {
    const r = rng(Math.floor(t * 24) + 1);
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.4;
    c.translate(-r() * 400, -r() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W + 400, H + 400);
    c.restore();
  }
}

/** The plate under the camera, dimmed by `dark` (0 = as shot). */
function plate(c, R, name, dark = 0) {
  c.drawImage(R.plate(name), 0, 0, W, H);
  if (dark > 0.005) {
    c.fillStyle = `rgba(0,0,0,${dark})`;
    c.fillRect(-W, -H, 3 * W, 3 * H);
  }
}

/** The lab's mixer: `A` adds a sound at a gain; beds repeat their file; the 0.15 s breath before the hit stays clear. */
function mixer(p, bedLen = 4) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => {
    if (t + 0.01 < 0 || t > duration) return;
    out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead });
  };
  const bedA = (src, t, gain, len, file = bedLen) => { for (let s = t; s < t + len - 0.05; s += file - 0.15) A(src, s, gain, { trim: Math.min(file, t + len - s) }); };
  const riser = () => { const d = [3, 2.5, 2, 1.5, 1].find((x) => x <= gap - 0.05); if (d) A(CINE(`riser${Math.round(d * 10)}`), gap - d, 0.38); };
  const revcym = () => { const d = [1.6, 1, 0.5].find((x) => x <= gap - 0.05); if (d) A(CINE(`revcym${Math.round(d * 10)}`), gap - d, 0.42); };
  const done = () => out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
  return { A, bedA, riser, revcym, gap, done };
}

// ── Departures: the plan ────────────────────────────────────────────────────────────────────────

/** The plate's flap face [TL, TR, BR, BL] and station clock (centre, the 3 o'clock and 12 o'clock axes), in plate pixels. */
export const BOARD = [[150, 485], [945, 725], [958, 1090], [95, 942]];
export const CLOCK = { c: [615, 432], a3: [68, 4], a12: [-7.6, -72] };
/** The flat face the rows are drawn on before it is laid onto the board. */
const FW = 1800;
const FH = 800;
export const COLS = 13;
export const ROWS = 5;
/** Text starts after the logo/time column (3 cells and a gap) when it fits the rest. */
const TEXT_AT = 4;
const FLIP = 0.05;
const GAP = 0.2;
const TIME_RE = /^\s*(\d{1,2})[:.](\d{2})\s*(?:([ap])\.?\s*m\.?)?\s*$/i;

/** "5:01 P.M." → { label: '5:01', minute: 301 } on a 12-hour dial; null when it isn't a clock time. */
export function clockTime(s) {
  const m = TIME_RE.exec(String(s ?? ''));
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return { label: `${h % 12 === 0 && h ? 12 : h > 12 ? h - 12 : h}:${m[2]}`, minute: ((h % 12) * 60 + mm) };
}

/** A label laid into cells: start at the text column when it fits, else the row's start; words never cut. */
function layout(textIn, logo) {
  const s = textIn.replace(/\s+/g, ' ').trim();
  if (s.length <= COLS - TEXT_AT) return [{ text: s, col: TEXT_AT, logo }];
  if (s.length <= COLS) return [{ text: s, col: 0, logo: null }];
  const words = s.split(' ');
  for (let k = words.length - 1; k > 0; k--) {
    const a = words.slice(0, k).join(' ');
    const b = words.slice(k).join(' ');
    if (a.length <= COLS && b.length <= COLS) return [{ text: a, col: a.length <= COLS - TEXT_AT ? TEXT_AT : 0, logo: a.length <= COLS - TEXT_AT ? logo : null }, { text: b, col: b.length <= COLS - TEXT_AT ? TEXT_AT : 0, logo: null }];
  }
  return null;
}

function departuresPlan(choice, env) {
  const { duration, media, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: GAP });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i], m: media[b.asset] }));
  const all = labelsOf(choice, env);
  const timeLab = all.find((l) => clockTime(l.text));
  const charged = chargedAt(choice, env, beats[beats.length - 1].t);
  const tc = tcWithin(charged, 1.2, duration, 0.9);
  const time = timeLab ? clockTime(timeLab.text) : null;
  // The answer: the charged words (a figure compact), on the last row with the time, in orange.
  let answer = hitWord(choice.charged);
  let finalRows = [];
  if (answer) {
    const lay = answer.length <= COLS - TEXT_AT - 1 && time ? [{ text: answer, col: TEXT_AT + 1 }] : layout(answer, null);
    if (!lay) { report(`hook_label_long: the answer "${answer}" doesn't fit the board; the lights carry the hit`); answer = null; }
    else finalRows = lay.map((r, i) => ({ text: r.text, col: r.col, time: i === lay.length - 1 && r.col > TEXT_AT && time ? time.label : null }));
  }
  if (!finalRows.length) finalRows = [{ text: '', col: TEXT_AT, time: time?.label ?? null }];
  const room = ROWS - finalRows.length;
  const spinMax = tc - 0.3;
  // The rows: every other label on its word, top to bottom, at least GAP apart; a long one takes two rows.
  const rows = [];
  for (const l of all) {
    if (l === timeLab || (answer && l.text === answer)) continue;
    let t = l.t;
    const prev = rows[rows.length - 1];
    if (prev && t < prev.t + GAP) t = round(prev.t + GAP);
    if (t >= spinMax) { report(`hook_label_late: "${l.text}" lands after the board's build; the answer carries the end`); continue; }
    const lay = layout(l.text, null);
    if (!lay) { report(`hook_label_long: "${l.text}" doesn't fit a row of ${COLS}`); continue; }
    if (rows.length + lay.length > room) { report(`hook_crowded: "${l.text}" has no row left on the board`); continue; }
    lay.forEach((r, k) => rows.push({ t: round(t + k * 0.12), text: r.text, col: r.col, logo: null, for: l.for }));
  }
  // Logos sit in their row's first cells (a row captioning them, else the nearest free row); photos aren't on a flap board.
  for (const b of beats) {
    if (!isLogoMedia(b.m)) { report(`hook_photo_unused: ${b.asset} is a photo; the departures board shows only logos and words`); continue; }
    let r = rows.find((x) => x.for === b.asset && !x.logo && x.col === TEXT_AT);
    r ??= rows.filter((x) => !x.logo && x.col === TEXT_AT && Math.abs(x.t - b.t) < 0.35).sort((p, q) => Math.abs(p.t - b.t) - Math.abs(q.t - b.t))[0];
    if (!r && b.t < spinMax && rows.length < room) { r = { t: b.t, text: '', col: TEXT_AT, logo: null, for: b.asset }; rows.push(r); rows.sort((p, q) => p.t - q.t); }
    if (r) r.logo = b.asset;
  }
  rows.forEach((r, i) => { r.k = i; if (i && r.t < rows[i - 1].t + 0.12) r.t = round(rows[i - 1].t + 0.12); });
  const lastRow = rows.length ? rows[rows.length - 1].t : 0;
  const spinAt = round(clamp(Math.max(lastRow + 0.35, tc - 0.75), 0.15, tc - 0.15));
  const final = finalRows.map((r, i) => ({ ...r, k: rows.length + i }));
  // Each row settles letter by letter on its word; a logo card drops first.
  const cells = [];
  for (const r of rows) {
    if (r.logo) cells.push({ k: r.k, col: 0, span: TEXT_AT - 1, logo: r.logo, start: r.t, settle: round(r.t + 0.06) });
    [...r.text].forEach((ch, j) => { if (ch !== ' ') cells.push({ k: r.k, col: r.col + j, ch, start: r.t, settle: round(r.t + 0.1 + 0.035 * j) }); });
  }
  // The last row: the time ticks in letter by letter, then the answer locks on the hit, all at once.
  for (const r of final) {
    if (r.time) [...r.time].forEach((ch, j, a) => cells.push({ k: r.k, col: j, ch, start: spinAt, settle: round(lerp(spinAt + 0.12, tc - 0.17, a.length > 1 ? j / (a.length - 1) : 1)) }));
    [...r.text].forEach((ch, j) => { if (ch !== ' ') cells.push({ k: r.k, col: r.col + j, ch, start: spinAt, settle: tc, hot: true }); });
  }
  // The station clock: the minute hand jumps a minute closer on every step, the last onto the hour named (or the top).
  const target = time?.minute ?? 0;
  const steps = [...new Set([0.05, ...rows.map((r) => r.t).filter((t) => t > 0.2), spinAt, tc])].sort((a, b) => a - b);
  const clock = { from: target - steps.length, steps: steps.map((t, i) => ({ t, minute: target - (steps.length - 1 - i) })) };
  const settles = cells.filter((x) => !x.hot && x.settle < tc - 0.16).map((x) => x.settle);
  const soundBeats = rows.map((r) => r.t);
  const out = {
    id: 'departures', duration, tc, rows, final, cells, spinAt, clock, answer, time: time?.label ?? null,
    soundBeats, sound: { rows: soundBeats, logos: cells.filter((x) => x.logo).map((x) => x.start), settles, steps, spinAt },
    pulse: { beats: [...soundBeats, spinAt].filter((t) => t > 0.12 && t < tc), charged: tc },
  };
  out.visual = visualOf(out);
  return out;
}

/** A logo card's leaf takes this long to fall (cellState). */
const CARD_FALL = 0.09;

/**
 * Every visual change the draw shows, in time order (scenes/foley.js): the clock's minute hand on each jump, each camera move
 * starting (the draw's own stops: the tilt down from the clock, the pan to each row), each row starting to turn, each logo
 * card landing, each row's word completing as its last letter settles, the last row spinning, the hit (the answer locks, the
 * lights cut). Changes on the same frame are one entry. Pure.
 */
function visualOf(P) {
  const { tc } = P;
  const raw = [];
  P.clock.steps.forEach((s, i) => { if (s.t < tc - 0.01) raw.push({ t: s.t, kind: 'clock', i, what: 'the minute hand jumps' }); });
  stops(P).forEach((s, i) => { if (i && s.t < tc - 0.01) raw.push({ t: round(s.t), kind: i === 1 ? 'tilt' : 'pan', i, what: i === 1 ? 'the camera tilts down from the clock to the board' : 'the camera pans to the next row' }); });
  for (const r of P.rows) {
    raw.push({ t: r.t, kind: 'row', i: r.k, what: `row ${r.k + 1} starts turning` });
    const mine = P.cells.filter((x) => x.k === r.k);
    if (r.logo) raw.push({ t: round(r.t + CARD_FALL), kind: 'card', i: r.k, what: `row ${r.k + 1}'s logo card drops into place` });
    const letters = mine.filter((x) => !x.logo);
    if (letters.length) raw.push({ t: Math.max(...letters.map((x) => x.settle)), kind: 'word', i: r.k, what: `"${r.text}" is complete` });
  }
  if (P.spinAt < tc - 0.01) raw.push({ t: P.spinAt, kind: 'spin', what: 'the last row spins' });
  const timeCells = P.cells.filter((x) => x.k === P.final[P.final.length - 1].k && !x.hot && x.settle < tc);
  if (timeCells.length) raw.push({ t: Math.max(...timeCells.map((x) => x.settle)), kind: 'word', i: ROWS, what: `the time ${P.time} is in` });
  raw.push({ t: tc, kind: 'hit', what: 'the answer locks in orange, every flap slams, the hall lights cut' });
  raw.sort((a, b) => a.t - b.t);
  const out = [];
  for (const v of raw) {
    const last = out[out.length - 1];
    if (last && v.t - last.t < 0.02) { last.what += `; ${v.what}`; last.kinds.push(v.kind); continue; }
    out.push({ t: v.t, what: v.what, kind: v.kind, kinds: [v.kind], i: v.i });
  }
  return out;
}

export const plan = departuresPlan;

// ── Departures: the score ───────────────────────────────────────────────────────────────────────

const SC = (n) => CINE(`sc-departures-${n}`);
/** The recorded station (Higgsfield, voice-screened; lib/reel-ai-drama/hooks/scenes/recorded.mjs): the marble hall (a 10 s
 *  bed), a split-flap board cascading and settling, the clock's minute hand jumping, the hall lights cutting. */
const REC = (n) => SC(`rec-${n}`);
const REC_BED = 10;
export const sfx = ['hall', 'flap', 'flapbig', 'clatter', 'tock', 'tick', 'chime', 'chimelow', 'slam', 'lightsout', 'rec-hall', 'rec-flaps', 'rec-clock', 'rec-lightsout', 'rec-chime', 'rec-steps', 'rec-wheels', 'rec-horn', 'rec-brakes', 'rec-jump1', 'rec-jump2', 'rec-tilt', 'rec-glide', 'rec-cascade1', 'rec-cascade2', 'rec-card1', 'rec-card2', 'rec-flap1', 'rec-flap2', 'rec-flap3', 'rec-board', 'rec-clunk1', 'rec-clunk2', 'rec-clunk3'].map((n) => `sc-departures-${n}`);

function departuresScore(p) {
  const { duration, tc } = p;
  const { rows, logos, settles, steps, spinAt } = p.sound;
  const { A, bedA, riser, revcym, gap, done } = mixer(p);
  // The hall: its air, a chime from the station, the clock's first jump.
  A(CINE('boom'), 0, 0.55); A(CINE('sub'), 0, 0.4); A(SC('chime'), 0, 0.32); A(CINE('crack'), 0, 0.2);
  bedA(SC('hall'), 0, 0.55, gap); A(CINE('drone'), 0.3, 0.12, { trim: gap - 0.3 });
  // The clock: a soft tick every quarter second, louder toward the hit, and a tock on each minute.
  for (let t = 0.2; t < gap - 0.05; t += 0.2) A(SC('tick'), t, 0.18 + 0.25 * (t / gap));
  // A far board across the hall turning over now and then, so a long, sparse line still has the station's life.
  for (let t = 0.45; t < spinAt - 0.2; t += 0.45) if (!rows.some((r) => Math.abs(r - t) < 0.2)) A(SC('flap'), t, 0.12);
  steps.forEach((t, i) => { if (t < tc - 0.01) A(SC('tock'), t, 0.5 + 0.05 * i); });
  // Every row: the clatter of its flaps, then a click as each letter lands; a heavier flap for a logo card.
  rows.forEach((t, i) => { A(SC('clatter'), t, 0.62); A(CINE('air'), t - 0.12, 0.14 + 0.04 * i); A(CINE(['pulse65', 'pulse98', 'pulse131', 'pulse196'][Math.min(i, 3)]), t, 0.34); });
  logos.forEach((t) => A(SC('flapbig'), t + 0.04, 0.7));
  settles.forEach((t, i) => A(SC('flap'), t, 0.3 + 0.08 * (i % 3)));
  // The last row spins: clatter on clatter into the breath.
  for (let t = spinAt; t < gap - 0.05; t += 0.16) A(SC('clatter'), t, 0.45 + 0.25 * ((t - spinAt) / Math.max(0.1, gap - spinAt)));
  // The recorded station under it all: the hall from the first frame; the real minute hand on every jump the clock shows;
  // the real board cascading as each row starts turning and as the last row spins.
  bedA(REC('hall'), 0, 0.5, gap, REC_BED);
  steps.forEach((t, i) => { if (t < tc - 0.01) A(REC('clock'), t, 0.42 + 0.04 * i); });
  rows.forEach((t) => A(REC('flaps'), t, 0.42));
  if (spinAt < gap - 0.05) A(REC('flaps'), spinAt, 0.5);
  riser(); revcym();
  // The hit: every flap slams, the minute lands, the hall lights cut, the answer stands alone.
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(SC('slam'), tc, 0.95); A(SC('tock'), tc, 0.75); A(SC('lightsout'), tc + 0.02, 0.85);
  A(PL('chminor'), tc, 0.5); A(CINE('braam'), tc, 0.4); A(CINE('ring'), tc, 0.2); A(FOLEY.whooshC[0], tc - 0.06, 0.38, { lead: true }); A(CINE('whoosh'), tc, 0.45);
  A(SC('chimelow'), tc + 0.18, 0.32); A(PL('tom65'), tc + 0.35, 0.28); A(CINE('boom'), tc + 1, 0.2);
  bedA(SC('hall'), tc + 0.2, 0.3, duration - tc - 0.2);
  // the hit, recorded: the whole board slamming over, the minute hand landing, the breaker and the hum dying; then the
  // hall's air back, quieter, in the dark
  A(REC('flaps'), tc, 0.7); A(REC('clock'), tc, 0.6); A(REC('lightsout'), tc + 0.02, 0.75);
  bedA(REC('hall'), tc + 0.25, 0.32, duration - tc - 0.25, REC_BED);
  foley(p, A, gap);
  return done();
}
const PL = (name) => CINE(`pl-${name}`);

/**
 * Round 3 (Lucas, 2026-12-18: "every single visual change or hit or picture change to have some sort of small sound
 * effect. Do not use the same one for all of them… use proper foley"): the station's life (a wordless chime, hurried
 * footsteps, a suitcase rolling past, a far train horn, brakes in the dark after the hit) and its own small sound on every
 * change in `p.visual`, started on its frame: a single row's cascade is not a card's heavy drop is not a whole board
 * turning; the clock clunks on varied jumps; the camera moves on air; the hall's light banks clunk off one by one on the
 * hit. Layered on everything above: never fewer sounds.
 */
function foley(p, A, gap) {
  const { tc, duration } = p;
  // The station around the board (anything long that starts before the hit stops at the breath).
  const pre = (t) => ({ trim: Math.max(0.1, round(gap - t)) });
  A(REC('chime'), 0.25, 0.26, pre(0.25));
  if (gap > 1.4) A(REC('steps'), round(gap * 0.3), 0.22, pre(gap * 0.3));
  if (gap > 1.0) A(REC('wheels'), round(gap * 0.55), 0.2, pre(gap * 0.55));
  if (gap > 1.8) A(REC('horn'), round(gap * 0.7), 0.2, pre(gap * 0.7));
  if (duration - tc > 0.6) A(REC('brakes'), round(tc + 0.55), 0.22);
  const clock = rotor(['jump1', 'jump2', 'clock']);
  const pan = rotor(['glide', 'tilt']);
  const row = rotor(['cascade1', 'cascade2']);
  const card = rotor(['card1', 'card2']);
  const word = rotor(['flap1', 'flap2', 'flap3']);
  for (const v of p.visual) {
    const k = v.kinds;
    if (k.includes('clock')) A(REC(clock()), v.t, 0.3);
    if (k.includes('tilt')) A(REC('tilt'), v.t, 0.32);
    if (k.includes('pan')) A(REC(pan()), v.t, 0.26);
    if (k.includes('row')) A(REC(row()), v.t, 0.34);
    if (k.includes('card')) A(REC(card()), v.t, 0.42);
    if (k.includes('word')) A(REC(word()), v.t, 0.36);
    if (k.includes('spin')) A(REC('board'), v.t, 0.4, pre(v.t));
    if (k.includes('hit')) {
      // the lights: bank after bank clunking off across the hall, nearest first, each farther and softer
      ['clunk1', 'clunk2', 'clunk3', 'clunk1'].forEach((n, i) => A(REC(n), v.t + [0, 0.09, 0.2, 0.33][i], [0.7, 0.5, 0.38, 0.26][i], { lead: i === 0 }));
      A(REC('board'), v.t, 0.5, { lead: true });
    }
  }
}

export const score = departuresScore;

// ── Departures: the picture ─────────────────────────────────────────────────────────────────────

const CHARS = 'ABCDEFGHIJKLMNOPRSTUVWXYZ0123456789';
const CW = (FW - 48) / COLS;
const CH = (FH - 40) / ROWS;
const cellBox = (k, col, span = 1) => [24 + col * CW + 3, 20 + k * CH + 4, span * CW - 6, CH - 8];

/** One flap: `next` showing above, `prev` below, the leaf falling between them at phase p (1 = settled). */
function flap(g, x, y, w, h, next, prev, p) {
  const mid = y + h / 2;
  const half = (paint, top, sy = 1) => {
    g.save();
    g.beginPath();
    g.rect(x, top ? y : mid, w, h / 2);
    g.clip();
    if (sy !== 1) { g.translate(0, mid); g.scale(1, Math.max(0.001, sy)); g.translate(0, -mid); }
    paint(g, x, y, w, h, top);
    g.restore();
  };
  half(next, true);
  half(p >= 1 ? next : prev, false);
  if (p < 1) {
    if (p < 0.5) half(prev, true, Math.cos(p * Math.PI));
    else half(next, false, -Math.cos(p * Math.PI));
  }
  g.fillStyle = 'rgba(0,0,0,0.85)';
  g.fillRect(x, mid - 1.5, w, 3);
}

const tile = (lit) => (g, x, y, w, h, top) => {
  const lg = g.createLinearGradient(0, y, 0, y + h);
  lg.addColorStop(0, top ? '#2a2d31' : '#1d1f22');
  lg.addColorStop(1, top ? '#1f2225' : '#141518');
  g.fillStyle = lg;
  g.fillRect(x, y, w, h);
  if (lit) { g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x, y, w, 3); }
};
/** How the flat face lands on screen at a point: the board's local map (flat px → plate px) as a canvas matrix [a, b, c, d]. */
const FACE_Q = homography(BOARD);
const jacobian = (fx, fy) => {
  const e = 2;
  const [x0, y0] = FACE_Q(fx / FW, fy / FH);
  const [x1, y1] = FACE_Q((fx + e) / FW, fy / FH);
  const [x2, y2] = FACE_Q(fx / FW, (fy + e) / FH);
  return [(x1 - x0) / e, (y1 - y0) / e, (x2 - x0) / e, (y2 - y0) / e];
};
/** The matrix that undoes the board's slant at a cell, so its letter stands upright and unsheared on screen (the board is
 *  seen steeply from below-left; letters printed flat on it slant down the rows and read poorly). Same area as before. */
const UPRIGHT = new Map();
export function uprightAt(fx, fy) {
  const key = `${Math.round(fx)}:${Math.round(fy)}`;
  let m = UPRIGHT.get(key);
  if (!m) {
    const [a, b, c, d] = jacobian(fx, fy);
    const det = a * d - b * c || 1e-9;
    const s = Math.sqrt(Math.abs(det));
    m = [(s * d) / det, (-s * b) / det, (-s * c) / det, (s * a) / det];
    UPRIGHT.set(key, m);
  }
  return m;
}
const glyph = (ch, color, glow) => (g, x, y, w, h, top) => {
  tile(true)(g, x, y, w, h, top);
  if (!ch || ch === ' ') return;
  const [a, b, c, d] = uprightAt(x + w / 2, y + h / 2);
  g.save();
  g.translate(x + w / 2, y + h / 2);
  g.transform(a, b, c, d, 0, 0);
  g.font = `700 ${Math.round(h * 0.8)}px ${ROB}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (glow) { g.shadowColor = glow; g.shadowBlur = 26; }
  g.fillStyle = color;
  g.fillText(ch, 0, h * 0.04);
  g.restore();
};
/** A company's card in a row's first cells, fitted by the shared rule (scenes/fit.js): the card at its on-screen size (the
 *  board's local scale at a typical 1.25 camera zoom), read at a glance, under the hall's light. Logos are never cropped. */
const card = (R, id) => (g, x, y, w, h) => {
  const im = R.soft(id);
  if (!im) return;
  const [a, b, c, d] = jacobian(x + w / 2, y + h / 2);
  const k = 1.25 * Math.sqrt(Math.abs(a * d - b * c));
  const key = `${id}:${Math.round(w)}x${Math.round(h)}`;
  const fits = (R._depFit ??= new Map());
  if (!fits.has(key)) fits.set(key, fitRecipe(R.media[id] ?? {}, { w: w * k, h: h * k, role: 'card', light: 0.6 }));
  drawFit(g, im, fits.get(key), x, y, w, h);
};
const blank = tile(false);

/** What a flap cell shows at t: blank before its row, spinning through letters, then its own letter (or logo card). */
function cellState(cell, t, R) {
  const r = rng((cell.k + 1) * 977 + cell.col * 131);
  const seq = [];
  for (let i = 0; i < 60; i++) seq.push(CHARS[Math.floor(r() * CHARS.length)]);
  const color = cell.hot ? ORANGE : PAPER;
  const final = cell.logo ? card(R, cell.logo) : glyph(cell.ch, color, cell.hot ? 'rgba(255,94,26,0.9)' : null);
  if (t < cell.start) return null;
  if (cell.logo) { const p = (t - cell.start) / 0.09; return { next: final, prev: blank, p: Math.min(1, p) }; }
  const spin = (i) => glyph(seq[i % seq.length], 'rgba(254,249,243,0.9)', null);
  if (t < cell.settle) {
    const k = Math.floor((t - cell.start) / FLIP);
    return { next: spin(k), prev: k ? spin(k - 1) : blank, p: ((t - cell.start) % FLIP) / FLIP };
  }
  const k = Math.max(0, Math.floor((cell.settle - cell.start) / FLIP) - 1);
  const p = (t - cell.settle) / FLIP;
  return { next: final, prev: cell.settle > cell.start ? spin(k) : blank, p: Math.min(1, p) };
}

/** The flat board face at t: every cell, lit from the hall's top left until the lights cut, then glowing on its own. */
function face(R, P, t) {
  const fc = R.canvas('departures-face', FW, FH);
  const g = fc.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#08090a';
  g.fillRect(0, 0, FW, FH);
  const taken = new Set();
  for (const cell of P.cells) {
    const s = cellState(cell, t, R);
    for (let j = 0; j < (cell.span ?? 1); j++) taken.add(`${cell.k}:${cell.col + j}`);
    const [x, y, w, h] = cellBox(cell.k, cell.col, cell.span ?? 1);
    if (!s) { flap(g, x, y, w, h, blank, blank, 1); continue; }
    flap(g, x, y, w, h, s.next, s.prev, s.p);
  }
  for (let k = 0; k < ROWS; k++) for (let col = 0; col < COLS; col++) {
    if (taken.has(`${k}:${col}`)) continue;
    const [x, y, w, h] = cellBox(k, col);
    flap(g, x, y, w, h, blank, blank, 1);
  }
  const d = t - P.tc;
  const lit = d >= 0 ? 0 : 1;
  const lg = g.createLinearGradient(0, 0, FW, FH * 0.6);
  lg.addColorStop(0, `rgba(255,250,240,${0.06 * lit})`);
  lg.addColorStop(1, `rgba(0,0,0,${0.28 * lit + 0.1})`);
  g.fillStyle = lg;
  g.fillRect(0, 0, FW, FH);
  return fc;
}

/** The station clock, its face redrawn over the plate's, the minute hand jumping with a small bounce. */
function clock(c, P, t, dim) {
  const { c: [cx, cy], a3, a12 } = CLOCK;
  let minute = P.clock.from;
  let since = 9;
  for (const s of P.clock.steps) if (t >= s.t) { minute = s.minute; since = t - s.t; }
  const prevMin = minute - 1;
  const jump = since < 0.14 ? 1 + Math.sin(clamp(since / 0.14) * Math.PI) * 0.35 * (1 - since / 0.14) : 1;
  const mm = since < 0.03 ? lerp(prevMin, minute, since / 0.03) : prevMin + jump;
  const mAng = (mm / 60) * 2 * Math.PI;
  const hAng = ((mm / 60) / 12) * 2 * Math.PI;
  c.save();
  c.transform(a3[0], a3[1], a12[0], a12[1], cx, cy);
  const fg = c.createRadialGradient(-0.35, 0.3, 0.1, 0, 0, 1.15);
  fg.addColorStop(0, '#f2efe6');
  fg.addColorStop(1, '#c9c4b8');
  c.fillStyle = fg;
  c.beginPath();
  c.arc(0, 0, 1.13, 0, 2 * Math.PI);
  c.fill();
  c.fillStyle = '#1d2024';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * 2 * Math.PI;
    const big = i % 5 === 0;
    c.save();
    c.rotate(-a);
    c.fillRect(big ? -0.035 : -0.012, big ? 0.72 : 0.9, big ? 0.07 : 0.024, big ? 0.3 : 0.12);
    c.restore();
  }
  const hand = (ang, len, wid, col) => { c.save(); c.rotate(-ang); c.fillStyle = col; c.fillRect(-wid / 2, -0.18, wid, len + 0.18); c.restore(); };
  hand(hAng, 0.6, 0.085, '#16181b');
  hand(mAng, 0.93, 0.06, '#16181b');
  const sAng = (t / 60) * 2 * Math.PI + 0.9;
  hand(sAng, 0.95, 0.018, '#2b2d31');
  c.fillStyle = '#16181b';
  c.beginPath();
  c.arc(0, 0, 0.05, 0, 2 * Math.PI);
  c.fill();
  if (dim > 0) { c.fillStyle = `rgba(0,0,0,${dim})`; c.fillRect(-1.3, -1.3, 2.6, 2.6); }
  c.restore();
}

/** The camera's stops: tight on the clock, a tilt down to the first row, then each row on its word, the last at the hit. */
function stops(P) {
  const Q = homography(BOARD);
  const aim = (k, col0, col1) => Q(((24 + ((col0 + col1) / 2) * CW) / FW), (20 + (k + 0.5) * CH) / FH);
  const rowAim = (r) => aim(r.k, r.logo ? 0 : r.col, r.col + Math.max(1, r.text.length));
  const out = [{ t: 0, z: 2.3, p: CLOCK.c }];
  P.rows.forEach((r, i) => out.push({ t: Math.max(i ? r.t - 0.08 : 0.08, out[out.length - 1].t + 0.12), z: 1.24 + 0.025 * i, p: rowAim(r) }));
  const f = P.final[P.final.length - 1];
  out.push({ t: Math.max(P.spinAt - 0.08, out[out.length - 1].t + 0.12), z: 1.26, p: aim(f.k, f.time ? 0 : f.col, f.col + Math.max(4, f.text.length)) });
  if (f.text) out.push({ t: P.tc, z: 1.2, p: aim(f.k, f.time ? 0 : f.col, f.col + f.text.length) });
  return out;
}

function departuresDraw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  P._stops ??= stops(P);
  const S = P._stops;
  let i = 0;
  while (i + 1 < S.length && t >= S[i + 1].t) i++;
  const a = S[i];
  const b = S[i + 1];
  // Ease from the last stop to this one over 0.3 s (the first tilt from the clock a little longer); a slow push at each.
  const prev = S[Math.max(0, i - 1)];
  const span = i === 1 ? 0.36 : 0.28;
  const e = i === 0 ? 1 : E.inout((t - a.t) / span);
  const from = i === 0 ? a : prev;
  let z = lerp(from.z, a.z, e) * (1 + 0.035 * clamp((t - a.t) / Math.max(0.2, (b?.t ?? tc) - a.t)));
  const x = lerp(from.p[0], a.p[0], e);
  const y = lerp(from.p[1], a.p[1], e);
  if (d >= 0) z *= 1 + 0.04 * clamp(d / 1.5);
  const lastSettle = P.cells.reduce((m, x2) => (t >= x2.settle ? Math.max(m, x2.settle) : m), -9);
  cam(c, t, tc, z, x, y, 3 * Math.exp(-(t - lastSettle) / 0.05));
  plate(c, R, 'departures-key', 0.08);
  const dark = d >= 0 ? 0.82 * E.out(d / 0.08) : 0;
  clock(c, P, t, dark * 0.9);
  if (dark > 0) { c.fillStyle = `rgba(0,0,0,${dark})`; c.fillRect(-W, -H, 3 * W, 3 * H); }
  const fc = face(R, P, t);
  mapQuad(c, fc, 0, 0, FW, FH, BOARD, 90);
  // After the hit only the board glows: its light spills on the steel around it and the answer burns orange.
  if (d >= 0) {
    const Q = homography(BOARD);
    const [gx, gy] = Q(0.5, 0.5);
    c.save();
    c.globalCompositeOperation = 'screen';
    const rg = c.createRadialGradient(gx, gy, 60, gx, gy, 760);
    rg.addColorStop(0, `rgba(255,150,90,${0.16 * Math.min(1, d / 0.1)})`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = rg;
    c.fillRect(gx - 800, gy - 800, 1600, 1600);
    c.restore();
  }
  finish(c, R, t, tc, { hitY: H / 2, streak: 0.55, flash: 0.22 });
}

export const draw = departuresDraw;
export const plates = ['departures-key'];
export const textures = ['grain'];
export const opening = { name: 'cine/boom', level_db: -1.4 };
