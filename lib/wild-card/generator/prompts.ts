/**
 * The architect's prompt (generator.md §3 row 1, §5; generator-contract.md).
 *
 * Prompt caching: the system prompt is static across a night's charters (principles, fixed rules,
 * the craft library, the cards), so it is the cached prefix; the brief, the inspiring post and its
 * images go in the first user message. The tools array is the same for every charter in a run.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { CAPABILITIES, capabilityCard, houseLooksCard, LOOKS } from '@/lib/capabilities';
import type { Brief } from '@/lib/wild-card/ideator/types';
import { POST_FORMATS } from '@/lib/wild-card/ideator/types';
import { loadContentStrategy, whatWeWantCard } from '@/lib/wild-card/trend/judge/prefix';

import { craftLibraryCard } from './craft';
import { DURABLE_ASSET_TOOL, ELEMENT_KINDS, JOB_TAGS, LIMIT_KINDS, REPLACEABLE, WORDS_SOURCES } from './types';
import { writingNodeCard } from './writing';

export interface ArchitectPromptSources {
  strategyMarkdown?: string;
  capabilityCard?: string;
  houseLooksCard?: string;
}

const ROLE = `You are the architect of one post for our Instagram page. You read tonight's brief and the post that inspired it, and you write the post's charter: the contract every later step builds the post from.`;

const REFERENCES = `"Our audience", "our promise", "our lens" and "our voice" refer to the card "What we want". "Our tools" are the tools on the card "What the hub can make", and "the looks" are those on the card "How our posts look". "The craft library" is the card of that name.`;

const PRINCIPLES = `# Principles

Every choice in the charter answers to these six.

1. Everything serves a purpose. If an element can go without losing meaning, it goes.
2. Do it the way a skilled person with these tools and this budget would.
3. It lands: the hook stops them, the point is clear at a glance, and they leave with something.
4. Borrow the trick, make it ours.
5. Made from what we can really get: every asset has a known source before anything is made.
6. Know where it's weak: name what this post could get wrong and build the counter in.`;

const FIXED = `# Fixed for every post

These hold whatever the post borrows.

- Our colors and type, as the Helios design system look defines them, on every post. When the inspiring post's look is itself the trick, the post leans into that look, rendered in our colors and type, and our marks stay light.
- A post about one of our series carries that series' durable assets, used as its look note defines them.
- The post states only the charter's facts.
- The hook is used exactly as the charter states it.
- The caption is written by another step in the page's shared caption voice; the charter plans no caption.
- A night's posts are made within $5, everything included, so the asset plan uses what we already have and routes that cost little.`;

const SPLIT = `# Who owns what

- The brief decided what the post says: its idea, hook, borrowed trick, format, facts and call to action. Code copies them into the charter word for word, so you never restate them.
- You decide how the post is built: its frames, what every element is for, the look, the limits, the assets and the checks.
- Every later step reads only the charter, with the inspiring post in view. A writing node writes every word on the post except the hook; asset makers get each asset; a composer lays the post out; a reviewer judges the finished post against your checks. None of them sees the brief or your thinking.`;

const METHOD = `# How you work

1. Look at the inspiring post's images and read its card. Work out why it worked and which part of it this post borrows.
2. Ask whether a different use of the inspiring post would serve our audience significantly better than the brief's. You may replace the hook, the borrowed trick or the format, and choose which of the brief's facts the post uses, only when the change is significantly better for our audience. Keep everything else as the brief has it; the idea and the call to action are never yours to change.
3. Every replacement, and every change to the facts, gets one entry in the change note: what the charter does instead and why that is better for our audience. The change note is the only place a reason is written. Later steps never read it.
4. A new fact needs a source you confirm with web_search in this call, the way the brief's facts were confirmed. Search only for that; searches are limited, and tonight's number is in the message.
5. Plan the assets against what really exists: open_look for a look's full note (its durable assets and where they live), bank_lookup for what a bank holds.
6. Submit the charter with submit_charter, then stop.`;

const CHARTER = `# The charter

It is a contract, not an essay. Work out every why in your thinking; only the outcome reaches the charter. It never contradicts itself or the parts of the brief it keeps.

Write every line at the altitude of building this one post: concrete enough that the step reading it knows what to do, never doing that step's job. The charter writes none of the post's words and sets no voice; for words it says only what must get across where, and the room the words have.

House style, for every field:
- Plain words. One idea per line, about 15 words at most. No paragraphs.
- Lists stay short; a line that adds nothing goes.
- An element keeps exactly the same name in every section. A picture, mark or sound that appears on several frames keeps one name there too: it is one thing, with one asset row.
- Each section's first line says how that section's part uses the inspiring post.

## 1. At a glance
- How this post uses the inspiring post: which part of its trick we take, and how our post renders it.
- Borrowed: what we take from the inspiring post. Ours: what is ours.

## 2. Frame by frame
- One frame per photo, slide or reel beat, in viewing order, each with its job in one line.
- Every element has at least one job tag: ${JOB_TAGS.join(', ')}. No job, no element.
- A words element carries either the hook (text "hook", verbatim) or words the writing node writes (text "write"), with what they must get across and the room they have.
- Every line of what the brief says lands on at least one frame. The call to action lands on the last frame.

## 3. Direction
- The look: one of the looks, by its id. Then color, space, a text table (role, font, size, presence), the durable assets and how each is used, and the reading order.

## 4. Limits
- One line each, tagged "code" when it can be measured and enforced at render, "check" when it must be judged.

## 5. Assets
- One row per element that needs an asset; words and shapes the composer draws need none.
- The tool is one of our tools, or "${DURABLE_ASSET_TOOL}" for a look's durable asset. How: the query, prompt or path that gets it. Every row has a fallback, says when the asset is usable, and why it's OK to show.

## 6. Checks
- Every line starts "Passes when".
- Weak spots: the counters to what this post could get wrong, from the craft library and anything particular to this post. Trick: what from the inspiring post must be there, and what must not. Facts. Landing.`;

function cards(src: ArchitectPromptSources): string[] {
  return [
    whatWeWantCard(src.strategyMarkdown ?? loadContentStrategy(), { offLimits: false }).trim(),
    (src.capabilityCard ?? capabilityCard()).trim(),
    (src.houseLooksCard ?? houseLooksCard()).trim(),
    `Look ids: ${LOOKS.map((l) => `${l.id} (${l.name})`).join('; ')}.`,
    craftLibraryCard(),
    writingNodeCard(),
  ];
}

export function buildArchitectSystem(src: ArchitectPromptSources = {}): string {
  return [ROLE, REFERENCES, PRINCIPLES, FIXED, SPLIT, METHOD, CHARTER, ...cards(src)].join('\n\n');
}

export interface ArchitectUserInput {
  brief: Brief;
  /** cardText() of the inspiring post's card plus its image lines; null for a seeded brief with no card. */
  cardText: string | null;
  searches: number;
}

export function renderBrief(b: Brief): string {
  return [
    `Title: ${b.title}`,
    '',
    'What the post says:',
    b.idea.trim(),
    '',
    `Format: ${b.format}`,
    `Tools: ${b.tools.join(', ') || 'none named'}`,
    `Borrowed trick: ${b.borrowedTrick}`,
    `Hook: ${b.hook}`,
    `Call to action: ${b.cta}`,
    '',
    'Facts:',
    ...(b.facts.length ? b.facts.map((f, i) => `${i + 1}. ${f.claim} (${f.sourceUrl})`) : ['None.']),
    ...(b.forTheMaker.trim() ? ['', `Notes for the maker: ${b.forTheMaker.trim()}`] : []),
  ].join('\n');
}

export function renderArchitectUser(u: ArchitectUserInput): string {
  return [
    "# Tonight's brief",
    '',
    renderBrief(u.brief),
    '',
    '# The inspiring post',
    '',
    u.cardText ?? 'None: this brief comes from a topic Lucas gave, not from a post.',
    '',
    `Web searches for this charter: ${u.searches}.`,
  ].join('\n');
}

// ---------- tools ----------

type ToolDef = Anthropic.Tool & { strict?: boolean };

const str = (description?: string) => (description ? { type: 'string', description } : { type: 'string' });
const nullableStr = (description: string) => ({ type: ['string', 'null'], description });
const lines = (description: string) => ({ type: 'array', description, items: { type: 'string' } });
const obj = (properties: Record<string, unknown>, description?: string) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
  ...(description ? { description } : {}),
});

export const OPEN_LOOK_TOOL = (lookIds: string[] = LOOKS.map((l) => l.id)): ToolDef => ({
  name: 'open_look',
  description: "Read one look's full note: what it fits, what marks it, its durable assets and where they live, how it's made, its source of truth and what breaks it.",
  strict: true,
  input_schema: { type: 'object', additionalProperties: false, required: ['look'], properties: { look: { type: 'string', enum: lookIds } } },
});

export const BANK_LOOKUP_TOOL = (banks: readonly string[]): ToolDef => ({
  name: 'bank_lookup',
  description: 'Search one of our asset banks for what it really holds. Read-only and free. Returns short rows: title, detail and a reference the asset plan can use.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['bank', 'query', 'limit'],
    properties: { bank: { type: 'string', enum: [...banks] }, query: str('A few plain words.'), limit: { type: 'integer', description: 'At most 15.' } },
  },
});

export function submitCharterTool(toolNames: string[] = [...CAPABILITIES.map((c) => c.name), DURABLE_ASSET_TOOL], lookIds: string[] = LOOKS.map((l) => l.id)): ToolDef {
  const usesPost = str('One line: how this part uses the inspiring post.');
  const element = obj({
    name: str('Short and unique; the same name in every section.'),
    kind: { type: 'string', enum: [...ELEMENT_KINDS] },
    tags: { type: 'array', items: { type: 'string', enum: [...JOB_TAGS] } },
    what: str('One line: what it is or shows.'),
    text: { anyOf: [{ type: 'string', enum: [...WORDS_SOURCES] }, { type: 'null' }], description: 'Words elements only, else null.' },
    says: nullableStr('Words written by the writing node: what they must get across, never the words. Else null.'),
    room: nullableStr('Words elements: the room the words have. Else null.'),
  });
  return {
    name: 'submit_charter',
    description: 'Submit the charter. Call it once, when it is complete.',
    // Not strict: the charter's grammar is too large to compile (API 400, 2026-12-05). validateCharter enforces the shape and every rule, and the loop sends errors back.
    input_schema: obj({
      replace: obj(
        {
          hook: nullableStr("A replacement hook, verbatim; null keeps the brief's."),
          borrowed_trick: nullableStr("A replacement for how the post uses the inspiring post's trick; null keeps the brief's."),
          format: { anyOf: [{ type: 'string', enum: [...POST_FORMATS] }, { type: 'null' }], description: "null keeps the brief's." },
        },
        'Replace a brief field only when the change is significantly better for our audience.',
      ),
      facts: obj({
        keep: { type: 'array', description: "Numbers of the brief's facts this post uses.", items: { type: 'integer' } },
        added: {
          type: 'array',
          description: 'New facts, each confirmed by a source you found in this call.',
          items: obj({ claim: str(), source_url: str('The link that confirms it.') }),
        },
      }),
      glance: obj({
        use_of_post: lines('How this post uses the inspiring post.'),
        borrowed: lines('What we take from the inspiring post.'),
        ours: lines('What is ours.'),
      }),
      frames: obj({
        uses_post: usesPost,
        frames: {
          type: 'array',
          items: obj({
            n: { type: 'integer', description: '1-based, in viewing order.' },
            job: str("One line: this frame's job."),
            seconds: { type: ['number', 'null'], description: 'Reels only: how long the beat holds. Else null.' },
            elements: { type: 'array', items: element },
          }),
        },
      }),
      direction: obj({
        uses_post: usesPost,
        look: { type: 'string', enum: lookIds },
        color: lines('Color lines.'),
        space: lines('Negative space lines.'),
        text: { type: 'array', items: obj({ role: str(), font: str(), size: str(), presence: str() }) },
        durable_assets: { type: 'array', items: obj({ asset: str(), use: str() }) },
        reading_order: lines('The order the eye takes, by element name.'),
      }),
      limits: obj({ uses_post: usesPost, lines: { type: 'array', items: obj({ text: str(), kind: { type: 'string', enum: [...LIMIT_KINDS] } }) } }),
      assets: obj({
        uses_post: usesPost,
        rows: {
          type: 'array',
          items: obj({
            element: str('An element name from Frame by frame.'),
            tool: { type: 'string', enum: toolNames },
            how: str('The query, prompt or path that gets it.'),
            fallback: str(),
            usable_when: str(),
            ok_to_show: str('Why we may show it.'),
          }),
        },
      }),
      checks: obj({
        uses_post: usesPost,
        weak_spots: lines('Each starts "Passes when".'),
        trick: lines('Each starts "Passes when".'),
        facts: lines('Each starts "Passes when".'),
        landing: lines('Each starts "Passes when".'),
      }),
      change_note: {
        type: 'array',
        description: 'One entry per replaced field and one for any change to the facts; empty when the charter keeps the brief whole.',
        items: obj({ field: { type: 'string', enum: [...REPLACEABLE] }, change: str(), why: str('Why it is significantly better for our audience.') }),
      },
    }) as Anthropic.Tool.InputSchema,
  };
}
