/**
 * The post lab page (makers-contract.md §3): Lucas reviews finished posts, one at a time, with a strip
 * to move between them. Each post shows as Instagram shows it: the frames as a swipeable carousel at
 * phone width with dots, the caption under it folding after two lines. The inspiring post sits beside
 * it with its working factors (each factor's slide button turns its carousel); flags in a muted box;
 * the recognized images this post added to the shared bank (each with a strike box) and the names it
 * could not find (with the path to drop a file at); the reviewer's results, words, assets (source and
 * cost) and cost one click away; the charter collapsed below. Per post: Right · Partly · Wrong, a note
 * and the strikes, kept in this browser, copied out as text.
 *
 * A local page: it shows other pages' Instagram posts, so it is never published. Every image path is
 * relative to the page.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { factorsHtml } from '@/lib/wild-card/ideator/lab';
import type { PoolCard } from '@/lib/wild-card/ideator/types';
import { esc, imageHref, inlineJson } from '@/lib/wild-card/trend/html';

import { charterText } from './maker-prompts';
import type { AssetStatus, CheckGroup, CheckResult, MadeAsset, Post, RecognizedEntry, Review } from './post-types';
import { RECOGNIZED_DIR, recognizedSlug } from './recognized';
import { CHECK_PREFIX, type Charter } from './types';

export interface PostLabItem {
  /** Review key: the brief's id. */
  key: string;
  charter: Charter;
  /** The inspiring post's card; null when it is no longer in the pool or the archive. */
  card: PoolCard | null;
  post: Post | null;
  /** Why no post came back. */
  error?: string | null;
}

const HANDLE = 'helios';
const GROUP_LABEL: Record<CheckGroup, string> = { factor: 'Working factors', weak_spots: 'Weak spots', facts: 'Facts', landing: 'Landing', limits: 'Limits', standing: 'Standing checks' };
/** Where Lucas drops a recognized image the finder could not get (recognized.ts adopts files/<slug>.*). */
export const RECOGNIZED_FILES_DIR = `${RECOGNIZED_DIR.split(path.sep).join('/')}/files`;
const STATUS_LABEL: Record<AssetStatus, string> = { ready: 'file', composer: 'drawn', fallback: 'fallback' };

const fmtNum = (n: number | null | undefined): string => (typeof n === 'number' ? n.toLocaleString('en-US') : '–');
const href = (file: string, pageDir: string) => esc(imageHref(file, pageDir, pageDir));

// ---------- the carousel (ours and the inspiring post's) ----------

function carousel(slides: string[], label: string, cls = ''): string {
  if (!slides.length) return '<div class="car empty"><p class="muted">No frames</p></div>';
  const many = slides.length > 1;
  return `<div class="car ${cls}" data-car aria-roledescription="carousel" aria-label="${esc(label)}">
  <div class="track" tabindex="0">${slides.map((s, i) => `<div class="cell" aria-label="${i + 1} of ${slides.length}">${s}</div>`).join('')}</div>
  ${many ? `<button type="button" class="nav prev" aria-label="Previous frame" hidden>${CHEVRON_L}</button><button type="button" class="nav next" aria-label="Next frame">${CHEVRON_R}</button><div class="count"><span class="ci">1</span>/${slides.length}</div>` : ''}
</div>`;
}

const dots = (n: number) => (n > 1 ? `<div class="dots" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : '<div class="dots"></div>');

const svg = (d: string, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
const CHEVRON_L = svg('<path d="M15 6l-6 6 6 6"/>', ' width="18" height="18"');
const CHEVRON_R = svg('<path d="M9 6l6 6-6 6"/>', ' width="18" height="18"');
const ICON_HEART = svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>');
const ICON_COMMENT = svg('<path d="M20 12a8 8 0 0 1-11.7 7.1L4 20l1-4.1A8 8 0 1 1 20 12z"/>');
const ICON_SHARE = svg('<path d="M21 3L10 14M21 3l-7 18-4-7-7-4 18-7z"/>');
const ICON_SAVE = svg('<path d="M6 3h12v18l-6-4-6 4z"/>');

// ---------- our post, as Instagram shows it ----------

function phoneHtml(item: PostLabItem, pageDir: string): string {
  const p = item.post;
  if (!p) {
    return `<div class="ig failed"><div class="ig-head"><span class="av">H</span><b>${HANDLE}</b></div>
  <div class="fail-box"><div class="eyebrow">No post</div><p>${esc(item.error ?? 'The makers have not run on this charter yet.')}</p></div></div>`;
  }
  const frames = [...p.composed.rendered].sort((a, b) => a.n - b.n);
  const slides = frames.map((f) => `<img src="${href(f.png, pageDir)}" alt="Frame ${f.n}" width="1080" height="1350" ${f.n > 1 ? 'loading="lazy"' : ''}>`);
  return `<div class="ig">
  <div class="ig-head"><span class="av">H</span><b>${HANDLE}</b><span class="muted">· Wild Card</span></div>
  ${carousel(slides, 'Our post')}
  <div class="ig-actions"><span class="ic">${ICON_HEART}${ICON_COMMENT}${ICON_SHARE}</span>${dots(slides.length)}<span class="ic end">${ICON_SAVE}</span></div>
  <div class="cap"><div class="cap-text"><b>${HANDLE}</b> ${esc(p.caption)}</div><button type="button" class="more" hidden>… more</button></div>
</div>`;
}

// ---------- the inspiring post ----------

function inspiringHtml(card: PoolCard | null, pageDir: string, factors: Charter['glance']['factors'] | undefined): { html: string; thumb: string } {
  const why = `<div class="why"><div class="col-label">Why it works</div>${factorsHtml(factors)}</div>`;
  if (!card) return { html: `<div class="insp"><p class="muted">No inspiring post: its card is no longer in the pool or the archive.</p>${why}</div>`, thumb: '' };
  const post = card.input.post;
  const runDir = path.resolve(card.runDir);
  const frames = card.input.images?.files ?? [];
  const h = (f: string) => esc(imageHref(f, runDir, pageDir));
  const slides: string[] = [];
  for (const m of post.media ?? []) {
    if (!m.file) continue;
    if (m.kind === 'video') slides.push(`<video controls loop playsinline preload="metadata"${frames[0] ? ` poster="${h(frames[0])}"` : ''} src="${h(m.file)}"></video>`);
    else slides.push(`<img loading="lazy" src="${h(m.file)}" alt="">`);
  }
  if (!slides.length) for (const f of frames) slides.push(`<img loading="lazy" src="${h(f)}" alt="">`);
  const thumb = frames[0] ?? (post.media ?? []).find((m) => m.kind !== 'video' && m.file)?.file;
  const html = `<div class="insp">
  ${carousel(slides, 'The inspiring post', 'small')}
  ${slides.length > 1 ? dots(slides.length) : ''}
  <div class="meta"><a href="${esc(post.permalink)}" target="_blank" rel="noopener">@${esc(post.username ?? '')}</a> · ${esc(post.format)} · ${esc((post.takenAt ?? '').slice(0, 10))}</div>
  <div class="nums"><span>${fmtNum(post.likes)} likes</span><span>${fmtNum(post.comments)} comments</span>${post.views ? `<span>${fmtNum(post.views)} views</span>` : ''}</div>
  ${post.caption?.trim() ? `<details class="small-cap"><summary>Their caption</summary><p>${esc(post.caption)}</p></details>` : ''}
  ${why}
</div>`;
  return { html, thumb: thumb ? h(thumb) : '' };
}

// ---------- review results ----------

function checkText(s: string): string {
  return s.startsWith(CHECK_PREFIX) ? `<span class="pw">${esc(CHECK_PREFIX.trim())}</span> ${esc(s.slice(CHECK_PREFIX.length))}` : esc(s);
}

function checksList(checks: CheckResult[]): string {
  const groups = [...new Set(checks.map((c) => c.group))];
  return groups
    .map(
      (g) => `<div class="cg"><div class="sub">${esc(GROUP_LABEL[g])}</div><ul class="checks">${checks
        .filter((c) => c.group === g)
        .map((c) => `<li class="${c.pass ? 'pass' : 'fail'}"><span class="mark">${c.pass ? 'Pass' : 'Fail'}</span><div>${checkText(c.check)}${!c.pass && c.note ? `<div class="note">${esc(c.note)}</div>` : ''}</div></li>`)
        .join('')}</ul></div>`,
    )
    .join('');
}

function fixesList(r: Review): string {
  if (!r.fixes.length) return '<p class="muted">No fix orders.</p>';
  return `<ul class="fixes">${r.fixes.map((f) => `<li><span class="chip to-${f.to}">${f.to}</span> ${[f.frame !== null ? `frame ${f.frame}` : '', f.element ? `<code>${esc(f.element)}</code>` : ''].filter(Boolean).join(' · ')} ${esc(f.fix)}</li>`).join('')}</ul>`;
}

/** The recognized images this post added to the shared bank (each with a strike box), and the names it could not find. */
/** The post's own copy of a recognized image (its asset file), else the bank's copy. */
function recognizedThumb(p: Post, r: RecognizedEntry): string {
  const own = p.assets.find((a) => a.file && a.status === 'ready' && a.source && (a.source === r.sourceUrl || a.source.includes(r.slug)));
  return own?.file ?? r.file;
}

function recognizedHtml(p: Post, pageDir: string): string {
  const added: RecognizedEntry[] = p.recognized?.added ?? [];
  const wanted: string[] = p.recognized?.wanted ?? [];
  if (!added.length && !wanted.length) return '';
  const cards = added
    .map(
      (r) => `<li class="rec"><img src="${href(recognizedThumb(p, r), pageDir)}" alt="${esc(r.name)}" loading="lazy"><div><b>${esc(r.name)}</b> <code class="muted">${esc(r.slug)}</code>
<div class="muted small">${r.width}×${r.height} · ${r.sourceUrl === 'dropped' ? 'dropped in by hand' : `<a href="${esc(r.sourceUrl)}" target="_blank" rel="noopener">source</a>`}</div>
<label class="strike"><input type="checkbox" data-strike="${esc(r.slug)}"> Strike it from the bank (wrong or unclean image)</label></div></li>`,
    )
    .join('');
  const missing = wanted
    .map((name) => `<li><b>${esc(name)}</b>: not found. Drop a clean copy at <code>${esc(`${RECOGNIZED_FILES_DIR}/${recognizedSlug(name)}`)}.png</code> (or .jpg) and the next run adopts it.</li>`)
    .join('');
  return `<section class="block recog" aria-label="Recognized images">
  <div class="eyebrow">Recognized images · ${added.length} added · ${wanted.length} wanted</div>
  ${added.length ? `<ul class="recs">${cards}</ul>` : ''}
  ${wanted.length ? `<div class="sub">Wanted</div><ul class="wanted">${missing}</ul>` : ''}
</section>`;
}

const money = (n: number | null | undefined) => (typeof n === 'number' && n > 0 ? `$${n.toFixed(3)}` : '$0');

/** Where a made asset came from: the found picture's source, else its file, else what the composer does. */
function assetSource(a: MadeAsset): string {
  if (a.source) return /^https?:\/\//.test(a.source) ? `<a href="${esc(a.source)}" target="_blank" rel="noopener">${esc(a.source.replace(/^https?:\/\//, '').slice(0, 48))}</a>` : `<code>${esc(a.source)}</code>`;
  if (a.file) return `<code>${esc(path.basename(a.file))}</code>`;
  return '<span class="muted">–</span>';
}

function sideHtml(p: Post, pageDir: string): string {
  const fails = p.review.checks.filter((c) => !c.pass).length;
  const total = p.review.checks.length;
  const flags = p.flags.length
    ? `<ul>${p.flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`
    : '<p>No flags: every check passed and the render is clean.</p>';
  const first = p.firstReview;
  const words = p.words.slots.length
    ? `<div class="tbl-wrap"><table><thead><tr><th>Frame</th><th>Element</th><th>Words</th></tr></thead><tbody>${p.words.slots.map((s) => `<tr><td>${s.frame}</td><td><code>${esc(s.element)}</code></td><td>${esc(s.text)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">No written slots.</p>';
  const assetCost = p.assets.reduce((sum, a) => sum + (a.costUsd ?? 0), 0);
  const assets = p.assets.length
    ? `<div class="tbl-wrap"><table><thead><tr><th>Element</th><th>Frame</th><th>Tool</th><th>Got</th><th>Source</th><th>Cost</th><th>Note</th></tr></thead><tbody>${p.assets
        .map(
          (a) =>
            `<tr><td><code>${esc(a.element)}</code></td><td>${a.frame ?? '<span class="muted">all</span>'}</td><td>${esc(a.tool)}</td><td><span class="chip st-${a.status}">${STATUS_LABEL[a.status]}</span></td><td>${assetSource(a)}</td><td>${money(a.costUsd)}</td><td>${esc(a.note)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : '<p class="muted">No asset rows.</p>';
  const cost = `<div class="tbl-wrap"><table><thead><tr><th>Model</th><th>Requests</th><th>Tokens in / out</th><th>Cost</th></tr></thead><tbody>${p.stats.map((s) => `<tr><td>${esc(s.model)}</td><td>${s.turns}</td><td>${fmtNum(s.inputTokens)} / ${fmtNum(s.outputTokens)}</td><td>$${s.costUsd.toFixed(3)}</td></tr>`).join('')}</tbody></table></div>
  <p class="muted small">Pictures: ${money(assetCost)}. Composer: ${p.composed.attempts} render attempt${p.composed.attempts === 1 ? '' : 's'}.</p>`;
  return `<aside class="flags-box" aria-label="Flags"><div class="fb-label">Flags · ${p.flags.length}</div>${flags}</aside>
${recognizedHtml(p, pageDir)}
<details class="block"><summary>Reviewer · ${total - fails} of ${total} checks pass${first ? ' after one fix pass' : ''}</summary>${checksList(p.review.checks)}${p.review.fixes.length ? `<div class="sub">Fix orders left</div>${fixesList(p.review)}` : ''}</details>
${first ? `<details class="block"><summary>First review, before the fix pass · ${first.checks.filter((c) => !c.pass).length} failed</summary>${checksList(first.checks.filter((c) => !c.pass))}<div class="sub">Fix orders</div>${fixesList(first)}</details>` : ''}
<details class="block"><summary>Words · ${p.words.slots.length}</summary>${words}</details>
<details class="block"><summary>Assets · ${p.assets.length}${p.assets.some((a) => a.status === 'fallback') ? ` · ${p.assets.filter((a) => a.status === 'fallback').length} fell back` : ''} · ${money(assetCost)}</summary>${assets}</details>
<details class="block"><summary>Cost · $${p.costUsd.toFixed(3)}</summary>${cost}</details>`;
}

// ---------- the charter, collapsed ----------

/** charterText's plain lines as light HTML: headings, bullet lists, paragraphs. */
export function charterHtml(text: string): string {
  const out: string[] = [];
  let list: string[] | null = null;
  const close = () => {
    if (list) out.push(`<ul>${list.join('')}</ul>`);
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const h = /^(#{1,3}) (.*)$/.exec(line);
    if (h) {
      close();
      if (h[1]!.length > 1) out.push(`<h${h[1]!.length + 2}>${esc(h[2])}</h${h[1]!.length + 2}>`);
      continue;
    }
    if (line.startsWith('- ')) {
      (list ??= []).push(`<li>${esc(line.slice(2))}</li>`);
      continue;
    }
    if (/^\s+/.test(line) && list?.length) {
      list[list.length - 1] = list[list.length - 1]!.replace(/<\/li>$/, `<div class="sub-line">${esc(line.trim())}</div></li>`);
      continue;
    }
    close();
    out.push(`<p>${esc(line)}</p>`);
  }
  close();
  return out.join('\n');
}

const reviewHtml = `<section class="block review" aria-label="Your review">
  <div class="eyebrow">Your review</div>
  <div class="verdicts" role="radiogroup" aria-label="Is this post right?">
    <button type="button" data-v="right">Right</button>
    <button type="button" data-v="partly">Partly</button>
    <button type="button" data-v="wrong">Wrong</button>
  </div>
  <label>Note<textarea data-f="note" rows="3" placeholder="What works, what is off, and what it should be"></textarea></label>
</section>`;

function itemHtml(item: PostLabItem, i: number, pageDir: string): { html: string; thumb: string; title: string } {
  const c = item.charter;
  const p = item.post;
  const insp = inspiringHtml(item.card, pageDir, c.glance.factors);
  const handle = item.card?.input.post.username ?? '';
  const first = p ? [...p.composed.rendered].sort((a, b) => a.n - b.n)[0] : undefined;
  const thumb = first ? href(first.png, pageDir) : insp.thumb;
  const n = p?.composed.rendered.length ?? c.frames.frames.length;
  const html = `<article class="item" data-id="${esc(item.key)}" data-title="${esc(c.glance.title)}" data-handle="${handle ? `@${esc(handle)}` : 'no post'}" ${i ? 'hidden' : ''}>
<div class="item-head">
  <div class="eyebrow">${esc(c.glance.format)} · ${n} frame${n === 1 ? '' : 's'}${p ? ` · ${p.flags.length} flag${p.flags.length === 1 ? '' : 's'} · $${p.costUsd.toFixed(2)}` : ''}</div>
  <h2>${esc(c.glance.title)}</h2>
</div>
<div class="cols">
  <section class="col col-ours" aria-label="Our post">${phoneHtml(item, pageDir)}</section>
  <section class="col col-insp" aria-label="The inspiring post"><div class="col-label">Inspired by</div>${insp.html}</section>
  <section class="col col-side">${reviewHtml}${p ? sideHtml(p, pageDir) : ''}</section>
</div>
<details class="block charter"><summary>The charter</summary><div class="charter-body">${charterHtml(charterText(c, ['glance', 'frames', 'direction', 'limits', 'assets', 'checks'], p?.words))}</div></details>
</article>`;
  return { html, thumb, title: c.glance.title };
}

const CSS = `
:root{--bg:#f2f3f5;--surface:#fff;--sunk:#e7e9ed;--ink:#16181d;--muted:#5d6472;--line:#d4d8df;--accent:#d9581a;--accent-soft:#fbe4d6;--ok:#2c7a4b;--ok-soft:#dbeee2;--mid:#a86b00;--mid-soft:#f7ebcf;--bad:#b3362c;--bad-soft:#f6dcd9;--blue:#2d5fa8;--blue-soft:#dde7f6;--violet:#6a4bb0;--violet-soft:#e8e1f6;
--ig-bg:#fff;--ig-ink:#000;--ig-muted:#737373;--ig-line:#dbdbdb;--ig-dot:#c7c7c7;--ig-dot-on:#0095f6;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#111317;--surface:#191c22;--sunk:#22262e;--ink:#e9ebef;--muted:#9aa1ad;--line:#323741;--accent:#f07a3a;--accent-soft:#3a2316;--ok:#55b880;--ok-soft:#17301f;--mid:#e0a63a;--mid-soft:#33280f;--bad:#e5736a;--bad-soft:#3a1c19;--blue:#7fa8e8;--blue-soft:#1a2639;--violet:#ad95ea;--violet-soft:#261e3a;
--ig-bg:#000;--ig-ink:#f5f5f5;--ig-muted:#a8a8a8;--ig-line:#262626;--ig-dot:#555;--ig-dot-on:#0095f6;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
a{color:inherit}button{font:inherit;color:inherit;cursor:pointer}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
code{font:12.5px/1.4 ui-monospace,Menlo,monospace}
header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:12px 20px;display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;justify-content:space-between}
h1{font-size:18px;margin:0;font-weight:650}h2{margin:0;font-size:21px;line-height:1.25;text-wrap:balance}.small{font-size:12.5px}.muted{color:var(--muted)}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.progress{font-variant-numeric:tabular-nums;color:var(--muted);font-size:13.5px}
.btn{border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:6px 12px;font-size:13.5px}.btn:hover{border-color:var(--muted)}.btn.primary{background:var(--ink);color:var(--bg);border-color:var(--ink)}
kbd{font:11.5px ui-monospace,Menlo,monospace;border:1px solid var(--line);border-bottom-width:2px;border-radius:4px;padding:0 4px;background:var(--surface)}
.strip{display:flex;gap:8px;overflow-x:auto;padding:12px 20px 4px}
.strip button{flex:none;width:60px;border:2px solid transparent;border-radius:8px;padding:0;background:var(--sunk);position:relative;overflow:hidden}
.strip button img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover}.strip button .n{position:absolute;left:4px;top:3px;font-size:11px;font-weight:600;background:var(--surface);border-radius:4px;padding:0 4px}
.strip button.cur{border-color:var(--accent)}.strip button .st{position:absolute;right:4px;bottom:4px;width:10px;height:10px;border-radius:50%;background:var(--surface);border:1.5px solid var(--muted)}
.strip button[data-v=right] .st{background:var(--ok);border-color:var(--ok)}.strip button[data-v=partly] .st{background:var(--mid);border-color:var(--mid)}.strip button[data-v=wrong] .st{background:var(--bad);border-color:var(--bad)}
main{padding:12px 20px 90px;max-width:1500px;margin:0 auto}
.item{display:flex;flex-direction:column;gap:16px}.item[hidden]{display:none}.item-head{display:flex;flex-direction:column;gap:2px}
.eyebrow{font-size:11.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);font-weight:600}
.cols{display:grid;grid-template-columns:390px 300px minmax(0,1fr);gap:24px;align-items:start}
.col{display:flex;flex-direction:column;gap:12px;min-width:0}.col-label{font-size:12px;font-weight:600;color:var(--muted)}
/* our post, as Instagram shows it */
.ig{width:390px;max-width:100%;background:var(--ig-bg);color:var(--ig-ink);border:1px solid var(--ig-line);border-radius:14px;overflow:hidden;font:14px/18px -apple-system,system-ui,"Segoe UI",Roboto,sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.06),0 8px 24px rgba(0,0,0,.06)}
.ig .muted{color:var(--ig-muted)}
.ig-head{display:flex;align-items:center;gap:8px;padding:10px 12px}
.av{width:32px;height:32px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;font-weight:700;font-size:13px;box-shadow:0 0 0 2px var(--ig-bg),0 0 0 3.5px var(--accent)}
.car{position:relative;background:var(--sunk)}.car.empty{aspect-ratio:4/5;display:grid;place-items:center}
.track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;overscroll-behavior-x:contain}.track::-webkit-scrollbar{display:none}
.cell{flex:0 0 100%;scroll-snap-align:start;aspect-ratio:4/5;display:flex;align-items:center;justify-content:center;background:#000}
.cell img,.cell video{width:100%;height:100%;object-fit:contain;display:block}
.ig .cell img{object-fit:cover}
.nav{position:absolute;top:50%;transform:translateY(-50%);width:28px;height:28px;border-radius:50%;border:0;background:rgba(255,255,255,.85);color:#262626;display:grid;place-items:center;box-shadow:0 1px 4px rgba(0,0,0,.25);opacity:.9}
.nav:hover{opacity:1}.nav.prev{left:8px}.nav.next{right:8px}.nav[hidden]{display:none}
.count{position:absolute;top:10px;right:10px;background:rgba(18,18,18,.7);color:#fff;font-size:12px;font-weight:600;border-radius:999px;padding:2px 8px;font-variant-numeric:tabular-nums}
.ig-actions{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:8px 10px 4px}
.ic{display:flex;gap:14px}.ic.end{justify-content:flex-end}
.dots{display:flex;gap:4px;justify-content:center;align-items:center;min-height:6px}.dots i{width:6px;height:6px;border-radius:50%;background:var(--ig-dot);transition:background .15s}.dots i.on{background:var(--ig-dot-on)}
.cap{position:relative;padding:2px 12px 14px}
.cap-text{white-space:pre-line;overflow-wrap:anywhere}
.cap.folded .cap-text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.more{position:absolute;right:12px;bottom:14px;border:0;padding:0 0 0 28px;color:var(--ig-muted);background:linear-gradient(to right,transparent,var(--ig-bg) 26px);line-height:18px;font-size:14px}
.ig.failed{min-height:300px}.fail-box{margin:12px;border:1px solid var(--bad);background:var(--bad-soft);color:var(--ink);border-radius:10px;padding:12px 14px}.fail-box p{margin:4px 0 0}
/* the inspiring post */
.insp{display:flex;flex-direction:column;gap:8px}.insp .car{border-radius:10px;overflow:hidden}.insp .cell{background:#000}
.insp .dots i{background:var(--line)}.insp .dots i.on{background:var(--muted)}
.meta{font-size:13.5px}.nums{display:flex;gap:12px;font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums;flex-wrap:wrap}
.small-cap summary{font-size:13px;color:var(--muted);font-weight:600}.small-cap p{white-space:pre-line;font-size:13px;margin:6px 0 0;max-height:240px;overflow:auto}
/* working factors beside the original */
.why{display:flex;flex-direction:column;gap:6px;margin-top:6px}
.factors{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px;font-size:13.5px}
.f-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tr{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;border-radius:4px;padding:0 6px;background:var(--sunk)}
.tr-keep .tr{background:var(--ok-soft);color:var(--ok)}.tr-translate .tr{background:var(--accent-soft);color:var(--accent)}.tr-leave .tr{color:var(--muted)}.tr-leave .f-what{color:var(--muted)}
.slide-link{border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:0 8px;font-size:12px}.slide-link:hover{border-color:var(--muted)}
.f-what{font-weight:600}.f-effect,.f-rec,.f-why{font-size:13px}.f-why{color:var(--muted);font-style:italic}
/* recognized images */
.recs{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}.rec{display:grid;grid-template-columns:72px minmax(0,1fr);gap:10px;align-items:start;font-size:13.5px}
.rec img{width:72px;height:72px;object-fit:cover;border-radius:6px;background:var(--sunk)}
label.strike{flex-direction:row;align-items:center;gap:6px;font-weight:500;font-size:13px;margin-top:4px}label.strike input{accent-color:var(--bad)}
ul.wanted{margin:0;padding-left:18px;font-size:13.5px}ul.wanted li{margin-bottom:6px}ul.wanted code{overflow-wrap:anywhere}
/* side */
.block{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 16px;display:flex;flex-direction:column;gap:10px}
details.block{display:block}details.block>summary{cursor:pointer;font-weight:600;font-size:14px}details.block[open]>summary{margin-bottom:10px}
.review{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.verdicts{display:flex;gap:8px;flex-wrap:wrap}.verdicts button{border:1.5px solid var(--line);background:var(--surface);border-radius:999px;padding:6px 18px;font-weight:600;font-size:14px}
.verdicts button[aria-checked=true][data-v=right]{background:var(--ok-soft);border-color:var(--ok)}.verdicts button[aria-checked=true][data-v=partly]{background:var(--mid-soft);border-color:var(--mid)}.verdicts button[aria-checked=true][data-v=wrong]{background:var(--bad-soft);border-color:var(--bad)}
label{display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:14px}textarea{font:inherit;font-weight:400;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;resize:vertical}
.flags-box{background:var(--sunk);border:1px dashed var(--line);border-radius:12px;padding:12px 16px;color:var(--muted);font-size:13.5px}
.flags-box .fb-label{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;margin-bottom:6px}.flags-box ul{margin:0;padding-left:18px}.flags-box li{margin-bottom:6px}.flags-box p{margin:0}
.sub{font-weight:650;font-size:13px;margin:8px 0 4px}
ul.checks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13.5px}
ul.checks li{display:grid;grid-template-columns:42px minmax(0,1fr);gap:8px;align-items:start}
.mark{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;border-radius:4px;padding:1px 0;text-align:center}
li.pass .mark{background:var(--ok-soft);color:var(--ok)}li.fail .mark{background:var(--bad-soft);color:var(--bad)}
.note{color:var(--muted);font-size:13px;margin-top:2px}.pw{color:var(--muted);font-size:12.5px}
ul.fixes{margin:0;padding-left:18px;font-size:13.5px}ul.fixes li{margin-bottom:4px}
.chip{display:inline-block;font-size:11.5px;font-weight:600;border-radius:999px;padding:0 8px;background:var(--sunk);color:var(--muted);border:1px solid var(--line)}
.chip.to-writer{background:var(--blue-soft);color:var(--blue);border-color:var(--blue)}.chip.to-composer{background:var(--violet-soft);color:var(--violet);border-color:var(--violet)}
.chip.st-ready{background:var(--ok-soft);color:var(--ok);border-color:var(--ok)}.chip.st-fallback{background:var(--mid-soft);color:var(--mid);border-color:var(--mid)}
.tbl-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:13px}th{text-align:left;font-size:12px;color:var(--muted);font-weight:600;background:var(--sunk);padding:6px 10px;white-space:nowrap}td{padding:6px 10px;border-top:1px solid var(--line);vertical-align:top}
.charter-body{font-size:14px;max-width:900px}.charter-body h4{font-size:16px;margin:16px 0 6px}.charter-body h5{font-size:14px;margin:12px 0 4px}.charter-body p{margin:0 0 6px}.charter-body ul{margin:0 0 8px;padding-left:18px}.charter-body li{margin-bottom:3px}.sub-line{color:var(--muted);font-size:13px}
nav.foot{position:fixed;bottom:0;left:0;right:0;background:var(--bg);border-top:1px solid var(--line);padding:10px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px}
#summary{white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:12px}
@media (max-width:1180px){.cols{grid-template-columns:390px minmax(0,1fr)}.col-side{grid-column:1 / -1}}
@media (max-width:760px){header,main,.strip{padding-left:16px;padding-right:16px}.cols{grid-template-columns:minmax(0,1fr)}.ig{width:100%}.col-insp{max-width:390px}}
`;

function script(labId: string, ids: string[]): string {
  return `
const LAB_ID = ${inlineJson(labId)}; const IDS = ${inlineJson(ids)}; const KEY = 'wild-card-post-lab:' + LAB_ID;
let state = { labId: LAB_ID, updatedAt: null, reviews: {} };
try { const s = localStorage.getItem(KEY); if (s) { const x = JSON.parse(s); if (x && x.reviews) state = x; } } catch (e) {}
const items = [...document.querySelectorAll('.item')];
const thumbs = [...document.querySelectorAll('.strip button')];
let cur = 0;
function rev(id) { const r = state.reviews[id] || (state.reviews[id] = { verdict: null, note: '', strike: [] }); if (!Array.isArray(r.strike)) r.strike = []; return r; }
function save() { state.updatedAt = new Date().toISOString(); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} paint(); }
function paint() {
  const done = IDS.filter((id) => state.reviews[id] && state.reviews[id].verdict).length;
  document.getElementById('progress').textContent = done + ' of ' + IDS.length + ' reviewed';
  thumbs.forEach((t, i) => { t.classList.toggle('cur', i === cur); const r = state.reviews[IDS[i]]; if (r && r.verdict) t.dataset.v = r.verdict; else delete t.dataset.v; });
  document.getElementById('pos').textContent = 'Post ' + (cur + 1) + ' of ' + IDS.length;
  document.getElementById('summary').textContent = asText();
}
// carousels: swipe or scroll; arrows and dots follow
function setupCarousel(car) {
  const track = car.querySelector('.track'); const cells = track.children.length;
  const prev = car.querySelector('.prev'); const next = car.querySelector('.next'); const ci = car.querySelector('.ci');
  const dotsEl = car.nextElementSibling && car.nextElementSibling.classList.contains('dots') ? car.nextElementSibling : car.parentElement.querySelector('.ig-actions .dots');
  const at = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  const sync = () => { const i = at(); if (ci) ci.textContent = String(i + 1); if (prev) prev.hidden = i <= 0; if (next) next.hidden = i >= cells - 1; if (dotsEl) [...dotsEl.children].forEach((d, j) => d.classList.toggle('on', j === i)); };
  const go = (i) => { track.scrollTo({ left: Math.max(0, Math.min(cells - 1, i)) * track.clientWidth, behavior: 'smooth' }); };
  if (prev) prev.addEventListener('click', () => go(at() - 1));
  if (next) next.addEventListener('click', () => go(at() + 1));
  track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
  car.go = go; car.at = at; sync();
}
document.querySelectorAll('[data-car]').forEach(setupCarousel);
// captions fold after two lines, like Instagram
function fold(item) {
  item.querySelectorAll('.cap').forEach((cap) => {
    if (cap.dataset.open) return;
    const t = cap.querySelector('.cap-text'); const more = cap.querySelector('.more');
    cap.classList.add('folded');
    more.hidden = !(t.scrollHeight > t.clientHeight + 1);
    more.onclick = () => { cap.dataset.open = '1'; cap.classList.remove('folded'); more.hidden = true; };
  });
}
function show(i) {
  cur = (i + items.length) % items.length;
  items.forEach((el, j) => { el.hidden = j !== cur; if (j !== cur) el.querySelectorAll('video').forEach((v) => v.pause()); });
  fold(items[cur]);
  window.scrollTo({ top: 0 }); paint();
}
items.forEach((el) => {
  const id = el.dataset.id; const r = rev(id);
  el.querySelectorAll('.verdicts button').forEach((b) => {
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(r.verdict === b.dataset.v));
    b.addEventListener('click', () => { const x = rev(id); x.verdict = x.verdict === b.dataset.v ? null : b.dataset.v; el.querySelectorAll('.verdicts button').forEach((o) => o.setAttribute('aria-checked', String(x.verdict === o.dataset.v))); save(); });
  });
  el.querySelectorAll('textarea').forEach((t) => { t.value = r[t.dataset.f] || ''; t.addEventListener('input', () => { rev(id)[t.dataset.f] = t.value; save(); }); });
  el.querySelectorAll('[data-strike]').forEach((b) => {
    b.checked = r.strike.includes(b.dataset.strike);
    b.addEventListener('change', () => { const x = rev(id); const k = b.dataset.strike; x.strike = b.checked ? [...new Set([...x.strike, k])] : x.strike.filter((s) => s !== k); save(); });
  });
  el.querySelectorAll('.slide-link').forEach((b) => b.addEventListener('click', () => {
    const car = el.querySelector('.col-insp [data-car]'); if (car && car.go) car.go(Number(b.dataset.slide) - 1);
  }));
});
const WORD = { right: 'Right', partly: 'Partly', wrong: 'Wrong' };
function asText() {
  return ['Post lab ' + LAB_ID, ''].concat(items.map((el, i) => {
    const r = state.reviews[el.dataset.id] || {};
    const strike = (r.strike || []).length ? ['Strike from the recognized bank: ' + r.strike.join(', ')] : [];
    return [(i + 1) + '. ' + el.dataset.title + ' (' + el.dataset.id + ', inspired by ' + el.dataset.handle + ')', 'Verdict: ' + (WORD[r.verdict] || 'not reviewed'), 'Note: ' + (r.note || '')].concat(strike, ['']).join('\\n');
  })).join('\\n');
}
thumbs.forEach((t, i) => t.addEventListener('click', () => show(i)));
document.getElementById('prev').addEventListener('click', () => show(cur - 1));
document.getElementById('next').addEventListener('click', () => show(cur + 1));
document.addEventListener('keydown', (e) => {
  if (/TEXTAREA|INPUT/.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const car = items[cur].querySelector('.col-ours [data-car]');
  if (e.key === 'ArrowRight' && car && car.go) { car.go(car.at() + 1); e.preventDefault(); }
  if (e.key === 'ArrowLeft' && car && car.go) { car.go(car.at() - 1); e.preventDefault(); }
  if (e.key === 'j' || e.key === 'J') show(cur + 1);
  if (e.key === 'k' || e.key === 'K') show(cur - 1);
});
document.getElementById('copy').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(asText()); b.textContent = 'Copied'; } catch (err) { b.textContent = 'Copy failed: use the text below'; }
  setTimeout(() => { b.textContent = 'Copy all reviews'; }, 2000);
});
show(0);
`;
}

export function renderPostLab(a: { labId: string; title: string; items: PostLabItem[]; pageDir: string }): string {
  const rendered = a.items.map((it, i) => itemHtml(it, i, a.pageDir));
  const strip = rendered
    .map((r, i) => `<button type="button" aria-label="Post ${i + 1}: ${esc(r.title)}" title="${esc(r.title)}"><span class="n">${i + 1}</span>${r.thumb ? `<img src="${r.thumb}" alt="">` : '<span style="display:block;aspect-ratio:4/5"></span>'}<span class="st"></span></button>`)
    .join('');
  const cost = a.items.reduce((s, it) => s + (it.post?.costUsd ?? 0), 0);
  const made = a.items.filter((it) => it.post).length;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)}</title><style>${CSS}</style></head>
<body>
<header><div><h1>${esc(a.title)}</h1><div class="muted small">Is each finished post right? Give a verdict and say why. Saves in this browser. ${made} of ${a.items.length} posts, $${cost.toFixed(2)} of model calls. <kbd>←</kbd> <kbd>→</kbd> frames · <kbd>J</kbd> <kbd>K</kbd> posts</div></div>
<div class="bar"><span class="progress" id="progress"></span><button type="button" class="btn primary" id="copy">Copy all reviews</button></div></header>
<div class="strip" aria-label="Posts">${strip}</div>
<main>${rendered.map((r) => r.html).join('\n')}
<details><summary class="muted">All reviews as text</summary><div id="summary"></div></details></main>
<nav class="foot"><button type="button" class="btn" id="prev">← Previous post</button><span class="progress" id="pos"></span><button type="button" class="btn" id="next">Next post →</button></nav>
<script>${script(a.labId, a.items.map((it) => it.key))}</script>
</body></html>`;
}

export async function writePostLab(file: string, a: { labId: string; title: string; items: PostLabItem[] }): Promise<string> {
  await writeFile(file, renderPostLab({ ...a, pageDir: path.dirname(file) }));
  return file;
}
