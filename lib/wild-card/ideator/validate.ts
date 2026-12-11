/**
 * Code checks on the three calls' answers. The strict tool schemas and the critic's output schema fix
 * the shape; these check what a schema can't: ids that exist, counts, links, and the critic's
 * bookkeeping. Each returns the problems in plain words, which go back to the model once.
 */
import type { Check } from './loop';
import {
  CUT_REASONS,
  MAX_FACTORS,
  MAX_IDEAS,
  MIN_FACTORS,
  MIN_IDEAS,
  MAKEABLE_FORMATS,
  TREATMENTS,
  type Brief,
  type CriticResult,
  type CutReason,
  type Idea,
  type PostFormat,
  type Treatment,
  type WorkingFactor,
} from './types';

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

/** A link reduced to the page it names: host without www, path without a trailing slash, the query without tracking tags. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url.trim());
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k);
    const q = u.searchParams.toString();
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch {
    return url.trim();
  }
}

function format(v: unknown, where: string, errors: string[]): PostFormat {
  const f = text(v);
  if ((MAKEABLE_FORMATS as readonly string[]).includes(f)) return f as PostFormat;
  errors.push(`${where}format "${f}" is not one of: ${MAKEABLE_FORMATS.join(', ')}`);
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

/** A calendar date as YYYY-MM-DD that names a real day. */
export function isIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/**
 * moment_until / good_until → an ISO date, or null when evergreen (empty). Absent reads as null
 * (answers written before the field; the strict schemas always send it). A date must be a real day,
 * not before tonight.
 */
export function momentDate(v: unknown, a: { key: string; night?: string }, where: string, errors: string[]): string | null {
  const d = text(v);
  if (!d) return null;
  if (!isIsoDate(d)) {
    errors.push(`${where}${a.key} "${d}" is not a date as YYYY-MM-DD; give the last day it still lands, or leave it empty when it is evergreen`);
    return null;
  }
  const tonight = a.night?.slice(0, 10);
  if (tonight && d < tonight) errors.push(`${where}${a.key} ${d} is before tonight (${tonight}); give the last day it still lands, or leave it empty when it is evergreen`);
  return d;
}

/** A factor's what and effect are one line each (generator.md G19): at most this many words. */
export const MAX_FACTOR_WORDS = 25;

const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/**
 * submit_ideas' and submit_brief's `factors` (snake_case) → WorkingFactor[] (camelCase). True binary
 * rules only: the count (MIN_FACTORS–MAX_FACTORS with a card, none without), at least one we carry,
 * why_leave exactly on a leave, no recognized image on a leave, the slide within the card, and one-line
 * what and effect. Whether a factor really is why the post works stays with the model.
 */
export function parseFactors(v: unknown, a: { hasCard: boolean; slides: number | null }, where: string, errors: string[]): WorkingFactor[] {
  if (!Array.isArray(v)) {
    errors.push(`${where}factors is missing; send ${a.hasCard ? `${MIN_FACTORS} to ${MAX_FACTORS} factors, strongest first` : 'an empty list (there is no inspiring post)'}`);
    return [];
  }
  if (!a.hasCard) {
    if (v.length) errors.push(`${where}factors has ${v.length}, but there is no inspiring post; send an empty list`);
    return [];
  }
  if (v.length < MIN_FACTORS || v.length > MAX_FACTORS) errors.push(`${where}${v.length} factors; name ${MIN_FACTORS} to ${MAX_FACTORS}, strongest first`);
  const factors = v.map((item, i): WorkingFactor => {
    const at = `${where}factor ${i + 1}: `;
    const r = isObject(item) ? item : {};
    if (!isObject(item)) errors.push(`${at}not an object`);
    const oneLine = (key: string): string => {
      const s = text(r[key]);
      if (!s) errors.push(`${at}${key} is empty; write one line`);
      else if (wordCount(s) > MAX_FACTOR_WORDS) errors.push(`${at}${key} has ${wordCount(s)} words; keep it to one line of ${MAX_FACTOR_WORDS} or fewer`);
      return s;
    };
    const what = oneLine('what');
    const effect = oneLine('effect');
    const slide = r.slide;
    let slideN = 0;
    if (typeof slide !== 'number' || !Number.isInteger(slide) || slide < 0) errors.push(`${at}slide ${JSON.stringify(slide ?? null)} is not a whole number 0 or more; give the slide (1-based) where it shows most, or 0 for the whole post`);
    else if (a.slides !== null && slide > a.slides) errors.push(`${at}slide ${slide} is past the post's last slide (${a.slides}); give the slide where it shows most, or 0 for the whole post`);
    else slideN = slide;
    const t = text(r.treatment);
    const treatment = (TREATMENTS as readonly string[]).includes(t) ? (t as Treatment) : null;
    if (!treatment) errors.push(`${at}treatment "${t}" is not one of: ${TREATMENTS.join(', ')}`);
    const whyLeave = text(r.why_leave);
    const recognized = text(r.recognized);
    if (treatment === 'leave') {
      if (!whyLeave) errors.push(`${at}is left, so why_leave needs one line: why it isn't ours to take`);
      if (recognized) errors.push(`${at}is left, so recognized must be empty: we don't carry an image we leave`);
    } else if (treatment && whyLeave) errors.push(`${at}why_leave is set on a factor we ${treatment}; leave it empty (it is for leave only)`);
    return { what, effect, slide: slideN, treatment: treatment ?? 'keep', whyLeave: treatment === 'leave' ? whyLeave : '', recognized: treatment === 'leave' ? '' : recognized };
  });
  if (factors.length && v.every((f) => isObject(f) && text(f.treatment) === 'leave')) {
    errors.push(`${where}every factor is leave; carry at least one, or don't build on a post whose pull is all ours to leave`);
  }
  return factors;
}

/** A card's slide count for the factor check: its saved images; null when none were saved (unknown). */
export const cardSlides = (card: { input: { images: { files: readonly string[] } } } | null | undefined): number | null => {
  const n = card?.input.images.files.length ?? 0;
  return n > 0 ? n : null;
};

/**
 * submit_ideas → ideas with ids idea-1… in submission order. `slides`: each pool card's slide count, where known.
 * `format`: the format a seed asks for (null or absent: any makeable format); an idea of another format fails.
 */
export function validateIdeas(input: unknown, a: { poolIds: ReadonlySet<string>; seeded: boolean; slides?: ReadonlyMap<string, number | null>; night?: string; format?: PostFormat | null }): Check<Idea[]> {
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
    const idea: Idea = {
      id: `idea-${i + 1}`,
      cardPostId: card || null,
      borrowedTrick,
      says: required(r, 'says', where, errors),
      source: required(r, 'source', where, errors),
      sourceUrls: urls,
      format: format(r.format, where, errors),
      tools: tools(r.tools, where, errors),
      hook: hookOf(r.hook, where, errors),
      cta: required(r, 'cta', where, errors),
      facts: texts(r.facts),
      factors: parseFactors(r.factors, { hasCard: Boolean(card), slides: card ? (a.slides?.get(card) ?? null) : null }, where, errors),
      whyItWorks: required(r, 'why_it_works', where, errors),
      momentUntil: momentDate(r.moment_until, { key: 'moment_until', night: a.night }, where, errors),
    };
    if (a.format && text(r.format) && idea.format !== a.format) errors.push(`${where}format "${idea.format}": Lucas's seed asks for a ${a.format}; every idea is a ${a.format}`);
    return idea;
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: ideas };
}

/**
 * The hook (G44): every word on the first frame, sent as a list with one item per part in reading
 * order, kept one part per line. An empty list means the first frame has no words.
 */
function hookOf(v: unknown, where: string, errors: string[]): string {
  if (!Array.isArray(v)) {
    errors.push(`${where}hook must be a list: the first frame's words, one item per part in reading order; an empty list when it has no words`);
    return '';
  }
  const parts = v.map((p) => (typeof p === 'string' ? p.replace(/\s+/g, ' ').trim() : ''));
  if (parts.some((p) => !p)) errors.push(`${where}hook has an empty part; drop it, or send an empty list when the first frame has no words`);
  return parts.filter(Boolean).join('\n');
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

/**
 * `slides`: the card's slide count when known (the brief's factors may not point past it).
 * `searched`: every link the brief's web searches returned; the proof of our claim must link to one of them (G48).
 */
export function validateBrief(input: unknown, a: { night: string; seed: string | null; idea: Idea; slides?: number | null; searched?: ReadonlySet<string> }): Check<Brief> {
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
  const ourClaim = text(input.our_claim);
  const proof = input.proof === undefined ? 0 : Number.isInteger(input.proof) ? (input.proof as number) : -1;
  const proofFact = proof > 0 ? facts[proof - 1] : undefined;
  if (proof < 0) errors.push('proof is not a whole number; give the number of the fact that holds the study, or 0');
  else if (!ourClaim && proof > 0) errors.push(`proof names fact ${proof} but our_claim is empty; name the claim, or give 0`);
  else if (proof > 0 && !proofFact) errors.push(`proof names fact ${proof} but the brief has ${facts.length} facts`);
  else if (proofFact && isHttpUrl(proofFact.sourceUrl)) {
    const seen = new Set([...(a.searched ?? [])].map(pageKey));
    if (!seen.has(pageKey(proofFact.sourceUrl))) errors.push(`fact ${proof}, the proof, links to ${proofFact.sourceUrl}, which none of your web searches returned; cite the study by a link your search returned, or set proof to 0 when no study you found fits`);
  }
  const cover = text(input.cover);
  if (a.idea.cardPostId !== null && !cover) errors.push("cover is empty; name what meets the eye first on the inspiring post's cover and on ours");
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
    hook: hookOf(input.hook, '', errors),
    cta: required(input, 'cta', '', errors),
    facts,
    droppedFacts,
    forTheMaker: text(input.for_the_maker),
    factors: parseFactors(input.factors, { hasCard: a.idea.cardPostId !== null, slides: a.slides ?? null }, '', errors),
    ourClaim,
    proof: Math.max(proof, 0),
    cover,
    stands: input.stands === true,
    goodUntil: momentDate(input.good_until, { key: 'good_until', night: a.night }, '', errors),
  };
  return errors.length ? { ok: false, errors } : { ok: true, value: brief };
}
