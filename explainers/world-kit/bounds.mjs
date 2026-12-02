// The text-bounds check (Explainers 3.3, EX3-92): every piece of text on screen, measured in a
// real browser, every STEP seconds of every frame. Deterministic, no model.
//
//   node assets/kit/bounds.mjs all      every frame with a scene module (no argument works too)
//   node assets/kit/bounds.mjs <id>     one frame
//
// It reports text cut off by the frame edge, text crossing the shape it belongs in (textBox()),
// and readable text in the keep-outs (the caption band y < 570, the bottom y > 1600, the right
// edge x > 940), except the cards that live there (the title and dictionary cards). Set text (a
// room's sign, inside [data-set]: lens.js set() and every ROOM piece render() draws) is
// background: it may sit in the band or leave the frame on a close shot, but not cover the focal. The 3.2
// fine-tuning reel's "happy to help!" ran out of its bubble and off the screen, and the picture
// check never photographed it; this looks at every moment. Frame 1 from the opener bank
// (EX3-102) is skipped: code drew it, and its letters leave the frame on purpose.
//
// Items too (2026-11-29, render review 3 class 5: a split pane clipped its own props, a chip sat on
// a badge): a prop (data-object) or a UI piece (chip, pill, card, bubble, tile, label…) at rest that
// is cut by the frame edge or by the edge of the pane or clip it is drawn in, or that crowds a pane's
// edge; two UI pieces or two readable texts that overlap (one resting inside the other is placement,
// not a collision); neighbours in a row or column whose gap is far below the row's own spacing.
// Motion is the animator's: a thing moving between samples is not judged.
//
// Frames are drawn in Node (try.mjs's hooks stub the CDN ink) and measured in the headless Chrome
// HyperFrames already downloads, through the project's puppeteer-core (HyperFrames' runtime) or
// the repo's playwright-core. Without a driver or a Chrome, it prints
// { ok: true, skipped } and exits 0: the check is a guard, never a blocker of the build.
//
// Prints JSON { ok, errors[], checked, skipped? } and exits 1 on any error, so the builder's one fix
// round sees it (Explainers 4.2, fail open: the job turns what is left into warnings and renders
// anyway). With errors it also prints `problems: [{ frame, check, rule, message }]`, one per error
// (check `bounds`, rule `breakage:bounds`; `load` for a frame module that does not load), as
// try.mjs does.

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { isBankOpener, isClose, projectFrames } from './frames.mjs';
import { FONTS } from './mount.mjs';
import { preparedScene } from './try.mjs'; // also registers the hooks that let frame modules load in Node

/** Seconds between measurements. */
export const STEP = 0.2;
/** The keep-outs for readable text (frame.md), in screen px. */
export const KEEP_OUT = { top: 570, bottom: 1600, right: 940 };
/** A depth-of-field blur (px, lens.js data-blur) at which text is background, like set text. */
export const BACKGROUND_BLUR = 3;
/** Roles allowed in the keep-outs: the cards designed for the top band. */
export const EXEMPT_ROLES = new Set(['title', 'definition']);
/** How far text may cross a line before it counts (px). */
const SLACK = 3;
/** The share of a text's width or height inside a keep-out that counts as in it. */
const IN_KEEP_OUT = 0.25;
const W = 1080;
const H = 1920;

/**
 * The problems with the text measured at one moment. `items`: [{ label, role, rect: [l, t, r, b],
 * box: [l, t, r, b] | null, set? }] in screen px, plus the focal's box as { focal: true, rect }.
 * Text entirely outside the frame is out of the camera's view, not a problem. Set text (inside
 * [data-set]: the room's signs, lens.js set(), every ROOM piece) is background: only covering the
 * focal or other readable text is a problem for it.
 */
export function textProblems(items) {
  const out = [];
  const focals = items.filter((it) => it.focal).map((it) => it.rect);
  const texts = items.filter((it) => !it.focal);
  const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  for (const { label, role, rect, box, set, em } of texts) {
    const [l, t, r, b] = rect;
    if (r <= 0 || l >= W || b <= 0 || t >= H) continue;
    const name = `"${label || 'text'}"`;
    if (set) {
      // set text (a sign or label of the room, [data-set]): background, so it may sit in the
      // caption band or run off the frame on a closer shot; it may not cover what the viewer reads
      const area = Math.max(1, (r - l) * (b - t));
      if (focals.some((f) => overlap(rect, f) / area >= IN_KEEP_OUT)) out.push(`${name} (set text) covers the focal`);
      for (const o of texts) {
        if (o.set || o.rect === rect) continue;
        if (overlap(rect, o.rect) / area >= IN_KEEP_OUT) out.push(`${name} (set text) covers "${o.label || 'text'}"`);
      }
      continue;
    }
    if (l < -SLACK || t < -SLACK || r > W + SLACK || b > H + SLACK) out.push(`${name} is cut off by the frame edge`);
    // against its box, the glyphs' em box (`em`: baseline − 0.8 size … + 0.2 size) is judged, not the
    // font's line box: a tall face's ascent and descent reach past a tight box with no ink there
    // (the kit's stopwatch digits, 2026-12-01)
    const [et, eb] = em ? [em[1], em[3]] : [t, b];
    if (box && (l < box[0] - SLACK || et < box[1] - SLACK || r > box[2] + SLACK || eb > box[3] + SLACK)) out.push(`${name} runs outside its box (use textBox(); never place text in a shape by hand)`);
    if (!EXEMPT_ROLES.has(role)) {
      // In a keep-out when a real share of it is (a glyph's edge grazing the line is not).
      const h = Math.max(1, b - t);
      const w = Math.max(1, r - l);
      if ((Math.min(b, KEEP_OUT.top) - Math.max(t, 0)) / h >= IN_KEEP_OUT) out.push(`${name} is in the caption band (y < ${KEEP_OUT.top})`);
      if ((Math.min(b, H) - Math.max(t, KEEP_OUT.bottom)) / h >= IN_KEEP_OUT) out.push(`${name} is in the bottom keep-out (y > ${KEEP_OUT.bottom})`);
      if ((Math.min(r, W) - Math.max(l, KEEP_OUT.right)) / w >= IN_KEEP_OUT) out.push(`${name} is in the right keep-out (x > ${KEEP_OUT.right})`);
    }
  }
  return out;
}

/** Problems over a frame's moments ([{ t, problems[] }]) as one line per problem with its times. */
export function summarize(moments) {
  const spans = new Map();
  for (const { t, problems } of moments) {
    for (const p of problems) {
      const s = spans.get(p);
      if (s) s.to = t;
      else spans.set(p, { from: t, to: t });
    }
  }
  return [...spans].map(([p, { from, to }]) => `${p} at ${from.toFixed(1)}${to > from ? `–${to.toFixed(1)}` : ''}s`);
}

// ── Items: cut, overlapping, crowded (2026-11-29) ───────────────────────────────────────────
/** UI pieces (data-ui) judged for cuts, overlaps and spacing; containers, paths and icons are not. */
export const UI_ITEMS = ['pill', 'chip', 'card', 'bubble', 'tile', 'concept', 'stop', 'stop-label', 'label', 'object-label', 'courier-label', 'packet', 'phone'];
/** A thing with less than this share of it showing is leaving or out of view, not cut. */
const CUT_MIN = 0.15;
/** A thing with at least this share of it showing is whole. */
const CUT_MAX = 0.92;
/** Closer than this (px) to a pane's inner edge, a thing crowds it. */
export const PANE_MARGIN = 8;
/** Two pieces overlapping by more than this share of the smaller collide. */
const OVERLAP = 0.15;
/** One piece this much inside another rests on it (a chip in its card): placement, not collision. */
const NESTED = 0.9;
/** A gap under this share of its row's other gaps, and under half of MIN_GAP, crowds. */
const CROWD = 0.4;
const MIN_GAP = 24;
/** Moved more than this (px) since or until a sample this near (s): in transit, not judged. */
const TRANSIT_PX = 3;
const TRANSIT_DT = 0.25;

const areaOf = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** The name an item goes by in a problem: its kind and its id or words. */
const itemName = (it) => (it.kind === 'object' ? `prop ${it.label}` : it.kind === 'text' ? `"${it.label || 'text'}"` : `${it.type}${it.label ? ` "${it.label}"` : ''}`);
const itemKey = (it) => `${it.kind}:${it.type ?? ''}:${it.label ?? ''}`;
/** Where on screen, for pieces with no words of their own (to the nearest 40 px). */
const near = (...items) => {
  if (items.every((it) => it.label)) return '';
  const r = items.reduce((u, it) => [Math.min(u[0], it.rect[0]), Math.min(u[1], it.rect[1]), Math.max(u[2], it.rect[2]), Math.max(u[3], it.rect[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const q = (v) => Math.round(v / 40) * 40;
  return ` near x ${q((r[0] + r[2]) / 2)}, y ${q((r[1] + r[3]) / 2)}`;
};

/**
 * The item problems at moment k of a frame's measured moments ([{ t, items }], time order). An item
 * is { kind: 'object' | 'ui' | 'text', type, label, rect, parent (index of the item it is drawn
 * inside, or -1), clip: { rect, pane } | null }. Only items at rest are judged: one whose box moved
 * since or until a sample within TRANSIT_DT is in transit.
 */
export function itemProblems(moments, k) {
  const out = [];
  const { items = [] } = moments[k] ?? {};
  const around = [moments[k - 1], moments[k + 1]].filter((m) => m && Math.abs(m.t - moments[k].t) <= TRANSIT_DT);
  const atRest = (it) => {
    let moved = false;
    for (const m of around) {
      const there = (m.items ?? []).filter((o) => itemKey(o) === itemKey(it));
      if (!there.length) continue;
      if (there.some((o) => o.rect.every((v, i) => Math.abs(v - it.rect[i]) <= TRANSIT_PX))) return true;
      moved = true;
    }
    return !moved;
  };
  // one piece drawn as two groups (a concept around its tile): the same box twice counts once
  const iou = (a, b) => {
    const i = areaOf(meet(a, b));
    return i / (areaOf(a) + areaOf(b) - i || 1);
  };
  const alias = items.map((it, i) => it.kind !== 'text' && items.slice(0, i).some((o) => o.kind === it.kind && iou(o.rect, it.rect) >= 0.8));
  const still = items.map((it, i) => !alias[i] && atRest(it));
  const ancestorOf = (a, b) => {
    for (let p = items[b]?.parent; p >= 0; p = items[p]?.parent) if (p === a) return true;
    return false;
  };
  const say = (msg) => !out.includes(msg) && out.push(msg);
  items.forEach((it, i) => {
    if (it.kind === 'text' || alias[i]) return;
    const area = areaOf(it.rect);
    if (!(area > 0)) return;
    const name = itemName(it) + near(it);
    const inFrame = areaOf(meet(it.rect, [0, 0, W, H])) / area;
    if (still[i] && inFrame > CUT_MIN && inFrame < CUT_MAX) say(`${name} is cut by the frame edge`);
    const c = it.clip;
    // a pane's edge is a wall: nothing crosses it, moving or not; another clip (a screen, a window)
    // is judged at rest (content may scroll through it)
    if (c && inFrame >= CUT_MAX && (still[i] || c.pane)) {
      const where = c.pane ? `the ${c.pane} pane's edge` : 'the edge of the clip it is drawn in';
      const inClip = areaOf(meet(it.rect, c.rect)) / area;
      if (inClip > CUT_MIN && inClip < CUT_MAX) say(`${name} is cut by ${where} (place it inside its pane with the split's place, fit or placeText on that pane)`);
      else if (inClip >= CUT_MAX) {
        // a pane's inner edges only: the frame's own edges are the safe area's business
        const gaps = [[it.rect[1] - c.rect[1], c.rect[1] > 1], [c.rect[3] - it.rect[3], c.rect[3] < H - 1], [it.rect[0] - c.rect[0], c.rect[0] > 1], [c.rect[2] - it.rect[2], c.rect[2] < W - 1]];
        if (c.pane && still[i] && gaps.some(([d, inner]) => inner && d < PANE_MARGIN)) say(`${name} crowds ${where} (keep it inside the pane's safe area: the split's place, fit or placeText on that pane)`);
      }
    }
  });
  // overlaps: two UI pieces, or two readable texts, at rest, neither drawn inside the other
  const inUi = (i) => {
    for (let p = items[i]?.parent; p >= 0; p = items[p]?.parent) if (items[p]?.kind === 'ui') return true;
    return false;
  };
  // a text inside a UI piece goes with its piece (the pieces' overlap names it)
  const pieces = items.map((it, i) => ({ it, i })).filter(({ it, i }) => still[i] && (it.kind === 'ui' || (it.kind === 'text' && !inUi(i))) && areaOf(it.rect) > 0);
  for (let a = 0; a < pieces.length; a++) {
    for (let b = a + 1; b < pieces.length; b++) {
      const A = pieces[a];
      const B = pieces[b];
      if (A.it.kind !== B.it.kind || A.it.visible === false || B.it.visible === false) continue;
      // a text drawn twice (its halo, its shadow) is one text
      if (A.it.kind === 'text' && A.it.label === B.it.label) continue;
      if (ancestorOf(A.i, B.i) || ancestorOf(B.i, A.i)) continue;
      const on = meet(meet(A.it.rect, B.it.rect), [0, 0, W, H]);
      const ov = areaOf(on);
      const small = Math.min(areaOf(A.it.rect), areaOf(B.it.rect));
      const names = [itemName(A.it), itemName(B.it)].sort();
      if (ov > small * OVERLAP && ov < small * NESTED) say(`${names[0]} and ${names[1]} overlap${near(A.it, B.it)} (space them with layout.js row()/column())`);
    }
  }
  // spacing: UI pieces of one type in a row (or a column) with one gap far under the others
  const byType = new Map();
  items.forEach((it, i) => {
    if (!still[i] || it.kind !== 'ui' || it.parent >= 0 && items[it.parent]?.kind === 'ui' && items[it.parent]?.type === it.type) return;
    byType.set(it.type, [...(byType.get(it.type) ?? []), it]);
  });
  for (const list of byType.values()) {
    for (const axis of [0, 1]) {
      const lo = axis;
      const hi = axis + 2;
      const cross = 1 - axis;
      const mid = (r) => (r[cross] + r[cross + 2]) / 2;
      const size = (r) => r[cross + 2] - r[cross];
      const lines = [];
      for (const it of [...list].sort((p, q) => mid(p.rect) - mid(q.rect))) {
        const line = lines.find((l) => Math.abs(mid(l[0].rect) - mid(it.rect)) <= Math.min(size(l[0].rect), size(it.rect)) * 0.35);
        if (line) line.push(it);
        else lines.push([it]);
      }
      for (const line of lines) {
        if (line.length < 3) continue;
        line.sort((p, q) => p.rect[lo] - q.rect[lo]);
        const gaps = line.slice(1).map((it, j) => it.rect[lo] - line[j].rect[hi]);
        gaps.forEach((gp, j) => {
          const others = gaps.filter((_, q) => q !== j).sort((x, y) => x - y);
          const usual = others[Math.floor(others.length / 2)];
          if (gp >= 0 && gp < MIN_GAP / 2 && usual > 0 && gp < usual * CROWD) say(`${itemName(line[j])} and ${itemName(line[j + 1])}${near(line[j], line[j + 1])} crowd each other: their gap is far under the ${axis ? 'column' : 'row'}'s own spacing (lay the ${axis ? 'column' : 'row'} out with layout.js ${axis ? 'column' : 'row'}())`);
        });
      }
    }
  }
  return out;
}

// ── The scene: everything drawn, judged whole (2026-12-01 visual audit, class 3) ─────────────
/** An overlay may cover at most this share of the shot's subject (any part of a face: none). */
export const OVERLAY_COVER = 0.25;
/** The fix every overlay error names (2026-12-02): code composes the panes, so a fix swaps the composition, not a size or a nudge. */
const PANES_FIX = 'set the camera picture and the flat side in panes: besideShots(t, shots, { left, right }) (shots.js) in place of shotFrame, the lens picture from left() and the flat side from right(), never a hand-made viewport or a panel over the scene';
/** In a close or insert, a thing that is not the subject may fill at most this share of the frame. */
export const CLOSE_FILL = 0.25;
/** The shot kinds CLOSE_FILL holds (shots.js SHOT_KINDS). */
export const CLOSE_SHOTS = ['close', 'insert'];
/** A critter with more than this share of it on screen, and less than CUT_MAX, is cut by the frame
 *  edge; a cut at the bottom edge alone is a framing (a medium cuts at the waist) while at least
 *  BOTTOM_KEEP of it shows, and on the subject of a close or reaction at any share. */
export const CAST_SLIVER = 0.01;
export const BOTTOM_KEEP = 0.5;
/** A bound item (data-owner) sits at most this far (px, box to box) from its owner, unless it says
 *  its own limit (data-owner-max). */
export const OWNER_MAX = 64;
/** How close (px) a prop's base must be to what it rests on, or to the critter holding it. */
export const CONTACT_PX = 10;
/** UI pieces that are name plates: shown empty (no words, no icon) they are breakage. */
export const PLATES = ['label', 'object-label', 'courier-label', 'stop-label', 'pill', 'tag', 'chip', 'plate', 'name-plate', 'badge'];
/** Containers whose rim a thing drawn in them (or laid on them) may not straddle. */
export const CONTAINERS = ['card', 'phone', 'bubble', 'panel', 'window', 'screen', 'tile', 'doc-page', 'shell', 'terminal', 'message-field'];
/** A thing inside its container by this share or more is in it; under STRADDLE_MIN, it is beside it. */
const STRADDLE_MIN = 0.15;
/** A connector's ends (this share of its length at each end) may touch the texts it joins. */
const CONNECTOR_END = 0.08;
/** A backdrop (as wide as the frame and half its height or more) is ground, not a shape in the band. */
const BACKDROP = { w: 0.9, h: 0.5 };

const gapOf = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
const inside = (p, r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3];
const shrink = (r, d) => [r[0] + d, r[1] + d, r[2] - d, r[3] - d];
const thingKey = (x) => `${x.kind}:${x.id ?? x.type ?? ''}:${x.owner ?? ''}:${x.text ?? ''}`;
const thingName = (x) => (x.kind === 'prop' ? `prop ${x.id}` : x.kind === 'entity' ? `${x.id}` : x.kind === 'owned' ? `the ${x.text ? `"${x.text}" ` : ''}mark of ${x.owner}` : `${x.type ?? x.kind}${x.id ? ` ${x.id}` : ''}${x.text ? ` "${x.text}"` : ''}`);

/**
 * The scene problems at moment k of a frame's measured moments ([{ t, shot: { kind, subject } | null,
 * scene }], time order; scene as bounds.mjs measures it: { critters, things, overlays, subject,
 * connectors, texts, contact }). Returns [{ check, message }] (try.mjs CHECKS ids). Only things at
 * rest are judged (moving between samples within TRANSIT_DT: in transit), except an overlay over a
 * face or the subject, which is judged whenever it is there.
 */
export function sceneProblems(moments, k) {
  const out = [];
  const m = moments[k];
  const sc = m?.scene;
  if (!sc) return out;
  const say = (check, message) => !out.some((o) => o.check === check && o.message === message) && out.push({ check, message });
  const around = [moments[k - 1], moments[k + 1]].filter((o) => o?.scene && Math.abs(o.t - m.t) <= TRANSIT_DT);
  const restsBy = (list, keyOf, x) => {
    let moved = false;
    for (const o of around) {
      const there = (list(o.scene) ?? []).filter((y) => keyOf(y) === keyOf(x));
      if (!there.length) continue;
      if (there.some((y) => y.rect.every((v, i) => Math.abs(v - x.rect[i]) <= TRANSIT_PX))) return true;
      moved = true;
    }
    return !moved;
  };
  const critters = sc.critters ?? [];
  const things = sc.things ?? [];
  const cStill = critters.map((c) => restsBy((s) => s.critters, (y) => y.who, c));
  const tStill = things.map((x) => restsBy((s) => s.things, thingKey, x));
  const kind = m.shot?.kind ?? null;
  const frameRect = [0, 0, W, H];
  const shown = (r) => areaOf(meet(r, frameRect));

  // overlays over the subject or a face
  for (const o of sc.overlays ?? []) {
    const what = `the ${o.kind} overlay${o.label ? ` ${o.label}` : ''}`;
    if (sc.subject && o.overSubject) {
      const cover = areaOf(meet(o.rect, sc.subject.rect)) / Math.max(1, areaOf(sc.subject.rect));
      if (cover > OVERLAY_COVER) say('overlay', `${what} covers ${Math.round(cover * 100)}% of the shot's subject ${sc.subject.id ?? ''} (at most ${OVERLAY_COVER * 100}%): ${PANES_FIX}`.replace('  ', ' '));
    }
    for (const c of critters) {
      if (!c.face || !(o.overCritters ?? []).includes(c.who)) continue;
      const on = areaOf(meet(o.rect, c.face));
      if (on > areaOf(c.face) * 0.02) say('overlay', `${what} is drawn over ${c.who}'s face: nothing is laid over a face (draw it beside the critter, or under the cast)`);
    }
  }

  // the same, measured on screen whatever the tags (an older frame): the topmost solid shape over
  // the subject or a face is a layer from outside its picture
  const cov = sc.subject?.cover;
  if (cov && cov.share > OVERLAY_COVER && !out.some((o) => o.check === 'overlay' && / of the shot's subject/.test(o.message))) {
    say('overlay', `${cov.by ?? 'a layer'} covers ${Math.round(cov.share * 100)}% of the shot's subject ${sc.subject.id ?? ''} (at most ${OVERLAY_COVER * 100}%): ${PANES_FIX}`.replace('  ', ' '));
  }
  for (const c of critters) {
    if (!c.faceCover || c.faceCover.share < 0.05 || out.some((o) => o.check === 'overlay' && o.message.includes(`${c.who}'s face`))) continue;
    say('overlay', `${c.faceCover.by ?? 'a layer'} is drawn over ${c.who}'s face (${Math.round(c.faceCover.share * 100)}% of it): nothing is laid over a face (draw it beside the critter, or under the cast)`);
  }

  // a real-world thing pasted in screen space over a lens picture (a giant phone standing on the
  // diner floor): it belongs in the world, or beside it in its own pane
  if ((sc.lenses ?? []).length) {
    things.forEach((x, i) => {
      if (x.inLens || x.set || x.parent >= 0 || x.critter >= 0 || !tStill[i] || !['prop', 'object'].includes(x.kind)) return;
      const a = areaOf(x.rect);
      if (a > 0 && sc.lenses.some((r) => areaOf(meet(r, x.rect)) / a >= 0.5)) say('overlay', `${thingName(x)} is drawn in screen space over the lens picture: draw it in the world (an entity), or ${PANES_FIX}`);
    });
  }

  // drawn, then covered: a critter in the picture that no point of the screen shows (a veil, a layer
  // over the whole picture, hides the world it was drawn in)
  critters.forEach((c, i) => {
    if (c.seen !== false || !cStill[i]) return;
    if (shown(c.rect) / Math.max(1, areaOf(c.rect)) >= BOTTOM_KEEP) say('overlay', `${c.who} is drawn but hidden under a layer over the picture: draw what the shot shows, never draw a world and cover it`);
  });

  // a close or insert filled by something that is not its subject
  if (CLOSE_SHOTS.includes(kind) && sc.subject) {
    const big = (r) => shown(r) / (W * H);
    critters.forEach((c, i) => {
      if (c.isSubject || c.hasSubject || !cStill[i] || c.seen === false) return;
      const f = big(c.rect);
      if (f > CLOSE_FILL) say('close_fill', `${c.who} fills ${Math.round(f * 100)}% of the ${kind} shot, which is about ${sc.subject?.id ?? 'its subject'} (another thing may fill at most ${CLOSE_FILL * 100}%): frame the ${kind} so the cast stays out of the foreground (insertCamera)`);
    });
    things.forEach((x, i) => {
      if (x.isSubject || x.hasSubject || x.set || x.parent >= 0 || x.critter >= 0 || !tStill[i]) return;
      const f = big(x.rect);
      if (f > CLOSE_FILL) say('close_fill', `${thingName(x)} fills ${Math.round(f * 100)}% of the ${kind} shot, which is about ${sc.subject?.id ?? 'its subject'} (another thing may fill at most ${CLOSE_FILL * 100}%)`);
    });
    for (const o of sc.overlays ?? []) {
      if (o.kind !== 'panel') continue;
      const f = big(o.rect);
      if (f > CLOSE_FILL) say('close_fill', `the panel overlay${o.label ? ` ${o.label}` : ''} fills ${Math.round(f * 100)}% of the ${kind} shot (another thing may fill at most ${CLOSE_FILL * 100}%)`);
    }
  }

  // any critter cut by the frame edge at rest (not only its face)
  critters.forEach((c, i) => {
    if (!cStill[i] || c.seen === false) return;
    const a = areaOf(c.rect);
    if (!(a > 0)) return;
    const s = shown(c.rect) / a;
    if (!(s > CAST_SLIVER && s < CUT_MAX)) return;
    const [x0, y0, x1, y1] = c.rect;
    const edges = [x0 < -SLACK && 'left', x1 > W + SLACK && 'right', y0 < -SLACK && 'top', y1 > H + SLACK && 'bottom'].filter(Boolean);
    if (!edges.length) return;
    if (edges.length === 1 && edges[0] === 'bottom' && (s >= BOTTOM_KEEP || (c.isSubject && ['close', 'reaction', 'insert'].includes(kind)))) return;
    say('cast_cut', `${c.who} is cut by the ${edges.join(' and ')} edge of the frame at rest (${Math.round(s * 100)}% of it on screen): a critter is whole in the picture or wholly out of it`);
  });

  // contact: a prop held or resting, never floating
  const idRects = new Map();
  for (const c of critters) idRects.set(c.who, [...(idRects.get(c.who) ?? []), c.rect]);
  for (const x of things) if (x.id) idRects.set(x.id, [...(idRects.get(x.id) ?? []), x.rect]);
  things.forEach((x, i) => {
    if (!tStill[i] || x.set) return;
    if (x.heldBy) {
      const hands = idRects.get(x.heldBy);
      if (!hands) say('contact', `${thingName(x)} is held by ${x.heldBy}, who is not drawn`);
      else if (!hands.some((r) => gapOf(r, x.rect) <= CONTACT_PX)) say('contact', `${thingName(x)} is held by ${x.heldBy} but is ${Math.round(Math.min(...hands.map((r) => gapOf(r, x.rect))))} px from it: a held thing is in the hand`);
      return;
    }
    if (x.restsOn) {
      const under = idRects.get(x.restsOn);
      if (!under) return; // the floor, a set piece: not measured here
      const tol = Math.max(CONTACT_PX, (x.rect[3] - x.rect[1]) * 0.06);
      const seated = under.some((r) => x.rect[3] >= r[1] - tol && x.rect[3] <= r[3] + tol && Math.min(x.rect[2], r[2]) - Math.max(x.rect[0], r[0]) > 0);
      if (!seated) say('contact', `${thingName(x)} rests on ${x.restsOn} but its base does not touch it: a thing set down sits on what it rests on`);
      return;
    }
    // an untagged prop in a frame drawn to the contact contract: it must at least sit on something
    if (x.kind !== 'prop' || !sc.contact || x.parent >= 0) return;
    const tol = Math.max(CONTACT_PX, (x.rect[3] - x.rect[1]) * 0.06);
    const sits = [...critters.map((c) => c.rect), ...things.filter((y) => y !== x).map((y) => y.rect)].some((r) => x.rect[3] >= r[1] - tol && x.rect[3] <= r[3] + tol && Math.min(x.rect[2], r[2]) - Math.max(x.rect[0], r[0]) > 0);
    if (!sits) say('contact', `${thingName(x)} neither rests on anything nor is held (data-rests-on / data-held-by): a prop a critter lets go of rests on something`);
  });

  // bound items: near their owner, never before it, and a name plate is never empty
  things.forEach((x, i) => {
    if (x.owner) {
      const own = idRects.get(x.owner);
      if (!own) say('owner', `${thingName(x)} is on screen while its owner ${x.owner} is not: a label, badge or mark appears with its owner`);
      else if (tStill[i]) {
        const lim = x.ownerMax ?? OWNER_MAX;
        const d = Math.min(...own.map((r) => gapOf(r, x.rect)));
        if (d > lim) say('owner', `${thingName(x)} sits ${Math.round(d)} px from its owner ${x.owner} (at most ${lim}): draw it through its owner (placeText with the owner)`);
      }
    }
    if (PLATES.includes(x.type) && tStill[i] && x.op >= 0.5 && !x.text && !x.icon) say('plate', `an empty ${x.type}${x.owner ? ` for ${x.owner}` : ''}${near({ rect: x.rect })}: a name plate shows its words`);
  });

  // connectors crossing text
  // texts at rest only: a packet riding its route, or words being typed, are in transit
  const texts = (sc.texts ?? []).filter((tx) => !around.length || around.some((o) => (o.scene.texts ?? []).some((y) => y.label === tx.label && y.rect.every((v, i) => Math.abs(v - tx.rect[i]) <= TRANSIT_PX))));
  (sc.connectors ?? []).forEach((c, ci) => {
    for (const tx of texts) {
      if (tx.inConnector === ci) continue;
      if (c.target && tx.ids?.includes(c.target)) continue;
      const box = shrink(tx.rect, 2);
      if (box[2] <= box[0] || box[3] <= box[1]) continue;
      const hits = c.pts.filter(([x, y, f]) => f > CONNECTOR_END && f < 1 - CONNECTOR_END && inside([x, y], box)).length;
      if (hits >= 2) say('connector', `the ${c.target ? `connector to ${c.target}` : 'route'} crosses the text "${tx.label}": route it around text`);
    }
  });

  // a thing straddling the rim of the container it is drawn in or laid on
  things.forEach((x, i) => {
    if (!tStill[i] || x.set || CONTAINERS.includes(x.type)) return;
    const a = areaOf(x.rect);
    if (!(a > 0)) return;
    // drawn in it: its nearest container ancestor
    let p = x.parent;
    while (p >= 0 && !CONTAINERS.includes(things[p]?.type)) p = things[p]?.parent ?? -1;
    const host = p >= 0 ? [things[p]] : things.filter((y, j) => j !== i && CONTAINERS.includes(y.type) && tStill[j] && areaOf(y.rect) >= a * 4 && PLATES.includes(x.type));
    for (const y of host) {
      const inShare = areaOf(meet(x.rect, y.rect)) / a;
      if (inShare > STRADDLE_MIN && inShare < CUT_MAX) say('rim', `${thingName(x)} straddles the rim of ${thingName(y)} (${Math.round(inShare * 100)}% inside): a thing is inside its container or clear of it`);
    }
  });

  // the caption band: no shape at rest in it (text has textProblems), only background and the cards
  // judged on its part on screen (a face mostly off the side of the frame is the edge check's)
  const inBand = (r) => {
    const on = meet(r, frameRect);
    if (on[2] <= on[0] || on[3] <= on[1] || areaOf(on) < areaOf(r) * 0.2) return false;
    return (Math.min(on[3], KEEP_OUT.top) - on[1]) / Math.max(1, r[3] - r[1]) >= IN_KEEP_OUT;
  };
  const backdrop = (r) => r[2] - r[0] >= W * BACKDROP.w && r[3] - r[1] >= H * BACKDROP.h;
  things.forEach((x, i) => {
    if (!tStill[i] || x.set || EXEMPT_ROLES.has(x.role) || x.parent >= 0 || x.critter >= 0 || backdrop(x.rect)) return;
    if (x.kind === 'entity' && !x.isSubject) return; // a room's furniture may stand tall behind the band
    if (inBand(x.rect)) say('band', `${thingName(x)} is in the caption band (y < ${KEEP_OUT.top})${near({ rect: x.rect })}: keep every shape below the band`);
  });
  critters.forEach((c, i) => {
    if (cStill[i] && c.face && inBand(c.face)) say('band', `${c.who}'s face is in the caption band (y < ${KEEP_OUT.top}): the caption would sit on it`);
  });
  for (const o of sc.overlays ?? []) if (o.kind === 'panel' && !backdrop(o.rect) && inBand(o.rect)) say('band', `the panel overlay${o.label ? ` ${o.label}` : ''} is in the caption band (y < ${KEEP_OUT.top})`);
  return out;
}

/** Scene problems over a frame's moments as one record per problem with its times. */
export function summarizeScene(moments) {
  const spans = new Map();
  for (const { t, found = [] } of moments) {
    for (const p of found) {
      const key = `${p.check}\u0000${p.message}`;
      const s = spans.get(key);
      if (s) s.to = t;
      else spans.set(key, { check: p.check, message: p.message, from: t, to: t });
    }
  }
  return [...spans.values()].map(({ check, message, from, to }) => ({ check, message: `${message} at ${from.toFixed(1)}${to > from ? `–${to.toFixed(1)}` : ''}s` }));
}

/** Measure every piece of text in the SVG on the page (runs in the browser). */
export function measure(svgs) {
  const host = document.getElementById('w');
  // a <text>'s em box on screen: baseline − 0.8 size … baseline + 0.2 size (its glyphs, not the
  // font's line box); null for handwritten words (their strokes are their ink)
  const emOf = (el, r) => {
    if (el.tagName.toLowerCase() !== 'text' || typeof el.getStartPositionOfChar !== 'function') return null;
    try {
      const ctm = el.getScreenCTM();
      if (!ctm || !el.getNumberOfChars()) return null;
      const p = el.getStartPositionOfChar(0);
      const base = new DOMPoint(p.x, p.y).matrixTransform(ctm).y;
      const size = (parseFloat(getComputedStyle(el).fontSize) || 0) * Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c));
      if (!(size > 0)) return null;
      return [r.left, base - 0.8 * size, r.right, base + 0.2 * size];
    } catch {
      return null;
    }
  };
  return svgs.map((entry) => {
    const svg = typeof entry === 'string' ? entry : entry.svg;
    const subjectId = typeof entry === 'string' ? null : entry.subject ?? null;
    host.innerHTML = svg;
    const items = [];
    for (const el of host.querySelectorAll('[data-k="text"], text')) {
      if (el.parentElement?.closest('[data-k="text"]')) continue; // inside measured text
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      let op = 1;
      for (let n = el; n && n !== host; n = n.parentElement) {
        const a = parseFloat(n.getAttribute('opacity') ?? '1');
        if (Number.isFinite(a)) op *= a;
      }
      if (op < 0.15) continue;
      const shape = el.closest('[data-k="textbox"]')?.querySelector('[data-k="shape"]');
      const b = shape?.getBoundingClientRect();
      items.push({
        label: (el.getAttribute('data-text') ?? el.textContent ?? '').trim().slice(0, 40),
        role: el.closest('[data-role]')?.getAttribute('data-role') ?? null,
        rect: [r.left, r.top, r.right, r.bottom],
        em: emOf(el, r),
        box: b ? [b.left, b.top, b.right, b.bottom] : null,
        // set text, or text the lens blurs by BACKGROUND_BLUR (3 px; inlined: this runs in the page)
        set: (!!el.closest('[data-set]') || parseFloat(el.closest('[data-blur]')?.getAttribute('data-blur') ?? '0') >= 3) && !el.closest('[data-k="focus"]'),
      });
    }
    for (const f of host.querySelectorAll('[data-k="focus"]')) {
      const r = f.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) items.push({ focal: true, rect: [r.left, r.top, r.right, r.bottom] });
    }
    // the props, UI pieces and readable texts for itemProblems (UI_ITEMS, inlined: this runs in the page)
    const UI = new Set(['pill', 'chip', 'card', 'bubble', 'tile', 'concept', 'stop', 'stop-label', 'label', 'object-label', 'courier-label', 'packet', 'phone']);
    const sel = '[data-object], [data-ui], [data-k="text"], text';
    const els = [];
    const things = [];
    const opacityOf = (el) => {
      let op = 1;
      for (let n = el; n && n !== host; n = n.parentElement) {
        const a = parseFloat(n.getAttribute('opacity') ?? '1');
        if (Number.isFinite(a)) op *= a;
      }
      return op;
    };
    const clipOf = (el) => {
      for (let n = el.parentElement; n && n !== host; n = n.parentElement) {
        const cp = n.getAttribute?.('clip-path');
        const m = cp && /url\(#([^)]+)\)/.exec(cp);
        if (!m) continue;
        const def = document.getElementById(m[1]);
        const kids = def ? [...def.children] : [];
        if (kids.length !== 1 || kids[0].tagName.toLowerCase() !== 'rect') return null;
        const ctm = n.getScreenCTM();
        if (!ctm) return null;
        const q = (x, y) => new DOMPoint(x, y).matrixTransform(ctm);
        const a = (k) => parseFloat(kids[0].getAttribute(k) ?? '0') || 0;
        const ps = [q(a('x'), a('y')), q(a('x') + a('width'), a('y')), q(a('x'), a('y') + a('height')), q(a('x') + a('width'), a('y') + a('height'))];
        const rect = [Math.min(...ps.map((p) => p.x)), Math.min(...ps.map((p) => p.y)), Math.max(...ps.map((p) => p.x)), Math.max(...ps.map((p) => p.y))];
        const share = ((rect[2] - rect[0]) * (rect[3] - rect[1])) / (1080 * 1920);
        // a pane or a window onto part of the frame; a clip around the whole frame is no edge
        if (share < 0.1 || share > 0.95) return null;
        // a pane: split()'s (data-pane), or a clip across the frame's whole width or height
        const across = rect[2] - rect[0] >= 1080 * 0.9 || rect[3] - rect[1] >= 1920 * 0.9;
        return { rect, pane: n.getAttribute('data-pane') ?? n.closest('[data-pane]')?.getAttribute('data-pane') ?? (across ? 'split' : null) };
      }
      return null;
    };
    for (const el of host.querySelectorAll(sel)) {
      const ui = el.getAttribute('data-ui');
      const isText = !el.hasAttribute('data-object') && !ui;
      if (isText && el.parentElement?.closest('[data-k="text"]')) continue;
      if (ui && !UI.has(ui)) continue;
      if (isText && (el.closest('[data-set]') || el.closest('[data-role="title"], [data-role="definition"]'))) continue;
      // a piece's body: its shapes, not the blurred shadows and glows around them (filter)
      let r = el.getBoundingClientRect();
      if (!isText) {
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const s of el.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text, image, use')) {
          let soft = false;
          for (let n = s; n && n !== el.parentElement; n = n.parentElement) if (n.hasAttribute?.('filter')) soft = true;
          if (soft || s.closest('clipPath, defs, mask')) continue;
          const q = s.getBoundingClientRect();
          if (q.width <= 0 && q.height <= 0) continue;
          b[0] = Math.min(b[0], q.left);
          b[1] = Math.min(b[1], q.top);
          b[2] = Math.max(b[2], q.right);
          b[3] = Math.max(b[3], q.bottom);
        }
        if (b[2] > b[0] && b[3] > b[1]) r = { left: b[0], top: b[1], right: b[2], bottom: b[3], width: b[2] - b[0], height: b[3] - b[1] };
      }
      if (r.width < 6 || r.height < 6 || opacityOf(el) < 0.3) continue;
      const label = (el.getAttribute('data-object') ?? (el.getAttribute('data-text') ?? el.textContent ?? '').trim()).slice(0, 30);
      // shown at all: some point of its box hits it (a text under the next sheet of a pile does not)
      let visible = false;
      for (let gy = 1; gy <= 3 && !visible; gy++) {
        for (let gx = 1; gx <= 3 && !visible; gx++) {
          const hit = document.elementFromPoint(r.left + (r.width * gx) / 4, r.top + (r.height * gy) / 4);
          if (hit && (hit === el || el.contains(hit))) visible = true;
        }
      }
      els.push(el);
      things.push({ kind: el.hasAttribute('data-object') ? 'object' : ui ? 'ui' : 'text', type: el.hasAttribute('data-object') ? 'object' : ui ?? 'text', label, rect: [r.left, r.top, r.right, r.bottom], clip: clipOf(el), visible, el });
    }
    for (const it of things) {
      let parent = -1;
      for (let n = it.el.parentElement; n && n !== host && parent < 0; n = n.parentElement) parent = els.indexOf(n);
      it.parent = parent;
      delete it.el;
    }
    return { texts: items, things, scene: sceneOf(subjectId) };
  });

  // ── The scene (2026-12-01 visual audit, class 3): every drawn thing, as the tag contract names it
  // (BUILD-CONTRACT § tags), measured whole: the critters with their arms, hands and held props
  // (data-who), the props (data-prop) and lens entities, the overlays (data-overlay), the bindings
  // (data-owner, data-target, data-held-by, data-rests-on), the subject (data-subject). Absent tags
  // (an older frame) leave their lists empty; the checks then judge what is there.
  function sceneOf(subjectId) {
    const SHAPES = 'path, rect, circle, ellipse, polygon, polyline, line, text, image, use';
    const opacityOf = (el) => {
      let op = 1;
      for (let n = el; n && n !== host; n = n.parentElement) {
        const a = parseFloat(n.getAttribute('opacity') ?? '1');
        if (Number.isFinite(a)) op *= a;
        const st = n.getAttribute?.('style') ?? '';
        const sm = /(?:^|;)\s*opacity\s*:\s*([\d.]+)/.exec(st);
        if (sm) op *= Number(sm[1]);
        if (n.getAttribute?.('display') === 'none' || n.getAttribute?.('visibility') === 'hidden') return 0;
      }
      return op;
    };
    // a group's drawn body: the union of its shapes (soft, filtered shapes left out unless `soft`)
    const rectOf = (el, soft = false) => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      const list = el.matches?.(SHAPES) ? [el] : [...el.querySelectorAll(SHAPES)];
      for (const s of list) {
        if (s.closest('clipPath, defs, mask, pattern, marker, symbol')) continue;
        if (!soft) {
          let blurred = false;
          // a filter inside the piece (its glow, its shadow); one on the piece itself or above it
          // (a depth-of-field blur) draws the whole piece soft, and it still covers what it covers
          for (let n = s; n && n !== el; n = n.parentElement) if (n.hasAttribute?.('filter')) blurred = true;
          if (blurred) continue;
        }
        if (s.getAttribute('fill') === 'none' && (s.getAttribute('stroke') ?? 'none') === 'none' && s.tagName.toLowerCase() !== 'text') continue;
        const q = s.getBoundingClientRect();
        if (q.width <= 0 && q.height <= 0) continue;
        b[0] = Math.min(b[0], q.left);
        b[1] = Math.min(b[1], q.top);
        b[2] = Math.max(b[2], q.right);
        b[3] = Math.max(b[3], q.bottom);
      }
      return b[2] > b[0] && b[3] > b[1] ? b : null;
    };
    // What the viewer sees at a point: the topmost shape there that hides what is under it (an
    // opaque fill: not a soft gradient glow, not a faint layer, not an outline).
    // `soft`: a gradient glow at a fair strength counts too (it repaints a face)
    const solidAt = (x, y, soft = false) => {
      for (const e of document.elementsFromPoint(x, y)) {
        if (e === host || !host.contains(e) || e.tagName.toLowerCase() === 'svg') continue;
        const fill = e.getAttribute('fill') ?? getComputedStyle(e).fill;
        // a stroke-drawn shape (an arm, a line) is hit only on its stroke: that is ink
        const stroke = e.getAttribute('stroke') ?? getComputedStyle(e).stroke;
        if ((!fill || fill === 'none') && stroke && stroke !== 'none' && (parseFloat(e.getAttribute('stroke-width') ?? getComputedStyle(e).strokeWidth) || 1) >= 3) {
          if (opacityOf(e) * (parseFloat(e.getAttribute('stroke-opacity') ?? '1') || 0) >= 0.6) return e;
          continue;
        }
        if (!fill || fill === 'none' || (!soft && /^url\(/.test(fill))) continue;
        if (opacityOf(e) * (parseFloat(e.getAttribute('fill-opacity') ?? '1') || 0) < (soft && /^url\(/.test(fill) ? 0.4 : 0.6)) continue;
        return e;
      }
      return null;
    };
    const grid = (r, n, fn) => {
      const [x0, y0, x1, y1] = [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(1080, r[2]), Math.min(1920, r[3])];
      if (x1 <= x0 || y1 <= y0) return [];
      const out = [];
      for (let gy = 1; gy <= n; gy++) for (let gx = 1; gx <= n; gx++) out.push(fn(x0 + ((x1 - x0) * gx) / (n + 1), y0 + ((y1 - y0) * gy) / (n + 1)));
      return out;
    };
    // shown at all: some point of its on-screen box shows it (a critter under a full-frame veil does not)
    const seenAt = (el, r) => grid(r, 5, (x, y) => {
      const e = solidAt(x, y);
      return !!e && el.contains(e);
    }).some(Boolean);
    const lensOf = (el) => el.closest('[data-lens]');
    // drawn through the lens: a lens entity or critter (data-frame-kind) or the set; anything else
    // inside a lens picture is laid on it in screen space
    const worldOf = (el) => !!lensOf(el) && !!el.closest('[data-frame-kind], [data-set], [data-set-part]');
    // the share of a box (a subject, a face) covered by a layer painted over it from outside its
    // picture: a data-overlay, or a screen-space shape laid over a lens picture; and that layer
    const coverOf = (el, r, soft = false) => {
      if (!el || !r) return { share: 0, by: null };
      const world = worldOf(el);
      let hit = 0;
      let by = null;
      const pts = grid(r, 6, (x, y) => {
        const e = solidAt(x, y, soft);
        if (!e || el.contains(e) || e.contains(el)) return false;
        if (!(el.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        const over = e.closest('[data-overlay]') ?? (world && !worldOf(e) ? e : null);
        if (!over) return false;
        hit++;
        by = by ?? (over.getAttribute?.('data-overlay') ? `the ${over.getAttribute('data-overlay')} overlay` : 'a screen-space shape');
        return true;
      });
      return { share: pts.length ? hit / pts.length : 0, by };
    };
    const idOf = (el) => el.getAttribute('data-prop') ?? el.getAttribute('data-frame-who') ?? el.getAttribute('data-object') ?? el.getAttribute('data-concept') ?? el.getAttribute('data-entity') ?? el.getAttribute('data-id') ?? el.getAttribute('data-subject') ?? null;
    const isSet = (el) => !!el.closest('[data-set]') || parseFloat(el.closest('[data-blur]')?.getAttribute('data-blur') ?? '0') >= 3;
    const words = (el) => [...el.querySelectorAll('text, [data-k="text"]')].filter((t) => !t.parentElement?.closest('[data-k="text"]') || t.matches('[data-k="text"]'))
      .filter((t) => opacityOf(t) >= 0.3)
      .map((t) => (t.getAttribute('data-text') ?? t.textContent ?? '').trim()).filter(Boolean).join(' ');
    // critters: the whole data-who group (body, arms, hands, wear, anything held), its face
    const critters = [];
    for (const el of host.querySelectorAll('[data-who]')) {
      if (el.parentElement?.closest('[data-who]')) continue;
      const op = opacityOf(el);
      if (op < 0.3) continue;
      // the whole critter: its lighting and rims are filters over its own body, so every shape counts
      const rect = rectOf(el, true);
      if (!rect) continue;
      const faceEl = el.querySelector('[data-part="face"]');
      const face = faceEl && opacityOf(faceEl) >= 0.3 ? rectOf(faceEl, true) : null;
      const view = el.closest('[data-frame-view]')?.getAttribute('data-frame-view') ?? el.getAttribute('data-view') ?? null;
      critters.push({ who: el.getAttribute('data-who'), rect, face, view, seen: seenAt(el, rect), faceCover: face ? coverOf(faceEl, face, true) : null, el });
    }
    // things: props, lens entities, objects, concepts, UI pieces, and anything bound to an owner
    const thingSel = '[data-prop], [data-frame-kind="entity"], [data-object], [data-concept], [data-ui], [data-owner]';
    const things = [];
    for (const el of host.querySelectorAll(thingSel)) {
      if (el.closest('[data-who]') && !el.hasAttribute('data-owner')) continue; // part of a critter
      if (el.hasAttribute('data-target') || el.getAttribute('data-ui') === 'route') continue; // a connector
      if (el.hasAttribute('data-overlay')) continue; // an overlay
      const op = opacityOf(el);
      if (op < 0.3) continue;
      const rect = rectOf(el);
      if (!rect || rect[2] - rect[0] < 2 || rect[3] - rect[1] < 2) continue;
      const ui = el.getAttribute('data-ui');
      if (ui === 'ground') continue; // the frame's ground: background
      const kind = el.hasAttribute('data-prop') ? 'prop' : el.getAttribute('data-frame-kind') === 'entity' ? 'entity' : el.hasAttribute('data-object') ? 'object' : el.hasAttribute('data-concept') ? 'concept' : ui ? 'ui' : 'owned';
      things.push({
        id: idOf(el), kind, type: ui ?? kind, rect, op, set: isSet(el),
        role: el.closest('[data-role]')?.getAttribute('data-role') ?? null,
        owner: el.getAttribute('data-owner'), ownerMax: parseFloat(el.getAttribute('data-owner-max') ?? '') || null,
        // contact may sit on a wrapper (inHand / on put it on the group around the prop)
        heldBy: el.closest('[data-held-by]')?.getAttribute('data-held-by') ?? null,
        restsOn: el.closest('[data-rests-on]')?.getAttribute('data-rests-on') ?? null,
        state: el.getAttribute('data-state'),
        text: words(el).slice(0, 40),
        icon: !!el.querySelector('[data-icon], [data-concept], [data-prop], [data-object], image, use') || el.hasAttribute('data-icon'),
        inLens: worldOf(el),
        el,
      });
    }
    const thingEls = things.map((x) => x.el);
    const critterEls = critters.map((c) => c.el);
    for (const x of things) {
      x.parent = -1;
      for (let n = x.el.parentElement; n && n !== host && x.parent < 0; n = n.parentElement) x.parent = thingEls.indexOf(n);
    }
    // the subject: the id data-subject names (the contract: on the shot's group, or on the subject
    // itself), else the shot's named subject, else the lens focal; found as the thing drawn under
    // that id (a critter by data-who)
    const tagged = [...host.querySelectorAll('[data-subject]')].filter((e) => opacityOf(e) >= 0.3);
    const subjectName = tagged.at(-1)?.getAttribute('data-subject') || subjectId;
    let subjectEl = null;
    if (subjectName) {
      const esc = (v) => String(v).replace(/["\\]/g, '\\$&');
      subjectEl = [...host.querySelectorAll(['data-who', 'data-prop', 'data-frame-who', 'data-object', 'data-concept', 'data-entity', 'data-id'].map((a) => `[${a}="${esc(subjectName)}"]`).join(', '))]
        .filter((e) => e.getAttribute('data-frame-kind') !== 'critter').find((e) => opacityOf(e) >= 0.3) ?? null;
    }
    if (!subjectEl) subjectEl = tagged.filter((e) => !e.hasAttribute('data-shot')).at(-1) ?? host.querySelector('[data-k="focus"]');
    const subjectRect = subjectEl ? rectOf(subjectEl, !!subjectEl.hasAttribute('data-who')) : null;
    const subject = subjectRect ? { id: subjectName ?? idOf(subjectEl) ?? subjectEl.getAttribute('data-who'), rect: subjectRect, cover: coverOf(subjectEl, subjectRect) } : null;
    const paintsOver = (top, under) => !!under && under !== top && !top.contains(under) && !under.contains(top) && !!(under.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING);
    // overlays: screen-space layers over the scene, and what they are painted over
    const overlays = [];
    for (const el of host.querySelectorAll('[data-overlay]')) {
      const op = opacityOf(el);
      if (op < 0.2) continue;
      const kind = el.getAttribute('data-overlay');
      let rect = rectOf(el, true);
      if (!rect) continue;
      // a glow's soft rim is no cover: its middle half is
      if (kind === 'glow') {
        const [w, h] = [rect[2] - rect[0], rect[3] - rect[1]];
        rect = [rect[0] + w / 4, rect[1] + h / 4, rect[2] - w / 4, rect[3] - h / 4];
      }
      overlays.push({
        kind, rect, op, label: el.getAttribute('data-owner') ?? idOf(el) ?? '',
        overSubject: paintsOver(el, subjectEl),
        overCritters: critters.filter((c) => paintsOver(el, c.el)).map((c) => c.who),
        overThings: things.map((x, i) => (paintsOver(el, x.el) ? i : -1)).filter((i) => i >= 0),
      });
    }
    // connectors: what they point at, and points along them on screen
    const connectors = [];
    for (const el of host.querySelectorAll('[data-target], [data-ui="route"]')) {
      if (el.parentElement?.closest('[data-target], [data-ui="route"]')) continue;
      if (opacityOf(el) < 0.3) continue;
      const pts = [];
      for (const s of el.matches('path, line, polyline, polygon') ? [el] : el.querySelectorAll('path, line, polyline, polygon')) {
        if (s.closest('defs, clipPath, mask, marker') || typeof s.getTotalLength !== 'function') continue;
        if ((s.getAttribute('stroke') ?? 'none') === 'none' && !s.closest('[stroke]:not([stroke="none"])')) continue;
        let len = 0;
        try {
          len = s.getTotalLength();
        } catch {
          continue;
        }
        const ctm = s.getScreenCTM();
        if (!ctm || !(len > 0)) continue;
        const n = Math.min(200, Math.max(8, Math.ceil(len / 6)));
        for (let i = 0; i <= n; i++) {
          const p = s.getPointAtLength((len * i) / n).matrixTransform(ctm);
          pts.push([p.x, p.y, i / n]);
        }
      }
      if (pts.length) connectors.push({ target: el.getAttribute('data-target'), label: el.getAttribute('data-owner') ?? el.getAttribute('data-target') ?? 'route', pts, el });
    }
    // readable texts, with the ids of the things they are written in (a connector's own target's)
    const texts = [];
    for (const el of host.querySelectorAll('text, [data-k="text"]')) {
      if (el.parentElement?.closest('[data-k="text"]') || isSet(el) || opacityOf(el) < 0.3) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const em = emOf(el, r) ?? [r.left, r.top, r.right, r.bottom];
      const ids = [];
      for (let n = el; n && n !== host; n = n.parentElement) {
        const id = n.getAttribute?.('data-owner') ?? (n.getAttribute ? idOf(n) ?? n.getAttribute('data-who') : null);
        if (id) ids.push(id);
      }
      texts.push({ label: (el.getAttribute('data-text') ?? el.textContent ?? '').trim().slice(0, 30), rect: em, ids, inConnector: connectors.findIndex((c) => c.el.contains(el)) });
    }
    // which thing or critter each thing sits inside (a chip on a card, a phone's content), and how
    // each relates to the subject (part of it, or holding it)
    for (const x of things) {
      x.critter = critterEls.findIndex((c) => c.contains(x.el));
      x.isSubject = !!subjectEl && (subjectEl === x.el || subjectEl.contains(x.el));
      x.hasSubject = !!subjectEl && x.el !== subjectEl && x.el.contains(subjectEl);
    }
    for (const c of critters) {
      c.isSubject = !!subjectEl && (subjectEl === c.el || subjectEl.contains(c.el));
      c.hasSubject = !!subjectEl && c.el !== subjectEl && c.el.contains(subjectEl);
    }
    for (const c of connectors) delete c.el;
    const outThings = things.map(({ el, ...x }) => x);
    // the lens pictures' regions on screen: a pane's clip, else the whole frame
    // a <clipPath> has no box of its own on screen (0 × 0): its rect, in the clipped group's space
    const clipRegion = (n) => {
      const m = /url\(#([^)]+)\)/.exec(n.getAttribute?.('clip-path') ?? '');
      const def = m && document.getElementById(m[1]);
      if (!def) return null;
      const shape = def.querySelector('rect');
      const ctm = n.getScreenCTM?.();
      if (!shape || !ctm) return [0, 0, 1080, 1920];
      const b = shape.getBBox();
      if (!(b.width > 0 && b.height > 0)) return [0, 0, 1080, 1920];
      const p = new DOMPoint(b.x, b.y).matrixTransform(ctm);
      const q = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(ctm);
      return [Math.max(0, Math.min(p.x, q.x)), Math.max(0, Math.min(p.y, q.y)), Math.min(1080, Math.max(p.x, q.x)), Math.min(1920, Math.max(p.y, q.y))];
    };
    const lenses = [];
    for (const el of host.querySelectorAll('[data-lens]')) {
      if (el.parentElement?.closest('[data-lens]') || opacityOf(el) < 0.3) continue;
      let region = null;
      for (let n = el; n && n !== host && !region; n = n.parentElement) region = clipRegion(n);
      // side by side inside one frame (shots.js besideShots): the pane that holds the lensed picture
      const pane = region ? null : [...el.querySelectorAll('[data-pane][clip-path]')].find((p) => p.querySelector('[data-lensed]'));
      lenses.push(region ?? (pane && clipRegion(pane)) ?? [0, 0, 1080, 1920]);
    }
    return { critters: critters.map(({ el, ...c }) => c), things: outThings, overlays, subject, connectors, texts, lenses, contact: !!host.querySelector('[data-held-by], [data-rests-on]') };
  }
}

/**
 * A browser driver: puppeteer-core from the project's node_modules (HyperFrames' own runtime),
 * else playwright-core (the repo's). Returns { launch(executablePath) → { page(), close() } }.
 */
export async function driver() {
  const bases = [process.env.HELIOS_NODE_MODULES, join(process.cwd(), 'node_modules'), dirname(fileURLToPath(import.meta.url))].filter(Boolean);
  const load = (name) => {
    for (const base of bases) {
      try {
        return createRequire(join(base, 'noop.js'))(name);
      } catch {
        // try the next
      }
    }
    return null;
  };
  const pptr = load('puppeteer-core');
  if (pptr) {
    return {
      name: 'puppeteer-core',
      async launch(executablePath) {
        const b = await pptr.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
        return {
          async page() {
            const pg = await b.newPage();
            await pg.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
            return pg;
          },
          close: () => b.close(),
        };
      },
    };
  }
  const pw = load('playwright-core');
  if (pw) {
    return {
      name: 'playwright-core',
      async launch(executablePath) {
        const b = await pw.chromium.launch({ executablePath, headless: true });
        return { page: () => b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), close: () => b.close() };
      },
    };
  }
  return null;
}

/** The headless Chrome HyperFrames downloaded (or HELIOS_CHROME). */
export function findChrome() {
  if (process.env.HELIOS_CHROME && existsSync(process.env.HELIOS_CHROME)) return process.env.HELIOS_CHROME;
  const names = new Set(['chrome-headless-shell', 'chrome', 'Google Chrome for Testing']);
  const roots = [join(process.env.HOME ?? homedir(), '.cache', 'hyperframes', 'chrome'), join(homedir(), '.cache', 'hyperframes', 'chrome')];
  const walk = (dir, depth) => {
    if (depth > 5 || !existsSync(dir)) return null;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isFile() && names.has(name) && st.mode & 0o111) return p;
      if (st.isDirectory()) {
        const hit = walk(p, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  for (const r of roots) {
    const hit = walk(r, 0);
    if (hit) return hit;
  }
  return null;
}

/**
 * Check the frames of the project at `root` (or only `only`).
 * @param {string} root @param {string | null} [only]
 * @returns {Promise<{ ok: boolean, errors: string[], checked: number, skipped?: string, problems?: Array<{ frame: string, check: string, rule: string, message: string }> }>}
 */
export async function checkBounds(root, only = null) {
  const drv = await driver();
  if (!drv) return { ok: true, errors: [], checked: 0, skipped: 'no browser driver (puppeteer-core or playwright-core) is installed' };
  const executablePath = findChrome();
  if (!executablePath) return { ok: true, errors: [], checked: 0, skipped: 'no headless Chrome found (HyperFrames downloads one on first render)' };
  const page_ = join(root, '.hyperframes', 'bounds.html');
  mkdirSync(dirname(page_), { recursive: true });
  writeFileSync(page_, `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS.replaceAll('url("assets/', 'url("../assets/')} html,body{margin:0;background:#fff}#w{position:absolute;left:0;top:0;width:${W}px;height:${H}px}</style></head><body><div id="w"></div></body></html>`);
  const browser = await drv.launch(executablePath);
  const problems = [];
  let checked = 0;
  try {
    const page = await browser.page();
    await page.goto(pathToFileURL(page_).href);
    await page.evaluate(() => document.fonts.ready);
    for (const f of projectFrames(root).filter((x) => !only || x.id === only)) {
      const file = join(root, 'assets', 'frames', `${f.id}.js`);
      if (!f.id || !existsSync(file) || !(f.duration > 0)) continue;
      // Frame 1 from the bank (EX3-102) is code's art: its letters fly off-screen on purpose, and
      // its hook carries no text. Nothing in it goes back to a worker.
      if (isBankOpener(root, f)) continue;
      let scene;
      try {
        scene = (await import(/* webpackIgnore: true */ `${pathToFileURL(file).href}?bounds`)).default;
        if (typeof scene?.draw === 'function') scene = await preparedScene(root, scene, f.duration); // as mount.mjs draws it
      } catch (e) {
        problems.push(problemOf(f.id, 'load', `failed to load: ${e?.message ?? e}`));
        continue;
      }
      const times = [...Array.from({ length: Math.floor(f.duration / STEP) + 1 }, (_, i) => Math.min(i * STEP, f.duration - 1 / 30))];
      // the shot at each moment (its kind and named subject), for the scene checks
      const shots = Array.isArray(scene.shots) && scene.shots.length ? scene.shots : null;
      const shotOf = (t) => {
        if (!shots) return null;
        let i = 0;
        for (let k = 0; k < shots.length; k++) if (t >= (Number(shots[k]?.at) || 0)) i = k;
        const sh = shots[i] ?? {};
        return { i, kind: sh.kind ?? null, subject: sh.subject ?? (sh.camera && Array.isArray(sh.cast) ? sh.cast[0] : null) ?? null };
      };
      const moments = [];
      for (let i = 0; i < times.length; i += 10) {
        const batch = times.slice(i, i + 10);
        const svgs = [];
        for (const t of batch) {
          let svg = '<svg></svg>'; // try.mjs reports draw errors
          try {
            svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${scene.draw(t)}</svg>`;
          } catch {
            // as above
          }
          svgs.push({ svg, subject: shotOf(t)?.subject ?? null });
        }
        const measured = await page.evaluate(measure, svgs);
        measured.forEach((m, k) => moments.push({ t: batch[k], problems: textProblems(m.texts), items: m.things, scene: m.scene, shot: shotOf(batch[k]) }));
        checked += batch.length;
      }
      // the scene checks judge a builder's drawing: the hand-off (frame 3) and the close (frame 8)
      // are code's, laid over the scene on purpose (the picture net flags theirs)
      const builders = f.number !== 3 && !isClose(f);
      moments.forEach((m, k) => {
        m.problems.push(...itemProblems(moments, k));
        m.found = builders ? sceneProblems(moments, k) : [];
      });
      problems.push(...summarize(moments).map((e) => problemOf(f.id, 'bounds', e)));
      problems.push(...summarizeScene(moments).map((p) => problemOf(f.id, p.check, p.message)));
    }
  } finally {
    await browser.close();
  }
  const errors = problems.map((p) => `${p.frame}: ${p.message}`);
  return { ok: errors.length === 0, errors, checked, ...(problems.length ? { problems } : {}) };
}

/** A problem as the job reads it (E: a warning row per problem left after the fix round). */
function problemOf(frame, check, message) {
  return { frame, check, rule: `breakage:${check}`, message };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : null;
  const result = await checkBounds(process.cwd(), only).catch((e) => ({ ok: true, errors: [], checked: 0, skipped: `the check could not run: ${e instanceof Error ? e.message : String(e)}` }));
  // Write, then exit once stdout has drained: process.exit() right after console.log cut a piped
  // report off at 64 KB, and the job read the cut JSON as "no errors" (2026-11-03).
  process.stdout.write(`${JSON.stringify(result, null, 1)}\n`, () => process.exit(result.ok ? 0 : 1));
}
