/**
 * Builds brand/tokens.css and brand/tokens.ts from brand/tokens.json.
 *   npm run brand:tokens          write both files
 *   npm run brand:tokens -- --check   exit 1 if either file is out of date
 * The CSS custom properties are scoped to `.hx`, so a page opts in to the
 * new design system by wrapping itself in that class. Nothing else changes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'brand', 'tokens.json');
const CSS = join(ROOT, 'brand', 'tokens.css');
const TS = join(ROOT, 'brand', 'tokens.ts');

type Group = Record<string, string>;
type Tokens = { $meta: Record<string, string> } & Record<string, Group>;

export function buildCss(tokens: Tokens): string {
  const lines: string[] = [];
  for (const [group, values] of Object.entries(tokens)) {
    if (group.startsWith('$')) continue;
    lines.push(`  /* ${group} */`);
    for (const [key, value] of Object.entries(values)) {
      lines.push(`  --hx-${group}-${key.replace(/_/g, '-')}: ${value};`);
    }
  }
  return [
    '/* GENERATED from brand/tokens.json by scripts/brand/build-tokens.ts. Do not edit by hand. */',
    `/* ${tokens.$meta.name} · ${tokens.$meta.direction} · v${tokens.$meta.version} */`,
    '.hx {',
    ...lines,
    '}',
    '',
  ].join('\n');
}

export function buildTs(tokens: Tokens): string {
  const body = Object.fromEntries(Object.entries(tokens).filter(([k]) => !k.startsWith('$')));
  return [
    '/* GENERATED from brand/tokens.json by scripts/brand/build-tokens.ts. Do not edit by hand. */',
    `export const tokens = ${JSON.stringify(body, null, 2)} as const;`,
    '',
    '/** The CSS variable for a token, e.g. cssVar("color", "orange") → "var(--hx-color-orange)". */',
    'export function cssVar<G extends keyof typeof tokens>(group: G, key: keyof (typeof tokens)[G] & string): string {',
    "  return `var(--hx-${String(group)}-${key.replace(/_/g, '-')})`;",
    '}',
    '',
  ].join('\n');
}

function main(): void {
  const tokens = JSON.parse(readFileSync(SRC, 'utf8')) as Tokens;
  const css = buildCss(tokens);
  const ts = buildTs(tokens);
  if (process.argv.includes('--check')) {
    const stale = [
      readFileSync(CSS, 'utf8') !== css ? 'brand/tokens.css' : null,
      readFileSync(TS, 'utf8') !== ts ? 'brand/tokens.ts' : null,
    ].filter(Boolean);
    if (stale.length) {
      console.error(`Out of date: ${stale.join(', ')}. Run npm run brand:tokens.`);
      process.exit(1);
    }
    console.log('Brand tokens are up to date.');
    return;
  }
  writeFileSync(CSS, css);
  writeFileSync(TS, ts);
  console.log('Wrote brand/tokens.css and brand/tokens.ts.');
}

if (require.main === module) main();
