/**
 * The reviewer (makers-contract.md §1 step 5): one Sonnet call that judges the finished post against
 * its charter's checks and the standing checks, with the rendered frames, the caption and the
 * inspiring post in view. Structured output: `{ checks: [{ group, check, pass, note }], fixes: [...] }`.
 *
 * Code makes the result whole: exactly one result per expected check, in the order the user message
 * numbers them (reviewChecks: one factor check per working factor the post carries first, then the
 * charter's weak spots, facts and landing, then the standing checks), each under the check's own
 * words; a check the model left out is a failure noted "not judged". A malformed reply is retried once
 * (writer.ts structuredCall).
 */
import type Anthropic from '@anthropic-ai/sdk';

import type { Check } from '@/lib/wild-card/ideator/loop';
import type { MessagesCreate, ReadImage, SpendTally } from '@/lib/wild-card/trend/llm';

import { frameImages } from './caption';
import { buildReviewerSystem, renderReviewerUser, reviewChecks } from './maker-prompts';
import { CHECK_GROUPS, REVIEWER_MODEL_DEFAULT, type CheckGroup, type CheckResult, type FixOrder, type RenderedFrame, type Review, type Words } from './post-types';
import type { Charter } from './types';
import { structuredCall } from './writer';

export const REVIEWER_MAX_TOKENS = 16_000;
export const NOT_JUDGED = 'not judged';

export function reviewerOutputSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      checks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            n: { type: 'integer', description: "The check's number in the list" },
            group: { type: 'string', enum: [...CHECK_GROUPS] },
            check: { type: 'string', description: 'The check line, word for word as given' },
            pass: { type: 'boolean' },
            note: { type: 'string', description: 'For a fail: the frame, the element and what is wrong. May be empty for a pass.' },
          },
          required: ['n', 'group', 'check', 'pass', 'note'],
          additionalProperties: false,
        },
      },
      fixes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            to: { type: 'string', enum: ['writer', 'composer', 'caption'] },
            frame: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
            element: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            fix: { type: 'string', description: 'What must change, not the new words or layout' },
          },
          required: ['to', 'frame', 'element', 'fix'],
          additionalProperties: false,
        },
      },
    },
    required: ['checks', 'fixes'],
    additionalProperties: false,
  };
}

/** Every check the review must answer, numbered as the user message numbers them: factor checks first, then weak spots, facts, landing, standing. */
export function expectedChecks(c: Charter): { group: CheckGroup; check: string }[] {
  return reviewChecks(c).map((x) => ({ group: x.group as CheckGroup, check: x.check }));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Exactly one result per expected check. A model result is matched to a check by its text (same
 * group first, then any group); unmatched results are dropped; a check with no result fails as
 * "not judged". A fail with no note gets one.
 */
export function completeChecks(c: Charter, got: (CheckResult & { n?: number })[]): CheckResult[] {
  const used = new Set<number>();
  const take = (pred: (r: CheckResult & { n?: number }) => boolean) => {
    const i = got.findIndex((r, j) => !used.has(j) && pred(r));
    if (i < 0) return null;
    used.add(i);
    return got[i]!;
  };
  return expectedChecks(c).map((e, i) => {
    // By number first (the list is numbered in the user message), then by the check's own words.
    const r =
      take((x) => x.n === i + 1) ??
      take((x) => x.group === e.group && norm(x.check) === norm(e.check)) ??
      take((x) => norm(x.check) === norm(e.check));
    if (!r) return { group: e.group, check: e.check, pass: false, note: NOT_JUDGED };
    const note = r.note.trim();
    return { group: e.group, check: e.check, pass: r.pass, note: !r.pass && !note ? 'Failed, with no note.' : note };
  });
}

/** The reply's shape (the schema), before completeChecks. */
export function parseReview(json: unknown): Check<{ checks: (CheckResult & { n?: number })[]; fixes: FixOrder[] }> {
  const o = (json ?? {}) as { checks?: unknown; fixes?: unknown };
  if (!Array.isArray(o.checks) || !Array.isArray(o.fixes)) return { ok: false, errors: ['The answer needs a checks array and a fixes array.'] };
  const errors: string[] = [];
  const checks: (CheckResult & { n?: number })[] = [];
  for (const x of o.checks as Record<string, unknown>[]) {
    if (!x || !CHECK_GROUPS.includes(x.group as CheckGroup) || typeof x.check !== 'string' || typeof x.pass !== 'boolean') {
      errors.push(`A check result is malformed: ${JSON.stringify(x)}.`);
      continue;
    }
    checks.push({ ...(typeof x.n === 'number' ? { n: x.n } : {}), group: x.group as CheckGroup, check: x.check, pass: x.pass, note: typeof x.note === 'string' ? x.note : '' });
  }
  const fixes: FixOrder[] = [];
  for (const x of o.fixes as Record<string, unknown>[]) {
    if (!x || (x.to !== 'writer' && x.to !== 'composer' && x.to !== 'caption') || typeof x.fix !== 'string' || !x.fix.trim()) {
      errors.push(`A fix order is malformed: ${JSON.stringify(x)}.`);
      continue;
    }
    fixes.push({
      to: x.to,
      frame: typeof x.frame === 'number' && Number.isInteger(x.frame) ? x.frame : null,
      element: typeof x.element === 'string' && x.element.trim() ? x.element.trim() : null,
      fix: x.fix.trim(),
    });
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: { checks, fixes } };
}

export interface ReviewPostOptions {
  create: MessagesCreate;
  model?: string;
  charter: Charter;
  words: Words;
  caption: string;
  frames: RenderedFrame[];
  /** The inspiring post's images. */
  images: Anthropic.ImageBlockParam[];
  tally?: SpendTally;
  capUsd?: number;
  /** Reads the frame PNGs (default: from disk). */
  readImage?: ReadImage;
}

export async function reviewPost(o: ReviewPostOptions): Promise<Review> {
  const model = o.model ?? REVIEWER_MODEL_DEFAULT;
  const frames = await frameImages(o.frames, o.readImage);
  const r = await structuredCall({
    create: o.create,
    model,
    system: buildReviewerSystem(),
    user: [{ type: 'text', text: renderReviewerUser(o.charter, o.words, o.caption) }, ...frames, ...o.images],
    schema: reviewerOutputSchema(),
    maxTokens: REVIEWER_MAX_TOKENS,
    check: parseReview,
    tally: o.tally,
    capUsd: o.capUsd,
    label: 'Reviewer',
  });
  return { checks: completeChecks(o.charter, r.value.checks), fixes: r.value.fixes, stats: r.stats };
}
