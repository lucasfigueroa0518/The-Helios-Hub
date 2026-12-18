// Lock Screen (scene hook, 2026-12-18): what was written: messages, emails, a leak. A real phone lies face up on a dark
// nightstand at night (plates/lock_screen-key, generated for Helios; the phone is lifted off as plates/lock_screen-phone so
// it can move). On the first word the screen wakes and lights the wood; each notification buzzes in on its word and every
// buzz walks the phone across the wood, the camera pushing in as the stack grows and a heartbeat climbs. On the charged
// words the phone gives one long buzz, turns on the wood, and its notification opens into a big card on the screen (the
// stack dimmed behind it, the room's lamp caught in the glass) with those words: light on a real phone, never a mock-up.
// Its sound: the bedroom's recorded night air under everything and the phone's real vibration against the wood on every
// buzz, over the synthesized instruments. Avatars and attached photos fill their boxes by the shared fit (scenes/fit.js).
//
// Words: every notification is a label (`text`, quoted from the script; `on` its word; `for` its sender: a logo is a
// company, a known person is a person; any other picture rides on the notification as its attached photo). A label with no
// `for` comes from a hidden sender (grey silhouette, no name). A beat no label covers attaches to the notification nearest
// its word, or arrives as its own notification with the words spoken from its word on. Nothing else is printed: no clock,
// no app names, no "now". Contract: scenes/README.md.

import { CINE, FOLEY, H, W, at, beatTimes, chargedAt, clamp, isLogoMedia, nameOf, round, tcWithin } from '../plan.js';
import { drawFit, fitRecipe } from './fit.js';
import { rotor } from './foley.js';

export const plates = ['lock_screen-key', 'lock_screen-phone'];
export const textures = ['grain'];
/** The synthesized instruments (lib/reel-ai-drama/hooks/scenes/lock_screen.sounds.mjs writes them to sfx/cine/). */
export const sfx = ['sc-lock_screen-buzz', 'sc-lock_screen-buzzlong', 'sc-lock_screen-rattle', 'sc-lock_screen-ping1', 'sc-lock_screen-ping2', 'sc-lock_screen-ping3', 'sc-lock_screen-heart', 'sc-lock_screen-room', 'sc-lock_screen-wake', 'sc-lock_screen-open', 'sc-lock_screen-glass',
  // recorded for the room (lib/reel-ai-drama/hooks/scenes/recorded.mjs): a bedroom at night, the phone on the nightstand's wood
  'sc-lock_screen-rec-room', 'sc-lock_screen-rec-vibrate',
  // round 3, a sound for every visual change (scenes/foley.js): three vibrations on the wood, the screen's glass waking, three
  // card swishes, the phone's corner ticking and scraping on the wood, the card opening, the camera's rush, sheets, a far car
  'sc-lock_screen-rec-vib-short', 'sc-lock_screen-rec-vib-double', 'sc-lock_screen-rec-vib-rattle', 'sc-lock_screen-rec-wake',
  'sc-lock_screen-rec-notif-a', 'sc-lock_screen-rec-notif-b', 'sc-lock_screen-rec-notif-c',
  'sc-lock_screen-rec-swish-a', 'sc-lock_screen-rec-swish-b', 'sc-lock_screen-rec-swish-c', 'sc-lock_screen-rec-tap-a', 'sc-lock_screen-rec-tap-b',
  'sc-lock_screen-rec-open', 'sc-lock_screen-rec-rush', 'sc-lock_screen-rec-sheets', 'sc-lock_screen-rec-car'];
export const opening = { name: 'cine/boom', level_db: -1.4 };

// ── Plan ────────────────────────────────────────────────────────────────────────────────────────

/** At least this many buzzes before the hit (re-buzzes fill long gaps). */
export const MIN_BUZZ = 5;
const GAP = 0.2;
/** Each buzz is two pulses: the second starts this long after the first (draw's `buzzing`). */
export const PULSE2 = 0.24;
/** The opened card's words come up this long after the hit (draw's `drawOpen`). */
export const WORDS_AT = 0.04;
const HEDGED = /\b(?:captioned as|not confirmed|unconfirmed|not verified|unverified|a different person)\b/i;
const tidy = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');

/** A company's name from its logo picture ("The OpenAI logo …" → "OpenAI"), else from its want flag; '' when unsure. */
export function companyOf(m) {
  const s = /^the\s+(.{1,24}?)\s+logo\b/i.exec(tidy(m?.shows));
  if (s) return s[1];
  const f = (m?.flags ?? []).find((x) => String(x).startsWith('want:company:'));
  return f ? f.slice(13).split('-').map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ') : '';
}

/** Who a picture can be as a sender: a company (logo) or one known person; null for anything else. */
export function senderOf(m) {
  if (!m) return null;
  if (isLogoMedia(m)) return { kind: 'logo', name: companyOf(m) };
  if ((m.people ?? []).length === 1 && ((m.flags ?? []).includes('identity:verified') || !HEDGED.test(String(m.shows ?? '')))) return { kind: 'person', name: nameOf(m) };
  return null;
}

/** The words spoken in [from, to), as said (at most 7). */
function spoken(words, from, to) {
  return tidy((words ?? []).filter((w) => (w.start ?? 0) >= from - 0.03 && (w.start ?? 0) < to - 0.03).slice(0, 7).map((w) => w.text).join(' '));
}

/** The charged words split out of a text (case kept as the text has it), or null when the text doesn't say them. */
function splitHot(text, charged) {
  const k = text.toLowerCase().indexOf(charged.toLowerCase());
  if (!charged || k < 0) return null;
  return [{ s: text.slice(0, k), hot: false }, { s: text.slice(k, k + charged.length), hot: true }, { s: text.slice(k + charged.length), hot: false }].filter((x) => x.s.trim());
}

export function plan(choice, env) {
  const { duration, media = {}, words = [], report = () => {} } = env;
  const bt = beatTimes(choice.beats, { ...env, minGap: GAP });
  const beats = choice.beats.map((b, i) => ({ asset: b.asset, t: bt[i], m: media[b.asset] }));
  const chargedWords = tidy(choice.charged).replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, '');
  const tc = tcWithin(chargedAt(choice, env, beats[beats.length - 1].t), 1.2, duration, 0.9);
  // Notifications from the labels, each on its word.
  const list = (choice.labels ?? []).filter((l) => tidy(l?.text));
  const lt = list.length ? beatTimes(list.map((l) => ({ asset: `the label "${l.text}"`, on: l.on })), { ...env, minGap: GAP }) : [];
  const notes = list.map((l, i) => {
    const m = l.for ? media[l.for] : null;
    const s = senderOf(m);
    return { t: lt[i], text: tidy(l.text), from: s ? l.for : null, pic: !s && m?.file ? l.for : null };
  });
  // Beats: a sender already, else the picture attached to the notification on its word, else a notification of its own.
  for (const b of beats) {
    if (notes.some((n) => n.from === b.asset || n.pic === b.asset)) continue;
    const byNear = (x, y) => Math.abs(x.t - b.t) - Math.abs(y.t - b.t);
    // on a notification's word: its attached picture (or already shown there)
    const near = notes.filter((n) => Math.abs(n.t - b.t) < 0.35).sort(byNear)[0];
    if (near) { if (!near.pic) near.pic = b.asset; continue; }
    // a plain photo rides on the nearest notification that has none
    const s0 = senderOf(b.m);
    const free = s0 ? null : notes.filter((n) => !n.pic).sort(byNear)[0];
    if (free) { free.pic = b.asset; continue; }
    const next = Math.min(tc, ...notes.map((n) => n.t).filter((t) => t > b.t + 0.05), ...beats.map((x) => x.t).filter((t) => t > b.t + 0.05));
    const text = spoken(words, b.t, next);
    if (!text) { report(`hook_note_empty: ${b.asset} has no words on its moment; it shows nowhere`); continue; }
    const s = senderOf(b.m);
    const prev = [...notes].filter((n) => n.t <= b.t && n.from).pop();
    notes.push({ t: b.t, text, from: s ? b.asset : prev?.from ?? null, pic: s ? null : b.asset });
  }
  notes.sort((a, b) => a.t - b.t);
  // The notification that opens: the one that says the charged words, else one on them, else the last.
  let hitN = (chargedWords && notes.find((n) => n.text.toLowerCase().includes(chargedWords.toLowerCase()))) || [...notes].reverse().find((n) => n.t >= tc - 0.12) || null;
  const kept = [];
  for (const n of notes) {
    if (n !== hitN && n.t >= tc - 0.15) { report(`hook_note_late: "${n.text}" lands on the hit; it does not show`); continue; }
    const prev = kept[kept.length - 1];
    if (prev && n.t < prev.t + GAP) n.t = round(prev.t + GAP);
    if (n !== hitN && n.t >= tc - 0.15) { report(`hook_crowded: "${n.text}" has no room before the hit`); continue; }
    kept.push(n);
  }
  if (!hitN) hitN = kept[kept.length - 1] ?? null;
  // The opening notification lands with the hit when it arrives too late to be read first as a card.
  const card = hitN && hitN.t < tc - 0.25 ? hitN : null;
  const cards = kept.filter((n) => n !== hitN || card);
  // Frame 1 is alive: the first notification buzzes in by 0.17 s.
  if (cards.length) cards[0].t = round(clamp(Math.min(cards[0].t, 0.17), 0.02, tc - 0.3));
  cards.forEach((n, i) => { n.k = i; n.t = round(n.t); });
  const hitText = hitN?.text ?? chargedWords;
  const words2 = hitText.split(' ').length;
  const segs = (words2 <= 8 && splitHot(hitText, chargedWords)) || (chargedWords ? [{ s: chargedWords, hot: true }] : [{ s: hitText, hot: true }]);
  // Buzzes: one per notification, and a re-buzz in every long gap until there are enough.
  const buzzes = cards.map((n) => ({ t: n.t, k: n.k, again: false }));
  if (!buzzes.length) buzzes.push({ t: 0.05, k: -1, again: true });
  for (let guard = 0; buzzes.length < MIN_BUZZ && guard < 8; guard++) {
    const marks = [...buzzes.map((b) => b.t), tc - 0.3];
    let best = null;
    for (let i = 0; i < marks.length - 1; i++) { const g = marks[i + 1] - marks[i]; if (g >= 0.5 && (!best || g > best.g)) best = { i, g }; }
    if (!best) break;
    buzzes.splice(best.i + 1, 0, { t: round(marks[best.i] + best.g / 2), k: buzzes[best.i].k, again: true });
  }
  const extra = [...new Set([...notes.flatMap((n) => [n.from, n.pic])].filter((id) => id && !choice.beats.some((b) => b.asset === id)))];
  const soundBeats = buzzes.map((b) => b.t);
  const out = {
    id: 'lock_screen', duration, tc, extra,
    notes: cards.map((n) => ({ t: n.t, k: n.k, text: n.text, from: n.from, pic: n.pic, name: n.from ? senderOf(media[n.from])?.name ?? '' : '' })),
    buzzes,
    open: { card: card ? card.k : null, from: hitN?.from ?? null, pic: hitN?.pic ?? null, name: hitN?.from ? senderOf(media[hitN.from])?.name ?? '' : '', segs: segs.map((x) => ({ s: tidy(x.s).toUpperCase(), hot: x.hot })) },
    soundBeats, pulse: { beats: soundBeats.filter((t) => t > 0.12), charged: tc },
  };
  out.visual = visualOf(out);
  return out;
}

/** Changes closer than this are one change (they share their sound). */
const SAME = 0.02;
function merged(list) {
  const v = [...list].sort((a, b) => a.t - b.t);
  const out = [];
  for (const x of v) { const prev = out[out.length - 1]; if (prev && x.t - prev.t < SAME) prev.what += `; ${x.what}`; else out.push({ ...x }); }
  return out;
}

/** Every visual change `draw` shows, in time order (scenes/foley.js): the first frame, the screen waking, each notification
 *  sliding in on its buzz, each buzz's second pulse, each re-buzz, the hit and the opened card's words. */
export function visualOf(P) {
  const v = [{ t: 0, what: 'the first frame: a flare off the glass, the camera starting its slow push in' }];
  const wakeAt = P.notes[0]?.t ?? P.buzzes[0]?.t ?? 0;
  if (!P.buzzes.some((b) => Math.abs(b.t - wakeAt) < SAME)) v.push({ t: wakeAt, what: 'the screen wakes' });
  for (const b of P.buzzes) {
    v.push({ t: b.t, what: b.again ? `the phone buzzes again: it steps across the wood, notification ${b.k + 1} glows` : `${b.t === wakeAt ? 'the screen wakes; ' : ''}notification ${b.k + 1} slides in on top, the phone steps across the wood` });
    const t2 = round(b.t + PULSE2);
    if (t2 < P.tc - 0.06 && !P.buzzes.some((o) => o !== b && Math.abs(o.t - t2) < 0.1)) v.push({ t: t2, what: 'the second pulse: the phone jolts on the wood' });
  }
  v.push({ t: P.tc, what: 'the hit: one long buzz, the notification bursts open over the dimmed stack, the camera punches in' });
  v.push({ t: round(P.tc + WORDS_AT), what: 'the charged words light up in the opened card' });
  return merged(v);
}

// ── Score ───────────────────────────────────────────────────────────────────────────────────────

const SC = (n) => CINE(`sc-lock_screen-${n}`);
const PULSES = ['pulse65', 'pulse82', 'pulse98', 'pulse110', 'pulse131', 'pulse147', 'pulse165', 'pulse196'];
const RISERS = [3, 2.5, 2, 1.5, 1];
const REVCYMS = [1.6, 1, 0.5];
const BED_LEN = 4;
/** The recorded room bed's length (recorded.mjs BED_LEN). */
const REC_LEN = 10;
const rollT = (a, b, n) => Array.from({ length: n }, (_, i) => round(a + (b - a) * Math.pow(i / Math.max(1, n - 1), 0.6)));

/** The plates' mixer: gains are linear, a breath of near-silence 0.15 s before the hit, beds stop at its edge. */
function mixer(p) {
  const { duration, tc } = p;
  const gap = round(tc - 0.15);
  const out = [];
  const A = (src, t, gain, o = {}) => { if (t + 0.01 < 0 || t > duration) return; out.push({ src, t: Math.max(0, t), gain, dur: o.trim ?? null, lead: !!o.lead }); };
  const bedA = (src, t, gain, len, bed = BED_LEN) => { for (let s = t; s < t + len - 0.05; s += bed - 0.15) A(src, s, gain, { trim: Math.min(bed, t + len - s) }); };
  const riser = () => { const d = RISERS.find((x) => x <= gap - 0.05); if (d) A(CINE(`riser${Math.round(d * 10)}`), gap - d, 0.36); };
  const revcym = () => { const d = REVCYMS.find((x) => x <= gap - 0.05); if (d) A(CINE(`revcym${Math.round(d * 10)}`), gap - d, 0.4); };
  const done = () => out.map((c) => {
    const breath = !c.lead && c.t >= gap && c.t < tc - 0.005;
    const dur = c.dur != null && c.t < gap && c.t + c.dur > gap ? Math.max(0.05, gap - c.t) : c.dur;
    return at(c.t, c.src, c.gain * (breath ? 0.06 : 1), dur);
  });
  return { A, bedA, riser, revcym, gap, done };
}

/** The heartbeat under the build: slow at first, quickening into the hit. */
export function heartTimes(p) {
  const gap = p.tc - 0.15;
  const out = [];
  let t = 0.35;
  while (t < gap - 0.1) { out.push(round(t)); t += Math.max(0.36, 0.78 - 0.42 * (t / Math.max(0.5, gap))); }
  return out;
}

export function score(p) {
  const { duration, tc } = p;
  const { A, bedA, riser, revcym, gap, done } = mixer(p);
  const buzz = p.soundBeats;
  A(CINE('boom'), 0, 0.5); A(CINE('sub'), 0, 0.42); A(SC('wake'), 0, 0.5);
  bedA(SC('room'), 0, 0.5, gap); A(CINE('drone'), 0.2, 0.13, { trim: gap - 0.2 });
  buzz.forEach((t, i) => {
    const b = p.buzzes[i];
    A(SC('buzz'), t, 0.5); A(SC('rattle'), t + 0.04, 0.5); A(SC('rattle'), t + 0.27, 0.42); A(SC('glass'), t + 0.06, 0.22 + 0.03 * Math.min(i, 5));
    A(CINE('thud'), t + 0.02, 0.22 + 0.02 * Math.min(i, 6));
    if (!b.again) { A(SC(`ping${(i % 3) + 1}`), t + 0.01, 0.5); A(SC(`ping${(i % 3) + 1}`), t + 0.2, 0.12); }
    A(CINE(PULSES[Math.min(i, PULSES.length - 1)]), t, 0.3 + 0.04 * Math.min(i, 6));
    if (i > 0) A(CINE('air'), t - 0.12, 0.12 + 0.02 * i);
  });
  heartTimes(p).forEach((t, i) => { A(SC('heart'), t, 0.38 + 0.03 * Math.min(i, 8)); A(CINE('air'), t - 0.1, 0.06 + 0.01 * Math.min(i, 6)); });
  riser(); revcym();
  // the phone trembling into the hit: short rattles closer and closer
  rollT(gap - 0.55, gap - 0.04, 7).forEach((t, i) => A(SC('rattle'), t, 0.18 + 0.04 * i));
  // the hit: one long buzz, the notification bursting open, the heart slamming
  A(CINE('boom'), tc, 1); A(CINE('sub'), tc, 0.85); A(CINE('braam'), tc, 0.38); A(CINE('ring'), tc, 0.26); A(CINE('crack'), tc, 0.3);
  A(SC('buzzlong'), tc, 0.95); A(SC('open'), tc, 0.6); A(SC('heart'), tc, 0.9); A(SC('heart'), tc + 0.5, 0.55);
  A(SC('glass'), tc + 0.05, 0.4); A(FOLEY.whooshC[0], tc - 0.06, 0.38, { lead: true }); A(CINE('whoosh'), tc, 0.5);
  [0.1, 0.24, 0.4, 0.58].forEach((d, i) => A(SC('rattle'), tc + d, 0.55 - 0.1 * i));
  A(CINE('pulse65'), tc + 0.45, 0.3); A(CINE('boom'), tc + 1, 0.2);
  bedA(SC('room'), tc + 0.3, 0.3, duration - tc - 0.3);
  // The bedroom, recorded: its night air (far traffic, a clock) from the first frame, gone in the breath, back after the hit;
  // the phone's real vibration against the wood on each of the two pulses `buzzing` draws per notification (0 and 0.24 s,
  // 0.15 s each), a little softer on a re-buzz; on the hit the whole long buzz as the phone walks across the nightstand.
  bedA(SC('rec-room'), 0, 0.6, gap, REC_LEN);
  p.buzzes.forEach((b) => { const g = b.again ? 0.5 : 0.62; A(SC('rec-vibrate'), b.t, g, { trim: 0.17 }); A(SC('rec-vibrate'), b.t + 0.24, g * 0.85, { trim: 0.17 }); });
  A(SC('rec-vibrate'), tc, 0.72, { trim: 0.8 });
  bedA(SC('rec-room'), tc + 0.1, 0.48, duration - tc - 0.1, REC_LEN);
  // Round 3: a small, different sound on every visual change (P.visual). The screen's glass waking; each notification its own
  // vibration on the wood (short, double, a long rattle, in turn) and its own airy swish as the card slides in; each second
  // pulse the phone's corner ticking or scraping on the wood; on the hit the camera's rush in, the rattle walking the phone,
  // the card opening with a soft rising whoosh, then the opened words with the glass's shimmer. Around it the room lives: a
  // far car passes during the build, and someone stirs in the sheets after the hit.
  const vib = rotor(['vib-short', 'vib-double', 'vib-rattle']);
  const swish = rotor(['swish-a', 'swish-b', 'swish-c']);
  const tap = rotor(['tap-a', 'tap-b']);
  A(SC('rec-wake'), p.notes[0]?.t ?? p.buzzes[0]?.t ?? 0, 0.34);
  // each new card arrives with a phone notification sound (Lucas, 2026-12-18: "should be mobile notification noises"), three in turn
  const notif = rotor(['notif-a', 'notif-b', 'notif-c']);
  p.buzzes.forEach((b) => {
    if (!b.again) A(SC(`rec-${notif()}`), b.t, 0.5);
    A(SC(`rec-${vib()}`), b.t, b.again ? 0.22 : 0.26);
    if (!b.again) A(SC(`rec-${swish()}`), b.t, 0.22);
    A(SC(`rec-${tap()}`), b.t + PULSE2, 0.2);
  });
  if (gap > 1.4) A(SC('rec-car'), round(gap * 0.42), 0.2);
  A(SC('rec-rush'), tc, 0.42); A(SC('rec-vib-rattle'), tc, 0.4); A(SC('rec-open'), tc, 0.45);
  // the words' shimmer as their pop settles, just after they appear (its own moment, apart from the hit's)
  A(SC('rec-wake'), tc + WORDS_AT + 0.02, 0.3); A(SC('rec-sheets'), tc + 0.38, 0.3);
  return done();
}

// ── Draw ────────────────────────────────────────────────────────────────────────────────────────

const PAPER = '#FEF9F3';
const ORANGE = '#FF5E1A';
const PRAG = '"Pragmatica Extended", sans-serif';
const ROB = 'Roboto, sans-serif';
const K = 1080 / 1530; // frame width over the plate's (plan.js W is read only inside functions: import cycle)
/** The phone in the plate (1080 space): the sprite's box, the body, and the display. */
const SPR = [541 * K, 904 * K, 452 * K, 933 * K];
const BODY = { x: 547 * K, y: 910 * K, w: 440 * K, h: 921 * K, r: 48 * K };
export const DISP = { x: 393, y: 652, w: 297, h: 632, r: 30 };
const PC = [DISP.x + DISP.w / 2, DISP.y + DISP.h / 2];
const STACK_TOP = 132;
const CARD = { x: 8, w: DISP.w - 16, pad: 12, av: 38, gap: 7 };
const STEPS = [[-4, 6, -0.5], [5, 4, 0.45], [-3, 7, -0.4], [4, 5, 0.5], [-5, 4, -0.35], [3, 6, 0.4], [-4, 5, -0.45]];
const lerp = (a, b, x) => a + (b - a) * x;
const E = {
  out: (x) => 1 - Math.pow(1 - clamp(x), 3),
  out5: (x) => 1 - Math.pow(1 - clamp(x), 5),
  inout: (x) => { const y = clamp(x); return y < 0.5 ? 4 * y * y * y : 1 - Math.pow(-2 * y + 2, 3) / 2; },
  back: (x) => { const y = clamp(x); const s = 1.9; return 1 + (s + 1) * Math.pow(y - 1, 3) + s * Math.pow(y - 1, 2); },
};
function rng(seed) { let s = Math.floor(Math.abs(seed)) % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const isLogo = (m) => m?.kind === 'logo' || m?.kind === 'headline' || (m?.flags ?? []).includes('logo');

function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); }

/** How hard the phone is buzzing at t (0–1): two pulses per buzz, one long one on the hit. */
function buzzing(P, t) {
  let v = 0;
  for (const b of P.buzzes) { const a = t - b.t; if (a >= 0 && a < 0.4) v = Math.max(v, (a < 0.15 || (a > PULSE2 && a < PULSE2 + 0.15)) ? 1 : 0.15); }
  const d = t - P.tc;
  if (d >= 0 && d < 0.75) v = Math.max(v, 1.4 * (1 - d / 0.9));
  return v;
}

/** Where the phone has walked to by t (pixels, degrees), with the buzz's tremble. */
function pose(P, t) {
  let x = 0; let y = 0; let r = 0;
  P.buzzes.forEach((b, i) => {
    const a = t - b.t;
    if (a < 0) return;
    const st = STEPS[i % STEPS.length];
    const e = E.out(a / 0.4);
    x += st[0] * e; y += st[1] * e; r += st[2] * e;
  });
  const d = t - P.tc;
  if (d >= 0) { const e = E.out(d / 0.7); x += 9 * e; y += 12 * e; r += 2.6 * e; }
  const v = buzzing(P, t);
  if (v > 0) { const q = rng(Math.floor(t * 120) + 3); x += (q() - 0.5) * 5 * v; y += (q() - 0.5) * 5 * v; r += (q() - 0.5) * 0.5 * v; }
  return { x, y, r };
}

/** The camera at zoom Z on (cx, cy): a punch and shake on the hit, `kick` pixels of jolt. */
function cam(c, t, tc, Z, cx, cy, kick = 0) {
  const d = t - tc;
  let z = Z; let sx = 0; let sy = kick;
  if (d >= 0) z *= 1 + 0.08 * Math.exp(-d * 6);
  else if (d > -0.15) z *= 1 - 0.02 * ((d + 0.15) / 0.15);
  if (d >= 0 && d < 0.45) { const a = 20 * Math.exp(-d * 9); const q = rng(Math.floor(t * 60) + 11); sx = (q() - 0.5) * 2 * a; sy += (q() - 0.5) * 2 * a; }
  c.setTransform(z, 0, 0, z, W / 2 - cx * z + sx, H / 2 - cy * z + sy);
  return z;
}

/** The plate with a shallow depth of field: sharp around the phone, soft toward the glass, the lamp and the floor. */
function dofPlate(R) {
  return R.cached('lock_screen:dof', 1530, 2720, (g) => {
    const im = R.plate('lock_screen-key');
    g.drawImage(im, 0, 0, 1530, 2720);
    const b = R.canvas('lock_screen:blur', 1530, 2720).getContext('2d');
    b.clearRect(0, 0, 1530, 2720);
    b.filter = 'blur(10px)';
    b.drawImage(im, 0, 0, 1530, 2720);
    b.filter = 'none';
    b.globalCompositeOperation = 'destination-out';
    const cx = 767; const cy = 1370;
    const rg = b.createRadialGradient(cx, cy, 520, cx, cy, 1150);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = rg;
    b.fillRect(0, 0, 1530, 2720);
    b.globalCompositeOperation = 'source-over';
    g.drawImage(b.canvas, 0, 0);
  });
}

/** How a picture fills a box on the screen (scenes/fit.js): sized as the viewer sees it with the camera down on the phone
 *  (about 2.4 px a display px), lit by the screen itself (bright); a face on its eyes, a logo whole on its ground. */
const recipes = new Map();
function picIn(c, R, id, x, y, w, h, role = 'card') {
  const m = R.media[id] ?? {};
  const im = R.soft(id) ?? (() => { try { return R.img(id); } catch { return null; } })();
  c.fillStyle = '#2b2e36';
  c.fillRect(x, y, w, h);
  if (!im) return;
  const key = `${id}:${Math.round(w)}x${Math.round(h)}:${im.naturalWidth || im.width}`;
  if (!recipes.has(key)) {
    const mm = m.width ? m : { ...m, width: im.naturalWidth || im.width, height: im.naturalHeight || im.height };
    recipes.set(key, fitRecipe(mm, { w: w * 2.4, h: h * 2.4, role, light: 0.8, person: (m.people ?? [])[0] ?? null }));
  }
  drawFit(c, im, recipes.get(key), x, y, w, h);
}

/** A sender's picture: a face in a circle, a logo as an app icon, or the grey silhouette of a hidden sender. */
function avatar(c, R, id, cx, cy, d) {
  c.save();
  const m = id ? R.media[id] : null;
  if (m && isLogo(m)) {
    rr(c, cx - d / 2, cy - d / 2, d, d, d * 0.24);
    c.clip();
    picIn(c, R, id, cx - d / 2, cy - d / 2, d, d);
  } else {
    c.beginPath();
    c.arc(cx, cy, d / 2, 0, 7);
    c.clip();
    if (m) picIn(c, R, id, cx - d / 2, cy - d / 2, d, d);
    else {
      const g = c.createLinearGradient(0, cy - d / 2, 0, cy + d / 2);
      g.addColorStop(0, '#9a9ca6'); g.addColorStop(1, '#6c6e78');
      c.fillStyle = g; c.fillRect(cx - d / 2, cy - d / 2, d, d);
      c.fillStyle = '#e9e9ee';
      c.beginPath(); c.arc(cx, cy - d * 0.1, d * 0.19, 0, 7); c.fill();
      c.beginPath(); c.ellipse(cx, cy + d * 0.42, d * 0.34, d * 0.26, 0, 0, 7); c.fill();
    }
  }
  c.restore();
}

/** Greedy wrap into lines no wider than maxW (never cut). */
function wrap(c, text, maxW) {
  const out = [];
  let line = '';
  for (const w of text.split(' ')) {
    const tryL = line ? `${line} ${w}` : w;
    if (line && c.measureText(tryL).width > maxW) { out.push(line); line = w; } else line = tryL;
  }
  if (line) out.push(line);
  return out;
}

const FONT_NAME = `600 16.5px ${ROB}`;
const FONT_MSG = `400 17.5px ${ROB}`;
const LINE = 21;
const layouts = new WeakMap();
function cardLayout(c, n) {
  if (layouts.has(n)) return layouts.get(n);
  c.save();
  c.font = FONT_MSG;
  const textW = CARD.w - CARD.pad * 2 - CARD.av - 10 - (n.pic ? 52 : 0);
  const lines = wrap(c, n.text, textW);
  c.restore();
  const head = n.name ? 21 : 0;
  const h = Math.max(CARD.av + CARD.pad * 2, CARD.pad * 2 + head + lines.length * LINE + 2, n.pic ? 44 + CARD.pad * 2 : 0);
  const l = { lines, h, head };
  layouts.set(n, l);
  return l;
}

/** One notification card at (0, y) in display space. */
function drawCard(c, R, n, y, o) {
  const L = cardLayout(c, n);
  const x = CARD.x;
  c.save();
  c.globalAlpha = o.alpha;
  c.translate(x + CARD.w / 2, y + L.h / 2);
  c.scale(o.scale, o.scale);
  c.translate(-(x + CARD.w / 2), -(y + L.h / 2));
  c.shadowColor = 'rgba(0,0,0,0.35)'; c.shadowBlur = 10; c.shadowOffsetY = 2;
  rr(c, x, y, CARD.w, L.h, 19);
  c.fillStyle = `rgba(${Math.round(52 + 30 * o.glow)},${Math.round(54 + 30 * o.glow)},${Math.round(62 + 30 * o.glow)},0.78)`;
  c.fill();
  c.shadowColor = 'transparent';
  const hl = c.createLinearGradient(0, y, 0, y + L.h);
  hl.addColorStop(0, 'rgba(255,255,255,0.10)'); hl.addColorStop(0.5, 'rgba(255,255,255,0.02)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = hl; c.fill();
  avatar(c, R, n.from, x + CARD.pad + CARD.av / 2, y + CARD.pad + CARD.av / 2, CARD.av);
  const tx = x + CARD.pad + CARD.av + 10;
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  let ty = y + CARD.pad + 15;
  if (n.name) { c.font = FONT_NAME; c.fillStyle = PAPER; c.fillText(n.name, tx, ty); ty += 21; }
  c.font = FONT_MSG; c.fillStyle = 'rgba(254,249,243,0.92)';
  L.lines.forEach((l, i) => c.fillText(l, tx, ty + i * LINE));
  if (n.pic) { c.save(); rr(c, x + CARD.w - CARD.pad - 44, y + (L.h - 44) / 2, 44, 44, 8); c.clip(); picIn(c, R, n.pic, x + CARD.w - CARD.pad - 44, y + (L.h - 44) / 2, 44, 44, 'print'); c.restore(); }
  c.restore();
}

/** The lock screen's furniture: the island, a padlock, the torch and camera buttons, the home bar. Shapes only, no words. */
function furniture(c, lit) {
  const { w, h } = DISP;
  c.fillStyle = '#000';
  rr(c, w / 2 - 38, 10, 76, 22, 11); c.fill();
  c.globalAlpha = 0.85 * lit;
  c.strokeStyle = PAPER; c.fillStyle = PAPER; c.lineWidth = 2;
  c.beginPath(); c.arc(w / 2, 56, 5, Math.PI, 0); c.stroke();
  rr(c, w / 2 - 7.5, 56, 15, 11, 2.5); c.fill();
  // status: signal bars, wifi arcs, battery
  for (let i = 0; i < 4; i++) { rr(c, w - 74 + i * 4.5, 26 - 3 - i * 2, 3, 3 + i * 2, 1); c.fill(); }
  c.beginPath(); c.arc(w - 50, 27, 6.5, -2.4, -0.74); c.stroke();
  c.beginPath(); c.arc(w - 50, 27, 2.8, -2.4, -0.74); c.stroke();
  rr(c, w - 40, 19, 21, 10, 3); c.lineWidth = 1.2; c.stroke();
  rr(c, w - 38.5, 20.5, 15, 7, 1.5); c.fill();
  c.globalAlpha = lit;
  for (const bx of [44, w - 44]) {
    c.fillStyle = 'rgba(70,72,80,0.55)';
    c.beginPath(); c.arc(bx, h - 58, 22, 0, 7); c.fill();
  }
  c.fillStyle = PAPER;
  rr(c, 44 - 4, h - 70, 8, 17, 2.5); c.fill();
  rr(c, w - 44 - 9, h - 64, 18, 12, 3); c.fill();
  c.fillStyle = 'rgba(70,72,80,1)'; c.beginPath(); c.arc(w - 44, h - 58, 3.2, 0, 7); c.fill();
  c.fillStyle = PAPER; rr(c, w / 2 - 52, h - 12, 104, 4.5, 2.2); c.fill();
  c.globalAlpha = 1;
}

/** Words laid out in lines at one size, hot words in orange: greedy, or with the hot words starting their own line when
 *  that costs little size (so the charged words read as one block). */
function hotLines(c, segs, maxW, maxSize, minSize, maxLines) {
  const greedy = layLines(c, [segs.flatMap((s) => s.s.split(' ').filter(Boolean).map((w) => ({ w, hot: s.hot })))], maxW, maxSize, minSize, maxLines);
  const k = segs.findIndex((s) => s.hot);
  if (k <= 0) return greedy;
  const groups = [segs.slice(0, k), segs.slice(k)].map((g) => g.flatMap((s) => s.s.split(' ').filter(Boolean).map((w) => ({ w, hot: s.hot }))));
  // best: each block on one line; else each block wrapped
  const tight = layLines(c, groups, maxW, maxSize, minSize, groups.length);
  if (tight && (!greedy || tight.size >= 0.7 * greedy.size)) return tight;
  const split = layLines(c, groups, maxW, maxSize, minSize, maxLines);
  return split && (!greedy || split.size >= 0.82 * greedy.size) ? split : greedy ?? split;
}

function layLines(c, groups, maxW, maxSize, minSize, maxLines) {
  for (let size = maxSize; size >= minSize; size -= 1) {
    c.font = `700 ${size}px ${PRAG}`;
    const sp = c.measureText(' ').width;
    const lines = [];
    let ok = true;
    for (const toks of groups) {
      let cur = [];
      let cw = 0;
      for (const t of toks) {
        const tw = c.measureText(t.w).width;
        if (tw > maxW) { ok = false; break; }
        if (cur.length && cw + sp + tw > maxW) { lines.push({ toks: cur, w: cw }); cur = []; cw = 0; }
        cw += (cur.length ? sp : 0) + tw;
        cur.push({ ...t, tw });
      }
      if (cur.length) lines.push({ toks: cur, w: cw });
    }
    if (ok && lines.length <= maxLines) return { size, lines, sp };
  }
  return null;
}

/** The fallback when nothing fits: one line at the smallest size. */
function oneLine(c, segs, minSize) {
  c.font = `700 ${minSize}px ${PRAG}`;
  const toks = segs.flatMap((s) => s.s.split(' ').filter(Boolean).map((w) => ({ w, hot: s.hot, tw: c.measureText(w).width })));
  return { size: minSize, lines: [{ toks, w: toks.reduce((m, t) => m + t.tw, 0) }], sp: c.measureText(' ').width };
}

/** The opened notification: the card grows where it lay into a big frosted card over the dimmed stack (as a real phone
 *  expands a notification, not a full-screen app page), the sender small in its corner, the charged words big inside it.
 *  Everything here is the screen's own light: the words bloom a little into the glass, the card's frost lifts the wallpaper. */
const OPEN = { x: 8, y: 0.3, h: 0.44 };
function drawOpen(c, R, P, d, from) {
  const { w, h } = DISP;
  const e = E.out5(d / 0.12);
  const to = [OPEN.x, h * OPEN.y, w - 2 * OPEN.x, h * OPEN.h];
  const rect = [lerp(from[0], to[0], e), lerp(from[1], to[1], e), lerp(from[2], to[2], e), lerp(from[3], to[3], e)];
  c.save();
  // the stack and the wallpaper sink back behind it
  c.fillStyle = `rgba(6,7,10,${0.5 * e})`;
  c.fillRect(0, 0, w, h);
  c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 16; c.shadowOffsetY = 3;
  rr(c, ...rect, 22);
  c.fillStyle = 'rgba(40,42,50,0.95)';
  c.fill();
  c.shadowColor = 'transparent';
  const hl = c.createLinearGradient(0, rect[1], 0, rect[1] + rect[3]);
  hl.addColorStop(0, 'rgba(255,255,255,0.12)'); hl.addColorStop(0.4, 'rgba(255,255,255,0.03)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = hl; c.fill();
  c.clip();
  // the sender, small, top-left, as on any notification
  const ax = rect[0] + 14 + 15; const ay = rect[1] + 14 + 15;
  avatar(c, R, P.open.from, ax, ay, 30);
  if (P.open.name) { c.font = `600 15px ${ROB}`; c.fillStyle = PAPER; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(P.open.name, ax + 24, ay); }
  // the words come up once the card has opened and the camera has landed
  if (d < WORDS_AT) { c.restore(); return; }
  const lay = hotLines(c, P.open.segs, to[2] - 32, 46, 20, 4) ?? oneLine(c, P.open.segs, 20);
  const lh = lay.size * 1.08;
  const cy = to[1] + 30 + (to[3] - 30) / 2;
  const pop = 1 + 0.1 * (1 - E.out(d / 0.25));
  const y0 = cy - ((lay.lines.length - 1) * lh) / 2;
  c.translate(w / 2, cy); c.scale(pop, pop); c.translate(-w / 2, -cy);
  c.font = `700 ${lay.size}px ${PRAG}`; c.textAlign = 'left'; c.textBaseline = 'middle';
  lay.lines.forEach((l, i) => {
    let x = w / 2 - l.w / 2;
    for (const t of l.toks) {
      // lit pixels: a soft bloom in the word's own colour under the sharp letters
      c.shadowColor = t.hot ? 'rgba(255,120,60,0.55)' : 'rgba(230,236,255,0.35)'; c.shadowBlur = 9;
      c.fillStyle = t.hot ? ORANGE : PAPER; c.fillText(t.w, x, y0 + i * lh);
      x += t.tw + lay.sp;
    }
  });
  c.restore();
}

/** The cards' y in display space at t: newest on top, the rest pushed down as each one arrives. */
function stackAt(c, P, t) {
  const shown = P.notes.filter((n) => t >= n.t).sort((a, b) => b.t - a.t);
  const out = [];
  let y = STACK_TOP;
  shown.forEach((n, i) => {
    const L = cardLayout(c, n);
    const age = t - n.t;
    const newer = shown.slice(0, i);
    const push = newer.reduce((m, q) => m + (cardLayout(c, q).h + CARD.gap) * E.out((t - q.t) / 0.24), 0);
    const yy = STACK_TOP + push - (i === 0 ? 18 * (1 - E.out(age / 0.22)) : 0);
    const depth = Math.max(0, i - 2);
    out.push({ n, y: yy, scale: (i === 0 ? 0.9 + 0.1 * E.back(age / 0.3) : 1) * (1 - 0.04 * depth), alpha: (i === 0 ? clamp(age / 0.08) : 1) * (i > 3 ? 0 : 1 - 0.25 * depth), h: L.h });
    y += L.h + CARD.gap;
  });
  return out;
}

export function draw(c, t, P, R) {
  const tc = P.tc;
  const d = t - tc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, W, H);
  const wakeAt = P.notes[0]?.t ?? P.buzzes[0]?.t ?? 0;
  const lit = clamp((t - wakeAt + 0.02) / 0.07) * (t < wakeAt - 0.02 ? 0 : 1);
  const ps = pose(P, t);
  // The stack's middle, for the camera to settle on as it grows.
  const stack = stackAt(c, P, Math.min(t, tc));
  const bottom = stack.length ? Math.max(...stack.map((s) => s.y + s.h)) : STACK_TOP + 70;
  const aimY = DISP.y + (STACK_TOP + bottom) / 2;
  const u = clamp(t / Math.max(0.1, tc));
  const v = buzzing(P, t);
  let Z = lerp(2.0, 2.4, E.inout(u));
  let ax = PC[0] + ps.x;
  let ay = lerp(PC[1] - 20, aimY, E.inout(Math.min(1, u * 1.4))) + ps.y;
  if (d >= 0) { const e = E.out5(d / 0.12); Z = lerp(Z, 2.25, e) * (1 + 0.03 * Math.min(1, d)); ay = lerp(ay, DISP.y + DISP.h * (OPEN.y + OPEN.h / 2) + ps.y, e); }
  // A slow handheld drift.
  ax += 6 * Math.sin(t * 1.3); ay += 5 * Math.sin(t * 0.9 + 1);
  // The heartbeat in the camera: a faint push on each beat.
  const hb = heartTimes(P).reduce((m, h) => (t >= h ? Math.max(m, Math.exp(-(t - h) / 0.09)) : m), 0);
  const z = cam(c, t, tc, Z * (1 + 0.007 * hb), ax, ay, 3 * v);
  // The nightstand: dark, soft away from the phone.
  c.drawImage(dofPlate(R), 0, 0, W, H);
  c.fillStyle = `rgba(0,0,0,${lerp(0.72, 0.42, lit)})`;
  c.fillRect(-W, -H, 3 * W, 3 * H);
  // The phone's pose: about its centre.
  const toPhone = () => { c.translate(PC[0] + ps.x, PC[1] + ps.y); c.rotate((ps.r * Math.PI) / 180); c.translate(-PC[0], -PC[1]); };
  const flash = d >= 0 ? Math.exp(-d / 0.35) : 0;
  // The screen flares a little as each notification lands.
  const bump = P.buzzes.reduce((m, b) => (t >= b.t ? Math.max(m, Math.exp(-(t - b.t) / 0.25)) : m), 0);
  // ...and stays brighter once the message is open: the opened card throws more light on the wood
  const bright = lit * (0.8 + 0.1 * Math.sin(t * 2.1) + 0.35 * bump + (d >= 0 ? 0.3 * E.out(d / 0.2) : 0)) + 0.6 * flash;
  // The screen's light on the wood: a wide cool pool, and a halo hugging the phone.
  c.save();
  c.globalCompositeOperation = 'screen';
  const gx = PC[0] + ps.x; const gy = PC[1] + ps.y;
  const pool = c.createRadialGradient(gx, gy, 120, gx, gy, 620);
  pool.addColorStop(0, `rgba(120,150,215,${0.34 * bright})`);
  pool.addColorStop(0.45, `rgba(90,115,180,${0.13 * bright})`);
  pool.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = pool;
  c.fillRect(gx - 700, gy - 700, 1400, 1400);
  c.restore();
  c.save();
  toPhone();
  // contact shadow, then the glow spilling past the body's edge
  c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 26 * z; c.shadowOffsetX = 5 * z; c.shadowOffsetY = 9 * z;
  rr(c, BODY.x, BODY.y, BODY.w, BODY.h, BODY.r); c.fillStyle = '#000'; c.fill();
  c.restore();
  if (bright > 0.01) {
    c.save();
    toPhone();
    c.globalCompositeOperation = 'screen';
    c.shadowColor = `rgba(150,180,240,${Math.min(1, 0.55 * bright)})`; c.shadowBlur = 70 * z;
    rr(c, BODY.x + 10, BODY.y + 10, BODY.w - 20, BODY.h - 20, BODY.r); c.fillStyle = 'rgba(0,0,0,1)'; c.fill();
    c.restore();
  }
  c.save();
  toPhone();
  c.drawImage(R.plate('lock_screen-phone'), SPR[0], SPR[1], SPR[2], SPR[3]);
  // The display.
  c.translate(DISP.x, DISP.y);
  rr(c, 0, 0, DISP.w, DISP.h, DISP.r);
  c.clip();
  if (lit > 0) {
    c.globalAlpha = lit;
    const wp = c.createLinearGradient(0, 0, DISP.w * 0.4, DISP.h);
    wp.addColorStop(0, '#141a2b'); wp.addColorStop(0.55, '#0d0f18'); wp.addColorStop(1, '#1c1316');
    c.fillStyle = wp; c.fillRect(0, 0, DISP.w, DISP.h);
    const bloom = c.createRadialGradient(DISP.w * 0.3, DISP.h * 0.2, 10, DISP.w * 0.3, DISP.h * 0.2, DISP.h * 0.6);
    bloom.addColorStop(0, 'rgba(60,80,140,0.35)'); bloom.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = bloom; c.fillRect(0, 0, DISP.w, DISP.h);
    c.globalAlpha = 1;
    furniture(c, lit);
    const st = stackAt(c, P, t);
    let openFrom = [CARD.x, STACK_TOP, CARD.w, 70];
    for (const s of [...st].reverse()) {
      const isOpen = d >= 0 && P.open.card === s.n.k;
      if (isOpen) { openFrom = [CARD.x, s.y, CARD.w, s.h]; continue; }
      const again = P.buzzes.find((b) => b.again && b.k === s.n.k && t >= b.t && t - b.t < 0.3);
      drawCard(c, R, s.n, s.y, { alpha: s.alpha * (d >= 0 ? 1 - 0.7 * clamp(d / 0.15) : 1), scale: s.scale * (again ? 1 + 0.03 * Math.sin(Math.PI * (t - again.t) / 0.3) : 1), glow: again ? 1 - (t - again.t) / 0.3 : 0 });
    }
    if (d >= 0) drawOpen(c, R, P, d, openFrom);
  }
  c.restore();
  // The glass: a soft diagonal sheen and the room's faint reflection, over everything on the display.
  c.save();
  toPhone();
  rr(c, DISP.x, DISP.y, DISP.w, DISP.h, DISP.r); c.clip();
  c.globalCompositeOperation = 'screen';
  const sh = c.createLinearGradient(DISP.x, DISP.y, DISP.x + DISP.w, DISP.y + DISP.h * 0.7);
  sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.42, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(210,225,255,0.07)'); sh.addColorStop(0.6, 'rgba(255,255,255,0)');
  c.fillStyle = sh; c.fillRect(DISP.x, DISP.y, DISP.w, DISP.h);
  // the room in the glass: the bedside lamp's warm smear near the top corner and a wide soft band that slides as the phone
  // walks, so the screen reads as glass on a real phone, never a flat picture of one
  const rx = DISP.x + DISP.w * (0.78 - 0.02 * ps.r); const ry = DISP.y + DISP.h * 0.12;
  const lampG = c.createRadialGradient(rx, ry, 4, rx, ry, DISP.w * 0.55);
  lampG.addColorStop(0, 'rgba(255,214,170,0.09)'); lampG.addColorStop(1, 'rgba(255,214,170,0)');
  c.fillStyle = lampG; c.fillRect(DISP.x, DISP.y, DISP.w, DISP.h);
  const off = 0.08 * ps.r + 0.02 * ps.x;
  const band = c.createLinearGradient(DISP.x, DISP.y + DISP.h, DISP.x + DISP.w, DISP.y);
  band.addColorStop(clamp(0.18 + off), 'rgba(255,255,255,0)'); band.addColorStop(clamp(0.3 + off), 'rgba(225,232,255,0.06)'); band.addColorStop(clamp(0.46 + off), 'rgba(255,255,255,0)');
  c.fillStyle = band; c.fillRect(DISP.x, DISP.y, DISP.w, DISP.h);
  c.restore();
  finish(c, R, t, tc);
}

/** Vignette, a documentary grade, the flare on the hit, moving grain. */
function finish(c, R, t, tc) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  const lg = c.createLinearGradient(0, 0, W * 0.5, H);
  lg.addColorStop(0, '#24303a'); lg.addColorStop(1, '#7a4a26');
  c.globalCompositeOperation = 'soft-light'; c.globalAlpha = 0.35; c.fillStyle = lg; c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  const v = c.createRadialGradient(W / 2, H * 0.52, H * 0.22, W / 2, H * 0.52, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.7)');
  c.fillStyle = v; c.fillRect(0, 0, W, H);
  const d = t - tc;
  let fl = d >= 0 ? 0.1 * Math.exp(-d * 14) : 0;
  if (t < 0.15) fl = Math.max(fl, 0.12 * Math.exp(-t * 16));
  if (fl > 0.01) { c.globalCompositeOperation = 'screen'; c.fillStyle = `rgba(200,215,255,${fl})`; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; }
  const grain = R.soft('tex:grain');
  if (grain) {
    const q = rng(Math.floor(t * 24) + 1);
    c.save(); c.globalCompositeOperation = 'overlay'; c.globalAlpha = 0.36; c.translate(-q() * 400, -q() * 400);
    c.fillStyle = c.createPattern(grain, 'repeat'); c.fillRect(0, 0, W + 400, H + 400); c.restore();
  }
}
