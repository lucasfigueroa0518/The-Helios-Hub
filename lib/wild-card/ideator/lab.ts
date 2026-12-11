/**
 * The inspiration lab page: one brief per card, each beside the post that inspired it, so Lucas can
 * say whether the brief used its post the right way and, when not, what the right way was.
 * A local page (it shows other pages' posts); reviews save in this browser and export as JSON.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { esc, imageHref, inlineJson } from '@/lib/wild-card/trend/html';

import { hookLine } from './hook';
import type { Idea, IdeatorNight, PoolCard, WorkingFactor } from './types';

/** The last lab's brief for the same card, and Lucas's verdict on it. */
export interface LabPrevious {
  title: string;
  hook: string;
  idea: string;
  verdict?: string;
  note?: string;
}

export interface LabItem {
  /** Review key; defaults to the card's post id (the full-pool run has its own). */
  key?: string;
  card: PoolCard;
  previous?: LabPrevious;
  night: IdeatorNight;
  /** Where the brief came from, e.g. "12-04 night, full pool of 10" or "lab, this card only". */
  origin: string;
}

const fmtNum = (n: number | null | undefined): string => (typeof n === 'number' ? n.toLocaleString('en-US') : '–');
const para = (s: string | null | undefined): string =>
  (s ?? '')
    .split(/\n+/)
    .filter((l) => l.trim())
    .map((l) => `<p>${esc(l)}</p>`)
    .join('');
const list = (items: readonly string[]): string => (items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="muted">none</p>');

function mediaHtml(card: PoolCard, pageDir: string): { slides: string; count: number; thumb: string } {
  const post = card.input.post;
  const runDir = path.resolve(card.runDir);
  const frames = card.input.images?.files ?? [];
  const href = (f: string) => esc(imageHref(f, runDir, pageDir));
  const slides: string[] = [];
  for (const m of post.media ?? []) {
    if (!m.file) continue;
    if (m.kind === 'video') {
      const poster = frames[0] ? ` poster="${href(frames[0])}"` : '';
      slides.push(`<video controls loop playsinline preload="metadata"${poster} src="${href(m.file)}"></video>`);
    } else slides.push(`<img loading="lazy" src="${href(m.file)}" alt="">`);
  }
  if (!slides.length) for (const f of frames) slides.push(`<img loading="lazy" src="${href(f)}" alt="">`);
  const thumb = frames[0] ?? (post.media ?? []).find((m) => m.kind !== 'video' && m.file)?.file;
  return { slides: slides.map((s, i) => `<div class="slide" data-n="${i + 1}">${s}</div>`).join(''), count: slides.length, thumb: thumb ? href(thumb) : '' };
}

const TREATMENT_LABEL: Record<WorkingFactor['treatment'], string> = { keep: 'Keep', translate: 'Translate', leave: 'Leave' };

/**
 * Why the inspiring post works, strongest first: each factor with its treatment, what it does for the
 * viewer, the slide it shows on most (a button that turns the original's carousel to it), the
 * recognized image it rests on and, for a leave, why. Old checkpoints have no factors.
 */
export function factorsHtml(factors: readonly WorkingFactor[] | undefined): string {
  if (!factors?.length) return '<p class="muted">none named</p>';
  return `<ol class="factors">${factors
    .map(
      (f) => `<li class="factor tr-${esc(f.treatment)}"><div class="f-top"><span class="tr">${TREATMENT_LABEL[f.treatment] ?? esc(f.treatment)}</span>${
        f.slide ? `<button type="button" class="slide-link" data-slide="${f.slide}">slide ${f.slide}</button>` : '<span class="muted small">whole post</span>'
      }</div>
<div class="f-what">${esc(f.what)}</div><div class="f-effect muted">${esc(f.effect)}</div>${f.recognized ? `<div class="f-rec">Recognized image: <b>${esc(f.recognized)}</b></div>` : ''}${
        f.treatment === 'leave' && f.whyLeave ? `<div class="f-why">Why we leave it: ${esc(f.whyLeave)}</div>` : ''
      }</li>`,
    )
    .join('')}</ol>`;
}

function ideaBlock(idea: Idea, note: string): string {
  return `<div class="pitch"><div class="pitch-hook">${esc(hookLine(idea.hook))}</div>
<dl><dt>Borrowed trick</dt><dd>${esc(idea.borrowedTrick)}</dd><dt>Why it works</dt><dd>${factorsHtml(idea.factors)}</dd><dt>Says</dt><dd>${esc(idea.says)}</dd><dt>Format</dt><dd>${esc(idea.format)}</dd><dt>Critic</dt><dd>${esc(note)}</dd></dl></div>`;
}

function itemHtml(item: LabItem, i: number, pageDir: string): { html: string; thumb: string } {
  const { card, night } = item;
  const post = card.input.post;
  const c = card.card;
  const m = mediaHtml(card, pageDir);
  const b = night.brief;
  const ideas = night.brainstorm?.ideas ?? [];
  const winner = ideas.find((x) => x.id === night.critic?.winner);
  const others = ideas.filter((x) => x !== winner);
  const rankWhy = (id: string) => night.critic?.ranking.find((r) => r.ideaId === id)?.why;
  const cutWhy = (id: string) => night.critic?.cuts.find((x) => x.ideaId === id);
  const noteFor = (id: string) => {
    const cut = cutWhy(id);
    if (cut) return `Cut (${cut.reason}${cut.rule ? ` ${cut.rule}` : ''}): ${cut.detail}`;
    const pos = (night.critic?.ranking.findIndex((r) => r.ideaId === id) ?? -1) + 1;
    return pos ? `Ranked ${pos}: ${rankWhy(id) ?? ''}` : 'Not ranked';
  };

  const brief = b
    ? `<section class="block brief">
  <div class="eyebrow">The brief · ${esc(b.format)} · ${esc(item.origin)}</div>
  <h2>${esc(b.title)}</h2>
  <div class="hook-label">Hook, every word on the first frame</div>
  <div class="hook">${esc(hookLine(b.hook))}</div>
  <dl class="grid">
    <dt>What it says</dt><dd>${para(b.idea)}</dd>
    <dt>Borrowed trick</dt><dd>${esc(b.borrowedTrick)}</dd>
    <dt>Why the post works</dt><dd>${factorsHtml(b.factors)}</dd>
    <dt>CTA</dt><dd>${esc(b.cta)}</dd>
    ${b.ourClaim ? `<dt>Our claim</dt><dd>${esc(b.ourClaim)}${b.facts[b.proof - 1] ? `<br><span class="muted">Proof: ${esc(b.facts[b.proof - 1].claim)}</span>` : ''}</dd>` : ''}
    ${b.cover ? `<dt>Cover</dt><dd>${esc(b.cover)}</dd>` : ''}
    <dt>Tools</dt><dd>${esc(b.tools.join(', '))}</dd>
  </dl>
  <details><summary>Facts (${b.facts.length} kept, ${b.droppedFacts.length} dropped)</summary>
    <ul>${b.facts.map((f) => `<li>${esc(f.claim)} <a href="${esc(f.sourceUrl)}" target="_blank" rel="noopener">source</a></li>`).join('')}</ul>
    ${b.droppedFacts.length ? `<div class="sub">Dropped</div><ul>${b.droppedFacts.map((f) => `<li>${esc(f.claim)} <span class="muted">(${esc(f.why)})</span></li>`).join('')}</ul>` : ''}
  </details>
  ${b.forTheMaker ? `<details><summary>For the maker</summary>${para(b.forTheMaker)}</details>` : ''}
  ${winner && night.critic ? `<details><summary>Why the critic picked it</summary><p>${esc(night.critic.why)}</p></details>` : ''}
</section>`
    : `<section class="block brief"><div class="eyebrow">No brief stood · ${esc(item.origin)}</div>
  ${winner ? ideaBlock(winner, noteFor(winner.id)) : ''}
  ${night.failures.length ? list(night.failures.map((f) => `${f.step}: ${f.error}`)) : ''}</section>`;

  const read = c
    ? `<section class="block">
  <div class="eyebrow">How the card writer read the original</div>
  <dl class="grid">
    <dt>Why it worked</dt><dd>${list(c.whyItWorked ?? [])}</dd>
    <dt>Borrow, how</dt><dd>${para(c.borrowHow)}</dd>
    <dt>Borrow, what</dt><dd>${para((c.borrowWhat ?? '').split(/\nFact:/)[0])}</dd>
  </dl>
  <details><summary>Hook, skeleton, look, tone, fit</summary><dl class="grid">
    <dt>Hook</dt><dd>${esc(c.hook?.words ?? '')} <span class="muted">(${esc(c.hook?.type ?? '')})</span></dd>
    <dt>Skeleton</dt><dd>${para(c.skeleton)}</dd><dt>Look</dt><dd>${para(c.look)}</dd>
    <dt>Tone</dt><dd>${esc(c.tone ?? '')}</dd><dt>Audience fit</dt><dd>${para(c.audienceFit)}</dd>
  </dl></details>
</section>`
    : '';

  const pitches = others.length
    ? `<section class="block"><details><summary>The other ${others.length} pitch${others.length === 1 ? '' : 'es'} from this night</summary>${others.map((x) => ideaBlock(x, noteFor(x.id))).join('')}</details></section>`
    : '';

  const review = `<section class="block review" aria-label="Your review">
  <div class="eyebrow">Your review</div>
  <div class="verdicts" role="radiogroup" aria-label="Did the brief use the post the right way?">
    <button type="button" data-v="right">Used right</button>
    <button type="button" data-v="partly">Partly</button>
    <button type="button" data-v="wrong">Used wrong</button>
  </div>
  <label>How did this brief use the original post?<textarea data-f="how" rows="3"></textarea></label>
  <label>The right way to use it as inspiration<span class="muted"> (when partly or wrong)</span><textarea data-f="right" rows="4"></textarea></label>
</section>`;

  const prev = item.previous
    ? `<section class="block prev"><details><summary>Last version${item.previous.verdict ? ` · you said: ${esc(item.previous.verdict)}` : ''}</summary>
  <div class="pitch-hook">${esc(hookLine(item.previous.hook))}</div><p><b>${esc(item.previous.title)}</b></p>${para(item.previous.idea)}
  ${item.previous.note ? `<p class="muted">Your note: ${esc(item.previous.note)}</p>` : ''}</details></section>`
    : '';

  const html = `<article class="item" data-id="${esc(item.key ?? card.postId)}" data-title="${esc(b?.title ?? winner?.hook ?? card.postId)}" data-handle="@${esc(post.username ?? '')}" ${i ? 'hidden' : ''}>
<div class="post">
  <div class="slides" tabindex="0" aria-label="The original post">${m.slides || '<p class="muted">No saved media</p>'}</div>
  ${m.count > 1 ? `<div class="muted small">${m.count} slides, scroll sideways</div>` : ''}
  <div class="meta"><a href="${esc(post.permalink)}" target="_blank" rel="noopener">@${esc(post.username ?? '')}</a> · ${esc(post.format)} · ${esc((post.takenAt ?? '').slice(0, 10))}</div>
  <div class="nums"><span>${fmtNum(post.likes)} likes</span><span>${fmtNum(post.comments)} comments</span>${post.views ? `<span>${fmtNum(post.views)} views</span>` : ''}</div>
  <details class="caption"><summary>Caption</summary>${para(post.caption)}</details>
</div>
<div class="use">${brief}${prev}${review}${read}${pitches}</div>
</article>`;
  return { html, thumb: m.thumb };
}

const CSS = `
:root{--bg:#f2f3f5;--surface:#fff;--sunk:#e7e9ed;--ink:#16181d;--muted:#5d6472;--line:#d4d8df;--accent:#d9581a;--accent-soft:#fbe4d6;--ok:#2c7a4b;--ok-soft:#dbeee2;--mid:#a86b00;--mid-soft:#f7ebcf;--bad:#b3362c;--bad-soft:#f6dcd9;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#111317;--surface:#191c22;--sunk:#22262e;--ink:#e9ebef;--muted:#9aa1ad;--line:#323741;--accent:#f07a3a;--accent-soft:#3a2316;--ok:#55b880;--ok-soft:#17301f;--mid:#e0a63a;--mid-soft:#33280f;--bad:#e5736a;--bad-soft:#3a1c19;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
a{color:inherit}button{font:inherit;color:inherit;cursor:pointer}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:12px 20px;display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;justify-content:space-between}
h1{font-size:18px;margin:0;font-weight:650}.small{font-size:12.5px}.muted{color:var(--muted)}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.progress{font-variant-numeric:tabular-nums;color:var(--muted);font-size:13.5px}
.btn{border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:6px 12px;font-size:13.5px}.btn:hover{border-color:var(--muted)}.btn.primary{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.strip{display:flex;gap:8px;overflow-x:auto;padding:12px 20px 4px}
.strip button{flex:none;width:64px;border:2px solid transparent;border-radius:8px;padding:0;background:var(--sunk);position:relative;overflow:hidden}
.strip button img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover}.strip button .n{position:absolute;left:4px;top:3px;font-size:11px;font-weight:600;background:var(--surface);border-radius:4px;padding:0 4px}
.strip button.cur{border-color:var(--accent)}.strip button .st{position:absolute;right:4px;bottom:4px;width:10px;height:10px;border-radius:50%;background:var(--surface);border:1.5px solid var(--muted)}
.strip button[data-v=right] .st{background:var(--ok);border-color:var(--ok)}.strip button[data-v=partly] .st{background:var(--mid);border-color:var(--mid)}.strip button[data-v=wrong] .st{background:var(--bad);border-color:var(--bad)}
main{padding:12px 20px 80px;max-width:1400px;margin:0 auto}
.item{display:grid;grid-template-columns:minmax(300px,0.9fr) minmax(0,1.1fr);gap:24px;align-items:start}
.post{position:sticky;top:76px;display:flex;flex-direction:column;gap:8px}
.slides{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:8px;background:var(--sunk);border-radius:12px;padding:8px}
.slide{flex:0 0 100%;scroll-snap-align:center;display:flex;justify-content:center;align-items:center;max-height:70vh}
.slide img,.slide video{max-width:100%;max-height:68vh;border-radius:6px;display:block}
.meta{font-size:13.5px}.nums{display:flex;gap:14px;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
.use{display:flex;flex-direction:column;gap:16px;min-width:0}
.block{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 18px;display:flex;flex-direction:column;gap:10px}
.eyebrow{font-size:11.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);font-weight:600}
h2{margin:0;font-size:21px;line-height:1.25;text-wrap:balance}
.hook-label{font-size:12px;color:var(--muted)}.hook{font-size:19px;font-weight:650;line-height:1.3;border-left:3px solid var(--accent);padding:2px 0 2px 12px}
dl.grid{display:grid;grid-template-columns:120px minmax(0,1fr);gap:8px 14px;margin:0}dl.grid dt{color:var(--muted);font-size:13px;padding-top:1px}dl.grid dd{margin:0}
dd p,.block p{margin:0 0 6px}dd p:last-child{margin:0}ul{margin:0;padding-left:18px}li{margin-bottom:4px}
details summary{cursor:pointer;font-weight:600;font-size:14px}details[open] summary{margin-bottom:8px}.sub{font-weight:600;font-size:13px;margin:8px 0 4px}
.review{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.verdicts{display:flex;gap:8px;flex-wrap:wrap}.verdicts button{border:1.5px solid var(--line);background:var(--surface);border-radius:999px;padding:6px 14px;font-weight:600;font-size:14px}
.verdicts button[aria-checked=true][data-v=right]{background:var(--ok-soft);border-color:var(--ok)}.verdicts button[aria-checked=true][data-v=partly]{background:var(--mid-soft);border-color:var(--mid)}.verdicts button[aria-checked=true][data-v=wrong]{background:var(--bad-soft);border-color:var(--bad)}
label{display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:14px}textarea{font:inherit;font-weight:400;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;resize:vertical}
.factors{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px}.factor{padding-left:2px}
.f-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tr{font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;border-radius:4px;padding:0 6px;background:var(--sunk)}
.tr-keep .tr{background:var(--ok-soft);color:var(--ok)}.tr-translate .tr{background:var(--accent-soft);color:var(--accent)}.tr-leave .tr{background:var(--sunk);color:var(--muted)}.tr-leave .f-what{color:var(--muted)}
.slide-link{border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:0 8px;font-size:12px}.slide-link:hover{border-color:var(--muted)}
.f-what{font-weight:600}.f-effect,.f-rec,.f-why{font-size:13.5px}.f-why{color:var(--muted);font-style:italic}
.pitch{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}.pitch-hook{font-weight:650;margin-bottom:6px}.pitch dl{display:grid;grid-template-columns:110px minmax(0,1fr);gap:4px 12px;margin:0;font-size:14px}.pitch dt{color:var(--muted)}.pitch dd{margin:0}
nav.foot{position:fixed;bottom:0;left:0;right:0;background:var(--bg);border-top:1px solid var(--line);padding:10px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px}
#summary{white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:24px}
@media (max-width:900px){.item{grid-template-columns:minmax(0,1fr)}.post{position:static}dl.grid{grid-template-columns:minmax(0,1fr)}}
`;

function script(labId: string, ids: string[]): string {
  return `
const LAB_ID = ${inlineJson(labId)}; const IDS = ${inlineJson(ids)}; const KEY = 'wild-card-lab:' + LAB_ID;
let state = { labId: LAB_ID, updatedAt: null, reviews: {} };
try { const s = localStorage.getItem(KEY); if (s) state = JSON.parse(s); } catch (e) {}
const items = [...document.querySelectorAll('.item')];
const thumbs = [...document.querySelectorAll('.strip button')];
let cur = 0;
function rev(id) { return state.reviews[id] || (state.reviews[id] = { verdict: null, how: '', right: '' }); }
function save() { state.updatedAt = new Date().toISOString(); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} paint(); }
function paint() {
  const done = IDS.filter((id) => state.reviews[id] && state.reviews[id].verdict).length;
  document.getElementById('progress').textContent = done + ' of ' + IDS.length + ' reviewed';
  thumbs.forEach((t, i) => { t.classList.toggle('cur', i === cur); const r = state.reviews[IDS[i]]; if (r && r.verdict) t.dataset.v = r.verdict; else delete t.dataset.v; });
  document.getElementById('pos').textContent = (cur + 1) + ' / ' + IDS.length;
  document.getElementById('summary').textContent = asText();
}
function show(i) {
  cur = (i + items.length) % items.length;
  items.forEach((el, j) => { el.hidden = j !== cur; if (j !== cur) el.querySelectorAll('video').forEach((v) => v.pause()); });
  window.scrollTo({ top: 0 }); paint();
}
items.forEach((el) => {
  const id = el.dataset.id; const r = rev(id);
  el.querySelectorAll('.verdicts button').forEach((b) => {
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(r.verdict === b.dataset.v));
    b.addEventListener('click', () => { const x = rev(id); x.verdict = x.verdict === b.dataset.v ? null : b.dataset.v; el.querySelectorAll('.verdicts button').forEach((o) => o.setAttribute('aria-checked', String(x.verdict === o.dataset.v))); save(); });
  });
  el.querySelectorAll('textarea').forEach((t) => { t.value = r[t.dataset.f] || ''; t.addEventListener('input', () => { rev(id)[t.dataset.f] = t.value; save(); }); });
});
const WORD = { right: 'Used right', partly: 'Partly', wrong: 'Used wrong' };
function asText() {
  return ['Inspiration lab ' + LAB_ID, ''].concat(items.map((el, i) => {
    const r = state.reviews[el.dataset.id] || {};
    return [(i + 1) + '. ' + el.dataset.title + ' (' + el.dataset.id + ', ' + el.dataset.handle + ')', 'Verdict: ' + (WORD[r.verdict] || 'not reviewed'), 'How it was used: ' + (r.how || ''), 'Right way: ' + (r.right || ''), ''].join('\\n');
  })).join('\\n');
}
// a factor's slide button turns the original's carousel to that slide
document.querySelectorAll('.slide-link').forEach((b) => b.addEventListener('click', () => {
  const box = b.closest('.item').querySelector('.slides'); const cell = box && box.children[Number(b.dataset.slide) - 1];
  if (cell) { box.scrollTo({ left: cell.offsetLeft - box.offsetLeft, behavior: 'smooth' }); box.scrollIntoView({ block: 'nearest' }); }
}));
thumbs.forEach((t, i) => t.addEventListener('click', () => show(i)));
document.getElementById('prev').addEventListener('click', () => show(cur - 1));
document.getElementById('next').addEventListener('click', () => show(cur + 1));
document.addEventListener('keydown', (e) => { if (/TEXTAREA|INPUT/.test(document.activeElement.tagName)) return; if (e.key === 'ArrowRight') show(cur + 1); if (e.key === 'ArrowLeft') show(cur - 1); });
document.getElementById('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'inspiration-lab-' + LAB_ID + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
document.getElementById('copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(asText()); e.target.textContent = 'Copied'; } catch (err) { e.target.textContent = 'Copy failed: use the text below'; }
  setTimeout(() => { e.target.textContent = 'Copy as text'; }, 2000);
});
show(0);
`;
}

export function renderInspirationLab(a: { labId: string; title: string; items: LabItem[]; pageDir: string }): string {
  const rendered = a.items.map((it, i) => itemHtml(it, i, a.pageDir));
  const strip = rendered
    .map((r, i) => `<button type="button" aria-label="Brief ${i + 1}"><span class="n">${i + 1}</span>${r.thumb ? `<img src="${r.thumb}" alt="">` : '<span style="display:block;aspect-ratio:4/5"></span>'}<span class="st"></span></button>`)
    .join('');
  const cost = a.items.reduce((s, it) => s + it.night.costUsd, 0);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)}</title><style>${CSS}</style></head>
<body>
<header><div><h1>${esc(a.title)}</h1><div class="muted small">Did each brief use its post the right way? If not, say what the right way was. Saves in this browser. ${a.items.length} briefs, $${cost.toFixed(2)} of model calls.</div></div>
<div class="bar"><span class="progress" id="progress"></span><button type="button" class="btn" id="copy">Copy as text</button><button type="button" class="btn primary" id="export">Export reviews</button></div></header>
<div class="strip" aria-label="Briefs">${strip}</div>
<main>${rendered.map((r) => r.html).join('\n')}
<details><summary class="muted">All reviews as text</summary><div id="summary"></div></details></main>
<nav class="foot"><button type="button" class="btn" id="prev">← Previous</button><span class="progress" id="pos"></span><button type="button" class="btn" id="next">Next →</button></nav>
<script>${script(a.labId, a.items.map((it) => it.key ?? it.card.postId))}</script>
</body></html>`;
}

export async function writeInspirationLab(file: string, a: { labId: string; title: string; items: LabItem[] }): Promise<string> {
  await writeFile(file, renderInspirationLab({ ...a, pageDir: path.dirname(file) }));
  return file;
}
