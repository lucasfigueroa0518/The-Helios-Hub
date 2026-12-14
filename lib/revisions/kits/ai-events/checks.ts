/**
 * AI Events checks. Hard (never bends, D16): every event fact on a slide comes from that event's listing (the
 * ingest), the cover's count and week come from the post's own data, numbers in the caption come from those, and a
 * custom design may not run code or fetch outside files. Soft (house rules an edit may set aside, D16): copy limits,
 * no emoji or "!", rank order from the ranking, posters shown whole, the look not repeated within two posts, #1
 * never named, 4–6 hashtags, the cover first.
 */
import { COPY_MAX, eventWhen } from '@/lib/ai-events/post';
import { AI_EVENTS_CITIES } from '@/lib/ai-events/types';
import type { PickedEvent } from '@/lib/ai-events/types';
import { weekFromKey } from '@/lib/networking/pick/week';
import { weekRangeLabel } from '@/lib/ai-events/post';
import type { AeSlide } from '@/lib/social/render/types';

import type { CheckResult, SetAside } from '../../kit';
import { htmlText } from '../../toolbox/engines/designer';
import { designProblems, numbersIn, splitHashtags, words } from './common';
import { cityOf, totalOf, type AeRow, type AeSlideRow } from './recipe';

export type ListingFacts = { event: PickedEvent; text: string };
export type ListingLookup = (eventId: string) => Promise<ListingFacts | null>;

const HOSTED_BY = /^hosted by\s+/i;
/** Joining words a slide may add around listing words. */
const GLUE = new Set(['and', '&', '·', 'at', 'the', 'a', 'of', 'in', 'by', 'with', 'for', 'on', '-', '|', ',']);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** The listing (networking.events) id behind a slide that shows an event, or null. */
export function eventIdOf(row: AeRow, slide: AeSlideRow): string | null {
  const a = slide.aiEvents;
  if (!a) return null;
  if (a.role === 'rank') return row.eventIds[a.rank - 1] ?? null;
  if (a.role === 'city') {
    const c = row.cities.find((x) => AI_EVENTS_CITIES[x.metro]?.label === a.city);
    return c?.picks[0]?.id ?? null;
  }
  return null;
}

/** Problems with one event slide's facts against its listing: words and numbers must come from it, the day and time must match it. */
export function pickProblems(where: string, pick: { when?: string; title?: string; host?: string; place?: string }, listing: ListingFacts): string[] {
  const out: string[] = [];
  const source = new Set(words(listing.text));
  const sourceNums = new Set(numbersIn(listing.text));
  const when = eventWhen(listing.event);
  if (pick.when !== undefined && norm(pick.when) !== norm(when)) out.push(`${where}: the day and time "${pick.when}" is not the listing's (${when})`);
  const check = (field: string, text: string | undefined) => {
    if (!text) return;
    const missing = words(text).filter((w) => !source.has(w) && !GLUE.has(w) && w !== '…' && w !== '...');
    if (missing.length) out.push(`${where}: the ${field} has words not in the event listing (${missing.slice(0, 4).join(', ')})`);
    const nums = numbersIn(text).filter((n) => !sourceNums.has(n));
    if (nums.length) out.push(`${where}: the ${field} has numbers not in the event listing (${nums.join(', ')})`);
  };
  check('title', pick.title?.replace(/…$/, ''));
  check('host', pick.host?.replace(HOSTED_BY, ''));
  check('place', pick.place);
  return out;
}

/** The cover's count, week and the caption's numbers (all from the post's own data). */
export function postFactProblems(row: AeRow, slides: readonly AeSlideRow[], checkCaption: boolean, listingNumbers: readonly string[]): string[] {
  const out: string[] = [];
  const total = totalOf(row);
  let week: string | null = null;
  try {
    const w = weekFromKey(row.weekKey);
    week = weekRangeLabel(w.startDate, w.endDate);
  } catch {
    week = null;
  }
  for (const s of slides) {
    const a = s.aiEvents;
    if (a?.role !== 'cover') continue;
    const where = `slide ${s.position + 1} (cover)`;
    if (total !== null) for (const n of numbersIn(a.lead)) if (Number(n) !== total) out.push(`${where}: "${n}" is not the number of events this week (${total})`);
    if (week && norm(a.week) !== norm(week)) out.push(`${where}: the week "${a.week}" is not the post's week (${week})`);
  }
  // A custom design's words are not the template's: its numbers must still come from the post's own data.
  for (const s of slides) {
    if (!s.customHtml) continue;
    const a = s.aiEvents as (AeSlide & { rank?: number }) | undefined;
    const own = new Set<string>(['1', ...listingNumbers, ...(total !== null ? [String(total)] : []), ...numbersIn(week ?? ''), ...(a ? numbersIn(copyOf(a).join(' ')) : []), ...(typeof a?.rank === 'number' ? [String(a.rank)] : [])]);
    const stray = numbersIn(htmlText(s.customHtml)).filter((n) => !own.has(n));
    if (stray.length) out.push(`slide ${s.position + 1} (custom design): numbers not in the post's data (${[...new Set(stray)].join(', ')})`);
  }
  if (checkCaption) {
    const allowed = new Set<string>(['1', ...(total !== null ? [String(total)] : []), ...listingNumbers]);
    const bad = numbersIn(splitHashtags(row.caption).body).filter((n) => !allowed.has(n));
    if (bad.length) out.push(`caption: numbers not in the post's data (${[...new Set(bad)].join(', ')})`);
  }
  return out;
}

const EMOJI = /\p{Extended_Pictographic}/u;
const copyOf = (a: AeSlide): string[] =>
  Object.entries(a as Record<string, unknown>).flatMap(([k, v]) =>
    k === 'look' || k === 'role' || k === 'layout' || k === 'treat' ? [] : typeof v === 'string' ? [v] : v && typeof v === 'object' && !Array.isArray(v) ? Object.values(v).filter((x): x is string => typeof x === 'string') : [],
  );

/** The house rules (soft) and the hard limits that are not facts (slide count, safe custom design). */
export function typeProblems(row: AeRow, recentLooks: readonly string[]): CheckResult {
  const hard: string[] = [];
  const soft: SetAside[] = [];
  const slides = row.render.slides;
  if (slides.length > 10) hard.push(`The post has ${slides.length} slides; Instagram takes at most 10.`);
  if (slides.length < 2) hard.push('A carousel needs at least 2 slides.');
  slides.forEach((s, i) => {
    const where = `slide ${i + 1}`;
    const a = s.aiEvents;
    if (s.customHtml) {
      const p = designProblems(s.customHtml, ['{{poster}}']);
      if (p.length) hard.push(`${where}: the custom design ${p.join('; ')}`);
      if (/(object-fit\s*:\s*cover|background-size\s*:\s*cover)/i.test(s.customHtml) && s.customHtml.includes('{{poster}}')) soft.push({ rule: 'Event posters are shown whole, never cropped', where });
    }
    if (!a) return;
    if (copyOf(a).some((t) => EMOJI.test(t) || t.includes('!'))) soft.push({ rule: 'No emoji or exclamation marks on AI Events slides', where });
    if (a.role === 'rank' || a.role === 'city') {
      const p = a.pick;
      if (p.title && p.title.length > COPY_MAX.title) soft.push({ rule: `Event titles fit in ${COPY_MAX.title} characters`, where });
      if (p.host && p.host.replace(HOSTED_BY, '').length > COPY_MAX.host) soft.push({ rule: `Hosts fit in ${COPY_MAX.host} characters`, where });
      if (p.place && p.place.length > COPY_MAX.place) soft.push({ rule: `Places fit in ${COPY_MAX.place} characters`, where });
    }
  });
  if (slides[0]?.aiEvents?.role !== 'cover' && slides.some((s) => s.aiEvents?.role === 'cover')) soft.push({ rule: 'The cover is the first slide', where: 'slide 1' });
  const ranks = slides.flatMap((s) => (s.aiEvents?.role === 'rank' ? [s.aiEvents.rank] : []));
  if (ranks.some((r, i) => i > 0 && r <= ranks[i - 1]!)) soft.push({ rule: 'Rank slides follow the ranking, in order', where: 'rank slides' });
  if (recentLooks.includes(row.look)) soft.push({ rule: 'A look is not repeated within 2 posts', where: 'whole post' });
  const top = cityOf(row)?.picks[0];
  const cap = splitHashtags(row.caption);
  if (top?.title && cap.body.toLowerCase().includes(top.title.toLowerCase())) soft.push({ rule: '#1 is never named; it is held back for the site', where: 'caption' });
  if (EMOJI.test(row.caption) || row.caption.includes('!')) soft.push({ rule: 'No emoji or exclamation marks in the caption', where: 'caption' });
  if (cap.tags.length < 4 || cap.tags.length > 6) soft.push({ rule: 'The caption has 4 to 6 hashtags', where: 'caption' });
  if (row.caption.length > 2200) hard.push(`The caption is ${row.caption.length} characters; Instagram takes at most 2200.`);
  return { hard, soft };
}
