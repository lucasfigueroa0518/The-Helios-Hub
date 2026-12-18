// Courtroom (scene hook, 2026-12-18): a lawsuit, testimony, a trial. Contract: scenes/README.md.
// The place: a wood-panelled court, the evidence monitor beside the witness stand, the judge's empty chair and gavel at the
// bench (plates/courtroom-key). The camera opens on the room from the gallery aisle and pushes in on the evidence monitor;
// each exhibit comes up on it on its words and gets its "EXHIBIT A" sticker slapped on, a jolt and a click each; a clock
// ticks faster under a heartbeat while the gavel lifts. The hit: the gavel comes down, the monitor shows the charged word,
// the bench lamps flare. Names are printed on the exhibit itself, the letters on the stickers, the word on the monitor.

import { CINE, FOLEY, H, W, beatTimes, chargedAt, clamp, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
import { E, ORANGE, PAPER, PRAG, ROB, bg, cam, camAt, cleanKeys, dust, finish, fitLines, fitPhoto, fitSize, glow, lerp, mixer, pulseFor, quadPath, rng, rollT, text, textLines, visualOf, warp } from './fight_night.js';
import { rotor } from './foley.js';

const PLATE = 'courtroom-key';
const N = (name) => CINE(`sc-courtroom-${name}`);
/** The place in 1080×1920 frame pixels (plates/courtroom-key). */
export const GEO = {
  // the evidence monitor's glass, [TL, TR, BR, BL]
  monitor: [[166, 979], [436, 981], [435, 1140], [166, 1157]],
  // the gavel lying on its block: the head's centre, the handle's end (the pivot it swings on), the block
  gavelHead: [653, 1037],
  gavelEnd: [599, 1058],
  gavelShape: [[597, 1055], [643, 1038], [643, 1023], [665, 1023], [665, 1050.5], [643, 1050.5], [643, 1044], [599, 1061]],
  block: [637, 1049, 38, 10.5],
  // the gavel's patch (covered with the panel behind it, then redrawn moving) and where the panel is clean
  patch: [596, 1020, 70, 38],
  clean: [684, 1020, 3, 38],
  lamps: [[710, 976], [854, 1032], [340, 860], [740, 860]],
  open: { z: 1.12, x: 540, y: 1120 },
  exhibit: { z: 2.4, x: 301, y: 1066 },
  bench: { z: 1.8, x: 402, y: 1056 },
  // the strike in close-up (the gavel and its block filling the frame's middle), then the monitor dead centre for the word
  gavelCam: { z: 5.2, x: 630, y: 1032 },
  wordCam: { z: 3.0, x: 301, y: 1066 },
};
const MON_W = 860;
const MON_H = 580;
const LETTERS = 'ABCDEFGH';
/** The sticker lands this long after its exhibit; the gavel swings down over the last SWING s; the camera whips back WHIP s after. */
const STICK = 0.08;
const SWING = 0.07;
const WHIP = 0.1;

// ── Plan ───────────────────────────────────────────────────────────────────────────────────────

export function plan(choice, env) {
  const { duration, media, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: 0.2 });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] }));
  const tc = tcWithin(chargedAt(choice, env, beats[beats.length - 1].t), 1.4, duration, 0.9);
  const labels = labelsOf(choice, env);
  const roles = new Map();
  for (const l of labels) if (l.for && !roles.has(l.for)) roles.set(l.for, l.text);
  // Exhibits on their words, lettered in order; a picture shown twice keeps its letter. A late one is the hit's own.
  const exhibits = [];
  const letterOf = new Map();
  for (const b of beats) {
    if (b.t >= tc - 0.22) { report(`hook_beat_late: ${b.asset} lands in the breath before the gavel; it is not an exhibit`); continue; }
    const prev = exhibits[exhibits.length - 1];
    let t = b.t;
    if (prev && t - prev.t < 0.22) t = round(prev.t + 0.22);
    if (t >= tc - 0.22) { report(`hook_crowded: ${b.asset} has no room before the gavel`); continue; }
    if (!letterOf.has(b.asset)) letterOf.set(b.asset, LETTERS[Math.min(letterOf.size, LETTERS.length - 1)]);
    exhibits.push({ t, asset: b.asset, letter: letterOf.get(b.asset), name: roles.get(b.asset) ?? (personName(media[b.asset]) || null) });
  }
  if (!exhibits.length) exhibits.push({ t: 0.05, asset: beats[0].asset, letter: 'A', name: roles.get(beats[0].asset) ?? (personName(media[beats[0].asset]) || null) });
  // Frame 1 is alive: the first exhibit is up by 0.17 s.
  exhibits[0].t = round(clamp(Math.min(exhibits[0].t, 0.17), 0.05, tc - 0.3));
  // A free label is typed onto the exhibit showing on its word (its caption), or opens a text exhibit of its own.
  for (const l of labels.filter((x) => !x.for)) {
    if (l.t >= tc - 0.1) { report(`hook_label_late: "${l.text}" lands after the build; the gavel's word carries the end`); continue; }
    const on = [...exhibits].reverse().find((e) => e.t <= l.t + 0.05);
    if (on && !on.caption) on.caption = { t: Math.max(on.t, l.t), text: l.text };
  }
  // The camera: the room from the gallery, a push to the monitor by 0.55 s, a jolt on every exhibit, then as the gavel lifts
  // it moves in on the gavel (the strike fills the frame), and whips back to the monitor, dead centre, for the word.
  const lift = round(Math.max(exhibits[exhibits.length - 1].t + 0.12, tc - 0.5));
  const keys = cleanKeys([
    { t: 0, ...GEO.open },
    { t: Math.max(0.5, Math.min(0.62, exhibits[0].t + 0.4)), ...GEO.exhibit, ease: E.out5 },
    { t: lift, ...GEO.exhibit, z: GEO.exhibit.z * 1.04 },
    { t: tc - 0.02, ...GEO.gavelCam },
    { t: tc + WHIP, ...GEO.gavelCam, z: GEO.gavelCam.z * 1.02 },
    { t: tc + 0.34, ...GEO.wordCam, ease: E.out5 },
    { t: duration, ...GEO.wordCam, z: GEO.wordCam.z * 1.03 },
  ]);
  // The clock under the build, ticking faster; a heartbeat from the second exhibit on.
  const ticks = rollT(0.3, tc - 0.18, Math.max(5, Math.min(14, Math.round((tc - 0.3) / 0.2))));
  const hearts = [];
  for (let t = (exhibits[1]?.t ?? 0.6) + 0.1; t < tc - 0.3; t += Math.max(0.36, 0.62 - 0.08 * hearts.length)) hearts.push(round(t));
  const soundBeats = exhibits.map((e) => e.t);
  // Every change the viewer sees (scenes/foley.js), each answered by its own sound in the score: the times are draw's own
  // (the sticker 0.08 s after its exhibit, the gavel's swing 0.07 s before the strike, the whip back 0.1 s after it).
  const visual = visualOf([
    { t: 0, kind: 'open', what: 'the court from the gallery aisle; the camera starts its push to the monitor' },
    ...exhibits.map((e, i) => ({ t: e.t, kind: 'exhibit', i, what: `exhibit ${e.letter} flashes up on the monitor${e.name ? `, "${e.name}" under it` : ''}; the camera jolts` })),
    ...exhibits.map((e, i) => ({ t: round(e.t + STICK), kind: 'sticker', i, what: `the "EXHIBIT ${e.letter}" sticker is slapped on` })),
    ...exhibits.filter((e) => e.caption).map((e) => ({ t: e.caption.t, kind: 'caption', what: `"${e.caption.text}" is typed onto the exhibit` })),
    { t: lift, kind: 'lift', what: 'the gavel lifts; the camera moves in on it' },
    { t: round(tc - SWING), kind: 'swing', what: 'the gavel swings down' },
    { t: tc, kind: 'hit', what: 'the gavel strikes: the word on the monitor, the lamps flare, dust off the block' },
    { t: round(tc + WHIP), kind: 'whip', what: 'the camera whips back to the monitor' },
  ].filter((v) => v.t < duration - 0.05));
  return {
    id: 'courtroom', duration, tc, exhibits, keys, lift, ticks, hearts, visual,
    hit: { word: hitWord(choice.charged), asset: exhibits[exhibits.length - 1].asset },
    soundBeats, pulse: { beats: soundBeats.filter((t) => t > 0.12 && t < tc), charged: tc },
  };
}

// ── Score ──────────────────────────────────────────────────────────────────────────────────────

export function score(p) {
  const { duration, tc } = p;
  const { A, bedA, riser, revcym, gap, done, fill } = mixer(p);
  A(CINE('boom'), 0, 0.55); A(CINE('sub'), 0, 0.4); A(N('gavel'), 0, 0.35); A(N('tail'), 0.02, 0.3);
  bedA(N('air'), 0, 0.7, duration); A(FOLEY.room[0], 0, 0.45, { trim: duration });
  A(CINE('drone'), 0.2, 0.15, { trim: gap - 0.2 }); A(CINE('bowed'), 0.5, 0.12, { trim: gap - 0.5 });
  A(N('creak'), 0.08, 0.35); A(CINE('whoosh'), 0.05, 0.3);
  // every exhibit: the monitor waking, a climbing pulse, the sticker slapped on with a paper slide, air ahead of it
  p.soundBeats.forEach((t, i, all) => {
    A(N('screen'), t, 0.6); A(pulseFor(i, all.length), t, 0.42 + 0.07 * i); A(CINE('thud'), t + 0.02, 0.28);
    A(N('sticker'), t + 0.1, 0.55); A(CINE(`pl-${['glass262', 'glass330', 'glass392', 'glass523', 'glass659'][i % 5]}`), t + 0.01, 0.18); A(FOLEY.slide[i % FOLEY.slide.length], t + 0.08, 0.3);
    if (i > 0) A(CINE('air'), t - 0.12, 0.2);
  });
  p.ticks.forEach((t, i) => A(N(i % 2 ? 'tock' : 'tick'), t, 0.3 + 0.25 * (i / p.ticks.length)));
  p.hearts.forEach((t, i) => A(N('heart'), t, 0.45 + 0.08 * i));
  riser(); revcym();
  A(N('creak'), p.lift, 0.4);
  // the gavel: the strike, the room's answer, the stamp of the record, the boom
  A(N('gavel'), tc, 1, { lead: true }); A(N('tail'), tc + 0.01, 0.6); A(FOLEY.whooshC[0], tc - 0.06, 0.35, { lead: true });
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.8); A(CINE('braam'), tc, 0.4); A(CINE('crack'), tc, 0.3); A(CINE('ring'), tc, 0.22);
  A('assets/sfx-library/freesound/stamp/448474-1.mp3', tc + 0.005, 0.7); A(CINE('pl-chminor'), tc, 0.45);
  A(N('gavel'), tc + 0.26, 0.45); A(N('screen'), tc, 0.5);
  A(CINE('boom'), tc + 0.9, 0.2); A(N('tick'), tc + 0.45, 0.3); A(N('tock'), tc + 0.95, 0.28);
  fill(78, 0.3, tc - 0.2, (t, i) => A(N(i % 2 ? 'heart' : 'tock'), t, 0.22));
  // The court itself, recorded (on top of everything above, never instead of it): the silent room from 0.00 (benches,
  // paper, the wall clock), cut in the breath, back quieter after the gavel (the room holds its breath, its air stays).
  bedA(N('rec-room'), 0, 0.6, duration, 10);
  bedA(N('rec-room'), tc + 0.06, 0.42, duration - tc - 0.06, 10);
  // the monitors switching on with the first exhibit; the evidence projector clicking on with each; the exhibit sticker
  // slapped on like a folder on the table
  A(N('rec-screens'), p.exhibits[0].t, 0.45);
  p.soundBeats.forEach((t) => { A(N('rec-projector'), t, 0.42); A(N('rec-folder'), t + 0.1, 0.38); });
  // the gavel on its block (and its rebound tap), the monitor clicking over to the word as the camera whips to it
  A(N('rec-gavel'), tc, 0.95, { lead: true }); A(N('rec-gavel'), tc + 0.08, 0.22);
  A(N('rec-projector'), tc + 0.02, 0.3); A(CINE('whoosh'), tc + 0.1, 0.3);
  // Round 3, foley for every visual change (Lucas, 2026-12-18: "in the court room a gavel"): on top of all of the above,
  // never instead of it. Each change in P.visual gets its own sound; a kind's variants are handed out in turn.
  const mon = rotor(['mon-a', 'mon-b', 'mon-c'].map((n) => N(`rec-${n}`)));
  const page = rotor(['page-a', 'page-b'].map((n) => N(`rec-${n}`)));
  const slap = rotor(['slap-a', 'slap-b', 'slap-c'].map((n) => N(`rec-${n}`)));
  const answer = {
    // the open: the heavy door closing behind us as we walk up the aisle
    open: (v) => A(N('rec-door'), v.t, 0.32),
    // an exhibit: the monitor clunking over to it, the clerk's binder turning to its page
    exhibit: (v) => { A(mon(), v.t, 0.34); A(page(), v.t + 0.01, 0.2); },
    sticker: (v) => A(slap(), v.t, 0.36),
    caption: (v) => A(N('rec-pen'), v.t, 0.3),
    // the judge taking up the gavel, the bench creaking under the lean
    lift: (v) => { A(N('rec-lift'), v.t, 0.38); A(N('rec-bench'), v.t + 0.01, 0.28); },
    swing: (v) => A(N('rec-swish'), v.t, 0.5, { lead: true }),
    // the final crack, and the gallery's benches jolting
    hit: (v) => { A(N('rec-crack'), v.t, 0.85, { lead: true }); A(N('rec-stir'), v.t + 0.03, 0.34); },
    whip: (v) => A(N('rec-whip'), v.t, 0.4),
  };
  for (const v of p.visual ?? []) for (const part of v.parts) answer[part.kind]?.(part);
  return done();
}

// ── Draw ───────────────────────────────────────────────────────────────────────────────────────

/** The exhibit on the monitor: its picture, the name printed under it, its sticker; the charged word on the hit. */
function paintMonitor(R, P, t) {
  const g = R.canvas('ct-mon', MON_W, MON_H).getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#06080a';
  g.fillRect(0, 0, MON_W, MON_H);
  let k = -1;
  P.exhibits.forEach((e, i) => { if (t >= e.t) k = i; });
  if (k < 0) return 0.1;
  const e = P.exhibits[k];
  const age = t - e.t;
  const d = t - P.tc;
  // the panel waking: black, a flash, the exhibit
  if (age >= 0.035) {
    // the exhibit as the jury sees it: the monitor fills about 650 px of the frame when the camera is on it
    const r = fitPhoto(g, R, e.asset, 0, 0, MON_W, MON_H, { seen: 0.76, role: 'screen', light: 0.45, person: e.name, grade: 'warm', push: 0.03 * Math.min(age, 2) });
    // on the gavel the exhibit sinks back so the word owns the glass (a logo's light ground almost all the way)
    if (d >= 0) { g.fillStyle = `rgba(0,0,0,${r?.mode === 'logo' ? 0.86 : 0.62})`; g.fillRect(0, 0, MON_W, MON_H); }
    if (e.name && d < 0) {
      const lg = g.createLinearGradient(0, MON_H * 0.66, 0, MON_H);
      lg.addColorStop(0, 'rgba(0,0,0,0)');
      lg.addColorStop(1, 'rgba(0,0,0,0.8)');
      g.fillStyle = lg;
      g.fillRect(0, MON_H * 0.66, MON_W, MON_H * 0.34);
      const fs = fitSize(g, e.name, 78, MON_W * 0.62);
      text(g, e.name, 40, MON_H - 62, fs, PAPER, { align: 'left', ls: 2, blur: 12, shadow: 'rgba(0,0,0,0.85)' });
    }
    if (e.caption && t >= e.caption.t && d < 0) {
      const fit = fitLines(g, e.caption.text, 110, MON_W * 0.8, 70);
      textLines(g, fit, MON_W / 2, MON_H * 0.42, PAPER, { blur: 20, shadow: 'rgba(0,0,0,0.8)', alpha: E.out((t - e.caption.t) / 0.1) });
    }
    // the sticker: slapped on 0.08 s after the exhibit, a little crooked
    const sa = age - STICK;
    if (sa >= 0 && d < 0.04) {
      const s = 1 + 0.35 * Math.exp(-sa / 0.03);
      g.save();
      g.translate(MON_W - 150, 96);
      g.rotate((k % 2 ? 1 : -1) * 0.07);
      g.scale(s, s);
      g.shadowColor = 'rgba(0,0,0,0.5)';
      g.shadowBlur = 14;
      g.shadowOffsetY = 5;
      g.fillStyle = '#F3EBDD';
      g.fillRect(-118, -62, 236, 124);
      g.shadowColor = 'transparent';
      g.strokeStyle = 'rgba(30,24,18,0.85)';
      g.lineWidth = 3;
      g.strokeRect(-108, -52, 216, 104);
      g.fillStyle = '#1d1712';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `700 30px ${ROB}`;
      g.letterSpacing = '4px';
      g.fillText('EXHIBIT', 0, -20);
      g.letterSpacing = '0px';
      g.font = `700 52px ${PRAG}`;
      g.fillText(e.letter, 0, 26);
      g.restore();
    }
  }
  if (age < 0.09) { g.fillStyle = `rgba(235,240,245,${0.9 * (1 - age / 0.09)})`; g.fillRect(0, 0, MON_W, MON_H); }
  if (d >= 0 && P.hit.word) {
    const fit = fitLines(g, P.hit.word, 230, MON_W * 0.86, 140);
    textLines(g, fit, MON_W / 2, MON_H / 2 + lerp(30, 0, E.out5(d / 0.2)), ORANGE, { alpha: E.out(d / 0.06), blur: 34, shadow: 'rgba(0,0,0,0.75)', lh: 0.95 });
  }
  // the panel's pixels
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < MON_H; y += 4) g.fillRect(0, y, MON_W, 1.2);
  return 1;
}

/** The gavel: lifted on the handle's end as the build closes, down on the block on the hit, rebounding once. */
function gavelAngle(P, t) {
  const d = t - P.tc;
  if (d >= 0) return -0.12 * Math.exp(-d / 0.05) * Math.abs(Math.sin(d * 40)) * (d < 0.15 ? 1 : 0);
  const lift = clamp((t - P.lift) / Math.max(0.1, P.tc - SWING - P.lift));
  if (t > P.tc - SWING) return -0.62 * (1 - E.in((t - (P.tc - SWING)) / SWING));
  return -0.62 * E.inout(lift);
}

function drawGavel(c, R, P, t) {
  const plate = R.plate(PLATE);
  const sx = plate.naturalWidth / W;
  const sy = plate.naturalHeight / H;
  const src = (x, y, w, h) => [x * sx, y * sy, w * sx, h * sy];
  // the panel behind the gavel, stretched from a clean strip, then the block back on top
  const [px, py, pw, ph] = GEO.patch;
  c.drawImage(plate, ...src(...GEO.clean), px, py, pw, ph);
  const [bx, by, bw, bh] = GEO.block;
  c.drawImage(plate, ...src(bx - 1, by, bw + 2, bh + 1.5), bx - 1, by, bw + 2, bh + 1.5);
  // the gavel itself, cut from the plate (head and handle), turned about the handle's end
  const a = gavelAngle(P, t);
  const [ex, ey] = GEO.gavelEnd;
  const blur = t < P.tc && t > P.tc - SWING ? 2.2 : 0;
  c.save();
  c.translate(ex, ey);
  c.rotate(a);
  c.translate(-ex, -ey);
  c.beginPath();
  GEO.gavelShape.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.clip();
  if (blur) c.filter = `blur(${blur}px)`;
  c.drawImage(plate, ...src(594, 1018, 74, 46), 594, 1018, 74, 46);
  c.filter = 'none';
  c.restore();
}

export function draw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  bg(c);
  const v = camAt(P.keys, t);
  const last = P.exhibits.reduce((m, e) => (t >= e.t ? Math.max(m, e.t) : m), -9);
  cam(c, t, tc, v.z, v.x, v.y, 6 * Math.exp(-(t - last) / 0.06), 16);
  c.drawImage(R.plate(PLATE), 0, 0, W, H);
  // window light: a shaft from the high windows across the room, dust turning in it
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.beginPath();
  c.moveTo(1010, 240); c.lineTo(1080, 200); c.lineTo(760, 1360); c.lineTo(520, 1360);
  c.closePath();
  const sh = c.createLinearGradient(1000, 320, 400, 1180);
  sh.addColorStop(0, 'rgba(255,236,205,0.10)');
  sh.addColorStop(1, 'rgba(255,236,205,0.015)');
  c.fillStyle = sh;
  c.fill();
  c.clip();
  dust(c, t, 23, 90, [500, 220, 580, 1140], { vx: -5, vy: 6, size: 1.6, alpha: 0.4, col: '255,236,210' });
  c.restore();
  drawGavel(c, R, P, t);
  // the evidence monitor and its glow on the panelling
  const Q = GEO.monitor;
  const lit = paintMonitor(R, P, t);
  warp(c, R.canvas('ct-mon', MON_W, MON_H), Q, 6);
  // the glass keeps the room's reflections (the window, a lamp) over the exhibit
  const mx = Q[0][0];
  const my = Q[0][1];
  const mw = Q[1][0] - mx;
  const mh = Q[3][1] - my;
  c.save();
  quadPath(c, Q);
  c.clip();
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = 0.4;
  const plate = R.plate(PLATE);
  c.drawImage(plate, (mx * plate.naturalWidth) / W, (my * plate.naturalHeight) / H, (mw * plate.naturalWidth) / W, (mh * plate.naturalHeight) / H, mx, my, mw, mh);
  c.restore();
  glow(c, mx + mw / 2, my + mh / 2, 300, '190,210,235', 0.1 * lit + (d >= 0 ? 0.18 * Math.exp(-d / 0.3) : 0));
  // the bench lamps: steady, a flinch on the gavel
  const flinch = d >= 0 ? Math.exp(-d / 0.12) : 0;
  GEO.lamps.forEach(([x, y], i) => glow(c, x, y, 70, '255,200,130', 0.22 + 0.04 * Math.sin(t * 5 + i) + 0.5 * flinch));
  // the strike: a puff of dust off the block
  if (d >= 0 && d < 0.5) {
    const [gx, gy] = GEO.gavelHead;
    glow(c, gx, gy + 14, 50, '255,225,180', 0.6 * Math.exp(-d / 0.06));
    const r = rng(5);
    for (let i = 0; i < 14; i++) {
      const ang = -Math.PI * r();
      const sp = 20 + 40 * r();
      c.fillStyle = `rgba(255,230,200,${0.5 * (1 - d / 0.5)})`;
      c.beginPath();
      c.arc(gx + Math.cos(ang) * sp * E.out(d / 0.4), gy + 14 + Math.sin(ang) * sp * 0.5 * E.out(d / 0.4), 1.1, 0, 7);
      c.fill();
    }
  }
  finish(c, R, t, tc, { hitFlash: 0.28, flashColor: '255,225,190' });
}

export const plates = [PLATE];
export const textures = ['grain'];
// the synthesized kit (lib/reel-ai-drama/hooks/scenes/courtroom.sounds.mjs) and the recorded court (…/recorded.mjs)
export const sfx = ['air', 'screen', 'sticker', 'gavel', 'tail', 'tick', 'tock', 'creak', 'heart', 'rec-room', 'rec-gavel', 'rec-folder', 'rec-projector', 'rec-screens',
  'rec-door', 'rec-mon-a', 'rec-mon-b', 'rec-mon-c', 'rec-page-a', 'rec-page-b', 'rec-slap-a', 'rec-slap-b', 'rec-slap-c', 'rec-pen', 'rec-lift',
  'rec-bench', 'rec-swish', 'rec-crack', 'rec-stir', 'rec-whip',
].map((n) => `sc-courtroom-${n}`);
export const opening = { name: 'cine/boom', level_db: -1.4 };
