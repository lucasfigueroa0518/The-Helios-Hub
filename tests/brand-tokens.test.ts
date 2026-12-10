import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { buildCss, buildTs } from '../scripts/brand/build-tokens';

const root = join(__dirname, '..');
const tokens = JSON.parse(readFileSync(join(root, 'brand/tokens.json'), 'utf8'));

test('brand/tokens.css is generated from tokens.json', () => {
  assert.equal(readFileSync(join(root, 'brand/tokens.css'), 'utf8'), buildCss(tokens), 'run npm run brand:tokens');
});

test('brand/tokens.ts is generated from tokens.json', () => {
  assert.equal(readFileSync(join(root, 'brand/tokens.ts'), 'utf8'), buildTs(tokens), 'run npm run brand:tokens');
});

test('the one accent is Helios orange, and the sun glow is the only gradient', () => {
  assert.equal(tokens.color.orange, '#ff5e1a');
  const gradients = Object.entries(tokens as Record<string, Record<string, string>>)
    .flatMap(([group, values]) => (group.startsWith('$') ? [] : Object.entries(values).map(([k, v]) => [`${group}.${k}`, v])))
    .filter(([, v]) => /gradient\(/.test(v))
    .map(([k]) => k);
  assert.deepEqual(gradients, ['glow.sun']);
});

test('sizes are px (the app root is 13px)', () => {
  for (const group of ['size', 'space', 'radius']) {
    for (const [k, v] of Object.entries(tokens[group] as Record<string, string>)) {
      assert.match(v, /^\d+px$/, `${group}.${k}`);
    }
  }
});
