// How a picture fills a slot in a scene hook (Lucas, 2026-12-18: "the images have logic for how to intelligently place
// them or format them so that it is optimized for what the viewer is looking at"). One rule set for every scene.
//
// The slot says what the viewer is looking at: its size on screen, its shape, and what it is (a screen showing a shot, a
// print lying on a table, a card on a board, a nameplate). The picture's own metadata (kind, faces, focus, sharp width,
// cut-out mask, brightness) says what it holds. From both, `fitRecipe` decides:
//   - a face photo:    a cover crop on the right face, zoomed so the face reads at the slot's size (tighter in a small
//                      slot, more room in a big one), eyes on the upper third, never zoomed past the picture's sharpness;
//   - a group photo:   every face in frame when they fit, else the named or biggest face;
//   - a scene photo:   cover on its focus; when its shape is far from the slot's (a panorama in a portrait slot), the
//                      whole picture contained over a blurred, darkened copy of itself, so nothing important is cut;
//   - a soft picture:  shown smaller (contained over its blur) rather than stretched into mush;
//   - a cut-out:       whole, standing on the slot's bottom edge, with headroom;
//   - a logo:          whole, never cropped or graded, sized by its own shape (a wide wordmark spans the slot, a square
//                      mark sits smaller), on a ground it reads on (its own colour when opaque, light or dark otherwise);
//   - a headline:      its top (the headline itself) when the shapes are close, else whole over its blur;
// and a light match: a photo's brightness is pulled toward the scene's (a bright studio shot in a dark room is dimmed,
// a dark one lifted), so it looks lit by the place, not pasted on it.
//
// `assignSlots` gives interchangeable slots (a wall of racks, prints on a table) the pictures whose shapes suit them.
// Pure, except `drawFit`, which paints a recipe on a canvas.

import { clamp } from '../plan.js';

export const EYE_LINE = 0.4;
const isLogo = (m) => m?.kind === 'logo' || (m?.flags ?? []).includes('logo');
// a headline, or any picture that is mostly words: its sides are never cut off
const isHeadline = (m) => m?.kind === 'headline' || (m?.flags ?? []).includes('text_heavy');
const isCutout = (m) => !!m?.regions?.cut || (m?.flags ?? []).includes('cutout');

/** The picture's faces, trusted first, as fractions of the picture. */
export function facesOf(m) {
  const fs = m?.regions?.faces?.length ? m.regions.faces : m?.face ? [m.face] : [];
  return fs.filter((f) => f && f.w > 0 && f.h > 0 && f.trusted !== false);
}

/**
 * The face that matters: the one named `person`, else the biggest.
 * @param {any} m
 * @param {string | null} [person]
 */
export function mainFace(m, person = null) {
  const fs = facesOf(m);
  if (!fs.length) return null;
  // whole words only: "Altman" finds "Sam Altman", but a one-letter name never matches inside another
  const words = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const want = person ? words(person) : [];
  const named = want.length ? fs.find((f) => f.name && words(f.name).some((w) => want.includes(w))) : null;
  return named ?? [...fs].sort((a, b) => b.w * b.h - a.w * a.h)[0];
}

const union = (fs) => {
  const x = Math.min(...fs.map((f) => f.x));
  const y = Math.min(...fs.map((f) => f.y));
  return { x, y, w: Math.max(...fs.map((f) => f.x + f.w)) - x, h: Math.max(...fs.map((f) => f.y + f.h)) - y };
};

/** True when the logo has see-through parts (its mask has empty cells), so it needs a ground. */
export function hasAlpha(m) {
  const cells = m?.regions?.shape?.cells;
  return typeof cells === 'string' ? cells.includes('0') : false;
}

/**
 * The draw recipe for picture `m` in a slot.
 *   slot: { w, h }        the slot in canvas px (its on-screen size; for a slot drawn flat and then warped, pass the size it
 *                         shows at)
 *         role            'screen' | 'print' | 'card' | 'plate' (default 'screen'): how close the viewer reads it
 *         light           the scene's light on the slot, 0 (dark room) to 1 (bright) (default 0.5)
 *         person          the name the beat speaks, to pick that face
 *         img             { w, h } of the file actually drawn, when known: if its shape differs from the inventory's (a
 *                         made cut-out saved as its opaque source), the inventory's face and focus boxes belong to another
 *                         crop and are ignored
 * Returns { mode: 'cover' | 'contain' | 'blurfill' | 'logo' | 'cutout', crop, dest, ground, filter, why }:
 *   crop  the part of the picture drawn, fractions { x, y, w, h };
 *   dest  where it lands inside the slot, fractions { x, y, w, h };
 *   ground a fill under it ('blur' = the picture itself blurred and darkened, or a colour, or null);
 *   filter a CSS canvas filter for the light match ('none' for logos).
 */
export function fitRecipe(m0, slot) {
  let m = m0;
  if (slot.img?.w && slot.img?.h && m0?.width && m0?.height && Math.abs((slot.img.w / slot.img.h) / (m0.width / m0.height) - 1) > 0.05) {
    m = { ...m0, width: slot.img.w, height: slot.img.h, face: null, regions: { ...(m0.regions ?? {}), faces: [], focus: null, cut: null, sharp_width_px: slot.img.w } };
  }
  const sw = Math.max(1, slot.w);
  const sh = Math.max(1, slot.h);
  const role = slot.role ?? 'screen';
  const light = clamp(slot.light ?? 0.5, 0, 1);
  const iw = m?.width || 1;
  const ih = m?.height || 1;
  const ia = iw / ih;
  const sa = sw / sh;
  const full = { x: 0, y: 0, w: 1, h: 1 };
  const containDest = (a, k = 1) => {
    const w = a > sa ? k : (k * a) / sa;
    const h = a > sa ? (k * sa) / a : k;
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  };

  // A logo: whole, sized by its shape, on a ground it reads on.
  if (isLogo(m)) {
    // a wide wordmark may span most of the slot; a square or tall mark sits smaller so it does not shout
    const k = ia > 2.2 ? 0.84 : ia > 1.2 ? 0.74 : 0.6;
    const b = m?.regions?.brightness;
    const ground = hasAlpha(m) ? (Number.isFinite(b) && b > 0.7 ? '#0b0b0b' : '#f4f1ea') : 'blur';
    return { mode: 'logo', crop: full, dest: containDest(ia, k), ground, filter: 'none', why: `logo ${ia.toFixed(2)}:1 at ${k}` };
  }

  // The light match: pull the picture's brightness toward the room's (never for logos).
  const b = m?.regions?.brightness;
  const target = 0.32 + 0.3 * light;
  const lift = Number.isFinite(b) && b > 0.02 ? clamp(Math.pow(target / b, 0.5), 0.72, 1.3) : 1;
  const filter = Math.abs(lift - 1) < 0.03 ? 'none' : `brightness(${lift.toFixed(2)})`;

  // A headline: the headline itself (its top) when the shapes are close, else whole.
  if (isHeadline(m)) {
    if (ia / sa < 1.6 && sa / ia < 1.6) {
      const cw = Math.min(1, (sa / ia));
      const ch = Math.min(1, ia / sa);
      return { mode: 'cover', crop: { x: (1 - cw) / 2, y: 0, w: cw, h: ch }, dest: full, ground: null, filter, why: 'headline top' };
    }
    return { mode: 'blurfill', crop: full, dest: containDest(ia, 0.94), ground: 'blur', filter, why: 'headline whole' };
  }

  // A cut-out: whole, standing on the slot's floor, headroom above.
  if (isCutout(m)) {
    const k = 0.92;
    const d = containDest(ia, k);
    return { mode: 'cutout', crop: full, dest: { ...d, y: 1 - d.h }, ground: 'blur', filter, why: 'cut-out on the floor' };
  }

  // How sharp the picture is on screen: the source pixels behind each screen pixel at the widest crop.
  const sharpW = m?.regions?.sharp_width_px ?? iw;
  const coverW = Math.min(1, (ih * sa) / iw); // the widest cover crop's width, fraction of the picture
  const srcPx = sharpW * coverW;
  const tooSoft = srcPx < sw * 0.42;
  const shapeFar = ia / sa > 2.1 || sa / ia > 2.1;

  const faces = facesOf(m);
  const main = mainFace(m, slot.person);
  if (!faces.length && (tooSoft || shapeFar)) {
    return { mode: 'blurfill', crop: full, dest: containDest(ia, tooSoft ? 0.8 : 0.96), ground: 'blur', filter, why: tooSoft ? 'soft: shown smaller' : 'shape far from the slot: whole' };
  }

  // The crop: cover, zoomed so the subject reads at this slot's size.
  const coverH = Math.min(1, (iw / sa) / ih); // the widest cover crop's height, fraction of the picture
  let zoom = 1;
  let focus = m?.regions?.focus ? [m.regions.focus.x + m.regions.focus.w / 2, m.regions.focus.y + m.regions.focus.h / 2] : [0.5, 0.5];
  let place = [0.5, 0.5];
  let why = 'cover on focus';
  if (main) {
    // Several faces that fit together stay together; else the one that matters.
    const group = faces.length > 1 ? union(faces) : null;
    const subj = group && group.w < coverW * 0.92 && group.h < coverH * 0.8 ? group : main;
    // How big the face should read: a small slot (a far screen, a print) wants it close, a big one wants the room around.
    const onScreen = sh; // the slot's height in canvas px
    const want = subj === group ? 0.5 : role === 'print' || role === 'card' ? (onScreen < 420 ? 0.42 : 0.3) : onScreen < 420 ? 0.46 : onScreen < 900 ? 0.34 : 0.26;
    const now = subj.h / coverH; // the subject's height in the widest crop, fraction of the slot
    // never zoom past the picture's sharpness (0.55 source px per screen px), nor past 3×
    const maxZ = clamp(srcPx / (sw * 0.55), 1, 3);
    zoom = clamp(want / Math.max(0.01, now), 1, maxZ);
    focus = [subj.x + subj.w / 2, subj.y + subj.h / 2];
    place = [0.5, subj === group ? 0.45 : EYE_LINE + (subj.h / coverH) * zoom * 0.08];
    why = `${subj === group ? `${faces.length} faces together` : `face${slot.person ? ` (${slot.person})` : ''}`} at ${Math.round(want * 100)}% of the slot, zoom ${zoom.toFixed(2)}`;
    if (tooSoft && zoom <= 1.01 && shapeFar) return { mode: 'blurfill', crop: full, dest: containDest(ia, 0.82), ground: 'blur', filter, why: 'soft face photo: whole, smaller' };
  }
  const cw = coverW / zoom;
  const ch = coverH / zoom;
  const x = clamp(focus[0] - place[0] * cw, 0, 1 - cw);
  const y = clamp(focus[1] - place[1] * ch, 0, 1 - ch);
  return { mode: 'cover', crop: { x, y, w: cw, h: ch }, dest: full, ground: null, filter, why };
}

/**
 * Give each picture the slot whose shape and size suit it best (interchangeable slots only: a wall of racks, prints on a
 * table). medias: inventory entries in beat order; slots: { w, h, faceFirst? }. Returns slot indices, one per picture, all
 * different while slots last. Cost: shape mismatch, plus a face in a tiny slot. Pure.
 */
export function assignSlots(medias, slots) {
  const cost = (m, s) => {
    const ia = (m?.width || 1) / (m?.height || 1);
    const sa = s.w / s.h;
    let c = Math.abs(Math.log(isLogo(m) ? Math.max(ia, 1) / Math.max(sa, 1) : ia / sa));
    if (facesOf(m).length && s.h < 260) c += 0.6;
    if (isLogo(m) && s.faceFirst) c += 0.4;
    return c;
  };
  const n = medias.length;
  if (n <= 6 && slots.length <= 8) {
    let best = null;
    let bestC = Infinity;
    const used = new Array(slots.length).fill(false);
    const pick = [];
    const go = (i, c) => {
      if (c >= bestC) return;
      if (i === n) { bestC = c; best = [...pick]; return; }
      let any = false;
      for (let j = 0; j < slots.length; j++) {
        if (used[j]) continue;
        any = true;
        used[j] = true; pick.push(j);
        go(i + 1, c + cost(medias[i], slots[j]));
        used[j] = false; pick.pop();
      }
      if (!any) { pick.push(i % slots.length); go(i + 1, c); pick.pop(); }
    };
    go(0, 0);
    return best ?? medias.map((_, i) => i % slots.length);
  }
  // greedy for big sets
  const free = new Set(slots.map((_, j) => j));
  return medias.map((m, i) => {
    if (!free.size) return i % slots.length;
    let bj = -1;
    let bc = Infinity;
    for (const j of free) { const c = cost(m, slots[j]); if (c < bc) { bc = c; bj = j; } }
    free.delete(bj);
    return bj;
  });
}

/** Paint recipe `r` for image `im` into the slot (x, y, w, h) on canvas `c`. Clips to the slot. `o.alpha`, `o.extra` (a
 * filter added after the light match, e.g. the scene's grade; skipped for logos), `o.ground` (overrides the ground). */
export function drawFit(c, im, r, x, y, w, h, o = {}) {
  if (!im || !r) return;
  const iw = im.naturalWidth || im.width;
  const ih = im.naturalHeight || im.height;
  const alpha = o.alpha ?? 1;
  const logo = r.mode === 'logo';
  const ground = o.ground !== undefined ? o.ground : r.ground;
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha = alpha;
  if (ground === 'blur') {
    // the picture itself, covering, blurred and darkened: its own colours around it, no black bars
    const sa = w / h;
    const ia = iw / ih;
    const cw = ia > sa ? (ih * sa) / iw : 1;
    const ch = ia > sa ? 1 : iw / sa / ih;
    c.filter = `blur(${Math.round(Math.max(w, h) * 0.04)}px) brightness(${logo ? 0.55 : 0.45}) saturate(0.8)`;
    c.drawImage(im, ((1 - cw) / 2) * iw, ((1 - ch) / 2) * ih, cw * iw, ch * ih, x - w * 0.05, y - h * 0.05, w * 1.1, h * 1.1);
  } else if (ground) {
    c.filter = 'none';
    c.fillStyle = ground;
    c.fillRect(x, y, w, h);
  }
  const extra = logo ? '' : (o.extra ?? '');
  const f = `${r.filter && r.filter !== 'none' ? r.filter : ''} ${extra}`.trim();
  c.filter = f || 'none';
  const { crop: k, dest: d } = r;
  c.drawImage(im, k.x * iw, k.y * ih, k.w * iw, k.h * ih, x + d.x * w, y + d.y * h, d.w * w, d.h * h);
  c.filter = 'none';
  c.restore();
}
