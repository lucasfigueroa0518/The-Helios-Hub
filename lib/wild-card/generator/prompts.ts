/**
 * The architect's prompt (generator.md §3 row 1, §5; generator-contract.md).
 *
 * Prompt caching: the system prompt is static across a night's charters (principles, fixed rules,
 * the craft library, the cards), so it is the cached prefix; the brief, the inspiring post and its
 * images go in the first user message. The tools array is the same for every charter in a run.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { capabilityCard, houseLooksCard, LOOKS, toolNamesFor } from '@/lib/capabilities';
import { renderHook } from '@/lib/wild-card/ideator/hook';
import { CLAIM_TEXT, renderFactors, WILD_CARD_LOOKS_INTRO } from '@/lib/wild-card/ideator/prompts';
import { MAKEABLE_TOOLS, type Brief } from '@/lib/wild-card/ideator/types';
import { loadContentStrategy, whatWeWantCard } from '@/lib/wild-card/trend/judge/prefix';

import { craftLibraryCard } from './craft';
import { MADE_UP_SCENES } from './maker-prompts';
import { MATERIALS, materialsCard } from './materials';
import { MAX_IMAGE_USD_PER_POST } from './post-types';
import { COMPOSER_TOOLS, DURABLE_ASSET_TOOL, JOB_TAGS, LIMIT_KINDS, MAX_FALLBACK_MAKES, REPLACEABLE, STILL_ELEMENT_KINDS, WORDS_SOURCES } from './types';
import { writingNodeCard } from './writing';

export interface ArchitectPromptSources {
  strategyMarkdown?: string;
  capabilityCard?: string;
  houseLooksCard?: string;
  materialsCard?: string;
  /** critterCard() from critters.ts (async: it reads the world kit); omitted, the prompt has no critter card. */
  critterCard?: string;
}

const ROLE = `You are the architect of one post for our Instagram page. You read tonight's brief and the post that inspired it, and you write the post's charter: the contract every later step builds the post from.`;

const REFERENCES = `"Our audience", "our promise", "our lens" and "our voice" refer to the card "What we want". "Our tools" are the tools on the card "What the hub can make", and "the looks" are those on the card "How our posts look". "The materials card", "the critter card" and "the craft library" are the cards of those names. "Working factors" are why the inspiring post works, as the brief names them.`;

const PRINCIPLES = `# Principles

Every choice in the charter answers to these six.

1. Everything serves a purpose. If an element can go without losing meaning, it goes.
2. Do it the way a skilled person with these tools and this budget would.
3. It lands: the hook stops them, the point is clear at a glance, and they leave with something.
4. Borrow the trick, make it ours.
5. Made from what we can really get: every asset has a known source before anything is made.
6. Know where it's weak: name what this post could get wrong and build the counter in.`;

const FIXED = `# Fixed for every post

These hold whatever the post borrows. When they meet a working factor or each other, this order decides: what is true and ours to show, then our colors and a series' durable assets, then the working factors, then the craft library and anything else from our looks.

- Our colors on every post, as the Helios design system look defines them; its colors are all a post must take from that look. Our colors take the place of the inspiring post's accent colors; where it has none, ours adds none.
- Type, backgrounds and other materials come from any of our looks, as the materials card lists them.
- No mark of ours is required. A post about one of our series carries that series' durable assets, used as its look note defines them.
- The post states only the charter's facts. A real person appears wherever the inspiring post's standard allows or the brief's cover names one, and we never put words or claims in their mouth.
- ${MADE_UP_SCENES.replace(/^a/, 'A')}.
- The hook is used exactly as the charter states it.
- A call to action appears on the post only when the inspiring post has one; otherwise the caption carries it.
- The caption is written by another step in the page's shared caption voice. The charter says only what it carries, never its words.
- Paid pictures, generated or blended, cost about $0.10 each, and one post spends at most $${MAX_IMAGE_USD_PER_POST.toFixed(2)} on them. Found pictures, our banks and what the composer draws are free.`;

const SPLIT = `# Who owns what

- The brief decided what the post says: its idea, its claim and any study behind it, what meets the eye first on the cover, the hook, borrowed trick, format, why the inspiring post works, facts and call to action. Code copies them into the charter word for word, so you never restate them. You may change only the facts: which of them the post uses, and any you add as step 4 says; a study behind our claim always stays.
- You decide how the post is built: how it carries each working factor, its frames, what every element is for, the look, the limits, the assets and the checks.
- Every later step reads only the charter, with the inspiring post in view. A writing node writes every word on the post except the hook; asset makers get each asset; a composer lays the post out; a reviewer judges the finished post against your checks and against each working factor. None of them sees the brief or your thinking.`;

const METHOD = `# How you work

1. Look at every slide of the inspiring post, read its card, and read why it works as the brief settled it.
2. For each working factor the brief keeps or translates, decide how our post carries it and with which materials. Take each from whichever of our looks holds the closest one; a post may take its type from one look, its background from another and its pictures from a third. When nothing we have is close, take our plainest; no look is the default. What a look's note says it never does binds what is taken from that look, and nothing else.
3. Build the frames from the inspiring post's own elements. What our post is about is pictured on the post whenever it can be, a real thing as itself, even where the inspiring post doesn't picture its own; our cover shows first what the brief says meets the eye first on ours. Add any other element the inspiring post doesn't have only when our point can't land without it and the caption can't carry it. Slides that do the same job share one layout and type: the ones the inspiring post gives that job, set in our fonts. Otherwise each frame holds as much as the inspiring post's does: dense where it is dense, bare where it is bare. What leaves the post goes to the caption; say what the caption carries.
4. Choose which of the brief's facts the post and the caption use: the post keeps the facts its point needs, in terms the viewer grasps at a glance; the case behind them goes to the caption. A new fact needs a source you confirm with web_search in this call, the way the brief's facts were confirmed; search only for that. Searches are limited; tonight's number is in the message. Any change to the facts gets one entry in the change note: what changed and why it is better for our audience. Later steps never read it.
5. Plan the pictures and every other asset against what really exists: open_look for a look's full note (its durable assets and where they live), bank_lookup for what a bank holds. Only the tools on the capability card make assets; when the brief names one that isn't there, use the closest one that is.
6. Submit the charter with submit_charter, then stop.`;

const PICTURES = `# Pictures

- When a working factor rests on a picture, the post gets it, as many per frame as the factor needs.
- Real things that exist are found: people, places, products and logos, from the photo tools, the cut-out bank and the logo bank. Ideas and scenes are generated, at the altitude the point needs; a generated picture never passes as a record of something real: a real event, real news or a real person.
- A real news story's own photo comes from the news photo finder, its how giving the story's link and headline; it stands only for that story. A news article itself is never shown. When the post shows what someone said, it shows their own post on X as an X post card, and only a post one of the facts gives: its how gives the post's link, plus the word dark for a dark card; its fallback is a plain quote of the post's words as that fact gives them, never a copy of X's style. A screenshot shows any other real page as itself, never a news article or a post of what someone said; its how gives the page's link. A card or screenshot shows only a post or page by a public figure, company or organization, with nothing on it that names or shows a private person.
- A generated picture's row gives the full prompt as how: what it shows, the framing and the light, in our colors where the picture has color to spare. It holds no words; the post's words are set over it by the composer.
- A frame can layer pictures: the composer stacks cut-outs, logos, photos and drawings, for free. A blended picture merges real photos and logos into one new image with the image tool's edit: its how says what the new image shows, and its inputs name what it is made from. Choose the kind that serves the factor best, within the post's budget.
- Words set over a picture stay readable at phone size; the text table sizes them the way the materials card sizes cover words.
- A factor that rests on a recognized image gets a row with the recognized images tool, its common name as how. Its fallback makes do the same job for the viewer: another recognized image with the same meaning first, then our own staging of the same beat in the register of its frame: on a photographic frame, a generated stand-in in the same pose that never imitates the real person; on a frame drawn with our critters, a critter scene of the same beat, its how written as the critter card says. When either would fit, the stand-in.
- Critters appear only in a critter scene from the world kit, one finished picture per frame, or per panel when a frame is split into panels. Critters sharing a picture are one element in one scene; its row's how and its line on each frame are written as the critter card says, so every frame gets its own pose.`;

const CHARTER = `# The charter

It is a contract, not an essay. Work out every why in your thinking; only the outcome reaches the charter. It never contradicts itself or the parts of the brief it carries.

Write every line at the altitude of building this one post: concrete enough that the step reading it knows what to do, never doing that step's job. The charter writes none of the post's words and sets no voice; for words it says only what must get across where, and the room the words have.

House style, for every field:
- Plain words. One idea per line, about 15 words at most. No paragraphs.
- Lists stay short; a line that adds nothing goes.
- An element keeps exactly the same name in every section. A picture or mark that appears on several frames keeps one name there too: it is one thing, with one asset row.
- Each section's first line says how that section's part uses the inspiring post.

## 1. At a glance
- How this post uses the inspiring post: which part of its trick we take, and how our post renders it.
- Borrowed: what we take from the inspiring post. Ours: what is ours.
- Carry: one line for each working factor the brief keeps or translates, by its number, with the materials that carry it by their ids on the materials card. None for a factor the brief leaves.
- The caption carries: what moves off the post. Never its words.

## 2. Frame by frame
- One frame per photo or slide, in viewing order, each with its job in one line.
- Every element has at least one job tag: ${JOB_TAGS.join(', ')}. No job, no element.
- A words element carries either a part of the hook (text "hook", verbatim) or words the writing node writes (text "write"), with what they must get across and the room they have. The hook is every word on frame 1: one words element per part, listed in the hook's order, and none when the hook is empty. No other frame carries it.
- Every line of what the brief says lands on a frame or in what the caption carries.

## 3. Direction
- The looks it draws from, by id. Then color, space, a text table (role, font, size, presence) with fonts from the materials card, the durable assets and how each is used, and the reading order.

## 4. Limits
- One line each, tagged "code" when it can be measured, "check" when it must be judged.

## 5. Assets
- One row per element that needs an asset; words and shapes the composer draws need none.
- The tool is one of our tools, or "${DURABLE_ASSET_TOOL}" for a look's durable asset. How: the query, prompt, path or link that gets it: for a picture found by name, only the name of who or what it shows; for a news photo or a screenshot, what Pictures says. Inputs: what a blended picture is made from, else empty. Fallback makes: up to ${MAX_FALLBACK_MAKES} other ways to make an asset that does the same job for the viewer, each a tool and its how, tried in order when the row's own make finds nothing; empty when no other make would do that job. Fallback: what the composer draws in the asset's place when every make misses. Every row also says when the asset is usable and why it's OK to show.

## 6. Checks
- Every line starts "Passes when".
- Weak spots: the counters to what this post could get wrong, from the craft library and anything particular to this post. Facts. Landing.
- Each working factor gets its own check from code, judged against the inspiring post; don't restate them.`;

function cards(src: ArchitectPromptSources): string[] {
  return [
    whatWeWantCard(src.strategyMarkdown ?? loadContentStrategy(), { offLimits: false }).trim(),
    (src.capabilityCard ?? capabilityCard(MAKEABLE_TOOLS)).trim(),
    (src.houseLooksCard ?? houseLooksCard(WILD_CARD_LOOKS_INTRO)).trim(),
    `Look ids: ${LOOKS.map((l) => `${l.id} (${l.name})`).join('; ')}.`,
    (src.materialsCard ?? materialsCard()).trim(),
    ...(src.critterCard ? [src.critterCard.trim()] : []),
    craftLibraryCard(),
    writingNodeCard(),
  ];
}

export function buildArchitectSystem(src: ArchitectPromptSources = {}): string {
  return [ROLE, REFERENCES, PRINCIPLES, FIXED, SPLIT, METHOD, PICTURES, CHARTER, ...cards(src)].join('\n\n');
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
    ...(b.ourClaim?.trim() ? [`Our claim: ${b.ourClaim.trim()}`, ...(b.proof > 0 ? [`The study behind it: fact ${b.proof}`] : [])] : []),
    '',
    `Format: ${b.format}`,
    `Tools: ${b.tools.join(', ') || 'none named'}`,
    `Borrowed trick: ${b.borrowedTrick}`,
    '',
    'Why the inspiring post works:',
    ...renderFactors(b.factors),
    '',
    ...(b.cover?.trim() ? [`What meets the eye first on the cover: ${b.cover.trim()}`] : []),
    renderHook(b.hook),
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

export function submitCharterTool(
  toolNames: string[] = [...toolNamesFor(MAKEABLE_TOOLS), DURABLE_ASSET_TOOL],
  lookIds: string[] = LOOKS.map((l) => l.id),
  materialIds: string[] = MATERIALS.map((m) => m.id),
): ToolDef {
  const usesPost = str('One line: how this part uses the inspiring post.');
  // G32: fallback makes use a tool that makes a file: not one the composer draws, not a durable asset.
  const composerNames = toolNamesFor(COMPOSER_TOOLS);
  const fallbackTools = toolNames.filter((t) => t !== DURABLE_ASSET_TOOL && !composerNames.includes(t));
  const element = obj({
    name: str('Short and unique; the same name in every section.'),
    kind: { type: 'string', enum: [...STILL_ELEMENT_KINDS] },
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
      facts: obj({
        keep: { type: 'array', description: "Numbers of the brief's facts this post and its caption use.", items: { type: 'integer' } },
        added: {
          type: 'array',
          description: 'New facts, each confirmed by a source you found in this call.',
          items: obj({ claim: str(CLAIM_TEXT), source_url: str('The link that confirms it.') }),
        },
      }),
      glance: obj({
        use_of_post: lines('How this post uses the inspiring post.'),
        borrowed: lines('What we take from the inspiring post.'),
        ours: lines('What is ours.'),
        carry: {
          type: 'array',
          description: 'One per working factor the brief keeps or translates; none for a factor it leaves.',
          items: obj({
            factor: { type: 'integer', description: "The factor's number in the brief." },
            how: str('One line: how our post carries it.'),
            materials: { type: 'array', items: { type: 'string', enum: materialIds }, description: 'Ids from the materials card; empty when none is needed.' },
          }),
        },
        caption_carries: lines('What the caption carries that the post does not; never its words.'),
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
        looks: { type: 'array', items: { type: 'string', enum: lookIds }, description: 'The looks this post draws from.' },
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
            how: str('The query, prompt, path or link that gets it; for a generated picture, the full prompt.'),
            inputs: { type: 'array', items: { type: 'string' }, description: 'A blended picture: the element names or bank refs it is made from. Else empty.' },
            fallback_makes: {
              type: 'array',
              items: obj({ tool: { type: 'string', enum: fallbackTools }, how: str("Written like the row's how.") }),
              description: `Up to ${MAX_FALLBACK_MAKES} other makes that do the same job, tried in order when the row's own make finds nothing; empty when none would.`,
            },
            fallback: str("What the composer draws in the asset's place when every make misses."),
            usable_when: str(),
            ok_to_show: str('Why we may show it.'),
          }),
        },
      }),
      checks: obj({
        uses_post: usesPost,
        weak_spots: lines('Each starts "Passes when".'),
        facts: lines('Each starts "Passes when".'),
        landing: lines('Each starts "Passes when".'),
      }),
      change_note: {
        type: 'array',
        description: "One entry when the facts change from the brief's; empty when the charter keeps them whole.",
        items: obj({ field: { type: 'string', enum: [...REPLACEABLE] }, change: str(), why: str('Why it is better for our audience.') }),
      },
    }) as Anthropic.Tool.InputSchema,
  };
}
