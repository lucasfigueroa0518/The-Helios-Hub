/**
 * The run report: one self-contained HTML page per run, written into the run folder. Inputs are
 * passed as data (no reads beyond what the caller hands in); images are referenced by path
 * relative to the run folder, so the folder can be zipped and opened anywhere.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { formatLine, renderFactSheet } from './judge/post';
import { questionCatalog, type QuestionGroup } from './judge/questions';
import { answerWords, esc, gateWords, imageHref, labelFor, page, pct, usd } from './html';
import type { FactSheet, InterpretCard, JudgeName, Judgement, Post, PostImages, Ranked, Rejection, RunCost } from './types';

export interface StageCount {
  stage: string;
  count: number;
}

export interface RunReportInput {
  runId: string;
  /** The run folder; the report is written here and image paths are made relative to it. */
  runDir: string;
  /** Posts left after each stage, in order (collected, rules, score, media, judged, picked…). */
  stageCounts: StageCount[];
  rejections: Rejection[];
  posts: Post[];
  /** Fact sheets of the judged posts (the top 50). */
  facts: FactSheet[];
  images: PostImages[];
  /** One or both judges' answers. */
  judgements: Judgement[];
  /** The deciding judge's ranking. */
  ranked: Ranked[];
  cards: InterpretCard[];
  cost: RunCost;
  /** Per-post failures (a judge or writer error), shown so nothing disappears silently. */
  failures?: { postId: string; stage: string; error: string }[];
  /** Ready-made HTML sections (the ideator's pool and night), rendered after the picked cards. */
  extraSections?: string[];
}

const GROUP_TITLES: [QuestionGroup, string][] = [
  ['carried', 'What carried it'],
  ['take', 'Can we take it'],
  ['make', 'Can we make it'],
  ['overall', 'Overall'],
  ['gate', 'Gates'],
  ['flag', 'Flags (never decide)'],
  ['log', 'Description (log only)'],
];

const JUDGE_NAMES: Record<JudgeName, string> = { jev: 'Jev', haiku: 'Haiku' };

/** One post's answers in plain words, one column per judge, grouped like the spec. */
export function renderAnswersTable(judgements: Judgement[]): string {
  if (!judgements.length) return '<p class="muted">Not judged.</p>';
  const catalog = questionCatalog();
  const keys = new Set(judgements.flatMap((j) => Object.keys(j.answers)));
  const rows: string[] = [];
  for (const [group, title] of GROUP_TITLES) {
    const groupKeys = [...catalog.values()].filter((q) => q.group === group && keys.has(q.key)).map((q) => q.key);
    if (!groupKeys.length) continue;
    rows.push(`<tr><th colspan="${judgements.length + 1}">${esc(title)}</th></tr>`);
    for (const key of groupKeys) {
      rows.push(`<tr><td>${esc(labelFor(key))}</td>${judgements.map((j) => `<td>${esc(answerWords(key, j.answers[key]))}</td>`).join('')}</tr>`);
    }
  }
  const head = `<tr><th>Question</th>${judgements.map((j) => `<th>${esc(JUDGE_NAMES[j.judge])}</th>`).join('')}</tr>`;
  return `<table>${head}${rows.join('')}</table>`;
}

function thumbs(files: string[] | undefined, runDir: string, max = 4, small = false): string {
  if (!files?.length) return '';
  const shown = files.slice(0, max).map((f) => `<img loading="lazy" src="${esc(imageHref(f, runDir))}" alt="">`).join('');
  const more = files.length > max ? `<span class="muted">+${files.length - max}</span>` : '';
  return `<div class="thumbs${small ? ' thumb-sm' : ''}">${shown}${more}</div>`;
}

function outcome(r: Ranked | undefined): string {
  if (!r) return '<span class="muted">not ranked</span>';
  if (r.failedGate) return `out: ${esc(labelFor(r.failedGate))} (${esc(gateWords(r.gates[r.failedGate]!))})`;
  if (r.lane === 'ask-us') return `<span class="pill on">Ask us</span> #${r.rank}`;
  return r.picked ? `<span class="pill on">picked</span> #${r.rank}` : `#${r.rank}`;
}

function renderCard(card: InterpretCard): string {
  const why = card.whyItWorked.map((w) => `<li>${esc(w)}</li>`).join('');
  return `<dl>
<dt>Format</dt><dd>${esc(card.format)}</dd>
<dt>Hook</dt><dd>“${esc(card.hook.words)}” · ${esc(card.hook.type)}</dd>
<dt>Skeleton</dt><dd>${esc(card.skeleton)}</dd>
<dt>Look</dt><dd>${esc(card.look)}</dd>
<dt>Tone</dt><dd>${esc(card.tone)}</dd>
<dt>Why it worked</dt><dd><ul style="margin:0;padding-left:18px">${why}</ul></dd>
<dt>Borrow: how</dt><dd>${esc(card.borrowHow)}</dd>
<dt>Borrow: what</dt><dd style="white-space:pre-line">${esc(card.borrowWhat)}</dd>
<dt>Audience fit</dt><dd>${esc(card.audienceFit)}</dd>
</dl>`;
}

export function renderRunReport(input: RunReportInput): string {
  const posts = new Map(input.posts.map((p) => [p.id, p]));
  const facts = new Map(input.facts.map((f) => [f.postId, f]));
  const images = new Map(input.images.map((i) => [i.postId, i.files]));
  const ranked = new Map(input.ranked.map((r) => [r.postId, r]));
  const cards = new Map(input.cards.map((c) => [c.postId, c]));
  const judgementsFor = (id: string) => input.judgements.filter((j) => j.postId === id).sort((a, b) => a.judge.localeCompare(b.judge));
  const deciding = input.ranked[0]?.judge;
  const link = (id: string) => {
    const p = posts.get(id);
    return p ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener">@${esc(p.username)}</a>` : esc(id);
  };

  const funnel = input.stageCounts.map((s) => `<span class="stat"><b>${s.count}</b>${esc(s.stage)}</span>`).join('');
  const totalUsd = input.cost.jevUsd + input.cost.haikuUsd + input.cost.interpretUsd;
  const costs = `<table>
<tr><th>Vendor</th><th>Spend</th></tr>
<tr><td>ScrapeCreators</td><td>${input.cost.scrapeCreatorsCredits} credits</td></tr>
<tr><td>Jev (judge)</td><td>${usd(input.cost.jevUsd)}</td></tr>
<tr><td>Haiku (comparison judge)</td><td>${usd(input.cost.haikuUsd)}</td></tr>
<tr><td>Interpret (cards)</td><td>${usd(input.cost.interpretUsd)}</td></tr>
<tr><th>Model total</th><th>${usd(totalUsd)}</th></tr>
</table>`;

  const picked = input.ranked.filter((r) => r.picked).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const pickedHtml = picked.length
    ? picked
        .map((r) => {
          const f = facts.get(r.postId);
          const card = cards.get(r.postId);
          return `<section class="card">
<h3>#${r.rank} · ${link(r.postId)} <span class="muted">· ${f ? esc(formatLine(f)) : ''} · score ${f ? f.score.toFixed(1) : '–'} · usefulness ${pct(r.usefulness)}</span></h3>
${thumbs(images.get(r.postId), input.runDir)}
${card ? renderCard(card) : '<p class="muted">No card written.</p>'}
<details><summary>Why it ranked here</summary>
<p>Content ${r.buckets.content.toFixed(2)} · Format ${r.buckets.format.toFixed(2)} · Taste ${r.buckets.taste.toFixed(2)}</p>
${renderAnswersTable(judgementsFor(r.postId))}
</details>
</section>`;
        })
        .join('\n')
    : '<p class="muted">Nothing picked.</p>';

  const askUs = input.ranked.filter((r) => r.lane === 'ask-us' && !r.failedGate).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const askUsHtml = askUs.length
    ? askUs
        .map((r) => {
          const j = judgementsFor(r.postId).find((x) => x.judge === r.judge);
          const personal = typeof j?.answers.personal === 'number' ? pct(j.answers.personal) : '–';
          const circ = typeof j?.answers.carried_circumstance === 'number' ? `${j.answers.carried_circumstance}/10` : '–';
          return `<div class="card row"><div>${thumbs(images.get(r.postId), input.runDir, 1, true)}</div><div><b>#${r.rank} · ${link(r.postId)}</b><br><span class="muted">usefulness ${pct(r.usefulness)} · personal ${personal} · carried by who posted it ${circ}</span></div></div>`;
        })
        .join('\n')
    : '<p class="muted">No personal posts this run.</p>';

  const top = [...input.facts].sort((a, b) => b.score - a.score);
  const topRows = top
    .map((f, i) => {
      const r = ranked.get(f.postId);
      return `<tr>
<td>${i + 1}</td>
<td>${thumbs(images.get(f.postId), input.runDir, 1, true)}</td>
<td>${link(f.postId)}<br><span class="muted">${esc(formatLine(f))} · ${Math.floor(f.ageDays)} d old</span></td>
<td>${f.score.toFixed(1)}</td>
<td>${f.timesUsual === null ? '–' : `${f.timesUsual.toFixed(1)}×`}</td>
<td>${r ? pct(r.usefulness) : '–'}</td>
<td>${outcome(r)}
<details><summary>Fact sheet and answers</summary>
<pre style="white-space:pre-wrap;font:inherit">${esc(renderFactSheet(f))}</pre>
${renderAnswersTable(judgementsFor(f.postId))}
</details></td>
</tr>`;
    })
    .join('\n');

  const groups = new Map<string, Rejection[]>();
  for (const r of input.rejections) {
    const key = `${r.stage}\u0000${r.reason}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const rejectionHtml = [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([key, list]) => {
      const [stage, reason] = key.split('\u0000') as [string, string];
      const name = stage === 'gates' ? labelFor(reason) : reason;
      const items = list.map((r) => `<li>${link(r.postId)}${r.detail ? ` <span class="muted">— ${esc(r.detail)}</span>` : ''}</li>`).join('');
      return `<details><summary><b>${list.length}</b> · ${esc(stage)} · ${esc(name)}</summary><ul>${items}</ul></details>`;
    })
    .join('\n');

  const failures = input.failures?.length
    ? `<h2>Failures</h2><ul>${input.failures.map((f) => `<li>${link(f.postId)} · ${esc(f.stage)}: ${esc(f.error)}</li>`).join('')}</ul>`
    : '';

  const body = `
<h1>Wild Card trend run</h1>
<p class="lede">Run ${esc(input.runId)}${deciding ? ` · deciding judge: ${esc(JUDGE_NAMES[deciding])}` : ''} · ${picked.length} picked, ${askUs.length} for "Ask us".</p>
<div class="card">${funnel || '<span class="muted">No stage counts.</span>'}</div>

<h2>The ${picked.length} picked</h2>
${pickedHtml}
${(input.extraSections ?? []).join('\n')}

<h2>Ask us</h2>
<p class="muted">Posts that work mainly because of the creator personally. Candidates for a post about the people behind the page.</p>
${askUsHtml}

<h2>Top ${top.length} by score</h2>
<div class="card" style="overflow-x:auto"><table>
<tr><th>#</th><th></th><th>Post</th><th>Score</th><th>× usual</th><th>Useful</th><th>Outcome</th></tr>
${topRows}
</table></div>

<h2>Rejections</h2>
${rejectionHtml || '<p class="muted">None.</p>'}
${failures}

<h2>Costs</h2>
<div class="card">${costs}</div>
`;
  return page(`Wild Card run ${input.runId}`, body);
}

/** Write the report into the run folder; returns its path. */
export async function writeRunReport(input: RunReportInput, fileName = 'report.html'): Promise<string> {
  await mkdir(input.runDir, { recursive: true });
  const file = path.join(input.runDir, fileName);
  await writeFile(file, renderRunReport(input), 'utf8');
  return file;
}
