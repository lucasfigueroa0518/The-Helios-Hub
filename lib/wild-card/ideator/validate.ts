/**
 * Code checks on the three calls' answers. The strict tool schemas and the critic's output schema fix
 * the shape; these check what a schema can't: ids that exist, counts, links, and the critic's
 * bookkeeping. Each returns the problems in plain words, which go back to the model once.
 */
import type { Check } from './loop';
import { CUT_REASONS, MAX_IDEAS, MIN_IDEAS, POST_FORMATS, type Brief, type CriticResult, type CutReason, type Idea, type PostFormat } from './types';

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function format(v: unknown, where: string, errors: string[]): PostFormat {
  const f = text(v);
  if ((POST_FORMATS as readonly string[]).includes(f)) return f as PostFormat;
  errors.push(`${where}format "${f}" is not one of: ${POST_FORMATS.join(', ')}`);
  return 'photo';
}

function tools(v: unknown, where: string, errors: string[]): string[] {
  const list = [...new Set(texts(v))];
  if (!list.length) errors.push(`${where}tools is empty; name the tools that make it`);
  return list;
}

function required(r: Raw, key: string, where: string, errors: string[]): string {
  const v = text(r[key]);
  if (!v) errors.push(`${where}${key} is empty`);
  return v;
}

/** submit_ideas → ideas with ids idea-1… in submission order. */
export function validateIdeas(input: unknown, a: { poolIds: ReadonlySet<string>; seeded: boolean }): Check<Idea[]> {
  const raw = isObject(input) && Array.isArray(input.ideas) ? input.ideas : null;
  if (!raw) return { ok: false, errors: ['ideas is missing'] };
  const errors: string[] = [];
  if (raw.length < MIN_IDEAS || raw.length > MAX_IDEAS) errors.push(`${raw.length} ideas; submit ${MIN_IDEAS} to ${MAX_IDEAS}`);
  const ideas = raw.map((item, i): Idea => {
    const where = `idea ${i + 1}: `;
    const r = isObject(item) ? item : {};
    if (!isObject(item)) errors.push(`${where}not an object`);
    const card = text(r.card_post_id);
    if (card && !a.poolIds.has(card)) errors.push(`${where}card_post_id "${card}" is not in tonight's pool`);
    if (!card && !a.seeded) errors.push(`${where}card_post_id is empty; every idea borrows from a card in tonight's pool`);
    const urls = texts(r.source_urls);
    for (const u of urls) if (!isHttpUrl(u)) errors.push(`${where}source_urls holds "${u}", not an http(s) link`);
    // An idea with no card (seeded nights only) has no trick to borrow.
    const borrowedTrick = card ? required(r, 'borrowed_trick', where, errors) : text(r.borrowed_trick);
    return {
      id: `idea-${i + 1}`,
      cardPostId: card || null,
      borrowedTrick,
      says: required(r, 'says', where, errors),
      source: required(r, 'source', where, errors),
      sourceUrls: urls,
      format: format(r.format, where, errors),
      tools: tools(r.tools, where, errors),
      hook: required(r, 'hook', where, errors),
      cta: required(r, 'cta', where, errors),
      facts: texts(r.facts),
      whyItWorks: required(r, 'why_it_works', where, errors),
    };
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: ideas };
}

/** The critic's JSON → cuts, ranking and winner. Every idea appears exactly once across cuts and ranking. */
export function validateCritic(raw: unknown, ideaIds: readonly string[], ruleKeys: readonly string[]): Check<Omit<CriticResult, 'stats'>> {
  if (!isObject(raw)) return { ok: false, errors: ['the answer is not an object'] };
  const errors: string[] = [];
  const known = new Set(ideaIds);
  const seen = new Map<string, number>();
  const count = (id: string, where: string) => {
    if (!known.has(id)) errors.push(`${where} names "${id}", which is not one of tonight's ideas (${ideaIds.join(', ')})`);
    seen.set(id, (seen.get(id) ?? 0) + 1);
  };

  const cuts = (Array.isArray(raw.cuts) ? raw.cuts : []).map((c, i) => {
    const r = isObject(c) ? c : {};
    const where = `cut ${i + 1}`;
    const ideaId = text(r.idea_id);
    count(ideaId, where);
    const reason = text(r.reason);
    if (!(CUT_REASONS as readonly string[]).includes(reason)) errors.push(`${where}: reason "${reason}" is not one of: ${CUT_REASONS.join(', ')}`);
    const rule = text(r.rule);
    if (reason === 'rule' && !ruleKeys.includes(rule)) errors.push(`${where}: a rule cut names the rule it breaks (one of: ${ruleKeys.join(', ')})`);
    if (reason !== 'rule' && rule) errors.push(`${where}: rule is set on a cut whose reason is ${reason}; leave it empty`);
    const detail = text(r.detail);
    if (!detail) errors.push(`${where}: detail is empty; say why you cut it`);
    return { ideaId, reason: reason as CutReason, rule: reason === 'rule' ? rule : null, detail };
  });

  const ranking = (Array.isArray(raw.ranking) ? raw.ranking : []).map((x, i) => {
    const r = isObject(x) ? x : {};
    const ideaId = text(r.idea_id);
    count(ideaId, `ranking ${i + 1}`);
    const why = text(r.why);
    if (!why) errors.push(`ranking ${i + 1}: why is empty`);
    return { ideaId, why };
  });

  for (const id of ideaIds) {
    const n = seen.get(id) ?? 0;
    if (n === 0) errors.push(`${id} is neither cut nor ranked; cut it or rank it`);
    else if (n > 1) errors.push(`${id} appears ${n} times across cuts and ranking; give it once`);
  }

  const winner = text(raw.winner);
  const why = text(raw.why);
  if (ranking.length) {
    if (winner !== ranking[0]!.ideaId) errors.push(`winner "${winner}" is not the first idea in your ranking (${ranking[0]!.ideaId})`);
    if (!why) errors.push('why is empty; say why the winner wins');
  } else if (winner) errors.push(`winner "${winner}" is set but the ranking is empty; leave it empty when every idea is cut`);

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { cuts, ranking, winner: ranking[0]?.ideaId ?? null, why } };
}

export const MAX_TITLE_WORDS = 12;

/** submit_brief → the brief, with id `${night}-${idea.id}`. */
/** The organized shape of a brief's idea (generator.md G5): its labelled lines, in order. */
export const IDEA_LABELS = ['Point:', 'We say, in order:', 'Stance:'] as const;

export function validateBrief(input: unknown, a: { night: string; seed: string | null; idea: Idea }): Check<Brief> {
  if (!isObject(input)) return { ok: false, errors: ['the brief is not an object'] };
  const errors: string[] = [];
  const title = required(input, 'title', '', errors);
  const words = title.split(/\s+/).filter(Boolean).length;
  if (words > MAX_TITLE_WORDS) errors.push(`title has ${words} words; keep it to ten`);
  const facts = (Array.isArray(input.facts) ? input.facts : []).map((f, i) => {
    const r = isObject(f) ? f : {};
    const claim = text(r.claim);
    const sourceUrl = text(r.source_url);
    if (!claim) errors.push(`fact ${i + 1}: claim is empty`);
    if (!isHttpUrl(sourceUrl)) errors.push(`fact ${i + 1}: source_url "${sourceUrl}" is not an http(s) link`);
    return { claim, sourceUrl };
  });
  const droppedFacts = (Array.isArray(input.dropped_facts) ? input.dropped_facts : []).map((f, i) => {
    const r = isObject(f) ? f : {};
    const claim = text(r.claim);
    if (!claim) errors.push(`dropped fact ${i + 1}: claim is empty`);
    return { claim, why: text(r.why) };
  });
  if (typeof input.stands !== 'boolean') errors.push('stands is missing');
  const idea = required(input, 'idea', '', errors);
  for (const label of IDEA_LABELS) if (idea && !idea.includes(label)) errors.push(`idea has no "${label}" line; write it as Point, We say in order, Stance`);
  const brief: Brief = {
    id: `${a.night}-${a.idea.id}`,
    night: a.night,
    seed: a.seed,
    ideaId: a.idea.id,
    cardPostId: a.idea.cardPostId,
    title,
    idea,
    format: format(input.format, '', errors),
    tools: tools(input.tools, '', errors),
    borrowedTrick: text(input.borrowed_trick),
    hook: required(input, 'hook', '', errors),
    cta: required(input, 'cta', '', errors),
    facts,
    droppedFacts,
    forTheMaker: text(input.for_the_maker),
    stands: input.stands === true,
  };
  return errors.length ? { ok: false, errors } : { ok: true, value: brief };
}
