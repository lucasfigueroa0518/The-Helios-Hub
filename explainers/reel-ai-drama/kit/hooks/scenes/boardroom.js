// Boardroom (scene hook, 2026-12-18): power at the top: a firing, a CEO pushed out, a board coup. Contract: scenes/README.md.
// The place: a long boardroom at night, rain on the glass, chairs down both sides, a brass nameplate at every seat and the
// head chair empty at the far end under its downlight (plates/boardroom-key). Frame 1 is tight on a nameplate near the
// camera as it catches the light, its words engraved on it (a role or a company); the camera tracks down the table to each
// next plate on its words, the blank ones glinting as the light runs ahead to the head of the table, where the head plate
// lights with its name and the tower across the street shows that picture through the rain. Far thunder. The hit: lightning,
// the head plate is swept off the table, the downlight dies, and the tower's screen shows the charged word.

import { CINE, H, W, beatTimes, chargedAt, clamp, round, tcWithin } from '../plan.js';
import { hitWord, labelsOf, personName } from '../plan-plates.js';
import { E, ORANGE, PAPER, PRAG, bg, cam, camAt, cleanKeys, dust, finish, fitLines, fitSize, glow, isLogo, lerp, mixer, pulseFor, rng, rollT, text, textLines } from './fight_night.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

const PLATE = 'boardroom-key';
const N = (name) => CINE(`sc-boardroom-${name}`);
/** The recorded place (Higgsfield, voice-screened; lib/reel-ai-drama/hooks/scenes/recorded.mjs): the rain on the tall glass
 *  (a 10 s bed), a close thunder crack, a leather chair and a brass nameplate set down. */
const REC = (name) => N(`rec-${name}`);
const REC_BED = 10;
const RAIN = 'assets/sfx-library/freesound/ambience/rain-171980.mp3';
/** The place in 1080×1920 frame pixels (plates/boardroom-key): every nameplate's front face [x, y, w, h], near to far. */
export const GEO = {
  plates: {
    L7: [120, 1293, 170, 55], R7: [790, 1293, 170, 55],
    L6: [203, 1148, 138, 42], R6: [741, 1148, 137, 42],
    L5: [265, 1034, 111, 33], R5: [706, 1034, 110, 33],
    L4: [315, 944, 91, 28], R4: [677, 944, 90, 28],
    L3: [348, 884, 79, 23], R3: [656, 884, 78, 23],
    L2: [372, 839, 69, 20], R2: [641, 839, 68, 20],
    L1: [392, 805, 60, 17], R1: [629, 805, 60, 17],
    head: [507, 792, 67, 17],
  },
  // the tower's screen across the street, seen through the centre pane behind the head chair
  tower: [530, 300, 242, 198],
  window: [24, 184, 1032, 606],
  downlight: [540, 12],
  headCam: { z: 2.4, x: 640, y: 505 },
  // tight on the head plate as it lights, so its engraved name reads (the plate is far down the table: 67 px wide as shot)
  headClose: { z: 6.8, x: 540, y: 806 },
};
/** The order the camera meets named plates, near to far, alternating sides; the head plate is the last named beat's. */
export const TRACK = ['L7', 'R6', 'L5', 'R4', 'L3', 'R2'];
const SWEEP = ['L6', 'R5', 'L4', 'R3', 'L2', 'R1', 'L1', 'R2', 'L3', 'R4'];
const TOWER_W = 640;
const TOWER_H = 524;
const PLATE_W = 680;
const PLATE_H = 220;
/** The tower screen's grade (the house 'screen' grade), added after fit.js's light match; never on a logo. */
const TOWER_GRADE = 'grayscale(.3) contrast(1.15) brightness(.95)';

// ── Plan ───────────────────────────────────────────────────────────────────────────────────────

const plateCam = (id) => {
  const [x, y, w, h] = GEO.plates[id];
  const z = clamp(600 / w, 2.2, 4.6);
  return { z, x: x + w / 2, y: y + h / 2 - 30 };
};

export function plan(choice, env) {
  const { duration, media, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: 0.2 });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] }));
  const tc = tcWithin(chargedAt(choice, env, beats[beats.length - 1].t), 1.4, duration, 0.9);
  const labels = labelsOf(choice, env);
  const words = new Map();
  for (const l of labels) if (l.for && !words.has(l.for)) words.set(l.for, l.text);
  const live = beats.filter((b) => {
    if (b.t < tc - 0.3) return true;
    report(`hook_beat_late: ${b.asset} lands in the breath before the hit; it is not a nameplate`);
    return false;
  });
  if (!live.length) live.push({ asset: beats[0].asset, t: 0.05 });
  // Named plates: each picture's plate on its words, the last one at the head of the table.
  const named = live.map((b, i) => ({
    t: b.t, asset: b.asset,
    plate: i === live.length - 1 ? 'head' : TRACK[Math.min(i, TRACK.length - 1)],
    text: words.get(b.asset) ?? (personName(media[b.asset]) || null),
  }));
  named[0].t = round(clamp(Math.min(named[0].t, 0.17), 0.05, tc - 0.4));
  // A free label takes the next free plate on its words (before the head's).
  const used = new Set(named.map((n) => n.plate));
  for (const l of labels.filter((x) => !x.for)) {
    const head = named[named.length - 1];
    if (l.t >= head.t - 0.2) { report(`hook_label_late: "${l.text}" lands after the head plate; it is not engraved`); continue; }
    const id = TRACK.find((p) => !used.has(p));
    if (!id) continue;
    used.add(id);
    named.push({ t: l.t, asset: null, plate: id, text: l.text });
  }
  named.sort((a, b) => a.t - b.t);
  // The light running down the table to the head: blank plates glinting, speeding in, in the gap before the head lights.
  const head = named.find((n) => n.plate === 'head');
  const before = named.filter((n) => n !== head);
  const runFrom = round(Math.max(before.length ? before[before.length - 1].t + 0.18 : 0.25, head.t - 0.55));
  const blanks = SWEEP.filter((p) => !used.has(p)).slice(0, 8);
  const glints = head.t - runFrom >= 0.2 ? rollT(runFrom, head.t - 0.06, blanks.length).map((t, i) => ({ t, plate: blanks[i] })) : [];
  // The camera: tight on each named plate as it lights (an easing track between), running up the table with the glints, at
  // the head when its plate lights, then pushing slowly in to the hit.
  const keys = [{ t: 0, ...plateCam(named[0].plate), z: plateCam(named[0].plate).z * 0.94 }];
  for (const n of before.slice(1)) {
    keys.push({ ...keys[keys.length - 1], t: n.t - 0.04, z: keys[keys.length - 1].z * 1.1, ease: undefined });
    keys.push({ t: n.t + 0.2, ...plateCam(n.plate), ease: E.out5 });
  }
  if (glints.length) keys.push({ ...keys[keys.length - 1], t: runFrom, ease: undefined });
  // At the head: in tight on its plate while the name reads, then up to the tower showing that picture before the hit.
  const room = tc - head.t;
  const close = room >= 0.75;
  let rise = null;
  if (close) {
    const hold = round(head.t + clamp(room * 0.42, 0.4, 0.9));
    rise = round(Math.min(tc - 0.3, hold + 0.42));
    keys.push({ t: head.t + 0.12, ...GEO.headClose, z: GEO.headClose.z * 0.95, ease: glints.length ? E.inout : E.out5 });
    keys.push({ t: hold, ...GEO.headClose });
    keys.push({ t: rise, ...GEO.headCam, z: GEO.headCam.z * 0.98, ease: E.inout });
  } else keys.push({ t: head.t + 0.12, ...GEO.headCam, z: GEO.headCam.z * 0.96, ease: glints.length ? E.inout : E.out5 });
  keys.push({ t: tc, ...GEO.headCam, z: GEO.headCam.z * 1.06 });
  // after the strike, in on the tower's word
  const [tx, ty, tw, th] = GEO.tower;
  keys.push({ t: tc + 0.18, ...GEO.headCam, z: GEO.headCam.z * 1.07 });
  keys.push({ t: Math.min(duration, tc + 0.75), z: 3.3, x: tx + tw / 2, y: ty + th / 2 + 40, ease: E.out5 });
  keys.push({ t: duration, z: 3.42, x: tx + tw / 2, y: ty + th / 2 + 40 });
  // Far thunder once the head is lit, a beat of lightning in the windows before the strike.
  const far = head.t + 0.35 < tc - 0.45 ? round(Math.max(head.t + 0.35, tc - 0.9)) : null;
  const ticks = rollT(0.4, tc - 0.2, Math.max(4, Math.min(10, Math.round((tc - 0.4) / 0.3))));
  const soundBeats = named.map((n) => n.t);
  const camKeys = cleanKeys(keys);
  const hold = close ? camKeys.find((k) => k.t < rise && Math.abs(k.z - GEO.headClose.z) < 1e-6)?.t ?? null : null;
  const visual = visualOf({ named, glints, keys: camKeys, far, tc, hasWord: !!hitWord(choice.charged), media });
  return {
    id: 'boardroom', duration, tc, named, glints, keys: camKeys, far, ticks, headAt: head.t, rise, hold, visual,
    tower: named.filter((n) => n.asset && media[n.asset]).map((n) => ({ t: n.t, asset: n.asset, name: n.plate === 'head' ? n.text : null })),
    hit: { word: hitWord(choice.charged) },
    soundBeats, pulse: { beats: [...soundBeats, ...glints.map((g) => g.t)].filter((t) => t > 0.12 && t < tc).sort((a, b) => a - b), charged: tc },
  };
}

/** A camera segment the viewer reads as a move (not the slow push while a plate holds). */
const bigMove = (a, b) => Math.abs(b.z - a.z) / a.z > 0.15 || Math.hypot(b.x - a.x, b.y - a.y) > 60;

/**
 * Every visual change the draw shows, in time order (scenes/foley.js): each plate lighting with its engraving (and the
 * tower's picture switching on with it), each blank plate glinting as the light runs to the head, each camera move starting
 * (from the camera's own keys), the lightning flicker, the hit (strike, sweep, downlight dying), the tower's word, the plate
 * gone off the table's edge. Changes on the same frame are one entry. Pure.
 */
function visualOf({ named, glints, keys, far, tc, hasWord, media }) {
  const raw = [];
  for (const n of named) raw.push({ t: n.t, kind: n.plate === 'head' ? 'head' : 'plate', what: `plate ${n.plate} lights${n.text ? `: ${n.text}` : ''}${n.asset && media[n.asset] ? '; the tower shows its picture' : ''}` });
  glints.forEach((g, i) => raw.push({ t: g.t, kind: 'glint', i, what: `blank plate ${g.plate} glints` }));
  for (let i = 1; i + 1 < keys.length; i++) {
    if (!bigMove(keys[i], keys[i + 1]) || bigMove(keys[i - 1], keys[i])) continue;
    const t = keys[i].t;
    raw.push({ t, kind: t >= tc ? 'push' : keys[i + 1].z < keys[i].z * 0.8 ? 'rise' : glints.length && Math.abs(t - glints[0].t) < 0.02 ? 'run' : 'whip', what: t >= tc ? 'the camera pushes in on the tower' : 'the camera moves' });
  }
  if (far != null) raw.push({ t: far, kind: 'flicker', what: 'lightning flickers in the windows' });
  raw.push({ t: tc, kind: 'hit', what: 'the strike: lightning, the head plate swept, the downlight dies' });
  if (hasWord) raw.push({ t: round(tc + 0.05), kind: 'word', what: "the tower's screen shows the charged word" });
  raw.push({ t: round(tc + 0.3), kind: 'fall', what: "the head plate drops off the table's edge" });
  raw.sort((a, b) => a.t - b.t);
  const out = [];
  for (const v of raw) {
    const last = out[out.length - 1];
    if (last && v.t - last.t < 0.02) { last.what += `; ${v.what}`; last.kinds.push(v.kind); continue; }
    out.push({ t: v.t, what: v.what, kind: v.kind, kinds: [v.kind], i: v.i });
  }
  return out;
}

// ── Score ──────────────────────────────────────────────────────────────────────────────────────

export function score(p) {
  const { duration, tc } = p;
  const { A, bedA, riser, revcym, gap, done, fill } = mixer(p);
  A(CINE('boom'), 0, 0.55); A(CINE('sub'), 0, 0.4); A(N('thunder'), 0, 0.5);
  A(RAIN, 0, 0.55, { trim: duration }); bedA(N('patter'), 0, 0.3, duration); bedA(N('hum'), 0, 0.55, duration);
  A(CINE('drone'), 0.15, 0.15, { trim: gap - 0.15 }); A(CINE('bowed'), 0.4, 0.12, { trim: gap - 0.4 });
  const notes = ['brass262', 'brass311', 'brass349', 'brass392', 'brass466', 'brass523'];
  p.named.forEach((n, i, all) => {
    A(N('light'), n.t - 0.01, 0.6); A(N(notes[Math.min(i, notes.length - 1)]), n.t, 0.55); A(pulseFor(i, all.length), n.t, 0.42 + 0.07 * i);
    A(CINE('thud'), n.t + 0.02, 0.26);
    if (i > 0) { A(CINE('air'), n.t - 0.12, 0.2); A(CINE('whoosh'), n.t - 0.08, 0.3); }
  });
  p.glints.forEach((g, i) => { A(N('glint'), g.t, 0.3 + 0.03 * i); A(N('light'), g.t, 0.18); });
  p.ticks.forEach((t, i) => A(N('tick'), t, 0.28 + 0.2 * (i / p.ticks.length)));
  if (p.far != null) { A(N('thunder'), p.far, 0.8); A(CINE('boom'), p.far, 0.18); }
  riser(); revcym();
  // the hit: the strike overhead, the plate swept off and clattering, the room dropping
  A(N('strike'), tc, 0.95, { lead: true }); A(N('sweep'), tc - 0.02, 0.8, { lead: true }); A(N('clatter'), tc + 0.3, 0.75);
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(CINE('braam'), tc, 0.45); A(CINE('crack'), tc, 0.35); A(CINE('pl-chminor'), tc, 0.5);
  A(CINE('pl-powerdown'), tc + 0.02, 0.35); A('assets/sfx-library/pixabay/whoosh-cinematic.mp3', tc - 0.06, 0.38, { lead: true });
  A(N('thunder'), tc + 0.4, 0.7); A(CINE('boom'), tc + 1.1, 0.22); A(N('tick'), tc + 0.6, 0.3); A(N('tick'), tc + 1.1, 0.3);
  fill(78, 0.3, tc - 0.2, (t, i) => A(N(i % 2 ? 'glint' : 'tick'), t, 0.2));
  // The recorded room, on top of everything above (added after the floor's fill, so it never thins the synth layer): the
  // rain on the glass from the first frame, a real far thunder on the window flicker, the leather of the head chair as the
  // camera arrives on it and again as it rises to the tower.
  bedA(REC('rain'), 0, 0.5, gap, REC_BED);
  A(REC('thunder'), 0, 0.3);
  if (p.far != null) A(REC('thunder'), p.far, 0.55);
  if (p.headAt != null) A(REC('chair'), p.headAt + 0.1, 0.32);
  if (p.rise != null) A(REC('chair'), p.rise - 0.3, 0.18);
  // the hit, recorded: the crack overhead with the lightning, the brass plate landing off the table, the rain back on the glass
  A(REC('thunder'), tc, 0.85); A(REC('chair'), tc + 0.3, 0.55);
  bedA(REC('rain'), tc + 0.05, 0.42, duration - tc - 0.05, REC_BED);
  foley(p, A, bedA, gap);
  return done();
}

/**
 * Round 3 (Lucas, 2026-12-18: "in the board room background conversation… every single visual change… some sort of small
 * sound effect. Do not use the same one for all of them"): the meeting murmuring in the room until it hushes before the
 * hit, the table's small life under it (glasses, a pen, papers squared, a chair, rain gusting on the glass), and its own
 * small sound on every change in `p.visual`, started on its frame. Layered on everything above: never fewer sounds.
 */
function foley(p, A, bedA, gap) {
  const { tc } = p;
  // The meeting: a muffled murmur (Lucas's voice exception, low-passed so no word is made out) from the first frame; the
  // room hushes once the head plate has its name and the camera leaves it.
  const pre = (t) => ({ trim: Math.max(0.1, round(gap - t)) });
  const hush = round(clamp(Math.max(p.headAt + 0.35, p.hold ?? gap - 1.1, gap - 1.1), 0.6, gap - 0.3));
  bedA(REC('murmur'), 0, 0.34, hush, REC_BED);
  // The table's life while they talk, soft and spread (never on the hit).
  const life = [['clink', 0.2], ['pentap', 0.18], ['papers', 0.2], ['creak', 0.22], ['clink2', 0.16]];
  life.forEach(([n, g], i) => { const t = round(0.22 + ((hush - 0.3) * (i + 0.5)) / life.length); if (t < hush - 0.1) A(REC(n), t, g); });
  A(REC('creak'), hush - 0.05, 0.26); // a last chair settling as the room goes quiet
  A(REC('gust'), round(hush + 0.1), 0.3, pre(hush + 0.1));
  if (p.duration - tc > 0.9) A(REC('gust'), round(tc + 0.8), 0.32);
  // Every visual change, its own small sound: plates on a lamp's click, the light running down the table on relay ticks,
  // the tower's screen on its distant power-up, moves on air, the strike's crackle, the brass hitting the floor.
  const plate = rotor(['lamp', 'filament']);
  // six glint sounds: the light can run past plates 0.02 s apart, so a 0.05 s window can hold five of them
  const glint = rotor([REC('relay'), REC('ping'), REC('switch'), REC('contact'), REC('spot'), N('tick')]);
  for (const v of p.visual) {
    const k = v.kinds;
    if (k.includes('plate')) A(REC(plate()), v.t, 0.36);
    if (k.includes('head')) { A(REC('filament'), v.t, 0.4); A(REC('spot'), v.t + 0.03, 0.3); }
    if ((k.includes('plate') || k.includes('head')) && /tower shows/.test(v.what)) A(REC('screen'), v.t, k.includes('head') ? 0.34 : 0.24);
    if (k.includes('glint')) A(glint(), v.t, 0.14 + 0.015 * (v.i ?? 0));
    if (k.includes('whip')) A(REC('whip'), v.t, 0.3);
    if (k.includes('run')) A(REC('run'), v.t, 0.32, pre(v.t));
    if (k.includes('rise')) A(REC('rise'), v.t, 0.36, pre(v.t));
    if (k.includes('push')) A(REC('pushin'), v.t, 0.34);
    if (k.includes('flicker')) A(REC('crackle'), v.t, 0.4, pre(v.t));
    if (k.includes('hit')) { A(REC('crackle'), v.t, 0.7, { lead: true }); A(REC('sweep'), v.t - 0.01, 0.75, { lead: true }); }
    if (k.includes('word')) A(REC('billboard'), v.t, 0.4);
    if (k.includes('fall')) A(REC('clatter'), v.t, 0.6);
  }
}

// ── Draw ───────────────────────────────────────────────────────────────────────────────────────

const latest = (list, t) => { let x = null; for (const e of list) if (t >= e.t) x = e; return x; };

/** The engraving for one nameplate, on a transparent panel (dark letters, a bright lower lip). */
function engraving(R, key, s) {
  return R.cached(`br-eng-${key}`, PLATE_W, PLATE_H, (g) => {
    const fit = fitLines(g, s, 112, PLATE_W * 0.84, 74);
    textLines(g, fit, PLATE_W / 2, PLATE_H / 2 + 3, 'rgba(255,236,190,0.55)', { blur: 0, shadow: 'transparent', dy: 0, lh: 0.98 });
    textLines(g, fit, PLATE_W / 2, PLATE_H / 2, 'rgba(38,26,10,0.92)', { blur: 2, shadow: 'rgba(20,12,4,0.6)', dy: 0, lh: 0.98 });
  });
}

/** A nameplate: dim until it catches the light, then lit with a glint running across it, its words engraved. */
function nameplate(c, R, id, t, light, word, gone = null) {
  const [x, y, w, h] = GEO.plates[id];
  const plate = R.plate(PLATE);
  const kx = plate.naturalWidth / W;
  const ky = plate.naturalHeight / H;
  let ox = 0;
  let oy = 0;
  let rot = 0;
  if (gone != null && gone >= 0) {
    // swept off: hard left and down off the table's far edge, turning
    const u = E.in(clamp(gone / 0.3));
    const k = clamp(gone / 0.3);
    ox = -460 * u;
    oy = -60 * Math.sin(Math.PI * k) + 90 * u * u;
    rot = -2.2 * u;
    // the empty place it leaves: the lacquer beside it
    c.drawImage(plate, (x - w - 2) * kx, y * ky, w * kx, (h + 2) * ky, x, y, w, h + 2);
    c.save();
    c.fillStyle = 'rgba(8,6,4,0.55)';
    c.fillRect(x - 4, y + h, w + 8, 22);
    c.restore();
    if (u >= 1) return;
  }
  c.save();
  c.translate(x + w / 2 + ox, y + h / 2 + oy);
  c.rotate(rot);
  if (gone != null && gone >= 0) c.filter = `blur(${(3 * Math.min(1, gone / 0.05)).toFixed(1)}px)`;
  c.drawImage(plate, x * kx, y * ky, w * kx, h * ky, -w / 2, -h / 2, w, h);
  c.filter = 'none';
  // unlit: darker; lit: warmer and brighter, a glint running across as the light finds it
  const dark = 0.5 * (1 - light.on);
  if (dark > 0.01) { c.fillStyle = `rgba(6,4,2,${dark})`; c.fillRect(-w / 2, -h / 2, w, h); }
  if (light.on > 0) {
    c.globalCompositeOperation = 'screen';
    c.fillStyle = `rgba(255,190,110,${0.22 * light.on})`;
    c.fillRect(-w / 2, -h / 2, w, h);
    const gx = lerp(-w, w, clamp(light.age / 0.22));
    if (light.age < 0.3) {
      const lg = c.createLinearGradient(gx - w * 0.3, 0, gx + w * 0.3, 0);
      lg.addColorStop(0, 'rgba(255,240,200,0)');
      lg.addColorStop(0.5, `rgba(255,245,215,${0.85 * (1 - light.age / 0.3)})`);
      lg.addColorStop(1, 'rgba(255,240,200,0)');
      c.fillStyle = lg;
      c.fillRect(-w / 2, -h / 2, w, h);
    }
    c.globalCompositeOperation = 'source-over';
  }
  if (word) {
    c.globalAlpha = clamp(light.age / 0.08);
    c.drawImage(engraving(R, `${id}-${word}`, word), -w / 2, -h / 2 + h * 0.06, w, h * 0.92);
    c.globalAlpha = 1;
  }
  c.restore();
  if (light.on > 0 && (gone == null || gone < 0)) glow(c, x + w / 2, y + h + 18, w * 0.9, '255,190,110', 0.16 * light.on);
}

/** The tower's screen: the latest picture with its name, the charged word on the hit; dark before anything is shown. */
function paintTower(R, P, t) {
  const g = R.canvas('br-tower', TOWER_W, TOWER_H).getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, TOWER_W, TOWER_H);
  const d = t - P.tc;
  if (d >= 0) {
    g.fillStyle = '#050403';
    g.fillRect(0, 0, TOWER_W, TOWER_H);
    if (P.hit.word && d > 0.05) {
      const fit = fitLines(g, P.hit.word, 170, TOWER_W * 0.88, 110);
      textLines(g, fit, TOWER_W / 2, TOWER_H / 2, ORANGE, { alpha: E.out((d - 0.05) / 0.08), blur: 30, shadow: 'rgba(255,94,26,0.6)', dy: 0, lh: 0.95 });
    }
    if (d < 0.05) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(0, 0, TOWER_W, TOWER_H); }
    return 1;
  }
  const ch = latest(P.tower, t);
  if (!ch) return 0;
  const age = t - ch.t;
  const m = R.media[ch.asset] ?? {};
  const im = R.img(ch.asset);
  // The shared fit (scenes/fit.js): the tower's screen as the viewer sees it at the head-of-table framing, a lit screen in a
  // dark street, the face the head plate names. A photo drifts in slowly; a logo stays whole and still.
  P._fit ??= {};
  const r = (P._fit[ch.asset] ??= fitRecipe(m, { w: GEO.tower[2] * GEO.headCam.z, h: GEO.tower[3] * GEO.headCam.z, role: 'screen', light: 0.55, person: ch.name }));
  g.fillStyle = '#0b0d12';
  g.fillRect(0, 0, TOWER_W, TOWER_H);
  if (im && isLogo(m)) drawFit(g, im, r, 0, 0, TOWER_W, TOWER_H);
  else if (im) {
    const k = 1 + 0.03 * age;
    const pw = TOWER_W * k;
    const ph = TOWER_H * k;
    drawFit(g, im, r, (TOWER_W - pw) / 2, (TOWER_H - ph) * 0.42, pw, ph, { extra: TOWER_GRADE });
    const lg = g.createLinearGradient(0, 0, TOWER_W * 0.5, TOWER_H);
    lg.addColorStop(0, '#1e2a3a');
    lg.addColorStop(1, '#6a4a2e');
    g.save();
    g.globalCompositeOperation = 'soft-light';
    g.globalAlpha = 0.35;
    g.fillStyle = lg;
    g.fillRect(0, 0, TOWER_W, TOWER_H);
    g.restore();
  }
  if (ch.name) {
    const lg = g.createLinearGradient(0, TOWER_H * 0.64, 0, TOWER_H);
    lg.addColorStop(0, 'rgba(0,0,0,0)');
    lg.addColorStop(1, 'rgba(0,0,0,0.85)');
    g.fillStyle = lg;
    g.fillRect(0, TOWER_H * 0.64, TOWER_W, TOWER_H * 0.36);
    const fs = fitSize(g, ch.name, 72, TOWER_W * 0.86);
    text(g, ch.name, TOWER_W / 2, TOWER_H - 60, fs, PAPER, { ls: 2, blur: 12, shadow: 'rgba(0,0,0,0.85)' });
  }
  if (age < 0.07) { g.fillStyle = `rgba(230,240,255,${0.9 * (1 - age / 0.07)})`; g.fillRect(0, 0, TOWER_W, TOWER_H); }
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let y = 0; y < TOWER_H; y += 5) g.fillRect(0, y, TOWER_W, 1.6);
  return 0.8;
}

export function draw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  bg(c);
  const v = camAt(P.keys, t);
  const last = P.named.reduce((m, n) => (t >= n.t ? Math.max(m, n.t) : m), -9);
  cam(c, t, tc, v.z, v.x, v.y, 5 * Math.exp(-(t - last) / 0.06), 18);
  const plate = R.plate(PLATE);
  c.drawImage(plate, 0, 0, W, H);
  // The tower's screen through the wet glass: light added under the glass, then the glass's own drops back over it.
  const [tx, ty, tw, th] = GEO.tower;
  const lit = paintTower(R, P, t);
  c.save();
  c.fillStyle = 'rgba(3,4,6,0.62)';
  c.fillRect(tx, ty, tw, th);
  c.restore();
  if (lit > 0) {
    c.save();
    c.globalCompositeOperation = 'screen';
    c.filter = 'blur(0.6px)';
    c.drawImage(R.canvas('br-tower', TOWER_W, TOWER_H), tx, ty, tw, th);
    c.filter = 'none';
    c.globalAlpha = 0.35;
    const kx = plate.naturalWidth / W;
    const ky = plate.naturalHeight / H;
    c.drawImage(plate, tx * kx, ty * ky, tw * kx, th * ky, tx, ty, tw, th);
    c.restore();
    glow(c, tx + tw / 2, ty + th / 2, 260, d >= 0 ? '255,110,50' : '150,180,230', 0.12 * lit);
  }
  // Rain running down the glass.
  c.save();
  const [wx, wy, ww, wh] = GEO.window;
  c.beginPath();
  c.rect(wx, wy, ww, wh);
  c.clip();
  const r = rng(77);
  c.strokeStyle = 'rgba(200,225,255,0.22)';
  c.lineWidth = 1.2;
  for (let i = 0; i < 60; i++) {
    const x = wx + r() * ww;
    const sp = 120 + 260 * r();
    const len = 10 + 30 * r();
    const y = wy + ((r() * wh + t * sp) % wh);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 0.5, y + len);
    c.stroke();
  }
  c.restore();
  // Lightning: a flicker in the windows on the far thunder, the strike on the hit.
  const flick = (at, a) => { const e = t - at; return e >= 0 && e < 0.35 ? a * (Math.exp(-e / 0.05) + 0.6 * Math.exp(-Math.abs(e - 0.12) / 0.03)) : 0; };
  const bolt = (P.far != null ? flick(P.far, 0.35) : 0) + flick(tc, 1);
  if (bolt > 0.01) {
    c.save();
    c.globalCompositeOperation = 'screen';
    c.fillStyle = `rgba(190,215,255,${Math.min(0.75, 0.6 * bolt)})`;
    c.fillRect(wx, wy, ww, wh);
    c.restore();
    glow(c, 540, 700, 900, '170,200,255', 0.25 * bolt);
  }
  // The nameplates: every plate dim until the light finds it; named ones engraved; the head plate swept off on the hit.
  const lightOf = (id) => {
    const n = P.named.find((x) => x.plate === id);
    const g = P.glints.find((x) => x.plate === id);
    const tOn = n?.t ?? g?.t ?? null;
    if (tOn == null || t < tOn) return { on: 0, age: 9, word: null };
    const age = t - tOn;
    const on = n ? 1 : 0.6 * Math.exp(-age / 0.6) + 0.15;
    return { on: Math.min(1, on + 0.6 * Math.exp(-age / 0.1)), age, word: n?.text ?? null };
  };
  for (const id of Object.keys(GEO.plates).reverse()) {
    const L = lightOf(id);
    nameplate(c, R, id, t, L, L.word, id === 'head' ? d : null);
  }
  // The downlight over the head chair: a pool on the leather; it dies on the hit.
  const down = d >= 0 ? Math.max(0, 1 - d / 0.06) * (d < 0.2 ? 0.4 : 0) : 1;
  glow(c, 540, 640, 200, '255,215,160', 0.1 * down);
  if (d >= 0) {
    c.save();
    const dk = c.createRadialGradient(540, 720, 40, 540, 720, 420);
    dk.addColorStop(0, `rgba(0,0,0,${0.4 * E.out(d / 0.2)})`);
    dk.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = dk;
    c.fillRect(120, 300, 840, 840);
    c.restore();
  }
  dust(c, t, 9, 40, [380, 40, 320, 560], { vx: 2, vy: 8, size: 1.4, alpha: 0.25 * down, col: '255,225,190' });
  finish(c, R, t, tc, { hitFlash: 0.35, flashColor: '200,220,255' });
}

export const plates = [PLATE];
export const textures = ['grain'];
export const sfx = ['patter', 'hum', 'thunder', 'strike', 'light', 'glint', 'sweep', 'clatter', 'tick', 'brass262', 'brass311', 'brass349', 'brass392', 'brass466', 'brass523', 'rec-rain', 'rec-thunder', 'rec-chair', 'rec-murmur', 'rec-lamp', 'rec-filament', 'rec-relay', 'rec-ping', 'rec-contact', 'rec-switch', 'rec-spot', 'rec-screen', 'rec-billboard', 'rec-whip', 'rec-run', 'rec-rise', 'rec-pushin', 'rec-crackle', 'rec-sweep', 'rec-clatter', 'rec-clink', 'rec-clink2', 'rec-pentap', 'rec-papers', 'rec-creak', 'rec-gust'].map((n) => `sc-boardroom-${n}`);
export const opening = { name: 'cine/boom', level_db: -1.4 };
