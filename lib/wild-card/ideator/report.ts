/**
 * The ideator's report sections (ideator-contract.md §Builder A): the card pool and the night's
 * ideas, critic and brief, as HTML strings in the run report's look (trend/html.ts, base classes
 * only). The trend run report renders them after its cards (RunReportInput.extraSections); seeded
 * runs get a standalone page from writeIdeatorPage. Inputs are data; nothing here reads files.
 *
 * Images are referenced relative to the page: each card's files live in `rootDir/card.runDir/file`.
 * Every model-written string is escaped, and only http(s) URLs become links.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { esc, imageHref, labelFor, page, usd } from '@/lib/wild-card/trend/html';

import { clip } from './card-text';
import { hookLine } from './hook';
import { ageDaysAt, strengthAt } from './pool';
import type { AdmissionPlan, ArchivedCard, BriefResult, CallStats, Idea, IdeatorNight, LeaveReason, PoolCard, ToolCallLog } from './types';

const REASON_WORDS: Record<LeaveReason, string> = {
  beaten: 'beaten by a stronger card',
  'moment-passed': 'its moment passed',
  gated: 'fails a gate',
  used: 'used for a brief',
  'thumbs-down': 'thumbs-down',
};

const PASSED_WORDS: Record<AdmissionPlan['passed'][number]['why'], string> = {
  'in-pool': 'already in the pool',
  archived: 'left the pool before',
  'not-stronger': 'not stronger than the card it had to beat',
  'nightly-limit': "over tonight's limit",
};

const TOOL_INPUT_CHARS = 200;

/** A link only for http(s) URLs; anything else is shown as text. */
function urlLink(url: string, text: string = url): string {
  return /^https?:\/\//i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
}

function pageLink(c: PoolCard): string {
  return urlLink(c.input.post.permalink, `@${c.input.post.username}`);
}

/** The card's first saved image, as a small thumb with its path relative to the report page. */
function firstImage(c: PoolCard, reportDir: string, rootDir: string): string {
  const file = c.input.images.files[0];
  if (!file) return '';
  const href = imageHref(file, path.resolve(rootDir, c.runDir), path.resolve(reportDir));
  return `<div class="thumbs thumb-sm"><img loading="lazy" src="${esc(href)}" alt=""></div>`;
}

function byStrength(a: PoolCard, b: PoolCard): number {
  return b.strength - a.strength || a.postId.localeCompare(b.postId);
}

/** Why a card left, in plain words (a gated card names the gate it fails at the age it left). */
function leftWords(a: ArchivedCard): string {
  let words = REASON_WORDS[a.reason];
  if (a.reason === 'gated') {
    const gate = strengthAt(a, new Date(a.leftAt)).failedGate;
    if (gate) words += `: ${labelFor(gate)}`;
  }
  if (a.reason === 'used' && a.briefId) words += ` ${a.briefId}`;
  return words;
}

function countBy<T>(items: readonly T[], key: (t: T) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const t of items) m.set(key(t), (m.get(key(t)) ?? 0) + 1);
  return [...m.entries()];
}

function bulletList(items: string[], empty = 'none'): string {
  return items.length ? `<ul style="margin:0;padding-left:18px;overflow-wrap:anywhere">${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : `<span class="muted">${esc(empty)}</span>`;
}

// ---------- the pool ----------

export interface PoolSectionInput {
  /** The pool after tonight's upkeep and admission. */
  pool: PoolCard[];
  /** Post ids admitted tonight (badged New). */
  admitted: string[];
  /** Cards that left tonight (upkeep, admission, used, thumbs). */
  left: ArchivedCard[];
  /** Post ids kept as stale (judged under an older question set). */
  stale: string[];
  /** Tonight's admission plan, or null when admission didn't run. */
  plan: AdmissionPlan | null;
  /** The folder the report page is written to. */
  reportDir: string;
  /** The repo root card runDirs are relative to. */
  rootDir: string;
}

export function renderPoolSection(i: PoolSectionInput): string {
  const admitted = new Set(i.admitted);
  const stale = new Set(i.stale);
  const pool = [...i.pool].sort(byStrength);
  const stars = pool.filter((c) => c.thumb === 'up').length;
  const leftCounts = countBy(i.left, (a) => a.reason);

  const stats = [
    `<span class="stat"><b>${pool.length}</b>in the pool${stars ? ` (${stars} ★)` : ''}</span>`,
    `<span class="stat"><b>${i.admitted.length}</b>new tonight</span>`,
    `<span class="stat"><b>${i.left.length}</b>left tonight${leftCounts.length ? ` (${esc(leftCounts.map(([r, n]) => `${n} ${r}`).join(', '))})` : ''}</span>`,
    `<span class="stat"><b>${i.stale.length}</b>stale</span>`,
  ].join('');

  const rows = pool
    .map((c, n) => {
      const badges = [
        admitted.has(c.postId) ? '<span class="pill on">New</span>' : '',
        c.thumb === 'up' ? '<span class="pill on">★</span>' : '',
        stale.has(c.postId) ? '<span class="pill">stale</span>' : '',
      ].filter(Boolean);
      const age = Math.floor(ageDaysAt(c.input.post.takenAt, new Date(c.rescoredAt)));
      const note = c.note ? `<br><span class="muted">Lucas: ${esc(c.note)}</span>` : '';
      return `<tr>
<td>${n + 1}</td>
<td>${firstImage(c, i.reportDir, i.rootDir)}</td>
<td>${pageLink(c)} ${badges.join(' ')}<br><span class="muted">${esc(c.postId)}</span></td>
<td>${esc(c.card.format)}</td>
<td>${c.strength.toFixed(2)}</td>
<td>${age} d</td>
<td style="white-space:pre-line">${esc(c.card.borrowWhat)}${note}</td>
</tr>`;
    })
    .join('\n');

  const leftHtml = i.left.length
    ? bulletList(i.left.map((a) => `${pageLink(a)} <span class="muted">· ${esc(a.postId)} · strength ${a.strength.toFixed(2)}</span> — ${esc(leftWords(a))}`))
    : '<p class="muted">No card left tonight.</p>';

  let planHtml = '';
  if (i.plan) {
    const notWritten = i.plan.admit.filter((id) => !admitted.has(id));
    const passed = countBy(i.plan.passed, (p) => p.why).map(([why, n]) => {
      const ids = i.plan!.passed.filter((p) => p.why === why).map((p) => p.postId);
      return `${n} ${esc(PASSED_WORDS[why as AdmissionPlan['passed'][number]['why']] ?? why)}: <span class="muted">${esc(ids.join(', '))}</span>`;
    });
    if (notWritten.length) passed.unshift(`${notWritten.length} admitted but no card written: <span class="muted">${esc(notWritten.join(', '))}</span>`);
    planHtml = `<details><summary>Tonight's candidates: ${i.plan.admit.length} admitted, ${i.plan.passed.length} passed over</summary>${bulletList(passed)}</details>`;
  }

  return `<h2>Card pool</h2>
<p class="muted">The cards the ideator reads, strongest first. Strength is usefulness at the card's age tonight.</p>
<div class="card">${stats}</div>
${planHtml}
<div class="card" style="overflow-x:auto"><table>
<tr><th>#</th><th></th><th>Post</th><th>Format</th><th>Strength</th><th>Age</th><th>The trick</th></tr>
${rows || '<tr><td colspan="7" class="muted">The pool is empty.</td></tr>'}
</table></div>
<h3>Left tonight</h3>
${leftHtml}`;
}

// ---------- the night ----------

function statsRow(label: string, s: CallStats): string {
  return `<tr><td>${esc(label)}</td><td>${esc(s.model)}</td><td>${s.turns}</td><td>${s.searches}</td><td>${s.inputTokens.toLocaleString('en-US')}</td><td>${s.outputTokens.toLocaleString('en-US')}</td><td>${usd(s.costUsd)}</td></tr>`;
}

function toolCalls(label: string, calls: ToolCallLog[]): string {
  if (!calls.length) return '';
  const items = calls.map((c) => `${c.ok ? '' : '<b>error</b> · '}${esc(c.name)} <span class="muted">${esc(clip(JSON.stringify(c.input ?? null), TOOL_INPUT_CHARS))}</span> — ${esc(c.note)}`);
  return `<details><summary>${esc(label)}: ${calls.length} tool call${calls.length === 1 ? '' : 's'}</summary>${bulletList(items)}</details>`;
}

/** Why a night ended without a brief, from what the night recorded. */
function noBriefReason(n: IdeatorNight): string {
  if (n.failures.length) return n.failures.map((f) => `${f.step} failed: ${f.error}`).join('; ');
  if (!n.brainstorm) return n.warnings[0] ?? "the brainstorm didn't run";
  if (!n.brainstorm.ideas.length) return 'the brainstorm returned no ideas';
  if (n.critic && !n.critic.winner) return 'the critic cut every idea';
  if (n.briefs.length) return `no brief stood after its fact check (${n.briefs.length} tried)`;
  return 'no brief was written';
}

export function renderIdeatorSection(n: IdeatorNight, pool: PoolCard[], reportDir: string, rootDir: string): string {
  const cards = new Map(pool.map((c) => [c.postId, c]));
  const ideas = n.brainstorm?.ideas ?? [];
  const critic = n.critic;

  /** A card reference: thumb, @page and id; an id not in `pool` is shown as is. */
  const cardRef = (id: string | null, withImage = false): string => {
    if (!id) return '<span class="muted">none (seeded night)</span>';
    const c = cards.get(id);
    if (!c) return `${esc(id)} <span class="muted">(not in the pool)</span>`;
    return `${withImage ? firstImage(c, reportDir, rootDir) : ''}${pageLink(c)} <span class="muted">· ${esc(id)}</span>`;
  };

  // The brief first.
  let briefHtml: string;
  const b = n.brief;
  if (b) {
    const facts = b.facts.map((f) => `${esc(f.claim)} <span class="muted">·</span> ${urlLink(f.sourceUrl)}`);
    const dropped = b.droppedFacts.map((f) => `${esc(f.claim)} <span class="muted">— ${esc(f.why)}</span>`);
    briefHtml = `<section class="card">
<h3>${esc(b.title)} <span class="pill on">${esc(b.ideaId)}</span>${b.stands ? '' : ' <span class="pill">does not stand</span>'}</h3>
<dl>
<dt>Says</dt><dd style="white-space:pre-line">${esc(b.idea)}</dd>
<dt>Format and tools</dt><dd>${esc(b.format)} · ${esc(b.tools.join(', '))}</dd>
<dt>Borrowed trick</dt><dd>${esc(b.borrowedTrick)}<br>${cardRef(b.cardPostId, true)}</dd>
<dt>Hook</dt><dd>${esc(hookLine(b.hook))}</dd>
<dt>CTA</dt><dd>${esc(b.cta)}</dd>
<dt>Our claim</dt><dd>${b.ourClaim ? `${esc(b.ourClaim)}${b.facts[b.proof - 1] ? `<br><span class="muted">Proof: ${esc(b.facts[b.proof - 1].claim)}</span>` : ''}` : '<span class="muted">none</span>'}</dd>
<dt>Cover</dt><dd>${b.cover ? esc(b.cover) : '<span class="muted">none</span>'}</dd>
<dt>Facts</dt><dd>${bulletList(facts, 'none stated')}</dd>
<dt>Dropped facts</dt><dd>${bulletList(dropped)}</dd>
<dt>For the maker</dt><dd style="white-space:pre-line">${b.forTheMaker ? esc(b.forTheMaker) : '<span class="muted">nothing</span>'}</dd>
<dt>Stands</dt><dd>${b.stands ? 'yes' : 'no'}</dd>
<dt>Brief id</dt><dd>${esc(b.id)}</dd>
</dl>
</section>`;
  } else {
    briefHtml = `<p class="card">No brief tonight: ${esc(noBriefReason(n))}.</p>`;
  }
  const unused = n.briefs.filter((r: BriefResult) => r.brief !== n.brief);
  const unusedHtml = unused.length
    ? `<details><summary>${unused.length} brief${unused.length === 1 ? '' : 's'} that didn't stand</summary>${bulletList(
        unused.map((r) => `<b>${esc(r.brief.title)}</b> <span class="muted">(${esc(r.brief.ideaId)})</span> — dropped: ${esc(r.brief.droppedFacts.map((f) => `${f.claim} (${f.why})`).join('; ') || 'nothing')}`),
      )}</details>`
    : '';

  // The critic.
  let criticHtml: string;
  if (critic) {
    const ranking = critic.ranking.length
      ? `<ol style="margin:0;padding-left:22px">${critic.ranking.map((r) => `<li><b>${esc(r.ideaId)}</b> — ${esc(r.why)}</li>`).join('')}</ol>`
      : '<span class="muted">nothing left to rank</span>';
    const cuts = critic.cuts.length
      ? `<table><tr><th>Idea</th><th>Reason</th><th>Rule</th><th>Detail</th></tr>${critic.cuts
          .map((c) => `<tr><td>${esc(c.ideaId)}</td><td>${esc(c.reason)}</td><td>${c.rule ? `${esc(c.rule)}<br><span class="muted">${esc(labelFor(c.rule))}</span>` : '–'}</td><td>${esc(c.detail)}</td></tr>`)
          .join('')}</table>`
      : '<span class="muted">none</span>';
    criticHtml = `<div class="card"><dl>
<dt>Winner</dt><dd>${critic.winner ? `<b>${esc(critic.winner)}</b> — ${esc(critic.why)}` : `<span class="muted">none</span> ${esc(critic.why)}`}</dd>
<dt>Ranking</dt><dd>${ranking}</dd>
<dt>Cuts</dt><dd>${cuts}</dd>
</dl></div>`;
  } else {
    criticHtml = '<p class="muted">The critic did not run.</p>';
  }

  // Every idea.
  const cutOf = new Map((critic?.cuts ?? []).map((c) => [c.ideaId, c]));
  const placeOf = new Map((critic?.ranking ?? []).map((r, k) => [r.ideaId, k + 1]));
  const ideaHtml = ideas.length
    ? ideas
        .map((idea: Idea) => {
          const cut = cutOf.get(idea.id);
          const place = placeOf.get(idea.id);
          const badge =
            critic?.winner === idea.id
              ? '<span class="pill on">winner</span>'
              : cut
                ? `<span class="pill">cut: ${esc(cut.reason)}</span>`
                : place
                  ? `<span class="pill">#${place}</span>`
                  : '';
          const sources = idea.sourceUrls.map((u) => urlLink(u));
          return `<section class="card">
<h3>${esc(idea.id)} ${badge}</h3>
<dl>
<dt>Card</dt><dd>${cardRef(idea.cardPostId)}<br>${esc(idea.borrowedTrick)}</dd>
<dt>Says</dt><dd style="white-space:pre-line">${esc(idea.says)}</dd>
<dt>Source</dt><dd>${esc(idea.source)}${sources.length ? bulletList(sources) : ''}</dd>
<dt>Format</dt><dd>${esc(idea.format)}</dd>
<dt>Tools</dt><dd>${esc(idea.tools.join(', '))}</dd>
<dt>Hook</dt><dd>${esc(hookLine(idea.hook))}</dd>
<dt>CTA</dt><dd>${esc(idea.cta)}</dd>
<dt>Facts</dt><dd>${bulletList(idea.facts.map((f) => esc(f)), 'none stated')}</dd>
<dt>Why it works</dt><dd style="white-space:pre-line">${esc(idea.whyItWorks)}</dd>
</dl>
</section>`;
        })
        .join('\n')
    : '<p class="muted">No ideas.</p>';

  // Stats per call, tool calls, failures.
  const statRows = [
    n.brainstorm ? statsRow('Brainstorm', n.brainstorm.stats) : '',
    critic ? statsRow('Critic', critic.stats) : '',
    ...n.briefs.map((r, k) => statsRow(`Brief ${k + 1} (${r.brief.ideaId})`, r.stats)),
  ].filter(Boolean);
  const statsHtml = `<div class="card" style="overflow-x:auto"><table>
<tr><th>Call</th><th>Model</th><th>Turns</th><th>Searches</th><th>Tokens in</th><th>Tokens out</th><th>Cost</th></tr>
${statRows.join('\n') || '<tr><td colspan="7" class="muted">No calls.</td></tr>'}
<tr><th>Night</th><th></th><th></th><th>${n.searches}</th><th></th><th></th><th>${usd(n.costUsd)}</th></tr>
</table>
${toolCalls('Brainstorm', n.brainstorm?.calls ?? [])}
${n.briefs.map((r, k) => toolCalls(`Brief ${k + 1}`, r.calls)).join('\n')}
</div>`;
  const failuresHtml = n.failures.length
    ? `<h3>Failures</h3>${bulletList(n.failures.map((f) => `${esc(f.step)}: ${esc(f.error)}`))}`
    : '';
  const warningsHtml = n.warnings.length ? `<h3>Warnings</h3>${bulletList(n.warnings.map(esc))}` : '';

  return `<h2>Ideator · ${esc(n.night)}</h2>
<p class="lede">${n.seed ? `Seeded: “${esc(n.seed)}” · ` : ''}${n.poolSize} cards read · ${ideas.length} ideas · ${n.searches} searches · ${usd(n.costUsd)}</p>
<h3>The brief</h3>
${briefHtml}
${unusedHtml}
<h3>The critic</h3>
${criticHtml}
<h3>Every idea</h3>
${ideaHtml}
<h3>Calls</h3>
${statsHtml}
${failuresHtml}
${warningsHtml}`;
}

/** A standalone page holding the given sections (seeded runs, which have no run report). */
export async function writeIdeatorPage(file: string, a: { title: string; sections: string[] }): Promise<string> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, page(a.title, `<h1>${esc(a.title)}</h1>\n${a.sections.join('\n')}`), 'utf8');
  return file;
}
