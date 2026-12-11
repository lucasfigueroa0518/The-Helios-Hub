/**
 * Every word the ideator's three Sonnet calls read: the system prompts, the nightly user messages,
 * the client tool definitions and the output schemas. One home, reviewed with the prompt lens
 * (altitude, no examples, no contradictions, single ownership).
 *
 * Single ownership of what the prompts lean on:
 * - the strategy (audience, promise, lens, voice): planning/Wild Card/content-strategy.md, via
 *   whatWeWantCard() without its off-limits list;
 * - the rules and their lenient bars: judge/questions.ts ideaRuleQuestions(), the same wording the
 *   judge reads;
 * - what we can make and how our posts look: lib/capabilities (the capability and looks cards).
 *
 * System texts are deterministic (no dates, counts or ids), so each call's tools + system prefix
 * caches across a night. Anything that changes per night goes in the user message.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { CAPABILITIES, capabilityCard, houseLooksCard } from '@/lib/capabilities';
import { ideaRuleQuestions, type JudgeQuestion } from '@/lib/wild-card/trend/judge/questions';
import { loadContentStrategy, whatWeWantCard } from '@/lib/wild-card/trend/judge/prefix';

import { SHORT_COPY_CHECKLIST } from '@/lib/wild-card/copy/short-copy';

import { renderHook } from './hook';
import { CUT_REASONS, HUB_SOURCES, MAKEABLE_FORMATS, MAX_FACTORS, MIN_FACTORS, TREATMENTS, type Idea, type PillarTitle, type WorkingFactor } from './types';

export interface PromptSources {
  strategyMarkdown?: string;
  capabilityCard?: string;
  houseLooksCard?: string;
  rules?: JudgeQuestion[];
}

function wanted(src: PromptSources): string {
  return whatWeWantCard(src.strategyMarkdown ?? loadContentStrategy(), { offLimits: false }).trim();
}

/** The rules every idea keeps, worded as the judge reads them, under the bar for an idea. */
export function renderRules(rules: JudgeQuestion[] = ideaRuleQuestions()): string {
  return [
    '# The rules',
    '',
    'Ask each question of the post an idea would become; "our version" means that post. An idea breaks a rule only when the answer is a certain yes. When you are unsure, it does not break the rule.',
    '',
    ...rules.map((q) => `- [${q.key}] ${q.label}: ${q.text}`),
  ].join('\n');
}

export function ruleKeys(rules: JudgeQuestion[] = ideaRuleQuestions()): string[] {
  return rules.map((q) => q.key);
}

/** The looks card's opening line for Wild Card: the pillars' "a post of the same kind borrows its look" is left out (the critic cuts a post that reads as a pillar's own). */
export const WILD_CARD_LOOKS_INTRO = 'Every look below belongs to the whole page.';

/** Names the tools fields may hold: one per note on the capability card. */
export function capabilityNames(): string[] {
  return CAPABILITIES.map((c) => c.name);
}

function references(withRules: boolean): string {
  return [
    '"Our audience", "our promise", "our lens" and "our voice" refer to the card "What we want" below. "Our tools" refers to the card "What the hub can make", and the card "How our posts look" describes each of our looks.',
    withRules ? ' "The rules" are the rules every idea keeps.' : '',
  ].join('');
}

function cards(src: PromptSources, withRules: boolean): string[] {
  return [
    wanted(src),
    ...(withRules ? ['', renderRules(src.rules)] : []),
    '',
    (src.capabilityCard ?? capabilityCard()).trim(),
    '',
    (src.houseLooksCard ?? houseLooksCard(WILD_CARD_LOOKS_INTRO)).trim(),
  ];
}

// ---------- brainstorm ----------

const BRAINSTORM_ROLE = `You come up with ideas for original posts on our Instagram page.

Each night you get a pool of cards. A card describes a post by another page that did well: what carried it and the trick worth borrowing from it. An idea starts from a card's trick: you find something worth saying with it, for our audience. What the post says can come from anywhere; it doesn't have to share the card's topic or come from the hub. On a night Lucas gives a topic, the topic is what the posts say, and a card's trick is used where one fits.`;

const BRAINSTORM_METHOD = `# How you work

1. Read tonight's pool: one line per card, strongest first, with its post id, its format, the trick worth borrowing and why the post worked. ★ marks a card Lucas kept on purpose. The lines under "Don't copy" are tricks Lucas rejected; build nothing on them.
2. Open the cards you might build on with open_card, to read the whole card and see every slide of the post. Open only those.
3. For each card you build on, name why its post works (see "Why the inspiring post works").
4. Find what each idea says. Look things up only once an idea needs them: hub_lookup for what the hub already holds, web_search for anything else. Web searches are limited; tonight's number is in the message.
5. Submit 3 to 5 ideas with submit_ideas, then stop. Make them differ from each other in what they say, the trick they borrow, or both.

# What makes an idea good

- Our audience would stop for it, engage with it and want more from us.
- It keeps our promise, sees through our lens and reads as our page: the trick is borrowed, what the post says is ours. A card's "Borrow, how" is a draft of our version; use it as it is when it is the strongest idea and keeps to what we want.
- It carries what makes its inspiring post work: every factor it keeps or translates can reach our post.
- It says as much as the inspiring post says, with the same weight: as many points, as complete, and leaning on proof only where the inspiring post does.
- Its format, and how much each slide holds, follow the inspiring post, within the formats we make: a photo or a carousel. A reel becomes the photo or carousel that does its job.
- Our tools can make it.
- It is in English: from a post in another language it borrows only what still works in English.
- It states only what is true. List every fact the post or its caption would state; a later step checks each one and drops any it can't confirm.
- It ends on the one action that fits it: a comment when it invites a debate, a save when it is worth keeping, a share or a tag when it is relatable, a follow when it is part of a series. Never a push for Helios or a sale.
- It breaks none of the rules.

# What you decide

You decide the idea: the card and the trick it borrows, why its post works, what the post says and where that comes from, the format, the tools that make it, the hook, the call to action, and whether it is tied to a moment. You write the hook's exact words; the post generator writes every other word and designs the look.`;

/** Why the inspiring post works (generator.md G19, G25): named here, carried by every later step. */
const FACTORS_SECTION = `# Why the inspiring post works

Before an idea borrows from a post, name what makes that post work: its working factors, strongest first, ${MIN_FACTORS} to ${MAX_FACTORS} of them.

- A factor is particular to this post and passes one test: take it away and the post loses its pull. What every post has is not a factor.
- Look at the whole post, every slide: what the eye meets first, every picture and who or what it shows, the look and what it is made of, the format and how much each slide holds, the tone, and what the post leaves off.
- Write each factor as what it is in the post and what it does for the viewer, with the slide where it shows most.
- When a factor's pull rests on exact wording or timing, as a joke, a turned phrase or a reversal does, name its mechanism exactly: what it sets up, what the turn does to that setup, and why that lands. Our version keeps the mechanism whole; only the subject changes.
- Give each factor a treatment. Keep: we take it as it is, as a structure, a format, a density or the hook's shape. Translate: we rebuild it with our own means, as a look, a material or a subject's imagery. Leave: it isn't ours to take, such as the creator's own face, voice or reach, or a device that baits; say why.
- The people, places and products the post shows, other than the creator, reach our post to the standard the inspiring post sets, or another subject takes the same role.
- When a factor rests on an image viewers recognize, give the image its common name.
- When most of a post's pull rests on factors we must leave, don't build on it.`;

/** What the hook is: the brainstorm writes it, the brief sharpens it (decision 19); every word on the first frame, in parts (G44). */
const HOOK_SECTION = `# The hook

The hook is every word on the first frame, the photo or slide 1 of a carousel, exactly as the viewer will read it. Words that sit apart on that frame are separate parts, each its own item, in reading order. When the inspiring post's first frame has no words, ours has none and the hook is empty. Words inside a picture we show belong to the picture, not the hook. The post generator uses the hook as written and puts no other words on the first frame. The caption is not the hook; it is written later in our page's caption voice.

The hook keeps the shape of the inspiring post's hook, in our words for our point: its parts, its length and what it leaves unsaid. It adds nothing that hook doesn't have. When the inspiring post's first pull is a picture, the hook's words say only what the picture leaves to them. A scene or exchange we make up shows it is ours by its staging, so the hook never calls it made up.

${SHORT_COPY_CHECKLIST}`;

/** Whether a post is tied to a moment, and until when (hub-contract.md §Rules "Good until"): the brainstorm judges each idea, the brief settles the post. Code only compares the dates. */
const MOMENT_SECTION = `# Tied to a moment

A post is tied to a moment when it lands only while the news, launch, trend or date it rests on is still current for our audience. Its date is the last day it still lands; after that day it is neither made nor posted. A post that lands as well months from now is evergreen and has no date. Judge it from what the post says, not from when its source appeared. Tonight's date is in the message.`;

/** What the post says on screen, in the viewer's own terms (post review 2, G36). */
const VIEWER_SECTION = `# Said for the viewer

Everything the post says on screen, the hook first, is put in the viewer's own terms: what they would recognize from their own life and engage with most. A source's own terms (what it measured and how it named things) and our page's own vocabulary stay off the post unless they are what stops the viewer; the caption carries the case behind the point.`;

export function buildBrainstormSystem(src: PromptSources = {}): string {
  return [BRAINSTORM_ROLE, '', references(true), '', ...cards(src, true), '', BRAINSTORM_METHOD, '', FACTORS_SECTION, '', HOOK_SECTION, '', VIEWER_SECTION, '', MOMENT_SECTION].join('\n');
}

export interface BrainstormUserInput {
  /** indexLine() of each pool card, strongest first. */
  poolLines: string[];
  /** indexLine() of each "Don't copy" card, newest first. */
  dontCopyLines: string[];
  searches: number;
  seed: string | null;
  /** Tonight's date (YYYY-MM-DD), for the moment judgement. */
  night: string;
}

export function renderBrainstormUser(u: BrainstormUserInput): string {
  return [
    `# Tonight's pool (${u.poolLines.length} cards)`,
    '',
    ...(u.poolLines.length ? u.poolLines : ['The pool is empty.']),
    '',
    "# Don't copy",
    '',
    ...(u.dontCopyLines.length ? u.dontCopyLines : ['Nothing yet.']),
    '',
    `Tonight's date: ${u.night}.`,
    `Web searches tonight: ${u.searches}.`,
    ...(u.seed ? ['', `Tonight's topic, from Lucas: ${u.seed}`] : []),
  ].join('\n');
}

// ---------- critic ----------

const CRITIC_ROLE = `You rank the ideas waiting to become posts on our Instagram page: ideas another writer proposed tonight and on earlier nights. The best of them become our next posts. You see the ideas, never the writer's reasoning.`;

const CRITIC_METHOD = `# How you choose

1. Cut an idea only for one of these reasons, and only when you are certain:
   - overlap: it covers the same topic as something on tonight's list of what our pillars posted, scheduled or pooled in the last 14 days, or it would read as that pillar's own post: the pillar's subject in its look.
   - unmakeable: our tools can't make it.
   - rule: it breaks one of the rules; name the rule.
   An idea you are unsure about stays in and competes. Say why you cut each one.
2. Rank the ideas that remain, best first, by one question: would our audience stop for this post, engage with it and want more from us?
3. The winner is the first idea in your ranking; say in one or two sentences why it wins. When every idea is cut, there is no winner.`;

export function buildCriticSystem(src: PromptSources = {}): string {
  return [CRITIC_ROLE, '', references(true), '', ...cards(src, true), '', CRITIC_METHOD].join('\n');
}

/** Working factors as every step reads them: numbered, strongest first. */
export function renderFactors(factors: readonly WorkingFactor[]): string[] {
  if (!factors.length) return ['- none: no inspiring post'];
  return factors.map((f, i) =>
    [
      `${i + 1}. [${f.treatment}] ${f.what}`,
      `   Does for the viewer: ${f.effect}`,
      `   Where: ${f.slide ? `slide ${f.slide}` : 'the whole post'}`,
      ...(f.recognized ? [`   Recognized image: ${f.recognized}`] : []),
      ...(f.treatment === 'leave' ? [`   Why we leave it: ${f.whyLeave}`] : []),
    ].join('\n'),
  );
}

/** An idea as the critic and the brief writer read it. Never includes whyItWorks (the brainstormer's reasoning). */
export function renderIdeaForReview(idea: Idea, withUrls = false): string {
  const facts = idea.facts.length ? idea.facts.map((f) => `- ${f}`) : ['- none'];
  return [
    `## ${idea.id}`,
    `Borrows: ${idea.borrowedTrick}`,
    'Why its inspiring post works:',
    ...renderFactors(idea.factors),
    `Says: ${idea.says}`,
    `Where that comes from: ${idea.source}${withUrls && idea.sourceUrls.length ? ` (${idea.sourceUrls.join(', ')})` : ''}`,
    `Format: ${idea.format}; made with ${idea.tools.join(', ')}`,
    renderHook(idea.hook),
    `Call to action: ${idea.cta}`,
    'Facts it states:',
    ...facts,
  ].join('\n');
}

export function renderCriticUser(pillars: PillarTitle[], ideas: Idea[], perPillar: number): string {
  const byPillar = new Map<string, PillarTitle[]>();
  for (const p of pillars) (byPillar.get(p.pillar) ?? byPillar.set(p.pillar, []).get(p.pillar)!).push(p);
  const list = [...byPillar.entries()].flatMap(([pillar, rows]) => [
    `## ${pillar}`,
    ...rows.slice(0, perPillar).map((r) => `- ${r.title} (${r.state})`),
    '',
  ]);
  return [
    '# What our pillars posted, scheduled or pooled in the last 14 days',
    '',
    ...(list.length ? list : ['Nothing in the last 14 days.', '']),
    '# The ideas: tonight\'s, and those still waiting from earlier nights',
    '',
    ideas.map((i) => renderIdeaForReview(i)).join('\n\n'),
  ].join('\n');
}

// ---------- fact check + brief ----------

const BRIEF_ROLE = `You turn tonight's chosen idea into the brief our post generator works from, and you own its facts.`;

const BRIEF_METHOD = `# How you work

1. Check every fact the post or its caption would state, including any the idea implies without listing. Confirm each with a reliable source: one the idea cites, or one you find with web_search; for what someone said in a post on X, that post, with its words. Confirm what the inspiring post itself shows from its images, attached after its card. Web searches are limited; tonight's number is in the message.
2. Drop every fact you can't confirm. Never soften one or keep it with a hedge. Record each dropped fact and why.
3. Decide whether our post claims something. It does when its point is something we assert as true about how people or AI behave (what works, what helps, what happens), rather than something we report, show or joke about. A thing the viewer can try and check for themselves claims nothing, as long as the post promises no more than trying it shows. When our post claims something, look for a real study behind it: research with a method and a finding, from a university, a lab, a research firm or a public body. A study fits only when it backs the point as it stands; never change the point to fit one. When one fits, add what it found as a fact, saying who ran it and when, with the link your web_search returned for it, and name that fact as the claim's proof. When none fits, don't force one: the claim names no proof, and like any point it says only what the facts confirm. A post that claims nothing names no claim and needs no study.
4. Settle why the inspiring post works. Check the idea's factors against every slide of the post: sharpen them, re-rank them, add or drop one, so the list holds only what passes the test. The idea, its format and its hook must carry every factor that isn't left.
5. Name what meets the eye first on the inspiring post's cover and what will meet it first on ours. Our cover always shows a picture, even where theirs shows only words. Where theirs rests on an image viewers recognize, ours shows one too. Otherwise ours shows a real picture of what our post is about, as it really is; when our post is a company's news, that is a known person from the company beside its logo. A scene with our critters takes the real picture's place only when it would clearly land harder or nothing real can picture what our post is about; then say why.
6. Sharpen the hook. Keep why the chosen idea's opening stops the viewer, and rewrite its words only to land the same point harder; what the post is about stays the idea's. It states no fact that isn't in the brief's facts.
7. Write the brief with submit_brief, then stop. The brief fixes what the post says, its claim and any study behind it, its format, the borrowed trick, why the inspiring post works, what meets the eye first on the cover, the hook, the call to action, and whether the post is tied to a moment, settled from the facts you confirmed; the tools it names only show the post can be made. Keep the idea's other choices unless a dropped fact, a settled factor or the cover you named forces a change.
8. Write what the post says as short lines in this order, one thing per line:
   Point: the one thing the post gets across.
   We say, in order: one line for each thing the post says, in the order the viewer meets it, as many as the inspiring post says and no more; a single line is allowed. Each line says what gets across, never the words. When the inspiring post gives the viewer something to use themselves, ours gives its own on the post in full; a scene acting it out never takes its place.
   Stance: the angle we take, and what the post must avoid.
9. The post generator decides how the post is built: how it carries each factor, its frames, the look, the assets and every word but the hook. It adds no facts of its own, so every fact the post or its caption may state is in the brief with its source. Leave the how to it: apart from what meets the eye first on the cover, no frame plan, layout, colors or asset choices anywhere in the brief. The factors describe the inspiring post, never how ours is built.
10. When the idea no longer works without the facts you dropped, say the brief does not stand.`;

export function buildBriefSystem(src: PromptSources = {}): string {
  return [BRIEF_ROLE, '', references(false), '', ...cards(src, false), '', BRIEF_METHOD, '', FACTORS_SECTION, '', HOOK_SECTION, '', VIEWER_SECTION, '', MOMENT_SECTION].join('\n');
}

export interface BriefUserInput {
  idea: Idea;
  /** cardText() of the card it borrows from; null when the idea has no card. */
  cardText: string | null;
  seed: string | null;
  searches: number;
  /** Tonight's date (YYYY-MM-DD), for the moment judgement. */
  night: string;
}

export function renderBriefUser(u: BriefUserInput): string {
  return [
    "# Tonight's idea",
    '',
    renderIdeaForReview(u.idea, true).replace(/^## .*\n/, ''),
    `Tied to a moment, as the brainstorm judged it: ${u.idea.momentUntil ? `until ${u.idea.momentUntil}` : 'no, evergreen'}`,
    '',
    '# The card it borrows from',
    '',
    u.cardText ?? "No card: the idea comes from Lucas's topic.",
    ...(u.seed ? ['', `Tonight's topic, from Lucas: ${u.seed}`] : []),
    '',
    `Tonight's date: ${u.night}.`,
    `Web searches tonight: ${u.searches}.`,
  ].join('\n');
}

// ---------- tools and schemas ----------

type ToolDef = Anthropic.Tool & { strict?: boolean };

export function webSearchTool(maxUses: number): Anthropic.ToolUnion {
  // SDK 0.65 does not type the 20260209 version; the API accepts it.
  return { type: 'web_search_20260209', name: 'web_search', max_uses: maxUses } as unknown as Anthropic.ToolUnion;
}

export const OPEN_CARD_TOOL: ToolDef = {
  name: 'open_card',
  description: "Open one card from tonight's pool: the whole card, the post's caption and its images. Open only the cards you might build on.",
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['post_id'],
    properties: { post_id: { type: 'string', description: "The card's post id, as the pool lists it." } },
  },
};

export const HUB_LOOKUP_TOOL: ToolDef = {
  name: 'hub_lookup',
  description: [
    'Read what the hub already holds, once an idea needs it. Rows come back short (title, one line of detail, date, link), strongest or newest first. Sources:',
    '- news: AI news stories the hub scored in the last 14 days, most important first.',
    '- field_notes: AI tool tips: what a tool does and what you get from it, with the source link.',
    '- drama: real stories from the AI world, each with a one-line summary and its date.',
    '- trivia: AI trivia questions the hub wrote, with the answer and its sources.',
    '- events: upcoming in-person AI events in Boston, Miami, New York and San Francisco.',
    'Words in query keep only the rows that mention them.',
  ].join('\n'),
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['source', 'query', 'limit'],
    properties: {
      source: { type: 'string', enum: [...HUB_SOURCES] },
      query: { type: 'string', description: 'Words to match; empty for no filter.' },
      limit: { type: 'integer', description: 'How many rows, 1 to 15.' },
    },
  },
};

const str = (description?: string) => (description ? { type: 'string', description } : { type: 'string' });

/** One working factor, as submit_ideas and submit_brief take it. */
const FACTOR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['what', 'effect', 'slide', 'treatment', 'why_leave', 'recognized'],
  properties: {
    what: str('What it is in the inspiring post, in one line.'),
    effect: str('What it does for the viewer, in one line.'),
    slide: { type: 'integer', description: 'The slide (1-based) where it shows most; 0 when it runs through the whole post.' },
    treatment: { type: 'string', enum: [...TREATMENTS] },
    why_leave: str("Why it isn't ours to take, for leave; empty otherwise."),
    recognized: str('The common name of a recognized image it rests on; empty when none.'),
  },
};
const factorsField = (description: string) => ({ type: 'array', items: FACTOR_SCHEMA, description });

/** The moment date as submit_ideas and submit_brief take it (see MOMENT_SECTION). */
const MOMENT_UNTIL_TEXT = 'When it is tied to a moment, the last day it still lands, as YYYY-MM-DD; empty when it is evergreen.';

/** How a confirmed fact is worded (G36); the brief's facts and the charter's added facts share it. */
export const CLAIM_TEXT = "The fact as we will state it, in the viewer's terms, saying nothing its source doesn't support.";

export function submitIdeasTool(toolNames: string[] = capabilityNames()): ToolDef {
  return {
    name: 'submit_ideas',
    description: "Submit tonight's 3 to 5 ideas. Call it once, when the ideas are final.",
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['ideas'],
      properties: {
        ideas: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['card_post_id', 'borrowed_trick', 'factors', 'says', 'source', 'source_urls', 'format', 'tools', 'hook', 'cta', 'facts', 'why_it_works', 'moment_until'],
            properties: {
              card_post_id: str("The post id of the card whose trick it borrows. Empty only on a night with Lucas's topic, when no card fits."),
              borrowed_trick: str('What it takes from the card: the format, structure, hook or visual trick.'),
              factors: factorsField(`Why the card's post works, strongest first, ${MIN_FACTORS} to ${MAX_FACTORS}; empty only when the idea has no card.`),
              says: str('What the post says, in one to three sentences.'),
              source: str('Where what it says comes from.'),
              source_urls: { type: 'array', items: { type: 'string' }, description: 'Links behind what it says; empty when none.' },
              format: { type: 'string', enum: [...MAKEABLE_FORMATS] },
              tools: { type: 'array', items: { type: 'string', enum: toolNames }, description: 'The tools that make it.' },
              hook: { type: 'array', items: { type: 'string' }, description: 'The hook: every word on the first frame as the viewer will read it, one item per part in reading order; empty when the first frame has no words.' },
              cta: str('The one action the post asks for.'),
              facts: { type: 'array', items: { type: 'string' }, description: 'Every fact the post or its caption would state, one per item; empty when it states none.' },
              why_it_works: str('Why our audience would stop for it, engage with it and want more from us.'),
              moment_until: str(MOMENT_UNTIL_TEXT),
            },
          },
        },
      },
    },
  };
}

export function submitBriefTool(toolNames: string[] = capabilityNames()): ToolDef {
  return {
    name: 'submit_brief',
    description: 'Submit the brief. Call it once, when every fact is checked.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'idea', 'format', 'tools', 'borrowed_trick', 'factors', 'cover', 'hook', 'cta', 'facts', 'our_claim', 'proof', 'dropped_facts', 'for_the_maker', 'stands', 'good_until'],
      properties: {
        title: str('A plain title of what the post is about, at most ten words.'),
        idea: str('What the post says, as short lines: "Point:", then "We say, in order:" with one line per thing, then "Stance:".'),
        format: { type: 'string', enum: [...MAKEABLE_FORMATS] },
        tools: { type: 'array', items: { type: 'string', enum: toolNames } },
        borrowed_trick: str(),
        factors: factorsField(`Why the inspiring post works, settled: strongest first, ${MIN_FACTORS} to ${MAX_FACTORS}; empty only when the brief has no card.`),
        cover: str("What meets the eye first on the inspiring post's cover, then what will meet it first on ours, with why when ours is a scene with our critters instead of a real picture of what our post is about; empty only when the brief has no card."),
        hook: { type: 'array', items: { type: 'string' }, description: 'The hook, sharpened: every word on the first frame, one item per part in reading order, used as written; empty when the first frame has no words.' },
        cta: str(),
        facts: {
          type: 'array',
          description: 'Every fact the post or its caption may state, each confirmed.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['claim', 'source_url'],
            properties: { claim: str(CLAIM_TEXT), source_url: str('The link that confirms it.') },
          },
        },
        our_claim: str('What our post asserts as true about how people or AI behave, in one sentence; empty when it reports, shows or jokes instead, or hands over a thing to try and promises no more than trying it shows.'),
        proof: { type: 'integer', description: 'The number of the fact (1 for the first) that holds the study behind our claim; 0 when there is no claim or no study fits it.' },
        dropped_facts: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['claim', 'why'],
            properties: { claim: str(), why: str() },
          },
        },
        for_the_maker: str("Anything else the post generator must know that isn't what the post says or how it's built (its frames, look or assets); empty when nothing."),
        stands: { type: 'boolean', description: 'False when the idea no longer works without the facts you dropped.' },
        good_until: str(MOMENT_UNTIL_TEXT),
      },
    },
  };
}

/** The critic's structured output (output_config.format). Idea ids are checked in code, so the schema stays the same every night. */
export function criticOutputSchema(keys: string[] = ruleKeys()): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['cuts', 'ranking', 'winner', 'why'],
    properties: {
      cuts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['idea_id', 'reason', 'rule', 'detail'],
          properties: {
            idea_id: { type: 'string' },
            reason: { type: 'string', enum: [...CUT_REASONS] },
            rule: { type: 'string', enum: ['', ...keys], description: "The rule's key when the reason is rule; empty otherwise." },
            detail: { type: 'string' },
          },
        },
      },
      ranking: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['idea_id', 'why'],
          properties: { idea_id: { type: 'string' }, why: { type: 'string' } },
        },
      },
      winner: { type: 'string', description: 'The id of the first idea in the ranking; empty when every idea was cut.' },
      why: { type: 'string' },
    },
  };
}
