/**
 * The Jev-vs-Haiku reviewer for Lucas. One post at a time: its images large on the left, the two
 * judges' reads in one aligned table on the right, and a pick bar fixed at the bottom (keys J, H,
 * S, B; arrows move). A strip of every post's thumbnail under the header shows where he is and
 * what he has picked. A second tab lays the two lists of 15 side by side for the overall pick.
 * He is not checking against labels; he picks who did the better job.
 *
 * Picks save through a pluggable pair of functions (default: localStorage), and "Export picks"
 * always downloads them as JSON: { runId, posts: { [postId]: pick }, overall, updatedAt }.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { formatLine } from './judge/post';
import { questionCatalog, SAME_TOPIC_P_KEY } from './judge/questions';
import { answerWords, esc, gateWords, imageHref, inlineJson, labelFor, pct, usd } from './html';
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

type VerdictKind = 'pick' | 'pass' | 'cut' | 'ask' | 'none';
interface Verdict {
  kind: VerdictKind;
  word: string;
  detail: string;
}

function verdict(j: Judgement | undefined, r: Ranked | undefined): Verdict {
  if (!j || !r) return { kind: 'none', word: 'No answer', detail: 'The call failed for this post.' };
  if (r.failedGate) return { kind: 'cut', word: 'Cuts it', detail: `${labelFor(r.failedGate)} (${gateWords(r.gates[r.failedGate]!)})` };
  if (r.lane === 'ask-us') return { kind: 'ask', word: 'Asks us', detail: 'A personal post: sent to the "Ask us" lane' };
  return r.picked
    ? { kind: 'pick', word: 'Picks it', detail: `#${r.rank} of the 15` }
    : { kind: 'pass', word: 'Passes', detail: `Ranked #${r.rank}, outside the 15` };
}

const CARRIED_WORDS: Record<string, string> = {
  carried_content: 'What it says',
  carried_format: 'How it is arranged',
  carried_taste: 'How well it is made',
  carried_circumstance: 'Who posted it, or luck',
};
const BUCKET_WORDS: Record<string, string> = { content: 'Its story or angle', format: 'Its format', taste: 'Its look and craft' };

/** A judge's read of one post in plain words: why it worked, audience fit, what to borrow, usefulness. */
export function judgeRead(j: Judgement | undefined, r: Ranked | undefined): { why: string; fit: string; borrow: string; useful: string } {
  if (!j) return { why: '–', fit: '–', borrow: '–', useful: '–' };
  const num = (k: string) => (typeof j.answers[k] === 'number' ? (j.answers[k] as number) : 0);
  const carried = Object.keys(CARRIED_WORDS).sort((a, b) => num(b) - num(a))[0]!;
  const fit = num('content_fits');
  const best = r ? (Object.entries(r.buckets) as [string, number][]).sort((a, b) => b[1] - a[1])[0] : undefined;
  return {
    why: CARRIED_WORDS[carried]!,
    fit: fit >= 0.65 ? 'Yes' : fit >= 0.35 ? 'Maybe' : 'No',
    borrow: best && best[1] >= 0.1 ? BUCKET_WORDS[best[0]]! : 'Little to borrow',
    useful: r ? pct(r.usefulness) : '–',
  };
}

const POST_OPTIONS: [PostPick, string, string][] = [
  ['jev', 'Jev better', 'J'],
  ['haiku', 'Haiku better', 'H'],
  ['same', 'Same', 'S'],
  ['both-wrong', 'Both wrong', 'B'],
];

const OVERALL_OPTIONS: [PostPick, string][] = [
  ['jev', "Jev's list better"],
  ['haiku', "Haiku's list better"],
  ['same', 'Same'],
  ['both-wrong', 'Both wrong'],
];

/** Lucide icon paths, drawn inline. */
const ICON_PATHS: Record<string, string> = {
  pick: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  pass: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/>',
  cut: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  ask: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  none: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
};
const icon = (name: string) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

const CSS = (fontHref: string) => `
@font-face { font-family:"Pragmatica Extended"; src:url("${fontHref}") format("woff2"); font-weight:700; font-display:swap; }
:root {
  --canvas:#fafafa; --surface:#ffffff; --sunken:#f5f5f5; --hover:#f0f0f0; --line:#e5e5e5; --line-strong:#d4d4d4;
  --ink:#171717; --muted:#525252; --subtle:#737373;
  --signal:#ff5e1a; --signal-deep:#e54e0f; --signal-ink:#b8410c; --signal-wash:#ffece3;
  --ease:cubic-bezier(0.16, 1, 0.3, 1);
}
* { box-sizing:border-box; }
[hidden] { display:none !important; }
body { margin:0; background:var(--canvas); color:var(--ink); font:14px/1.5 Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased; }
::selection { background:var(--signal-wash); color:var(--ink); }
:focus-visible { outline:2px solid var(--signal-ink); outline-offset:2px; }
a { color:var(--ink); text-decoration-color:var(--line-strong); text-underline-offset:3px; }
a:hover { text-decoration-color:var(--ink); }
button { font:inherit; color:inherit; }
svg.i { width:16px; height:16px; flex:none; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
.sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }

.top { position:sticky; top:0; z-index:5; background:var(--surface); border-bottom:1px solid var(--line); }
.bar { max-width:1320px; margin:0 auto; padding:14px 24px 10px; display:flex; align-items:center; gap:28px; flex-wrap:wrap; }
.title h1 { margin:0; font:700 24px/1.2 "Pragmatica Extended", Roboto, -apple-system, sans-serif; }
.title p { margin:3px 0 0; font-size:14px; color:var(--muted); }
.seg { display:inline-flex; gap:2px; padding:2px; background:var(--sunken); border:1px solid var(--line); border-radius:6px; }
.seg button { height:28px; padding:0 14px; border:0; border-radius:6px; background:transparent; color:var(--muted); font-size:12px; font-weight:500; cursor:pointer; }
.seg button:hover { color:var(--ink); }
.seg button[aria-selected="true"] { background:var(--ink); color:#fff; }
.meter { margin-left:auto; display:flex; white-space:nowrap; align-items:center; gap:12px; font-size:12px; color:var(--muted); }
.track { width:120px; height:6px; border-radius:999px; background:var(--hover); overflow:hidden; }
.fill { display:block; width:0; height:100%; border-radius:inherit; background:var(--signal); transition:width .25s var(--ease); }
.btn { display:inline-flex; align-items:center; gap:6px; height:32px; padding:0 14px; border:1px solid var(--line-strong); border-radius:6px; background:var(--surface); font-weight:500; cursor:pointer; }
.btn:hover { background:var(--hover); }
.btn.primary { background:var(--signal); border-color:var(--signal); color:#fff; }
.btn.primary:hover { background:var(--signal-deep); border-color:var(--signal-deep); }

.strip { max-width:1320px; margin:0 auto; padding:4px 24px 12px; display:flex; align-items:center; gap:6px; overflow-x:auto; scrollbar-width:thin; scrollbar-color:var(--line-strong) transparent; }
.glabel { flex:none; padding:0 4px 0 14px; font-size:12px; font-weight:500; color:var(--muted); white-space:nowrap; }
.glabel:first-child { padding-left:0; }
.tile { position:relative; flex:none; width:36px; height:45px; padding:0; overflow:hidden; border:1px solid var(--line); border-radius:6px; background:var(--sunken); cursor:pointer; }
.tile img { display:block; width:100%; height:100%; object-fit:cover; }
.tile:hover { border-color:var(--ink); }
.tile[aria-current="true"] { outline:2px solid var(--signal); outline-offset:1px; }
.tile .done { position:absolute; top:2px; right:2px; width:16px; height:16px; display:none; place-items:center; border-radius:50%; background:var(--ink); color:#fff; border:1.5px solid var(--surface); }
.tile[data-picked] .done { display:grid; }
.tile .done svg { width:9px; height:9px; stroke-width:3.5; }

.view { max-width:1320px; margin:0 auto; padding:24px 24px 120px; }
.post { display:grid; grid-template-columns:minmax(0, 5fr) minmax(0, 6fr); gap:32px; align-items:start; }
.stage { position:relative; margin:0; height:clamp(320px, calc(100vh - 300px), 660px); display:grid; place-items:center; overflow:hidden; background:var(--sunken); border:1px solid var(--line); border-radius:12px; cursor:pointer; }
.stage img { position:absolute; inset:0; display:block; width:100%; height:100%; object-fit:contain; }
.stage .empty { color:var(--subtle); font-size:12px; }
.film { display:flex; gap:6px; margin-top:8px; overflow-x:auto; padding:3px; }
.frame { flex:none; width:44px; height:55px; padding:0; overflow:hidden; border:1px solid var(--line); border-radius:6px; background:var(--sunken); cursor:pointer; opacity:.6; transition:opacity .15s var(--ease); }
.frame:hover { opacity:1; }
.frame img { display:block; width:100%; height:100%; object-fit:cover; }
.frame[aria-pressed="true"] { opacity:1; outline:2px solid var(--ink); outline-offset:1px; }

.head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.handle { display:inline-flex; align-items:center; gap:6px; font-size:16px; font-weight:600; text-decoration:none; }
.handle:hover { text-decoration:underline; }
.handle svg { color:var(--subtle); }
.badge { display:inline-flex; align-items:center; height:22px; padding:0 8px; border:1px solid var(--line); border-radius:999px; background:var(--surface); color:var(--muted); font-size:12px; font-weight:500; }
.meta { margin:4px 0 0; color:var(--muted); }
.caption { margin:12px 0 0; max-width:70ch; color:var(--muted); white-space:pre-line; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
.caption.open { display:block; }
.more { margin-top:2px; padding:0; border:0; background:none; font-size:12px; text-decoration:underline; text-decoration-color:var(--line-strong); text-underline-offset:3px; cursor:pointer; }

.panel { margin-top:20px; overflow:hidden; background:var(--surface); border:1px solid var(--line); border-radius:12px; }
.vs { width:100%; border-collapse:collapse; table-layout:fixed; }
.vs col.q { width:148px; }
.vs th, .vs td { padding:10px 16px; text-align:left; vertical-align:top; border-top:1px solid var(--line); }
.vs thead th { border-top:0; padding:10px 16px; background:var(--sunken); font-size:14px; font-weight:600; }
.vs tbody th { padding-top:12px; font-size:12px; font-weight:500; color:var(--muted); }
.vs tr.differs td { font-weight:500; }
.vs tr.verdict td { padding-top:14px; padding-bottom:14px; }
.vs tr.group th { padding:8px 16px; background:var(--sunken); font-size:12px; font-weight:600; color:var(--muted); }
.vs td.quiet { color:var(--muted); }
.v { display:flex; align-items:center; gap:8px; font-size:16px; font-weight:600; line-height:1.25; }
.v svg { width:18px; height:18px; }
.v.pass, .v.cut, .v.none { color:var(--muted); }
.vd { display:block; margin-top:4px; font-size:12px; font-weight:400; color:var(--muted); }
details.all summary { display:flex; align-items:center; gap:6px; padding:10px 16px; border-top:1px solid var(--line); font-size:12px; color:var(--muted); cursor:pointer; list-style:none; }
details.all summary::-webkit-details-marker { display:none; }
details.all summary:hover { color:var(--ink); }
details.all summary svg { transition:transform .15s var(--ease); }
details.all[open] summary svg { transform:rotate(90deg); }

.pickbar { position:fixed; left:0; right:0; bottom:0; z-index:5; background:var(--surface); border-top:1px solid var(--line); }
.pickbar .inner { max-width:1320px; margin:0 auto; padding:12px 24px; display:flex; align-items:center; gap:20px; flex-wrap:wrap; }
.ask b { display:block; font-weight:600; }
.ask span { font-size:12px; color:var(--muted); }
.choices { display:flex; gap:8px; flex-wrap:wrap; }
.choice { display:inline-flex; align-items:center; gap:8px; height:40px; padding:0 16px 0 9px; border:1px solid var(--line-strong); border-radius:6px; background:var(--surface); font-weight:500; cursor:pointer; transition:background-color .15s var(--ease), border-color .15s var(--ease), color .15s var(--ease); }
.choice:hover { background:var(--hover); }
.choice kbd { display:inline-grid; place-items:center; min-width:22px; height:22px; padding:0 4px; border:1px solid var(--line); border-radius:6px; background:var(--sunken); font:inherit; font-size:12px; font-weight:600; color:var(--muted); }
.choice[aria-pressed="true"] { background:var(--signal); border-color:var(--signal); color:#fff; }
.choice[aria-pressed="true"] kbd { background:rgba(255,255,255,.18); border-color:rgba(255,255,255,.4); color:#fff; }
.choice.flash { animation:flash .35s var(--ease); }
@keyframes flash { from { background:var(--signal-deep); transform:scale(.96); } to { background:var(--signal); transform:none; } }
.step { margin-left:auto; display:flex; align-items:center; gap:8px; font-size:12px; color:var(--muted); }
.icon-btn { width:32px; height:32px; display:grid; place-items:center; border:1px solid var(--line-strong); border-radius:6px; background:var(--surface); cursor:pointer; }
.icon-btn:hover { background:var(--hover); }
.icon-btn:disabled { opacity:.55; cursor:default; background:var(--surface); }

.lead { margin:0 0 20px; max-width:70ch; color:var(--muted); }
.lists { display:grid; grid-template-columns:1fr 1fr; gap:24px; align-items:start; }
.lists .panel { margin-top:0; }
.phead { display:flex; align-items:baseline; gap:10px; padding:14px 16px; border-bottom:1px solid var(--line); }
.phead h2 { margin:0; font-size:16px; font-weight:600; }
.phead span { font-size:12px; color:var(--muted); }
ol.l15 { margin:0; padding:0; list-style:none; }
ol.l15 li + li { border-top:1px solid var(--line); }
.row { width:100%; display:grid; grid-template-columns:24px 40px minmax(0, 1fr) auto; gap:12px; align-items:center; padding:8px 16px; border:0; background:none; text-align:left; cursor:pointer; }
.row:hover { background:var(--hover); }
.row .n { text-align:right; font-size:12px; color:var(--subtle); }
.row img, .row .noimg { display:block; width:40px; height:50px; object-fit:cover; border:1px solid var(--line); border-radius:6px; background:var(--sunken); }
.row .who { min-width:0; }
.row .who b { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; }
.row .who span { font-size:12px; color:var(--muted); }
.row .u { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--muted); }
.nothing { margin:0; padding:16px; color:var(--muted); }
.overall { margin-top:24px; padding:20px 24px; display:flex; align-items:center; gap:20px; flex-wrap:wrap; }
.overall .btn { margin-left:auto; height:40px; padding:0 18px; }
.cost { margin:16px 0 0; font-size:12px; color:var(--muted); }

@media (max-width:960px) {
  .post, .lists { grid-template-columns:minmax(0, 1fr); }
  .stage { height:min(62vh, 520px); }
  .meter .track { display:none; }
  .step { margin-left:0; }
}
@media (max-width:640px) {
  .top { position:static; }
  .bar { gap:12px; padding:12px 16px 8px; }
  .strip, .view { padding-left:16px; padding-right:16px; }
  .pickbar .inner { gap:8px; padding:8px 12px; }
  .pickbar .ask, .choice kbd { display:none; }
  .choices { gap:6px; }
  .choice { height:36px; padding:0 10px; font-size:12px; }
  .step { margin-left:auto; }
  .vs col.q { width:104px; }
  .vs th, .vs td { padding:8px 10px; }
}
@media (prefers-reduced-motion:reduce) { *, *::before, *::after { animation:none !important; transition:none !important; } }
`;

function script(runId: string, store: { save: string; load: string }, ids: string[]): string {
  return `
const RUN_ID = ${inlineJson(runId)};
const IDS = ${inlineJson(ids)};
const TOTAL = IDS.length;
const savePicks = (${store.save});
const loadPicks = (${store.load});
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let picks = loadPicks(RUN_ID) || { runId: RUN_ID, posts: {}, overall: null };
picks.runId = RUN_ID;
picks.posts = picks.posts || {};
let cur = 0;
let pending = null;
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const articles = $$('article.post');
const tiles = $$('.tile');

function save() { picks.updatedAt = new Date().toISOString(); savePicks(picks); }

function setView(v) {
  $('#view-posts').hidden = v !== 'posts';
  $('#view-lists').hidden = v !== 'lists';
  $('#pickbar').hidden = v !== 'posts';
  $$('.seg button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  if (v === 'lists') { history.replaceState(null, '', '#lists'); window.scrollTo(0, 0); }
}

function show(i) {
  cur = Math.max(0, Math.min(TOTAL - 1, i));
  articles.forEach((a, k) => { a.hidden = k !== cur; });
  tiles.forEach((t, k) => t.setAttribute('aria-current', String(k === cur)));
  tiles[cur] && tiles[cur].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  history.replaceState(null, '', '#post-' + (cur + 1));
  setView('posts');
  window.scrollTo(0, 0);
  paint();
}

function paint() {
  const value = picks.posts[IDS[cur]];
  $$('#pickbar .choice').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));
  $$('#view-lists .choice').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === picks.overall)));
  tiles.forEach((t, k) => { if (picks.posts[IDS[k]]) t.setAttribute('data-picked', ''); else t.removeAttribute('data-picked'); });
  const done = IDS.filter((id) => picks.posts[id]).length;
  $('#progress').textContent = done + ' of ' + TOTAL + ' picked';
  $('#fill').style.width = (100 * done / TOTAL) + '%';
  $('#position').textContent = (cur + 1) + ' of ' + TOTAL;
  $('#prev').disabled = cur === 0;
  $('#next').disabled = cur === TOTAL - 1;
}

function advance() {
  for (let k = cur + 1; k < TOTAL; k++) if (!picks.posts[IDS[k]]) return show(k);
  setView('lists');
}

function choose(value, button) {
  if (pending) { clearTimeout(pending); pending = null; }
  const id = IDS[cur];
  if (picks.posts[id] === value) { delete picks.posts[id]; save(); paint(); return; }
  picks.posts[id] = value;
  save();
  paint();
  if (button) { button.classList.remove('flash'); void button.offsetWidth; button.classList.add('flash'); }
  pending = setTimeout(() => { pending = null; advance(); }, REDUCED ? 0 : 280);
}

document.addEventListener('click', (e) => {
  const t = e.target.closest ? e.target : null;
  if (!t) return;
  const choice = t.closest('#pickbar .choice');
  if (choice) return choose(choice.dataset.value, choice);
  const overall = t.closest('#view-lists .choice');
  if (overall) {
    picks.overall = picks.overall === overall.dataset.value ? null : overall.dataset.value;
    save(); paint();
    return;
  }
  const tab = t.closest('.seg button');
  if (tab) return tab.dataset.view === 'lists' ? setView('lists') : show(cur);
  const tile = t.closest('.tile');
  if (tile) return show(Number(tile.dataset.i));
  const row = t.closest('.row');
  if (row) return show(Number(row.dataset.i));
  const frame = t.closest('.frame');
  if (frame) {
    const art = frame.closest('article');
    $('.stage img', art).src = frame.dataset.src;
    $$('.frame', art).forEach((f) => f.setAttribute('aria-pressed', String(f === frame)));
    return;
  }
  const stage = t.closest('.stage');
  if (stage) {
    const frames = $$('.frame', stage.closest('article'));
    if (frames.length < 2) return;
    const at = frames.findIndex((f) => f.getAttribute('aria-pressed') === 'true');
    frames[(at + 1) % frames.length].click();
    return;
  }
  const more = t.closest('.more');
  if (more) {
    const cap = more.previousElementSibling;
    const open = cap.classList.toggle('open');
    more.textContent = open ? 'Less' : 'More';
    return;
  }
  if (t.closest('#prev')) return show(cur - 1);
  if (t.closest('#next')) return show(cur + 1);
});

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if ($('#view-posts').hidden) return;
  const key = e.key.toLowerCase();
  const button = $('#pickbar .choice[data-key="' + key + '"]');
  if (button) { e.preventDefault(); return choose(button.dataset.value, button); }
  if (e.key === 'ArrowRight') { e.preventDefault(); show(cur + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); show(cur - 1); }
});

$('#export').addEventListener('click', exportPicks);
$('#export-2').addEventListener('click', exportPicks);
function exportPicks() {
  const blob = new Blob([JSON.stringify(picks, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'compare-picks-' + RUN_ID.replace(/[^a-z0-9.-]+/gi, '_') + '.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

const hash = location.hash.match(/^#post-(\\d+)$/);
if (location.hash === '#lists') { show(0); setView('lists'); }
else if (hash) show(Number(hash[1]) - 1);
else { const first = IDS.findIndex((id) => !picks.posts[id]); show(first < 0 ? 0 : first); }
`;
}

export function renderComparePage(input: CompareInput): string {
  const posts = new Map(input.posts.map((p) => [p.id, p]));
  const images = new Map(input.images.map((i) => [i.postId, i.files]));
  const index = (run: JudgeRun) => ({
    j: new Map(run.judgements.map((j) => [j.postId, j])),
    r: new Map(run.ranked.map((r) => [r.postId, r])),
  });
  const jev = index(input.jev);
  const haiku = index(input.haiku);
  const cost = (run: JudgeRun) => run.judgements.reduce((s, j) => s + j.costUsd, 0);
  const href = (file: string) => esc(imageHref(file, input.runDir));
  const handle = (id: string) => posts.get(id)?.username ?? id;

  // Posts the judges split on come first, then the ones both picked, then the rest.
  const group = (id: string) => {
    const a = jev.r.get(id)?.picked ?? false;
    const b = haiku.r.get(id)?.picked ?? false;
    return a !== b ? 0 : a ? 1 : 2;
  };
  const meanUse = (id: string) => ((jev.r.get(id)?.usefulness ?? 0) + (haiku.r.get(id)?.usefulness ?? 0)) / 2;
  const facts = [...input.facts].sort((a, b) => group(a.postId) - group(b.postId) || meanUse(b.postId) - meanUse(a.postId) || a.postId.localeCompare(b.postId));
  const ids = facts.map((f) => f.postId);
  const place = new Map(ids.map((id, i) => [id, i]));
  const GROUP_NAMES = ['They split', 'Both pick it', 'Neither picks it'];
  const groupCount = [0, 1, 2].map((g) => ids.filter((id) => group(id) === g).length);

  // The strip: every post's first image, grouped, with a mark once it is picked.
  let lastGroup = -1;
  const strip = facts
    .map((f, i) => {
      const g = group(f.postId);
      const label = g !== lastGroup ? `<span class="glabel">${GROUP_NAMES[g]} · ${groupCount[g]}</span>` : '';
      lastGroup = g;
      const first = images.get(f.postId)?.[0];
      return `${label}<button type="button" class="tile" data-i="${i}" aria-label="Post ${i + 1}: @${esc(handle(f.postId))}" title="@${esc(handle(f.postId))}">${first ? `<img loading="lazy" src="${href(first)}" alt="">` : ''}<span class="done">${icon('check')}</span></button>`;
    })
    .join('');

  const articles = facts
    .map((f, i) => {
      const id = f.postId;
      const post = posts.get(id);
      const files = images.get(id) ?? [];
      const jj = jev.j.get(id);
      const hj = haiku.j.get(id);
      const jr = jev.r.get(id);
      const hr = haiku.r.get(id);
      const name = `@${handle(id)}`;

      const stage = files.length
        ? `<figure class="stage" title="${files.length > 1 ? 'Click for the next image' : ''}"><img loading="lazy" src="${href(files[0]!)}" alt="${esc(name)}'s post"></figure>`
        : `<figure class="stage"><span class="empty">No image saved for this post</span></figure>`;
      const film =
        files.length > 1
          ? `<div class="film">${files
              .map((file, k) => `<button type="button" class="frame" data-src="${href(file)}" aria-pressed="${k === 0}" aria-label="Image ${k + 1} of ${files.length}"><img loading="lazy" src="${href(file)}" alt=""></button>`)
              .join('')}</div>`
          : '';

      const age = f.ageDays < 1 ? 'Posted today' : `${Math.floor(f.ageDays)} day${Math.floor(f.ageDays) === 1 ? '' : 's'} old`;
      const reach =
        f.timesUsual != null
          ? `${f.timesUsual.toFixed(1)}× its usual engagement`
          : post?.views
            ? `${compact(post.views)} views`
            : post?.likes
              ? `${compact(post.likes)} likes`
              : null;
      const meta = [formatLine(f), age, reach, f.followers ? `${compact(f.followers)} followers` : null].filter(Boolean).join(' · ');
      const caption = (post?.caption ?? '').trim();

      const vj = verdict(jj, jr);
      const vh = verdict(hj, hr);
      const rj = judgeRead(jj, jr);
      const rh = judgeRead(hj, hr);
      const verdictCell = (v: Verdict) => `<td><span class="v ${v.kind}">${icon(v.kind)}${esc(v.word)}</span><span class="vd">${esc(v.detail)}</span></td>`;
      const row = (label: string, a: string, b: string) =>
        `<tr${a !== b ? ' class="differs"' : ''}><th scope="row">${esc(label)}</th><td>${esc(a)}</td><td>${esc(b)}</td></tr>`;

      const ranked = disagreements(jj, hj);
      const top = ranked.filter((d) => d.distance >= DISAGREE_AT).slice(0, 3);
      const answer = (key: string, j: Judgement | undefined) => answerWords(key, j?.answers[key]);
      const diffRows = top.length
        ? top.map((d) => row(labelFor(d.key), answer(d.key, jj), answer(d.key, hj))).join('')
        : `<tr><td colspan="3" class="quiet">${jj && hj ? 'They give close answers on every question.' : 'Only one judge answered this post.'}</td></tr>`;
      const allRows = ranked.map((d) => row(labelFor(d.key), answer(d.key, jj), answer(d.key, hj))).join('');

      return `<article class="post" data-id="${esc(id)}" hidden>
<div class="media">${stage}${film}</div>
<div class="info">
<div class="head">${post ? `<a class="handle" href="${esc(post.permalink)}" target="_blank" rel="noopener">${esc(name)}${icon('external')}</a>` : `<span class="handle">${esc(name)}</span>`}<span class="badge">${GROUP_NAMES[group(id)]}</span></div>
<p class="meta">Post ${i + 1} of ${facts.length} · ${esc(meta)}</p>
${caption ? `<p class="caption">${esc(caption)}</p>${caption.length > 160 || caption.split('\n').length > 3 ? '<button type="button" class="more">More</button>' : ''}` : ''}
<div class="panel">
<table class="vs">
<colgroup><col class="q"><col><col></colgroup>
<thead><tr><th scope="col"><span class="sr">Question</span></th><th scope="col">Jev</th><th scope="col">Haiku</th></tr></thead>
<tbody>
<tr class="verdict"><th scope="row">Verdict</th>${verdictCell(vj)}${verdictCell(vh)}</tr>
${row('Usefulness', rj.useful, rh.useful)}
${row('Worked because of', rj.why, rh.why)}
${row('Fits our audience', rj.fit, rh.fit)}
${row('Best to borrow', rj.borrow, rh.borrow)}
<tr class="group"><th colspan="3" scope="colgroup">Where they disagree most</th></tr>
${diffRows}
</tbody>
</table>
${allRows ? `<details class="all"><summary>${icon('chevron')}Every answer, side by side</summary><table class="vs"><colgroup><col class="q"><col><col></colgroup><tbody>${allRows}</tbody></table></details>` : ''}
</div>
</div>
</article>`;
    })
    .join('\n');

  const list15 = (run: ReturnType<typeof index>, other: ReturnType<typeof index>, otherName: string) => {
    const items = [...run.r.values()].filter((r) => r.picked).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    if (!items.length) return { count: 0, shared: 0, html: '<p class="nothing">Nothing picked.</p>' };
    const shared = items.filter((r) => other.r.get(r.postId)?.picked).length;
    const html = `<ol class="l15">${items
      .map((r) => {
        const fact = facts.find((f) => f.postId === r.postId);
        const first = images.get(r.postId)?.[0];
        const both = other.r.get(r.postId)?.picked;
        return `<li><button type="button" class="row" data-i="${place.get(r.postId) ?? 0}"><span class="n">${r.rank}</span>${first ? `<img loading="lazy" src="${href(first)}" alt="">` : '<span class="noimg"></span>'}<span class="who"><b>@${esc(handle(r.postId))}</b><span>${fact ? esc(formatLine(fact)) : ''}</span></span><span class="u">${both ? `<span class="badge">${esc(otherName)} too</span>` : ''}${pct(r.usefulness)}</span></button></li>`;
      })
      .join('')}</ol>`;
    return { count: items.length, shared, html };
  };
  const lj = list15(jev, haiku, 'Haiku');
  const lh = list15(haiku, jev, 'Jev');

  const fontHref = esc(imageHref(path.resolve('app/fonts/PragmaticaExtended-Bold.woff2'), input.runDir));
  const body = `
<header class="top">
<div class="bar">
<div class="title"><h1>Jev or Haiku?</h1><p>Two judges read the same ${facts.length} posts. Pick who read each one better; 10 to 15 posts are enough.</p></div>
<nav class="seg" aria-label="View"><button type="button" data-view="posts" aria-selected="true">Post by post</button><button type="button" data-view="lists" aria-selected="false">The two lists of 15</button></nav>
<div class="meter"><span class="track"><span class="fill" id="fill"></span></span><span id="progress" aria-live="polite"></span><button type="button" class="btn" id="export">${icon('download')}Export picks</button></div>
</div>
<div class="strip" aria-label="All posts">${strip}</div>
</header>

<main>
<section class="view" id="view-posts">
${articles}
</section>

<section class="view" id="view-lists" hidden>
<p class="lead">Each judge's 15, best first. They share ${lj.shared}. Click a post to see it with both reads.</p>
<div class="lists">
<div class="panel"><div class="phead"><h2>Jev's picks</h2><span>${lj.count} posts</span></div>${lj.html}</div>
<div class="panel"><div class="phead"><h2>Haiku's picks</h2><span>${lh.count} posts</span></div>${lh.html}</div>
</div>
<div class="panel overall">
<div class="ask"><b>Which list is better overall?</b><span>The list you would rather borrow from.</span></div>
<div class="choices" role="group" aria-label="Which list is better overall?">${OVERALL_OPTIONS.map(([v, label]) => `<button type="button" class="choice" data-value="${v}" aria-pressed="false">${esc(label)}</button>`).join('')}</div>
<button type="button" class="btn primary" id="export-2">${icon('download')}Export picks</button>
</div>
<p class="cost">Run ${esc(input.runId)} · Jev cost ${usd(cost(input.jev))} for ${input.jev.judgements.length} posts · Haiku cost ${usd(cost(input.haiku))} for ${input.haiku.judgements.length} posts</p>
</section>
</main>

<div class="pickbar" id="pickbar">
<div class="inner">
<div class="ask"><b>Who read this post better?</b><span>Press J, H, S or B; arrows move between posts</span></div>
<div class="choices" role="group" aria-label="Who read this post better?">${POST_OPTIONS.map(([v, label, key]) => `<button type="button" class="choice" data-value="${v}" data-key="${key.toLowerCase()}" aria-pressed="false"><kbd>${key}</kbd>${esc(label)}</button>`).join('')}</div>
<div class="step"><button type="button" class="icon-btn" id="prev" aria-label="Previous post">${icon('left')}</button><span id="position"></span><button type="button" class="icon-btn" id="next" aria-label="Next post">${icon('right')}</button></div>
</div>
</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`Jev or Haiku: ${input.runId}`)}</title>
<style>${CSS(fontHref)}</style>
</head>
<body>
${body}
<script>
${script(input.runId, input.picksStore ?? DEFAULT_STORE, ids)}
</script>
</body>
</html>
`;
}

/** Write the comparison page into the run folder; returns its path. */
export async function writeComparePage(input: CompareInput, fileName = 'compare.html'): Promise<string> {
  await mkdir(input.runDir, { recursive: true });
  const file = path.join(input.runDir, fileName);
  await writeFile(file, renderComparePage(input), 'utf8');
  return file;
}
