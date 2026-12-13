/**
 * The charter lab page (generator-contract.md §6): one charter at a time, with a strip to move
 * between them. Left: the inspiring post's images and the brief as written. Right: the charter's six
 * sections in order, then the change note in its own muted box ("for Lucas only"). Per charter Lucas
 * gives a verdict (Right · Partly · Wrong), a note, and flags on any of the six sections; reviews save
 * in this browser and copy out as plain text.
 *
 * A local page: it shows other pages' Instagram posts, so it is never published.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { LOOKS } from '@/lib/capabilities';
import { factorsHtml } from '@/lib/wild-card/ideator/lab';
import type { Brief, PoolCard } from '@/lib/wild-card/ideator/types';
import { hookLine } from '@/lib/wild-card/ideator/hook';
import { esc, imageHref, inlineJson } from '@/lib/wild-card/trend/html';

import { factorChecks } from './maker-prompts';
import { MATERIALS } from './materials';
import { CHECK_PREFIX, DURABLE_ASSET_TOOL, type Charter, type CharterResult, type Element } from './types';

export interface CharterLabItem {
  /** Review key: the brief's id. */
  key: string;
  brief: Brief;
  /** The inspiring post's card; null for a seeded brief or a card no longer found. */
  card: PoolCard | null;
  result: CharterResult | null;
  /** Why no charter came back. */
  error?: string | null;
}

export const SECTIONS = [
  { key: 'glance', label: 'At a glance' },
  { key: 'frames', label: 'Frame by frame' },
  { key: 'direction', label: 'Direction' },
  { key: 'limits', label: 'Limits' },
  { key: 'assets', label: 'Assets' },
  { key: 'checks', label: 'Checks' },
] as const;

const fmtNum = (n: number | null | undefined): string => (typeof n === 'number' ? n.toLocaleString('en-US') : '–');
const para = (s: string | null | undefined): string =>
  (s ?? '')
    .split(/\n+/)
    .filter((l) => l.trim())
    .map((l) => `<p>${esc(l)}</p>`)
    .join('');
const list = (items: readonly string[], cls = ''): string =>
  items.length ? `<ul${cls ? ` class="${cls}"` : ''}>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="muted">none</p>';
const link = (url: string, text = 'source') => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
const changedTag = '<span class="changed" title="The architect changed the brief\'s facts">changed</span>';
/** A material id with its look and what it is, from the materials card. */
const materialChip = (id: string): string => {
  const m = MATERIALS.find((x) => x.id === id);
  return `<span class="chip mat" title="${esc(m ? `${m.kind} · ${m.look}: ${m.what}` : 'not on the materials card')}"><code>${esc(id)}</code></span>`;
};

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

// ---------- left column ----------

function postHtml(card: PoolCard | null, pageDir: string): { html: string; thumb: string } {
  if (!card) return { html: '<div class="block"><p class="muted">No inspiring post: this brief came from a topic, or its card is no longer in the pool or the archive.</p></div>', thumb: '' };
  const post = card.input.post;
  const m = mediaHtml(card, pageDir);
  const html = `<div class="slides" tabindex="0" aria-label="The inspiring post">${m.slides || '<p class="muted">No saved media</p>'}</div>
  ${m.count > 1 ? `<div class="muted small">${m.count} slides, scroll sideways</div>` : ''}
  <div class="meta"><a href="${esc(post.permalink)}" target="_blank" rel="noopener">@${esc(post.username ?? '')}</a> · ${esc(post.format)} · ${esc((post.takenAt ?? '').slice(0, 10))}</div>
  <div class="nums"><span>${fmtNum(post.likes)} likes</span><span>${fmtNum(post.comments)} comments</span>${post.views ? `<span>${fmtNum(post.views)} views</span>` : ''}</div>
  <details class="caption"><summary>Caption</summary>${para(post.caption)}</details>`;
  return { html, thumb: m.thumb };
}

function briefHtml(b: Brief): string {
  return `<section class="block brief-src">
  <div class="eyebrow">The brief as written · ${esc(b.format)}</div>
  <h2>${esc(b.title)}</h2>
  <div class="hook-label">Hook</div><div class="hook">${esc(hookLine(b.hook))}</div>
  <dl class="grid">
    <dt>What it says</dt><dd>${para(b.idea)}</dd>
    <dt>Borrowed trick</dt><dd>${esc(b.borrowedTrick)}</dd>
    <dt>Why the post works</dt><dd>${factorsHtml(b.factors)}</dd>
    <dt>CTA</dt><dd>${esc(b.cta)}</dd>
    ${b.ourClaim ? `<dt>Our claim</dt><dd>${esc(b.ourClaim)}${b.facts[b.proof - 1] ? `<br><span class="muted">Proof: ${esc(b.facts[b.proof - 1].claim)}</span>` : ''}</dd>` : ''}
    ${b.cover ? `<dt>Cover</dt><dd>${esc(b.cover)}</dd>` : ''}
    <dt>Tools</dt><dd>${esc(b.tools.join(', ') || 'none named')}</dd>
    <dt>Facts</dt><dd>${b.facts.length ? `<ol class="facts">${b.facts.map((f) => `<li>${esc(f.claim)} ${link(f.sourceUrl)}</li>`).join('')}</ol>` : '<p class="muted">none</p>'}</dd>
    ${b.forTheMaker.trim() ? `<dt>For the maker</dt><dd>${para(b.forTheMaker)}</dd>` : ''}
  </dl>
</section>`;
}

// ---------- the six sections ----------

function sectionHtml(n: number, key: string, label: string, usesPost: string | null, body: string): string {
  return `<section class="block sec" data-sec="${key}">
  <div class="sec-head"><span class="num">${n}</span><h3>${esc(label)}</h3><button type="button" class="flag" data-flag="${key}" aria-pressed="false">Flag</button></div>
  ${usesPost ? `<p class="uses"><span class="uses-label">Uses the post</span>${esc(usesPost)}</p>` : ''}
  ${body}
</section>`;
}

/** Each working factor with how our post carries it (and its materials), or that we leave it and why. */
function carryHtml(c: Charter): string {
  const g = c.glance;
  if (!g.factors?.length) return '<p class="muted">No working factors: no inspiring post.</p>';
  return `<ol class="carry">${g.factors
    .map((f, i) => {
      const k = (g.carry ?? []).filter((x) => x.factor === i + 1);
      const how =
        f.treatment === 'leave'
          ? `<div class="c-how muted">Left: ${esc(f.whyLeave)}</div>`
          : k.length
            ? k.map((x) => `<div class="c-how">${esc(x.how)}${x.materials.length ? ` <span class="mats">${x.materials.map(materialChip).join(' ')}</span>` : ''}</div>`).join('')
            : '<div class="c-how bad">No carry for this factor</div>';
      return `<li class="tr-${esc(f.treatment)}"><div class="c-factor"><span class="tr">${esc(f.treatment)}</span> ${esc(f.what)}${f.recognized ? ` <span class="chip">recognized: ${esc(f.recognized)}</span>` : ''}</div>${how}</li>`;
    })
    .join('')}</ol>`;
}

function glanceHtml(c: Charter, b: Brief): string {
  const g = c.glance;
  const kept = new Set(g.facts.filter((f) => f.from === 'brief').map((f) => f.claim));
  const dropped = b.facts.filter((f) => !kept.has(f.claim));
  const factsChanged = dropped.length > 0 || g.facts.some((f) => f.from === 'architect');
  const facts = g.facts.length || dropped.length
    ? `<ol class="facts">${g.facts.map((f) => `<li>${esc(f.claim)} ${link(f.sourceUrl)}${f.from === 'architect' ? ' <span class="chip added">added</span>' : ''}</li>`).join('')}</ol>
       ${dropped.length ? `<div class="dropped"><span class="chip">dropped</span> ${dropped.map((f) => `<s>${esc(f.claim)}</s>`).join(' · ')}</div>` : ''}`
    : '<p class="muted">none</p>';
  return `<div class="glance-hook"><div class="hook-label">Hook</div><div class="hook">${esc(hookLine(g.hook))}</div></div>
  <dl class="grid">
    <dt>Title</dt><dd><b>${esc(g.title)}</b></dd>
    <dt>Idea</dt><dd>${para(g.idea)}</dd>
    <dt>Borrowed trick</dt><dd>${esc(g.borrowedTrick)}</dd>
    <dt>Format</dt><dd>${esc(g.format)}</dd>
    <dt>Carry</dt><dd>${carryHtml(c)}</dd>
    <dt>The caption carries</dt><dd>${(g.captionCarries ?? []).length ? list(g.captionCarries) : '<p class="muted">nothing beyond the call to action</p>'}</dd>
    <dt>CTA</dt><dd>${esc(g.cta)}</dd>
    ${g.ourClaim ? `<dt>Our claim</dt><dd>${esc(g.ourClaim)}${g.facts[g.proof - 1] ? `<br><span class="muted">Proof: ${esc(g.facts[g.proof - 1].claim)}</span>` : ''}</dd>` : ''}
    ${g.cover ? `<dt>Cover</dt><dd>${esc(g.cover)}</dd>` : ''}
    <dt>Facts${factsChanged ? ` ${changedTag}` : ''}</dt><dd>${facts}</dd>
    <dt>Use of the post</dt><dd>${list(g.useOfPost)}</dd>
    ${g.forTheMaker.trim() ? `<dt>For the maker</dt><dd>${para(g.forTheMaker)}</dd>` : ''}
  </dl>
  <div class="two">
    <div><div class="sub">Borrowed</div>${list(g.borrowed)}</div>
    <div><div class="sub">Ours</div>${list(g.ours)}</div>
  </div>`;
}

function elementHtml(el: Element): string {
  const words =
    el.kind !== 'words'
      ? ''
      : el.text === 'hook'
        ? `<dl class="el-words"><dt>Words</dt><dd>The hook, verbatim</dd>${el.room ? `<dt>Room</dt><dd>${esc(el.room)}</dd>` : ''}</dl>`
        : `<dl class="el-words"><dt>Says</dt><dd>${esc(el.says ?? '')}</dd><dt>Room</dt><dd>${esc(el.room ?? '')}</dd></dl>`;
  return `<div class="el">
  <div class="el-top"><code class="el-name">${esc(el.name)}</code><span class="kind">${esc(el.kind)}</span>${el.tags.map((t) => `<span class="tag t-${esc(t)}">${esc(t)}</span>`).join('')}</div>
  <div class="el-what">${esc(el.what)}</div>${words}
</div>`;
}

function framesHtml(c: Charter): string {
  return `<div class="frames">${c.frames.frames
    .map(
      (f) => `<div class="frame">
  <div class="frame-head"><span class="frame-n">Frame ${f.n}</span>${f.seconds !== null ? `<span class="secs">${f.seconds} s</span>` : ''}</div>
  <div class="frame-job">${esc(f.job)}</div>
  <div class="els">${f.elements.map(elementHtml).join('')}</div>
</div>`,
    )
    .join('')}</div>`;
}

function table(head: string[], rows: string[][], cls = ''): string {
  if (!rows.length) return '<p class="muted">none</p>';
  return `<div class="tbl-wrap"><table${cls ? ` class="${cls}"` : ''}><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

function directionHtml(c: Charter): string {
  const d = c.direction;
  const looks = (d.looks ?? []).map((id) => `<b>${esc(LOOKS.find((l) => l.id === id)?.name ?? id)}</b> <code class="muted">${esc(id)}</code>`);
  return `<dl class="grid">
    <dt>Looks</dt><dd>${looks.length ? looks.join(' · ') : '<span class="muted">none</span>'}</dd>
  </dl>
  <div class="two">
    <div><div class="sub">Color</div>${list(d.color)}</div>
    <div><div class="sub">Space</div>${list(d.space)}</div>
  </div>
  <div class="sub">Text</div>
  ${table(['Role', 'Font', 'Size', 'Presence'], d.text.map((t) => [`<code>${esc(t.role)}</code>`, esc(t.font), esc(t.size), esc(t.presence)]))}
  <div class="sub">Durable assets</div>
  ${table(['Asset', 'How it is used'], d.durableAssets.map((a) => [esc(a.asset), esc(a.use)]))}
  <div class="sub">Reading order</div>
  ${d.readingOrder.length ? `<ol class="order">${d.readingOrder.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>` : '<p class="muted">none</p>'}`;
}

function limitsHtml(c: Charter): string {
  return table(['Limit', 'Kind'], c.limits.lines.map((l) => [esc(l.text), `<span class="chip k-${esc(l.kind)}">${esc(l.kind)}</span>`]), 'limits');
}

function assetsHtml(c: Charter): string {
  return table(
    ['Element', 'Tool', 'How', 'Made from', 'Fallback', 'Usable when', 'OK to show'],
    c.assets.rows.map((a) => [
      `<code>${esc(a.element)}</code>`,
      a.tool === DURABLE_ASSET_TOOL ? `<i>${esc(a.tool)}</i>` : esc(a.tool),
      esc(a.how),
      (a.inputs ?? []).length ? (a.inputs ?? []).map((x) => `<code>${esc(x)}</code>`).join(', ') : '<span class="muted">–</span>',
      [...(a.fallbackMakes ?? []).map((m, i) => `${i + 1}. ${esc(m.tool)}: ${esc(m.how)}`), `Else: ${esc(a.fallback)}`].join('<br>'),
      esc(a.usableWhen),
      esc(a.okToShow),
    ]),
    'assets',
  );
}

function checkLine(s: string): string {
  return s.startsWith(CHECK_PREFIX) ? `<span class="pw">${esc(CHECK_PREFIX.trim())}</span> ${esc(s.slice(CHECK_PREFIX.length))}` : esc(s);
}

function checksHtml(c: Charter): string {
  const groups: [string, string[]][] = [
    ['Working factors (from code)', factorChecks(c)],
    ['Weak spots', c.checks.weakSpots],
    ['Facts', c.checks.facts],
    ['Landing', c.checks.landing],
  ];
  return `<div class="checks">${groups
    .map(([label, lines]) => `<div class="check-group"><div class="sub">${esc(label)} <span class="muted">${lines.length}</span></div>${lines.length ? `<ul>${lines.map((l) => `<li>${checkLine(l)}</li>`).join('')}</ul>` : '<p class="muted">none</p>'}</div>`)
    .join('')}</div>`;
}

function changeNoteHtml(r: CharterResult): string {
  const entries = r.changeNote.entries;
  return `<aside class="change-note" aria-label="For Lucas only: what changed from the brief and why">
  <div class="cn-label">For Lucas only: what changed from the brief and why</div>
  ${entries.length ? table(['Field', 'What the charter does instead', 'Why'], entries.map((e) => [`<code>${esc(e.field)}</code>`, esc(e.change), esc(e.why)])) : '<p class="muted">No changes: the charter keeps the brief whole.</p>'}
</aside>`;
}

const reviewHtml = `<section class="block review" aria-label="Your review">
  <div class="eyebrow">Your review</div>
  <div class="verdicts" role="radiogroup" aria-label="Is this charter right?">
    <button type="button" data-v="right">Right</button>
    <button type="button" data-v="partly">Partly</button>
    <button type="button" data-v="wrong">Wrong</button>
  </div>
  <div class="flags" aria-label="Flag a section">${SECTIONS.map((s, i) => `<button type="button" class="flag" data-flag="${s.key}" aria-pressed="false">${i + 1} ${esc(s.label)}</button>`).join('')}</div>
  <label>Note<textarea data-f="note" rows="3" placeholder="What is wrong or missing, and what it should be"></textarea></label>
</section>`;

function itemHtml(item: CharterLabItem, i: number, pageDir: string): { html: string; thumb: string; title: string } {
  const { brief: b, result: r } = item;
  const post = postHtml(item.card, pageDir);
  const handle = item.card?.input.post.username ?? '';
  let right: string;
  if (!r) {
    right = `<section class="block failed"><div class="eyebrow">No charter</div><p>${esc(item.error ?? 'The architect has not run on this brief yet.')}</p></section>`;
  } else {
    const c = r.charter;
    const s = r.stats;
    right = `<div class="charter-head">
  <div class="eyebrow">Charter · ${esc(c.glance.format)} · ${c.frames.frames.length} frame${c.frames.frames.length === 1 ? '' : 's'}</div>
  <h2>${esc(c.glance.title)}</h2>
  <div class="muted small">${esc(s.model)} · ${s.turns} requests · ${s.searches} searches · $${s.costUsd.toFixed(3)} · ${esc(c.id)}</div>
</div>
${reviewHtml}
${sectionHtml(1, 'glance', 'At a glance', null, glanceHtml(c, b))}
${sectionHtml(2, 'frames', 'Frame by frame', c.frames.usesPost, framesHtml(c))}
${sectionHtml(3, 'direction', 'Direction', c.direction.usesPost, directionHtml(c))}
${sectionHtml(4, 'limits', 'Limits', c.limits.usesPost, limitsHtml(c))}
${sectionHtml(5, 'assets', 'Assets', c.assets.usesPost, assetsHtml(c))}
${sectionHtml(6, 'checks', 'Checks', c.checks.usesPost, checksHtml(c))}
${changeNoteHtml(r)}
<details class="calls"><summary class="muted">Tool calls (${r.calls.length})</summary><ul>${r.calls.map((x) => `<li><code>${esc(x.name)}</code> ${x.ok ? '' : '<span class="chip bad">failed</span> '}<span class="muted">${esc(x.note)}</span></li>`).join('')}</ul></details>`;
  }
  const html = `<article class="item" data-id="${esc(item.key)}" data-title="${esc(b.title)}" data-handle="${handle ? `@${esc(handle)}` : 'no post'}" ${i ? 'hidden' : ''}>
<div class="left"><div class="post">${post.html}</div>${briefHtml(b)}</div>
<div class="right">${right}</div>
</article>`;
  return { html, thumb: post.thumb, title: b.title };
}

const CSS = `
:root{--bg:#f2f3f5;--surface:#fff;--sunk:#e7e9ed;--ink:#16181d;--muted:#5d6472;--line:#d4d8df;--accent:#d9581a;--accent-soft:#fbe4d6;--ok:#2c7a4b;--ok-soft:#dbeee2;--mid:#a86b00;--mid-soft:#f7ebcf;--bad:#b3362c;--bad-soft:#f6dcd9;--blue:#2d5fa8;--blue-soft:#dde7f6;--violet:#6a4bb0;--violet-soft:#e8e1f6;--teal:#1f7a78;--teal-soft:#d8eeed;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#111317;--surface:#191c22;--sunk:#22262e;--ink:#e9ebef;--muted:#9aa1ad;--line:#323741;--accent:#f07a3a;--accent-soft:#3a2316;--ok:#55b880;--ok-soft:#17301f;--mid:#e0a63a;--mid-soft:#33280f;--bad:#e5736a;--bad-soft:#3a1c19;--blue:#7fa8e8;--blue-soft:#1a2639;--violet:#ad95ea;--violet-soft:#261e3a;--teal:#5cc2bf;--teal-soft:#14302f;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
a{color:inherit}button{font:inherit;color:inherit;cursor:pointer}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
code{font:12.5px/1.4 ui-monospace,Menlo,monospace}
header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:12px 20px;display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;justify-content:space-between}
h1{font-size:18px;margin:0;font-weight:650}.small{font-size:12.5px}.muted{color:var(--muted)}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.progress{font-variant-numeric:tabular-nums;color:var(--muted);font-size:13.5px}
.btn{border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:6px 12px;font-size:13.5px}.btn:hover{border-color:var(--muted)}.btn.primary{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.strip{display:flex;gap:8px;overflow-x:auto;padding:12px 20px 4px}
.strip button{flex:none;width:64px;border:2px solid transparent;border-radius:8px;padding:0;background:var(--sunk);position:relative;overflow:hidden}
.strip button img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover}.strip button .n{position:absolute;left:4px;top:3px;font-size:11px;font-weight:600;background:var(--surface);border-radius:4px;padding:0 4px}
.strip button.cur{border-color:var(--accent)}.strip button .st{position:absolute;right:4px;bottom:4px;width:10px;height:10px;border-radius:50%;background:var(--surface);border:1.5px solid var(--muted)}
.strip button[data-v=right] .st{background:var(--ok);border-color:var(--ok)}.strip button[data-v=partly] .st{background:var(--mid);border-color:var(--mid)}.strip button[data-v=wrong] .st{background:var(--bad);border-color:var(--bad)}
main{padding:12px 20px 80px;max-width:1500px;margin:0 auto}
.item{display:grid;grid-template-columns:minmax(280px,0.75fr) minmax(0,1.25fr);gap:24px;align-items:start}
.item[hidden]{display:none}
.left{position:sticky;top:76px;display:flex;flex-direction:column;gap:14px;max-height:calc(100vh - 90px);overflow-y:auto;padding-bottom:12px}
.post{display:flex;flex-direction:column;gap:8px}
.slides{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:8px;background:var(--sunk);border-radius:12px;padding:8px}
.slide{flex:0 0 100%;scroll-snap-align:center;display:flex;justify-content:center;align-items:center;max-height:52vh}
.slide img,.slide video{max-width:100%;max-height:50vh;border-radius:6px;display:block}
.meta{font-size:13.5px}.nums{display:flex;gap:14px;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
.right{display:flex;flex-direction:column;gap:16px;min-width:0}
.block{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 18px;display:flex;flex-direction:column;gap:10px}
.eyebrow{font-size:11.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);font-weight:600}
h2{margin:0;font-size:21px;line-height:1.25;text-wrap:balance}h3{margin:0;font-size:17px;font-weight:650}
.charter-head{display:flex;flex-direction:column;gap:4px;padding:0 2px}
.hook-label{font-size:12px;color:var(--muted);display:flex;gap:8px;align-items:center}.hook{font-size:19px;font-weight:650;line-height:1.3;border-left:3px solid var(--accent);padding:2px 0 2px 12px}
dl.grid{display:grid;grid-template-columns:130px minmax(0,1fr);gap:8px 14px;margin:0}dl.grid dt{color:var(--muted);font-size:13px;padding-top:1px}dl.grid dd{margin:0}
dd p,.block p{margin:0 0 6px}dd p:last-child{margin:0}ul,ol{margin:0;padding-left:18px}li{margin-bottom:4px}
details summary{cursor:pointer;font-weight:600;font-size:14px}details[open] summary{margin-bottom:8px}
.sub{font-weight:650;font-size:13px;margin:6px 0 4px;letter-spacing:.01em}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.sec-head{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line);padding-bottom:8px}
.sec-head .num{flex:none;width:26px;height:26px;border-radius:50%;background:var(--ink);color:var(--bg);display:grid;place-items:center;font-weight:700;font-size:13px}
.sec-head .flag{margin-left:auto}
.sec.flagged{border-color:var(--bad);box-shadow:0 0 0 1px var(--bad)}
.uses{font-size:14px;background:var(--sunk);border-radius:8px;padding:6px 10px;margin:0}.uses-label{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:600;margin-right:8px}
.changed{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--accent);background:var(--accent-soft);border:1px solid var(--accent);border-radius:4px;padding:0 5px;vertical-align:1px}
.was{font-size:13px;color:var(--muted);margin-top:4px}
.chip{display:inline-block;font-size:11.5px;font-weight:600;border-radius:999px;padding:0 8px;background:var(--sunk);color:var(--muted);border:1px solid var(--line)}
.chip.added{background:var(--blue-soft);color:var(--blue);border-color:var(--blue)}.chip.bad{background:var(--bad-soft);color:var(--bad);border-color:var(--bad)}
.chip.k-code{background:var(--teal-soft);color:var(--teal);border-color:var(--teal)}.chip.k-check{background:var(--violet-soft);color:var(--violet);border-color:var(--violet)}
.dropped{font-size:13px;color:var(--muted);margin-top:6px}
.factors,.carry{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px}
.f-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tr{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;border-radius:4px;padding:0 6px;background:var(--sunk)}
.tr-keep .tr{background:var(--ok-soft);color:var(--ok)}.tr-translate .tr{background:var(--accent-soft);color:var(--accent)}.tr-leave .tr{color:var(--muted)}
.slide-link{border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:0 8px;font-size:12px}
.f-what,.c-factor{font-weight:600;font-size:14px}.f-effect,.f-rec,.f-why,.c-how{font-size:13.5px}.f-why{color:var(--muted);font-style:italic}.c-how.bad{color:var(--bad)}
.chip.mat{background:var(--teal-soft);color:var(--teal);border-color:var(--teal)}.chip.mat code{font-size:11.5px}
.frames{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.frame{border:1px solid var(--line);border-radius:10px;background:var(--bg);display:flex;flex-direction:column}
.frame-head{display:flex;justify-content:space-between;align-items:center;padding:8px 12px 0}.frame-n{font-weight:700;font-size:14px}.secs{font-size:12px;font-variant-numeric:tabular-nums;background:var(--sunk);border-radius:4px;padding:0 6px}
.frame-job{padding:2px 12px 8px;font-size:14px;border-bottom:1px solid var(--line)}
.els{display:flex;flex-direction:column}
.el{padding:8px 12px;border-bottom:1px solid var(--line)}.el:last-child{border-bottom:0}
.el-top{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.el-name{font-weight:700}
.kind{font-size:11.5px;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:0 5px}
.tag{font-size:11.5px;font-weight:600;border-radius:999px;padding:0 8px;background:var(--sunk)}
.t-hook{background:var(--accent-soft);color:var(--accent)}.t-cta{background:var(--ok-soft);color:var(--ok)}.t-message{background:var(--blue-soft);color:var(--blue)}.t-value{background:var(--teal-soft);color:var(--teal)}.t-trick{background:var(--violet-soft);color:var(--violet)}.t-proof{background:var(--mid-soft);color:var(--mid)}.t-identity{background:var(--sunk);color:var(--ink)}
.el-what{font-size:14px;margin-top:3px}
.el-words{display:grid;grid-template-columns:52px minmax(0,1fr);gap:2px 8px;margin:4px 0 0;font-size:13px}.el-words dt{color:var(--muted)}.el-words dd{margin:0}
.tbl-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:13.5px}th{text-align:left;font-size:12px;color:var(--muted);font-weight:600;background:var(--sunk);padding:6px 10px;white-space:nowrap}td{padding:7px 10px;border-top:1px solid var(--line);vertical-align:top}
table.assets td{min-width:120px}table.assets td:first-child{min-width:0;white-space:nowrap}
ol.order{display:flex;flex-wrap:wrap;gap:6px;list-style:none;padding:0;counter-reset:o}ol.order li{counter-increment:o;margin:0;background:var(--sunk);border-radius:6px;padding:2px 8px;font-size:13.5px}ol.order li::before{content:counter(o) ". ";color:var(--muted);font-weight:600}
.checks{display:grid;grid-template-columns:1fr 1fr;gap:6px 18px}.pw{color:var(--muted);font-size:12.5px}
.change-note{background:var(--sunk);border:1px dashed var(--line);border-radius:12px;padding:14px 16px;color:var(--muted);display:flex;flex-direction:column;gap:8px;margin-top:8px}
.change-note .cn-label{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}.change-note table{color:var(--ink);opacity:.85}
.review{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.verdicts,.flags{display:flex;gap:8px;flex-wrap:wrap}.verdicts button{border:1.5px solid var(--line);background:var(--surface);border-radius:999px;padding:6px 16px;font-weight:600;font-size:14px}
.verdicts button[aria-checked=true][data-v=right]{background:var(--ok-soft);border-color:var(--ok)}.verdicts button[aria-checked=true][data-v=partly]{background:var(--mid-soft);border-color:var(--mid)}.verdicts button[aria-checked=true][data-v=wrong]{background:var(--bad-soft);border-color:var(--bad)}
.flag{border:1px solid var(--line);background:var(--surface);border-radius:6px;padding:3px 10px;font-size:12.5px;color:var(--muted)}.flag[aria-pressed=true]{background:var(--bad-soft);border-color:var(--bad);color:var(--bad);font-weight:600}
label{display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:14px}textarea{font:inherit;font-weight:400;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;resize:vertical}
.failed{border-color:var(--bad)}
nav.foot{position:fixed;bottom:0;left:0;right:0;background:var(--bg);border-top:1px solid var(--line);padding:10px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px}
#summary{white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:24px}
@media (max-width:1000px){.item{grid-template-columns:minmax(0,1fr)}.left{position:static;max-height:none;overflow:visible}.two,.checks{grid-template-columns:minmax(0,1fr)}dl.grid{grid-template-columns:minmax(0,1fr)}}
`;

function script(labId: string, ids: string[]): string {
  return `
const LAB_ID = ${inlineJson(labId)}; const IDS = ${inlineJson(ids)}; const SECTIONS = ${inlineJson(SECTIONS)}; const KEY = 'wild-card-charter-lab:' + LAB_ID;
let state = { labId: LAB_ID, updatedAt: null, reviews: {} };
try { const s = localStorage.getItem(KEY); if (s) state = JSON.parse(s); } catch (e) {}
const items = [...document.querySelectorAll('.item')];
const thumbs = [...document.querySelectorAll('.strip button')];
let cur = 0;
function rev(id) { const r = state.reviews[id] || (state.reviews[id] = { verdict: null, note: '', flags: [] }); if (!Array.isArray(r.flags)) r.flags = []; return r; }
function save() { state.updatedAt = new Date().toISOString(); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} paint(); }
function paintFlags(el, r) {
  el.querySelectorAll('[data-flag]').forEach((b) => b.setAttribute('aria-pressed', String(r.flags.includes(b.dataset.flag))));
  el.querySelectorAll('.sec').forEach((s) => s.classList.toggle('flagged', r.flags.includes(s.dataset.sec)));
}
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
  el.querySelectorAll('[data-flag]').forEach((b) => b.addEventListener('click', () => {
    const x = rev(id); const k = b.dataset.flag;
    x.flags = x.flags.includes(k) ? x.flags.filter((f) => f !== k) : SECTIONS.map((s) => s.key).filter((s) => s === k || x.flags.includes(s));
    paintFlags(el, x); save();
  }));
  paintFlags(el, r);
  el.querySelectorAll('textarea').forEach((t) => { t.value = r[t.dataset.f] || ''; t.addEventListener('input', () => { rev(id)[t.dataset.f] = t.value; save(); }); });
});
const WORD = { right: 'Right', partly: 'Partly', wrong: 'Wrong' };
function asText() {
  return ['Charter lab ' + LAB_ID, ''].concat(items.map((el, i) => {
    const r = state.reviews[el.dataset.id] || {};
    const flags = (r.flags || []).map((k) => { const n = SECTIONS.findIndex((s) => s.key === k); return (n + 1) + ' ' + SECTIONS[n].label; });
    return [(i + 1) + '. ' + el.dataset.title + ' (' + el.dataset.id + ', ' + el.dataset.handle + ')', 'Verdict: ' + (WORD[r.verdict] || 'not reviewed'), 'Flagged sections: ' + (flags.join(', ') || 'none'), 'Note: ' + (r.note || ''), ''].join('\\n');
  })).join('\\n');
}
document.querySelectorAll('.slide-link').forEach((b) => b.addEventListener('click', () => {
  const box = b.closest('.item').querySelector('.slides'); const cell = box && box.children[Number(b.dataset.slide) - 1];
  if (cell) { box.scrollTo({ left: cell.offsetLeft - box.offsetLeft, behavior: 'smooth' }); box.scrollIntoView({ block: 'nearest' }); }
}));
thumbs.forEach((t, i) => t.addEventListener('click', () => show(i)));
document.getElementById('prev').addEventListener('click', () => show(cur - 1));
document.getElementById('next').addEventListener('click', () => show(cur + 1));
document.addEventListener('keydown', (e) => { if (/TEXTAREA|INPUT/.test(document.activeElement.tagName)) return; if (e.key === 'ArrowRight') show(cur + 1); if (e.key === 'ArrowLeft') show(cur - 1); });
document.getElementById('copy').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(asText()); b.textContent = 'Copied'; } catch (err) { b.textContent = 'Copy failed: use the text below'; }
  setTimeout(() => { b.textContent = 'Copy all reviews'; }, 2000);
});
show(0);
`;
}

export function renderCharterLab(a: { labId: string; title: string; items: CharterLabItem[]; pageDir: string }): string {
  const rendered = a.items.map((it, i) => itemHtml(it, i, a.pageDir));
  const strip = rendered
    .map((r, i) => `<button type="button" aria-label="Charter ${i + 1}: ${esc(r.title)}" title="${esc(r.title)}"><span class="n">${i + 1}</span>${r.thumb ? `<img src="${r.thumb}" alt="">` : '<span style="display:block;aspect-ratio:4/5"></span>'}<span class="st"></span></button>`)
    .join('');
  const cost = a.items.reduce((s, it) => s + (it.result?.stats.costUsd ?? 0), 0);
  const made = a.items.filter((it) => it.result).length;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)}</title><style>${CSS}</style></head>
<body>
<header><div><h1>${esc(a.title)}</h1><div class="muted small">Is each charter right for its brief and its post? Give a verdict, flag any section that is off, and say why. Saves in this browser. ${made} of ${a.items.length} charters, $${cost.toFixed(2)} of model calls.</div></div>
<div class="bar"><span class="progress" id="progress"></span><button type="button" class="btn primary" id="copy">Copy all reviews</button></div></header>
<div class="strip" aria-label="Charters">${strip}</div>
<main>${rendered.map((r) => r.html).join('\n')}
<details><summary class="muted">All reviews as text</summary><div id="summary"></div></details></main>
<nav class="foot"><button type="button" class="btn" id="prev">← Previous</button><span class="progress" id="pos"></span><button type="button" class="btn" id="next">Next →</button></nav>
<script>${script(a.labId, a.items.map((it) => it.key))}</script>
</body></html>`;
}

export async function writeCharterLab(file: string, a: { labId: string; title: string; items: CharterLabItem[] }): Promise<string> {
  await writeFile(file, renderCharterLab({ ...a, pageDir: path.dirname(file) }));
  return file;
}
