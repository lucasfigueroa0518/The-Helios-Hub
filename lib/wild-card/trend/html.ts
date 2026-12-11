/**
 * Small helpers shared by the run report and the comparison page: escaping, image paths relative
 * to the run folder, answers in plain words, and one calm stylesheet.
 */
import path from 'node:path';

import { questionCatalog } from './judge/questions';
import type { GateResult } from './types';

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON safe to inline in a <script> block. */
export function inlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
}

/** An image's href from the page in `pageDir`: relative files are relative to the run folder. */
export function imageHref(file: string, runDir: string, pageDir: string = runDir): string {
  const abs = path.isAbsolute(file) ? file : path.join(runDir, file);
  return path.relative(pageDir, abs).split(path.sep).map(encodeURIComponent).join('/');
}

export function usd(v: number): string {
  if (v === 0) return '$0';
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

export function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/** A yes/no probability in plain words. */
export function probabilityWords(p: number): string {
  if (p >= 0.65) return `likely yes (${pct(p)})`;
  if (p > 0.35) return `unsure (${pct(p)})`;
  return `likely no (${pct(p)})`;
}

/** Any answer in plain words, by its question kind. */
export function answerWords(key: string, value: number | string | undefined): string {
  if (value === undefined) return 'not asked';
  if (typeof value === 'string') return value;
  const kind = questionCatalog().get(key)?.kind;
  if (kind === 'score') return `${Math.round(value * 10) / 10} / 10`;
  return probabilityWords(value);
}

export function gateWords(result: GateResult): string {
  return result === 'pass' ? 'passes' : result === 'unsure' ? 'unsure, counts against' : 'fails';
}

export function labelFor(key: string): string {
  return questionCatalog().get(key)?.label ?? key;
}

/** One light theme, system font, one accent colour. */
export const BASE_CSS = `
:root { --bg:#fafaf8; --surface:#ffffff; --ink:#1f2328; --muted:#5f6670; --line:#e4e4df; --accent:#c4581f; --accent-soft:#fbeee6; }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
main { max-width:1100px; margin:0 auto; padding:32px 16px 80px; }
h1 { font-size:26px; margin:0 0 4px; letter-spacing:-0.01em; }
h2 { font-size:19px; margin:44px 0 12px; }
h3 { font-size:16px; margin:0 0 6px; }
p.lede, .muted { color:var(--muted); }
a { color:var(--accent); }
.card { background:var(--surface); border:1px solid var(--line); border-radius:10px; padding:16px; margin:12px 0; }
.row { display:flex; gap:16px; flex-wrap:wrap; }
.thumbs { display:flex; gap:6px; flex-wrap:wrap; margin:8px 0; }
.thumbs img { height:120px; width:auto; border-radius:6px; border:1px solid var(--line); background:#eee; }
.thumb-sm img { height:64px; }
.stat { display:inline-block; margin:0 18px 8px 0; }
.stat b { display:block; font-size:20px; }
.pill { display:inline-block; padding:1px 8px; border-radius:999px; font-size:12px; border:1px solid var(--line); color:var(--muted); }
.pill.on { border-color:var(--accent); color:var(--accent); background:var(--accent-soft); }
table { border-collapse:collapse; width:100%; font-size:14px; }
th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
th { color:var(--muted); font-weight:600; }
details { margin:8px 0; }
summary { cursor:pointer; color:var(--muted); }
dl { display:grid; grid-template-columns:max-content 1fr; gap:4px 14px; margin:8px 0; }
dt { color:var(--muted); }
dd { margin:0; }
.hl { background:var(--accent-soft); }
@media (max-width:640px) { dl { grid-template-columns:1fr; } .thumbs img { height:90px; } }
`;

export function page(title: string, body: string, extraCss = '', script = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${BASE_CSS}${extraCss}</style>
</head>
<body>
<main>
${body}
</main>
${script ? `<script>\n${script}\n</script>` : ''}
</body>
</html>
`;
}
