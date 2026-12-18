// Plans and scores for the six hooks (2026-12-17 build): Redacted, Deadline, Vote, Then/Now, Table, Fork. See templates-six.js.
// Pure, no DOM. Helpers come from plan.js and are only used inside functions, so the import cycle with plan.js is safe.
//
// SOFT templates: each hook keeps the lab's shape (its order of events, look and sound) and the reel fills the slots:
// pictures (beats), names (from the inventory), short labels (choice.labels, quoted from the script) and WHEN each event
// lands, all from the spoken words. Every plan carries `map`: pairs [lab time, this line's time] for the hook's events,
// anchored on words. The picture (templates-six.js) and the sound (SCORES_SIX) both run the lab's event times through it,
// so they stay locked to this voice, and a score never has fewer events than the lab's (Lucas: "DO NOT do fewer sounds.
// EVER."). A label that's missing draws nothing; nothing is invented.

import * as K from './plan.js';

// ── The time map ────────────────────────────────────────────────────────────────────────────────

/**
 * The map from the lab's times to this line's: `pairs` [lab time, line time or null] in the lab's order, ending on the hit
 * (labTc → tc). A missing or out-of-order time is filled in proportion to the lab's spacing between its neighbours. Pure.
 */
export function anchorMap(pairs, labTc, tc, gap = 0.08) {
  const pts = [[0, 0], ...pairs.map(([l, p]) => [l, Number.isFinite(p) ? p : null]), [labTc, tc]];
  let last = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i][1];
    if (p == null) continue;
    if (p < last + gap || p > tc - gap) pts[i][1] = null;
    else last = p;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    if (pts[i][1] != null) continue;
    let a = i - 1;
    while (pts[a][1] == null) a--;
    let b = i + 1;
    while (pts[b][1] == null) b++;
    const x = (pts[i][0] - pts[a][0]) / Math.max(1e-6, pts[b][0] - pts[a][0]);
    pts[i][1] = pts[a][1] + (pts[b][1] - pts[a][1]) * x;
  }
  return pts.map(([l, p]) => [Math.round(l * 1000) / 1000, Math.round(p * 1000) / 1000]);
}

/** A lab time on this line: piecewise linear through the map; after the hit, real time. Pure. */
export function warp(map, t) {
  if (t <= 0) return t;
  const end = map[map.length - 1];
  if (t >= end[0]) return end[1] + (t - end[0]);
  for (let i = 1; i < map.length; i++) {
    if (t <= map[i][0]) {
      const [x0, y0] = map[i - 1];
      const [x1, y1] = map[i];
      return y0 + ((t - x0) / Math.max(1e-6, x1 - x0)) * (y1 - y0);
    }
  }
  return t;
}

// ── Slots ───────────────────────────────────────────────────────────────────────────────────────

const up = (s) => String(s ?? '').trim().toUpperCase();
const isLogo = (m) => m?.kind === 'logo' || (m?.flags ?? []).includes('logo');
/** A person's name in capitals from the inventory, never from a label; a logo or a place has none. */
const nameUp = (m) => (m && !isLogo(m) && m.kind !== 'place_photo' ? up(K.nameOf(m)) : '');

/** Beat times, the labels (each with its time), a picture's caption, the free labels in order, and when the voice ends. */
function slots(choice, env) {
  const times = K.beatTimes(choice.beats, env);
  const labels = (choice.labels ?? []).filter((l) => String(l?.text ?? '').trim());
  const lt = labels.length ? K.beatTimes(labels.map((l) => ({ asset: `the label "${l.text}"`, on: l.on })), env) : [];
  const all = labels.map((l, i) => ({ text: String(l.text).trim(), t: lt[i], for: l.for ?? null }));
  const roleOf = (asset) => all.find((l) => l.for === asset)?.text ?? '';
  const free = all.filter((l) => !l.for);
  return { times, roleOf, free, all, vend: K.voiceEnd(env.words, env.duration) };
}

/** Word starts in (from, to), at least `gap` apart; the last `n`. */
const wordsIn = (words, from, to, gap, n) => K.wordsBetween(words, from, to, gap).filter((t) => t > from && t < to).slice(-n);

// ── Redacted: a document comes up over the people in it, and its bars rip off word by word as the voice says them ────
const RED = { tc: 3.66, dur: 5.2 };
function redacted(choice, env) {
  const { duration, media, words } = env;
  const { times, roleOf, free, vend } = slots(choice, env);
  const A = choice.beats[0].asset;
  const B = choice.beats[1]?.asset ?? null;
  const s2 = B ? K.round(K.clamp(times[1], 0.35, Math.max(0.35, duration - 2.2))) : null;
  const charged = K.chargedAt(choice, env, vend * 0.85);
  const header = free[0] ?? null;
  // The document comes up on its own beat (or 0.6 s before its header's words), else two-fifths of the way to the hit.
  let dk = choice.beats[2] ? times[2] : header ? header.t - 0.6 : K.clamp(0.4 * charged + 0.6 * (s2 ?? 0) + 0.4, 0, charged);
  dk = Math.max(dk, (s2 ?? 0) + 0.5, 0.6);
  const tc = K.tcWithin(Math.max(charged, dk + 0.7), 1.2, duration, 0.9);
  if (dk > tc - 0.6) dk = Math.max((s2 ?? 0) + 0.3, tc - 0.6);
  // Under the bars: the words the voice says between the document and the hit, quoted as said (the last seven).
  // The hit word is the orange one under the last bar, never also a black word above it (fresh reel 3ee08069, 2026-12-17:
  // the document came up late, the hit moved past "email", and the page read EMAIL / EMAIL): the quote stops before it.
  const said = (words ?? []).filter((w) => (w.start ?? 0) >= dk + 0.25 && (w.start ?? 0) < Math.min(tc, charged) - 0.06).slice(-7);
  const quote = said.map((w) => ({ text: up(w.text).replace(/^[“"'(]+|[”"')]+$/g, ''), t: K.round(w.start) })).filter((w) => w.text);
  const hot = up(choice.charged) || up(words?.[words.length - 1]?.text) || '';
  const rips = quote.map((w) => w.t);
  const map = anchorMap([[0.93, s2], [1.9, dk], [2.75, rips[0] ?? null], [3.4, rips.length > 1 ? rips[rips.length - 1] : null]], RED.tc, tc);
  const M = (t) => warp(map, t);
  // The lab's nine beats: the open's first word, each picture, the document, and the five words under the bars.
  const five = [0, 1, 2, 3, 4].map((i) => rips[i] ?? M([2.75, 2.94, 3.07, 3.23, 3.4][i]));
  const beats = [M(0.34), s2 ?? M(0.93), M(1.25), K.round(dk), ...five].map(K.round).sort((a, b) => a - b);
  const shot = (asset, t) => (asset ? { asset, t: K.round(t), name: nameUp(media[asset]), role: roleOf(asset), logo: isLogo(media[asset]) } : null);
  return {
    id: 'redacted', duration, map, tc, dk: K.round(dk), shots: [shot(A, 0), shot(B, s2 ?? 0)].filter(Boolean), back: choice.beats[2]?.asset ?? A,
    header: header ? up(header.text) : '', quote, hot, rips, vend, soundBeats: beats, pulse: { beats, charged: tc },
  };
}

// ── Deadline: the people, then a station board drops in and flips through the steps the voice names, the last on the hit ──
const DL = { tc: 3.72, dur: 5.1 };
const CLOCK = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]\.?M\.?)?$/i;
function deadline(choice, env) {
  const { duration, media } = env;
  const { times, roleOf, free, vend } = slots(choice, env);
  const [A, B, C] = [0, 1, 2].map((i) => choice.beats[i]?.asset ?? null);
  const s2 = B ? K.round(K.clamp(times[1], 0.35, Math.max(0.35, duration - 2.2))) : null;
  const charged = K.chargedAt(choice, env, vend * 0.85);
  const steps = free.slice(0, 6);
  let band = steps.length ? steps[0].t : K.clamp(0.45 * charged + 0.55 * (s2 ?? 0) + 0.3, 0, charged);
  band = Math.max(band, (s2 ?? 0) + 0.45, 0.6);
  const tc = K.tcWithin(Math.max(charged, band + 0.8), 1.3, duration, 0.9);
  if (band > tc - 0.7) band = Math.max((s2 ?? 0) + 0.3, tc - 0.7);
  const last = steps[steps.length - 1];
  const clock = last && CLOCK.exec(last.text);
  let board = null;
  if (clock) {
    // A clock races to the deadline the voice names and stops on it on the hit.
    const h = Number(clock[1]);
    const target = h * 3600 + Number(clock[2]) * 60 + Number(clock[3] ?? 0);
    board = { kind: 'clock', target, suffix: clock[4] ? up(clock[4]).replace(/\./g, '') : '', seconds: !!clock[3] || true };
  } else if (steps.length >= 2) {
    // Each step flips in on its words; the last one is the hit.
    let prev = band - 0.01;
    const flips = steps.map((s, i) => {
      const t = i === 0 ? band : i === steps.length - 1 ? tc : K.clamp(s.t, prev + 0.2, tc - 0.2 * (steps.length - i));
      prev = t;
      return { text: up(s.text), t: K.round(t) };
    });
    board = { kind: 'flip', flips };
  } else if (steps.length === 1) board = { kind: 'flip', flips: [{ text: up(steps[0].text), t: K.round(tc) }] };
  const map = anchorMap([[0.8, s2], [1.84, band]], DL.tc, tc);
  const M = (t) => warp(map, t);
  const beats = [0.15, 0.6, 0.8, 1.29, 1.58, 1.84, 2.62, 3.33, 3.46].map((t) => K.round(M(t)));
  const shot = (asset, t) => (asset ? { asset, t: K.round(t), name: nameUp(media[asset]), role: roleOf(asset), logo: isLogo(media[asset]) } : null);
  return {
    id: 'deadline', duration, map, tc, band: K.round(band), shots: [shot(A, 0), shot(B, s2 ?? 0)].filter(Boolean), after: C ?? B ?? A,
    board, big: board?.kind === 'flip' ? '' : up(choice.charged), vend, soundBeats: beats, pulse: { beats, charged: tc },
  };
}

// ── Vote: the contenders light up in columns, the ones knocked out go dark under a stamp, the survivors take the frame ──
const VOTE = { tc: 3.07, dur: 4.6 };
function vote(choice, env) {
  const { duration, media } = env;
  const { times, roleOf, free, vend } = slots(choice, env);
  const n = choice.beats.length;
  const cols = Math.max(1, Math.min(4, n - 1));
  const keep = cols >= 4 ? 2 : 1;
  const outs = Math.max(0, Math.min(2, cols - keep));
  const prizeAt = n > cols ? times[cols] : null;
  const charged = K.chargedAt(choice, env, vend * 0.85);
  // The stamps: the free labels said once every column is lit, in order, one per column knocked out.
  const stamps = free.filter((l) => l.t > times[cols - 1] + 0.05).slice(0, outs);
  const lo = Math.max(1.2, (stamps[stamps.length - 1]?.t ?? prizeAt ?? times[cols - 1]) + 0.3);
  const tc = K.tcWithin(Math.max(charged, lo), lo, duration, 0.9);
  const lights = times.slice(0, cols).map((t, i) => (i === 0 ? Math.min(t, 0.02) : t));
  const map = anchorMap([
    [0.02, lights[0]], [0.28, lights[1] ?? null], [0.54, lights[2] ?? null], [0.93, lights[3] ?? null], [1.32, prizeAt],
    [2.36, stamps[0]?.t ?? null], [2.81, stamps[1]?.t ?? null],
  ], VOTE.tc, tc);
  const M = (t) => warp(map, t);
  const columns = choice.beats.slice(0, cols).map((b, i) => {
    const m = media[b.asset];
    return { asset: b.asset, logo: isLogo(m), name: up(roleOf(b.asset)) || (isLogo(m) ? '' : K.shortName(m)), on: K.round(M([0.02, 0.28, 0.54, 0.93][i])), out: i < outs ? K.round(M([2.36, 2.81][i])) : null, stamp: i < outs ? up(stamps[i]?.text) : '' };
  });
  const prize = choice.beats.slice(cols, cols + 3).map((b) => ({ asset: b.asset, name: nameUp(media[b.asset]), logo: isLogo(media[b.asset]) }));
  const beats = [0.02, 0.28, 0.54, 0.93, 1.32, 1.56, 2.36, 2.81].map((t) => K.round(M(t)));
  return { id: 'vote', duration, map, tc, columns, prize, prizeAt: K.round(M(1.32)), big: up(choice.charged), vend, soundBeats: beats, pulse: { beats, charged: tc } };
}

// ── Then / Now: then, a small thing on a dark desk counting its figures; on the hit the camera pulls back on what it became ──
const TN = { tc: 4.05, dur: 5.6 };
function thenNow(choice, env) {
  const { duration, media } = env;
  const { times, roleOf, free, vend } = slots(choice, env);
  // The beats in order: then (a picture or a logo), its logo, the small subject, now, its logo; logos are told by the inventory.
  const bs = choice.beats.map((b, i) => ({ asset: b.asset, t: times[i], logo: isLogo(media[b.asset]) }));
  let k = 0;
  const then = bs[k++];
  const thenLogo = !then.logo && bs[k]?.logo && bs.length > 2 ? bs[k++] : null;
  const subject = bs[k] ? bs[k++] : then;
  const rest = bs.slice(k);
  const nowPic = rest.find((b) => !b.logo) ?? null;
  const nowLogo = rest.find((b) => b.logo) ?? null;
  const cut = subject === then ? null : subject.t;
  const charged = K.chargedAt(choice, env, vend * 0.85);
  const lo = Math.max(1.6, (cut ?? 0.67) + 1.0);
  const tc = K.tcWithin(Math.max(charged, lo), lo, duration, 0.9);
  // The free labels by when they're said: the dateline before the cut, the figure (the first with a digit), its line, the count.
  const before = free.filter((l) => cut != null && l.t < cut - 0.05);
  const mids = free.filter((l) => !before.includes(l) && l.t < tc - 0.05);
  const after = free.filter((l) => l.t >= tc - 0.05);
  const figure = mids.find((l) => /\d/.test(l.text)) ?? null;
  const others = mids.filter((l) => l !== figure);
  const sub = figure ? others.find((l) => l.t >= figure.t) ?? null : null;
  const count = others.filter((l) => l !== sub).pop() ?? null;
  const role = roleOf(subject.asset);
  const roleT = role ? K.beatTimes([{ asset: 'role', on: (choice.labels ?? []).find((l) => l.for === subject.asset)?.on }], { ...env, report: () => {} })[0] : null;
  const map = anchorMap([
    [0.67, cut], [0.99, null], [1.19, roleT], [1.64, figure?.t ?? null], [2.29, sub?.t ?? null], [3.46, count?.t ?? null], [3.91, null],
  ], TN.tc, tc);
  const M = (t) => warp(map, t);
  const beats = [0.38, 0.67, 0.99, 1.19, 1.64, 2.29, 3.46, 3.55, 3.64, 3.73, 3.82, 3.91].map((t) => K.round(M(t)));
  return {
    id: 'then_now', duration, map, tc, then: then.asset, thenLogo: thenLogo?.asset ?? null, thenIsLogo: then.logo, subject: subject.asset,
    name: nameUp(media[subject.asset]), role, now: nowPic?.asset ?? subject.asset, nowLogo: nowLogo?.asset ?? null,
    dateline: up(before[0]?.text), figure: up(figure?.text), sub: up(sub?.text), count: up(count?.text), big: up(after[0]?.text) || up(choice.charged),
    vend, soundBeats: beats, pulse: { beats, charged: tc },
  };
}

// ── Table: a place, then prints laid round one seat at a table; on the hit cords pull taut from that seat to the others ──
const TB = { tc: 3.43, dur: 5.0 };
function table(choice, env) {
  const { duration, media } = env;
  const { times, roleOf, free, vend } = slots(choice, env);
  const placeA = choice.beats[0].asset;
  const seatsB = choice.beats.slice(1, 5);
  const hubT = seatsB.length ? times[1] : null;
  const charged = K.chargedAt(choice, env, vend * 0.85);
  const lastSeat = seatsB.length ? times[seatsB.length] : 1.2;
  const lo = Math.max(1.6, lastSeat + 0.5);
  const tc = K.tcWithin(Math.max(charged, lo), lo, duration, 0.9);
  const before = free.filter((l) => hubT == null || l.t < hubT - 0.05);
  const dateline = before.length >= 2 ? before[0] : null;
  const title = before.length ? before[before.length - 1] : null;
  const map = anchorMap([
    [0.67, title?.t ?? null], [1.06, hubT], [1.71, times[2] ?? null], [2.03, times[3] ?? null], [2.16, times[4] ?? null], [2.75, null],
  ], TB.tc, tc);
  const M = (t) => warp(map, t);
  const at = [1.06, 1.71, 2.03, 2.16];
  const seats = seatsB.map((b, i) => {
    const m = media[b.asset];
    return { asset: b.asset, logo: isLogo(m), name: nameUp(m), tag: up(roleOf(b.asset)), t: K.round(M(at[i])) };
  });
  const beats = [0.67, 1.06, 1.71, 2.03, 2.16, 2.75, 3.01].map((t) => K.round(M(t)));
  return {
    id: 'table', duration, map, tc, place: placeA, seats, dateline: up(dateline?.text), title: up(title?.text), big: up(choice.charged),
    vend, soundBeats: beats, pulse: { beats, charged: tc },
  };
}

// ── Fork: two people; the road splits in two futures, the weight swings on every word, and on the hit one goes dark ──
const FK = { tc: 4.24, dur: 5.6 };
function fork(choice, env) {
  const { duration, media, words } = env;
  const { times, roleOf, free, vend } = slots(choice, env);
  const A = choice.beats[0].asset;
  const B = choice.beats[1]?.asset ?? null;
  const rest = choice.beats.slice(2).map((b, i) => ({ asset: b.asset, t: times[i + 2], logo: isLogo(media[b.asset]) }));
  const roads = rest.filter((r) => !r.logo);
  const chips = rest.filter((r) => r.logo);
  const left = roads[0]?.asset ?? A;
  const right = roads[1]?.asset ?? B ?? A;
  const subject = B && (B === left || B === right) && A !== left && A !== right ? A : B ?? A;
  const s2 = B ? K.round(K.clamp(times[1], 0.35, Math.max(0.35, duration - 2.4))) : null;
  const charged = K.chargedAt(choice, env, vend * 0.85);
  let open = roads[0]?.t ?? free[0]?.t ?? null;
  const lo = Math.max(1.8, (open ?? (s2 ?? 0) + 0.6) + 0.9);
  const tc = K.tcWithin(Math.max(charged, lo), lo, duration, 0.9);
  if (open != null && (open < (s2 ?? 0) + 0.3 || open > tc - 0.6)) open = null;
  const from = open ?? (s2 ?? 0) + 0.3;
  const swings = wordsIn(words, from + 0.2, tc - 0.1, 0.1, 5);
  const map = anchorMap([[1.12, s2], [2.29, open], ...[2.94, 3.07, 3.66, 3.85, 4.05].map((l, i) => [l, swings.length === 5 ? swings[i] : null])], FK.tc, tc);
  const M = (t) => warp(map, t);
  const beats = [0.8, 1.12, 1.45, 1.97, 2.29, 2.94, 3.07, 3.66, 3.85, 4.05].map((t) => K.round(M(t)));
  const shot = (asset, t) => (asset ? { asset, t: K.round(t), name: nameUp(media[asset]), role: roleOf(asset), logo: isLogo(media[asset]) } : null);
  return {
    id: 'fork', duration, map, tc, shots: [shot(A, 0), shot(B, s2 ?? 0)].filter(Boolean), open: K.round(M(2.29)),
    swings: [2.94, 3.07, 3.66, 3.85, 4.05].map((t) => K.round(M(t))), left, right, subject, chips: [chips[0]?.asset ?? null, chips[1]?.asset ?? null],
    options: [up(free[0]?.text), up(free[1]?.text)],
    // Each road's words come up when the voice says them (never before the split opens, never after the hit): a label that
    // names the outcome must not give the payoff away seconds early (Siri pilot, 2026-12-17).
    optionAt: [free[0], free[1]].map((l) => K.round(K.clamp(l?.t ?? 0, M(2.29), tc))),
    big: up(choice.charged), vend, soundBeats: beats, pulse: { beats, charged: tc },
  };
}

/** id → plan(choice, env), as plan.js PLANS. */
export const PLANS_SIX = { redacted, deadline, vote, then_now: thenNow, table, fork };

// ── Scores: each hook's lab sound list (hk/lab/mix3.mjs, its H entry), event for event, through the time map ─────────

const S = (name) => `assets/kit/hooks/sfx/cine/six-${name}.mp3`;
const LIB = (file) => `assets/sfx-library/${file}.mp3`;
const fs1 = (dir, ids) => ids.map((id) => LIB(`freesound/${dir}/${id}`));
/** Foley the six add to plan.js's FOLEY, all voice-screened. */
const MORE_FOLEY = {
  tear: fs1('paper-tear', ['158526-1', '158526-2', '158526-3', '158526-4']),
  page: fs1('page-turn', ['136778-1', '164806-1', '164806-2']),
  cord: fs1('cord-taut', ['137711-1', '137711-2', '137711-3']),
  marker: fs1('marker-write', ['321137-1']),
};
/** The lab's notes. */
const N = { G1: 49, C2: 65.41, D2: 73.42, Eb2: 77.78, E2: 82.41, G2: 98, C3: 130.81, D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, G3: 196, Bb3: 233.08, C4: 261.63, D4: 293.66, Eb4: 311.13, E4: 329.63, G4: 392, Bb4: 466.16, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, C6: 1046.5, D6: 1174.66, E6: 1318.5, G6: 1567.98, A6: 1760, C7: 2093 };
const CM = [N.C3, N.Eb3, N.F3, N.G3, N.Bb3, N.C4, N.Eb4, N.G4, N.Bb4, N.C5];
const CMAJ = [N.C3, N.D3, N.E3, N.G3, N.C4, N.D4, N.E4, N.G4, N.C5, N.D5, N.E5, N.G5];
const LOWS = [N.C2, N.D2, N.E2, N.G2, N.C3, N.D3, N.E3, N.G3, N.C4, N.D4, N.E4, N.G4, N.C5, N.D5];
const hz = (f) => Math.round(f);
const pan = (name, p) => `${name}-${p < 0 ? 'l' : 'r'}${Math.round(Math.abs(p) * 100)}`;
const shared = new Set([65, 73, 82, 98, 110, 131, 147, 165, 196, 220]);

/** The six's instruments, by the lab's names. */
function kit() {
  const C = K.CINE;
  const X = {
    pno: (f) => S(`pno${hz(f)}`), pizz: (f) => S(`pizz${hz(f)}`), bell: (f) => S(`bell${hz(f)}`), knock: (f) => S(`knock${hz(f)}`),
    tom: (f) => S(`tom${hz(f)}`), glass: (f) => S(`glass${hz(f)}`), trem: (f, d) => S(`trem${hz(f)}-${d}`),
    heart: S('heart'), crackle: S('crackle'), shimmer: S('shimmer'), tapestop: S('tapestop'),
  };
  const Kk = {
    boom: C('boom'), crack: C('crack'), braam: C('braam'), ring: C('ring'), sub: C('sub'), tick: C('tick'), tock: S('tock'), air: C('air'),
    whoosh: C('whoosh'), drone: C('drone'), bowed: C('bowed'), whir: C('whir'), thud: C('thud'),
    pulse: (f) => (shared.has(hz(f)) ? C(`pulse${hz(f)}`) : S(`pulse${hz(f)}`)),
  };
  const CH = { minor: S('chminor'), major: S('chmajor'), power: S('chpower') };
  const F = { ...K.FOLEY, ...MORE_FOLEY };
  // Swells that must end on their mark: the files, longest first, each with its length.
  const FIT = {
    riser: [[30, 3], [25, 2.5], [20, 2], [15, 1.5], [10, 1]].map(([n, d]) => [C(`riser${n}`), d]),
    revcym: [[16, 1.6], [10, 1], [5, 0.5]].map(([n, d]) => [C(`revcym${n}`), d]),
    pnorev262: [[30, 3], [20, 2], [15, 1.5], [10, 1]].map(([n, d]) => [S(`pnorev262-${n}`), d]),
    pnorev196: [[30, 3], [20, 2], [15, 1.5], [10, 1]].map(([n, d]) => [S(`pnorev196-${n}`), d]),
    tapestop: [[X.tapestop, 1.1]],
  };
  return { X, K: Kk, CH, F, FIT };
}

/**
 * The lab's mixer, event by event (mix3.mjs `Aw`): a lab time goes through the map; a swell keeps its length and is placed
 * by its END (the longest file that still fits); a trimmed sound keeps its mapped length; where the map squeezes time the
 * sound plays a little softer; after the hit, under a voice still talking, it steps back. `beats`: the lab's beats on this
 * line, each with a breath of air before it.
 */
function mixer(p, fit) {
  const labTc = p.map[p.map.length - 1][0];
  // After the hit the lab's tail runs in real time; a frame too short for all of it gets it squeezed in, never cut.
  const room = Math.max(0.3, p.duration - 0.1 - p.tc);
  const k = Math.min(1, room / Math.max(0.1, (LAB_DUR[p.id] ?? p.duration) - labTc));
  const M = (t) => (t >= labTc ? p.tc + (t - labTc) * k : warp(p.map, t));
  const out = [];
  const put = (t, src, gain, dur = null) => { if (t >= 0 && t < p.duration - 0.02) out.push(K.at(t, src, gain, dur)); };
  /** One lab event at lab time `t`. `o.trim`: its lab length; `o.fit`: a swell's kind and lab length, placed by its end. */
  const A = (t, src, gain, o = {}) => {
    if (t + 0.01 < 0) return;
    let nt = M(t);
    let dur = null;
    let file = src;
    if (o.fit) {
      const end = M(t + o.len);
      const pickd = fit[o.fit].find(([, d]) => d <= o.len + 1e-6 && end - d >= 0);
      if (!pickd) return;
      [file] = pickd;
      nt = end - pickd[1];
    } else if (o.trim) dur = Math.max(0.05, M(t + o.trim) - nt);
    const slope = (M(t + 0.05) - M(t)) / 0.05;
    let g = slope < 0.8 ? gain * Math.max(0.55, slope / 0.8) : gain;
    if (t > labTc + 0.2 && nt < (p.vend ?? 0)) g *= 0.6;
    put(Math.max(0, nt), file, g, dur);
  };
  /** One event already in this line's time (a word, a rip). */
  const At = (t, src, gain, dur = null) => put(t, src, gain, dur);
  return { A, At, M, out };
}

/** The lab's breath before the hit: what starts in it plays far under, and nothing earlier rings into it (as cinematic()). */
function breath(out, tc) {
  const gap = tc - 0.15;
  return out.map((c) => {
    if (c.t >= gap && c.t < tc - 0.005) return { ...c, level_db: Math.max(-60, Math.round((c.level_db - 24) * 10) / 10) };
    if (c.t < gap && (c.dur == null || c.t + c.dur > gap)) return { ...c, dur: K.round(Math.max(0.05, gap - c.t)) };
    return c;
  });
}
const every = (a, b, step) => { const o = []; for (let t = a; t < b - 1e-6; t += step) o.push(t); return o; };
const lerpC = (a, b, x) => a + (b - a) * Math.max(0, Math.min(1, x));
const roll = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * Math.pow(i / (n - 1), 0.55));
const airs = (mx, beats) => beats.forEach((t, i) => mx.At(t - 0.12, K.CINE('air'), 0.12 + 0.1 * (i / beats.length)));

/** Deadline's clock in lab time: seconds before the deadline; races, then crawls through the last few (hooks2.js clockAt). */
export const clockLeft = (t, band = 1.84, tc = DL.tc) => (t < band ? 90 : Math.max(0, Math.round(90 * Math.pow(1 - Math.min(1, (t - band) / (tc - band)), 1.7))));
/** The clock's ticks in lab time: one each time the shown figure changes (every 5 s above 12, then every second). */
export function clockTicks(band = 1.84, tc = DL.tc) {
  const show = (s) => (s <= 12 ? s : Math.ceil(s / 5) * 5);
  const out = [];
  let last = clockLeft(band, band, tc);
  for (let t = band; t < tc; t += 1 / 120) {
    const s = clockLeft(t, band, tc);
    if (show(s) !== show(last)) out.push([t, s]);
    last = s;
  }
  return out;
}

const SIX_SCORES = {
  // A secret document: felt piano in C minor, a pizzicato pulse, marker and paper; the hit is a low piano chord.
  redacted: (p) => {
    const { X, K: k, CH, F, FIT } = kit();
    const mx = mixer(p, FIT);
    const { A, At } = mx;
    const tc = RED.tc;
    const gap = tc - 0.15;
    A(0, X.pno(N.C2), 0.6); A(0, X.pno(N.C3), 0.42); A(0, X.pno(N.Eb3), 0.34); A(0.012, X.pno(N.G3), 0.26); A(0, k.sub, 0.45); A(0, k.boom, 0.5);
    every(0.25, gap - 0.1, 0.25).forEach((t, i) => A(t, X.pizz(K.pick([N.C2, N.C2, N.G2, N.C3], i)), 0.2 + 0.14 * (t / gap)));
    p.soundBeats.forEach((t, i) => At(t, X.pno(CM[i]), 0.34));
    A(gap - 3, null, 0.45, { fit: 'pnorev262', len: 3 }); A(gap - 3, null, 0.35, { fit: 'pnorev196', len: 3 }); A(gap - 1.6, null, 0.35, { fit: 'revcym', len: 1.6 });
    A(tc, k.boom, 1); A(tc, k.sub, 0.8); A(tc, CH.minor, 0.6); A(tc, X.pno(N.C2), 0.7); A(tc, X.pno(N.C3), 0.5); A(tc, X.pno(N.Eb3), 0.4); A(tc, k.thud, 0.6); A(tc - 0.04, F.whooshC[0], 0.3);
    A(tc + 0.1, X.trem(N.C2, 2), 0.18); A(tc + 0.75, X.pno(N.G2), 0.25); A(tc + 1.0, X.pno(N.C3), 0.2);
    airs(mx, p.soundBeats);
    A(0.02, F.marker[0], 0.4, { trim: 0.6 }); A(0.3, F.marker[0], 0.3); A(0.93, K.pick(F.shutter, 0), 0.6); A(1.9, K.pick(F.slide, 0), 0.8); A(2.0, K.pick(F.drop, 0), 0.5);
    // A tear as each bar rips off its word (the lab's five at least, more when more words are under bars).
    const tears = [0, 1, 2, 3, 4].map((i) => p.rips[i] ?? mx.M([2.75, 2.94, 3.07, 3.23, 3.4][i])).concat(p.rips.slice(5));
    tears.forEach((t, i) => At(t, K.pick(F.tear, i), Math.min(1, 0.75 + i * 0.05)));
    A(tc, K.pick(F.tear, 3), 1.0); A(tc + 0.04, K.pick(F.flutter, 0), 0.5);
    return breath(mx.out, p.tc);
  },
  // A clock and a heartbeat that speed up; the hit stops the clock on a deep bell.
  deadline: (p) => {
    const { X, K: k, CH, F, FIT } = kit();
    const mx = mixer(p, FIT);
    const { A, At } = mx;
    const tc = DL.tc;
    const gap = tc - 0.15;
    A(0, X.bell(N.C3), 0.55); A(0, k.boom, 0.7); A(0, k.sub, 0.5); A(0, k.tick, 0.8); A(0, k.crack, 0.3);
    for (let t = 0.25; t < gap - 0.15; t += lerpC(0.82, 0.36, t / gap)) A(t, X.heart, 0.5 + 0.3 * (t / gap));
    A(0, k.drone, 0.2, { trim: gap });
    p.soundBeats.forEach((b, i) => { At(b, k.pulse(LOWS[i]), 0.42 + 0.3 * (i / p.soundBeats.length)); At(b, X.knock(K.pick([N.C4, N.G3], i)), 0.22); });
    A(gap - 3, null, 0.4, { fit: 'riser', len: 3 }); A(gap - 1.6, null, 0.45, { fit: 'revcym', len: 1.6 });
    A(tc, X.bell(N.C2), 0.8); A(tc, X.bell(N.C3), 0.35); A(tc, k.boom, 0.95); A(tc, k.sub, 0.8); A(tc, CH.minor, 0.45); A(tc, k.braam, 0.3); A(tc - 0.04, F.whooshC[0], 0.3);
    A(tc + 0.9, X.heart, 0.32); A(tc + 0.8, X.bell(N.G2), 0.18);
    airs(mx, p.soundBeats);
    A(0.8, K.pick(F.shutter, 0), 0.55); A(1.84, K.pick(F.slide, 3), 0.6);
    clockTicks().forEach(([t, s], n) => A(t, n % 2 ? k.tock : k.tick, 0.5 + 0.3 * (1 - s / 90)));
    every(0, 1.84, 0.5).forEach((t, i) => A(t, i % 2 ? k.tock : k.tick, 0.3));
    A(tc, K.pick(F.pen, 0), 0.8);
    return breath(mx.out, p.tc);
  },
  // A ballot: names called on wood and drums, the knocked-out ones on a deep drum, a drum roll into the survivors.
  vote: (p) => {
    const { X, K: k, CH, F, FIT } = kit();
    const mx = mixer(p, FIT);
    const { A } = mx;
    const tc = VOTE.tc;
    const gap = tc - 0.15;
    A(0, X.tom(N.C2), 0.8); A(0, X.tom(N.G2), 0.55); A(0, k.boom, 0.5); A(0, k.crack, 0.35); A(0, k.sub, 0.4);
    A(0.2, X.trem(N.C2, 4), 0.14, { trim: gap - 0.2 }); A(0, k.drone, 0.15, { trim: gap });
    [0.02, 0.28, 0.54, 0.93].forEach((t, i) => { A(t, X.knock([N.G3, N.Bb3, N.C4, N.Eb4][i]), 0.5); A(t, X.tom([N.C2, N.Eb2, N.G2, N.C3][i]), 0.42); });
    [1.32, 1.56].forEach((t) => A(t, X.knock(N.C4), 0.32));
    [2.36, 2.81].forEach((t) => { A(t, X.tom(N.G1), 0.6); A(t, k.boom, 0.35); A(t, k.pulse(N.C2), 0.4); });
    roll(gap - 1.0, gap - 0.03, 12).forEach((t, i) => A(t, X.tom(i % 2 ? N.G2 : N.C2), 0.22 + 0.35 * (i / 11)));
    A(gap - 1.6, null, 0.4, { fit: 'revcym', len: 1.6 });
    A(tc, X.tom(N.C2), 0.95); A(tc, X.tom(N.G1), 0.8); A(tc, k.boom, 1); A(tc, k.sub, 0.8); A(tc, CH.power, 0.55); A(tc, k.crack, 0.5); A(tc - 0.04, F.whooshC[0], 0.3);
    A(tc + 0.5, X.tom(N.C2), 0.3); A(tc + 1.0, X.tom(N.C2), 0.18); A(tc + 0.1, X.trem(N.C2, 2), 0.15);
    airs(mx, p.soundBeats);
    [0.02, 0.28, 0.54, 0.93].forEach((t, i) => { A(t, K.pick(F.pen, i), 0.6); A(t, k.thud, 0.4); });
    [1.32, 1.4, 1.48].forEach((t, i) => A(t, K.pick(F.slide, i), 0.6));
    [2.36, 2.81].forEach((t, i) => { A(t, K.pick(F.card, i), 0.75); A(t, k.thud, 0.6); A(t, K.pick(F.pen, 3 + i), 0.5); });
    A(tc, K.pick(F.card, 2), 1.0); A(tc + 0.03, K.pick(F.drop, 2), 0.5);
    return breath(mx.out, p.tc);
  },
  // Then: old film (crackle, projector, soft piano); a tape stop; now: a wide, bright major bloom.
  then_now: (p) => {
    const { X, K: k, CH, F, FIT } = kit();
    const mx = mixer(p, FIT);
    const { A, At } = mx;
    const tc = TN.tc;
    const gap = tc - 0.15;
    A(0, X.bell(N.C4), 0.3); A(0, k.boom, 0.5); A(0, k.sub, 0.4); A(0, X.crackle, 0.35, { trim: tc - 0.45 }); A(0, k.whir, 0.22, { trim: tc - 0.45 });
    p.soundBeats.forEach((t, i) => At(t, X.pno(CMAJ[i]), 0.3));
    A(gap - 1.1, null, 0.5, { fit: 'tapestop', len: 1.1 }); A(gap - 1.0, null, 0.5, { fit: 'revcym', len: 1.0 });
    A(tc, k.boom, 1); A(tc, k.sub, 0.85); A(tc, CH.major, 0.6); A(tc, X.shimmer, 0.55); A(tc, k.braam, 0.3); A(tc - 0.05, F.whooshC[0], 0.5); A(tc, k.crack, 0.45); A(tc, X.bell(N.C5), 0.22);
    A(tc + 0.8, X.shimmer, 0.22); A(tc + 0.2, X.trem(N.C3, 2), 0.14);
    airs(mx, p.soundBeats);
    A(0.02, K.pick(F.shutter, 1), 0.6); A(0.67, K.pick(F.shutter, 1), 0.7); A(0.7, K.pick(F.slide, 0), 0.6); A(1.64, K.pick(F.type, 0), 0.6); A(2.29, K.pick(F.type, 2), 0.4);
    [3.46, 3.55, 3.64, 3.73, 3.82, 3.91].forEach((t, i) => { A(t, K.pick(F.pen, i), 0.5 + i * 0.05); A(t, k.tick, 0.3 + i * 0.04); });
    A(tc, k.whoosh, 0.7);
    return breath(mx.out, p.tc);
  },
  // A dinner: glass, a quiet room, piano and strings; the cords snap taut on the hit.
  table: (p) => {
    const { X, K: k, CH, F, FIT } = kit();
    const mx = mixer(p, FIT);
    const { A, At } = mx;
    const tc = TB.tc;
    const gap = tc - 0.15;
    A(0, X.glass(N.G6), 0.5); A(0.03, X.glass(N.C7), 0.35); A(0, X.pno(N.C2), 0.5); A(0, k.sub, 0.4); A(0, k.boom, 0.45);
    A(0.3, X.trem(N.C3, 4), 0.1, { trim: gap - 0.3 });
    p.soundBeats.forEach((t, i) => { At(t, X.glass([N.C6, N.D6, N.E6, N.G6, N.A6, N.C7, N.C7][i]), 0.2); At(t, X.pno(CM[i]), 0.3); });
    A(gap - 2, X.trem(N.C4, 2), 0.22, { trim: 2 }); A(gap - 2, X.trem(N.G3, 2), 0.18, { trim: 2 }); A(gap - 1.6, null, 0.4, { fit: 'revcym', len: 1.6 });
    A(tc, k.boom, 0.95); A(tc, k.sub, 0.8); A(tc, CH.minor, 0.55); A(tc, X.pno(N.C2), 0.6); A(tc, X.pno(N.Eb3), 0.35); A(tc, X.glass(N.C7), 0.3); A(tc, k.thud, 0.5);
    A(tc + 0.1, X.trem(N.C2, 2), 0.16); A(tc + 0.9, X.glass(N.G6), 0.15);
    airs(mx, p.soundBeats);
    A(0, F.room[0], 0.5, { trim: 5 });
    [1.06, 1.71, 2.03, 2.16].forEach((t, i) => { A(t, K.pick(F.slide, i), 0.8); A(t + 0.12, K.pick(F.card, i), 0.45); });
    A(2.75, K.pick(F.pen, 0), 0.5);
    // One cord per seat it pulls to (the lab's three at least).
    const cords = Math.max(3, p.seats.length - 1);
    for (let i = 0; i < cords; i++) A(tc + 0.05 * i, K.pick(F.cord, i), 0.95);
    return breath(mx.out, p.tc);
  },
  // Two roads in stereo: the left one cuts out on the hit, the right one blooms.
  fork: (p) => {
    const { X, K: k, F, FIT } = kit();
    const mx = mixer(p, FIT);
    const { A, At } = mx;
    const tc = FK.tc;
    const gap = tc - 0.15;
    A(0, S(pan('boom', -0.7)), 0.6); A(0.05, S(pan('boom', 0.7)), 0.6); A(0, k.sub, 0.5); A(0, S(pan('crack', -0.5)), 0.3); A(0.05, S(pan('crack', 0.5)), 0.3);
    A(0, S(pan('drone', -0.6)), 0.2, { trim: tc }); A(0.4, S(pan('bowed', 0.6)), 0.16, { trim: tc - 0.4 });
    p.soundBeats.forEach((t, i) => At(t, S(pan(`pulse${hz(LOWS[i + 2])}`, i % 2 ? 0.7 : -0.7)), 0.42 + 0.3 * (i / p.soundBeats.length)));
    A(gap - 3, null, 0.4, { fit: 'riser', len: 3 }); A(gap - 1.6, null, 0.4, { fit: 'revcym', len: 1.6 });
    A(tc, k.boom, 1); A(tc, k.sub, 0.8); A(tc, S(pan('chmajor', 0.35)), 0.55); A(tc, S(pan('shimmer', 0.5)), 0.4); A(tc - 0.05, F.whooshC[0], 0.45); A(tc, S(pan('ring', 0.4)), 0.25); A(tc, k.braam, 0.3);
    A(tc + 0.15, S(pan('trem131-2', 0.5)), 0.14); A(tc + 1, k.boom, 0.2);
    A(gap - 2, S(pan('trem196-2', 0.6)), 0.18, { trim: 2 }); A(gap - 2, S(pan('trem131-2', -0.6)), 0.18, { trim: 2 }); A(tc + 1.0, S(pan('shimmer', 0.5)), 0.15);
    airs(mx, p.soundBeats);
    A(1.12, K.pick(F.shutter, 2), 0.55); A(2.2, F.whooshC[0], 0.7); A(2.29, K.pick(F.slide, 1), 0.6);
    p.swings.forEach((t, i) => At(t, S(pan('air', i % 2 ? 0.8 : -0.8)), 0.55));
    A(tc, K.pick(F.page, 1), 0.9); A(tc, S(pan('whoosh', 0.6)), 0.6);
    return breath(mx.out, p.tc);
  },
};

/** id → score(plan) → file cues, as plan.js SCORES. */
export const SCORES_SIX = SIX_SCORES;

/** Each hook's lab frame length (s): its tail after the hit is squeezed into a shorter frame. */
const LAB_DUR = { redacted: RED.dur, deadline: DL.dur, vote: VOTE.dur, then_now: TN.dur, table: TB.dur, fork: FK.dur };

/** How many sound events each hook's lab mix laid (hk/lab/mix-*.log, round 5): a score never lays fewer. */
export const LAB_SOUNDS = { redacted: 63, deadline: 85, vote: 72, then_now: 59, table: 52, fork: 51 };
