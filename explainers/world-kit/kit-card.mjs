// The builders' card, GENERATED from the kit's source and, for frame builders, the job's world.js (render
// cost lever 1, planning/Explainer Reels/render-cost-study.md): the answers builders looked up turn after
// turn, in every reel. Never written by hand, so it cannot drift from the kit or the world.
//
//   node kit-card.mjs [--world <world.js>]      → prints the card (markdown) on stdout
//   import { kitCard, worldDigest } from './kit-card.mjs'
//
// Three parts: the signature line of each kit name builders grepped most (CARD_NAMES), every number a
// build check holds work to (found in the kit's *Problems functions), and a digest of the world's exports
// (its places, cast, poses, views, states: whatever world.js exports, with its keys or items).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { clip, docBefore, gist, parens, REFERENCE_MODULES, squash } from './kit-reference.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The kit names builders grepped in at least two of four reels (render-cost-study.md § 4, transcripts
 * of 2026-11-29/30; plain words such as `scene` or `frame` left out). Each must be a kit export
 * (tests/explainers-builder-card.test.ts); the lines themselves come from source.
 */
export const CARD_NAMES = ['frontRoom', 'frontCamera', 'room', 'setBuilder', 'identity', 'conceptChip', 'conceptNode', 'connector', 'readout', 'textBox', 'placeText', 'glassGround', 'route', 'shotFrame', 'lensOnto', 'carry', 'SUBJECT_AT', 'faceArt', 'critterAt', 'actAt', 'propOf', 'VIEWS', 'REACH_CM', 'object', 'worldObject', 'propFrom', 'tonesOf', 'softShape', 'handwrite', 'underlay', 'setBriefProblems', 'setProblems', 'reachProblems'];

const EXPORT_RE = /^export\s+(?:async\s+)?(function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;

/** The balanced {...} starting at i (a function body), or ''. */
function braces(src, i) {
  let d = 0;
  for (let k = i; k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1);
  }
  return '';
}

/** A short value: a number as is, a flat table of numbers as `{ k: v, … }`, anything else null. */
function limitValue(v) {
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const entries = Object.entries(v);
    if (entries.length && entries.length <= 8 && entries.every(([, x]) => typeof x === 'number')) return `{ ${entries.map(([k, x]) => `${k}: ${Math.round(x * 1000) / 1000}`).join(', ')} }`;
  }
  return null;
}

/** The card's kit part: { markdown, names: the CARD_NAMES it found }. */
export async function kitCard({ dir = HERE } = {}) {
  const want = new Set(CARD_NAMES);
  const sigs = new Map();
  for (const file of REFERENCE_MODULES) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    let mod = {};
    try {
      mod = await import(pathToFileURL(full).href);
    } catch {
      mod = {};
    }
    for (const m of src.matchAll(EXPORT_RE)) {
      const [, kind, name] = m;
      if (!want.has(name) || sigs.has(name)) continue;
      let sig = '';
      if (kind.startsWith('function')) sig = squash(parens(src, src.indexOf('(', m.index)));
      else {
        const arrow = src.slice(m.index, m.index + 400).match(/=\s*(?:async\s+)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/);
        if (arrow && typeof mod[name] === 'function') sig = squash(arrow[1].startsWith('(') ? arrow[1] : `(${arrow[1]})`);
      }
      const val = sig ? null : limitValue(mod[name]) ?? (Array.isArray(mod[name]) ? `[${clip(mod[name].map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', '), 160)}]` : null);
      const doc = gist(docBefore(src, m.index));
      sigs.set(name, `- \`${name}${sig ? clip(sig, 260) : ''}\`${val ? ` = ${val}` : ''} (${file})${doc ? ` — ${doc}` : ''}`);
    }
  }

  // every number a *Problems function reads: exported constants (their live value) and module constants (their literal)
  const limits = [];
  const seen = new Set();
  const files = fs.readdirSync(dir).filter((f) => /\.m?js$/.test(f) && f !== 'kit-card.mjs' && f !== 'kit-reference.mjs').sort();
  for (const file of files) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    const bodies = [];
    for (const m of src.matchAll(/function\s+([A-Za-z_$][\w$]*Problems)\s*\(/g)) {
      const close = parens(src, m.index + m[0].length - 1);
      bodies.push([m[1], braces(src, src.indexOf('{', m.index + m[0].length - 1 + close.length))]);
    }
    if (!bodies.length) continue;
    const consts = new Map();
    for (const m of src.matchAll(/^const\s+([A-Z][A-Z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?)\s*;/gm)) consts.set(m[1], m[2]);
    const exported = [...src.matchAll(/^export\s+const\s+([A-Z][A-Z0-9_]+)\b/gm)].map((m) => m[1]);
    let mod = null;
    if (exported.length && file.endsWith('.js')) {
      try {
        mod = await import(pathToFileURL(path.join(dir, file)).href);
      } catch {
        mod = null;
      }
    }
    for (const name of [...exported, ...consts.keys()]) {
      const key = `${file}:${name}`;
      if (seen.has(key)) continue;
      const users = bodies.filter(([, body]) => new RegExp(`\\b${name}\\b`).test(body)).map(([fn]) => fn);
      if (!users.length) continue;
      const value = consts.has(name) ? consts.get(name) : limitValue(mod?.[name]);
      if (value === null || value === undefined) continue;
      seen.add(key);
      limits.push(`- \`${name}\` = ${value} (${file}: ${[...new Set(users)].slice(0, 3).join(', ')})`);
    }
  }

  const names = CARD_NAMES.filter((n) => sigs.has(n));
  const markdown = [
    '### Kit names builders look up most (signature, module, what it is)',
    ...names.map((n) => sigs.get(n)),
    '',
    '### Check limits (every number the build checks hold your work to, and the check that reads it)',
    ...limits,
  ].join('\n');
  return { markdown, names };
}

/** A one-line summary of a world export's value: a function's parameters, a table's keys (one level in), a list's items. */
function digestValue(name, v, src) {
  if (typeof v === 'function') {
    const at = src.search(new RegExp(`^export\\s+(?:async\\s+)?(?:function\\*?\\s+${name}\\b|const\\s+${name}\\s*=)`, 'm'));
    const open = at < 0 ? -1 : src.indexOf('(', at);
    return at < 0 || open < 0 ? '()' : clip(squash(parens(src, open)), 160);
  }
  // a nested value: its short fields with their values (a place, a name, a small vector), the rest by key
  const field = ([k, x]) =>
    typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean'
      ? `${k}: ${clip(String(x), 30)}`
      : Array.isArray(x) && x.length <= 4 && x.every((n) => typeof n === 'number')
        ? `${k}: [${x.map((n) => Math.round(n * 10) / 10).join(', ')}]`
        : k;
  const short = (x) => {
    if (x === null || x === undefined) return String(x);
    if (typeof x === 'function') return 'fn';
    if (Array.isArray(x)) return `[${x.length}]`;
    if (typeof x === 'object') return `{ ${Object.entries(x).map(field).join(', ')} }`;
    return JSON.stringify(x);
  };
  if (Array.isArray(v)) return ` = [${clip(v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? short(x) : typeof x === 'string' ? x : JSON.stringify(x))).join('; '), 400)}]`;
  if (v && typeof v === 'object') return ` = { ${clip(Object.entries(v).map(([k, x]) => (x && typeof x === 'object' && !Array.isArray(x) ? `${k}: ${short(x)}` : field([k, x]))).join('; '), 500)} }`;
  return ` = ${clip(JSON.stringify(v) ?? String(v), 120)}`;
}

/**
 * The objects the world draws for the isometric camera and flat frames (assets/world/new-props.js NEW_PROPS), one
 * line each: frame builders take these from there, never draw them again (frame.md § New objects). Empty or
 * unreadable: nothing.
 */
async function worldProps(file) {
  if (!fs.existsSync(file)) return [];
  try {
    const mod = await import(`${pathToFileURL(path.resolve(file)).href}?t=${fs.statSync(file).mtimeMs}`);
    const props = Object.entries(mod.NEW_PROPS ?? {});
    if (!props.length) return [];
    return ['', "### The world's objects (assets/world/new-props.js NEW_PROPS: draw them with `propFrom`, never again)", ...props.map(([name, p]) => `- \`${name}\`: ${clip(squash(String(p?.is ?? '')), 90)}${Array.isArray(p?.states) ? ` (states: ${p.states.join(', ')})` : ''}`)];
  } catch {
    return [];
  }
}

/** The world's exports, one line each, in source order: the card's world part (frame builders). */
export async function worldDigest(file) {
  const src = fs.readFileSync(file, 'utf8');
  const mod = await import(`${pathToFileURL(path.resolve(file)).href}?t=${fs.statSync(file).mtimeMs}`);
  const order = [...src.matchAll(EXPORT_RE)].map((m) => m[2]);
  for (const r of src.matchAll(/^export\s*\{([^}]+)\}/gm)) for (const part of r[1].split(',')) order.push(part.trim().split(/\s+as\s+/).pop());
  const names = [...new Set([...order, ...Object.keys(mod)])].filter((n) => n && n in mod && n !== 'default');
  return [
    '### The world as built (assets/world/world.js exports; its source is the authority)',
    ...names.map((n) => `- \`${n}\`${digestValue(n, mod[n], src)}`),
    ...(await worldProps(path.join(path.dirname(file), 'new-props.js'))),
  ].join('\n');
}

// run as a script (through a linked kit too: compared by real path)
const realArg = (() => {
  try {
    return pathToFileURL(fs.realpathSync(process.argv[1] ?? '')).href;
  } catch {
    return '';
  }
})();
if (import.meta.url === realArg) {
  const at = process.argv.indexOf('--world');
  const parts = [(await kitCard()).markdown];
  if (at > 0 && process.argv[at + 1] && fs.existsSync(process.argv[at + 1])) parts.push(await worldDigest(process.argv[at + 1]));
  process.stdout.write(`${parts.join('\n\n')}\n`);
}
