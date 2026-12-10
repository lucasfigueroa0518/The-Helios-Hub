// Layout breakage checks (Explainers 4.3 visual fixes, 2026-10-28), run by try.mjs on a frame's
// samples ([{ t, svg }]). Pure: the SVG scans are passed in (try.mjs drawnElements, lens.js
// framedBoxes), so these run offline in the tests. Each returns problem strings; try.mjs files them
// as `breakage:<check>` records (fail open: the builder's one fix round, then warnings).
//
//   textOverObjectProblems   a text, label or card over an object (a label pinned on its own object is fine)
//   subjectShareProblems     the shot's subject mostly cropped, or under a minimum share of the frame
//   nearEmptyProblems        a lens shot with too little drawn (a box and a dongle in an empty room)
//   blankOpenProblems        a frame that opens with nothing visible for more than 0.5 s
//   uiCollisionProblems      UI texts overlapping each other, or straddling an icon or button edge
//   setLockProblems          a place's declared dressing missing, or an object coming and going across a cut
//   subjectOcclusionProblems the shot's subject more than 40% hidden by a thing drawn in front of it
//   shotTimingProblems       a shot shorter than 0.8 s, or a cut within 0.5 s of the frame's start or end
//   popInProblems            a thing appearing from nothing within 0.3 s after a cut
//   shotFillProblems         a shot whose content stays under FILL_MIN (25%) of the frame
//   shotContinuityProblems   across a cut, a thing changing size against the scene, swapping sides or
//                            changing its look; a declared carry not kept or not on its box
//
// And the storyboard reading the wear rule needs (handBeats), shared by try.mjs and the storyboard
// lint so both read a beat's hands the same way.

const W = 1080;
const H = 1920;
const AREA = W * H;
/** A subject must keep at least this share of its box on screen. */
export const SUBJECT_VISIBLE = 0.5;
/** A subject must cover at least this share of the frame, by shot kind (shots.js SHOT_KINDS): a
 *  wide only needs it recognizable (the place is the point), a medium a fair share, a close or an
 *  insert is about the subject. An unknown kind is held to the medium's. */
export const SUBJECT_MIN_SHARE = { wide: 0.006, medium: 0.03, close: 0.1, insert: 0.1, reaction: 0.1 };
/** The subject may be at most this share hidden by things drawn in front of it. */
export const SUBJECT_OCCLUDED = 0.4;
/** A shot lasts at least this long (s). */
export const MIN_SHOT = 0.8;
/** No cut this close to the frame's start or end (s): the frame boundary is a cut already. */
export const CUT_EDGE = 0.5;
/** Nothing new appears this soon after a cut (s): what the shot shows is there when it opens. */
export const POP_IN = 0.3;
/** A lens shot's things (entities, critters) must cover at least this share of the frame. */
export const MIN_CONTENT = 0.06;
/** A frame may open on nothing for at most this long (s). */
export const BLANK_OPEN = 0.5;

const toArr = (b) => (Array.isArray(b) ? b : [b.x, b.y, b.x + b.w, b.y + b.h]);
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const inter = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const clip = (b) => inter(b, [0, 0, W, H]);
const at = (t) => (typeof t === 'number' ? ` at ${t.toFixed(2)}s` : '');

/** What a lens sample's framing is measured against (2026-12-02): the pane its lensed picture is
 *  drawn in (layout.js split() marks it data-pane-box; shots.js besideShots), else the whole frame. */
export function pictureRect(svg) {
  const s = String(svg);
  const lensed = s.indexOf('data-lensed');
  if (lensed < 0 || !s.includes('data-pane-box')) return [0, 0, W, H];
  for (const m of s.matchAll(/<g\b[^>]*\bdata-pane-box="([^"]+)"[^>]*>/g)) {
    if (m.index > lensed) break;
    // the pane still open at the lensed picture: its </g> comes after it
    const tags = /<g\b|<\/g>/g;
    tags.lastIndex = m.index;
    let depth = 0;
    let end = -1;
    for (let t = tags.exec(s); t; t = tags.exec(s)) {
      depth += t[0] === '</g>' ? -1 : 1;
      if (depth === 0) {
        end = t.index;
        break;
      }
    }
    const b = m[1].split(' ').map(Number);
    if (end > lensed && b.length === 4 && b.every(Number.isFinite)) return b;
  }
  return [0, 0, W, H];
}
/** A lens picture's framed boxes as seen: clipped to its pane (pictureRect), the ones beyond it dropped. */
const inPicture = (framed, svg) => {
  if (!framed) return framed;
  const R = pictureRect(svg);
  if (area(R) >= AREA - 1) return framed;
  return framed.map((b) => ({ ...b, box: inter(b.box, R) })).filter((b) => area(b.box) > 0);
};
const paneWord = (R) => (area(R) < AREA - 1 ? 'its pane' : 'the frame');

function once() {
  const seen = new Set();
  const out = [];
  return { out, say: (key, msg) => !seen.has(key) && seen.add(key) && out.push(msg) };
}

/** The objects of a sample: framed entities (lens) and drawn objects (data-object groups). */
function thingsOf(svg, scan, framed) {
  const out = [];
  for (const b of framed ?? []) if (b.kind === 'entity' && b.who) out.push({ who: b.who, box: b.box });
  // flat objects (objects.js object(), data-object="<id>"): the union of each one's elements
  const ids = new Set([...String(svg).matchAll(/data-object="([^"]+)"/g)].map((m) => m[1]));
  const byKey = new Map();
  for (const e of scan.elements) {
    if (!e.box || e.tag === 'text' || e.opacity < 0.3) continue;
    const key = e.names.find((n) => ids.has(n));
    if (!key) continue;
    const b = toArr(e.box);
    const u = byKey.get(key);
    byKey.set(key, u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b);
  }
  if (!out.length) for (const [who, box] of byKey) out.push({ who, box });
  // a backdrop-sized thing (a desk filling the frame) is ground, not an object a text could cover
  return out.filter((o) => area(clip(o.box)) < AREA * 0.45 && area(clip(o.box)) > 0);
}

/** Every named thing's box in a sample: its framed box (any kind), else the union of the shapes
 *  drawn inside a group that names it (data-object, data-who, …; texts left out): who → box. */
function namedBoxesOf(svg, scan, framed) {
  const out = new Map();
  for (const b of framed ?? []) if (b.who && !out.has(b.who)) out.set(b.who, toArr(b.box));
  const drawn = new Map();
  for (const e of scan.elements) {
    if (!e.box || e.tag === 'text' || e.opacity < 0.3 || e.ground || !e.names?.length) continue;
    const b = toArr(e.box);
    for (const key of e.names) {
      if (out.has(key)) continue;
      const u = drawn.get(key);
      drawn.set(key, u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b);
    }
  }
  for (const [k, b] of drawn) out.set(k, b);
  return out;
}

/** In transit: moved more than this (px, any edge) since or until a sample this near in time. */
const TRANSIT_PX = 3;
const TRANSIT_DT = 0.25;
const sameBox = (a, b) => a.every((v, k) => Math.abs(v - b[k]) <= TRANSIT_PX);
/**
 * Which of a sample's items are at rest: an item (keyed by `keyOf`) is in transit when a sample
 * within TRANSIT_DT before or after it holds the same key at another box, and no such sample holds
 * it at the same box (a thing passing by, a chip flying to its slot). Layout is judged at rest;
 * motion is the animator's. A sample with no near neighbour is at rest.
 * @returns {(k: number, key: string, box: number[]) => boolean}
 */
function restingIn(rows) {
  return (k, key, box) => {
    let moved = false;
    for (const j of [k - 1, k + 1]) {
      const r = rows[j];
      if (!r || Math.abs(r.t - rows[k].t) > TRANSIT_DT) continue;
      const there = r.boxes.get(key);
      if (!there) continue;
      if (there.some((b) => sameBox(b, box))) return true;
      moved = true;
    }
    return !moved;
  };
}
const pushBox = (m, key, box) => (m.has(key) ? m.get(key).push(box) : m.set(key, [box]));

/**
 * Texts, labels and cards over objects: a read text (opacity ≥ 0.5, not decor) at rest whose box is
 * more than a quarter covered by an object's box at rest, unless the text belongs to that object (a
 * label pinned on it, a word on its screen) or is written on its own object that sits on that one
 * (a word on a magnet on the fridge, a line on a page in the binder); the dictionary or title card
 * over any object. `scanOf(svg)` is try.mjs drawnElements, `framedOf(svg)` lens.js framedBoxes.
 */
export function textOverObjectProblems(samples, { scanOf, framedOf = () => null } = {}) {
  const { out, say } = once();
  const rows = [...(samples ?? [])].sort((a, b) => (a.t ?? 0) - (b.t ?? 0)).map(({ t, svg }) => {
    const s = String(svg);
    const scan = scanOf(s);
    const framed = inPicture(framedOf(s), s);
    const boxes = new Map();
    for (const e of scan.elements) if (e.tag === 'text' && e.box) pushBox(boxes, `text:${e.text}`, toArr(e.box));
    const named = namedBoxesOf(s, scan, framed);
    for (const [who, b] of named) pushBox(boxes, `thing:${who}`, b);
    return { t, scan, things: thingsOf(s, scan, framed), named, boxes };
  });
  const resting = restingIn(rows);
  rows.forEach(({ t, scan, things, named }, k) => {
    if (!things.length) return;
    // the cards: the union of their elements
    scan.containers.forEach((c, k) => {
      if ((c.kind !== 'definition' && c.kind !== 'title') || !c.box || c.opacity < 0.5) return;
      const cb = toArr(c.box);
      for (const th of things) {
        const ov = area(inter(cb, th.box));
        if (ov > area(cb) * 0.06) say(`card:${k}:${th.who}`, `text: the ${c.kind === 'definition' ? 'dictionary' : 'title'} card sits over "${th.who}"${at(t)}: place it in a clear zone (layout.js clearZone) on its opaque plate`);
      }
    });
    for (const e of scan.elements) {
      if (e.tag !== 'text' || !e.box || e.opacity < 0.5 || e.decor || e.ground) continue;
      if (e.containers.some((c) => ['definition', 'title'].includes(scan.containers[c]?.kind))) continue;
      const tb = toArr(e.box);
      if (!resting(k, `text:${e.text}`, tb)) continue; // a word in flight is motion, not placement
      // what the text is written on: the smallest shape of its own object (or that object's box)
      // holding most of it (a word on its magnet, a line on its page)
      const holds = (b) => b && area(inter(tb, b)) >= area(tb) * 0.75;
      const mine = (x) => x !== e && x.tag !== 'text' && x.box && x.opacity >= 0.3 && !x.ground && x.names?.some((n) => e.names.includes(n));
      const own = [...e.names.map((n) => named.get(n)), ...scan.elements.filter(mine).map((x) => toArr(x.box))]
        .filter(holds).sort((a, b) => area(a) - area(b))[0] ?? null;
      for (const th of things) {
        if (e.names.includes(th.who) || e.owners?.includes(th.who)) continue; // pinned on its own object (or bound to it: data-owner)
        if (own && area(inter(own, th.box)) >= area(own) * 0.5) continue; // its object sits on this one
        if (!resting(k, `thing:${th.who}`, toArr(th.box))) continue; // an object passing under it
        const ov = area(inter(tb, th.box));
        if (ov > area(tb) * 0.25) say(`text:${e.text}:${th.who}`, `text: "${e.text.slice(0, 40)}" sits over "${th.who}"${at(t)}: place it with layout.js placeText(size, { near, avoid: object boxes }) in a clear zone, or pin it on its own object`);
      }
    }
  });
  return out;
}

/**
 * The subject of each camera shot (shot.subject, else its cast's first), at the shot's first
 * sample after it settles: at least SUBJECT_VISIBLE of its box on screen, and at least its shot
 * kind's SUBJECT_MIN_SHARE of the frame. A subject too small is answered with another shot kind or
 * angle, never a push-in alone (that forced cramped, occluded closeups on small subjects).
 * `shotAt(t)` gives { i, shot }.
 */
export function subjectShareProblems(samples, { shotAt, framedOf } = {}) {
  const { out, say } = once();
  const firstOf = new Map();
  for (const smp of samples ?? []) {
    const { i, shot } = shotAt(smp.t) ?? {};
    if (!shot) continue;
    const k = firstOf.get(i);
    // the shot's rest: its first sample at least 0.2 s in (a move has begun settling)
    if (!k || (k.t < shot.at + 0.2 && smp.t >= shot.at + 0.2)) firstOf.set(i, { ...smp, shot });
  }
  for (const [i, { t, svg, shot }] of firstOf) {
    const id = shot.subject ?? (Array.isArray(shot.cast) ? shot.cast[0] : null);
    if (!id) continue;
    const boxes = (framedOf(String(svg)) ?? []).filter((b) => b.who === id);
    if (!boxes.length) continue;
    const box = [Math.min(...boxes.map((b) => b.box[0])), Math.min(...boxes.map((b) => b.box[1])), Math.max(...boxes.map((b) => b.box[2])), Math.max(...boxes.map((b) => b.box[3]))];
    const R = pictureRect(svg);
    const full = area(box);
    const vis = area(inter(box, R));
    if (!(full > 0)) continue;
    if (vis / full < SUBJECT_VISIBLE) say(`crop:${i}`, `framing: shot ${i + 1}'s subject "${id}" is mostly cropped${at(t)} (${Math.round((vis / full) * 100)}% on screen): pull the camera back until it is mostly in frame`);
    else {
      const kind = SUBJECT_MIN_SHARE[shot.kind] !== undefined ? shot.kind : 'medium';
      const min = SUBJECT_MIN_SHARE[kind];
      if (vis / area(R) >= min) continue;
      const fix = kind === 'wide'
        ? 'turn the camera or move it so the subject stands clear and recognizable, or make this a medium on it'
        : `make it a wide if the place is the point, or a ${kind === 'medium' ? 'close or insert' : 'tighter angle'} from a side where nothing stands in front of it`;
      say(`small:${i}`, `framing: shot ${i + 1}'s subject "${id}" covers ${(vis / area(R) * 100).toFixed(1)}% of ${paneWord(R)}${at(t)}, under a ${kind}'s ${+(min * 100).toFixed(1)}%: ${fix}`);
    }
  }
  return out;
}

/**
 * A lens shot with too little drawn: the union of its things' on-screen boxes (entities and
 * critters, lens.js framedBoxes) under MIN_CONTENT of the frame at the shot's samples.
 */
export function nearEmptyProblems(samples, { shotAt = () => ({ i: 0 }), framedOf } = {}) {
  const { out, say } = once();
  const byShot = new Map();
  for (const { t, svg } of samples ?? []) {
    const boxes = framedOf(String(svg));
    if (!boxes) continue; // not a lens picture
    const R = pictureRect(svg);
    const things = boxes.filter((b) => b.kind === 'entity' || b.kind === 'critter').map((b) => inter(b.box, R)).filter((b) => area(b) > 0);
    // a coarse union: a 40 px grid
    const cell = 40;
    const grid = new Set();
    for (const b of things) for (let y = Math.floor(b[1] / cell); y < Math.ceil(b[3] / cell); y++) for (let x = Math.floor(b[0] / cell); x < Math.ceil(b[2] / cell); x++) grid.add(y * 100 + x);
    const share = (grid.size * cell * cell) / area(R);
    const i = shotAt(t)?.i ?? 0;
    const cur = byShot.get(i);
    if (!cur || share > cur.share) byShot.set(i, { share, t });
  }
  for (const [i, { share, t }] of byShot) if (share < MIN_CONTENT) say(`empty:${i}`, `framing: shot ${i + 1} is near empty (its things cover ${(share * 100).toFixed(1)}% of the frame, by ${t.toFixed(2)}s): frame the place's set so the shot reads full`);
  return out;
}

/**
 * A frame that opens on nothing: no read text and no drawn thing (a non-ground, non-decor element
 * of at least 0.5% of the frame and under 60%, opacity ≥ 0.3) in every sample up to BLANK_OPEN s,
 * in a frame that shows something later.
 */
export function blankOpenProblems(samples, { scanOf } = {}) {
  const early = (samples ?? []).filter((s) => s.t <= BLANK_OPEN + 1e-6);
  if (!early.length || early[early.length - 1].t < BLANK_OPEN - 0.11) return [];
  const shows = ({ svg }) => {
    const scan = scanOf(String(svg));
    return scan.elements.some((e) => {
      if (!e.box || e.ground || e.decor || e.opacity < 0.3) return false;
      if (e.tag === 'text') return e.opacity >= 0.5;
      const a = area(clip(toArr(e.box)));
      return a >= AREA * 0.005 && a <= AREA * 0.6;
    });
  };
  if (early.some(shows)) return [];
  // a frame that never shows anything is not an opening problem (the empty and draw checks say so)
  const later = (samples ?? []).filter((s) => s.t > BLANK_OPEN + 1e-6);
  if (!later.some(shows)) return [];
  return [`open: the frame shows nothing for its first ${BLANK_OPEN}s (a blank glow): open on the subject, or the card with its first words`];
}

/**
 * UI collisions in glass and mechanism pictures: two different read texts whose boxes overlap, or
 * a text that straddles the edge of an icon or button (a rect, circle or ellipse in the same UI:
 * more than 10% of the text inside it and less than 90%), both at rest: a chip flying past a label to
 * its slot is motion, not spacing. Space them with layout.js row()/column().
 */
export function uiCollisionProblems(samples, { scanOf } = {}) {
  const { out, say } = once();
  const shapeKey = (e) => `shape:${e.tag}:${e.ui.join('/')}:${e.names.join('/')}`;
  const rows = [...(samples ?? [])].sort((a, b) => (a.t ?? 0) - (b.t ?? 0)).map(({ t, svg }) => {
    const scan = scanOf(String(svg));
    const ui = scan.elements.filter((e) => e.box && e.ui?.length && !e.decor && !e.ground && e.opacity >= 0.5);
    const texts = ui.filter((e) => e.tag === 'text');
    const shapes = ui.filter((e) => ['rect', 'circle', 'ellipse'].includes(e.tag) && area(toArr(e.box)) < AREA * 0.05 && area(toArr(e.box)) > 200);
    const boxes = new Map();
    for (const e of texts) pushBox(boxes, `text:${e.text}`, toArr(e.box));
    for (const e of shapes) pushBox(boxes, shapeKey(e), toArr(e.box));
    return { t, texts, shapes, boxes };
  });
  const resting = restingIn(rows);
  rows.forEach(({ t, texts: all, shapes: allShapes }, k) => {
    const texts = all.filter((e) => resting(k, `text:${e.text}`, toArr(e.box)));
    const shapes = allShapes.filter((e) => resting(k, shapeKey(e), toArr(e.box)));
    for (let i = 0; i < texts.length; i++) {
      const a = toArr(texts[i].box);
      for (let j = i + 1; j < texts.length; j++) {
        if (texts[j].text === texts[i].text) continue;
        const b = toArr(texts[j].box);
        const ov = area(inter(a, b));
        if (ov > Math.min(area(a), area(b)) * 0.15) say(`tt:${texts[i].text}:${texts[j].text}`, `ui: "${texts[i].text.slice(0, 30)}" and "${texts[j].text.slice(0, 30)}" overlap${at(t)}: space them with layout.js row()/column() (MIN_GAP)`);
      }
      for (const sh of shapes) {
        const ov = area(inter(a, toArr(sh.box))) / (area(a) || 1);
        if (ov > 0.1 && ov < 0.9) say(`ts:${texts[i].text}:${sh.ui.join('/')}`, `ui: "${texts[i].text.slice(0, 30)}" runs into an icon or button edge (${sh.ui[sh.ui.length - 1]})${at(t)}: space them with layout.js row()/column() (MIN_GAP)`);
      }
    }
  });
  return out;
}

// ── The locked set (setlock.js) ─────────────────────────────────────────────────────────────

/** The dressing ids drawn in an SVG (data-dressing). */
export function drawnDressing(svg) {
  return new Set([...String(svg).matchAll(/data-dressing="([^"]+)"/g)].map((m) => m[1]));
}
/** The entity ids drawn in an SVG (data-frame-who of entities, and data-key of objects). */
export function drawnThings(svg) {
  const s = String(svg);
  const ids = new Set();
  for (const m of s.matchAll(/data-frame-kind="entity"[^>]*data-frame-who="([^"]+)"/g)) ids.add(m[1]);
  for (const m of s.matchAll(/data-frame-who="([^"]+)"[^>]*data-frame-kind="entity"/g)) ids.add(m[1]);
  return ids;
}

/**
 * The set-lock problems of one frame's samples ({ t, svg }): `placeAt(t)` gives the place of the
 * shot at t ('main' by default), `shotAt(t)` its index, `dressing` the world's DRESSING, `story`
 * the ids allowed to come and go (critters, the cast's story objects), `undressAt(t)` the dressing
 * ids the shot at t opts out (shot.undress). A declared dressing object
 * missing from a sample of its place, or an undeclared thing present in one shot and gone in the
 * next shot of the same place (or the other way round), is a problem.
 */
export function setLockProblems(samples, { placeAt = () => 'main', shotAt = () => 0, dressing = {}, story = [], undressAt = () => [] } = {}) {
  const out = [];
  const seen = new Set();
  const say = (m) => !seen.has(m) && seen.add(m) && out.push(m);
  const storySet = new Set(story);
  const shots = new Map(); // shot index → { place, ids }
  for (const { t, svg } of samples ?? []) {
    const place = placeAt(t) ?? 'main';
    const declared = (Array.isArray(dressing?.[place]) ? dressing[place] : []).map((d) => d.id);
    const drawn = drawnDressing(svg);
    if (declared.length) {
      const skip = new Set(undressAt(t) ?? []);
      for (const id of declared) if (!drawn.has(id) && !skip.has(id)) say(`set: "${id}" is ${place}'s set dressing (world.js DRESSING) but is not drawn at ${t.toFixed(2)}s: draw the place's dressing with dressedItems(world, '${place}', P, R, …) in every shot of it`);
    }
    const k = shotAt(t);
    const cur = shots.get(k) ?? { place, ids: new Set(), first: t };
    for (const id of drawnThings(svg)) if (!declared.includes(id) && !storySet.has(id) && !id.startsWith('critter')) cur.ids.add(id);
    shots.set(k, cur);
  }
  const order = [...shots.keys()].sort((a, b) => a - b);
  for (let i = 1; i < order.length; i++) {
    const a = shots.get(order[i - 1]);
    const b = shots.get(order[i]);
    if (a.place !== b.place) continue;
    for (const id of a.ids) if (!b.ids.has(id)) say(`set: "${id}" is in shot ${order[i - 1] + 1} of ${a.place} and gone in shot ${order[i] + 1}: a set object is declared once in DRESSING and drawn in every shot; a story object leaves on screen`);
    for (const id of b.ids) if (!a.ids.has(id)) say(`set: "${id}" appears in shot ${order[i] + 1} of ${b.place} but not in shot ${order[i - 1] + 1}: declare it in DRESSING (drawn in every shot), or bring it in on screen`);
  }
  return out;
}

// ── Occlusion, shot timing, pop-in (2026-10-28) ─────────────────────────────────────────────

/** The union of `boxes` inside `box`, as a share of `box` (a 20 px grid). */
function coveredShare(box, boxes) {
  const cell = 20;
  let all = 0;
  let hit = 0;
  for (let y = box[1] + cell / 2; y < box[3]; y += cell) {
    for (let x = box[0] + cell / 2; x < box[2]; x += cell) {
      all++;
      if (boxes.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) hit++;
    }
  }
  return all ? hit / all : 0;
}

/**
 * The shot's subject (shot.subject, else its cast's first) hidden by things drawn in front of it:
 * a critter or entity box (lens.js framedBoxes) later in the paint order than the subject and no
 * farther from the lens covering more than SUBJECT_OCCLUDED of the subject's on-screen box, at
 * any sample once the shot settles (0.2 s in). Names the occluder that hides the most.
 */
export function subjectOcclusionProblems(samples, { shotAt, framedOf } = {}) {
  const { out, say } = once();
  for (const { t, svg } of samples ?? []) {
    const { i, shot } = shotAt(t) ?? {};
    if (!shot || t < (shot.at ?? 0) + 0.2) continue;
    const id = shot.subject ?? (Array.isArray(shot.cast) ? shot.cast[0] : null);
    if (!id) continue;
    const boxes = (framedOf(String(svg)) ?? []).filter((b) => b.kind === 'entity' || b.kind === 'critter');
    const k = boxes.findIndex((b) => b.who === id);
    if (k < 0) continue;
    const sub = boxes[k];
    const sb = clip(sub.box);
    if (!(area(sb) > 0)) continue;
    const front = boxes.slice(k + 1).filter((b) => b.who !== id && !(Number.isFinite(b.depth) && Number.isFinite(sub.depth) && b.depth > sub.depth + 1));
    if (!front.length) continue;
    const share = coveredShare(sb, front.map((b) => b.box));
    if (share <= SUBJECT_OCCLUDED) continue;
    const worst = front.map((b) => ({ who: b.who, s: coveredShare(sb, [b.box]) })).sort((a, b) => b.s - a.s)[0];
    say(`occ:${i}`, `occlusion: shot ${i + 1}'s subject "${id}" is ${Math.round(share * 100)}% hidden behind "${worst.who}"${at(t)}: move the camera to an angle where "${worst.who}" does not stand between it and the lens, move "${worst.who}" aside, or pick a shot kind that frames "${id}" clear of it`);
  }
  return out;
}

/**
 * A frame's shot list timing: every shot at least MIN_SHOT long, and no cut within CUT_EDGE of
 * the frame's start or end (the boundary is already a cut; a cut beside it reads as a flash).
 */
export function shotTimingProblems(shots, duration) {
  const out = [];
  if (!Array.isArray(shots) || shots.length < 2 || !(duration > 0)) return out;
  for (let k = 0; k < shots.length; k++) {
    const a = Number(shots[k]?.at) || 0;
    const b = k + 1 < shots.length ? Number(shots[k + 1]?.at) : duration;
    if (!Number.isFinite(b)) continue;
    if (b - a < MIN_SHOT - 1e-6) out.push(`shots: shot ${k + 1} lasts ${(b - a).toFixed(2)}s (${a.toFixed(2)}–${b.toFixed(2)}s), under ${MIN_SHOT}s: merge it into a neighbour or move the cut to a later word`);
    if (k === 0) continue;
    if (a < CUT_EDGE - 1e-6) out.push(`shots: shot ${k + 1}'s cut at ${a.toFixed(2)}s is within ${CUT_EDGE}s of the frame's start: open the frame on that shot, or cut on a later word`);
    else if (a > duration - CUT_EDGE + 1e-6) out.push(`shots: shot ${k + 1}'s cut at ${a.toFixed(2)}s is within ${CUT_EDGE}s of the frame's end (${duration.toFixed(2)}s): drop it, or cut on an earlier word`);
  }
  return out;
}

/**
 * Pop-in after a cut: a critter or entity (lens.js framedBoxes) absent from the first sample at or
 * after a cut that appears in a sample within POP_IN of it. What a shot shows is there when it
 * opens, or comes in on screen later. `shots` the frame's shot list.
 */
export function popInProblems(samples, { shots, framedOf } = {}) {
  const { out, say } = once();
  if (!Array.isArray(shots)) return out;
  const whoAt = (svg) => new Set((framedOf(String(svg)) ?? []).filter((b) => (b.kind === 'entity' || b.kind === 'critter') && b.who && area(clip(b.box)) > 0).map((b) => b.who));
  for (let k = 1; k < shots.length; k++) {
    const cut = Number(shots[k]?.at);
    if (!Number.isFinite(cut)) continue;
    const win = (samples ?? []).filter((s) => s.t >= cut - 1e-6 && s.t < cut + POP_IN - 1e-6);
    if (win.length < 2) continue;
    const first = whoAt(win[0].svg);
    for (const s of win.slice(1)) for (const who of whoAt(s.svg)) if (!first.has(who)) say(`pop:${k}:${who}`, `pop_in: "${who}" appears ${(s.t - cut).toFixed(2)}s after shot ${k + 1}'s cut at ${cut.toFixed(2)}s: have it in the shot from the cut, or bring it in on screen after ${POP_IN}s`);
  }
  return out;
}

/** Anything shown stays on screen at least this long (s): a thing glimpsed for less reads as a glitch. */
export const MIN_DWELL = 1.2;

/** The things a sample shows, with how visible each is: lens things (data-frame-who) and flat objects (data-key), each at the opacity of the nearest wrapping group before it. */
export function shownThings(svg) {
  const s = String(svg);
  const out = new Map();
  for (const m of s.matchAll(/data-(?:frame-who|key)="([^"@]+)[^"]*"/g)) {
    const before = s.slice(Math.max(0, m.index - 800), m.index);
    const ops = [...before.matchAll(/<g [^>]*opacity="([0-9.]+)"/g)];
    const op = ops.length ? Number(ops[ops.length - 1][1]) : 1;
    out.set(m[1], Math.max(out.get(m[1]) ?? 0, op));
  }
  return out;
}

/**
 * Brief appearances: a thing (critter, entity or flat object) that is on screen (opacity ≥ 0.3) for
 * under MIN_DWELL in total, while not on screen at the frame's end (where it may carry across the
 * frame cut). A glimpse at the frame's start counts: nothing carries in from before a cut. A glimpse of something, then nothing, reads as a broken picture.
 */
export function briefThingProblems(samples) {
  const { out, say } = once();
  const list = (samples ?? []).filter((s) => typeof s.t === 'number');
  if (list.length < 3) return out;
  const step = list.length > 1 ? list[1].t - list[0].t : 0.1;
  const seen = new Map();
  list.forEach((s, i) => {
    for (const [who, op] of shownThings(s.svg)) {
      if (op < 0.3) continue;
      const e = seen.get(who) ?? { n: 0, first: s.t, last: s.t, edge: false };
      e.n += 1;
      e.last = s.t;
      if (i === list.length - 1) e.edge = true;
      seen.set(who, e);
    }
  });
  for (const [who, e] of seen) {
    const dwell = e.n * step;
    if (!e.edge && dwell < MIN_DWELL - 1e-6) say(`brief:${who}`, `brief: "${who}" is on screen for only ${dwell.toFixed(1)}s (${e.first.toFixed(2)}–${e.last.toFixed(2)}s): a glimpse reads as a glitch. Hold it at least ${MIN_DWELL}s (its first look included, before any change into something else), or leave it out`);
  }
  return out;
}

/** A frame may show content under MIN_CONTENT of its area for at most this long (s). */
export const SPARSE_HOLD = 1;

/**
 * How much of the frame a sample's content covers (0..1): in a lens picture its things (entities
 * and critters, lens.js framedBoxes); in a flat picture every shown piece (opacity ≥ 0.3, not
 * ground or decor, under 60% of the frame) and read text. A coarse union on a 40 px grid.
 */
export function contentShare(svg, { scanOf, framedOf = () => null } = {}) {
  const s = String(svg);
  const framed = framedOf(s);
  const flat = () => scanOf(s).elements
    .filter((e) => e.box && !e.ground && !e.decor && e.opacity >= 0.3)
    .map((e) => toArr(e.box))
    .filter((b) => area(clip(b)) <= AREA * 0.6);
  let boxes;
  if (framed) {
    boxes = framed.filter((b) => b.kind === 'entity' || b.kind === 'critter').map((b) => b.box);
    // side by side (a lens picture in a pane, pictureRect): the frame reads full by both pictures,
    // the lens things inside their pane and the flat pieces beside it
    const pane = pictureRect(s);
    if (area(pane) < AREA - 1) boxes = [...boxes.map((b) => inter(b, pane)), ...flat().filter((b) => area(inter(b, pane)) === 0)];
  } else boxes = flat();
  const cell = 40;
  const grid = new Set();
  for (const b0 of boxes) {
    const b = clip(b0);
    if (area(b) <= 0) continue;
    for (let y = Math.floor(b[1] / cell); y < Math.ceil(b[3] / cell); y++) for (let x = Math.floor(b[0] / cell); x < Math.ceil(b[2] / cell); x++) grid.add(y * 100 + x);
  }
  return (grid.size * cell * cell) / AREA;
}

/**
 * A sparse frame, sustained: content (contentShare) under MIN_CONTENT of the frame for more than
 * SPARSE_HOLD seconds in a row (a lone small object on an empty ground). One instant is not a
 * problem; a run of samples is.
 */
export function sparseProblems(samples, { scanOf, framedOf = () => null } = {}) {
  const list = samples ?? [];
  let from = null;
  let last = null;
  let worst = 1;
  for (const { t, svg } of list) {
    const share = contentShare(svg, { scanOf, framedOf });
    if (share < MIN_CONTENT) {
      if (from === null) from = t;
      last = t;
      worst = Math.min(worst, share);
      if (last - from > SPARSE_HOLD + 1e-6) {
        return [`fill: content covers under ${MIN_CONTENT * 100}% of the frame from ${from.toFixed(2)}s for more than ${SPARSE_HOLD}s (down to ${(worst * 100).toFixed(1)}%): the subject with what it acts on covers at least ${FILL_MIN * 100}% of the frame; bring the camera in or show what it acts on`];
      }
    } else {
      from = null;
      worst = 1;
    }
  }
  return [];
}

/** The fill rule (frame.md's HARD CONSTRAINT, one number in code and prompt, 2026-12-01): in every
 *  shot of a builder's frame, the subject with what it acts on (contentShare) covers at least this
 *  share of the frame at the shot's fullest moment. */
export const FILL_MIN = 0.25;

/**
 * The fill rule, shot by shot: a shot whose content (contentShare: a lens picture's entities and
 * critters, a flat picture's shown pieces and read text) stays under FILL_MIN of the frame at every
 * sample from 0.2 s into it. `shotAt(t)` gives { i, shot }.
 */
export function shotFillProblems(samples, { shotAt = () => ({ i: 0, shot: null }), scanOf, framedOf = () => null } = {}) {
  const { out, say } = once();
  const best = new Map();
  for (const { t, svg } of samples ?? []) {
    const { i, shot } = shotAt(t) ?? {};
    if (shot && t < (shot.at ?? 0) + 0.2) continue;
    const share = contentShare(svg, { scanOf, framedOf });
    const cur = best.get(i ?? 0);
    if (!cur || share > cur.share) best.set(i ?? 0, { share, t, kind: shot?.kind ?? null });
  }
  for (const [i, { share, t, kind }] of best) {
    if (share < FILL_MIN) say(`fill:${i}`, `fill: shot ${i + 1}${kind ? ` (${kind})` : ''} covers at most ${(share * 100).toFixed(0)}% of the frame (by ${t.toFixed(2)}s): the subject with what it acts on covers at least ${FILL_MIN * 100}% of the frame in every shot; bring the camera in, or show the subject with what it acts on`);
  }
  return out;
}

/** Shot kinds that are a close look (a close must show a relationship). */
export const CLOSE_KINDS = ['close', 'insert'];

/**
 * A close or insert whose drawn cast is one text or label alone (a lone score pill): through the
 * whole shot exactly one thing (entity or critter) is in frame and it is drawn only as text on its
 * plate. A close shows two related things, or the subject and what it acts on.
 */
export function loneCloseProblems(samples, { shotAt = () => ({ i: 0, shot: null }), framedOf = () => null, scanOf } = {}) {
  const per = new Map(); // shot index → { lone: bool, who, t }
  for (const { t, svg } of samples ?? []) {
    const { i, shot } = shotAt(t) ?? {};
    if (!shot || !CLOSE_KINDS.includes(shot.kind)) continue;
    const s = String(svg);
    const framed = framedOf(s);
    if (!framed) continue;
    const on = framed.filter((b) => (b.kind === 'entity' || b.kind === 'critter') && area(clip(b.box)) > 0);
    const whos = [...new Set(on.map((b) => b.who))];
    const cur = per.get(i) ?? { lone: true, who: null, t };
    if (whos.length !== 1) cur.lone = false;
    else {
      const who = whos[0];
      const mine = scanOf(s).elements.filter((e) => e.box && e.opacity >= 0.3 && e.names.includes(who));
      const texts = mine.filter((e) => e.tag === 'text' || e.hand);
      const inside = (b, p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
      const centre = (e) => { const b = toArr(e.box); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
      const labelOnly = texts.length > 0 && mine.every((e) => texts.includes(e) || texts.some((x) => inside(toArr(e.box), centre(x))));
      if (!labelOnly || (cur.who && cur.who !== who)) cur.lone = false;
      cur.who = who;
    }
    per.set(i, cur);
  }
  const out = [];
  for (const [i, c] of per) {
    if (c.lone && c.who) out.push(`close: shot ${i + 1} (from ${c.t.toFixed(2)}s) shows "${c.who}" alone, only a label: a close shows two related things, or the subject and what it acts on`);
  }
  return out;
}

// ── Hands: which beats free a critter's hands, and which use them ──────────────────────────────

/** A beat that puts a held thing down: "puts down", "sets the … down", "tucks it away", "leaves it on …". */
export const PUT_DOWN_RE = /\b(?:puts?|putting|sets?|setting|lays?|laying|places?|placing|drops?|dropping|parks?|parking|stows?|stowing|tucks?|tucking)\b[^.;!?\n]{0,40}?\b(?:down|away|aside)\b|\b(?:leaves?|leaving)\s+(?:it|them|(?:its|his|her|their|the)\s+[\w-]+)\s+(?:on|in|at|by|behind)\b/i;
/** A beat whose action needs the hands: a verb of handling (not a gesture: pointing and waving
 *  leave a held thing where it is). */
export const HANDS_RE = /\b(?:(?:with|uses?|using)\s+(?:its|his|her|their|both)\s+hands|picks?\s+up|picking\s+up|hands?\s+(?:over|it|them|the|a|an)\b|grabs?|grabbing|lifts?|lifting|carr(?:y|ies|ying)|types?|typing|press(?:es|ing)?|push(?:es|ing)?|pulls?|pulling|opens?|opening|clos(?:es|ing)|writes?|writing|catch(?:es|ing)|throws?|throwing|tosses|tossing|pass(?:es|ing)|takes?|taking|gives?|giving|taps?|tapping|stamps?|stamping|sorts?|sorting|pours?|pouring|stacks?|stacking|unpacks?|unpacking|packs?|packing|turns?\s+the|flips?|flipping|plugs?|plugging|scans?|scanning|holds?\s+up|reaches\s+(?:for|into))\b/i;

/** A shot line's tagged parts (its cue, camera, reason, cast, place and carry) say nothing about
 *  what happens: only its size and subject do. */
const SHOT_TAG_PART = /^(?:cast|place|carry|angle|why)\s*:|^on\s+["“]|^at\s+\d/i;
const shotAction = (line) => line.split(/\s+[—–]\s+/).filter((part) => !SHOT_TAG_PART.test(part.trim())).join(' — ');

/** The text of a storyboard frame block that says what happens on screen: its `scene:` line and its
 *  `shots:` lines' sizes and subjects (the voiceover, timing, the other fields and each shot's tagged
 *  parts are left out). */
export function frameActionText(block) {
  const lines = String(block ?? '').split(/\r?\n/);
  const out = [];
  let inShots = false;
  for (const line of lines) {
    const field = /^-\s*([\w ]+?):\s*(.*)$/.exec(line);
    if (field) {
      const name = field[1].trim().toLowerCase();
      inShots = name === 'shots';
      if (name === 'scene') out.push(field[2]);
      if (name === 'shots') out.push(...field[2].split(/\s*;\s*/).map(shotAction).filter(Boolean));
      continue;
    }
    if (inShots && /^\s+-\s+\S/.test(line)) out.push(shotAction(line.replace(/^\s+-\s+/, '')));
    else if (!/^\s/.test(line)) inShots = false;
  }
  return out.join('\n');
}

/**
 * The beats of one critter for the wear rule ([{ frame, usesHands, putsDown }], wear.js
 * wearProblems): per frame (`frames`: [{ number, text }], the text frameActionText gives), whether a
 * sentence naming the critter (`names`: its id and any other words it goes by, matched as whole
 * words) puts a held thing down, and whether one has it handle something. Frames whose text never
 * names it are left out.
 */
export function handBeats(frames, names) {
  const words = [...new Set([].concat(names ?? []).map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean).flatMap((n) => [n, n.replace(/[-_]+/g, ' ')]))];
  if (!words.length) return [];
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s_-]+');
  const named = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${words.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
  const out = [];
  for (const { number, text } of frames ?? []) {
    const said = String(text ?? '').split(/(?<=[.;!?])\s+|\n+/).filter((s) => named.test(s));
    if (!said.length) continue;
    out.push({ frame: number, usesHands: said.some((s) => HANDS_RE.test(s)), putsDown: said.some((s) => PUT_DOWN_RE.test(s)) });
  }
  return out;
}

// ── Shots are cameras on one scene: continuity across a frame's cuts (2026-12-01 visual audit) ──
/** Across a cut, a thing may change size against the others by at most this factor (a flat or crop
 *  picture: one camera scales everything alike) … */
export const SCALE_DRIFT = 1.5;
/** … and through a lens camera, where perspective moves near and far apart, by at most this. */
export const SCALE_DRIFT_LENS = 2;
/** A thing's box may change its width-to-height ratio by at most this factor across a cut. */
export const ASPECT_DRIFT = 1.4;
/** A carried thing lands within this share of its declared box's diagonal (or 40 px). */
export const CARRY_LAND = 0.25;
/** Lens cameras whose bearings on their target differ by more than this (degrees) see the scene from
 *  another side: left and right may swap. */
const SIDE_TURN = 60;

/** A thing's colour as shares of hue families (`h0`…`h11`) and greys (`dark`, `grey`, `light`), by
 *  drawn area: [{ fill, area }] → { family: share }. */
export function hueFamilies(fills) {
  const out = {};
  let total = 0;
  for (const { fill, area: a } of fills ?? []) {
    const rgb = rgbOf(fill);
    if (!rgb || !(a > 0)) continue;
    const [r, g, b] = rgb.map((v) => v / 255);
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
    let fam;
    if (s < 0.2 || l < 0.08 || l > 0.95) fam = l < 0.3 ? 'dark' : l > 0.8 ? 'light' : 'grey';
    else {
      const h = mx === r ? ((g - b) / (mx - mn) + 6) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
      fam = `h${Math.round(h * 2) % 12}`;
    }
    out[fam] = (out[fam] ?? 0) + a;
    total += a;
  }
  for (const k of Object.keys(out)) out[k] /= total || 1;
  return out;
}
function rgbOf(c) {
  const s = String(c ?? '').trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16));
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
const topFamily = (h) => Object.entries(h ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

/** Whether two hue profiles show another look: each one's main family barely in the other. */
export function lookChanged(a, b) {
  const [ta, tb] = [topFamily(a), topFamily(b)];
  if (!ta || !tb || ta === tb) return false;
  return (b[ta] ?? 0) < 0.15 && (a[tb] ?? 0) < 0.15;
}

/** A lens camera's bearing on its target, in degrees (null for a crop or a flat picture). */
const bearing = (shot) => {
  const c = shot?.camera;
  if (!c || !Array.isArray(c.pos) || !Array.isArray(c.target)) return null;
  return (Math.atan2(c.pos[1] - c.target[1], c.pos[0] - c.target[0]) * 180) / Math.PI;
};

/**
 * One frame's continuity across its cuts: a shot is a camera on the scene, so a thing keeps its
 * size against the others, its side, and its look from one shot to the next unless its state
 * changes on purpose; a declared carry (shot.carry, or the storyboard line's) is verified the same
 * way and lands on its declared box. `cuts`: [{ k (the incoming shot's index), at (s), before,
 * after, carry: { id, box } | string | null }], where before/after are { shot, things: { id: { box:
 * [x0, y0, x1, y1] (uncropped, screen px), hue: hueFamilies(), critter?, lensed? (its box shape moves
 * with the camera), screen? (laid on a lens picture: carries only), state? } } }
 * measured on the last video frame before the cut and the first after it. Problem strings.
 */
export function shotContinuityProblems(cuts) {
  const { out, say } = once();
  for (const cut of cuts ?? []) {
    const { k, before, after } = cut;
    if (!before?.things || !after?.things) continue;
    const [A, B] = [before.shot ?? {}, after.shot ?? {}];
    const where = `shots ${k} and ${k + 1}${at(cut.at)}`;
    // another place, or a planned change of look (world ↔ mechanism), is a new scene
    if ((A.place ?? 'main') !== (B.place ?? 'main') || (A.look ?? null) !== (B.look ?? null)) continue;
    const lens = !!(A.camera || B.camera);
    const ids = Object.keys(before.things).filter((id) => after.things[id]);
    const kept = ids.filter((id) => {
      const [a, b] = [before.things[id], after.things[id]];
      // measurable on both sides: a fair part on screen, and not a box blown up by the near plane
      const fair = (x) => area(x.box) >= 400 && area(clip(x.box)) >= area(x.box) * 0.25 && area(x.box) <= AREA * 4;
      return fair(a) && fair(b) && !a.screen && !b.screen && (a.state ?? null) === (b.state ?? null);
    });
    // one drawing on each side: a name drawn as several copies (three phones fanned out) has no one
    // shape, size or side, so only its colour is compared (2026-12-02)
    const single = kept.filter((id) => (before.things[id].copies ?? 1) === 1 && (after.things[id].copies ?? 1) === 1);
    // size against the others: the camera scales every thing alike (the median), so one that drifts
    // from it was redrawn at another size
    const drift = lens ? SCALE_DRIFT_LENS : SCALE_DRIFT;
    const s = Object.fromEntries(single.map((id) => [id, Math.sqrt(area(after.things[id].box) / area(before.things[id].box))]));
    if (single.length >= 3) {
      const sorted = single.map((id) => s[id]).sort((x, y) => x - y);
      const med = sorted[Math.floor(sorted.length / 2)];
      for (const id of single) {
        const r = s[id] / med;
        if (r > drift || r < 1 / drift) say(`scale:${k}:${id}`, `${where}: ${id} changes size against the rest of the scene (×${r.toFixed(2)} beyond the camera's change): a shot is a camera on one scene; keep its size, or change its state on purpose`);
      }
    } else if (single.length === 2) {
      const r = s[single[0]] / s[single[1]];
      if (r > drift || r < 1 / drift) say(`scale:${k}:${single.join('+')}`, `${where}: ${single[0]} and ${single[1]} change size against each other (×${r.toFixed(2)}): a shot is a camera on one scene; keep their sizes`);
    }
    // side: two things keep their left and right, unless the camera goes round to the other side
    const [ba, bb] = [bearing(A), bearing(B)];
    const turned = ba !== null && bb !== null && Math.abs(((ba - bb + 540) % 360) - 180) > SIDE_TURN;
    const reverse = /^(reverse|ots|over-the-shoulder)$/i.test(String(A.kind ?? '')) || /^(reverse|ots|over-the-shoulder)$/i.test(String(B.kind ?? ''));
    if (!turned && !reverse) {
      const cx = (b) => (b[0] + b[2]) / 2;
      const apart = (p, q) => Math.abs(cx(p) - cx(q)) > ((p[2] - p[0]) + (q[2] - q[0])) / 4;
      for (let i = 0; i < single.length; i++) {
        for (let j = i + 1; j < single.length; j++) {
          const [x, y] = [single[i], single[j]];
          const [ax, ay, bx, by] = [before.things[x].box, before.things[y].box, after.things[x].box, after.things[y].box];
          if (!apart(ax, ay) || !apart(bx, by)) continue;
          if (Math.sign(cx(ax) - cx(ay)) !== Math.sign(cx(bx) - cx(by))) say(`side:${k}:${x}+${y}`, `${where}: ${x} and ${y} swap sides (${x} goes from ${cx(ax) < cx(ay) ? 'left' : 'right'} of ${y} to its ${cx(bx) < cx(by) ? 'left' : 'right'}): keep each thing on its side across a cut`);
        }
      }
    }
    // look: the same thing drawn another way (another shape, another colour)
    for (const id of kept) {
      const [a, b] = [before.things[id], after.things[id]];
      const ra = (a.box[2] - a.box[0]) / Math.max(1, a.box[3] - a.box[1]);
      const rb = (b.box[2] - b.box[0]) / Math.max(1, b.box[3] - b.box[1]);
      const shape = single.includes(id) && !a.critter && !a.lensed && !b.lensed && (ra / rb > ASPECT_DRIFT || rb / ra > ASPECT_DRIFT);
      const colour = lookChanged(a.hue, b.hue);
      if (shape || colour) say(`look:${k}:${id}`, `${where}: ${id} is drawn another way after the cut (${[shape && `its shape goes from ${ra.toFixed(2)} to ${rb.toFixed(2)} wide per tall`, colour && `its colour goes from ${topFamily(a.hue)} to ${topFamily(b.hue)}`].filter(Boolean).join(', ')}): one drawing per thing; change its state on purpose, or keep its look`);
    }
    // a declared carry: verified, never exempt
    const carry = typeof cut.carry === 'string' ? { id: cut.carry, box: null } : cut.carry;
    if (carry?.id) {
      const [a, b] = [before.things[carry.id], after.things[carry.id]];
      if (!a || !b) say(`carry:${k}`, `${where}: the carry ${carry.id} is not drawn on ${!a && !b ? 'either side' : !a ? 'the shot before' : 'the shot after'} of the cut: a carried thing is the same thing on both sides`);
      else {
        const ra = (a.box[2] - a.box[0]) / Math.max(1, a.box[3] - a.box[1]);
        const rb = (b.box[2] - b.box[0]) / Math.max(1, b.box[3] - b.box[1]);
        if ((!a.critter && !a.lensed && !b.lensed && (ra / rb > ASPECT_DRIFT || rb / ra > ASPECT_DRIFT)) || lookChanged(a.hue, b.hue)) say(`carry-look:${k}`, `${where}: the carry ${carry.id} changes its look across the cut: a carried thing keeps its drawing`);
        if (Array.isArray(carry.box)) {
          const want = carry.box;
          const diag = Math.hypot(want[2] - want[0], want[3] - want[1]);
          const off = Math.hypot((b.box[0] + b.box[2]) / 2 - (want[0] + want[2]) / 2, (b.box[1] + b.box[3]) / 2 - (want[1] + want[3]) / 2);
          const sz = Math.sqrt(area(b.box) / Math.max(1, area(want)));
          if (off > Math.max(40, diag * CARRY_LAND) || sz > SCALE_DRIFT || sz < 1 / SCALE_DRIFT) say(`carry-box:${k}`, `${where}: the carry ${carry.id} lands ${Math.round(off)} px from its declared box at ×${sz.toFixed(2)} its size: it lands where the storyboard's carry box says`);
        }
      }
    }
  }
  return out;
}
