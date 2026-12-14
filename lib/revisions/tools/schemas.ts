/**
 * The shared revision tools as sent to Claude (CONTRACT §3, TOOLS.md). One fixed array, in TOOL_NAMES
 * order, identical for every content type and every turn, with no cache marks (revisions use no caching).
 * A type that can't do a tool answers `not_for_this_type`; tools are never hidden per type.
 * Argument shapes match `ToolArgs` in lib/revisions/kit.ts exactly.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { TOOL_NAMES, type ToolName } from '../kit';
import { ERROR_CATEGORIES } from '../types';

type Schema = Anthropic.Tool['input_schema'];

const TARGET = {
  type: 'object',
  description: 'What to act on: a field (`path` from read_post), a whole element (`element` id), or a moment in a video (`at_ms`).',
  properties: {
    path: { type: 'string', description: 'A field path exactly as read_post gives it.' },
    element: { type: 'string', description: 'An element id exactly as read_post gives it.' },
    at_ms: { type: 'number', description: 'A moment in the video, in milliseconds from the start.' },
  },
  additionalProperties: false,
} as const;

const obj = (properties: Record<string, unknown>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

const DEFS: Record<ToolName, { description: string; input_schema: Schema }> = {
  // A. Look (read only, free)
  read_post: {
    description: 'Read the post\'s full recipe: every element (slides, scenes, caption, cover, music…) with every editable field, its path and its current value.',
    input_schema: obj({}),
  },
  read_guide: {
    description: 'Read how this type is made: its pipeline steps, its design system, its house rules, what each field does; or the hub\'s design system (`hub_design`).',
    input_schema: obj({ section: { type: 'string', enum: ['steps', 'design', 'rules', 'fields', 'hub_design'] } }, ['section']),
  },
  view: {
    description: 'See the current render: all slides or frames, one element, or the frame at a moment.',
    input_schema: obj({ target: TARGET, at_ms: { type: 'number' } }),
  },
  browse: {
    description: 'List alternatives this type already has, with ids: its photo pool, its pool of items (stories, tips, events, questions, rounds), music, sound effects or voices.',
    input_schema: obj(
      { pool: { type: 'string', enum: ['photos', 'items', 'music', 'sfx', 'voices'] }, query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } },
      ['pool'],
    ),
  },
  // B. Change what exists (never calls a model)
  set: {
    description: 'Put a value you already have into one field of an element that exists (text, color, crop, layout variant, caption, hashtags, a timing value). Never calls a model.',
    input_schema: obj({ path: { type: 'string', description: 'A field path from read_post.' }, value: { description: 'The new value, in the field\'s kind.' } }, ['path', 'value']),
  },
  arrange: {
    description: 'Change which elements exist and their order: add, remove, move, split, merge or duplicate a slide or scene, or choose the cover. `to` is the new position; `kind` the kind of element to add. Adding or removing an element needs `because`, an exact quote of the person asking for it; never use it to get past a check miss.',
    input_schema: obj(
      {
        op: { type: 'string', enum: ['add', 'remove', 'move', 'split', 'merge', 'duplicate', 'cover'] },
        target: TARGET,
        to: { type: 'integer', minimum: 1 },
        kind: { type: 'string' },
        because: { type: 'string', description: 'For add, remove, split, merge and duplicate: the person\'s own words in this message that ask for it, quoted exactly.' },
      },
      ['op', 'target'],
    ),
  },
  time: {
    description: 'Change where something sits in time: place, move or remove it at a moment or over a span (a music change, a sound effect, text on a word, a hold, a cut).',
    input_schema: obj(
      { op: { type: 'string', enum: ['place', 'move', 'remove'] }, what: { type: 'string' }, at_ms: { type: 'number' }, end_ms: { type: 'number' } },
      // at_ms is needed to place or move, not to remove; the tool says so when it's missing.
      ['op', 'what'],
    ),
  },
  // C. Make something new (runs the type's own generation code)
  write: {
    description: 'Have the type\'s own writer rewrite or add words for the target, following the brief. Leave the target out only when the post has one obvious place for words; the tool says if it needs one.',
    input_schema: obj({ target: TARGET, brief: { type: 'string' } }, ['brief']),
  },
  find: {
    description: 'Find a photo or clip for the target through the type\'s own finder (credits and the reuse ledger kept): by search words, a given link, or something the person attached.',
    input_schema: obj({ target: TARGET, query: { type: 'string' }, url: { type: 'string' }, attachment_id: { type: 'string' } }),
  },
  generate: {
    description: 'Make an AI image or clip for the target through the type\'s own generator.',
    input_schema: obj({ target: TARGET, kind: { type: 'string', enum: ['image', 'clip'] }, brief: { type: 'string' } }, ['kind']),
  },
  voice: {
    description: 'Re-record voiceover for the target: new words, another voice, speed, a pause, or how a word is said.',
    input_schema: obj(
      {
        target: TARGET,
        text: { type: 'string' },
        voice: { type: 'string' },
        speed: { type: 'number' },
        pause_ms: { type: 'number' },
        say_as: { type: 'string' },
      },
      ['target'],
    ),
  },
  score: {
    description: 'Choose the sound material and its levels: music, a sound effect, or the mix. Placing it in time is `time`.',
    input_schema: obj(
      {
        op: { type: 'string', enum: ['music', 'sfx', 'mix'] },
        target: TARGET,
        pick: { type: 'string', description: 'An id from browse.' },
        query: { type: 'string' },
        level_db: { type: 'number' },
      },
      ['op'],
    ),
  },
  design: {
    description: 'Make a custom design for one slide or scene from the type\'s and the hub\'s design system, when no field of the template can make the change.',
    input_schema: obj({ target: TARGET, brief: { type: 'string' } }),
  },
  edit_html: {
    description:
      'Change one element\'s HTML directly when no field or template tool can make the change: give `html` (the new HTML as is, free) or a `brief` (the designer changes the current HTML; `fresh: true` redraws it from the brief alone). Keep every media placeholder. The element is hand-edited after: its look and words change only through edit_html from then on.',
    input_schema: obj(
      {
        target: TARGET,
        html: { type: 'string', description: 'The whole new HTML for the element, its media placeholders kept.' },
        brief: { type: 'string', description: 'What the designer should change.' },
        fresh: { type: 'boolean', description: 'Redraw from the brief without the current HTML.' },
      },
      ['target'],
    ),
  },
  swap_item: {
    description: 'Bring in a different story, tip, event, question or round from the type\'s pool: on a topic, from a link, or (both empty) the best one passed over. It needs `because`, an exact quote of the person asking for a new item; never use it to get past a check miss.',
    input_schema: obj({ target: TARGET, topic: { type: 'string' }, url: { type: 'string' }, because: { type: 'string', description: 'The person\'s own words in this message that ask for a new item, quoted exactly.' } }, ['target', 'because']),
  },
  // D. Check
  fact_check: {
    description: 'Check changed facts against the source (all changes, or the given targets). A hard failure never bends.',
    input_schema: obj({ targets: { type: 'array', items: TARGET } }),
  },
  type_checks: {
    description: 'Run the type\'s own fit, bounds, readability and rule checks on the post as it is now. Hard items must be fixed; soft items are house rules set aside.',
    input_schema: obj({}),
  },
  render: {
    description: 'Re-render what changed and run the type\'s downstream steps, then the before/after check against the person\'s words. Returns the new files, images and the check: what is made, what misses and what changed unasked.',
    input_schema: obj({}),
  },
  // E. Talk to the person
  cost: {
    description: 'Price the planned paid steps before running the first of them. Returns the estimate in USD with a line per step.',
    input_schema: obj(
      {
        steps: {
          type: 'array',
          items: obj(
            {
              tool: { type: 'string', enum: [...TOOL_NAMES] },
              args: { type: 'object' },
              what: { type: 'string', description: 'What the step does, in a few plain words the person reads if the estimate needs their OK (e.g. "Rebuild scene 4\'s picture").' },
            },
            ['tool', 'args'],
          ),
        },
      },
      ['steps'],
    ),
  },
  ask: {
    description: 'Ask the person one short question about one unclear bit, naming the element and the two choices. At most once per message; the clear changes go on.',
    input_schema: obj(
      { question: { type: 'string' }, target: TARGET, choices: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 } },
      ['question', 'target', 'choices'],
    ),
  },
  report: {
    description: 'Finish the message: one entry per change made, in plain words, with the error it fixed, the pipeline stage tag and the tools used. Only changes the check saw made go in changes. Allowed only once the check on the latest render passes.',
    input_schema: obj(
      {
        changes: {
          type: 'array',
          items: obj(
            {
              what: { type: 'string' },
              errorCategory: { type: 'string', enum: [...ERROR_CATEGORIES] },
              stageTag: { type: 'string' },
              tools: { type: 'array', items: { type: 'string', enum: [...TOOL_NAMES] } },
            },
            ['what', 'errorCategory', 'stageTag', 'tools'],
          ),
        },
        notDone: {
          type: 'array',
          description: 'Elements left as they were because the fact check refused the change twice, one plain sentence each. Nothing else goes here: everything else asked for gets made.',
          items: { type: 'string' },
        },
      },
      ['changes'],
    ),
  },
};

/** The tools in TOOL_NAMES order, without cache marks. */
export const TOOL_DEFS: readonly Anthropic.Tool[] = TOOL_NAMES.map((name) => ({ name, ...DEFS[name] }));

/** The tools array for every agent request: the fixed list, no cache marks. Same bytes every call. */
export function buildTools(): Anthropic.Tool[] {
  return [...TOOL_DEFS];
}
