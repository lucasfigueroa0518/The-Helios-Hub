// Plans and scores for the plates hooks (2026-12-17 rebuild from the round-5 lab, hk/lab/hooks5.js + h5.mjs): Projector
// Slides (slide_carousel) and Wall of Screens (wall_of_screens), both anchored on their original plates and pushed for
// dopamine. Soft templates: the shape (order of events, look, sound) is fixed; every time comes from the spoken words (beats'
// `on`, `charged`, `labels`), pictures and names from media, short words from `labels`, the big word from `charged`. Nothing
// is invented: a missing label shows nothing. Pure, no DOM. Helpers come from plan.js and are only used inside functions, so
// the import cycle with plan.js is safe (nothing here reads them while the modules load).

import { CINE, FOLEY, SCREENS, H, W, at, beatTimes, chargedAt, clamp, isLogoMedia, moneyFigure, nameOf, pick, round, stampOf, tcWithin } from './plan.js';

// ── Shared ──────────────────────────────────────────────────────────────────────────────────────

const HEDGED = /\b(?:captioned as|not confirmed|unconfirmed|not verified|unverified|a different person)\b/i;
/** Speeds up into b (the lab's rollT). */
const rollT = (a, b, n) => Array.from({ length: n }, (_, i) => round(a + (b - a) * Math.pow(i / Math.max(1, n - 1), 0.6)));
const rollS = (a, b, n) => Array.from({ length: n }, (_, i) => round(a + (b - a) * Math.pow(i / Math.max(1, n - 1), 0.55)));

/** The one person a picture names, in capitals, when its identity holds; '' for a logo, a group or a hedged caption. */
export function personName(m) {
  if (!m || isLogoMedia(m) || (m.people ?? []).length !== 1) return '';
  const ok = (m.flags ?? []).includes('identity:verified') || !HEDGED.test(String(m.shows ?? ''));
  return ok ? nameOf(m).toUpperCase() : '';
}

/** The big word on the hit: a figure in the charged words ("$44M"), else the charged words themselves when short. Never made up. */
export function hitWord(charged) {
  const stamp = stampOf(charged);
  if (stamp) return stamp;
  const said = String(charged ?? '').trim().replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, '');
  if (!said || said.split(/\s+/).length > 4 || said.length > 26) return null;
  return said.toUpperCase();
}

/** The labels with their times (label `on` words; a missing word spreads evenly and is reported). Text as said, in capitals. */
export function labelsOf(choice, env) {
  const list = (choice.labels ?? []).filter((l) => String(l?.text ?? '').trim());
  if (!list.length) return [];
  const times = beatTimes(list.map((l) => ({ asset: `the label "${l.text}"`, on: l.on })), { ...env, minGap: 0.2 });
  return list.map((l, i) => ({ text: String(l.text).trim().replace(/\s+/g, ' ').toUpperCase(), t: times[i], for: l.for ?? null }));
}

/** The one hot (orange) title when there are two or more: the largest money figure if titles carry figures, else the last
 *  title (the build's peak). A lone title stays paper white. */
function hotIndex(titles) {
  if (titles.length < 2) return -1;
  let best = -1;
  let value = -1;
  titles.forEach((s, i) => { const v = moneyFigure(s)?.value ?? -1; if (v > value) { value = v; best = i; } });
  return value > 0 ? best : titles.length - 1;
}

// ── Projector Slides ────────────────────────────────────────────────────────────────────────────

/** At least this many slides clack through before the hit (the lab's fewest was six). */
export const MIN_SLIDES = 6;
const SLIDE_GAP = 0.2;

function projector(choice, env) {
  const { duration, media, report } = env;
  const times = beatTimes(choice.beats, { ...env, minGap: SLIDE_GAP });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i] }));
  const labels = labelsOf(choice, env);
  const charged = chargedAt(choice, env, beats[beats.length - 1].t);
  const tc = tcWithin(charged, 1.4, duration, 0.9);
  // The picture on the charged words is the one the camera goes through; without one, the last slide fills the frame.
  const onHit = beats.length > 1 ? [...beats].reverse().find((b) => b.t >= tc - 0.12) ?? null : null;
  const hitAsset = (onHit ?? beats[beats.length - 1]).asset;
  const last = round(tc - 0.18);
  const assets = new Set(choice.beats.map((b) => b.asset));
  const roles = new Map();
  for (const l of labels) if (l.for && assets.has(l.for) && !roles.has(l.for)) roles.set(l.for, l.text);
  const free = labels.filter((l) => !(l.for && assets.has(l.for)));

  const slides = [];
  for (const b of beats) {
    if (b === onHit) continue;
    if (b.t >= last) { report(`hook_beat_late: ${b.asset} lands in the breath before the hit; it is not a slide`); continue; }
    slides.push({ t: b.t, asset: b.asset, title: null });
  }
  // A free label lands on the photo already on its word, else on a dark title slide of its own.
  for (const l of free) {
    if (l.t >= last) { report(`hook_label_late: "${l.text}" lands after the build; the hit word carries the end`); continue; }
    const near = slides.filter((s) => s.asset && !s.title && Math.abs(s.t - l.t) < SLIDE_GAP).sort((a, b) => Math.abs(a.t - l.t) - Math.abs(b.t - l.t))[0];
    if (near) near.title = l.text;
    else slides.push({ t: l.t, asset: null, title: l.text });
  }
  slides.sort((a, b) => a.t - b.t);
  const kept = [];
  for (const s of slides) {
    const prev = kept[kept.length - 1];
    if (prev && s.t - prev.t < SLIDE_GAP) {
      if (!prev.asset && s.asset && !s.title) { prev.asset = s.asset; continue; }
      if (prev.asset && !prev.title && s.title && !s.asset) { prev.title = s.title; continue; }
      s.t = round(prev.t + SLIDE_GAP);
      if (s.t >= last) { report(`hook_crowded: ${s.asset ?? `"${s.title}"`} has no room before the hit`); continue; }
    }
    kept.push(s);
  }
  // Frame 1 is alive: the first slide clacks in by 0.17 s, whatever its word.
  if (kept.length) kept[0].t = round(clamp(Math.min(kept[0].t, 0.17), 0.05, last));
  // The build: quick re-slides into the hit (the story's pictures again, latest first, closer), then, while fewer than six
  // have clacked, the slide before a long gap clacks in again, closer (the carousel's double advance).
  const shown = [...new Set([...kept].reverse().filter((s) => s.asset).map((s) => s.asset))];
  if (!shown.length) shown.push(hitAsset);
  let again = 0;
  for (const d of [0.42, 0.2]) {
    const t = round(tc - d);
    const prev = kept[kept.length - 1];
    if (prev && t < prev.t + SLIDE_GAP) continue;
    let asset = shown[again++ % shown.length];
    if (shown.length > 1 && asset === prev?.asset) asset = shown[again++ % shown.length];
    kept.push({ t, asset, title: null, again: true });
  }
  while (kept.length < MIN_SLIDES && kept.length) {
    let best = null;
    for (let i = 0; i < kept.length - 1; i++) {
      const g = kept[i + 1].t - kept[i].t;
      if (g >= 2 * SLIDE_GAP + 0.05 && (!best || g > best.g)) best = { i, g };
    }
    if (!best) break;
    const before = kept[best.i];
    kept.splice(best.i + 1, 0, { t: round(before.t + best.g / 2), asset: before.asset, title: before.title, again: true });
  }
  if (!kept.length) kept.push({ t: 0.05, asset: hitAsset, title: null, again: true });
  // A person is named once, on their first photo without a title; a role label for that picture sits under the name.
  const seen = new Set();
  for (const s of kept) {
    if (!s.asset || s.again || s.title) continue;
    const name = personName(media[s.asset]);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    s.name = name;
    if (roles.has(s.asset)) s.role = roles.get(s.asset);
  }
  const titles = [...new Set(kept.filter((s) => s.title).map((s) => s.title))];
  const hot = titles[hotIndex(titles)] ?? null;
  kept.forEach((s) => { if (s.title) s.hot = s.title === hot; });
  kept.forEach((s, i) => { s.k = i; });
  const soundBeats = kept.map((s) => s.t);
  return { id: 'slide_carousel', duration, slides: kept, hit: { asset: hitAsset, word: hitWord(choice.charged) }, tc, soundBeats, pulse: { beats: soundBeats.filter((t) => t > 0.12), charged: tc } };
}

// ── Wall of Screens ─────────────────────────────────────────────────────────────────────────────

/** The big centre set (SCREENS index) the hook opens tight on. */
export const HERO_SET = 9;
/** At least this many sets power on with their full sound before the rush (the lab's two stories had fifteen). */
export const MIN_ON = 15;
const ROLL = 9;
let order = null;
/** Pixel rects of the 32 sets (plates/screens-key), and their order outward from the hero set. Lazy: plan.js loads first. */
export function tvSets() {
  if (!order) {
    const rects = SCREENS.map((q) => [q[0] * W - 1, q[1] * H - 1, q[2] * W + 2, q[3] * H + 2]);
    const hc = [rects[HERO_SET][0] + rects[HERO_SET][2] / 2, rects[HERO_SET][1] + rects[HERO_SET][3] / 2];
    const ord = rects.map((r, i) => [i, Math.hypot(r[0] + r[2] / 2 - hc[0], (r[1] + r[3] / 2 - hc[1]) * 0.8)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    order = { rects, hc, order: ord };
  }
  return order;
}
const SHARES = [0.42, 0.3, 0.55];

function wallPlan(choice, env) {
  const { duration, media } = env;
  const { order: ORDER } = tvSets();
  const times = beatTimes(choice.beats, { ...env, minGap: 0.2 });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i], m: media[b.asset] }));
  const labels = labelsOf(choice, env).filter((l) => !l.for);
  const charged = chargedAt(choice, env, beats[beats.length - 1].t);
  const tc = tcWithin(charged, 2.0, duration, 0.9);
  const hero = beats[0];
  // The hit: a picture on the charged words takes over all 32 sets ('unify'); none, and the whole wall dies ('die').
  const onHit = beats.length > 1 ? [...beats.slice(1)].reverse().find((b) => b.t >= tc - 0.12) ?? null : null;
  const mode = onHit ? 'unify' : 'die';
  // The flip: the first later picture of a different named person turns the hero set and its lit neighbours to them.
  const heroName = personName(hero.m);
  const flipBeat = heroName ? beats.find((b, i) => i >= 2 && b !== onHit && b.t < tc - 0.6 && personName(b.m) && personName(b.m) !== heroName) ?? null : null;
  const heroLabels = labels.filter((l) => l.t < tc - 0.1);
  const lastLead = Math.max(0, ...heroLabels.map((l) => l.t), flipBeat ? flipBeat.t : 0);
  const rushAt = round(clamp(Math.max(tc - 1.6, 0.5 * tc, lastLead + 0.4), 0.3, tc - 0.5));
  const rest = beats.slice(1).filter((b) => b !== onHit && b !== flipBeat && b.t < tc);
  const early = rest.filter((b) => b.t < rushAt).slice(0, 31 - ROLL - 4);
  const rolling = rest.filter((b) => b.t >= rushAt);
  const rollN = Math.min(31 - early.length - 4, Math.max(ROLL, MIN_ON - (1 + heroLabels.length + early.length)));
  const rollFrom = round(clamp(rolling[0]?.t ?? rushAt + 0.3 * (tc - rushAt), rushAt, tc - 0.3));
  const rollTimes = rollT(rollFrom, tc - 0.08, rollN);
  const rushN = 31 - early.length - rollN;
  const rushTimes = rollT(rushAt, tc - 0.05, rushN);
  // Pictures for the roll: the build's own beats as they come, else every picture after the hero, latest first.
  const pool = rest.length ? [...rest].reverse() : [hero];
  const rollPic = (t, i) => { const come = rolling.filter((b) => b.t <= t + 0.02); const from = come.length ? come : rolling.length ? [rolling[0]] : pool; return from[i % from.length].asset; };
  // The rush shows every photo of the story, the hit's own picture among them (it takes over the wall a moment later).
  const photos = [hero, ...rest, ...(flipBeat ? [flipBeat] : []), ...(onHit ? [onHit] : [])].filter((b) => !isLogoMedia(b.m));
  const rushPool = photos.length ? photos : [hero, ...rest];

  const sets = [{ n: 0, i: ORDER[0], t: 0, asset: hero.asset, share: 0.5, kind: 'hero' }];
  early.forEach((b) => sets.push({ n: sets.length, i: ORDER[sets.length], t: b.t, asset: b.asset, share: 0.42, kind: 'beat' }));
  rollTimes.forEach((t, k) => sets.push({ n: sets.length, i: ORDER[sets.length], t, asset: rollPic(t, k), share: SHARES[k % 3], kind: 'roll' }));
  rushTimes.forEach((t, k) => sets.push({ n: sets.length, i: ORDER[sets.length], t, asset: rushPool[(k * 5) % rushPool.length].asset, share: SHARES[(k + 1) % 3], kind: 'rush' }));
  // The hero set's channels: its picture, then each label on its word (a title holds until the next one).
  const titles = heroLabels.map((l) => l.text);
  const hot = hotIndex(titles);
  const channels = [{ t: 0, asset: hero.asset }, ...heroLabels.map((l, k) => ({ t: l.t, title: l.text, hot: k === hot }))];
  let flip = null;
  if (flipBeat) {
    const to = {};
    [0, 2, 3, 4, 5].forEach((n, k) => { if (sets[n] && sets[n].t <= flipBeat.t) to[n] = { asset: flipBeat.asset, share: [0.5, 0.42, 0.62, 0.36, 0.5][k] }; });
    flip = { t: flipBeat.t, asset: flipBeat.asset, to };
  }
  const onTimes = [0, ...[...heroLabels.map((l) => l.t), ...early.map((b) => b.t)].sort((a, b) => a - b), ...rollTimes];
  const pulseBeats = [...heroLabels.map((l) => l.t), ...early.map((b) => b.t), ...(flip ? [flip.t] : [])].filter((t) => t > 0.12 && t < tc).sort((a, b) => a - b);
  return {
    id: 'wall_of_screens', duration, tc, sets, channels, flip, rushAt,
    hit: { mode, asset: onHit?.asset ?? null, word: hitWord(choice.charged) },
    soundBeats: onTimes, sound: { on: onTimes, rush: rushTimes, flip: flip?.t ?? null, mode },
    pulse: { beats: pulseBeats, charged: tc },
  };
}

/** id → plan(choice, env), as plan.js PLANS. */
export const PLANS_PLATES = { slide_carousel: projector, wall_of_screens: wallPlan };

// ── Scores: the lab's (h5.mjs projectorSound / wallSound + the mixer's air and fx), event for event ─────────────────
// Gains are the lab's. No pan (a file event has none). The lab's breath (the effects bus at 6% from 0.15 s before the hit) is
// kept as it was heard: a sound that starts in it plays at 6%, beds stop at its edge, and the two lead-ins built to land on the
// hit (the tray's ka-chunk and the cinematic whoosh) play whole. The lab's focus click was near silent (a bandpass width read
// as Q); here it is heard, at 40% of its lab gain.

const PL = (name) => CINE(`pl-${name}`);
const PNO = ['pno131', 'pno156', 'pno196', 'pno233', 'pno262', 'pno311', 'pno392', 'pno523'];
/** The projector's pulse on each slide, at half the piano note's pitch: the shared kit's where it has one. Lazy (import cycle). */
const half = (n) => (n % 2 ? PL(['pulse78', 'pulse117', 'pulse156', 'pulse262'][(n - 1) / 2]) : CINE(['pulse65', 'pulse98', 'pulse131', 'pulse196'][n / 2]));
const GLASS = ['glass262', 'glass330', 'glass392', 'glass523', 'glass659', 'glass784', 'glass1047'];
const RISERS = [3, 2.5, 2, 1.5, 1];
const REVCYMS = [1.6, 1, 0.5];
const BED_LEN = 4;
const FOCUS = 0.4;

function mixer(p) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => {
    if (t + 0.01 < 0 || t > duration) return;
    out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead });
  };
  /** A bed longer than its file: the file again with a small overlap. */
  const bedA = (src, t, gain, len) => { for (let s = t; s < t + len - 0.05; s += BED_LEN - 0.15) A(src, s, gain, { trim: Math.min(BED_LEN, t + len - s) }); };
  const riser = () => { const d = RISERS.find((x) => x <= gap - 0.05); if (d) A(CINE(`riser${Math.round(d * 10)}`), gap - d, 0.38); };
  const revcym = () => { const d = REVCYMS.find((x) => x <= gap - 0.05); if (d) A(CINE(`revcym${Math.round(d * 10)}`), gap - d, 0.42); };
  const done = () => out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
  return { A, bedA, riser, revcym, gap, done };
}

function projectorScore(p) {
  const { duration, tc } = p;
  const slides = p.soundBeats;
  const { A, bedA, riser, revcym, gap, done } = mixer(p);
  A(PL('lampon'), 0, 0.8); A(CINE('boom'), 0, 0.55); A(CINE('sub'), 0, 0.45); A(CINE('crack'), 0, 0.25);
  bedA(PL('fan'), 0.02, 0.32, gap - 0.02); bedA(PL('crackle'), 0, 0.3, gap); A(CINE('drone'), 0.3, 0.14, { trim: gap - 0.3 });
  slides.forEach((t, i) => {
    const n = Math.min(i, PNO.length - 1);
    A(PL('advance'), Math.max(0, t - 0.07), 0.85); A(PL(PNO[n]), t, 0.32); A(half(n), t, 0.3 + 0.04 * i);
    A(PL('focus'), t + 0.08, 0.35 * FOCUS);
  });
  riser(); revcym();
  rollS(gap - 0.7, gap - 0.04, 8).forEach((t, i) => A(PL('focus'), t, (0.15 + 0.03 * i) * FOCUS));
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(PL('advance'), tc - 0.075, 0.9, { lead: true }); A(PL('chsus'), tc, 0.5); A(PL('shimmer'), tc, 0.42); A(CINE('braam'), tc, 0.35); A(CINE('ring'), tc, 0.28);
  A(FOLEY.whooshC[0], tc - 0.06, 0.4, { lead: true }); A(PL('lampon'), tc, 0.5);
  A(PL('pno131'), tc + 0.2, 0.3); A(PL('pno196'), tc + 0.45, 0.22); A(PL('trem131'), tc + 0.15, 0.12); A(CINE('boom'), tc + 1, 0.2); bedA(PL('fan'), tc + 0.3, 0.16, duration - tc - 0.3);
  // the mixer: a breath of air ahead of every beat, a shutter and a slide on every slide, the whoosh on the hit
  slides.slice(1).forEach((t, i, b) => A(CINE('air'), t - 0.12, 0.12 + 0.1 * (i / b.length)));
  slides.forEach((t, i) => { A(pick(FOLEY.shutter, i), t - 0.02, 0.38); A(pick(FOLEY.slide, i), t + 0.03, 0.3); });
  A(CINE('whoosh'), tc, 0.55);
  return done();
}

function wallScore(p) {
  const { duration, tc } = p;
  const { on, rush, flip, mode } = p.sound;
  const { A, bedA, riser, revcym, gap, done } = mixer(p);
  A(CINE('boom'), 0, 0.5); A(CINE('sub'), 0, 0.4); A(PL('poweron'), 0, 0.8); A(PL('glass262'), 0, 0.28);
  A(CINE('drone'), 0, 0.15, { trim: gap });
  on.forEach((t, i) => {
    A(PL('poweron'), t, 0.55 - 0.015 * Math.min(i, 20)); A(PL('static'), t, 0.24); A(PL(GLASS[i % GLASS.length]), t + 0.01, 0.2);
    if (i % 3 === 0) bedA(PL('hum'), t, 0.1 + 0.02 * (i / 3), Math.max(0.1, gap - t));
  });
  // the rush: every remaining set lights with its own burst of static and its switch, a glass note on every other one
  rush.forEach((t, i) => {
    A(PL('static'), t, 0.15 + 0.004 * i); A(PL('relay'), t, 0.16);
    if (i % 2 === 0) A(PL(GLASS[(i + 3) % GLASS.length]), t, 0.1);
  });
  if (flip != null) { A(CINE('whoosh'), flip - 0.05, 0.5); [0, 1, 2, 3, 4, 5].forEach((i) => A(PL('relay'), flip + i * 0.02, 0.45)); A(CINE('pulse98'), flip, 0.45); A(PL('glass392'), flip + 0.1, 0.18); }
  riser(); revcym();
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(CINE('crack'), tc, 0.4); A(FOLEY.whooshC[0], tc - 0.05, 0.4, { lead: true });
  if (mode === 'die') {
    A(PL('powerdown'), tc, 0.6); A(PL('tapestop'), tc + 0.02, 0.4); A(PL('rumble'), tc, 0.55); A(PL('chminor'), tc, 0.5); A(CINE('braam'), tc, 0.3);
    [0, 0.03, 0.05, 0.08, 0.1, 0.13].forEach((d) => A(PL('relay'), tc + d, 0.4));
    A(PL('tom65'), tc + 0.35, 0.3); A(CINE('boom'), tc + 1.1, 0.2);
  } else {
    A(PL('chmajor'), tc, 0.55); A(CINE('braam'), tc, 0.45); A(PL('shimmer'), tc, 0.4); A(CINE('ring'), tc, 0.3);
    [0, 0.012, 0.025, 0.037, 0.05, 0.062].forEach((d) => A(PL('clunk'), tc + d, 0.35));
    bedA(PL('hum'), tc + 0.1, 0.12, duration - tc - 0.1); A(PL('glass523'), tc + 0.25, 0.18); A(CINE('boom'), tc + 1, 0.22);
  }
  // the mixer: air ahead of every set's word, a thud as each set comes on, the whoosh on the hit
  on.slice(1).forEach((t, i, b) => A(CINE('air'), t - 0.12, 0.12 + 0.1 * (i / b.length)));
  on.forEach((t, i) => A(CINE('thud'), t + 0.02, 0.25 + 0.01 * Math.min(i, 20)));
  A(CINE('whoosh'), tc, 0.55);
  return done();
}

/** id → score(plan) → file cues, as plan.js SCORES. */
export const SCORES_PLATES = { slide_carousel: projectorScore, wall_of_screens: wallScore };
