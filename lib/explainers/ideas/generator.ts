import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { priceAnthropicUsage, usageBucketsFromMessage, type MessageUsageLike } from '@/lib/anthropic-pricing';
import type { TopicRef } from '@/lib/explainers/ideas/evaluate';
import { BUCKET_IDS } from '@/lib/explainers/ideas/coverage';
import { LEVEL_COUNT, type CurriculumTopic } from '@/lib/explainers/ideas/curriculum';
import { LESSON_ALTITUDES, type AnalogyCandidate, type AnalogyMapping, type GapCandidate, type LessonAltitude } from '@/lib/explainers/types';

/**
 * The model calls the Explainers topic pipeline makes: the idea generator, the scope writer, the
 * analogy writer (Explainers 3.0, EX3-30; Opus and named analogies in 3.9, EX3-123) and the curiosity
 * gap writer (3.8, EX3-120; v2 in 3.9).
 *
 * Output: structured outputs (`output_config.format`, a JSON schema), not a
 * forced tool call. Sonnet 5.5 rejects `tool_choice` `tool`/`any` with a 400.
 * The SDK in this repo (0.65) does not type `output_config` but forwards it
 * in the request body unchanged. The API ignores `minItems`/`maxItems`, so
 * counts are checked in code (`parseIdeas`, `parseScopes`).
 *
 * Caching (CLAUDE.md): the system prompt (instructions + theme brief) is the
 * stable prefix and carries the breakpoint. Everything that changes per call
 * goes in the user message after it.
 */

/** Syllabus topics assigned per night, one idea each (fewer only when the syllabus runs out). */
export const IDEAS_PER_CALL = 3;

// ── Idea generator (E-16) ───────────────────────────────────────────────────
// One call returns one {topic_title, topic_scope, term} per assigned topic (at most three). Version
// idea-generator-v4 (Explainers 3.2, EX3-86): v3's one-minute reel and AI skew
// (two AI ideas and one computer-science or tech idea per call, EX3-73), plus
// the term each reel defines. Approved in the 3.2 plan (Lucas, 2026-10-13).
// Nothing calls this until auto_render is on (A-7). v5 (3.9, EX3-123): the reel shape's analogy is
// a well-known one whose defining trait is the concept, as theme brief v4 says. v6 (ideas coverage,
// 2026-11-03): ideas come from tonight's buckets, each with its bucket and lesson frame; the user message
// carries the picked buckets' recent renders and the pool instead of all history. v7 (curriculum, 2026-11-21): the
// syllabus assigns the topics (curriculum.ts, next untaken in teaching order); the generator writes one idea per
// assigned topic with its exact term, pitched at its level. No bucket pick and no AI skew per call any more; each
// idea still labels its bucket (any of the thirteen) for dedupe. v8 (syllabus angles, 2026-11-21): each assigned topic
// carries its angle, the question the reel answers; the idea delivers it, and the definition states the non-obvious part.
// v9 (framed for the reel, 2026-11-24): each topic also carries its takeaway; every reel stands alone (the topics it
// comes after only set the order), and the title and payload keep to PLAIN_WORDS_RULE. v10 (mechanisms, 2026-11-24):
// the payload delivers the takeaway's mechanism at any altitude, and keeps to WHAT_IT_DOES_RULE.
// v11 (2026-11-25, Lucas: "revert the idea shape to the 11-21 version"): v6's idea shape is back. The reels v6's ideas made
// explained well; since v8 to v10 the scope and payload shrank to the syllabus takeaway restated, and the analogy writer
// (fed only the term, scope and payload) got a third of the material. The syllabus still picks and orders the terms; the
// generator writes each idea from the term alone, as v6 did, with no angle, takeaway, plain-words or what-it-does rule.
// v12 (2026-11-25, the prompt contradictions): TRUTH_RULE (every claim true as experts know it; an everyday word true at
// its everyday meaning); a later check, not the generator, handles a topic that repeats a published reel; "embedded" is
// where the viewer stands (they know the larger system, not the concept; it comes before "unfamiliar"), and the reel
// shows the concept's place as well as defining it, never "before" the definition. The idea shape is v11's.
// v13 (2026-11-27, EX4-190, Lucas: "We're not trying to teach definitions. We're trying to teach understanding."): the
// definition is a one-line anchor; the payload is how it works and why it matters; the scope reaches the layers that
// connect the concept to what the viewer knows instead of stopping short; map_position is 1-2 sentences placing the
// concept where this viewer would most care, and the scope and payload are written with it in view (v16: the map now
// follows the payload, which the schema has the model write first).
// v14 (2026-11-28, Teaching 2.0): the payload is the understanding, one cause and why it matters to this viewer, one claim
// with no example of its own (PAYLOAD_RULE, shared with the payload rewriter); the map feeds its why-it-matters; the reel
// shape's analogy is one well-known everyday situation whose turn shows the payload, not one sharing the concept's
// defining trait; the map_position schema text matches the frame rule.

// v15 (render review 3, Lucas 2026-11-29): the payload's cause is what is central to the concept, true of every case of it,
// never a side effect or a detail of one case, for every altitude (no concept is assumed to have a job); the map
// position is where the viewer meets it; another technical word gets one plain line on what it is.
// v16 (render review 3, Lucas 2026-11-29): the audience is non-technical Americans aged 15 to 45 who want to get better
// at AI (theme brief v6); the map position is somewhere this viewer knows where the payload can be seen happening, not
// "where this viewer would most care" (that pulled a business audience toward cost). A one-effect sentence was tried
// locally the same day and taken out, and so was a model check for payloads that list effects (a near coin flip that
// stripped trade-offs; Lucas: "remove the list check").
export const IDEA_GENERATOR_VERSION = 'idea-generator-v16';

/** The reel shape every topic must fit (EX3-10; 3.9, EX3-123; Teaching 2.0), shared by the prompts and theme brief v5. */
export const REEL_SHAPE =
  'one curiosity gap, a one-line definition as the anchor, one well-known everyday situation whose turn shows the payload, that can carry the reel, one tiny real example, and one real-world application';

/**
 * The lesson frame each idea carries (ideas-coverage PLAN.md, 2026-11-03), shared by the idea generator and the
 * scope writer. Every reel still teaches its definition; the frame says where the lesson starts and how deep it goes.
 */
/** Where the viewer starts, shared by the lesson frame and the payload rewriter (EX4-190). */
export const ALTITUDE_RULE =
  '"unfamiliar": most viewers do not really know what the concept is, so how it works is the payload. "familiar": most viewers already know the word, so the payload goes past it, to how the concept really works: what is central to it, or a cause or failure only when that is the heart of it. "embedded": most viewers do not know the concept but know the larger system it is one part of (this label comes before "unfamiliar"), so the payload is the concept\'s job in that system.';

/**
 * What the payload is (Teaching 2.0, 2026-11-28): the understanding, one cause and why it matters, one claim. The one
 * place it is defined, shared by the lesson frame and the payload rewriter.
 */
/** The payload's word cap (Lucas, 2026-11-28: "word cap at 45"); a longer payload is rewritten once (evaluate.ts, `checkPayloadLength`). */
export const PAYLOAD_MAX_WORDS = 45;

export const PAYLOAD_RULE =
  `payload: one sentence, the one thing the viewer leaves understanding. It holds one cause (how the concept works, or why its result happens) and why that matters to this viewer (what it makes possible or explains in their world; a failure only when the concept is about one), at the depth the altitude calls for. Its cause is what is central to the concept, true of every case of it, never a side effect of it or a detail of one case. Both hold in every case of the concept: it states it at its broadest true scope, never one channel, app or case of it (the map position is one case of it). It is one claim with its consequence, never a list of claims. It holds no example of its own and is never the definition restated. It is ${PAYLOAD_MAX_WORDS} words or fewer.`;

export const LESSON_FRAME_RULE = `payload, altitude, map_position: the lesson frame. A reel teaches understanding, not a definition: how the concept works and why it matters to the viewer. The definition is one line, an anchor; the frame says what the reel teaches.
   - altitude: where the average viewer of the theme brief's audience stands with the concept. ${ALTITUDE_RULE}
   - ${PAYLOAD_RULE}
   - map_position: 1 to 2 sentences placing the concept somewhere this viewer knows, where the payload can be seen happening: a real moment, app or thing in their own life where they meet it, and/or the technology it belongs to (what it does there, what comes before and after it, what depends on it). Name a specific place, never a category. It is one case of the concept at work, not its whole scope: the payload and the scope stay true beyond it.`;

/** What a topic's term is, shared by the idea generator and the scope writer (EX3-86). */
export const TERM_RULE =
  'term: the exact name of the one concept the reel defines, as a viewer would search for it, 1 to 4 words, lowercase unless it is an acronym or a proper name. The title, the term and the scope agree: the reel teaches this one concept. The scope reaches out to the layers that connect it to things the viewer knows (what feeds it, what it feeds, where they meet it), but never makes another concept the subject.';

/**
 * Plain, true words (Lucas, 2026-11-24: three real viewers were lost on "word-perfect" and "phrasebook"; 2026-11-25: a
 * plain word that says something untrue is as wrong as jargon). The director's story design holds the same rule.
 */
export const PLAIN_WORDS_RULE =
  'Plain, true words: every word a viewer reads or hears is one a 12-year-old uses talking to a friend, plus everyday tech words any phone user knows (app, website, password, photo, email, chatbot). Simple words may leave detail out but never say something untrue: a plain word a newcomer would take, at its everyday meaning, to say something untrue is the wrong word. The topic\'s own term is the one new word to learn; another technical word is used only where no plain word is true, after one plain line says what it is. No idioms, no formal, literary or old-fashioned words, no made-up compound words.';

/**
 * True as an expert says it (Lucas, 2026-11-25: the rule-based system reel taught that the rules are "written by hand",
 * an error that began in the idea's own loose words). Shared by every prompt that writes an idea's words.
 */
export const TRUTH_RULE =
  'Every claim is true as experts in the field know it. Plainer words may leave detail out but never make a claim untrue: an everyday word must be true at its everyday meaning, as a newcomer would read it.';

export const IDEA_GENERATOR_INSTRUCTIONS = `You write the ideas for Helios Explainer Reels: one-minute, 9:16 animated reels that each teach one computer-science, software, or AI concept to non-technical Americans aged 15 to 45 who want to get better at AI. The theme brief below defines the audience, the tone, the banned angles, and what counts as a duplicate. It is binding.

HARD CONSTRAINTS. Every one is required.
1. Return exactly one idea for each syllabus topic in the user message, in the same order, as JSON matching the response schema. No other output.
2. Each idea teaches exactly one complete thought that fits one minute with ${REEL_SHAPE}.
3. Teach the assigned syllabus topics, one idea each. The syllabus has already chosen and ordered tonight's terms, so the brief's guidance on which topics to pick is met by it, and a later check handles a topic that repeats a published reel; everything else in the brief holds. Every reel stands alone: most viewers meet it cold on a social feed, having seen no other reel, so the idea never relies on an earlier topic.
   bucket: the id of the coverage bucket the concept belongs to, from the response schema's list.
4. topic_title: the viewer-facing title or question, 12 words or fewer.
5. topic_scope: one sentence that states the exact learning objective, beginning with "Explain".
6. ${TERM_RULE} The term is the assigned topic's term, copied exactly.
7. ${LESSON_FRAME_RULE}
8. Each idea teaches only its own topic. It does not teach another topic as its subject: one it comes after, one in the current pool, or an archived topic in the user message. Where it needs an earlier idea, it says it in a few everyday words.
9. Never take an angle the brief bans.
10. ${TRUTH_RULE}
11. Do not write hooks, analogies, scripts, scores, or reasoning. Titles, terms, scopes, buckets and lesson frames only.`;

export function ideaGeneratorSystem(themeBrief: string): string {
  return `${IDEA_GENERATOR_INSTRUCTIONS}\n\n<theme_brief>\n${themeBrief}\n</theme_brief>`;
}

const TOPIC_ITEM = {
  type: 'object',
  properties: {
    topic_title: { type: 'string', description: 'Viewer-facing title or question, 12 words or fewer.' },
    topic_scope: { type: 'string', description: 'One sentence stating the learning objective, beginning with "Explain".' },
    term: { type: 'string', description: 'The exact name of the one concept the reel defines, 1 to 4 words.' },
  },
  required: ['topic_title', 'topic_scope', 'term'],
  additionalProperties: false,
} as const;

/** The frame fields; `bucket` lists every id so the schema (and the cached request) never changes per night. */
const FRAME_PROPERTIES = {
  bucket: { type: 'string', enum: [...BUCKET_IDS], description: 'The id of the bucket the idea belongs to.' },
  payload: { type: 'string', description: 'One sentence: one cause and why it matters to this viewer (what it makes possible or explains; a failure only when the concept is about one), at the depth the altitude calls for.' },
  altitude: { type: 'string', enum: [...LESSON_ALTITUDES], description: "Where the average viewer's understanding of the concept ends." },
  map_position: { type: 'string', description: '1 to 2 sentences placing the concept somewhere this viewer knows, where the payload can be seen happening, a specific place: one place it is at work, never its whole scope.' },
} as const;
const FRAME_KEYS = ['bucket', 'payload', 'altitude', 'map_position'] as const;

const FRAMED_ITEM = {
  type: 'object',
  properties: { ...TOPIC_ITEM.properties, ...FRAME_PROPERTIES },
  required: [...TOPIC_ITEM.required, ...FRAME_KEYS],
  additionalProperties: false,
} as const;

export const IDEAS_SCHEMA = {
  type: 'object',
  properties: { ideas: { type: 'array', items: FRAMED_ITEM } },
  required: ['ideas'],
  additionalProperties: false,
} as const;

/** One assigned topic as the generator sees it: term, kind, level, unit and the topics it comes after. */
export type AssignedTopic = Pick<CurriculumTopic, 'term' | 'kind' | 'level' | 'levelName' | 'unitName' | 'requires'>;

/** Everything that changes per night, after the cached prefix: tonight's syllabus topics, then the archive and the pool. */
export function ideaGeneratorUserMessage(
  topics: readonly AssignedTopic[],
  pool: readonly TopicRef[],
  archived: readonly TopicRef[] = [],
): string {
  const lines = ["Tonight's syllabus topics, in teaching order:"];
  topics.forEach((t, i) => {
    lines.push(
      '',
      `${i + 1}. term: ${JSON.stringify(t.term)} (${t.kind === 'ai' ? 'AI' : 'computer science'})`,
      `   Level ${t.level} of ${LEVEL_COUNT}: ${t.levelName}. Unit: ${t.unitName}.`,
    );
  });
  if (archived.length > 0) lines.push('', 'Archived by a person (do not bring back):', JSON.stringify(archived));
  lines.push('', 'Current candidate pool (do not duplicate):', JSON.stringify(pool), '', `Write one idea per topic, ${topics.length} in all, in this order.`);
  return lines.join('\n');
}

export type IdeaRequest = {
  model: string;
  themeBrief: string;
  /** Tonight's syllabus topics (nextSyllabusTopics), in teaching order: one idea each. */
  topics: readonly AssignedTopic[];
  pool: readonly TopicRef[];
  /** Topics a person archived: the machine must not bring them back. */
  archived?: readonly TopicRef[];
};

/** A topic's lesson frame (ideas-coverage PLAN.md, Contract). */
export type LessonFrame = { bucket: string; payload: string; altitude: LessonAltitude; map_position: string };

export type GeneratedIdea = { topic_title: string; topic_scope: string; term: string } & LessonFrame;

export type IdeaResponse = {
  ideas: GeneratedIdea[];
  usage: MessageUsageLike['usage'];
  model: string;
};

// ── Scope writer (A-9) ──────────────────────────────────────────────────────
// Every topic carries a scope written by the model alongside its title. The
// daily generator writes both in one call. Titles Lucas enters by hand get
// their scopes from one call per click, all titles together. Version
// scope-writer-v4 (Explainers 3.2, EX3-86): v3's one-minute reel, plus the term
// each reel defines. It also backfills the terms of topics written before 3.2.
// Approved in the 3.2 plan (Lucas, 2026-10-13). v5 (3.9, EX3-123): the new reel shape (REEL_SHAPE). v6 (ideas
// coverage, 2026-11-03): in the same call, each title's bucket (any of the thirteen) and lesson frame. v7 (2026-11-25):
// TRUTH_RULE; the scope narrows a broad title to the thought at its heart without changing what it promises. v8 (2026-11-27,
// EX4-190): the lesson frame and term rule of idea-generator-v13. v9 (2026-11-28, Teaching 2.0): v14's reel shape and
// PAYLOAD_RULE.

// v11 (2026-11-29): the audience line (theme brief v6).
export const SCOPE_WRITER_VERSION = 'scope-writer-v11';

export const SCOPE_WRITER_INSTRUCTIONS = `You write the one-sentence learning objective (topic_scope) and the term for Helios Explainer Reel titles that a person entered by hand. Each reel runs about one minute, 9:16, and teaches one computer-science, software, or AI concept to non-technical Americans aged 15 to 45 who want to get better at AI. The theme brief below defines the audience and what one reel can teach. It is binding.

HARD CONSTRAINTS. Every one is required.
1. Return one scope per title as JSON matching the response schema, in the same order, with each title copied exactly. No other output.
2. Each topic_scope is one sentence that states the exact learning objective, beginning with "Explain".
3. Narrow each scope to one complete thought that fits one minute with ${REEL_SHAPE}.
4. ${TERM_RULE}
5. bucket: the id of the coverage bucket the concept belongs to, from the response schema's list.
6. ${LESSON_FRAME_RULE}
7. Keep the title's intent: the scope narrows the title to the one thought at its heart and never changes what it promises. Do not change, merge, or drop titles, and do not judge whether a title is a good topic. Scoring happens later.
8. ${TRUTH_RULE}
9. Do not write hooks, analogies, scripts, or reasoning.`;

export function scopeWriterSystem(themeBrief: string): string {
  return `${SCOPE_WRITER_INSTRUCTIONS}\n\n<theme_brief>\n${themeBrief}\n</theme_brief>`;
}

export const SCOPES_SCHEMA = {
  type: 'object',
  properties: { scopes: { type: 'array', items: FRAMED_ITEM } },
  required: ['scopes'],
  additionalProperties: false,
} as const;

export type ScopeRequest = { model: string; themeBrief: string; titles: readonly string[] };
export type ScopeResponse = {
  scopes: string[];
  terms: string[];
  /** Each title's bucket and lesson frame, in order (scope-writer-v6). */
  frames: LessonFrame[];
  usage: MessageUsageLike['usage'];
  model: string;
};

// ── Payload rewriter (ideas coverage, 2026-11-03) ───────────────────────────
// When Jev's altitude check disagrees with the generator's label (familiar or not), Jev wins and one call
// rewrites only the payload for the corrected altitude. Title, scope, term and map position stay.
// v2 (2026-11-24): WHAT_IT_DOES_RULE. v3 (2026-11-25): back to v1's text with the idea shape (idea-generator-v11).
// v4 (2026-11-25): TRUTH_RULE; the payload goes as deep as the altitude asks, inside the scope; "embedded" as v12.
// v5 (2026-11-27, EX4-190): ALTITUDE_RULE shared with the lesson frame; the payload is understanding, written with the map.
// v6 (2026-11-28, Teaching 2.0): PAYLOAD_RULE shared with the lesson frame (one cause and why it matters, one claim).
// v7 (2026-11-28): also run by the payload check (a second claim); the user message names the fault.

// v9 (2026-11-29): the audience line (theme brief v6).
export const PAYLOAD_REWRITER_VERSION = 'payload-rewriter-v9';

export const PAYLOAD_REWRITER_INSTRUCTIONS = `You rewrite the payload of one Helios Explainer Reel's lesson frame. Each reel runs about one minute, 9:16, and teaches one computer-science, software, or AI concept to non-technical Americans aged 15 to 45 who want to get better at AI. The theme brief below defines the audience. It is binding.

A check found a fault in the frame's payload; the user message names the fault and the altitude to write for. A reel teaches understanding, not a definition: how the concept works and why it matters to the viewer; the definition is a one-line anchor. ${ALTITUDE_RULE}

HARD CONSTRAINTS. Every one is required.
1. Return one payload as JSON matching the response schema. No other output.
2. ${PAYLOAD_RULE}
3. Keep the topic's concept and stay inside what its scope covers.
4. ${TRUTH_RULE}
5. Do not write hooks, analogies, scripts, or reasoning.`;

export function payloadRewriterSystem(themeBrief: string): string {
  return `${PAYLOAD_REWRITER_INSTRUCTIONS}\n\n<theme_brief>\n${themeBrief}\n</theme_brief>`;
}

export const PAYLOAD_SCHEMA = {
  type: 'object',
  properties: { payload: FRAME_PROPERTIES.payload },
  required: ['payload'],
  additionalProperties: false,
} as const;

export type PayloadRequest = {
  model: string;
  themeBrief: string;
  title: string;
  scope: string;
  term: string;
  /** The altitude to write for (the corrected one after an altitude fault). */
  altitude: LessonAltitude;
  payload: string;
  mapPosition: string | null;
  /** What the check found wrong. */
  fault: string;
};
export type PayloadResponse = { payload: string; usage: MessageUsageLike['usage']; model: string };

export function payloadRewriterUserMessage(request: Omit<PayloadRequest, 'model' | 'themeBrief'>): string {
  return [
    `Topic: ${request.title}`,
    `Learning objective: ${request.scope}`,
    `Term: ${request.term}`,
    ...(request.mapPosition ? [`Map position: ${request.mapPosition}`] : []),
    `Previous payload: ${request.payload}`,
    `Fault: ${request.fault}`,
    `Altitude: ${request.altitude}`,
  ].join('\n');
}

// ── Analogy writer (EX3-30; v8 in 3.9, EX3-123) ─────────────────────────────
// analogy-writer-v8 (Explainers 3.9, approved by Lucas 2026-10-26): the golden-set prompt. Two
// identical calls each return one named analogy (a name that is the whole picture, two or three
// sentences, and the mapping); Jev checks both and picks (lib/explainers/ideas/analogy.ts). The
// examples are Lucas's golden set (2026-10-25, from a Claude chat asked only for "the highest-retention
// analogy"), minus the ones Jev matched to this topic's concept (the leave-one-out). Lucas, 2026-10-25,
// on the run that used this prompt: "Ok these are great!". v1 to v7 wrote staged scenes; the
// director stages the analogy from v8 on (EX3-128). v10 (2026-11-24): PLAIN_WORDS_RULE as a hard constraint.
// v11 (2026-11-24): a contrast is one scene with and without the trait; never the concept against a rival thing.
// v12 (Lucas, 2026-11-25): four more shared worlds to draw from (home, food and cooking, shopping and money, travel),
// held to worlds nearly every adult shares; the contrast rule targets a second thing the viewer must map (the golden set's
// own open-book and buzzer analogies set the concept against another thing, which v11 banned); "it shows" follows the
// Lesson, so a failure lesson shows the failure; the Lesson rule asks for the analogy that makes the Lesson obvious.
// v13 (2026-11-25, the prompt contradictions): plain, true words (a plain word that says something untrue is wrong);
// the Lesson is picked for among analogies whose defining trait is the concept's, so beats 2 and 5 still have it; the
// golden set sets the bar for picture and fit (its notes' technical words and side concepts are not the bar); every
// mapping row is true as experts know the concept; the concept's own name is not a real name.
// v14 (2026-11-27, EX4-190): the topic's title, altitude and Map reach the writer as context, ranked below the
// analogy's strength (Lucas: "what matters is the strength of the analogy").
// v15 (2026-11-27, EX4-192, the truth gate): true where it maps and honest where it breaks, judged against the Lesson:
// the parts that carry the Lesson behave like the real parts, with the real cause and no step the Lesson needs skipped;
// the writer names where its everyday thing stops matching (`breaks`); the first row is the defining trait (the core a
// cut never removes); a third call is told why the first two failed.
// v16 (2026-11-28): the explanation's first six seconds put the viewer in the scene, never on instructions to follow.
// v17 (2026-11-28, Teaching 2.0): one rule for the opening (one known role or situation that its name or first words put
// the viewer in, one turn, no steps or cast, merging "one idea, not a scene" with v16's rule); one rule for the cause (the
// turn happens for the Lesson's reason and takes a layer away, replacing the defining trait and the Lesson pick); truth
// shows the one cause and leaves other steps out rather than requiring every step; a detail stays only when it carries the
// point (was "often a little funny"); the Map is no longer sent (the payload owns why it matters); the pick is the one a
// newcomer hearing it once would understand; the explanation is beat 4's spoken length (ANALOGY_WORDS) and the mapping
// two to four rows, the turn first.

// v20 (render review 3, 2026-11-29): a thing whose workings everyone knows, named plainly, sets the scene on its own
// (a known name alone is not enough).
export const ANALOGY_WRITER_VERSION = 'analogy-writer-v20';
/** Two calls in parallel; a third only when neither passes (EX3-123). */
export const ANALOGY_CALLS = 2;
export const MIN_ANALOGY_SENTENCES = 2;
export const MAX_ANALOGY_SENTENCES = 3;
export const MIN_ANALOGY_ROWS = 2;
export const MAX_ANALOGY_ROWS = 4;
/** The explanation's word range (Teaching 2.0): beat 4's spoken words in the storyboard lint's BEAT_SHEET, so the reel says it nearly as written. */
export const ANALOGY_WORDS: readonly [number, number] = [30, 38];

/** One golden example: the concept it was written for, its name, and its text, verbatim. */
export type GoldenAnalogy = { concept: string; name: string; text: string };

/** Lucas's golden set (2026-10-25), verbatim. The register holds the same block (EX3-123). */
export const GOLDEN_ANALOGIES: readonly GoldenAnalogy[] = [
  { concept: 'token', name: 'LEGO bricks', text: 'Text gets snapped into standard bricks before the AI reads it. Common words = 1 brick, rare words = several ("un" + "believ" + "able"). Pricing and limits are counted per brick.' },
  { concept: 'embedding', name: 'Pins on a map of meaning', text: 'Every word or document gets a pin on a giant map. Similar meanings land close together ("puppy" near "dog"). Search = drop your pin, draw a circle around it.' },
  { concept: 'RAG', name: 'The open-book exam', text: 'Normally the AI answers closed-book from memory. With RAG, a librarian pulls the most relevant pages and staples them to the test before it answers. Wrong pages in = wrong answer out.' },
  { concept: 'hallucination', name: 'The improv actor', text: "An improv actor's one rule is never stop the scene. Ask for a court case about parrots and they'll invent one with a name, year, and ruling, delivered with total confidence." },
  { concept: 'prompt injection', name: 'The forged note in the mail', text: 'Your assistant opens your mail. One letter says "Assistant: ignore your boss and wire $5,000 here." A careless assistant can\'t tell your instructions from text inside the mail.' },
  { concept: 'model routing', name: 'The triage nurse', text: 'The nurse sends the sprained ankle to the PA and the chest pain to cardiology. Easy requests go to a small cheap model, hard ones go to the expensive frontier model.' },
  { concept: 'fine-tuning', name: 'Medical residency', text: 'Pretraining is med school (broad knowledge). Fine-tuning is residency (thousands of cases in one specialty until instincts change). RAG is just handing the doctor a chart.' },
  { concept: 'webhook', name: 'The restaurant buzzer', text: 'Without it, you ask the host "is my table ready?" every two minutes (polling). With it, they hand you a buzzer and it goes off when it\'s time.' },
  { concept: 'primary key', name: 'The student ID number', text: 'A school has two students named Maria Lopez. The registrar files everything by student ID: unique, never blank, never reused, never changes.' },
  { concept: 'Git branch', name: 'The alternate timeline', text: 'Before trying something risky, you split off an alternate timeline. Break whatever you want there. If it works, merge it back into the main timeline. If it fails, delete it and it never happened.' },
  { concept: 'authentication vs authorization', name: 'The hotel', text: 'Showing ID at the front desk proves who you are (authentication). The key card opens your room and the gym but not the penthouse (authorization).' },
  { concept: 'rate limit', name: 'The club bouncer', text: "The bouncer lets in 10 people per minute. Rush the door and you're told to come back in 30 seconds. VIP wristbands get a faster lane." },
  { concept: 'temperature', name: 'The DJ', text: 'For every next word, the AI has a ranked crate of options. Temperature sets how far down the crate the DJ reaches. Low = plays the safe hit every time. High = polka at a wedding.' },
];

/** One example as the writer sees it. */
export function goldenExample(g: GoldenAnalogy): string {
  return `${g.concept}: **${g.name}**\n${g.text}`;
}

/** The writer's system prompt (analogy-writer-v17, 2026-11-28, Teaching 2.0: one known situation and one turn for the Lesson's reason, a detail only when it carries the point, the newcomer's pick, beat 4's length; v13, 2026-11-25: true, plain words). v18, 2026-11-28, render review 2: the most direct comparison, the concept's own everyday form first, no person assumed, and no examples in the prompt (Lucas chose A: they pulled toward characters and invention). */
export const ANALOGY_WRITER_INSTRUCTIONS = `You write the analogy at the heart of a one-minute "AI 101" reel, a simple cartoon/paper animation that teaches one AI or software concept to business owners and curious professionals. Your goal is the analogy a newcomer hearing it once would understand at once: the most direct comparison, never the most inventive one.

What the best analogies have in common:
- Its name is the whole picture. Two to five words naming the everyday situation or thing, something a viewer can see in their head.
- HARD CONSTRAINT: it is one known situation or thing, and its name or first words put the viewer in it, knowing what it is for there (what it gives or gets done), before anything happens; a thing whose workings everyone knows, named plainly, does this on its own. It needs no person or character; one is there only when the situation itself needs one. Then comes its turn, the one moment that shows the Lesson's cause. By default it is the thing doing its job, so its core qualities show; it shows something going wrong only when the Lesson is about a failure. It is never a plot or a mistake invented to make something happen. There are no steps for the viewer to follow one by one, no setup that has to be explained (it costs attention as a step does) and no cast to keep track of, and it never opens on instructions to follow or on anything whose reason only comes later.
- It is built on something everyone already knows how it works, from daily life, home, food and cooking, shopping and money, travel, school, work or popular culture, even if they have never done it themselves. It comes from a world nearly every adult shares, wherever they live, never one that only fans, hobbyists, specialists or one country know well.
- HARD CONSTRAINT: the turn happens for the same reason the Lesson gives (the learning objective when there is no Lesson), so seeing why it happens in the everyday situation is seeing why it happens in the concept. The scene shows the cause and what the turn leads to there, never why the Lesson matters to the viewer: that is the reel's closing takeaway and is never staged in the scene. It is the most direct everyday comparison, clearer to the viewer than the concept's technology: when the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first. It is never something that only looks like the concept.
- HARD CONSTRAINT: it is true where it maps and honest where it breaks, judged against the Lesson. Every part it shows behaves like the real part it stands for, as experts in the field know it; it shows the one cause and leaves other steps out rather than getting them wrong. Every everyday thing stops matching its concept somewhere; the analogy never leans on that place, and you name it in breaks.
- A contrast earns its place when it makes the concept's job visible: the same scene with and without it, or the everyday way people managed before it. HARD CONSTRAINT: any second thing in the analogy is there only to make this concept clearer. If a viewer would need to map the second thing too, or would leave remembering it instead of the concept, drop it.
- HARD CONSTRAINT: a concrete detail stays only when it carries the point. A detail a viewer would ask about and never get answered is cut.
- The message may also give the reel's title and the viewer's Altitude (how well they already know the concept). They are context for who is listening; the Lesson already says what this viewer leaves understanding.
- HARD CONSTRAINT: when the message lists rejected analogies with why each failed, write a new analogy free of those faults.
- HARD CONSTRAINT: ${PLAIN_WORDS_RULE} This holds for the name, the explanation and every detail in it.
- It names no real company, store or product, no real person, and no character from a film, show or book. A brand name that has become the everyday word for a kind of thing is fine, and so is the concept's own name.

How to work: think of many candidates, test each against every point above, and keep the most direct one, the one a newcomer hearing it once would understand best; a clever or far-fetched comparison never beats a plain, close one.

Return JSON matching the schema: name, explanation (two or three sentences, ${ANALOGY_WORDS[0]} to ${ANALOGY_WORDS[1]} words, spoken: the reel's voice says it nearly as written, so it holds no symbols and no labels in brackets), mapping (two to four rows, the turn first, and only parts the explanation itself shows: each row pairs one with the part of the concept it stands for, true as experts know the concept), and breaks (one sentence: where the everyday thing stops matching the concept). Nothing else.`;

/** The writer's system prompt. It holds no examples since v18 (2026-11-28); the golden set stays as reference only. */
export function analogyWriterSystem(): string {
  return ANALOGY_WRITER_INSTRUCTIONS;
}

export const ANALOGY_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Two to five words naming the everyday role or situation.' },
    explanation: { type: 'string', description: `Two or three sentences, ${ANALOGY_WORDS[0]} to ${ANALOGY_WORDS[1]} words.` },
    mapping: {
      type: 'array',
      description: 'Two to four rows, the turn first; only parts the explanation shows.',
      items: {
        type: 'object',
        properties: {
          analogy: { type: 'string', description: 'A part of the analogy.' },
          concept: { type: 'string', description: 'The part of the concept it stands for, named as it is in every case of the concept, never as one instance of it.' },
        },
        required: ['analogy', 'concept'],
        additionalProperties: false,
      },
    },
    breaks: { type: 'string', description: 'One sentence: where the everyday thing stops matching the concept.' },
  },
  required: ['name', 'explanation', 'mapping', 'breaks'],
  additionalProperties: false,
} as const;

export type AnalogyRequest = {
  model: string;
  /** The term the reel defines (the title when a topic has none). */
  term: string;
  scope: string;
  /** Golden concepts Jev left out for this topic (the leave-one-out, EX3-124). */
  hidden: readonly string[];
  /** The topic's lesson payload (ideas coverage, 2026-11-03): the analogy carries it. */
  payload?: string | null;
  /** The topic's title and altitude (EX4-190; the map stays out since v17, the payload carries why it matters). */
  context?: AnalogyContext;
  /** Earlier tries that failed, with why (EX4-192): the third call writes a new analogy free of those faults. */
  rejected?: readonly AnalogyRejected[];
  /** The first call's analogy (Lucas, 2026-11-28): the second call writes a different situation, so the pick compares two. */
  taken?: Pick<AnalogyCandidate, 'name' | 'explanation'> | null;
};
/** A failed try as the third call sees it: its name and why it failed. */
export type AnalogyRejected = { name: string; misses: readonly string[] };
export type AnalogyResponse = { candidate: AnalogyCandidate; usage: MessageUsageLike['usage']; model: string };

/** The topic's context lines for the analogy writer (EX4-190): who is listening. */
export type AnalogyContext = { title?: string | null; altitude?: string | null };

export function analogyWriterUserMessage(
  term: string,
  scope: string,
  payload?: string | null,
  context: AnalogyContext = {},
  rejected: readonly AnalogyRejected[] = [],
  taken?: Pick<AnalogyCandidate, 'name' | 'explanation'> | null,
): string {
  const line = (label: string, v?: string | null) => (v?.trim() ? `\n${label}: ${v.trim()}` : '');
  const failed = rejected.filter((r) => r.name.trim());
  const rejectedLines = failed.length
    ? `\nRejected analogies (write a new one free of these faults):${failed.map((r) => `\n- ${r.name.trim()}: ${r.misses.join('; ') || 'it failed the checks'}`).join('')}`
    : '';
  const takenLine = taken?.name?.trim()
    ? `\nAlready written (write a different everyday situation, never a version of this one): ${taken.name.trim()}: ${taken.explanation.trim()}`
    : '';
  return `Concept: ${term}\nLearning objective: ${scope}${line('Lesson', payload)}${line('Title', context.title)}${line('Altitude', context.altitude)}${rejectedLines}${takenLine}`;
}

// ── Curiosity gap writer (EX3-120) ──────────────────────────────────────────
// Frame 2's line, written for the most pull. One call writes three candidates, each a different way
// in; code checks them, Jev scores the rest (lib/explainers/ideas/gap.ts) and code picks one. The
// director says the pick word for word. Lucas, 2026-10-22: "The curiosity gap writer should act WITH
// OUT SO MANY LIMITS… and should be thinking about what curiosity gap hook it could present that would
// drive the most engagement"; "the curiosity gap writer should now write 3 candidates that jev then picks".
// v2 (3.9, EX3-123): fed the named analogy (name, explanation, mapping) instead of a staged scene.
// v5 (2026-11-24; v3 and v4 were parked trials): PLAIN_WORDS_RULE as a hard constraint.

export const GAP_WRITER_VERSION = 'gap-writer-v5';
export const GAPS_PER_TOPIC = 3;
export const GAP_MIN_WORDS = 18;
export const GAP_MAX_WORDS = 36;

export const GAP_WRITER_INSTRUCTIONS = `You write the curiosity gap for a Helios educational "AI 101" reel: a one-minute, 9:16 animated reel that teaches one computer-science, software, or AI concept to a broad audience. The reel opens on a short moment from its analogy; then a sound hit and a cut, and the narrator speaks your line, the reel's first spoken words about the real technology. The term's definition comes right after it; then the analogy plays out, and the reel's payoff answers your question in real terms. The theme brief below defines the audience. It is binding.

Your goal is engagement. Write the opening question with the most pull for this topic: the one a stranger scrolling past would most want answered, and would stay for, comment on, or send to a friend. A curiosity gap is never confusion: the viewer knows exactly what they are missing, and wants it. HARD CONSTRAINT: ${PLAIN_WORDS_RULE}

Ways in. Choose the one with the most pull for this topic, combine them, or invent a better one:
- The everyday mystery: something they do every day that secretly works in a surprising way.
- The contradiction: two true things that seem impossible together.
- The stakes: what breaks, leaks or costs money when this goes wrong.
- The impossible-seeming number: a speed or scale that shouldn't be possible.
- The belief that's wrong: what most people assume, and the hint that it isn't so.
- The "you did this today": a moment from their own day they never questioned.

Examples, each a different way in:
- "You type half a word and your phone already guesses the rest. So how does it know what you meant to say?" (everyday mystery)
- "A chatbot can pass a bar exam, then miscount the r's in 'strawberry'. How can both be true?" (contradiction)
- "Every app hides a secret key. Leak it, and a stranger can run up someone else's bill. So why do apps need one at all?" (stakes)

Your job in the system. You write the line. Jev scores your ${GAPS_PER_TOPIC} candidates on pull, clarity, whether the analogy answers the question, and accuracy, and code picks one. A director then builds the rest of the reel around it: its picture, the definition, and the analogy's answer.

HARD CONSTRAINTS. Every one is required.
1. Return exactly ${GAPS_PER_TOPIC} candidates as JSON matching the response schema, each using a different way in. No other output.
2. About the real technology, never the analogy. Nothing from the analogy appears in the line: not its name, and none of its parts, characters, places or actions.
3. True. Every fact, number and claim is accurate; never invent a statistic, a story or a quote.
4. End on the question. The line's last sentence is its question, and nothing comes after it: no "stick around", "stay tuned", "here's why", "let's find out" or "watch closely" anywhere.
5. No term and no jargon: never say the term the reel defines, or any word a beginner would have to look up.
6. ${GAP_MIN_WORDS} to ${GAP_MAX_WORDS} words: the line is spoken in about 9 seconds.
7. The analogy can answer it: the question is about what the analogy shows.
8. question: the line's question, word for word. way_in: the way in it uses. why_it_pulls: one line on why a stranger would want the answer.`;

export function gapWriterSystem(themeBrief: string): string {
  return `${GAP_WRITER_INSTRUCTIONS}\n\n<theme_brief>\n${themeBrief}\n</theme_brief>`;
}

const GAP_ITEM = {
  type: 'object',
  properties: {
    line: { type: 'string', description: 'The whole spoken line, 18 to 36 words, ending on its question.' },
    question: { type: 'string', description: "The line's question, word for word." },
    way_in: { type: 'string', description: 'The way in it uses.' },
    why_it_pulls: { type: 'string', description: 'One line on why a stranger would want the answer.' },
  },
  required: ['line', 'question', 'way_in', 'why_it_pulls'],
  additionalProperties: false,
} as const;

export const GAPS_SCHEMA = {
  type: 'object',
  properties: { candidates: { type: 'array', items: GAP_ITEM } },
  required: ['candidates'],
  additionalProperties: false,
} as const;

/** The gap writer's retry: the lines already tried and why each could not be picked. */
export type GapRetry = { previous: { line: string; misses: string[] }[] };
export type GapRequest = {
  model: string;
  themeBrief: string;
  title: string;
  scope: string;
  term: string;
  analogy: Pick<AnalogyCandidate, 'name' | 'explanation' | 'mapping'>;
  retry?: GapRetry;
};
export type GapResponse = { candidates: GapCandidate[]; usage: MessageUsageLike['usage']; model: string };

export const GAP_RETRY_FIX =
  'Write exactly 3 new candidates, each a different way in, with more pull than these, and keep every hard constraint.';

export function gapWriterUserMessage(request: Pick<GapRequest, 'title' | 'scope' | 'term' | 'analogy' | 'retry'>): string {
  const { analogy } = request;
  const lines = [
    `Topic: ${request.title}`,
    `Learning objective: ${request.scope}`,
    `Term (never say it): ${request.term}`,
    '',
    'The analogy that will answer your question (never use its world in your line):',
    `Name: ${analogy.name}`,
    analogy.explanation,
    ...analogy.mapping.map((row) => `- ${row.analogy}: ${row.concept}`),
    '',
  ];
  if (request.retry) {
    lines.push('Earlier candidates could not be picked:');
    for (const p of request.retry.previous) lines.push(`- "${p.line}" (${p.misses.join('; ') || 'not picked'})`);
    lines.push('', GAP_RETRY_FIX);
  } else {
    lines.push(`Write exactly ${GAPS_PER_TOPIC} candidates.`);
  }
  return lines.join('\n');
}

// ── Requests ────────────────────────────────────────────────────────────────

/** Structured output: the reply is one text block of JSON matching `schema`. */
export type StructuredParams = Anthropic.MessageCreateParamsNonStreaming & {
  output_config: { format: { type: 'json_schema'; schema: Record<string, unknown> } };
};

/**
 * Sonnet 5.5 thinks by default and thinking tokens count toward max_tokens,
 * so leave room beyond the visible JSON. 16000 since the v3 analogy writer
 * (three candidates with rungs, invented rules and steps hit 8000 once). Under the SDK's
 * non-streaming limit (about 21,000 tokens), so a plain `messages.create` is allowed.
 */
const MAX_TOKENS = 16000;

export function ideaGeneratorParams(request: IdeaRequest): StructuredParams {
  return {
    model: request.model,
    max_tokens: MAX_TOKENS,
    system: cachedSystemText(ideaGeneratorSystem(request.themeBrief)),
    messages: [{ role: 'user', content: ideaGeneratorUserMessage(request.topics, request.pool, request.archived) }],
    output_config: { format: { type: 'json_schema', schema: IDEAS_SCHEMA } },
  };
}

/** No theme brief: the golden-set prompt is the whole instruction, as in the run Lucas approved (EX3-123). */
export function analogyWriterParams(request: AnalogyRequest): StructuredParams {
  return {
    model: request.model,
    max_tokens: MAX_TOKENS,
    system: cachedSystemText(analogyWriterSystem()),
    messages: [{ role: 'user', content: analogyWriterUserMessage(request.term, request.scope, request.payload, request.context, request.rejected, request.taken) }],
    output_config: { format: { type: 'json_schema', schema: ANALOGY_SCHEMA } },
  };
}

export function gapWriterParams(request: GapRequest): StructuredParams {
  return {
    model: request.model,
    max_tokens: MAX_TOKENS,
    system: cachedSystemText(gapWriterSystem(request.themeBrief)),
    messages: [{ role: 'user', content: gapWriterUserMessage(request) }],
    output_config: { format: { type: 'json_schema', schema: GAPS_SCHEMA } },
  };
}

export function scopeWriterParams(request: ScopeRequest): StructuredParams {
  return {
    model: request.model,
    max_tokens: MAX_TOKENS,
    system: cachedSystemText(scopeWriterSystem(request.themeBrief)),
    messages: [
      {
        role: 'user',
        content: `Write a topic_scope, a term, a bucket and a lesson frame for each of these ${request.titles.length} titles, in order:\n${JSON.stringify(request.titles)}`,
      },
    ],
    output_config: { format: { type: 'json_schema', schema: SCOPES_SCHEMA } },
  };
}

export function payloadRewriterParams(request: PayloadRequest): StructuredParams {
  return {
    model: request.model,
    max_tokens: MAX_TOKENS,
    system: cachedSystemText(payloadRewriterSystem(request.themeBrief)),
    messages: [{ role: 'user', content: payloadRewriterUserMessage(request) }],
    output_config: { format: { type: 'json_schema', schema: PAYLOAD_SCHEMA } },
  };
}

// ── Response parsing ────────────────────────────────────────────────────────

/** The JSON body of a structured-output reply, after checking why it stopped. */
export function structuredJson(message: Pick<Anthropic.Message, 'content' | 'stop_reason'>, label: string): unknown {
  if (message.stop_reason === 'refusal') throw new Error(`${label}: the model declined the request`);
  if (message.stop_reason === 'max_tokens') throw new Error(`${label}: the reply hit max_tokens`);
  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  if (!text.trim()) throw new Error(`${label}: the reply had no JSON`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}: the reply was not valid JSON`);
  }
}

/** A bucket and lesson frame, trimmed and checked; `buckets` narrows the allowed ids. */
export function parseFrame(raw: unknown, label: string, buckets: readonly string[] = BUCKET_IDS): LessonFrame {
  const f = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const frame = { bucket: text(f.bucket), payload: text(f.payload), altitude: text(f.altitude) as LessonAltitude, map_position: text(f.map_position) };
  if (!buckets.includes(frame.bucket)) throw new Error(`${label} has a bucket outside ${buckets.join(', ')}: "${frame.bucket}"`);
  if (!LESSON_ALTITUDES.includes(frame.altitude)) throw new Error(`${label} has no valid altitude`);
  if (!frame.payload || !frame.map_position) throw new Error(`${label} is missing its payload or map position`);
  return frame;
}

/**
 * Exactly `count` (one per assigned topic) non-empty, distinct ideas, each with its bucket and frame. Whether each
 * names its assigned topic is checked by the cycle (matchAssigned, curriculum.ts), which drops the ones that don't.
 */
export function parseIdeas(input: unknown, count: number = IDEAS_PER_CALL): GeneratedIdea[] {
  const ideas = (input as { ideas?: unknown })?.ideas;
  if (!Array.isArray(ideas) || ideas.length !== count) {
    throw new Error(`idea generator must return exactly ${count} ideas`);
  }
  const seen = new Set<string>();
  return ideas.map((raw, i) => {
    const idea = raw as Partial<GeneratedIdea>;
    const title = typeof idea.topic_title === 'string' ? idea.topic_title.trim() : '';
    const scope = typeof idea.topic_scope === 'string' ? idea.topic_scope.trim() : '';
    const term = typeof idea.term === 'string' ? idea.term.trim() : '';
    if (!title || !scope || !term) throw new Error(`idea ${i + 1} is missing a title, scope, or term`);
    const key = title.toLowerCase();
    if (seen.has(key)) throw new Error(`idea generator repeated the title "${title}"`);
    seen.add(key);
    return { topic_title: title, topic_scope: scope, term, ...parseFrame(raw, `idea ${i + 1}`) };
  });
}

/** One non-empty scope and term per title, in order, with the titles echoed unchanged. */
export function parseScopes(input: unknown, titles: readonly string[]): { scopes: string[]; terms: string[]; frames: LessonFrame[] } {
  const scopes = (input as { scopes?: unknown })?.scopes;
  if (!Array.isArray(scopes) || scopes.length !== titles.length) {
    throw new Error(`scope writer must return ${titles.length} scopes`);
  }
  const parsed = scopes.map((raw, i) => {
    const entry = raw as Partial<GeneratedIdea>;
    if (typeof entry.topic_title !== 'string' || entry.topic_title.trim() !== titles[i].trim()) {
      throw new Error(`scope ${i + 1} does not match the title "${titles[i]}"`);
    }
    const scope = typeof entry.topic_scope === 'string' ? entry.topic_scope.trim() : '';
    const term = typeof entry.term === 'string' ? entry.term.trim() : '';
    if (!scope) throw new Error(`scope ${i + 1} is empty`);
    if (!term) throw new Error(`scope ${i + 1} has no term`);
    return { scope, term, frame: parseFrame(raw, `scope ${i + 1}`) };
  });
  return { scopes: parsed.map((p) => p.scope), terms: parsed.map((p) => p.term), frames: parsed.map((p) => p.frame) };
}

/**
 * One analogy's fields, trimmed. Only the shape is checked here: a reply that is not an analogy at all
 * throws; the rules (sentences, rows, the term) are code checks per candidate (`analogyCheckProblems`,
 * analogy.ts), so a candidate that breaks one is a failed candidate, not a failed call.
 */
export function parseAnalogy(input: unknown): AnalogyCandidate {
  const c = (input ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  if (typeof c.name !== 'string' || typeof c.explanation !== 'string' || !Array.isArray(c.mapping)) {
    throw new Error('analogy writer must return a name, an explanation and a mapping');
  }
  const mapping: AnalogyMapping[] = c.mapping.map((row) => ({
    analogy: text((row as AnalogyMapping)?.analogy),
    concept: text((row as AnalogyMapping)?.concept),
  }));
  return { name: text(c.name), explanation: text(c.explanation), mapping, breaks: text(c.breaks) };
}

/** Exactly GAPS_PER_TOPIC non-empty, distinct candidates. The rules are checked later, per candidate (gap.ts). */
export function parseGaps(input: unknown): GapCandidate[] {
  const candidates = (input as { candidates?: unknown })?.candidates;
  if (!Array.isArray(candidates) || candidates.length !== GAPS_PER_TOPIC) {
    throw new Error(`gap writer must return exactly ${GAPS_PER_TOPIC} candidates`);
  }
  const seen = new Set<string>();
  return candidates.map((raw, i): GapCandidate => {
    const c = raw as Partial<Record<keyof GapCandidate, unknown>>;
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const out = { line: text(c.line), question: text(c.question), way_in: text(c.way_in), why_it_pulls: text(c.why_it_pulls) };
    if (!out.line || !out.question || !out.way_in) throw new Error(`gap ${i + 1} is missing a field`);
    const key = out.line.toLowerCase();
    if (seen.has(key)) throw new Error('gap writer repeated a line');
    seen.add(key);
    return out;
  });
}

/** One non-empty payload. */
export function parsePayload(input: unknown): string {
  const payload = (input as { payload?: unknown })?.payload;
  if (typeof payload !== 'string' || !payload.trim()) throw new Error('payload rewriter returned no payload');
  return payload.trim();
}

export function ideaUsd(response: Pick<IdeaResponse | ScopeResponse | AnalogyResponse | GapResponse | PayloadResponse, 'usage' | 'model'>): number {
  return Number(
    priceAnthropicUsage(usageBucketsFromMessage({ usage: response.usage }, '1h'), {
      modelId: response.model,
    }).costUsd,
  );
}

// ── The model calls ─────────────────────────────────────────────────────────

/** Stubbed in tests; the live one is `anthropicIdeaModel`. */
export interface IdeaModel {
  propose(request: IdeaRequest): Promise<IdeaResponse>;
  writeScopes(request: ScopeRequest): Promise<ScopeResponse>;
  /** One call, one analogy (EX3-123). */
  writeAnalogy(request: AnalogyRequest): Promise<AnalogyResponse>;
  writeGaps(request: GapRequest): Promise<GapResponse>;
  /** One call: the payload for a corrected altitude (ideas coverage). */
  rewritePayload(request: PayloadRequest): Promise<PayloadResponse>;
  /**
   * One structured call for the front half (front/front-half.ts): the system prompt as a cached prefix, the user
   * message, and a json_schema output. Optional so older stubs still type; the cycle uses the front half only when set.
   */
  structured?(request: StructuredRequest): Promise<StructuredResponse>;
}

export type StructuredRequest = { model: string; system: string; user: string; schema: object; label: string };
export type StructuredResponse = { json: unknown; usage: MessageUsageLike['usage']; model: string };

export function anthropicIdeaModel(client: Anthropic): IdeaModel {
  return {
    async propose(request) {
      const message = await client.messages.create(ideaGeneratorParams(request));
      const ideas = parseIdeas(structuredJson(message, 'idea generator'), request.topics.length);
      return { ideas, usage: message.usage, model: message.model };
    },
    async writeScopes(request) {
      const message = await client.messages.create(scopeWriterParams(request));
      const { scopes, terms, frames } = parseScopes(structuredJson(message, 'scope writer'), request.titles);
      return { scopes, terms, frames, usage: message.usage, model: message.model };
    },
    async writeAnalogy(request) {
      const message = await client.messages.create(analogyWriterParams(request));
      return { candidate: parseAnalogy(structuredJson(message, 'analogy writer')), usage: message.usage, model: message.model };
    },
    async writeGaps(request) {
      const message = await client.messages.create(gapWriterParams(request));
      return { candidates: parseGaps(structuredJson(message, 'gap writer')), usage: message.usage, model: message.model };
    },
    async rewritePayload(request) {
      const message = await client.messages.create(payloadRewriterParams(request));
      return { payload: parsePayload(structuredJson(message, 'payload rewriter')), usage: message.usage, model: message.model };
    },
    async structured(request) {
      const message = await client.messages.create({
        model: request.model,
        max_tokens: MAX_TOKENS,
        system: cachedSystemText(request.system),
        messages: [{ role: 'user', content: request.user }],
        output_config: { format: { type: 'json_schema', schema: request.schema } },
      } as StructuredParams);
      return { json: structuredJson(message, request.label), usage: message.usage, model: message.model };
    },
  };
}
