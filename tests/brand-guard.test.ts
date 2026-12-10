/**
 * Design-system guard rails (brand/style.md). Offline and fast.
 * 1. Guarded UI files use tokens, never raw colours.
 * 2. Every token variable the hub CSS reads exists in brand/tokens.css.
 * Add each hub file to brand/guarded.txt as it moves onto the design system.
 */
import { strict as assert } from 'node:assert';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

function guardedFiles(): string[] {
  const parts = readdirSync(join(ROOT, 'components/ui')).filter((f) => f.endsWith('.tsx')).map((f) => `components/ui/${f}`);
  const listed = read('brand/guarded.txt').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  return [...parts, ...listed];
}

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

test('guarded UI files use tokens, not raw colours', () => {
  const bad: string[] = [];
  for (const f of guardedFiles()) {
    assert.ok(existsSync(join(ROOT, f)), `brand/guarded.txt lists a missing file: ${f}`);
    read(f).split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$|\/\*.*?\*\//g, '');
      if (RAW_COLOUR.test(code)) bad.push(`${f}:${i + 1}  ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(bad, [], `Raw colours in guarded files; use brand tokens (cssVar / var(--hx-…)) instead:\n${bad.join('\n')}`);
});

test('hub CSS reads only tokens that exist', () => {
  const defined = new Set([...read('brand/tokens.css').matchAll(/(--hx-[a-z0-9-]+):/g)].map((m) => m[1]));
  const groups = /^--hx-(color|type|chart|font|tracking|size|weight|space|radius|shadow|glow|motion|media)-/;
  const css = ['components/ui/hx.css', ...readdirSync(join(ROOT, 'app/design')).filter((f) => f.endsWith('.css')).map((f) => `app/design/${f}`), ...guardedFiles().filter((f) => f.endsWith('.css'))];
  const missing = new Set<string>();
  for (const f of css) for (const m of read(f).matchAll(/var\((--hx-[a-z0-9-]+)/g)) if (groups.test(m[1]) && !defined.has(m[1])) missing.add(`${f}: ${m[1]}`);
  assert.deepEqual([...missing], []);
});
