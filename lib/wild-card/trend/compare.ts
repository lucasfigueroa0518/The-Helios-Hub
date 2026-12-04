/**
 * The Jev-vs-Haiku page for Lucas: every judged post's images, then both judges' answers next to
 * each other in plain words, with the questions they disagree on most highlighted. He is not
 * checking against labels; he picks who did the better job, per post and on the two lists of 15.
 *
 * Picks save through a pluggable pair of functions (default: localStorage), and "Export picks"
 * always downloads them as JSON.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { formatLine } from './judge/post';
import { questionCatalog, SAME_TOPIC_P_KEY } from './judge/questions';
import { answerWords, esc, gateWords, imageHref, inlineJson, labelFor, page, pct, usd } from './html';
import type { FactSheet, Judgement, Post, PostImages, Ranked } from './types';

export interface JudgeRun {
  judgements: Judgement[];
  ranked: Ranked[];
}

export interface CompareInput {
  runId: string;
  runDir: string;
  posts: Post[];
  facts: FactSheet[];
  images: PostImages[];
  jev: JudgeRun;
  haiku: JudgeRun;
  /**
   * Where picks go. Each is the source of a JS function expression: `save` gets the picks object,
   * `load` returns the saved one or null. Default: this browser's localStorage.
   */
  picksStore?: { save: string; load: string };
}

export type PostPick = 'jev' | 'haiku' | 'same' | 'both-wrong';

const DEFAULT_STORE = {
  save: `(picks) => { try { localStorage.setItem('wild-card-compare:' + picks.runId, JSON.stringify(picks)); } catch (e) {} }`,
  load: `(runId) => { try { const s = localStorage.getItem('wild-card-compare:' + runId); return s ? JSON.parse(s) : null; } catch (e) { return null; } }`,
};

/** How far apart two answers are, 0–1: scores over 9 steps, probabilities as is, choices same or not. */
export function answerDistance(key: string, a: number | string | undefined, b: number | string | undefined): number {
  if (a === undefined || b === undefined) return 0;
  if (typeof a === 'string' || typeof b === 'string') return a === b ? 0 : 1;
  const kind = questionCatalog().get(key)?.kind;
  return kind === 'score' ? Math.abs(a - b) / 9 : Math.abs(a - b);
}

/** Highlight threshold: answers this far apart are a real disagreement. */
export const DISAGREE_AT = 0.3;

export function disagreements(jev: Judgement | undefined, haiku: Judgement | undefined): { key: string; distance: number }[] {
  if (!jev || !haiku) return [];
  const keys = new Set([...Object.keys(jev.answers), ...Object.keys(haiku.answers)]);
  keys.delete(SAME_TOPIC_P_KEY);
  const order = [...questionCatalog().keys()];
  const place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...keys]
    .map((key) => ({ key, distance: answerDistance(key, jev.answers[key], haiku.answers[key]) }))
    .sort((x, y) => y.distance - x.distance || place(x.key) - place(y.key));
}

const SUMMARY_KEYS = ['content_fits', 'pop_moment', 'format_travels', 'taste_ours', 'personal', 'make_content', 'make_format', 'make_taste'];

function verdict(r: Ranked | undefined): string {
  if (!r) return 'not ranked';
  if (r.failedGate) return `Cuts it: ${labelFor(r.failedGate).toLowerCase()} (${gateWords(r.gates[r.failedGate]!)})`;
  if (r.lane === 'ask-us') return `Sends it to "Ask us" (#${r.rank})`;
  return r.picked ? `Picks it (#${r.rank} of the 15)` : `Passes on it (ranked #${r.rank}, outside the 15)`;
}

const CARRIED_WORDS: Record<string, string> = {
  carried_content: 'what it says',
  carried_format: 'how it is arranged',
  carried_taste: 'how well it is made',
  carried_circumstance: 'who posted it, or luck',
};
const BUCKET_WORDS: Record<string, string> = { content: 'its story or angle', format: 'its format', taste: 'its look and craft' };

/** One sentence of what the judge thinks, from its answers: why it worked, audience fit, what to borrow. */
export function plainRead(j: Judgement, r: Ranked | undefined): string {
  const num = (k: string) => (typeof j.answers[k] === 'number' ? (j.answers[k] as number) : 0);
  const carried = Object.keys(CARRIED_WORDS).sort((a, b) => num(b) - num(a))[0]!;
  const fit = num('content_fits');
  const fitWords = fit >= 0.65 ? 'fits our audience' : fit >= 0.35 ? 'might fit our audience' : "doesn't fit our audience";
  const buckets = r ? (Object.entries(r.buckets) as [string, number][]).sort((a, b) => b[1] - a[1]) : [];
  const best = buckets[0];
  const borrow = best && best[1] >= 0.1 ? `best thing to borrow: ${BUCKET_WORDS[best[0]]}` : 'little we could borrow';
  return `Worked mostly because of ${CARRIED_WORDS[carried]}; ${fitWords}; ${borrow}.`;
}

function judgeColumn(name: string, j: Judgement | undefined, r: Ranked | undefined, hot: Set<string>): string {
  if (!j) return `<div class="col"><h3>${name}</h3><p class="muted">No answers (the call failed).</p></div>`;
  const line = (key: string) => `<tr${hot.has(key) ? ' class="hl"' : ''}><td>${esc(labelFor(key))}</td><td>${esc(answerWords(key, j.answers[key]))}</td></tr>`;
  const failing = r ? Object.entries(r.gates).filter(([, g]) => g !== 'pass') : [];
  const gates = failing.length ? failing.map(([k, g]) => `${esc(labelFor(k))}: ${esc(gateWords(g))}`).join('<br>') : 'all gates pass';
  return `<div class="col">
<h3>${name}</h3>
<p><b>${esc(verdict(r))}</b></p>
<p>${esc(plainRead(j, r))} <span class="muted">(${r ? pct(r.usefulness) : '–'} useful)</span></p>
<details><summary>${name}'s numbers</summary>
<p class="muted">usefulness ${r ? pct(r.usefulness) : '–'} · overall ${esc(answerWords('overall_useful', j.answers.overall_useful))}</p>
<p class="muted">Buckets: content ${r ? r.buckets.content.toFixed(2) : '–'} · format ${r ? r.buckets.format.toFixed(2) : '–'} · taste ${r ? r.buckets.taste.toFixed(2) : '–'}</p>
<table>
<tr><th colspan="2">What carried it</th></tr>
${['carried_content', 'carried_format', 'carried_taste', 'carried_circumstance'].map(line).join('')}
<tr><th colspan="2">Take and make</th></tr>
${SUMMARY_KEYS.map(line).join('')}
</table>
<p class="muted" style="margin-top:8px">Gates: ${gates}</p>
</details>
</div>`;
}

/** A pick group; the page script paints the saved choice on load. */
function buttons(name: string, options: [string, string][]): string {
  return `<div class="picks" data-pick="${esc(name)}">${options
    .map(([v, label]) => `<button type="button" data-value="${esc(v)}" aria-pressed="false">${esc(label)}</button>`)
    .join('')}</div>`;
}

const POST_OPTIONS: [PostPick, string][] = [
  ['jev', 'Jev better'],
  ['haiku', 'Haiku better'],
  ['same', 'Same'],
  ['both-wrong', 'Both wrong'],
];

const OVERALL_OPTIONS: [PostPick, string][] = [
  ['jev', "Jev's list better"],
  ['haiku', "Haiku's list better"],
  ['same', 'Same'],
  ['both-wrong', 'Both wrong'],
];

const EXTRA_CSS = `
.grid2 { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
.col { min-width:0; }
.picks { display:flex; gap:8px; flex-wrap:wrap; margin-top:12px; }
.picks button { font:inherit; padding:6px 12px; border-radius:8px; border:1px solid var(--line); background:var(--surface); color:var(--ink); cursor:pointer; }
.picks button[aria-pressed="true"] { border-color:var(--accent); background:var(--accent); color:#fff; }
.toolbar { position:sticky; top:0; z-index:2; background:var(--bg); padding:10px 0; border-bottom:1px solid var(--line); display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
.toolbar button { font:inherit; padding:6px 12px; border-radius:8px; border:1px solid var(--accent); background:var(--surface); color:var(--accent); cursor:pointer; }
ol.list15 { padding-left:22px; margin:6px 0; }
ol.list15 li { margin:4px 0; }
@media (max-width:760px) { .grid2 { grid-template-columns:1fr; } }
`;

function script(runId: string, store: { save: string; load: string }, total: number): string {
  return `
const RUN_ID = ${inlineJson(runId)};
const TOTAL = ${total};
const savePicks = (${store.save});
const loadPicks = (${store.load});
let picks = loadPicks(RUN_ID) || { runId: RUN_ID, posts: {}, overall: null };
picks.runId = RUN_ID;
picks.posts = picks.posts || {};
function paint() {
  document.querySelectorAll('.picks').forEach((group) => {
    const name = group.getAttribute('data-pick');
    const value = name === 'overall' ? picks.overall : picks.posts[name];
    group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-value') === value)));
  });
  const done = Object.keys(picks.posts).length;
  document.getElementById('progress').textContent = done + ' of ' + TOTAL + ' posts picked' + (picks.overall ? ' · overall picked' : '');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.picks button');
  if (!b) return;
  const name = b.parentElement.getAttribute('data-pick');
  const value = b.getAttribute('data-value');
  if (name === 'overall') picks.overall = picks.overall === value ? null : value;
  else if (picks.posts[name] === value) delete picks.posts[name];
  else picks.posts[name] = value;
  picks.updatedAt = new Date().toISOString();
  savePicks(picks);
  paint();
});
document.getElementById('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(picks, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'compare-picks-' + RUN_ID + '.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
});
paint();
`;
}

export function renderComparePage(input: CompareInput): string {
  const posts = new Map(input.posts.map((p) => [p.id, p]));
  const images = new Map(input.images.map((i) => [i.postId, i.files]));
  const pick = (run: JudgeRun) => ({
    j: new Map(run.judgements.map((j) => [j.postId, j])),
    r: new Map(run.ranked.map((r) => [r.postId, r])),
  });
  const jev = pick(input.jev);
  const haiku = pick(input.haiku);
  const cost = (run: JudgeRun) => run.judgements.reduce((s, j) => s + j.costUsd, 0);
  const link = (id: string) => {
    const p = posts.get(id);
    return p ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener">@${esc(p.username)}</a>` : esc(id);
  };
  const thumb = (id: string, max: number, h = 110) =>
    (images.get(id) ?? [])
      .slice(0, max)
      .map((f) => `<img loading="lazy" style="height:${h}px" src="${esc(imageHref(f, input.runDir))}" alt="">`)
      .join('');

  // Posts the judges split on come first, then the ones both picked, then the rest.
  const group = (id: string) => {
    const a = jev.r.get(id)?.picked ?? false;
    const b = haiku.r.get(id)?.picked ?? false;
    return a !== b ? 0 : a ? 1 : 2;
  };
  const meanUse = (id: string) => ((jev.r.get(id)?.usefulness ?? 0) + (haiku.r.get(id)?.usefulness ?? 0)) / 2;
  const facts = [...input.facts].sort((a, b) => group(a.postId) - group(b.postId) || meanUse(b.postId) - meanUse(a.postId) || a.postId.localeCompare(b.postId));

  const list15 = (run: ReturnType<typeof pick>, other: ReturnType<typeof pick>) => {
    const items = [...run.r.values()].filter((r) => r.picked).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    if (!items.length) return '<p class="muted">Nothing picked.</p>';
    return `<ol class="list15">${items
      .map((r) => `<li>${link(r.postId)} <span class="muted">${pct(r.usefulness)}</span>${other.r.get(r.postId)?.picked ? ' <span class="pill">both</span>' : ''}</li>`)
      .join('')}</ol>`;
  };

  const sections = facts
    .map((f) => {
      const id = f.postId;
      const jj = jev.j.get(id);
      const hj = haiku.j.get(id);
      const ranked = disagreements(jj, hj);
      const top = ranked.filter((d) => d.distance >= DISAGREE_AT).slice(0, 3);
      const hot = new Set(ranked.filter((d) => d.distance >= DISAGREE_AT).map((d) => d.key));
      const tag = ['They split on picking it', 'Both picked it', 'Neither picked it'][group(id)]!;
      const disagreeHtml = top.length
        ? `<p><b>Where they disagree most:</b></p><ul>${top
            .map((d) => `<li>${esc(labelFor(d.key))}: Jev ${esc(answerWords(d.key, jj?.answers[d.key]))} · Haiku ${esc(answerWords(d.key, hj?.answers[d.key]))}</li>`)
            .join('')}</ul>`
        : '<p class="muted">They broadly agree.</p>';
      const allRows = ranked
        .map((d) => `<tr${d.distance >= DISAGREE_AT ? ' class="hl"' : ''}><td>${esc(labelFor(d.key))}</td><td>${esc(answerWords(d.key, jj?.answers[d.key]))}</td><td>${esc(answerWords(d.key, hj?.answers[d.key]))}</td></tr>`)
        .join('');
      return `<section class="card" id="${esc(id)}">
<h3>${link(id)} <span class="muted">· ${esc(formatLine(f))} · score ${f.score.toFixed(1)} · ${Math.floor(f.ageDays)} d old</span> <span class="pill">${esc(tag)}</span></h3>
<div class="thumbs">${thumb(id, 6)}</div>
<div class="grid2">
${judgeColumn('Jev', jj, jev.r.get(id), hot)}
${judgeColumn('Haiku', hj, haiku.r.get(id), hot)}
</div>
<details><summary>Where they disagree, and every answer side by side</summary>${disagreeHtml}<table><tr><th>Question</th><th>Jev</th><th>Haiku</th></tr>${allRows}</table></details>
<p style="margin:10px 0 0"><b>Who read this post better?</b></p>
${buttons(id, POST_OPTIONS)}
</section>`;
    })
    .join('\n');

  const body = `
<h1>Jev or Haiku?</h1>
<p class="lede">Run ${esc(input.runId)}. Two AI judges, Jev and Haiku, each looked at the same ${facts.length} posts and decided which ones are worth borrowing from for our page. You decide which judge reads posts better. There are no right answers to match: go with your gut.</p>
<div class="card"><b>How to use this page</b><ol style="margin:6px 0 0 18px;padding:0">
<li>Look at a post's images (click the handle to open it on Instagram).</li>
<li>Read each judge's verdict and its one-line reason, side by side.</li>
<li>Click who read it better: Jev, Haiku, Same, or Both wrong. Posts they split on come first; 10 to 15 posts are enough.</li>
<li>Skim the two lists of 15 below and pick the better list overall. Then press Export picks.</li>
</ol><p class="muted" style="margin:6px 0 0">The scores behind each verdict are folded under "numbers" if you want them.</p></div>
<p>Jev cost <b>${usd(cost(input.jev))}</b> for ${input.jev.judgements.length} posts · Haiku cost <b>${usd(cost(input.haiku))}</b> for ${input.haiku.judgements.length} posts.</p>
<div class="toolbar"><span id="progress" class="muted"></span><button type="button" id="export">Export picks</button></div>

<h2>The two lists of 15</h2>
<div class="grid2">
<div class="card"><h3>Jev's picks</h3>${list15(jev, haiku)}</div>
<div class="card"><h3>Haiku's picks</h3>${list15(haiku, jev)}</div>
</div>
<div class="card"><b>Which list is better overall?</b>
${buttons('overall', OVERALL_OPTIONS)}
</div>

<h2>Post by post</h2>
${sections}
`;
  return page(`Jev or Haiku: ${input.runId}`, body, EXTRA_CSS, script(input.runId, input.picksStore ?? DEFAULT_STORE, facts.length));
}

/** Write the comparison page into the run folder; returns its path. */
export async function writeComparePage(input: CompareInput, fileName = 'compare.html'): Promise<string> {
  await mkdir(input.runDir, { recursive: true });
  const file = path.join(input.runDir, fileName);
  await writeFile(file, renderComparePage(input), 'utf8');
  return file;
}
