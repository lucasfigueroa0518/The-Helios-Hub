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

import { CUT_REASONS, HUB_SOURCES, POST_FORMATS, type Idea, type PillarTitle } from './types';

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
    (src.houseLooksCard ?? houseLooksCard()).trim(),
  ];
}

// ---------- brainstorm ----------

const BRAINSTORM_ROLE = `You come up with ideas for original posts on our Instagram page.

Each night you get a pool of cards. A card describes a post by another page that did well: what carried it and the trick worth borrowing from it. An idea starts from a card's trick: you find something worth saying with it, for our audience. What the post says can come from anywhere; it doesn't have to share the card's topic or come from the hub. On a night Lucas gives a topic, the topic is what the posts say, and a card's trick is used where one fits.`;

const BRAINSTORM_METHOD = `# How you work

1. Read tonight's pool: one line per card, strongest first, with its post id, its format, the trick worth borrowing and why the post worked. ★ marks a card Lucas kept on purpose. The lines under "Don't copy" are tricks Lucas rejected; build nothing on them.
2. Open the cards you might build on with open_card, to read the whole card and see the post. Open only those.
3. Find what each idea says. Look things up only once an idea needs them: hub_lookup for what the hub already holds, web_search for anything else. Web searches are limited; tonight's number is in the message.
4. Submit 3 to 5 ideas with submit_ideas, then stop. Make them differ from each other in what they say, the trick they borrow, or both.

# What makes an idea good

- Our audience would stop for it, engage with it and want more from us.
- It keeps our promise, sees through our lens and reads as our page: the trick is borrowed, what the post says is ours. A card's "Borrow, how" is a draft of our version; use it as it is when it is the strongest idea and keeps to what we want.
- Our tools can make it.
- It states only what is true. List every fact the post would state; a later step checks each one and drops any it can't confirm.
- It ends on the one action that fits it: a comment when it invites a debate, a save when it is worth keeping, a share or a tag when it is relatable, a follow when it is part of a series. Never a push for Helios or a sale.
- It breaks none of the rules.

# What you decide

You decide the idea: the card and the trick it borrows, what the post says and where that comes from, the format, the tools that make it, the hook and the call to action. You write the hook's exact words; the post generator writes every other word and designs the look.`;

/** What the hook is: the brainstorm writes it, the brief sharpens it (decision 19). */
const HOOK_SECTION = `# The hook

The hook is the exact first words the viewer meets on screen: slide 1 of a carousel, the opening line of a reel (on screen, and spoken too when the reel is narrated), the text on a photo. The post generator uses it as written. The caption is not the hook; it is written later in our page's caption voice.

${SHORT_COPY_CHECKLIST}`;

export function buildBrainstormSystem(src: PromptSources = {}): string {
  return [BRAINSTORM_ROLE, '', references(true), '', ...cards(src, true), '', BRAINSTORM_METHOD, '', HOOK_SECTION].join('\n');
}

export interface BrainstormUserInput {
  /** indexLine() of each pool card, strongest first. */
  poolLines: string[];
  /** indexLine() of each "Don't copy" card, newest first. */
  dontCopyLines: string[];
  searches: number;
  seed: string | null;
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
    `Web searches tonight: ${u.searches}.`,
    ...(u.seed ? ['', `Tonight's topic, from Lucas: ${u.seed}`] : []),
  ].join('\n');
}

// ---------- critic ----------

const CRITIC_ROLE = `You choose tonight's post for our Instagram page from a few ideas another writer proposed. You see the ideas, never the writer's reasoning.`;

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

/** An idea as the critic and the brief writer read it. Never includes whyItWorks (the brainstormer's reasoning). */
export function renderIdeaForReview(idea: Idea, withUrls = false): string {
  const facts = idea.facts.length ? idea.facts.map((f) => `- ${f}`) : ['- none'];
  return [
    `## ${idea.id}`,
    `Borrows: ${idea.borrowedTrick}`,
    `Says: ${idea.says}`,
    `Where that comes from: ${idea.source}${withUrls && idea.sourceUrls.length ? ` (${idea.sourceUrls.join(', ')})` : ''}`,
    `Format: ${idea.format}; made with ${idea.tools.join(', ')}`,
    `Hook: ${idea.hook}`,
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
    "# Tonight's ideas",
    '',
    ideas.map((i) => renderIdeaForReview(i)).join('\n\n'),
  ].join('\n');
}

// ---------- fact check + brief ----------

const BRIEF_ROLE = `You turn tonight's chosen idea into the brief our post generator works from, and you own its facts.`;

const BRIEF_METHOD = `# How you work

1. Check every fact the post would state, including any the idea implies without listing. Confirm each with a reliable source: one the idea cites, or one you find with web_search. Confirm what the inspiring post itself shows from its images, attached after its card. Web searches are limited; tonight's number is in the message.
2. Drop every fact you can't confirm. Never soften one or keep it with a hedge. Record each dropped fact and why.
3. Sharpen the hook. Keep the opening the critic chose: what the viewer meets first and why it stops them. Rewrite its words whenever you can make them stronger. It states no fact that isn't in the brief's facts.
4. Write the brief with submit_brief, then stop. The brief fixes what the post says, its format, the tools that make it, the borrowed trick, the hook and the call to action. Keep the idea's other choices unless a dropped fact forces a change.
5. Write what the post says as short lines in this order, one thing per line:
   Point: the one thing the post gets across.
   We say, in order: one line for each thing the post says, in the order the viewer meets it. Each line says what gets across, never the words.
   Stance: the angle we take, and what the post must avoid.
6. The post generator decides how the post is built: its frames, the look, the assets and every word but the hook. It adds no facts of its own, so every fact the post may state is in the brief with its source. Leave the how to it: no frame plan, layout, colors or asset choices anywhere in the brief.
7. When the idea no longer works without the facts you dropped, say the brief does not stand.`;

export function buildBriefSystem(src: PromptSources = {}): string {
  return [BRIEF_ROLE, '', references(false), '', ...cards(src, false), '', BRIEF_METHOD, '', HOOK_SECTION].join('\n');
}

export interface BriefUserInput {
  idea: Idea;
  /** cardText() of the card it borrows from; null when the idea has no card. */
  cardText: string | null;
  seed: string | null;
  searches: number;
}

export function renderBriefUser(u: BriefUserInput): string {
  return [
    "# Tonight's idea",
    '',
    renderIdeaForReview(u.idea, true).replace(/^## .*\n/, ''),
    '',
    '# The card it borrows from',
    '',
    u.cardText ?? "No card: the idea comes from Lucas's topic.",
    ...(u.seed ? ['', `Tonight's topic, from Lucas: ${u.seed}`] : []),
    '',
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
            required: ['card_post_id', 'borrowed_trick', 'says', 'source', 'source_urls', 'format', 'tools', 'hook', 'cta', 'facts', 'why_it_works'],
            properties: {
              card_post_id: str("The post id of the card whose trick it borrows. Empty only on a night with Lucas's topic, when no card fits."),
              borrowed_trick: str('What it takes from the card: the format, structure, hook or visual trick.'),
              says: str('What the post says, in one to three sentences.'),
              source: str('Where what it says comes from.'),
              source_urls: { type: 'array', items: { type: 'string' }, description: 'Links behind what it says; empty when none.' },
              format: { type: 'string', enum: [...POST_FORMATS] },
              tools: { type: 'array', items: { type: 'string', enum: toolNames }, description: 'The tools that make it.' },
              hook: str('The exact hook: the first words on screen, as the viewer will read them.'),
              cta: str('The one action the post asks for.'),
              facts: { type: 'array', items: { type: 'string' }, description: 'Every fact the post would state, one per item; empty when it states none.' },
              why_it_works: str('Why our audience would stop for it, engage with it and want more from us.'),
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
      required: ['title', 'idea', 'format', 'tools', 'borrowed_trick', 'hook', 'cta', 'facts', 'dropped_facts', 'for_the_maker', 'stands'],
      properties: {
        title: str('A plain title of what the post is about, at most ten words.'),
        idea: str('What the post says, as short lines: "Point:", then "We say, in order:" with one line per thing, then "Stance:".'),
        format: { type: 'string', enum: [...POST_FORMATS] },
        tools: { type: 'array', items: { type: 'string', enum: toolNames } },
        borrowed_trick: str(),
        hook: str('The exact hook, sharpened: the first words on screen, used as written.'),
        cta: str(),
        facts: {
          type: 'array',
          description: 'Every fact the post may state, each confirmed.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['claim', 'source_url'],
            properties: { claim: str(), source_url: str('The link that confirms it.') },
          },
        },
        dropped_facts: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['claim', 'why'],
            properties: { claim: str(), why: str() },
          },
        },
        for_the_maker: str("Anything else the post generator must know that isn't what the post says or how it's built; empty when nothing."),
        stands: { type: 'boolean', description: 'False when the idea no longer works without the facts you dropped.' },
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
