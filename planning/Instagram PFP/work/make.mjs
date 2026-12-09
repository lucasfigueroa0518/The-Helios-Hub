// Draws 5 "critter in the logo" profile pictures over the real Helios logo.
// Run: node "planning/Instagram PFP/work/make.mjs"
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(path.resolve("package.json"));
const sharp = require("sharp");

const DIR = path.resolve("planning/Instagram PFP");
const LOGO = fs.readFileSync(path.resolve("public/dashboards/helios-logo.png")).toString("base64");
const LETTERS = fs.readFileSync(path.join(DIR, "work/letters.png")).toString("base64");

const INK = "#171717", GREEN = "#138510", WHITE = "#FFFFFF";
const f = (x) => (+x.toFixed(1)).toString();

// critter space (200 units, body centre 100,110) -> logo space (1200 px)
const R = (a) => (a * Math.PI) / 180;
function toLogo([x, y], T) {
  const dx = (x - 100) * T.s, dy = (y - 110) * T.s, c = Math.cos(R(T.rot)), s = Math.sin(R(T.rot));
  return [T.x + dx * c - dy * s, T.y + dx * s + dy * c];
}
function toCrit([X, Y], T) {
  const dx = (X - T.x) / T.s, dy = (Y - T.y) / T.s, c = Math.cos(R(-T.rot)), s = Math.sin(R(-T.rot));
  return [100 + dx * c - dy * s, 110 + dx * s + dy * c];
}
const tf = (T) => `translate(${f(T.x)} ${f(T.y)}) rotate(${T.rot}) scale(${T.s}) translate(-100 -110)`;

function arm([sx, sy], [cx, cy], [hx, hy]) {
  return `<path d="M${f(sx)} ${f(sy)} Q${f(cx)} ${f(cy)} ${f(hx)} ${f(hy)}" fill="none" stroke="${INK}" stroke-width="20" stroke-linecap="round"/>` +
    `<circle cx="${f(hx)}" cy="${f(hy)}" r="13" fill="${INK}"/>`;
}
function eye(cx, cy, sc, px, py) {
  const rx = 20 * sc, ry = 24 * sc, r = 11 * sc;
  return `<ellipse cx="${cx}" cy="${cy}" rx="${f(rx)}" ry="${f(ry)}" fill="${WHITE}"/>` +
    `<circle cx="${f(cx + px)}" cy="${f(cy + py)}" r="${f(r)}" fill="${INK}"/>` +
    `<circle cx="${f(cx + px + r * 0.4)}" cy="${f(cy + py - r * 0.42)}" r="${f(r * 0.32)}" fill="${WHITE}"/>`;
}
// o: { pupil:[px,py], es:[l,r], brows:[lLift,rLift]|null, mouth, legs:[{x,y,rot,len}]|null, arms:[[s,c,h],...] }
function body(o) {
  const [px, py] = o.pupil ?? [0, 0];
  const [el, er] = o.es ?? [1, 1];
  let s = "";
  for (const L of o.legs ?? []) {
    s += `<rect x="${L.x}" y="150" width="20" height="${L.len ?? 40}" rx="10" fill="${INK}" transform="rotate(${L.rot ?? 0} ${L.x + 10} 158)"/>`;
  }
  s += `<rect x="26" y="40" width="148" height="136" rx="46" fill="${GREEN}"/>`;
  s += eye(74, 96, el, px, py) + eye(126, 96, er, px, py);
  if (o.brows) {
    const [bl, br] = o.brows;
    s += `<path d="M60 ${66 - bl} Q74 ${60 - bl} 88 ${66 - bl}" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
    s += `<path d="M112 ${66 - br} Q126 ${60 - br} 140 ${66 - br}" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  }
  if (o.mouth) s += o.mouth;
  return s;
}

const CLIP = `<clipPath id="c"><circle cx="600" cy="600" r="579"/></clipPath>`;
const base = `<image href="data:image/png;base64,${LOGO}" x="0" y="0" width="1200" height="1200"/>`;
const letters = `<image href="data:image/png;base64,${LETTERS}" x="0" y="0" width="1200" height="1200"/>`;
const wrap = (inner, defs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="20 20 1160 1160"><defs>${CLIP}${defs}</defs>` +
  `<rect x="0" y="0" width="1200" height="1200" fill="#E93D3A"/><g clip-path="url(#c)">${base}${inner}</g></svg>`;

const smile = (w = 10, d = 6, y = 140) => `<path d="M${100 - w} ${y} Q100 ${y + d} ${100 + w} ${y}" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
const grin = `<path d="M86 134 Q100 154 114 134 Z" fill="${INK}"/>`;

const V = {};

// 1 — peeking over the bottom edge (Kilroy): eyes + fingers on the rim, looking up at the wordmark
{
  const T = { x: 600, y: 1110 - 10 * 2.2, s: 2.2, rot: 0 };
  const rimL = [600 - 190, 600 + Math.sqrt(579 ** 2 - 190 ** 2) - 12];
  const rimR = [600 + 190, 600 + Math.sqrt(579 ** 2 - 190 ** 2) - 12];
  const hL = toCrit(rimL, T), hR = toCrit(rimR, T);
  const g = body({ pupil: [-5, -9], es: [0.95, 1.08], brows: [2, 8] }) +
    arm([36, 118], [20, 130], hL) + arm([164, 118], [180, 130], hR);
  V[1] = { name: "Peeking over the bottom edge", note: "Kilroy-style: eyes and hands over the rim, glancing up at the wordmark.", svg: wrap(`<g transform="${tf(T)}">${g}</g>`) };
}

// 2 — peeking over the wordmark from behind the O; hands curled over the top of the letter
{
  const T = { x: 831, y: 512, s: 2.0, rot: 0 };
  const g = body({ pupil: [-6, 3], es: [1, 1.12], brows: [0, 7] });
  const oL = [762, 548], oR = [900, 548];
  const hL = toCrit(oL, T), hR = toCrit(oR, T);
  const hands = arm([52, 128], [52, 134], hL) + arm([148, 128], [148, 134], hR);
  const defs = `<clipPath id="above"><rect x="0" y="0" width="1200" height="539"/></clipPath>`;
  V[2] = { name: "Peeking over the wordmark", note: "Hides behind the O, fingers curled over the top of the letter, eyeing you.", svg: wrap(`<g clip-path="url(#above)"><g transform="${tf(T)}">${g}</g></g>${letters}<g transform="${tf(T)}">${hands}</g>`, defs) };
}

// 3 — whole body, sitting on the I, legs dangling in the gaps, waving
{
  const T = { x: 668, y: 556 - 66 * 1.85, s: 1.85, rot: -5 };
  const g = body({
    pupil: [-3, 3], es: [1, 1.06], brows: [1, 5], mouth: grin,
    legs: [{ x: 70, rot: 14, len: 70 }, { x: 110, rot: -10, len: 66 }],
  }) + arm([34, 118], [22, 140], [34, 160]) + arm([165, 104], [190, 90], [186, 58]);
  V[3] = { name: "Sitting on the wordmark", note: "Whole body on top of the I, feet dangling between the letters, waving hello.", svg: wrap(`<g transform="${tf(T)}">${g}</g>`) };
}

// 4 — leaning in from behind the right rim, one hand gripping the edge
{
  const T = { x: 1060, y: 400, s: 2.05, rot: -20 };
  const rim = [600 + 579 * Math.cos(R(-37)), 600 + 579 * Math.sin(R(-37))];
  const hR = toCrit([rim[0] - 10, rim[1] + 8], T);
  const g = body({ pupil: [-8, 4], es: [1.1, 0.95], brows: [6, 0], mouth: smile(8, 5) }) +
    arm([150, 60], [160, 40], hR) + arm([36, 116], [14, 112], [6, 92]);
  V[4] = { name: "Leaning in from the side", note: "Pokes in from behind the top-right edge, gripping the rim, peering at the logo.", svg: wrap(`<g transform="${tf(T)}">${g}</g>`) };
}

// 5 — hanging from the bottom of the L, legs kicking
{
  const T = { x: 548, y: 708 + 80 * 1.95, s: 1.95, rot: 6 };
  const hL = toCrit([505, 702], T), hR = toCrit([592, 702], T);
  const g = body({
    pupil: [0, 2], es: [1.08, 1], brows: [6, 3], mouth: grin,
    legs: [{ x: 66, rot: 28, len: 46 }, { x: 114, rot: -6, len: 46 }],
  }) + arm([38, 100], [28, 70], hL) + arm([162, 100], [172, 70], hR);
  V[5] = { name: "Hanging from the wordmark", note: "Dangles from the bottom of the L, legs kicking, grinning at you.", svg: wrap(`${letters}<g transform="${tf(T)}">${g}</g>`) };
}

for (const [k, v] of Object.entries(V)) {
  fs.writeFileSync(path.join(DIR, `work/v${k}.svg`), v.svg);
  await sharp(Buffer.from(v.svg)).png().toFile(path.join(DIR, `pfp-v${k}.png`));
}
fs.writeFileSync(path.join(DIR, "work/meta.json"), JSON.stringify(Object.fromEntries(Object.entries(V).map(([k, v]) => [k, { name: v.name, note: v.note }])), null, 1));
console.log("ok");
