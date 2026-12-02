// The full-run review page (Lucas, 2026-12-01): one sheet per reel with the Lesson, the scenes, the vote and the
// director's script beat by beat, with each frame's picture line. Static. Usage: node review-page.mjs <out.html>
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), 'full-run');
const TERMS = ['machine learning', 'voice mode', 'temperature', 'PageRank', 'tracking pixel', 'tool use', 'activation function', 'phishing'];
const POSTS = { 'machine learning': 2, 'voice mode': 8, temperature: 29, PageRank: 53, 'tracking pixel': 83, 'tool use': 109, 'activation function': 143, phishing: 190 };
const k = (t) => t.replace(/\W+/g, '-');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const read = (d, f) => (fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : null);

function scriptLines(md) {
  const out = []; let cur = null;
  for (const line of (md ?? '').split('\n')) {
    const h = line.match(/^## Line \d+ — (.+?) \(Frame (\d+)\)/);
    if (h) { cur = { label: h[1], frame: Number(h[2]), text: '' }; out.push(cur); continue; }
    if (cur && /^ {4}\S/.test(line)) cur.text += (cur.text ? ' ' : '') + line.trim();
  }
  return out;
}
function sceneLines(md) {
  const out = new Map(); let n = null;
  for (const line of (md ?? '').split('\n')) {
    const h = line.match(/^## Frame (\d+)/); if (h) { n = Number(h[1]); continue; }
    const s = line.match(/^- scene:\s*(.+)$/); if (s && n != null && !out.has(n)) out.set(n, s[1].replace(/^"|"$/g, ''));
  }
  return out;
}
const sheets = [];
for (const term of TERMS) {
  const d = path.join(DIR, k(term));
  if (!fs.existsSync(path.join(d, 'vote.json'))) continue;
  const idea = JSON.parse(read(d, 'lesson.json'));
  const cands = JSON.parse(read(d, 'candidates.json'));
  const vote = JSON.parse(read(d, 'vote.json'));
  const pick = cands.find((c) => c.id === vote.pick);
  const session = read(d, 'session.json') ? JSON.parse(read(d, 'session.json')) : null;
  const lines = scriptLines(read(d, 'SCRIPT.md'));
  const pics = sceneLines(read(d, 'STORYBOARD.md'));
  const candHtml = (c) => {
    const body = c.kind === 'scene' ? `<p>${esc(c.explanation)}</p><p class="turn"><b>The turn:</b> ${esc(c.turn)}</p>` : `<p>${esc(c.explanation)}</p>`;
    const tag = `${c.kind === 'scene' ? 'Real scene' : 'Analogy'}${c.alive ? '' : ' · removed: ' + esc(c.truth_fails.join(', '))} · ${vote.votes[c.id] ?? 0} vote${(vote.votes[c.id] ?? 0) === 1 ? '' : 's'}`;
    return `<details class="cand${c.id === vote.pick ? ' picked' : ''}"${c.id === vote.pick ? ' open' : ''}><summary><span class="nm">${esc(c.name)}</span><span class="tag">${tag}</span></summary>${body}</details>`;
  };
  const beats = lines.map((l) => `<li><div class="beat">${esc(l.label)} · frame ${l.frame}</div><p class="vo">${esc(l.text)}</p>${pics.get(l.frame) ? `<p class="pic">Picture: ${esc(pics.get(l.frame))}</p>` : ''}</li>`).join('');
  sheets.push(`<section class="reel" id="${k(term)}">
<p class="eyebrow">Post ${POSTS[term]} · Level ${idea.assigned.level}: ${esc(idea.assigned.levelName)} · ${esc(idea.assigned.unitName)}</p>
<h2>${esc(term)}</h2>
<dl class="frame"><dt>Lesson</dt><dd>${esc(idea.payload)}</dd><dt>Covers</dt><dd>${esc(idea.topic_scope)}</dd><dt>Best real example</dt><dd>${esc(idea.map_position)}</dd></dl>
<h3>The scene (${pick.kind === 'scene' ? 'real scene' : 'analogy'}, ${vote.votes[vote.pick]} of ${vote.runs} votes)</h3>
<div class="cands">${[pick, ...cands.filter((c) => c.id !== vote.pick)].map(candHtml).join('')}</div>
<h3>The script</h3>
${lines.length ? `<ol class="script">${beats}</ol>` : '<p class="muted">No script was written for this reel.</p>'}
${session ? `<details class="note"><summary>Director's last message · session $${session.usd.toFixed(2)}</summary><p>${esc(session.lastText).replace(/\n/g, '<br>')}</p></details>` : ''}
</section>`);
}
const nav = TERMS.filter((t) => fs.existsSync(path.join(DIR, k(t), 'vote.json'))).map((t) => `<a href="#${k(t)}">${esc(t)}</a>`).join('');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Full Run Scripts</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,650&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap" rel="stylesheet">
<style>
:root { --bg: #f3f5f2; --sheet: #ffffff; --ink: #18211c; --muted: #5d6b63; --rule: #d9e0db; --accent: #d9560b; --accentbg: #fff1e8;
  --display: "Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif; --body: "Source Serif 4", Georgia, serif; --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #111613; --sheet: #182019; --ink: #e6ece8; --muted: #9aa8a0; --rule: #2b362f; --accent: #ff8a4c; --accentbg: #33221a; color-scheme: dark } }
:root[data-theme="dark"] { --bg: #111613; --sheet: #182019; --ink: #e6ece8; --muted: #9aa8a0; --rule: #2b362f; --accent: #ff8a4c; --accentbg: #33221a; color-scheme: dark }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--body); font-size: 16px; line-height: 1.5; }
.wrap { max-width: 780px; margin: 0 auto; padding: 28px max(16px, env(safe-area-inset-right, 0px)) 64px max(16px, env(safe-area-inset-left, 0px)); display: grid; gap: 24px; }
.eyebrow { font-family: var(--mono); font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 0; }
h1 { font-family: var(--display); font-size: clamp(28px, 6vw, 40px); line-height: 1.1; margin: 6px 0 8px; }
.lede { margin: 0; color: var(--muted); max-width: 65ch; }
nav { position: sticky; top: 0; z-index: 5; background: var(--bg); padding: 10px 0; border-bottom: 1px solid var(--rule); display: flex; flex-wrap: wrap; gap: 6px 14px; font-family: var(--mono); font-size: 13px; }
nav a { color: var(--ink); }
.reel { background: var(--sheet); border: 1px solid var(--rule); border-radius: 6px; padding: 20px; display: grid; gap: 12px; min-width: 0; scroll-margin-top: 56px; }
.reel h2 { font-family: var(--display); font-size: 26px; margin: 0; }
.reel h3 { font-family: var(--display); font-size: 17px; margin: 8px 0 0; }
.frame { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; }
.frame dt { font-family: var(--mono); font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); padding-top: 3px; }
.frame dd { margin: 0; }
@media (max-width: 560px) { .frame { grid-template-columns: 1fr; } .frame dd { margin-bottom: 6px; } }
.cands { display: grid; gap: 8px; }
.cand { border: 1px solid var(--rule); border-radius: 6px; padding: 10px 12px; }
.cand.picked { border-color: var(--accent); background: var(--accentbg); }
.cand summary { cursor: pointer; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
.cand .nm { font-family: var(--display); font-weight: 650; }
.cand .tag { font-family: var(--mono); font-size: 12px; color: var(--muted); }
.cand p { margin: 8px 0 0; }
.script { margin: 0; padding: 0; list-style: none; display: grid; gap: 12px; }
.script li { border-left: 3px solid var(--accent); padding-left: 12px; }
.beat { font-family: var(--mono); font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
.vo { margin: 2px 0 0; font-size: 18px; }
.pic { margin: 4px 0 0; font-size: 14px; color: var(--muted); }
.note summary { cursor: pointer; font-family: var(--mono); font-size: 12px; color: var(--muted); }
.note p { font-size: 14px; color: var(--muted); }
.muted { color: var(--muted); }
</style></head><body><main class="wrap">
<header><p class="eyebrow">Explainers lab · syllabus v4 to script</p><h1>Full run: ${TERMS.filter((t) => fs.existsSync(path.join(DIR, k(t), 'SCRIPT.md'))).length} reel scripts</h1>
<p class="lede">Each reel went through the whole new system: syllabus v4, the Lesson, both scene writers, the checks, the best-of-9 picker, then the real director's plan session on the lab instructions. The picked scene is open and outlined; the others are folded with their vote counts. The beat 8 close is added by code later, so it is not shown.</p></header>
<nav>${nav}</nav>
${sheets.join('\n')}
</main></body></html>`;
fs.writeFileSync(process.argv[2], html);
console.log(`wrote ${sheets.length} reels`);
