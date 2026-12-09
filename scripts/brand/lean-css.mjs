#!/usr/bin/env node
/**
 * Lean CSS for a migrated page (planning/Design System/DECISIONS.md, "Same or faster").
 *
 * Old hub screens import whole shared stylesheets (reels.css, social-hub.css, …) and use a sliver of each.
 * This walks every source file a page can render (its import graph), collects every class name those files
 * can produce (string literals, plus `prefix-${…}` template prefixes), and keeps only the CSS rules whose
 * classes all appear, in their original order. Selectors with no class (element or :root rules) are kept.
 *
 *   node scripts/brand/lean-css.mjs --out <file.css> --root <entry.tsx> [--root …] -- <a.css> <b.css> …
 *
 * The output is a normal source file: commit it, edit it by hand afterwards, and shrink it as parts move to
 * components/ui. Re-run only to rebuild it from the old files.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const sep = args.indexOf('--');
const opts = args.slice(0, sep);
const cssFiles = args.slice(sep + 1);
const out = opts[opts.indexOf('--out') + 1];
const roots = opts.flatMap((a, i) => (a === '--root' ? [opts[i + 1]] : []));
if (sep < 0 || !out || roots.length === 0 || cssFiles.length === 0) {
  console.error('usage: lean-css.mjs --out <file.css> --root <entry> [--root …] -- <css…>');
  process.exit(2);
}

function resolve(from, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of ['', '.tsx', '.ts', '/index.tsx', '/index.ts']) {
    const f = base + ext;
    if (existsSync(f) && /\.(tsx?|mjs|js)$/.test(f)) return f;
  }
  return null;
}

// 1. Every source file the page can render.
const files = new Set();
const queue = roots.map((r) => path.join(ROOT, r));
while (queue.length) {
  const f = queue.pop();
  if (files.has(f)) continue;
  files.add(f);
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const next = resolve(f, m[1] ?? m[2]);
    if (next && !files.has(next)) queue.push(next);
  }
}

// 2. Every class name they can produce.
const names = new Set();
const prefixes = new Set();
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)) {
    const s = m[1] ?? m[2] ?? m[3] ?? '';
    for (const part of s.split(/\$\{[^}]*\}/)) for (const t of part.split(/\s+/)) if (/^[a-zA-Z_][\w-]*$/.test(t)) names.add(t);
    for (const p of s.matchAll(/([a-zA-Z_][\w-]*-)\$\{/g)) prefixes.add(p[1]);
  }
}
// Quoted strings inside template-string expressions (`x${ok ? '' : ' x--failed'}`) are skipped by the scan above,
// which reads a template literal whole: read every single- and double-quoted string once more.
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) for (const t of (m[1] ?? m[2] ?? '').split(/\s+/)) if (/^[a-zA-Z_][\w-]*$/.test(t)) names.add(t);
}
const used = (cls) => names.has(cls) || [...prefixes].some((p) => cls.startsWith(p));

// 3. Keep the rules those classes can match, in order.
const sheet = postcss.root();
let before = 0;
for (const file of cssFiles) {
  const text = readFileSync(path.join(ROOT, file), 'utf8');
  before += text.length;
  const css = postcss.parse(text, { from: file });
  css.walkRules((rule) => {
    if (rule.parent?.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
    const keep = rule.selectors.filter((sel) => [...sel.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].every((c) => used(c[1])));
    if (keep.length === 0) rule.remove();
    else if (keep.length !== rule.selectors.length) rule.selectors = keep;
  });
  css.walkAtRules((at) => { if (!/keyframes$/i.test(at.name) && at.nodes && at.nodes.length === 0) at.remove(); });
  css.prepend(postcss.comment({ text: ` ---- from ${file} ---- ` }));
  sheet.append(css.nodes);
}
// Keyframes nothing animates any more go too.
const body = sheet.toString();
sheet.walkAtRules(/keyframes$/i, (at) => {
  const n = at.params.trim();
  if (!new RegExp(`animation[^;]*\\b${n.replace(/[-]/g, '\\-')}\\b`).test(body)) at.remove();
});

const header = `/* Lean styles for ${roots.join(', ')}: only the rules from the old stylesheets that the page can use.
   Built by scripts/brand/lean-css.mjs from ${cssFiles.join(', ')}; edit by hand from here on and shrink it as parts move to
   components/ui. The design-system look on top is in type-page.css. Not on the brand guard yet: old colours remain here,
   overridden by tokens in type-page.css. */\n`;
writeFileSync(path.join(ROOT, out), header + sheet.toString().replace(/\n{3,}/g, '\n\n') + '\n');
console.log(`${files.size} source files, ${names.size} names, ${prefixes.size} prefixes; ${(before / 1024).toFixed(1)} KB → ${(readFileSync(path.join(ROOT, out)).length / 1024).toFixed(1)} KB raw`);
