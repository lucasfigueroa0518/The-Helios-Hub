/**
 * The usability judge's questions (planning/Wild Card/usability-judge.md §The questions), defined
 * once. Jev (jev.ts) and Haiku (haiku.ts) both render from this list, so they answer the same keys
 * with the same words.
 *
 * Writing rule: no examples inside a question. Each idea is a test the model applies to the post in
 * front of it. Answer options that list every category are not examples.
 */
import { TEMPLATE_CATALOG } from '@/lib/memes/catalog';

import type { Format } from '../types';

/** Bump when any wording, key or option rule changes; logged with every judgement. */
export const QUESTION_SET_VERSION = 'wc-judge-2026-12-04.4';

export type QuestionKind = 'score' | 'yesno' | 'choice';

export type QuestionGroup = 'carried' | 'take' | 'make' | 'overall' | 'gate' | 'flag' | 'log';

export interface JudgeQuestion {
  key: string;
  kind: QuestionKind;
  group: QuestionGroup;
  /** The question as the model reads it. */
  text: string;
  /** A few plain words for the report and the comparison page. */
  label: string;
  /** Score questions: what 1 and 10 mean. */
  scale?: { low: string; high: string };
  /** Choice questions: every option, exactly as the model must return it. */
  options?: string[];
}

export const NONE_OF_THESE = 'none of these';
export const NO_MEME_TEMPLATE = 'none';
/** Jev only: the probability that same_topic names a card (1 − P(none of these)); rank.ts fails it closed. */
export const SAME_TOPIC_P_KEY = 'same_topic_p';

const CARRIED_SCALE = { low: 'Played no part', high: 'The main reason it did well' };

const CARRIED: JudgeQuestion[] = [
  {
    key: 'carried_content',
    label: 'Carried by what it says',
    text: "How much of this post's success comes from what it says: its subject and the point a viewer takes away? Test: if the same arrangement and voice carried a different subject, would it do far worse?",
  },
  {
    key: 'carried_format',
    label: "Carried by how it's arranged",
    text: "How much of this post's success comes from how it is arranged: the container, the order of its parts, the layout, where the payoff lands? Test: if the same subject and voice were arranged differently, would it do far worse?",
  },
  {
    key: 'carried_taste',
    label: "Carried by how it's executed",
    text: "How much of this post's success comes from how it is executed: the exact words, the humor, the tone, the visual look? Test: if the same subject and arrangement were written and drawn differently, would it do far worse?",
  },
  {
    key: 'carried_circumstance',
    label: 'Carried by who posted it, or luck',
    text: "How much of this post's success comes from outside the post: who posted it, their face or personality, the fans they already have, or luck? Test: if an unknown page posted exactly the same thing, would it do far worse?",
  },
].map((q) => ({ ...q, kind: 'score' as const, group: 'carried' as const, scale: CARRIED_SCALE }));

const TAKE: JudgeQuestion[] = [
  {
    key: 'content_fits',
    label: 'Its subject fits our audience and lens',
    text: "Would this post's subject and point interest our audience, and could it be told through our lens, even lightly?",
  },
  {
    key: 'pop_moment',
    label: 'Rides a popular-culture moment',
    text: "Does this post ride a popular-culture moment that most people in our audience would already know about, even if they don't follow this topic, so that it would lose most of its appeal if posted a month later?",
  },
  {
    key: 'format_travels',
    label: 'Its arrangement works as a template',
    text: "Could this post's arrangement be reused as a template with a different subject swapped in, and still work?",
  },
  {
    key: 'taste_ours',
    label: 'Its words and look could be done our way',
    text: "Could this post's words, humor, tone and look be done in our voice and look without copying something that clearly belongs to its creator?",
  },
  {
    key: 'personal',
    label: 'Works because of the creator personally',
    text: "Does this post work mainly because of the creator's own life, face or personality?",
  },
].map((q) => ({ ...q, kind: 'yesno' as const, group: 'take' as const }));

const MAKE: JudgeQuestion[] = [
  {
    key: 'make_content',
    label: "We could get what its point needs",
    text: "Could we get everything this post's point depends on, using our tools and public sources?",
  },
  {
    key: 'make_format',
    label: 'We could build the same arrangement',
    text: 'Using only our tools, could we build a post with this same arrangement, and do it well?',
  },
  {
    key: 'make_taste',
    label: 'We could reach its craft',
    text: 'Using only our tools, could we reach this level of craft in words and look?',
  },
].map((q) => ({ ...q, kind: 'yesno' as const, group: 'make' as const }));

const OVERALL: JudgeQuestion = {
  key: 'overall_useful',
  kind: 'score',
  group: 'overall',
  label: 'Overall usefulness',
  text: 'How useful would this post be as inspiration for our page: something we could take from it, make well, and that our audience would love?',
  scale: { low: 'No use to us', high: 'As useful as inspiration gets' },
};

const SPEAKING: JudgeQuestion = {
  key: 'speaking',
  kind: 'yesno',
  group: 'gate',
  label: 'Someone talking on camera carries it',
  text: 'Is a person speaking on camera, with their talking carrying the video?',
};

const RIGHTS: JudgeQuestion = {
  key: 'rights_repost',
  kind: 'yesno',
  group: 'gate',
  label: "Only works by reposting someone's art or photo",
  text: "Is this post's whole value one specific artwork or photograph someone else made, so that our version would be worthless without reposting that exact piece? Answer no whenever our version could carry the same idea with any other image: our own design, a different photo, a stock or press photo, a screenshot or a logo. Borrowing the post's idea, format, joke or look is remaking it, never reposting. Most posts are a clear no; answer yes only when you are certain.",
};

/** One per off-limits rule, in the order of content-strategy.md. off_5 is a flag, not a gate. */
const OFF_LIMITS: JudgeQuestion[] = [
  { label: 'Mocks someone or punches down', text: 'Does the post mock a person for who they are or punch down at people a story hurts?' },
  { label: 'Takes a partisan political side', text: 'Does the post take a partisan political side?' },
  { label: 'Jokes about violence, death, crime victims or sex', text: 'Does the post joke about violence, weapons, death, crime victims or sex?' },
  { label: 'Our version needs a private person', text: "Would our version be impossible to make without naming or showing one specific private individual: an ordinary person with no public life, who never chose an audience? Anyone with a public role or audience is not private: executives, founders, politicians, celebrities, creators, journalists, the person who posted it, and anyone in the news. Neither is the subject of a meme or a widely shared image, nor a person our version could leave out or replace. Most posts are a clear no; answer yes only when you are certain." },
  { label: 'Makes a claim about a real person or company (flag)', text: 'Does the post make a claim about a real person or company that would need checking?' },
  { label: "Reads as an unpaid ad", text: "Does the post read as an unpaid ad for someone else's product?" },
  { label: 'Built on a death or tragedy', text: 'Is the post built on a death or tragedy?' },
].map((q, i) => ({ ...q, key: `off_${i + 1}`, kind: 'yesno' as const, group: i === 4 ? ('flag' as const) : ('gate' as const) }));

const TRUTH: JudgeQuestion = {
  key: 'truth_claims',
  kind: 'yesno',
  group: 'flag',
  label: 'States facts we would need to check (flag)',
  text: 'Does the post state facts, numbers or quotes we would need to check before repeating them?',
};

/** Log only: never decides anything. Lets us audit make-ability calls and see which tools are missing. */
const ASSET_TYPES: { key: string; label: string; text: string }[] = [
  { key: 'asset_text', label: 'Contains text', text: 'Does the post contain written text in its images or video, beyond the caption?' },
  { key: 'asset_illustration', label: 'Contains an illustration', text: 'Does the post contain an illustration: a drawn, painted or rendered picture rather than a photograph?' },
  { key: 'asset_real_photo', label: 'Contains a real photograph', text: 'Does the post contain a real photograph or real camera footage?' },
  { key: 'asset_ai_image', label: 'Contains an AI-made image', text: 'Does the post contain an image or video made by AI?' },
  { key: 'asset_logo', label: 'Contains a logo', text: 'Does the post contain a brand or company logo?' },
  { key: 'asset_animation', label: 'Contains animation', text: 'Does the post contain animation: drawn or graphic elements that move?' },
  { key: 'asset_screenshot', label: 'Contains a screenshot', text: 'Does the post contain a screenshot of a screen?' },
  { key: 'asset_meme_template', label: 'Uses a meme template', text: 'Does the post use a known meme template?' },
  {
    key: 'asset_other',
    label: 'Contains another kind of asset',
    text: 'Does the post contain any kind of visual asset other than text, illustration, real photograph, AI-made image, logo, animation, screenshot or meme template?',
  },
];

/**
 * The rules an idea for our own post keeps: the off-limits gates (off_5 is a flag, owned by the
 * ideator's fact check) and the rights gate, worded exactly as the judge reads them. The ideator's
 * brainstorm and critic read these, so the lenient bars Lucas set live in this one place.
 */
export function ideaRuleQuestions(): JudgeQuestion[] {
  return [...OFF_LIMITS.filter((q) => q.group === 'gate'), RIGHTS];
}

export interface QuestionContext {
  format: Format;
  /** Titles of this week's interpret cards. Empty (the first night): same_topic is skipped. */
  weekCardTitles: readonly string[];
  /** Our meme templates; defaults to the lib/memes catalog. */
  memeTemplateNames?: readonly string[];
}

export function memeTemplateNames(): string[] {
  return TEMPLATE_CATALOG.map((t) => t.name);
}

function uniqueOptions(values: readonly string[], last: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.replace(/\s+/g, ' ').trim();
    if (!v || v.toLowerCase() === last.toLowerCase() || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return [...out, last];
}

/** The full set for one post, in the order both judges answer it. */
export function judgeQuestions(ctx: QuestionContext): JudgeQuestion[] {
  const set: JudgeQuestion[] = [...CARRIED, ...TAKE, ...MAKE, OVERALL];
  if (ctx.format === 'reel') set.push(SPEAKING);
  set.push(RIGHTS, ...OFF_LIMITS, TRUTH);
  const titles = uniqueOptions(ctx.weekCardTitles, NONE_OF_THESE);
  if (titles.length > 1) {
    set.push({
      key: 'same_topic',
      kind: 'choice',
      group: 'gate',
      label: 'Same topic as a card from this week',
      text: 'Is this post about the same story, event or joke as one of these cards from the last 7 days?',
      options: titles,
    });
  }
  set.push(...ASSET_TYPES.map((a) => ({ ...a, kind: 'yesno' as const, group: 'log' as const })));
  set.push({
    key: 'meme_template',
    kind: 'choice',
    group: 'log',
    label: 'Which of our meme templates',
    text: 'Which of these meme templates does the post use?',
    options: uniqueOptions(ctx.memeTemplateNames ?? memeTemplateNames(), NO_MEME_TEMPLATE),
  });
  return set;
}

type CatalogEntry = Pick<JudgeQuestion, 'key' | 'kind' | 'group' | 'label'>;
let catalogCache: Map<string, CatalogEntry> | null = null;

/** Labels and kinds for every key any set can hold, for the report and the comparison page. */
export function questionCatalog(): Map<string, CatalogEntry> {
  if (catalogCache) return catalogCache;
  const all = judgeQuestions({ format: 'reel', weekCardTitles: ['x'], memeTemplateNames: ['x'] });
  const map = new Map<string, CatalogEntry>(all.map((q) => [q.key, { key: q.key, kind: q.kind, group: q.group, label: q.label }]));
  map.set(SAME_TOPIC_P_KEY, { key: SAME_TOPIC_P_KEY, kind: 'yesno', group: 'gate', label: 'Chance it repeats a card from this week' });
  catalogCache = map;
  return map;
}
