/**
 * The usability judge's stable prefix (planning/Wild Card/usability-judge.md §Layers): the "what we
 * want" card, the capability card and the house-looks card, behind one standing instruction.
 *
 * Nothing in it is hardcoded content: the "what we want" card is parsed from
 * planning/Wild Card/content-strategy.md at run time, and both other cards come from the notes
 * beside the code (lib/capabilities). The text is deterministic (no dates, ids or counts that
 * change between calls), so all 50 calls of a night share one cache entry (Haiku) and the same
 * bytes (Jev).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { capabilityCard, houseLooksCard } from '@/lib/capabilities';

export const CONTENT_STRATEGY_PATH = path.join(process.cwd(), 'planning', 'Wild Card', 'content-strategy.md');

export const JUDGE_STANDING_INSTRUCTION =
  'Judge from the post itself first. The comments are supporting evidence: use them to confirm or sharpen your read, never as the only reason.';

/** The fixed part of the strategy, as the judge and the interpret writer read it. */
export interface WhatWeWant {
  audience: string;
  promise: string;
  job: string;
  lens: string;
  voiceAndLook: string;
  voice: string;
  offLimits: string[];
}

/** How many off-limits rules the questions off_1…off_7 are written against. */
export const OFF_LIMITS_COUNT = 7;

/**
 * Clean one piece of strategy text for a prompt: drop the source citations in italics, bold and
 * code marks, and parenthetical examples (a quoted example or an "e.g."), since examples pull a
 * model toward themselves.
 */
export function cleanStrategyText(text: string): string {
  return text
    .replace(/\s*\*\([^*]*?\)\*/g, '')
    .replace(/\s*\(e\.g\.[^)]*\)/g, '')
    .replace(/\s*\([^)]*["“”][^)]*\)/g, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}

interface StrategyRow {
  name: string;
  question: string;
  answer: string;
}

function fixedPartRows(markdown: string): Map<number, StrategyRow> {
  const rows = new Map<number, StrategyRow>();
  for (const line of markdown.split('\n')) {
    const m = line.match(/^\|\s*(\d+)\.\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/);
    if (m) rows.set(Number(m[1]), { name: m[2]!, question: m[3]!, answer: m[4]! });
  }
  return rows;
}

function rowAnswer(rows: Map<number, StrategyRow>, n: number, label: string, opts: { dropAsides?: boolean } = {}): string {
  const row = rows.get(n);
  if (!row) throw new Error(`content-strategy.md: fixed-part row ${n} (${label}) not found`);
  let answer = cleanStrategyText(row.answer);
  if (opts.dropAsides) answer = answer.replace(/\s*\([^)]*\)/g, '').trim();
  if (!answer) throw new Error(`content-strategy.md: fixed-part row ${n} (${label}) is empty`);
  // An answer that is only "Yes…"/"No…" means nothing without the question it answers.
  return /^(yes|no)\b/i.test(answer) ? `${cleanStrategyText(row.question)} ${answer}` : answer;
}

function offLimitsRules(markdown: string): string[] {
  const start = markdown.search(/^## Off limits/m);
  if (start < 0) throw new Error('content-strategy.md: "## Off limits" section not found');
  const rest = markdown.slice(start).split('\n').slice(1).join('\n');
  const nextSection = rest.search(/^## /m);
  let body = nextSection >= 0 ? rest.slice(0, nextSection) : rest;
  const notCopied = body.search(/^\*\*Not copied/m);
  if (notCopied >= 0) body = body.slice(0, notCopied);
  const first = body.search(/^1\.\s/m);
  if (first < 0) throw new Error('content-strategy.md: no numbered off-limits rules');
  const rules = body
    .slice(first)
    .split(/^\d+\.\s+/m)
    .map((r) => cleanStrategyText(r))
    .filter(Boolean);
  if (rules.length !== OFF_LIMITS_COUNT) {
    throw new Error(`content-strategy.md: expected ${OFF_LIMITS_COUNT} off-limits rules (off_1…off_${OFF_LIMITS_COUNT}), found ${rules.length}`);
  }
  return rules;
}

/** Parse the sections the judge needs. Throws when the doc's shape changed, so a card is never silently empty. */
export function parseContentStrategy(markdown: string): WhatWeWant {
  const rows = fixedPartRows(markdown);
  const voiceLine = markdown.match(/^- \*\*Voice\*\*[^:]*:\s*(.+)$/m);
  if (!voiceLine) throw new Error('content-strategy.md: the "**Voice**" line is missing');
  return {
    audience: rowAnswer(rows, 2, "who it's for"),
    promise: rowAnswer(rows, 3, 'the promise'),
    job: rowAnswer(rows, 4, "Wild Card's job"),
    lens: rowAnswer(rows, 5, 'our lens'),
    voiceAndLook: rowAnswer(rows, 7, 'voice and look', { dropAsides: true }),
    voice: cleanStrategyText(voiceLine[1]!),
    offLimits: offLimitsRules(markdown),
  };
}

export interface WhatWeWantOptions {
  /**
   * Include the strategy's off-limits list (default). The ideator's prompts leave it out and read
   * the rules as worded in judge/questions.ts instead (ideaRuleQuestions), so the lenient bars
   * live in one place.
   */
  offLimits?: boolean;
}

export function renderWhatWeWantCard(w: WhatWeWant, opts: WhatWeWantOptions = {}): string {
  const head = [
    '# What we want',
    '',
    `Our audience: ${w.audience}`,
    `Our promise: ${w.promise}`,
    `Wild Card's job: ${w.job}`,
    `Our lens: ${w.lens}`,
    `Our voice and look: ${w.voiceAndLook.replace(/\.$/, '')}. Voice: ${w.voice.replace(/\.$/, '')}.`,
  ];
  if (opts.offLimits === false) return head.join('\n');
  return [
    ...head,
    '',
    '## The off-limits rules',
    '',
    'A post that does any of these is out, whatever its score.',
    '',
    ...w.offLimits.map((rule, i) => `${i + 1}. ${rule}`),
  ].join('\n');
}

export function loadContentStrategy(file: string = CONTENT_STRATEGY_PATH): string {
  return readFileSync(file, 'utf8');
}

/** The "what we want" card, assembled fresh from content-strategy.md. */
export function whatWeWantCard(strategyMarkdown: string = loadContentStrategy(), opts: WhatWeWantOptions = {}): string {
  return renderWhatWeWantCard(parseContentStrategy(strategyMarkdown), opts);
}

export interface JudgePrefixSources {
  strategyMarkdown?: string;
  capabilityCard?: string;
  houseLooksCard?: string;
}

/**
 * The judge's stable prefix. Jev gets it at the top of `state`; Haiku gets it as the cached
 * system block. Same text for both, so the comparison is fair.
 */
export function buildJudgePrefix(sources: JudgePrefixSources = {}): string {
  const wanted = whatWeWantCard(sources.strategyMarkdown ?? loadContentStrategy());
  const tools = sources.capabilityCard ?? capabilityCard();
  const looks = sources.houseLooksCard ?? houseLooksCard();
  return [
    'You judge Instagram posts made by other pages, to decide which could inspire a post on our page. For each post you see its images, a fact sheet, its caption and its top comments, and you answer fixed questions about it.',
    '',
    JUDGE_STANDING_INSTRUCTION,
    '',
    '"Our audience", "our promise", "our lens", "our voice and look" and "the off-limits rules" refer to the "What we want" card below. "Our tools" refers to the card "What the hub can make": judge whether we can make something only against those tools and public sources. The card "How our posts look" describes each of our looks.',
    '',
    wanted.trim(),
    '',
    tools.trim(),
    '',
    looks.trim(),
  ].join('\n');
}
